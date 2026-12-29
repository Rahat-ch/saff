// On-device recognition: tilawa (github.com/yazinsai/tilawa, by Yazin) on onnxruntime-react-native.
// The model (~25 MB) and the Quran reference (~8.5 MB) download once into Documents/tilawa (not Caches, so iOS
// doesn't purge them before a prayer at a mosque with no signal). After that, recognition needs no network.
import { Directory, File, Paths } from "expo-file-system";
import { MODEL_REGISTRY, REFERENCE, type ReferenceAssetV3 } from "@tilawa/core";
import { createTilawa, type NativeModelStorage, type Tilawa } from "@tilawa/core/react-native";
import type { Recognition } from "./api";
import { summarize } from "./summarize";
import { Analysis, type AnalysisResult, type ByteSource } from "./analysis";
import { retryGaps } from "./retryGaps";
import type { StopContext } from "./endOfRecitation";
import { yieldToUi } from "./yieldToUi";

const TIER = "lite" as const;
const tier = MODEL_REGISTRY.tiers.find((t) => t.tier === TIER)!;
const MODEL_KEY = `${tier.id}@${tier.version}/${tier.manifest.file}`;
// Saff hosts its own unmodified copies: tilawa.dev stopped serving the v3 files on 29 Dec 2026. The sizes and checksums
// still come from @tilawa/core, so a version bump there needs a new release with the matching files.
const FILES_BASE = "https://github.com/Rahat-ch/saff/releases/download/tilawa-v3-lite-1/";
const MODEL_URL = `${FILES_BASE}${tier.id}-${tier.version}.onnx`;
const REFERENCE_URL = `${FILES_BASE}ref-v3.json`;

/** Total download for first-run setup, in bytes. */
export const SETUP_BYTES = tier.bytes + REFERENCE.bytes;

const dir = new Directory(Paths.document, "tilawa");
const fileOf = (key: string) => new File(dir, key.replace(/[^A-Za-z0-9._-]/g, "_"));
const modelFile = () => fileOf(MODEL_KEY);
const referenceFile = () => fileOf(REFERENCE.path);

function ensureDir() {
  if (!dir.exists) dir.create({ intermediates: true });
}

/** Plain filesystem path for onnxruntime (it also accepts file://, but not percent-escapes). */
const pathOf = (key: string) => decodeURIComponent(fileOf(key).uri.replace(/^file:\/\//, ""));

// tilawa takes the model from `pathOf` when `size` matches, so `get` only runs if the files are missing.
const storage: NativeModelStorage = {
  async get(key) {
    const f = fileOf(key);
    return f.exists ? new Uint8Array(await f.arrayBuffer()) : null;
  },
  async put(key, bytes) {
    ensureDir();
    const f = fileOf(key);
    if (!f.exists) f.create();
    f.write(bytes);
  },
  async delete(key) {
    const f = fileOf(key);
    if (f.exists) f.delete();
  },
  async keys() {
    return [...MODEL_REGISTRY.tiers.map((t) => `${t.id}@${t.version}/${t.manifest.file}`), REFERENCE.path].filter(
      (k) => fileOf(k).exists,
    );
  },
  async size(key) {
    const f = fileOf(key);
    return f.exists ? (f.size ?? null) : null;
  },
};

/** True once the model and reference are on the phone, so a prayer can be analyzed offline. */
export function isReady(): boolean {
  const m = modelFile();
  const r = referenceFile();
  return m.exists && m.size === tier.bytes && r.exists && r.size === REFERENCE.bytes;
}

async function download(url: string, dest: File, bytes: number, sha256: string, onBytes: (n: number) => void) {
  if (dest.exists && dest.size === bytes) return onBytes(bytes);
  ensureDir();
  // Download beside the destination, check it, then move it in, so a cut-off download is never mistaken for the file.
  const part = new File(dir, `${dest.name}.part`);
  if (part.exists) part.delete();
  await File.downloadFileAsync(url, part, { idempotent: true, onProgress: (p) => onBytes(p.bytesWritten) });
  if (part.size !== bytes) {
    part.delete();
    throw new Error(`The download was cut off (${part.size ?? 0} of ${bytes} bytes). Check your connection and try again.`);
  }
  const digest = await part.digest("SHA-256").catch(() => null);
  if (digest && digest.toLowerCase() !== sha256) {
    part.delete();
    throw new Error("The download was damaged. Try again.");
  }
  if (dest.exists) dest.delete();
  part.move(dest);
  onBytes(bytes);
}

let setup: Promise<void> | undefined;

/** Downloads the model and the reference once. `onProgress` gets bytes done of SETUP_BYTES. */
export function prepare(onProgress?: (loaded: number, total: number) => void): Promise<void> {
  if (isReady()) return Promise.resolve();
  setup ??= (async () => {
    let model = 0;
    let ref = 0;
    const report = () => onProgress?.(model + ref, SETUP_BYTES);
    await download(MODEL_URL, modelFile(), tier.bytes, tier.sha256, (n) => ((model = n), report()));
    await download(REFERENCE_URL, referenceFile(), REFERENCE.bytes, REFERENCE.sha256, (n) => ((ref = n), report()));
  })().finally(() => {
    setup = undefined;
  });
  return setup;
}

let loading: Promise<Tilawa> | undefined;

function getTilawa(): Promise<Tilawa> {
  loading ??= (async () => {
    await prepare();
    // Read the reference ourselves (native UTF-8 decoding), so tilawa needs no TextDecoder.
    const reference = JSON.parse(await referenceFile().text()) as ReferenceAssetV3;
    return createTilawa({
      tier: TIER,
      storage,
      pathOf,
      reference,
      threads: 2,
      // tilawa's anonymous usage counts are on by default; Saff keeps them off (prayer audio stays private).
      telemetry: false,
    });
  })().catch((e) => {
    loading = undefined;
    throw e;
  });
  return loading;
}

/** Starts loading the model in the background (e.g. when a prayer starts), so analysis can begin at once. */
export function warmUp() {
  if (isReady()) getTilawa().catch(() => {});
}

/** Reads a recording that may still be growing, opening it per call so the recorder's file is never held open. */
function fileSource(uri: string): ByteSource {
  return {
    size() {
      const f = new File(uri);
      if (!f.exists) throw new Error("The recording is missing");
      const h = f.open();
      try {
        return h.size ?? 0;
      } finally {
        h.close();
      }
    },
    async read(offset, length) {
      const h = new File(uri).open();
      try {
        h.offset = offset;
        return await h.readBytes(length);
      } finally {
        h.close();
      }
    },
  };
}

function toRecognition(tilawa: Tilawa, r: AnalysisResult, t0: number): Recognition {
  const summary = summarize(r.locks, { levels: r.levels });
  return {
    durationSec: r.durationSec,
    processingSec: Math.round((Date.now() - t0) / 100) / 10,
    model: { id: tilawa.model.id, tier: tilawa.model.tier ?? TIER },
    rakahs: summary.rakahs,
    ayahs: summary.ayahs.map(({ surah, ayah, timeSec }) => ({ surah, ayah, timeSec })),
    levels: r.levels.map((l) => Math.round(l * 10) / 10),
    ...(r.stoppedAtSec !== undefined ? { stoppedAtSec: r.stoppedAtSec } : {}),
  };
}

/** A second look at rak'ahs whose surah wasn't recognized. Never throws: on failure the first pass stands. */
async function secondLook(tilawa: Tilawa, r: AnalysisResult, uri: string, onChunk: () => Promise<void>): Promise<AnalysisResult> {
  const t0 = Date.now();
  let seconds = 0;
  try {
    const out = await retryGaps(r, () => tilawa.startFreeRecitation(), fileSource(uri), {
      onChunk() {
        seconds++;
        return onChunk();
      },
    });
    if (seconds > 0) {
      console.info(`[saff] second look: ${seconds} s replayed in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${out === r ? "nothing found" : "found a surah"}`);
    }
    return out;
  } catch (e) {
    console.warn(`[saff] second look failed: ${(e as Error)?.message ?? e}`);
    return r;
  }
}

let queue: Promise<unknown> = Promise.resolve();
/** Batch jobs queued or running. */
let pending = 0;

/**
 * Runs tilawa over a WAV recording on the phone and summarizes it by rak'ah. Reads 1 s at a time, so a
 * 3-hour taraweeh never sits in memory whole. `onProgress` gets the fraction of audio processed. With `stop`, the
 * analysis ends once the recited rak'ahs are over (see endOfRecitation.ts).
 */
export function recognizeFile(
  uri: string,
  onProgress?: (fraction: number) => void,
  stop: StopContext | null = null,
): Promise<Recognition> {
  pending++;
  // One at a time: inference is CPU-bound, and two sessions would only slow each other down.
  const job = queue.then(async () => {
    const tilawa = await getTilawa();
    if (!new File(uri).exists) throw new Error("The recording is missing");
    const t0 = Date.now();
    const analysis = new Analysis(() => tilawa.startFreeRecitation(), stop);
    let lastYield = Date.now();
    try {
      const r = await analysis.finish(fileSource(uri), {
        async onChunk(fraction) {
          if (Date.now() - lastYield <= 120) return;
          onProgress?.(fraction);
          await yieldToUi(); // keep animations and touches running
          lastYield = Date.now();
        },
      });
      onProgress?.(1);
      console.info(
        `[saff] ${r.durationSec} s of audio recognized on device in ${((Date.now() - t0) / 1000).toFixed(1)} s, ` +
          `${r.locks.length} locks` + (r.stoppedAtSec !== undefined ? `, recitation over: stopped at ${r.stoppedAtSec} s` : ""),
      );
      const looked = await secondLook(tilawa, r, uri, async () => {
        if (Date.now() - lastYield <= 120) return;
        await yieldToUi();
        lastYield = Date.now();
      });
      return toRecognition(tilawa, looked, t0);
    } finally {
      analysis.dispose();
    }
  });
  queue = job.catch(() => {}).finally(() => pending--);
  return job;
}

/** Analysis of a prayer while it is being recorded, so results are ready moments after the recorder stops. */
export interface LiveAnalysis {
  /** Feeds the whole seconds written since the last poll. Never throws; a failure sets `failed`. Skips if one is running. */
  poll(): Promise<void>;
  /** Ends a running poll between chunks and waits for it, so the file can be moved. */
  settle(): Promise<void>;
  /** After the recorder stopped and the file moved to `uri`: feeds the rest and summarizes. Throws on any failure. */
  finish(uri: string, onProgress?: (fraction: number) => void): Promise<Recognition>;
  cancel(): void;
  readonly failed: boolean;
  /** The detector found the recited rak'ahs over (analysis stopped feeding). */
  readonly recitationOver: boolean;
  /** Seconds of audio analyzed so far. */
  readonly secondsFed: number;
  /** Seconds of recorded audio not analyzed yet. */
  behindSec(): number;
  /** How far behind the recording the analysis was in the poll where the detector fired (null before it fires). */
  readonly behindWhenOverSec: number | null;
}

/**
 * Starts analyzing the recording at `uri` while it is written. Returns null when live analysis can't run now (the
 * model isn't downloaded, or a batch analysis is queued or running): the prayer is then analyzed in batch, as before.
 * Holds the recognizer until finished or cancelled, so batch jobs queued meanwhile wait for this prayer.
 */
export function startLiveAnalysis(uri: string, stop: StopContext | null): LiveAnalysis | null {
  if (pending > 0 || !isReady()) return null;
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  queue = queue.then(() => held);

  const tilawaP = getTilawa();
  tilawaP.catch(() => {}); // surfaced through poll/finish
  let analysis: Analysis | null = null;
  let failed = false;
  let done = false;
  let interrupt = false;
  let inFlight: Promise<void> | null = null;
  let polls = 0;
  let maxBehind = 0;
  let behindWhenOver: number | null = null;
  let logged = false;
  const src = fileSource(uri);

  const fail = (e: unknown) => {
    if (failed) return;
    failed = true;
    console.warn(`[saff] live analysis failed, will analyze after the prayer: ${(e as Error)?.message ?? e}`);
    analysis?.dispose();
    release();
  };

  const throttledYield = () => {
    let last = Date.now();
    return async () => {
      if (Date.now() - last <= 120) return;
      await yieldToUi(); // keep the listening screen's animations running
      last = Date.now();
    };
  };

  async function make(): Promise<Analysis> {
    const tilawa = await tilawaP;
    analysis ??= new Analysis(() => tilawa.startFreeRecitation(), stop);
    return analysis;
  }

  async function poll() {
    if (failed || done || inFlight) return;
    inFlight = (async () => {
      try {
        const a = await make();
        if (done || failed) return;
        const size = src.size();
        const behind = a.behindSec(size);
        maxBehind = Math.max(maxBehind, behind);
        const wasOver = a.stopped;
        await a.poll(src, { onChunk: throttledYield(), interrupted: () => interrupt || done });
        polls++;
        if (!wasOver && a.stopped) {
          behindWhenOver = behind;
          console.info(`[saff] live: recitation over at ${a.secondsFed} s (${behind.toFixed(1)} s behind)`);
        }
        if (!logged && a.format) {
          logged = true;
          const f = a.format;
          console.info(`[saff] live: header read at ${size} bytes: ${f.sampleRate} Hz, ${f.channels} ch, audio at ${f.dataStart}, header says ${f.dataBytes} of ${size - f.dataStart} bytes`);
        }
      } catch (e) {
        fail(e);
      }
    })().finally(() => (inFlight = null));
    await inFlight;
  }

  async function settle() {
    interrupt = true;
    try {
      await inFlight;
    } finally {
      interrupt = false;
    }
  }

  async function finish(finalUri: string, onProgress?: (fraction: number) => void): Promise<Recognition> {
    await settle();
    if (failed) throw new Error("Live analysis failed");
    done = true;
    const t0 = Date.now();
    try {
      const tilawa = await tilawaP;
      const a = await make();
      const before = a.secondsFed;
      const tick = throttledYield();
      const r = await a.finish(fileSource(finalUri), {
        async onChunk(fraction) {
          onProgress?.(fraction);
          await tick();
        },
      });
      onProgress?.(1);
      console.info(
        `[saff] live: ${r.durationSec} s of audio, ${before} s analyzed while recording (${polls} polls, at most ` +
          `${maxBehind.toFixed(1)} s behind), ${a.secondsFed - before} s after; results ${((Date.now() - t0) / 1000).toFixed(1)} s after the stop, ` +
          `${r.locks.length} locks` + (r.stoppedAtSec !== undefined ? `, recitation over at ${r.stoppedAtSec} s` : ""),
      );
      return toRecognition(tilawa, await secondLook(tilawa, r, finalUri, tick), t0);
    } catch (e) {
      fail(e);
      throw e;
    } finally {
      analysis?.dispose();
      release();
    }
  }

  return {
    poll,
    settle,
    finish,
    cancel() {
      done = true;
      analysis?.dispose();
      release();
    },
    get failed() {
      return failed;
    },
    get recitationOver() {
      return analysis?.stopped ?? false;
    },
    get secondsFed() {
      return analysis?.secondsFed ?? 0;
    },
    get behindWhenOverSec() {
      return behindWhenOver;
    },
    behindSec() {
      try {
        return analysis ? analysis.behindSec(src.size()) : 0;
      } catch {
        return Infinity;
      }
    },
  };
}
