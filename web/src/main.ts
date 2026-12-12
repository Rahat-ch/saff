// Saff web: listen to (or upload) a congregational prayer, then show what the imam recited.
// Recognition runs in the browser with tilawa; nothing is uploaded. Static files only.
import { createTilawa, prepareMicrophone, type Tilawa } from "@tilawa/core/web";
import type { EngineEvent, TilawaSession } from "@tilawa/core";
import { levelDb, summarize, type Lock, type Rakah } from "./summarize.ts";
import { passage, surah } from "./quran.ts";

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const panels = ["start", "recording", "working", "results"] as const;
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
      render(summarize(locks, { levels }).rakahs, durationSec);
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
  if (f) analyze(f);
};

// A sample prayer built in the browser from Quran.com's public recitation audio (Mishary Alafasy), so nothing is
// re-hosted: two rak'ahs as in Jumu'ah, Al-Fatiha + Al-A'la, then Al-Fatiha + Al-Ghashiyah, with gaps for the
// movements between them.
const SAMPLE_RECITER = "https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal";
const SAMPLE_PRAYER: { surah: number; silenceBeforeSec: number }[] = [
  { surah: 1, silenceBeforeSec: 4 },
  { surah: 87, silenceBeforeSec: 4 },
  { surah: 1, silenceBeforeSec: 45 }, // ruku', sujud, standing up
  { surah: 88, silenceBeforeSec: 4 },
];
$("sample").onclick = async () => {
  try {
    working("Loading the sample prayer…");
    const parts = await Promise.all(
      SAMPLE_PRAYER.map(async ({ surah }) => {
        const res = await fetch(`${SAMPLE_RECITER}/${surah}.mp3`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return decode(await res.blob());
      }),
    );
    const sampleRate = parts[0]!.sampleRate;
    const total = SAMPLE_PRAYER.reduce((n, p, i) => n + Math.round(p.silenceBeforeSec * sampleRate) + parts[i]!.samples.length, 0);
    const samples = new Float32Array(total);
    let at = 0;
    SAMPLE_PRAYER.forEach((p, i) => {
      at += Math.round(p.silenceBeforeSec * sampleRate);
      samples.set(parts[i]!.samples, at);
      at += parts[i]!.samples.length;
    });
    analyzeSamples(samples, sampleRate);
  } catch {
    fail("The sample prayer isn't available right now. Check your connection and try again.");
  }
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

async function analyze(audio: Blob) {
  try {
    working("Reading the recording…");
    let decoded;
    try {
      decoded = await decode(audio);
    } catch {
      throw new Error("This browser can't read that audio file. Try an m4a, mp3 or wav recording.");
    }
    await analyzeSamples(decoded.samples, decoded.sampleRate);
  } catch (e) {
    fail(`Couldn't analyze the prayer. ${(e as Error).message}`);
  }
}

async function analyzeSamples(samples: Float32Array, sampleRate: number) {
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
    render(summarize(locks, { levels }).rakahs, durationSec);
  } catch (e) {
    fail(`Couldn't analyze the prayer. ${(e as Error).message}`);
  }
}

// ---- results ----
function fail(msg: string) {
  show("results");
  $("results").innerHTML = `<p class="error">${esc(msg)}</p><div class="again"><button class="pill ghost" id="again">Start over</button></div>`;
  $("again").onclick = () => show("start");
}

function render(rakahs: Rakah[], durationSec: number) {
  show("results");
  const recited = rakahs.flatMap((x) => x.segments.filter((s) => !s.isFatiha));
  const el = $("results");
  el.innerHTML = `
    <div class="summary">
      <h2>What the imam recited</h2>
      <p class="meta">${clock(durationSec)} of prayer · ${rakahs.length} rak'ah${rakahs.length === 1 ? "" : "s"} heard</p>
      <div class="ornament"><i></i></div>
      ${recited.length ? "" : `<p class="meta">Only Al-Fatiha was recognized. Dhuhr and Asr, and the last rak'ahs of Maghrib and Isha, are recited silently.</p>`}
    </div>`;
  for (const rk of rakahs) {
    const box = document.createElement("div");
    box.className = "rakah";
    box.innerHTML = `<p class="kicker">Rak'ah ${rk.index}</p>`;
    for (const s of rk.segments) {
      if (s.isFatiha) {
        box.insertAdjacentHTML("beforeend", `<p class="fatiha">Al-Fatiha · ${clock(s.startSec)}</p>`);
        continue;
      }
      const range = `${s.surah}:${s.fromAyah}${s.toAyah !== s.fromAyah ? "–" + s.toAyah : ""}`;
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `<div class="card-head"><div class="names"><p class="surah">Surah ${s.surah}</p>
        <p class="meta">${range} · ${clock(s.startSec)}</p></div></div>
        <div class="spinner"></div>`;
      box.appendChild(card);
      passage(s.surah, s.fromAyah, s.toAyah).then(
        (p) => {
          card.innerHTML = `
            <div class="card-head">
              <div class="names">
                <p class="surah">${esc(p.surah.nameSimple)}</p>
                <p class="meta">${esc(p.surah.translatedName)} · ${range} · ${clock(s.startSec)}</p>
              </div>
              <span class="surah-ar">${esc(p.surah.nameArabic)}</span>
            </div>
            ${p.verses
              .map(
                (v) => `<div class="verse">
                  <p class="arabic">${esc(v.textUthmani)} <span class="ayah-num">﴿${v.ayah}﴾</span></p>
                  <p class="translation"><a href="https://quran.com/${v.key.replace(":", "/")}" target="_blank" rel="noopener">${v.ayah}.</a> ${esc(v.translation)}</p>
                </div>`,
              )
              .join("")}`;
        },
        (e) => (card.querySelector(".spinner")!.outerHTML = `<p class="error">${esc(String(e.message ?? e))}</p>`),
      );
    }
    el.appendChild(box);
  }
  el.insertAdjacentHTML(
    "beforeend",
    `<div class="rakah"><p class="kicker">Prayer reflection</p>
      <textarea aria-label="Prayer reflection" placeholder="What stayed with you from this prayer?"></textarea>
      <p class="private">Stays in this tab. It isn't saved or sent anywhere.</p></div>
     <div class="again"><button class="pill ghost" id="again">Record another prayer</button></div>`,
  );
  $("again").onclick = () => show("start");
}
