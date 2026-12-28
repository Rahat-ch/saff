import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  STOP_AFTER_SILENT_NO_SURAH_SEC,
  STOP_AFTER_SILENT_SEC as T,
  isExcluded,
  isRamadanNight,
  lastNewWordSec,
  recitationOverAt,
  recitedRakahs,
  stopContext,
  type StopContext,
  type WordLock,
} from "../src/endOfRecitation.ts";

// An evening outside Ramadan, Isha time.
const ISHA: StopContext = { startedAt: new Date(2026, 11, 11, 20, 15), ramadanNight: false };

/** Locks for ayahs `from..to` of `surah`, 3 words each, one word every 2 s from `t`. Returns [locks, end time]. */
function recite(surah: number, from: number, to: number, t: number): [WordLock[], number] {
  const out: WordLock[] = [];
  for (let ayah = from; ayah <= to; ayah++) {
    for (let word = 1; word <= 3; word++, t += 2) out.push({ surah, ayah, word, timeSec: t });
  }
  return [out, t];
}

/** A prayer from passages in order, with `gap` seconds of no locks between passages. */
function prayer(passages: [number, number, number][], gap = 30, start = 5): WordLock[] {
  const out: WordLock[] = [];
  let t = start;
  for (const [s, a, b] of passages) {
    const [locks, end] = recite(s, a, b, t);
    out.push(...locks);
    t = end + gap;
  }
  return out;
}

/** The first whole second at which the detector fires, replaying the locks second by second up to `untilSec`. */
function firstStop(locks: WordLock[], untilSec: number, ctx = ISHA): { at: number; now: number } | null {
  for (let now = 0; now <= untilSec; now++) {
    const at = recitationOverAt(
      locks.filter((l) => l.timeSec <= now),
      now,
      ctx,
    );
    if (at !== null) return { at, now };
  }
  return null;
}

const TWO_RAKAHS: [number, number, number][] = [
  [1, 1, 7],
  [87, 1, 19],
  [1, 1, 7],
  [100, 1, 11],
];

test("two recited rak'ahs stop T seconds after the last new word", () => {
  const locks = prayer(TWO_RAKAHS);
  const last = locks[locks.length - 1]!.timeSec;
  assert.equal(recitedRakahs(locks), 2);
  assert.equal(recitationOverAt(locks, last + T - 1, ISHA), null);
  assert.equal(recitationOverAt(locks, last + T, ISHA), last + T);
  assert.deepEqual(firstStop(locks, last + 200), { at: last + T, now: last + T });
});

test("a re-lock of the same word 91 s later doesn't delay the stop (icf-4)", () => {
  const locks = prayer([
    [1, 1, 7],
    [42, 47, 50],
    [1, 1, 7],
    [42, 51, 53],
  ]);
  const last = locks[locks.length - 1]!;
  const relock = { ...last, timeSec: last.timeSec + 91 };
  assert.equal(lastNewWordSec([...locks, relock]), last.timeSec);
  assert.equal(firstStop([...locks, relock], last.timeSec + 300)?.at, last.timeSec + T);
});

test("a different word of the same ayah is new", () => {
  const l = (word: number, timeSec: number): WordLock => ({ surah: 87, ayah: 19, word, timeSec });
  assert.equal(lastNewWordSec([l(1, 10), l(1, 20), l(2, 30), l(2, 95)]), 30);
  assert.equal(lastNewWordSec([]), null);
});

test("a latecomer who hears only rak'ah 2 never stops", () => {
  const locks = prayer([
    [1, 1, 7],
    [100, 1, 11],
  ]);
  assert.equal(recitedRakahs(locks), 1);
  assert.equal(firstStop(locks, 900), null);
});

test("a latecomer who joins mid-surah in rak'ah 1 never stops", () => {
  // No Fatiha before the first surah, so rak'ah 1 doesn't count.
  const locks = prayer([
    [87, 10, 19],
    [1, 1, 7],
    [100, 1, 11],
  ]);
  assert.equal(recitedRakahs(locks), 1);
  assert.equal(firstStop(locks, 900), null);
});

test("one recited rak'ah and a 45 s pause doesn't stop", () => {
  const locks = prayer([
    [1, 1, 7],
    [87, 1, 19],
  ]);
  const last = locks[locks.length - 1]!.timeSec;
  assert.equal(recitationOverAt(locks, last + 45, ISHA), null);
  assert.equal(recitationOverAt(locks, last + 600, ISHA), null);
});

test("a 40 s sajdah inside rak'ah 2 doesn't stop", () => {
  const [a] = recite(1, 1, 7, 5);
  const [b, tb] = recite(96, 1, 19, 50);
  const [c, tc] = recite(1, 1, 7, tb + 40);
  const [d, td] = recite(99, 1, 4, tc + 10);
  const [e] = recite(99, 5, 8, td + 40); // the 40 s gap, mid-surah
  const locks = [...a, ...b, ...c, ...d, ...e];
  const last = e[e.length - 1]!.timeSec;
  const stop = firstStop(locks, last + 300);
  assert.ok(stop && stop.at > last, `stopped at ${stop?.at}, last word at ${last}`);
});

test("a clear Fatiha counts as a recited rak'ah when its surah wasn't recognized (Jumu'ah 25 Dec, rak'ah 1)", () => {
  const locks = prayer([[1, 1, 7], [1, 1, 7], [112, 1, 4]], 80);
  const last = locks[locks.length - 1]!.timeSec;
  assert.equal(recitedRakahs(locks), 2);
  assert.equal(firstStop(locks, last + 300)?.at, last + T);
});

test("with no surah recognized in the last rak'ah, it waits longer: the imam may still be reciting", () => {
  // Rak'ah 2 has a Fatiha and a single stray ayah of another surah.
  const locks = prayer([[1, 1, 7], [87, 1, 19], [1, 1, 7], [112, 3, 3]]);
  const last = locks[locks.length - 1]!.timeSec;
  assert.equal(recitedRakahs(locks), 2);
  assert.equal(recitationOverAt(locks, last + T, ISHA), null);
  assert.equal(firstStop(locks, last + 400)?.at, last + STOP_AFTER_SILENT_NO_SURAH_SEC);
});

test("a scrap of Al-Fatiha doesn't make a recited rak'ah", () => {
  const locks = prayer([[1, 1, 7], [87, 1, 19], [1, 6, 7]], 80);
  assert.equal(recitedRakahs(locks), 1);
  assert.equal(firstStop(locks, 900), null);
});

const maghrib = JSON.parse(readFileSync(new URL("./fixtures/maghrib-2026-12-26.json", import.meta.url), "utf8"));
for (const phone of ["iphone", "android"] as const) {
  test(`Maghrib 26 Dec stops 90 s after Al-Ma'un, not after 2:286 (${phone})`, () => {
    const { locks, durationSec } = maghrib[phone] as { locks: WordLock[]; durationSec: number };
    const stop = firstStop(locks, durationSec);
    assert.ok(stop && stop.at > 375 && stop.at < 385, `stopped at ${stop?.at}`);
  });
}

test("Tarawih, Qiyam, Eid and Ramadan nights never stop", () => {
  const locks = prayer(TWO_RAKAHS);
  const end = locks[locks.length - 1]!.timeSec + 600;
  for (const name of ["Tarawih", "Taraweeh", "tarāwīh", "Qiyam", "Qiyaam", "Tahajjud", "Witr", "Eid", "Eid al-Fitr"]) {
    assert.equal(firstStop(locks, end, { ...ISHA, name }), null, name);
  }
  assert.equal(firstStop(locks, end, { ...ISHA, ramadanNight: true }), null, "Ramadan night");
  assert.equal(firstStop(locks, end, { startedAt: new Date(2026, 11, 11, 2, 30), ramadanNight: false }), null, "2:30 am");
  for (const name of ["Isha", "Maghrib", "Fajr", "Jumu'ah", "Friday"]) assert.equal(isExcluded({ ...ISHA, name }), false, name);
});

test("Ramadan nights: from the Isha hour before each fast until Fajr", () => {
  // Ramadan 1448 (Umm al-Qura): first fast 8 Feb 2027, last fast 8 Mar 2027.
  assert.equal(isRamadanNight(new Date(2027, 1, 7, 20, 30)), true, "eve of the first fast");
  assert.equal(isRamadanNight(new Date(2027, 1, 5, 20, 30)), false, "three nights before (one day of sighting slack)");
  assert.equal(isRamadanNight(new Date(2027, 1, 15, 21, 0)), true, "mid-Ramadan Isha");
  assert.equal(isRamadanNight(new Date(2027, 1, 15, 3, 0)), true, "mid-Ramadan before Fajr");
  assert.equal(isRamadanNight(new Date(2027, 1, 15, 18, 30)), false, "Maghrib");
  assert.equal(isRamadanNight(new Date(2027, 1, 15, 5, 30)), false, "Fajr");
  assert.equal(isRamadanNight(new Date(2027, 2, 12, 20, 30)), false, "after Eid");
  assert.equal(isRamadanNight(new Date(2026, 11, 11, 20, 30)), false, "December 2026");
  assert.equal(isRamadanNight(new Date(2040, 5, 1, 20, 30)), true, "past the table: keep listening");
  assert.equal(stopContext(new Date(2027, 1, 15, 21, 0)).ramadanNight, true);
});
