// Saff web: record (or upload) a congregational prayer, then show what the imam recited.
const API = (import.meta.env.VITE_API_URL as string | undefined) ?? "";

type Segment = { surah: number; fromAyah: number; toAyah: number; startSec: number; endSec: number; isFatiha: boolean };
type Recognition = { durationSec: number; rakahs: { index: number; segments: Segment[] }[] };
type Passage = {
  surah: { number: number; nameSimple: string; nameArabic: string; translatedName: string };
  verses: { ayah: number; key: string; textUthmani: string; translation: string }[];
};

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

// ---- recording ----
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let timer = 0;

$("record").onclick = async () => {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch {
    alert("Saff needs the microphone to hear the recitation.");
    return;
  }
  chunks = [];
  recorder = new MediaRecorder(stream);
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    analyze(new Blob(chunks, { type: recorder?.mimeType || "audio/webm" }));
  };
  recorder.start(1000);
  const t0 = Date.now();
  $("timer").textContent = "0:00";
  timer = window.setInterval(() => ($("timer").textContent = clock((Date.now() - t0) / 1000)), 500);
  show("recording");
};

$("stop").onclick = () => {
  clearInterval(timer);
  recorder?.stop();
};

$<HTMLInputElement>("file").onchange = (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) analyze(f);
};

$("sample").onclick = async () => {
  show("working");
  $("working-text").textContent = "Loading the sample prayer…";
  const res = await fetch("/sample.m4a");
  if (!res.ok) return fail("The sample prayer isn't available right now.");
  analyze(await res.blob());
};

// ---- analysis ----
async function analyze(audio: Blob) {
  show("working");
  $("working-text").textContent = "Finding the ayahs…";
  try {
    const res = await fetch(`${API}/api/recognize`, {
      method: "POST",
      headers: { "Content-Type": audio.type || "application/octet-stream" },
      body: audio,
    });
    if (!res.ok) throw new Error(`The server said ${res.status}.`);
    render((await res.json()) as Recognition);
  } catch (e) {
    fail(`Couldn't analyze the prayer. ${(e as Error).message}`);
  }
}

function fail(msg: string) {
  show("results");
  $("results").innerHTML = `<p class="error">${esc(msg)}</p><div class="again"><button class="secondary" id="again">Start over</button></div>`;
  $("again").onclick = () => show("start");
}

const passageCache = new Map<string, Promise<Passage>>();
function passage(s: Segment): Promise<Passage> {
  const key = `${s.surah}:${s.fromAyah}-${s.toAyah}`;
  if (!passageCache.has(key))
    passageCache.set(
      key,
      fetch(`${API}/api/passage?surah=${s.surah}&from=${s.fromAyah}&to=${s.toAyah}`).then((r) => {
        if (!r.ok) throw new Error(`Couldn't load ${key}`);
        return r.json();
      }),
    );
  return passageCache.get(key)!;
}

function render(r: Recognition) {
  show("results");
  const recited = r.rakahs.flatMap((x) => x.segments.filter((s) => !s.isFatiha));
  const el = $("results");
  el.innerHTML = `
    <div class="summary">
      <h2>What the imam recited</h2>
      <p class="meta">${clock(r.durationSec)} of prayer · ${r.rakahs.length} rak'ah${r.rakahs.length === 1 ? "" : "s"} heard</p>
      ${recited.length ? "" : `<p class="meta">Only Al-Fatiha was recognized. Dhuhr and Asr, and the last rak'ahs of Maghrib and Isha, are recited silently.</p>`}
    </div>`;
  for (const rk of r.rakahs) {
    const box = document.createElement("div");
    box.className = "rakah";
    box.innerHTML = `<div class="rakah-label">Rak'ah ${rk.index}</div>`;
    for (const s of rk.segments) {
      if (s.isFatiha) {
        box.insertAdjacentHTML("beforeend", `<p class="fatiha">Al-Fatiha · ${clock(s.startSec)}</p>`);
        continue;
      }
      const card = document.createElement("div");
      card.className = "card";
      card.innerHTML = `<div class="card-head"><div class="names"><p class="surah">Surah ${s.surah}</p>
        <p class="meta">${s.surah}:${s.fromAyah}${s.toAyah !== s.fromAyah ? "–" + s.toAyah : ""} · ${clock(s.startSec)}</p></div></div>
        <div class="spinner"></div>`;
      box.appendChild(card);
      passage(s).then(
        (p) => {
          card.innerHTML = `
            <div class="card-head">
              <div class="names">
                <p class="surah">${esc(p.surah.nameSimple)}</p>
                <p class="meta">${esc(p.surah.translatedName)} · ${s.surah}:${s.fromAyah}${s.toAyah !== s.fromAyah ? "–" + s.toAyah : ""} · ${clock(s.startSec)}</p>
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
    `<div class="rakah"><div class="rakah-label">Reflection</div>
      <textarea placeholder="What stayed with you from this prayer?"></textarea></div>
     <div class="again"><button class="secondary" id="again">Record another prayer</button></div>`,
  );
  $("again").onclick = () => show("start");
}
