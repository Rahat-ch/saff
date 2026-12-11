// Audio file -> 16 kHz mono WAV (ffmpeg) -> tilawa free-recitation tracking -> locked ayahs.
import { execFile } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { createTilawa, readWav, type Tilawa } from "@tilawa/core/node";
import type { EngineEvent } from "@tilawa/core";
import type { Lock } from "./summarize.ts";

const run = promisify(execFile);

export const TIER = "full" as const;

let loading: Promise<Tilawa> | undefined;

/** Loads the model once (downloading it into the cache on first use). Safe to call repeatedly. */
export function loadModel(): Promise<Tilawa> {
  loading ??= createTilawa({
    tier: TIER,
    // Telemetry is off unless TILAWA_TELEMETRY=1: this server handles people's prayer recordings.
    telemetry: process.env.TILAWA_TELEMETRY === "1" ? undefined : false,
  }).catch((err) => {
    loading = undefined;
    throw err;
  });
  return loading;
}

export class AudioDecodeError extends Error {}

/** Makes a temp dir, hands it to `fn`, and always deletes it afterwards. */
export async function withTempDir<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), "saff-"));
  try {
    return await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function toWav16k(input: string, output: string): Promise<void> {
  try {
    await run("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", input, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", output], {
      maxBuffer: 1 << 20,
    });
  } catch (err) {
    const stderr = (err as { stderr?: string }).stderr?.trim();
    throw new AudioDecodeError(stderr || (err as Error).message);
  }
}

export interface Recognition {
  durationSec: number;
  locks: Lock[];
  model: { id: string; tier: string | null };
}

// One recording at a time: inference is CPU-bound, so parallel sessions would only slow each other down.
let queue: Promise<unknown> = Promise.resolve();

/** Runs tilawa over a 16 kHz mono WAV, pushing 1 s chunks like a live mic. */
export function recognizeWav(wavPath: string): Promise<Recognition> {
  const job = queue.then(async () => {
    const tilawa = await loadModel();
    const { samples, sampleRate } = await readWav(wavPath);
    const session = tilawa.startFreeRecitation();
    const locks: Lock[] = [];
    session.subscribe((e: EngineEvent) => {
      if (e.type !== "position" || e.state !== "locked") return;
      const w = e.observed[0]?.word;
      if (w) locks.push({ surah: w.surah, ayah: w.ayah, timeSec: Math.round(e.timeMs) / 1000 });
    });
    try {
      // Pushes run in order; a failed push also fails end(), which is where the error surfaces.
      for (let i = 0; i < samples.length; i += sampleRate) {
        session.pushAudio(samples.subarray(i, i + sampleRate), sampleRate).catch(() => {});
      }
      await session.end();
    } finally {
      session.dispose();
    }
    return {
      durationSec: Math.round((samples.length / sampleRate) * 10) / 10,
      locks,
      model: { id: tilawa.model.id, tier: tilawa.model.tier },
    };
  });
  queue = job.catch(() => {});
  return job;
}
