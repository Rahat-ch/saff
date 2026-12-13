// A saved prayer, like the iPhone app: the summary (surah chips, rak'ahs, collapsible passages), others' reflections
// from QuranReflect, the prayer's own reflection (saved in this browser), sharing it with the community through
// Quran ID, and the one-ayah reader. Addressed by the URL hash, so the browser's back button works:
//   #prayer=<id>                 the summary
//   #prayer=<id>&seg=<n>&ayah=<a> one ayah (seg counts the recited, non-Fatiha passages)
import { passage, reflections, type Passage, type Reflection } from "./quran.ts";
import { deletePrayer, getPrayer, listPrayers, savePrayer, type SavedPrayer } from "./store.ts";
import { PRAYER_NAMES, SURAH_NAMES, clock, prayerTitle, rangeLabel } from "./surahs.ts";
import { newShareId, shareReflection, shareStatus, signIn, signOut, signedInName } from "./quranId.ts";
import type { Rakah, Segment } from "./summarize.ts";

const MIN_SHARE = 6;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** One recited ayah, in order (Al-Fatiha left out, as in the summary). */
interface Step {
  seg: number;
  segment: Segment;
  rakah: number;
  ayah: number;
  pos: number;
  len: number;
}

function recitedSteps(rakahs: Rakah[]): Step[] {
  const steps: Step[] = [];
  let seg = 0;
  for (const r of rakahs)
    for (const s of r.segments) {
      if (s.isFatiha) continue;
      const len = s.toAyah - s.fromAyah + 1;
      for (let a = s.fromAyah; a <= s.toAyah; a++) steps.push({ seg, segment: s, rakah: r.index, ayah: a, pos: a - s.fromAyah + 1, len });
      seg++;
    }
  return steps;
}

const recitedOf = (p: SavedPrayer) => p.rakahs.flatMap((r) => r.segments.filter((s) => !s.isFatiha));
const ayahHash = (id: string, seg: number, ayah: number) => `#prayer=${encodeURIComponent(id)}&seg=${seg}&ayah=${ayah}`;

function update(p: SavedPrayer, change: Partial<SavedPrayer>): SavedPrayer {
  const next = { ...(getPrayer(p.id) ?? p), ...change };
  savePrayer(next);
  return next;
}

// ---- the reflection box, shared by the summary and the reader ----
let saveTimer = 0;
function reflectionBox(p: SavedPrayer, onType?: (text: string) => void): HTMLTextAreaElement {
  const box = document.createElement("textarea");
  box.setAttribute("aria-label", "Prayer reflection");
  box.placeholder = "What stayed with you from this prayer?";
  box.value = getPrayer(p.id)?.reflection ?? "";
  const flush = () => {
    clearTimeout(saveTimer);
    update(p, { reflection: box.value });
  };
  box.oninput = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(flush, 600);
    onType?.(box.value);
  };
  box.onblur = flush;
  return box;
}

// ---- the list of saved prayers, on the start panel ----
export function renderList() {
  const el = $("saved");
  const list = listPrayers();
  el.hidden = list.length === 0;
  if (!list.length) return;
  el.innerHTML = `<p class="kicker">Your prayers</p>`;
  for (const p of list) {
    const started = new Date(p.startedAt);
    const recited = recitedOf(p);
    const a = document.createElement("a");
    a.className = "prayer-row";
    a.href = `#prayer=${encodeURIComponent(p.id)}`;
    a.innerHTML = `<span class="row-title">${esc(prayerTitle(p))}</span>
      <span class="meta">${started.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })} ·
      ${recited.length ? esc(recited.map((s) => SURAH_NAMES[s.surah]).join(", ")) : "Al-Fatiha only"}${p.reflection?.trim() ? " · reflection" : ""}</span>`;
    el.appendChild(a);
  }
  el.insertAdjacentHTML("beforeend", `<p class="private">Saved in this browser only.</p>`);
}

// ---- the summary ----
export function renderPrayer(id: string) {
  const p = getPrayer(id);
  const el = $("results");
  if (!p) {
    location.hash = "";
    return;
  }
  const started = new Date(p.startedAt);
  const recited = recitedOf(p);
  el.innerHTML = `
    <div class="topline">
      <a class="back" href="#">‹ Prayers</a>
      <button class="link danger" id="delete">Delete</button>
    </div>
    <div class="summary">
      <label class="title-pick">
        <span class="sr">Prayer name</span>
        <select id="name" aria-label="Prayer name">
          ${[...new Set([prayerTitle(p), ...PRAYER_NAMES])].map((n) => `<option${n === prayerTitle(p) ? " selected" : ""}>${esc(n)}</option>`).join("")}
        </select>
      </label>
      <p class="meta">${started.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} ·
        ${started.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · ${clock(p.durationSec)}</p>
      ${p.sample ? `<p class="meta">Sample: Fajr at the Islamic Center of Frisco, shared with the imam's permission</p>` : ""}
      <div class="ornament"><i></i></div>
      ${
        recited.length
          ? `<div class="chips">${recited.map((s) => `<span class="chip">${esc(SURAH_NAMES[s.surah]!)} ${s.fromAyah}${s.toAyah !== s.fromAyah ? "–" + s.toAyah : ""}</span>`).join("")}</div>`
          : `<p class="meta">No recitation was recognized beyond Al-Fatiha. Dhuhr and Asr, and the last rak'ahs of Maghrib and Isha, are recited silently.</p>`
      }
    </div>`;

  $<HTMLSelectElement>("name").onchange = (e) => update(p, { name: (e.target as HTMLSelectElement).value });
  const del = $<HTMLButtonElement>("delete");
  del.onclick = () => {
    if (del.dataset.armed) {
      deletePrayer(p.id);
      location.hash = "";
      return;
    }
    del.dataset.armed = "1";
    del.textContent = "Tap again to delete";
    setTimeout(() => {
      delete del.dataset.armed;
      del.textContent = "Delete";
    }, 4000);
  };

  let seg = 0;
  for (const rk of p.rakahs) {
    const box = document.createElement("div");
    box.className = "rakah";
    box.innerHTML = `<p class="kicker">Rak'ah ${rk.index}</p>`;
    for (const s of rk.segments) {
      if (s.isFatiha) box.insertAdjacentHTML("beforeend", `<p class="fatiha">Al-Fatiha · ${clock(s.startSec)}</p>`);
      else box.appendChild(segmentCard(p, s, seg++));
    }
    el.appendChild(box);
  }

  const reflect = document.createElement("div");
  reflect.className = "rakah";
  reflect.innerHTML = `<p class="kicker">Prayer reflection</p>`;
  const share = document.createElement("div");
  share.className = "share-box";
  reflect.appendChild(reflectionBox(p, () => renderShare(p, share)));
  reflect.insertAdjacentHTML("beforeend", `<p class="private">Saved in this browser. Private unless you share it.</p>`);
  reflect.appendChild(share);
  el.appendChild(reflect);
  renderShare(p, share);
  el.insertAdjacentHTML("beforeend", `<div class="again"><a class="pill ghost" href="#">Record another prayer</a></div>`);

  // A share still publishing when we got the answer: ask how it ended.
  if (p.shared?.status === "pending" && p.shared.shareId) {
    shareStatus(p.shared.shareId).then(
      (r) => {
        if (r.status === "pending") return;
        const now = update(p, { shared: { ...p.shared!, noteId: r.noteId, published: r.published, status: r.status } });
        renderShare(now, share);
      },
      () => {},
    );
  }
}

function segmentCard(p: SavedPrayer, s: Segment, seg: number): HTMLElement {
  const card = document.createElement("details");
  card.className = "card";
  card.open = true;
  const range = rangeLabel(s.surah, s.fromAyah, s.toAyah);
  card.innerHTML = `<summary class="card-head"><div class="names"><p class="surah">${esc(SURAH_NAMES[s.surah]!)}</p>
    <p class="meta">${range} · ${clock(s.startSec)}</p></div><span class="chev" aria-hidden="true"></span></summary>
    <div class="body"><div class="spinner"></div></div>`;
  const body = card.querySelector<HTMLElement>(".body")!;
  passage(s.surah, s.fromAyah, s.toAyah).then(
    (data) => {
      card.querySelector(".names")!.innerHTML = `<p class="surah">${esc(data.surah.nameSimple)}</p>
        <p class="meta">${esc(data.surah.translatedName)} · ${range} · ${clock(s.startSec)}</p>`;
      card.querySelector(".chev")!.insertAdjacentHTML("beforebegin", `<span class="surah-ar">${esc(data.surah.nameArabic)}</span>`);
      body.innerHTML = data.verses
        .map(
          (v) => `<a class="verse" href="${ayahHash(p.id, seg, v.ayah)}" title="Open this ayah on its own, with your reflection">
            <p class="arabic">${esc(v.textUthmani)} <span class="ayah-num">﴿${v.ayah}﴾</span></p>
            <p class="translation"><span class="n">${v.ayah}.</span> ${esc(v.translation)}</p></a>`,
        )
        .join("");
      body.appendChild(communityReflections(s));
    },
    (e) => (body.innerHTML = `<p class="error">${esc(String(e.message ?? e))}</p>`),
  );
  return card;
}

/** What others reflected on the same ayahs, from QuranReflect. Hidden when there are none. */
function communityReflections(s: Segment): HTMLElement {
  const box = document.createElement("details");
  box.className = "community";
  box.hidden = true;
  reflections(s.surah, s.fromAyah, s.toAyah).then(
    (data) => {
      if (!data.reflections.length) return;
      box.hidden = false;
      box.innerHTML = `<summary class="community-head"><span>See others' reflections</span><span class="chev" aria-hidden="true"></span></summary>`;
      box.ontoggle = () => (box.querySelector("summary span")!.textContent = box.open ? "Others' reflections" : "See others' reflections");
      for (const r of data.reflections) {
        const b = document.createElement("button");
        b.className = "reflection";
        b.innerHTML = `<span class="excerpt">${esc(r.excerpt)}</span>
          <span class="who">${esc(r.author.name)}${r.author.verified ? " ✓" : ""} · ${esc(r.kind)}${r.likes > 0 ? ` · ♡ ${r.likes}` : ""}</span>`;
        b.onclick = () => showReflection(r, s);
        box.appendChild(b);
      }
      box.insertAdjacentHTML("beforeend", `<p class="credit">From QuranReflect by Quran Foundation · tap to read in full</p>`);
    },
    () => {},
  );
  return box;
}

function showReflection(r: Reflection, s: Segment) {
  const d = $<HTMLDialogElement>("sheet");
  const when = new Date(r.publishedAt);
  d.innerHTML = `<div class="sheet-bar"><span></span><button class="link" value="close">Done</button></div>
    <div class="sheet-body">
      <p class="kicker">${esc(SURAH_NAMES[s.surah]!)} ${rangeLabel(s.surah, s.fromAyah, s.toAyah)}</p>
      <p class="full">${esc(r.body ?? r.excerpt).replace(/\n/g, "<br>")}</p>
      <p class="meta">${esc(r.author.name)}${r.author.verified ? " ✓" : ""} · ${esc(r.kind)} · ${isNaN(+when) ? "" : when.toLocaleDateString()}${r.likes ? ` · ♡ ${r.likes}` : ""}</p>
      <p class="credit"><a href="${esc(r.url)}" target="_blank" rel="noopener">Open on QuranReflect</a> · Shared on QuranReflect by Quran Foundation</p>
    </div>`;
  d.querySelector<HTMLButtonElement>("button")!.onclick = () => d.close();
  d.onclick = (e) => e.target === d && d.close();
  d.showModal();
}

// ---- sharing with the community ----
function passagesToShare(p: SavedPrayer): Segment[] {
  const all = p.rakahs.flatMap((r) => r.segments);
  const recited = all.filter((s) => !s.isFatiha);
  return recited.length ? recited : all.filter((s) => s.isFatiha).slice(0, 1);
}
const shareLabel = (s: Segment) => (s.isFatiha ? "Al-Fatiha 1–7" : `${SURAH_NAMES[s.surah]} ${rangeLabel(s.surah, s.fromAyah, s.toAyah)}`);
const noteRange = (s: Segment) => (s.isFatiha ? "1:1-1:7" : `${s.surah}:${s.fromAyah}-${s.surah}:${s.toAyah}`);

function renderShare(p: SavedPrayer, box: HTMLElement) {
  const now = getPrayer(p.id) ?? p;
  const passages = passagesToShare(now);
  if (!passages.length) return void (box.innerHTML = "");
  const body = ($<HTMLTextAreaElement>("results").querySelector("textarea")?.value ?? now.reflection ?? "").trim();
  const shared = now.shared;
  const failed = shared?.status === "failed" && shared.text === body;
  const already = shared && shared.text === body && !failed;
  const name = signedInName();
  box.innerHTML = `
    ${
      already
        ? `<p class="shared">${shared.published ? "✓ Shared with the community on QuranReflect" : shared.status === "pending" ? "Sent to QuranReflect. It may take a minute to appear." : "Saved to your Quran.com notes"}</p>`
        : `<button class="pill primary wide" id="share">Share with the community</button>`
    }
    ${failed ? `<p class="private">Your last share didn't go through. You can try again.</p>` : ""}
    <p class="private">${name === null ? "Sign in with Quran ID to share your reflection on QuranReflect." : `Signed in with Quran ID${name ? ` as ${esc(name)}` : ""} · <button class="link" id="signout">Sign out</button>`}</p>
    <p class="error" id="share-error" hidden></p>`;
  const signout = box.querySelector<HTMLButtonElement>("#signout");
  if (signout) signout.onclick = () => (signOut(), renderShare(p, box));
  const btn = box.querySelector<HTMLButtonElement>("#share");
  if (!btn) return;
  btn.onclick = () => {
    if (body.length < MIN_SHARE) return shareError(box, "Write a little more first: a reflection needs at least a few words to be shared.");
    openShareSheet(now, body, passages, box);
  };
}

function shareError(box: HTMLElement, msg: string) {
  const e = box.querySelector<HTMLElement>("#share-error")!;
  e.textContent = msg;
  e.hidden = false;
}

function openShareSheet(p: SavedPrayer, body: string, passages: Segment[], box: HTMLElement) {
  const d = $<HTMLDialogElement>("sheet");
  const name = signedInName();
  d.innerHTML = `<div class="sheet-bar"><button class="link" id="cancel">Cancel</button><b>Share with the community</b><span></span></div>
    <div class="sheet-body">
      <blockquote class="quote">${esc(body).replace(/\n/g, "<br>")}</blockquote>
      <p class="kicker">Attach to</p>
      ${passages.map((s, i) => `<label class="pick"><input type="checkbox" checked data-i="${i}"> ${esc(shareLabel(s))}</label>`).join("")}
      <p class="private">Others reading reflections on these ayahs will see yours.</p>
      <button class="pill primary wide" id="publish">Share publicly</button>
      <p class="private">${name !== null ? "Posted on QuranReflect under your Quran ID." : "You'll sign in with Quran ID first. It's posted on QuranReflect under your name."}</p>
    </div>`;
  d.querySelector<HTMLButtonElement>("#cancel")!.onclick = () => d.close();
  const publish = d.querySelector<HTMLButtonElement>("#publish")!;
  d.querySelectorAll<HTMLInputElement>("input").forEach(
    (i) => (i.onchange = () => (publish.disabled = !d.querySelector("input:checked"))),
  );
  publish.onclick = async () => {
    const ranges = [...d.querySelectorAll<HTMLInputElement>("input:checked")].map((i) => noteRange(passages[+i.dataset.i!]!));
    d.close();
    await share(p, body, ranges, box);
  };
  d.showModal();
}

/** Shares, signing in first if needed (the page leaves for Quran ID and comes back to resumeShare). */
async function share(p: SavedPrayer, body: string, ranges: string[], box: HTMLElement) {
  const btn = box.querySelector<HTMLButtonElement>("#share");
  if (btn) {
    btn.disabled = true;
    btn.textContent = "Sharing…";
  }
  try {
    const shareId = newShareId();
    const r = await shareReflection(body, ranges, shareId);
    if (!r) return void (await signIn({ kind: "share", id: p.id, body, ranges }));
    update(p, { reflection: body, shared: { text: body, noteId: r.noteId, published: r.published, status: r.status, at: new Date().toISOString(), shareId } });
    renderShare(p, box);
    if (!r.published && r.status !== "pending") {
      shareError(box, "Your reflection was saved to your Quran.com notes, but publishing it to QuranReflect didn't complete. You can publish it from Quran.com.");
    }
  } catch (e) {
    renderShare(p, box);
    shareError(box, `Couldn't share. ${(e as Error).message || "Please try again."}`);
  }
}

/** After returning from Quran ID: carries on with the share that needed the sign-in. */
export async function resumeShare(resume: unknown) {
  const r = resume as { kind?: string; id?: string; body?: string; ranges?: string[] } | null;
  if (r?.kind !== "share" || !r.id || !r.body || !r.ranges) return;
  const p = getPrayer(r.id);
  if (!p) return;
  location.hash = `#prayer=${encodeURIComponent(p.id)}`;
  renderPrayer(p.id);
  const box = $("results").querySelector<HTMLElement>(".share-box");
  if (box) await share(p, r.body, r.ranges, box);
}

// ---- one ayah at a time ----
export function renderReader(id: string, seg: number, ayah: number) {
  const p = getPrayer(id);
  const el = $("reader");
  if (!p) return void (location.hash = "");
  const steps = recitedSteps(p.rakahs);
  const index = Math.max(0, steps.findIndex((s) => s.seg === seg && s.ayah === ayah));
  const step = steps[index];
  if (!step) return void (location.hash = `#prayer=${encodeURIComponent(id)}`);
  const s = step.segment;
  el.innerHTML = `
    <div class="topline"><a class="back" href="#prayer=${encodeURIComponent(id)}">‹ ${esc(prayerTitle(p))}</a></div>
    <div class="reader">
      <p class="kicker">RAK'AH ${step.rakah}</p>
      <h2 class="reader-surah">${esc(SURAH_NAMES[s.surah]!)}</h2>
      <p class="meta">${s.surah}:${step.ayah}</p>
      <div class="ornament"><i></i></div>
      <div class="reader-text"><div class="spinner"></div></div>
      <div class="reader-nav">
        <a class="nav-btn${index === 0 ? " off" : ""}" ${index > 0 ? `href="${ayahHash(id, steps[index - 1]!.seg, steps[index - 1]!.ayah)}"` : ""} aria-label="Previous ayah">‹</a>
        <span class="meta" id="pos">${step.pos} of ${step.len}</span>
        <a class="nav-btn${index === steps.length - 1 ? " off" : ""}" ${index < steps.length - 1 ? `href="${ayahHash(id, steps[index + 1]!.seg, steps[index + 1]!.ayah)}"` : ""} aria-label="Next ayah">›</a>
      </div>
    </div>
    <div class="rakah"><p class="kicker">Prayer reflection</p></div>`;
  const reflect = el.querySelector<HTMLElement>(".rakah:last-child")!;
  reflect.appendChild(reflectionBox(p));
  reflect.insertAdjacentHTML("beforeend", `<p class="private">Private to you. Share it from the prayer summary if you choose.</p>`);
  passage(s.surah, s.fromAyah, s.toAyah).then(
    (data: Passage) => {
      const v = data.verses.find((x) => x.ayah === step.ayah);
      el.querySelector(".reader-surah")!.textContent = data.surah.nameSimple;
      if (!(s.fromAyah === 1 && s.toAyah === data.surah.versesCount)) el.querySelector("#pos")!.textContent = `${step.pos} of ${step.len} recited`;
      el.querySelector(".reader-text")!.innerHTML = v
        ? `<p class="arabic${v.textUthmani.length > 70 ? " long" : ""}">${esc(v.textUthmani)} <span class="ayah-num">﴿${v.ayah}﴾</span></p>
           <p class="meaning">${esc(v.translation)}</p>
           <p class="credit"><a href="https://quran.com/${v.key.replace(":", "/")}" target="_blank" rel="noopener">Read on Quran.com</a></p>`
        : `<p class="error">This ayah isn't available.</p>`;
    },
    (e) => (el.querySelector(".reader-text")!.innerHTML = `<p class="error">${esc(String(e.message ?? e))}</p>`),
  );
}
