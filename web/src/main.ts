// Saff web: listen to (or upload) a congregational prayer, then show what the imam recited.
// Recognition runs in the browser with tilawa; nothing is uploaded. Static files only.
import { createTilawa, prepareMicrophone, type Tilawa } from "@tilawa/core/web";
import type { EngineEvent, TilawaSession } from "@tilawa/core";
import { levelDb, summarize, type Lock, type Rakah } from "./summarize.ts";
import { surah } from "./quran.ts";
import { newId, savePrayer, type SavedPrayer } from "./store.ts";
import { renderList, renderPrayer, renderReader, resumeShare } from "./prayer.ts";
import { finishSignIn } from "./quranId.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panels = ["start", "recording", "working", "results", "reader"] as const;
function show(id: (typeof panels)[number]) {
  for (const p of panels) $(p).hidden = p !== id;
}

const clock = (sec: number) => {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const yieldToUi = () => new Promise<void>((r) => setTimeout(r, 0));
const mb = (bytes: number) => `${Math.round(bytes / 1e6)} MB`;

/** The working panel: a message, and an optional progress bar (0..1) with a detail line. */
function working(text: string, fraction?: number, detail = "") {
  show("working");
  $("working-text").textContent = text;
  const bar = $<HTMLProgressElement>("progress");
  bar.hidden = fraction === undefined;
  if (fraction !== undefined) bar.value = fraction;
  $("working-detail").textContent = detail;
}

// ---- which screen: the URL hash says (see prayer.ts), so back and forward work ----
function route() {
  const q = new URLSearchParams(location.hash.slice(1));
  const id = q.get("prayer");
  if (id && q.has("seg")) {
    show("reader");
    renderReader(id, Number(q.get("seg")), Number(q.get("ayah")));
  } else if (id) {
    show("results");
    renderPrayer(id);
  } else {
    show("start");
    renderList();
  }
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

/** Saves an analyzed prayer in this browser and opens it. */
function finished(rakahs: Rakah[], durationSec: number, meta: Pick<SavedPrayer, "startedAt" | "name" | "sample">) {
  const p: SavedPrayer = { id: newId(), durationSec, rakahs, ...meta };
  savePrayer(p);
  location.hash = `#prayer=${encodeURIComponent(p.id)}`;
}

// ---- model ----
let loading: Promise<Tilawa> | undefined;

/** Loads tilawa once (downloading the model into the Cache API the first time), showing progress. */
function getTilawa(): Promise<Tilawa> {
  if (!loading) {
    working("Getting the recognition model ready…", 0);
    loading = createTilawa({
      // "auto" picks the 25 MB lite model on phones and the 68 MB full model elsewhere.
      tier: "auto",
      // Anonymous usage counts are on by default in tilawa; Saff keeps them off, like the server did.
      telemetry: false,
      onProgress: (p) => {
        if (p.fromCache) return working("Loading the recognition model…", p.fraction);
        const what = p.stage === "model" ? "Downloading the recognition model, about 25–68 MB, once" : "Downloading the Quran reference, once";
        working(`${what}…`, p.fraction, p.total > 1e6 ? `${mb(p.loaded)} of ${mb(p.total)}` : "");
      },
    }).catch((e) => {
      loading = undefined;
      throw e;
    });
  }
  return loading;
}

/** Collects the ayahs tilawa locks onto during a session, in time order. */
function collectLocks(session: TilawaSession, onLock?: (l: Lock) => void): Lock[] {
  const locks: Lock[] = [];
  session.subscribe((e: EngineEvent) => {
    if (e.type !== "position" || e.state !== "locked") return;
    const w = e.observed[0]?.word;
    if (!w) return;
    const lock = { surah: w.surah, ayah: w.ayah, timeSec: Math.round(e.timeMs) / 1000 };
    locks.push(lock);
    onLock?.(lock);
  });
  return locks;
}

// ---- live: Start prayer → Prayer finished ----
let stopLive: (() => Promise<void>) | null = null;
let timer = 0;

$("record").onclick = async () => {
  // Ask for the mic inside the tap (iOS Safari), before any await such as the first model download.
  const prepared = prepareMicrophone();
  try {
    const tilawa = await getTilawa();
    const session = tilawa.startFreeRecitation();
    const startedAt = new Date().toISOString();
    let lastKey = "";
    const locks = collectLocks(session, (l) => {
      const key = `${l.surah}:${l.ayah}`;
      if (key === lastKey) return;
      lastKey = key;
      $("live").textContent = `Hearing ${key}`;
      surah(l.surah).then(
        (s) => lastKey === key && ($("live").textContent = `Hearing ${s.nameSimple} ${key}`),
        () => {},
      );
    });
    // Loudness per second (mean power of the ~20 ms levels), so the summary can tell recitation from silence.
    const power: { sum: number; n: number }[] = [];
    const mic = await tilawa.listen(session, {
      prepared,
      onLevel: (db) => {
        const t = Math.floor(session.now() / 1000);
        const p = (power[t] ??= { sum: 0, n: 0 });
        p.sum += 10 ** (db / 10);
        p.n++;
      },
    });
    $("timer").textContent = "0:00";
    $("live").textContent = "";
    timer = window.setInterval(() => ($("timer").textContent = clock(session.now() / 1000)), 500);
    show("recording");
    stopLive = async () => {
      clearInterval(timer);
      working("Finishing up…");
      await mic.stop();
      const durationSec = session.now() / 1000;
      session.dispose();
      const levels = Array.from(power, (p) => (p && p.n ? 10 * Math.log10(p.sum / p.n || 1e-12) : -120));
      finished(summarize(locks, { levels }).rakahs, durationSec, { startedAt });
    };
  } catch (e) {
    prepared.release();
    const reason = (e as { reason?: string }).reason;
    if (reason === "denied" || reason === "unavailable") return fail("Saff needs the microphone to hear the recitation.");
    if (reason === "insecure-context") return fail("The microphone only works over https.");
    fail(`Couldn't start listening. ${(e as Error).message}`);
  }
};

$("stop").onclick = () => {
  const stop = stopLive;
  stopLive = null;
  stop?.().catch((e) => fail(`Couldn't analyze the prayer. ${(e as Error).message}`));
};

// ---- a recording: upload or sample ----
$<HTMLInputElement>("file").onchange = (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = "";
  if (f) analyze(f, { startedAt: new Date(f.lastModified || Date.now()).toISOString() });
};

// The sample prayer: a real Fajr at the Islamic Center of Frisco (13 Dec 2026), recorded on the iPhone app and shared
// with the imam's permission. Two rak'ahs: Al-Fatiha + Ar-Rahman 55:60–78, then Al-Fatiha + Al-Hashr 59:18–24.
// Trimmed after the recitation, before the dua (see GitHub issue #1).
const SAMPLE_URL = "/sample-fajr-icf.m4a";
const SAMPLE_STARTED_AT = "2026-12-13T12:30:45.967Z";
$("sample").onclick = async () => {
  let audio: Blob;
  try {
    working("Loading the sample prayer…");
    const res = await fetch(SAMPLE_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    audio = await res.blob();
  } catch {
    return fail("The sample prayer isn't available right now. Check your connection and try again.");
  }
  analyze(audio, { startedAt: SAMPLE_STARTED_AT, name: "Fajr", sample: true });
};

/** Decodes any audio the browser can play to mono samples. Resamples to 16 kHz, the rate tilawa listens at. */
async function decode(audio: Blob): Promise<{ samples: Float32Array; sampleRate: number }> {
  const ctx = new OfflineAudioContext(1, 1, 16000);
  const buf = await ctx.decodeAudioData(await audio.arrayBuffer());
  const samples = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < ch.length; i++) samples[i]! += ch[i]! / buf.numberOfChannels;
  }
  return { samples, sampleRate: buf.sampleRate };
}

type Meta = Pick<SavedPrayer, "startedAt" | "name" | "sample">;

async function analyze(audio: Blob, meta: Meta) {
  try {
    working("Reading the recording…");
    let decoded;
    try {
      decoded = await decode(audio);
    } catch {
      throw new Error("This browser can't read that audio file. Try an m4a, mp3 or wav recording.");
    }
    await analyzeSamples(decoded.samples, decoded.sampleRate, meta);
  } catch (e) {
    fail(`Couldn't analyze the prayer. ${(e as Error).message}`);
  }
}

async function analyzeSamples(samples: Float32Array, sampleRate: number, meta: Meta) {
  try {
    const tilawa = await getTilawa();
    const session = tilawa.startFreeRecitation();
    const locks = collectLocks(session);
    const levels: number[] = []; // dBFS per second
    const durationSec = samples.length / sampleRate;
    const t0 = performance.now();
    try {
      // 1 s chunks, like a live mic. Await each one and yield now and then so the page stays responsive.
      let lastYield = performance.now();
      for (let i = 0; i < samples.length; i += sampleRate) {
        const chunk = samples.subarray(i, i + sampleRate);
        levels.push(levelDb(chunk));
        await session.pushAudio(chunk, sampleRate);
        if (performance.now() - lastYield > 100) {
          const done = Math.min(1, (i + sampleRate) / samples.length);
          working("Finding the ayahs…", done, `${clock(done * durationSec)} of ${clock(durationSec)}`);
          await yieldToUi();
          lastYield = performance.now();
        }
      }
      working("Finding the ayahs…", 1, `${clock(durationSec)} of ${clock(durationSec)}`);
      await session.end();
    } finally {
      session.dispose();
    }
    console.info(`[saff] ${durationSec.toFixed(1)} s of audio processed in ${((performance.now() - t0) / 1000).toFixed(1)} s`, locks);
    finished(summarize(locks, { levels }).rakahs, durationSec, meta);
  } catch (e) {
    fail(`Couldn't analyze the prayer. ${(e as Error).message}`);
  }
}

// ---- results ----
function fail(msg: string) {
  show("results");
  $("results").innerHTML = `<p class="error">${esc(msg)}</p><div class="again"><button class="pill ghost" id="again">Start over</button></div>`;
  $("again").onclick = () => (location.hash ? (location.hash = "") : route());
}

// ---- start: finish a Quran ID sign-in if the page was opened by one, then show the right screen ----
finishSignIn().then(
  (done) => {
    route();
    if (done?.resume) resumeShare(done.resume);
  },
  (e) => {
    route();
    fail((e as Error).message);
  },
);
