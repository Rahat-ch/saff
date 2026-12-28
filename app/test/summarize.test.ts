import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dedupe, levelDb, summarize, type Lock } from "../src/summarize.ts";

// Locks from a compact spec: "1:1-7" adds one lock per ayah, "87:3,87:6" adds single locks; 10 s apart.
function locks(...specs: string[]): Lock[] {
  const out: Lock[] = [];
  for (const spec of specs) {
    for (const part of spec.split(",")) {
      const [surah, range] = part.trim().split(":");
      const [a, b] = range!.split("-").map(Number);
      for (let ayah = a!; ayah <= (b ?? a!); ayah++) out.push({ surah: Number(surah), ayah, timeSec: 0 });
    }
  }
  return out.map((l, i) => ({ ...l, timeSec: i * 10 }));
}

// "1:1-7 | 18:1-7" per rak'ah, for readable assertions.
function shape(specs: string[]) {
  const s = summarize(locks(...specs));
  return s.rakahs.map((r) => r.segments.map((g) => `${g.surah}:${g.fromAyah}-${g.toAyah}`).join(" "));
}

test("dedupe drops consecutive repeats only", () => {
  const l = (surah: number, ayah: number, timeSec: number) => ({ surah, ayah, timeSec });
  assert.deepEqual(dedupe([l(1, 1, 0), l(1, 1, 1), l(1, 2, 2), l(1, 1, 3)]), [l(1, 1, 0), l(1, 2, 2), l(1, 1, 3)]);
});

test("two rak'ahs: Fatiha + surah each", () => {
  assert.deepEqual(shape(["1:1-7", "18:1-7", "1:1-7", "100:1-11"]), ["1:1-7 18:1-7", "1:1-7 100:1-11"]);
});

test("fills forward gaps of up to 8 missing ayahs", () => {
  assert.deepEqual(shape(["1:1-7", "87:1-3,87:6,87:15,87:19"]), ["1:1-7 87:1-19"]);
});

test("a forward jump of more than 8 missing ayahs starts a new segment", () => {
  assert.deepEqual(shape(["1:1-7", "2:1-5,2:20-25"]), ["1:1-7 2:1-5 2:20-25"]);
});

test("a later return to the same surah after Fatiha is a new rak'ah (Al Imran split)", () => {
  assert.deepEqual(shape(["1:1-7", "3:189-195", "1:1-7", "3:195-200"]), ["1:1-7 3:189-195", "1:1-7 3:195-200"]);
});

test("drops a lone single-ayah hit in a surah that appears nowhere else (icf-3 112:3)", () => {
  const s = summarize(locks("1:1-7", "20:1-12", "112:3", "20:13-24", "1:1-7", "87:1-19"));
  assert.deepEqual(
    s.rakahs.map((r) => r.segments.map((g) => `${g.surah}:${g.fromAyah}-${g.toAyah}`)),
    [["1:1-7", "20:1-24"], ["1:1-7", "87:1-19"]],
  );
  assert.deepEqual(s.dropped.map((l) => `${l.surah}:${l.ayah}`), ["112:3"]);
  assert.ok(!s.ayahs.some((l) => l.surah === 112));
});

test("drops a lone hit even when locked several times in a row", () => {
  assert.deepEqual(shape(["1:1-7", "42:47-50", "36:12,36:12", "42:51-53"]), ["1:1-7 42:47-53"]);
});

test("keeps a single-ayah Fatiha run, shown as the whole Fatiha", () => {
  assert.deepEqual(shape(["1:1-7", "18:1-7", "1:2", "100:1-11"]), ["1:1-7 18:1-7", "1:1-7 100:1-11"]);
});

test("keeps a single-ayah run in a surah recited elsewhere (rak'ah 2 continues Ash-Shura)", () => {
  assert.deepEqual(shape(["1:1-7", "42:47-52", "1:1-7", "42:53"]), ["1:1-7 42:47-52", "1:1-7 42:53-53"]);
});

test("drops a single-ayah run of another surah sandwiched inside one surah", () => {
  assert.deepEqual(shape(["1:1-7", "100:1-3", "18:5", "100:4-11", "1:1-7", "18:1-7"]), [
    "1:1-7 100:1-11",
    "1:1-7 18:1-7",
  ]);
});

test("drops a single-ayah jump inside a run and joins the run back up", () => {
  assert.deepEqual(shape(["1:1-7", "18:1-3,18:90,18:4-7"]), ["1:1-7 18:1-7"]);
});

test("repeats and small backtracks inside a segment don't split it", () => {
  assert.deepEqual(shape(["1:1-7", "87:1-5,87:4,87:5-8"]), ["1:1-7 87:1-8"]);
});

test("audio starting mid-surah puts it in rak'ah 1", () => {
  assert.deepEqual(shape(["20:10-24", "1:1-7", "87:1-19"]), ["20:10-24", "1:1-7 87:1-19"]);
});

test("segment times come from the first and last lock", () => {
  const s = summarize(locks("1:1-7", "87:1-3"));
  const [fatiha, alAla] = s.rakahs[0]!.segments;
  assert.deepEqual(fatiha, { surah: 1, fromAyah: 1, toAyah: 7, startSec: 0, endSec: 60, isFatiha: true });
  assert.deepEqual(alAla, { surah: 87, fromAyah: 1, toAyah: 3, startSec: 70, endSec: 90, isFatiha: false });
});

test("empty input gives an empty summary", () => {
  assert.deepEqual(summarize([]), { rakahs: [], ayahs: [], dropped: [] });
});

const at = (spec: string): Lock[] =>
  spec.split(" ").map((s) => {
    const [ref, t] = s.split("@");
    const [surah, ayah] = ref!.split(":").map(Number);
    return { surah: surah!, ayah: ayah!, timeSec: Number(t) };
  });
const segs = (s: ReturnType<typeof summarize>) =>
  s.rakahs.map((r) => r.segments.map((g) => `${g.surah}:${g.fromAyah}-${g.toAyah}`).join(" "));

test("drops two ayahs of an unseen surah locked far apart (icf-1 tail after the prayer)", () => {
  const s = summarize(at("1:4@43 1:7@55 18:1@75 18:7@132 1:3@190 1:7@204 100:2@226 100:11@262 112:2@347 112:3@444"));
  assert.deepEqual(segs(s), ["1:1-7 18:1-7", "1:1-7 100:2-11"]);
  assert.deepEqual(s.dropped.map((l) => `${l.surah}:${l.ayah}`), ["112:2", "112:3"]);
});

test("drops backward single hits of an unseen surah (icf-4 tail)", () => {
  const s = summarize(at("1:3@69 1:7@85 42:49@109 42:50@123 42:51@141 42:53@184 1:3@230 1:7@242 42:50@266 42:51@277 42:52@303 42:53@348 112:3@506 112:2@525"));
  assert.deepEqual(segs(s), ["1:1-7 42:49-53", "1:1-7 42:50-53"]);
});

test("keeps a short surah whose ayahs come in quick succession", () => {
  const s = summarize(at("1:1@0 1:7@30 112:2@40 112:3@44 1:1@120 1:7@150 113:1@160 113:2@163 113:5@170"));
  assert.deepEqual(segs(s), ["1:1-7 112:2-3", "1:1-7 113:1-5"]);
});

// ---- Al-Fatiha whole, and surah openings tilawa locked late ----

// Loudness per second: quiet (-55 dBFS) everywhere except the [from, to) stretches, which are voiced (-38).
function levels(totalSec: number, ...voiced: [number, number][]): number[] {
  return Array.from({ length: totalSec }, (_, t) => (voiced.some(([a, b]) => t >= a && t < b) ? -38 : -55));
}

test("Al-Fatiha is always shown whole", () => {
  const s = summarize(at("1:4@45 1:7@55 20:2@81 20:3@85 20:4@90"));
  assert.deepEqual(segs(s), ["1:1-7 20:2-4"]);
});

test("a surah locked at ayah 2 starts at 1 when someone was reciting just before (icf-3 Ta-Ha)", () => {
  const s = summarize(at("1:4@45 1:7@55 20:2@81 20:3@85 20:4@90"), { levels: levels(300, [40, 56], [77, 300]) });
  assert.deepEqual(segs(s), ["1:1-7 20:1-4"]);
});

test("not extended when the seconds before the first lock are silent", () => {
  const s = summarize(at("1:4@45 1:7@55 20:2@81 20:3@85 20:4@90"), { levels: levels(300, [40, 56], [81, 300]) });
  assert.deepEqual(segs(s), ["1:1-7 20:2-4"]);
});

test("not extended without loudness (the old behaviour)", () => {
  assert.deepEqual(segs(summarize(at("1:7@55 87:3@80 87:4@84 87:5@88"))), ["1:1-7 87:3-5"]);
});

test("ayah 3 needs two voiced seconds in the lead-in", () => {
  const lks = at("1:7@55 87:3@80 87:4@84 87:5@88");
  assert.deepEqual(segs(summarize(lks, { levels: levels(210, [79, 210]) })), ["1:1-7 87:3-5"]);
  assert.deepEqual(segs(summarize(lks, { levels: levels(210, [74, 210]) })), ["1:1-7 87:1-5"]);
});

test("an imam starting mid-surah is left alone (icf-2 Al Imran 189)", () => {
  const s = summarize(at("1:3@60 1:7@75 3:189@90 3:190@100 3:191@110"), { levels: levels(160, [50, 160]) });
  assert.deepEqual(segs(s), ["1:1-7 3:189-191"]);
});

test("the lead-in never reaches back into the previous passage", () => {
  // Voiced right up to 20:2, but the Fatiha's last lock is at 79: only 80..81 is lead-in, and 80 is quiet.
  const s = summarize(at("1:4@60 1:7@79 20:2@81 20:3@85 20:4@90"), { levels: levels(300, [50, 80], [81, 300]) });
  assert.deepEqual(segs(s), ["1:1-7 20:2-4"]);
});

test("another surah just before a Fatiha locked late is misheard Fatiha (icf-3 112:2-3)", () => {
  const s = summarize(at("1:4@45 1:7@55 20:2@81 20:3@85 20:4@90 112:2@302 112:3@303 1:4@308 1:7@319 87:2@340 87:3@343 87:4@346"));
  assert.deepEqual(segs(s), ["1:1-7 20:2-4", "1:1-7 87:2-4"]);
  assert.deepEqual(s.dropped.map((l) => `${l.surah}:${l.ayah}`), ["112:2", "112:3"]);
});

test("a misheard Fatiha joined to an earlier lone hit of the same surah: both go (icf-3 lite, 112:3 at 4:40)", () => {
  const s = summarize(at("1:4@45 1:7@55 20:2@81 20:3@85 20:4@90 112:3@280 112:2@303 112:3@303.4 1:3@308 1:5@311 87:2@340 87:3@343 87:4@346"));
  assert.deepEqual(segs(s), ["1:1-7 20:2-4", "1:1-7 87:2-4"]);
});

test("a surah ending well before the next Fatiha is kept", () => {
  const s = summarize(at("1:1@0 1:7@30 112:1@50 112:4@60 1:4@120 1:7@130"));
  assert.deepEqual(segs(s), ["1:1-7 112:1-4", "1:1-7"]);
});

// Jumu'ah, 11 Dec 2026: the phone heard recitation only ~6 dB above the quiet between rak'ahs (PA + room noise).
const jumuah = JSON.parse(readFileSync(new URL("./fixtures/jumuah-2026-12-11.json", import.meta.url), "utf8")) as {
  locks: Lock[];
  levels: number[];
};

test("a low-contrast recording still extends a surah locked at ayah 2 (Jumu'ah 11 Dec: Al-Ikhlas)", () => {
  assert.deepEqual(segs(summarize(jumuah.locks, { levels: jumuah.levels })), ["1:1-7 2:284-286", "1:1-7 112:1-4"]);
});

test("a flat recording (no voice anywhere) doesn't extend", () => {
  const flat = Array.from({ length: 300 }, (_, t) => -50 + (t % 3) * 0.5);
  assert.deepEqual(segs(summarize(at("1:4@45 1:7@55 20:2@81 20:3@85 20:4@90"), { levels: flat })), ["1:1-7 20:2-4"]);
});

test("levelDb", () => {
  assert.equal(levelDb(new Float32Array(16000)), -120);
  assert.ok(Math.abs(levelDb(new Float32Array(16000).fill(0.5)) - -6.02) < 0.01);
});

// Fajr, Friday 11 Dec 2026 (iPhone, lite): As-Sajdah's opening locked as Al-Baqarah 2:2-3, then 32:3 onwards.
const sajdahFajr = "1:3@29 1:7@44.7 2:2@78.5 2:3@85.5 32:3@89.6 32:4@115.9 32:5@151.6 32:14@324.6 32:15@345 32:16@370.6 32:22@514";

test("a look-alike opening of another surah is As-Sajdah misheard (Fajr 11 Dec: 2:2-3 then 32:3-22)", () => {
  const s = summarize(at(sajdahFajr), { levels: levels(600, [25, 46], [76, 520]) });
  assert.deepEqual(segs(s), ["1:1-7 32:1-22"]);
  assert.deepEqual(s.dropped.map((l) => `${l.surah}:${l.ayah}`), ["2:2", "2:3"]);
});

test("without loudness the misheard opening still goes, and As-Sajdah starts where it was locked", () => {
  assert.deepEqual(segs(summarize(at(sajdahFajr))), ["1:1-7 32:3-22"]);
});

test("the sajdah of recitation (prostrating after 32:15) doesn't split the surah", () => {
  const s = summarize(at("1:3@29 1:7@44.7 32:3@89.6 32:4@115.9 32:13@294.5 32:14@324.6 32:15@345 32:16@370.6 32:22@514"));
  assert.deepEqual(segs(s), ["1:1-7 32:3-22"]);
});

test("a whole short surah followed by the next one from its first ayah is kept (112 then 113)", () => {
  const s = summarize(at("1:1@0 1:7@30 112:1@40 112:2@43 112:3@46 112:4@49 113:1@55 113:2@58 113:3@61 113:4@64 113:5@67"));
  assert.deepEqual(segs(s), ["1:1-7 112:1-4 113:1-5"]);
});

test("a passage ending at a high ayah before another surah is kept", () => {
  const s = summarize(at("1:1@0 1:7@30 59:22@40 59:23@50 59:24@60 87:2@70 87:3@73 87:4@76"));
  assert.deepEqual(segs(s), ["1:1-7 59:22-24 87:2-4"]);
});

// ---- One long ayah as the whole recitation, and a new Fatiha with no surah between ----

/** `n` words of one ayah, one a second from `t`. */
const words = (surah: number, ayah: number, n: number, t: number): Lock[] =>
  Array.from({ length: n }, (_, i) => ({ surah, ayah, word: i + 1, timeSec: t + i }));

const maghrib = JSON.parse(readFileSync(new URL("./fixtures/maghrib-2026-12-26.json", import.meta.url), "utf8")) as Record<
  "iphone" | "android",
  { locks: Lock[]; levels: number[] }
>;

test("one long ayah recited on its own is kept (Maghrib 26 Dec: 2:286)", () => {
  const android = summarize(maghrib.android.locks, { levels: maghrib.android.levels });
  assert.deepEqual(segs(android), ["1:1-7 2:286-286", "1:1-7 107:1-7"]);
  const ayah = android.rakahs[0]!.segments[1]!;
  // Ends at its last word, not at tilawa's re-lock of that word during the sujood.
  assert.ok(ayah.endSec > 160 && ayah.endSec < 170, `ended at ${ayah.endSec}`);
  const iphone = segs(summarize(maghrib.iphone.locks, { levels: maghrib.iphone.levels }));
  // The iPhone also locked 3 words of 4:15-16 in the first 9 seconds, before the prayer.
  assert.deepEqual(iphone, ["1:1-7 2:286-286", "1:1-7 107:1-7"]);
});

test("a few words of one ayah are still a false hit, however often re-locked", () => {
  const few = words(47, 16, 4, 60);
  const s = summarize([...at("1:1@0 1:7@30"), ...few, ...few.map((l) => ({ ...l, timeSec: l.timeSec + 20 }))]);
  assert.deepEqual(segs(s), ["1:1-7"]);
});

test("a second Fatiha with no surah recognized between starts a new rak'ah", () => {
  assert.deepEqual(segs(summarize(at("1:3@70 1:5@75 1:7@84 1:5@230 1:6@235 1:7@240 107:2@263 107:3@268"))), ["1:1-7", "1:1-7 107:2-3"]);
});

test("stepping back inside one Fatiha doesn't", () => {
  assert.deepEqual(segs(summarize(at("1:3@70 1:7@84 1:5@104 1:6@108 1:7@112"))), ["1:1-7"]);
});

test("a scrap of a surah before the first Fatiha is a false hit; a passage joined midway is kept", () => {
  assert.deepEqual(segs(summarize(at("4:15@5 4:16@8 1:1@60 1:7@84"))), ["1:1-7"]);
  assert.deepEqual(segs(summarize(at("87:17@5 87:18@9 87:19@14 1:1@60 1:7@84"))), ["87:17-19", "1:1-7"]);
  assert.deepEqual(segs(summarize([...words(2, 286, 20, 5), ...at("1:1@90 1:7@120")])), ["2:286-286", "1:1-7"]);
});

const wordAt = (surah: number, ayah: number, timeSec: number, word: number): Lock => ({ surah, ayah, timeSec, word });
const spoken = (surah: number, ayah: number, from: number, words: number) =>
  Array.from({ length: words }, (_, i) => wordAt(surah, ayah, from + i, i + 1));
const fatihaAt = (t: number) => [4, 5, 6, 7].flatMap((a, i) => spoken(1, a, t + i * 4, 2));
const surahs = (locks: Lock[]) => summarize(locks).rakahs.map((r) => r.segments.map((s) => s.surah));

test("a few words of a tiny surah right after Al-Fatiha count (Jumu'ah 25 Dec 2026: 108:3, then a false 109:1)", () => {
  const locks = [...fatihaAt(50), ...spoken(108, 3, 82, 3), ...spoken(109, 1, 112, 2), ...fatihaAt(140), ...spoken(112, 3, 180, 3), ...spoken(112, 4, 184, 4)];
  assert.deepEqual(surahs(locks), [[1, 108], [1, 112]]);
});

test("...but not with fewer words, much later, for a longer surah, or before a passage that was followed", () => {
  assert.deepEqual(surahs([...fatihaAt(50), ...spoken(108, 3, 82, 2)]), [[1]]);
  assert.deepEqual(surahs([...fatihaAt(50), ...spoken(108, 3, 120, 3)]), [[1]]);
  assert.deepEqual(surahs([...fatihaAt(50), ...spoken(88, 3, 82, 3)]), [[1]]);
  assert.deepEqual(surahs([...fatihaAt(50), ...spoken(108, 3, 70, 3), ...[7, 8, 9].map((a, i) => wordAt(20, a, 90 + i * 5, 1))]), [[1, 20]]);
  assert.deepEqual(surahs(spoken(110, 3, 6, 4)), []);
});
