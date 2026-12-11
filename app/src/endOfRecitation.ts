// When is the recited part of a prayer over? In Fajr, Maghrib, Isha and Jumu'ah nothing is recited aloud after the
// second rak'ah's recitation, so analysis (and later, the mic) can stop there. Pure functions, tested in
// test/endOfRecitation.test.ts. Research and measurements: docs/research/silent-rakahs-stop-early-2026-12-11.md.
//
// Every rule fails toward listening: when in doubt, return null and keep going.
import { FATIHA, MAX_TWO_AYAH_SPAN_SEC, summarize, type Lock, type SummarizeOptions } from "./summarize.ts";
import { prayerName } from "./surahs.ts";

/** Seconds without a new word before the recitation counts as over. Tune on recordings; never below ~2x the longest
 * gap inside the recitation (47 s on the ICF recordings, at a rak'ah transition). */
export const STOP_AFTER_SILENT_SEC = 90;
/** Recited (aloud) rak'ahs in Fajr, Maghrib, Isha and Jumu'ah. */
export const MIN_RECITED_RAKAHS = 2;

/** A lock with the word tilawa locked onto, so a re-lock of the same word can be told from a new word. */
export interface WordLock extends Lock {
  word?: number;
}

export interface StopContext {
  /** The name the user gave the prayer, if any. */
  name?: string;
  startedAt: Date;
  /** A Ramadan night (the Isha hour until Fajr), when Isha runs into Tarawih and Witr: see `isRamadanNight`. */
  ramadanNight: boolean;
}

/** Prayers with more than two recited rak'ahs, or recited rak'ahs after a taslim: never stop early. */
const EXCLUDED_NAME = /tara+w[ie]+h|qiya+m|tahajjud|witr|\b['ʿ]?[ei]?id\b/i;
/** Lower case without diacritics (tarāwīḥ → tarawih). */
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Whether Saff must keep listening whatever it hears: Tarawih, Qiyam, Eid, the Qiyam hours, Ramadan nights. */
export function isExcluded(ctx: StopContext): boolean {
  if (ctx.name && EXCLUDED_NAME.test(plain(ctx.name))) return true;
  if (prayerName(ctx.startedAt) === "Qiyam") return true;
  return ctx.ramadanNight;
}

const key = (l: WordLock) => `${l.surah}:${l.ayah}:${l.word ?? ""}`;

/**
 * Time (s) of the last lock on a word other than the one before it. tilawa re-emits the last word 27-91 s after the
 * imam stops (all four ICF recordings), so a plain "last lock" would push the stop back by as much.
 */
export function lastNewWordSec(locks: WordLock[]): number | null {
  let last: number | null = null;
  let prev = "";
  for (const l of locks) {
    const k = key(l);
    if (k !== prev) last = l.timeSec;
    prev = k;
  }
  return last;
}

/**
 * Rak'ahs that were recited aloud and recognized: a Fatiha segment plus a strong passage of another surah
 * (3+ ayahs, or 2 ayahs within MAX_TWO_AYAH_SPAN_SEC), by summarize's rules.
 */
export function recitedRakahs(locks: Lock[], options: SummarizeOptions = {}): number {
  const { rakahs, ayahs } = summarize(locks, options);
  return rakahs.filter((r) => {
    if (!r.segments.some((s) => s.isFatiha)) return false;
    return r.segments.some((s) => {
      if (s.surah === FATIHA) return false;
      const seen = ayahs.filter((l) => l.surah === s.surah && l.timeSec >= s.startSec && l.timeSec <= s.endSec);
      const n = new Set(seen.map((l) => l.ayah)).size;
      return n >= 3 || (n === 2 && seen[seen.length - 1]!.timeSec - seen[0]!.timeSec <= MAX_TWO_AYAH_SPAN_SEC);
    });
  }).length;
}

/**
 * The time (s) at which nothing more will be recited, or null if that can't be known yet. Non-null only when the
 * prayer isn't excluded, at least MIN_RECITED_RAKAHS were recited, and STOP_AFTER_SILENT_SEC have passed (by
 * `nowSec`, seconds of audio heard) since the last new word.
 */
export function recitationOverAt(locks: WordLock[], nowSec: number, ctx: StopContext): number | null {
  if (isExcluded(ctx)) return null;
  const last = lastNewWordSec(locks);
  if (last === null) return null;
  const at = last + STOP_AFTER_SILENT_SEC;
  if (nowSec < at) return null;
  // Only now run the summary (the costlier check), at most once per call.
  return recitedRakahs(locks) >= MIN_RECITED_RAKAHS ? at : null;
}

// First day of Ramadan (Umm al-Qura calendar, from Intl's islamic-umalqura) and its length in days. A table rather
// than Intl at runtime: Hermes' support for non-Gregorian calendars isn't something to bet a prayer on.
const RAMADAN: [string, number][] = [
  ["2026-02-18", 30],
  ["2027-02-08", 29],
  ["2028-01-28", 29],
  ["2029-01-16", 29],
  ["2030-01-05", 30],
  ["2030-12-26", 29],
  ["2031-12-16", 29],
  ["2032-12-04", 30],
  ["2033-11-23", 30],
  ["2034-11-12", 30],
  ["2035-11-01", 30],
];
/** Local moon sighting can start or end Ramadan a day off Umm al-Qura: widen each side by this many days. */
const SIGHTING_SLACK_DAYS = 1;
/** prayerName's hours: Isha from 19:30, Fajr from 4:00. */
const ISHA_HOUR = 19.5;
const FAJR_HOUR = 4;

const dayNumber = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / 864e5);

/** Whether a fast day (local calendar date) is in Ramadan, give or take SIGHTING_SLACK_DAYS. Outside the table: yes. */
function isRamadanDay(y: number, m: number, d: number): boolean {
  const day = dayNumber(y, m, d);
  const first = RAMADAN[0]![0].split("-").map(Number);
  const last = RAMADAN[RAMADAN.length - 1]!;
  const end = last[0].split("-").map(Number);
  // Past the table, fail toward listening.
  if (day < dayNumber(first[0]!, first[1]! - 1, first[2]!) - 30 || day > dayNumber(end[0]!, end[1]! - 1, end[2]!) + 60) return true;
  return RAMADAN.some(([start, days]) => {
    const [sy, sm, sd] = start.split("-").map(Number);
    const s = dayNumber(sy!, sm! - 1, sd!);
    return day >= s - SIGHTING_SLACK_DAYS && day <= s + days - 1 + SIGHTING_SLACK_DAYS;
  });
}

/**
 * A Ramadan night: from the Isha hour until Fajr, on a night before a fast day (the first Tarawih is the evening
 * before the first fast; Eid eve has none). Local time.
 */
export function isRamadanNight(d: Date): boolean {
  const h = d.getHours() + d.getMinutes() / 60;
  if (h >= ISHA_HOUR) {
    const next = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    return isRamadanDay(next.getFullYear(), next.getMonth(), next.getDate());
  }
  if (h < FAJR_HOUR) return isRamadanDay(d.getFullYear(), d.getMonth(), d.getDate());
  return false;
}

/** The stop context for a prayer that started at `startedAt`. */
export function stopContext(startedAt: Date, name?: string): StopContext {
  return { name, startedAt, ramadanNight: isRamadanNight(startedAt) };
}
