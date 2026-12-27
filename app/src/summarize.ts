// Turns the ayahs tilawa locked onto into a per-rak'ah summary of what the imam recited.
// Pure functions: no I/O, so the rules can be unit-tested on hand-made inputs.

export interface Lock {
  surah: number;
  ayah: number;
  timeSec: number;
  /** The word tilawa locked onto (1-based in the ayah), when known. */
  word?: number;
}

export interface Segment {
  surah: number;
  fromAyah: number;
  toAyah: number;
  startSec: number;
  endSec: number;
  isFatiha: boolean;
}

export interface Rakah {
  index: number;
  segments: Segment[];
}

export interface Summary {
  rakahs: Rakah[];
  /** Locks kept after dropping likely false hits, in time order. */
  ayahs: Lock[];
  /** Locks dropped as likely false hits. */
  dropped: Lock[];
}

export interface SummarizeOptions {
  /**
   * Loudness of the recording, one dBFS value per second (see `levelDb`). Lets a surah whose first ayah or two
   * weren't recognized start at ayah 1 when someone was audibly reciting just before. Without it, no surah is
   * extended.
   */
  levels?: number[];
}

export const FATIHA = 1;
export const FATIHA_AYAHS = 7;
/** Up to this many missing ayahs between two locks are filled in when the imam moved forward. */
export const MAX_GAP = 8;

/** Which words of its ayah a deduped lock stands for, and when the last new one was heard. */
type Heard = Map<Lock, { words: Set<number>; lastSec: number }>;

function heardWords(locks: Lock[]): Heard {
  return new Map(locks.map((l) => [l, { words: new Set(l.word === undefined ? [] : [l.word]), lastSec: l.timeSec }]));
}

/** Drops consecutive locks on the same ayah, keeping the first (earliest) one, which takes over the words heard. */
export function dedupe(locks: Lock[], heard?: Heard): Lock[] {
  const out: Lock[] = [];
  for (const l of locks) {
    const last = out[out.length - 1];
    if (!last || last.surah !== l.surah || last.ayah !== l.ayah) {
      out.push(l);
      continue;
    }
    const into = heard?.get(last);
    const from = heard?.get(l);
    if (!into || !from) continue;
    const before = into.words.size;
    for (const w of from.words) into.words.add(w);
    // tilawa re-emits the last word long after the imam stops; only a new word moves the end.
    if (into.words.size > before) into.lastSec = from.lastSec;
  }
  return out;
}

/** Consecutive locks in the same surah. */
function runsOf(locks: Lock[]): Lock[][] {
  const runs: Lock[][] = [];
  for (const l of locks) {
    const run = runs[runs.length - 1];
    if (run && run[0]!.surah === l.surah) run.push(l);
    else runs.push([l]);
  }
  return runs;
}

/**
 * Stepping back inside Al-Fatiha after this many seconds is the next rak'ah's Fatiha (the surah between wasn't
 * recognized). Repeats and re-locks inside one Fatiha step back within ~20 s; the next rak'ah's Fatiha came 70 s or
 * more later on every saved recording (surah, ruku and two sujood lie between).
 */
export const NEW_FATIHA_GAP_SEC = 40;

/**
 * Splits one run into segments. An ayah inside the current segment is a repeat; a forward step of at most
 * MAX_GAP missing ayahs extends it; anything else (a step back, a big jump, or a new Fatiha) starts a new segment.
 */
function segmentsOfRun(run: Lock[]): Lock[][] {
  const segs: Lock[][] = [];
  let from = 0;
  let to = 0;
  for (const l of run) {
    const seg = segs[segs.length - 1];
    const last = seg?.[seg.length - 1];
    const newFatiha =
      last !== undefined && l.surah === FATIHA && l.ayah < last.ayah && l.timeSec - last.timeSec >= NEW_FATIHA_GAP_SEC;
    if (newFatiha) {
      segs.push([l]);
      from = to = l.ayah;
    } else if (seg && l.ayah >= from && l.ayah <= to) seg.push(l);
    else if (seg && l.ayah > to && l.ayah - to - 1 <= MAX_GAP) {
      seg.push(l);
      to = l.ayah;
    } else {
      segs.push([l]);
      from = to = l.ayah;
    }
  }
  return segs;
}

const distinctAyahs = (locks: Lock[]) => new Set(locks.map((l) => l.ayah)).size;

/** Two locked ayahs further apart than this don't make a believable two-ayah passage on their own. */
export const MAX_TWO_AYAH_SPAN_SEC = 60;

/**
 * This many different words of one ayah make a believable passage on their own: an imam may recite a single long ayah
 * (Maghrib 26 Dec 2026: 2:286, 43 words heard). False hits on the saved recordings had at most 4.
 */
export const MIN_WORDS_ONE_AYAH = 10;

/**
 * Enough evidence on its own that the imam recited this passage: 3+ ayahs, 2 ayahs in quick succession, or one ayah
 * followed word by word.
 */
function isStrong(seg: Lock[], heard: Heard): boolean {
  const n = distinctAyahs(seg);
  if (n === 1) return new Set(seg.flatMap((l) => [...(heard.get(l)?.words ?? [])])).size >= MIN_WORDS_ONE_AYAH;
  return n >= 3 || (n === 2 && seg[seg.length - 1]!.timeSec - seg[0]!.timeSec <= MAX_TWO_AYAH_SPAN_SEC);
}

/**
 * A passage before the prayer's first Fatiha is only believable from someone who joined mid-surah: 3+ ayahs, or
 * MIN_WORDS_ONE_AYAH words. Less is the iqamah or the crowd misheard (Maghrib 26 Dec 2026: 3 words of 4:15-16 in the
 * first 9 seconds). A recording with no Fatiha at all is left alone.
 */
function strayBeforeFatiha(locks: Lock[], heard: Heard): Set<Lock> {
  const out = new Set<Lock>();
  const first = locks.findIndex((l) => l.surah === FATIHA);
  if (first <= 0) return out;
  for (const seg of runsOf(locks.slice(0, first)).flatMap(segmentsOfRun)) {
    const words = new Set(seg.flatMap((l) => [...(heard.get(l)?.words ?? [])].map((w) => `${l.ayah}:${w}`))).size;
    if (distinctAyahs(seg) < 3 && words < MIN_WORDS_ONE_AYAH) for (const l of seg) out.add(l);
  }
  return out;
}

/** Surahs of at most 6 ayahs near the end of the Quran: over in seconds, so tilawa may catch only a few words. */
export const TINY_SURAHS: ReadonlySet<number> = new Set([97, 103, 105, 106, 108, 109, 110, 111, 112, 113, 114]);
/** ...a scrap of one counts when it starts this soon after Al-Fatiha (first locks came 1-28 s after, on all recordings) */
export const TINY_SURAH_AFTER_FATIHA_SEC = 40;
/** ...with at least this many different words. */
export const MIN_WORDS_TINY_SURAH = 3;

/**
 * Scraps of a tiny surah that are believable because of where they are: the first thing heard after Al-Fatiha, with
 * no strong passage in the rest of the rak'ah. (Jumu'ah 25 Dec 2026: 3 words of 108:3, 19 s after the Fatiha.) The
 * false hits on tiny surahs in the saved recordings all came after another surah, or with no Fatiha before them.
 */
function tinySurahsAfterFatiha(locks: Lock[], heard: Heard): Set<Lock> {
  const out = new Set<Lock>();
  const runs = runsOf(locks);
  runs.forEach((run, i) => {
    const prev = runs[i - 1];
    if (!TINY_SURAHS.has(run[0]!.surah) || prev?.[0]!.surah !== FATIHA) return;
    if (run[0]!.timeSec - prev[prev.length - 1]!.timeSec > TINY_SURAH_AFTER_FATIHA_SEC) return;
    const words = new Set(run.flatMap((l) => [...(heard.get(l)?.words ?? [])].map((w) => `${l.ayah}:${w}`))).size;
    if (words < MIN_WORDS_TINY_SURAH) return;
    for (let j = i + 1; j < runs.length && runs[j]![0]!.surah !== FATIHA; j++) {
      if (segmentsOfRun(runs[j]!).some((s) => isStrong(s, heard))) return;
    }
    for (const l of run) out.add(l);
  });
  return out;
}

/**
 * Locks that are likely false hits (tilawa now and then locks a single ayah of another surah):
 * - a weak segment (a few words of one ayah, or two ayahs far apart) in a surah with no strong segment anywhere in the prayer;
 * - a single-ayah run sandwiched between two runs of one other surah;
 * - inside a run, a single-ayah segment that jumped away from a longer segment of the same run.
 * Al-Fatiha is only subject to the last rule: a far-field Fatiha can yield a single lock. A scrap of a tiny surah right
 * after Al-Fatiha is kept (see tinySurahsAfterFatiha).
 */
function strayLocks(locks: Lock[], heard: Heard): Set<Lock> {
  const stray = new Set<Lock>();
  const tiny = tinySurahsAfterFatiha(locks, heard);
  const runs = runsOf(locks).map((run) => ({ surah: run[0]!.surah, segs: segmentsOfRun(run) }));
  const strongSurahs = new Set(runs.filter((r) => r.segs.some((s) => isStrong(s, heard))).map((r) => r.surah));

  runs.forEach(({ surah, segs }, i) => {
    const runHasLonger = segs.some((s) => distinctAyahs(s) > 1);
    const prev = runs[i - 1]?.surah;
    const sandwiched = segs.length === 1 && prev !== undefined && prev === runs[i + 1]?.surah;
    for (const seg of segs) {
      const single = distinctAyahs(seg) === 1;
      const drop =
        surah === FATIHA
          ? single && runHasLonger
          : !strongSurahs.has(surah) || (single && (runHasLonger || sandwiched));
      if (drop && !isStrong(seg, heard)) for (const l of seg) if (!tiny.has(l)) stray.add(l);
    }
  });
  return stray;
}

function toSegment(locks: Lock[], heard: Heard): Segment {
  const ayahs = locks.map((l) => l.ayah);
  const surah = locks[0]!.surah;
  const last = locks[locks.length - 1]!;
  // A one-ayah passage has no later ayah to show where it ended, so it ends at its last new word.
  const oneAyah = surah !== FATIHA && distinctAyahs(locks) === 1;
  return {
    surah,
    fromAyah: Math.min(...ayahs),
    toAyah: Math.max(...ayahs),
    startSec: locks[0]!.timeSec,
    endSec: oneAyah ? (heard.get(last)?.lastSec ?? last.timeSec) : last.timeSec,
    isFatiha: surah === FATIHA,
  };
}

/** Each Al-Fatiha starts a new rak'ah. Anything before the first Al-Fatiha goes in rak'ah 1. */
export function groupRakahs(segments: Segment[]): Rakah[] {
  const rakahs: Rakah[] = [];
  for (const s of segments) {
    const cur = rakahs[rakahs.length - 1];
    if (!cur || (s.isFatiha && cur.segments.length > 0)) rakahs.push({ index: rakahs.length + 1, segments: [s] });
    else cur.segments.push(s);
  }
  return rakahs;
}

/**
 * tilawa needs a few words before it locks, so a passage's first lock often comes an ayah or more late.
 * Before a Fatiha whose first lock is at ayah k, the imam was reciting Fatiha 1..k-1: allow this many seconds per
 * missing ayah, and treat locks of another surah inside that window as misheard Fatiha.
 */
export const FATIHA_LEAD_SEC_PER_AYAH = 5;
/** A surah's first lock at ayah 2 or 3 may be extended back to ayah 1; further in, the imam likely started there. */
export const MAX_MISSING_OPENING_AYAHS = 2;
/** How far back to look for audible recitation, per missing opening ayah. */
export const OPENING_LEAD_SEC_PER_AYAH = 6;
/**
 * A second counts as voiced when it's this many dB above the recording's quiet floor (its 10th percentile), or
 * half of the recording's spread (10th to 90th percentile) when that is less. A phone among the congregation under
 * a loud PA and room noise hears recitation only ~6 dB above the quiet between rak'ahs (Jumu'ah 11 Dec 2026: 112:1
 * was missed with a fixed 8 dB); the ICF recordings spread 16-36 dB, so 8 dB applies to them unchanged.
 */
export const VOICED_ABOVE_FLOOR_DB = 8;
/** ...but never less than this, so flicker in a flat recording (silence, steady noise) isn't taken for a voice. */
export const MIN_VOICED_ABOVE_FLOOR_DB = 3;

/** Loudness of one stretch of mono samples, in dBFS. */
export function levelDb(samples: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i]! * samples[i]!;
  const rms = Math.sqrt(sum / Math.max(1, samples.length));
  return rms > 0 ? Math.max(-120, 20 * Math.log10(rms)) : -120;
}

/**
 * Locks of other surahs inside the lead-in of a Fatiha that was locked late: that was the Fatiha being misheard.
 * The window is short (5 s per missing Fatiha ayah), far less than the ruku and sujood before a new rak'ah, so it
 * doesn't reach the end of the previous rak'ah's recitation.
 */
function misheardBeforeFatiha(locks: Lock[]): Set<Lock> {
  const out = new Set<Lock>();
  for (const run of runsOf(locks)) {
    const first = run[0]!;
    if (first.surah !== FATIHA || first.ayah <= 1) continue;
    const windowStart = first.timeSec - (first.ayah - 1) * FATIHA_LEAD_SEC_PER_AYAH;
    for (let j = locks.indexOf(first) - 1; j >= 0 && locks[j]!.timeSec >= windowStart; j--) {
      if (locks[j]!.surah !== FATIHA) out.add(locks[j]!);
    }
  }
  return out;
}

/** A misheard opening covers at most this many ayahs of the wrong surah, all near its start. */
export const MAX_MISHEARD_OPENING_AYAHS = 3;
export const MISHEARD_OPENING_MAX_AYAH = 5;
/** ...and the right surah takes over within this many seconds. */
export const MISHEARD_OPENING_GAP_SEC = 15;

/**
 * Surahs that open alike: As-Sajdah 32:1-2 ("Alif Lam Mim. Tanzilu l-kitabi la rayba fih") sounds like Al-Baqarah
 * 2:1-2 ("Alif Lam Mim. Dhalika l-kitabu la rayba fih"), so tilawa can lock a few opening ayahs of the wrong surah
 * before finding the right one. A short run near the start of one surah, followed within seconds by another surah
 * that picks up at about the same ayah and carries on (3+ ayahs), is that surah's opening misheard. Its time is
 * then free for completeOpenings to extend the right surah back to ayah 1. (Fajr, Friday 11 Dec 2026: 2:2-3, then
 * 32:3-22.)
 */
function misheardOpenings(locks: Lock[]): Set<Lock> {
  const out = new Set<Lock>();
  const runs = runsOf(locks);
  runs.forEach((run, i) => {
    const next = runs[i + 1];
    const surah = run[0]!.surah;
    if (!next || surah === FATIHA || next[0]!.surah === FATIHA) return;
    const maxAyah = Math.max(...run.map((l) => l.ayah));
    const takesOver =
      distinctAyahs(next) >= 3 &&
      next[0]!.ayah >= 2 &&
      next[0]!.ayah <= maxAyah + 2 &&
      next[0]!.timeSec - run[run.length - 1]!.timeSec <= MISHEARD_OPENING_GAP_SEC;
    if (takesOver && distinctAyahs(run) <= MAX_MISHEARD_OPENING_AYAHS && maxAyah <= MISHEARD_OPENING_MAX_AYAH) {
      for (const l of run) out.add(l);
    }
  });
  return out;
}

/** Whether at least `seconds` whole seconds in [from, to) are voiced. */
function voicedSeconds(levels: number[], from: number, to: number): number {
  const sorted = [...levels].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.1)] ?? -120;
  const loud = sorted[Math.floor(sorted.length * 0.9)] ?? floor;
  const above = Math.max(MIN_VOICED_ABOVE_FLOOR_DB, Math.min(VOICED_ABOVE_FLOOR_DB, (loud - floor) / 2));
  let n = 0;
  for (let t = Math.max(0, Math.floor(from)); t < Math.min(levels.length, Math.floor(to)); t++) {
    if (levels[t]! > floor + above) n++;
  }
  return n;
}

/**
 * Al-Fatiha is recited whole in every rak'ah, so it is always 1-7. A surah that starts at ayah 2 or 3 starts at
 * ayah 1 instead when, in the seconds before its first lock (after the previous passage), there was at least one
 * voiced second per missing ayah: the imam was reciting, tilawa just hadn't locked yet. An imam starting
 * mid-surah (say Al Imran 189) is left alone.
 */
function completeOpenings(segments: Segment[], levels: number[] | undefined): Segment[] {
  return segments.map((s, i) => {
    if (s.isFatiha) return { ...s, fromAyah: 1, toAyah: FATIHA_AYAHS };
    const missing = s.fromAyah - 1;
    if (!levels || missing < 1 || missing > MAX_MISSING_OPENING_AYAHS) return s;
    const prev = segments[i - 1];
    const from = Math.max(s.startSec - missing * OPENING_LEAD_SEC_PER_AYAH, prev ? prev.endSec + 1 : 0);
    return voicedSeconds(levels, from, s.startSec) >= missing ? { ...s, fromAyah: 1 } : s;
  });
}

/** Locks in time order (as tilawa emitted them) to the prayer summary. */
export function summarize(input: Lock[], options: SummarizeOptions = {}): Summary {
  const heard = heardWords(input);
  const all = dedupe(input, heard);
  const misheard = misheardBeforeFatiha(all);
  for (const l of misheardOpenings(all.filter((l) => !misheard.has(l)))) misheard.add(l);
  const locks = dedupe(all.filter((l) => !misheard.has(l)), heard);
  const early = strayBeforeFatiha(locks, heard);
  const stray = strayLocks(
    locks.filter((l) => !early.has(l)),
    heard,
  );
  for (const l of early) stray.add(l);
  // Dropping strays can make two runs of the same surah adjacent; recomputing joins them.
  const ayahs = dedupe(locks.filter((l) => !stray.has(l)), heard);
  const segments = completeOpenings(runsOf(ayahs).flatMap(segmentsOfRun).map((s) => toSegment(s, heard)), options.levels);
  const dropped = all.filter((l) => misheard.has(l) || stray.has(l));
  return { rakahs: groupRakahs(segments), ayahs, dropped };
}
