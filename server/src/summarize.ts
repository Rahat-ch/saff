// Turns the ayahs tilawa locked onto into a per-rak'ah summary of what the imam recited.
// Pure functions: no I/O, so the rules can be unit-tested on hand-made inputs.

export interface Lock {
  surah: number;
  ayah: number;
  timeSec: number;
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

export const FATIHA = 1;
/** Up to this many missing ayahs between two locks are filled in when the imam moved forward. */
export const MAX_GAP = 8;

/** Drops consecutive locks on the same ayah, keeping the first (earliest) one. */
export function dedupe(locks: Lock[]): Lock[] {
  const out: Lock[] = [];
  for (const l of locks) {
    const last = out[out.length - 1];
    if (!last || last.surah !== l.surah || last.ayah !== l.ayah) out.push(l);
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
 * Splits one run into segments. An ayah inside the current segment is a repeat; a forward step of at most
 * MAX_GAP missing ayahs extends it; anything else (a step back, or a big jump) starts a new segment.
 */
function segmentsOfRun(run: Lock[]): Lock[][] {
  const segs: Lock[][] = [];
  let from = 0;
  let to = 0;
  for (const l of run) {
    const seg = segs[segs.length - 1];
    if (seg && l.ayah >= from && l.ayah <= to) seg.push(l);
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

/**
 * Locks that are likely false hits:
 * - a run on a single ayah in a surah that appears nowhere else in the prayer (Al-Fatiha excepted);
 * - a run on a single ayah sandwiched between two runs of one other surah (Al-Fatiha excepted);
 * - inside a run, a single-ayah segment that jumped away from a longer segment of the same run.
 */
function strayLocks(locks: Lock[]): Set<Lock> {
  const stray = new Set<Lock>();
  const runs = runsOf(locks);
  const runsPerSurah = new Map<number, number>();
  for (const r of runs) runsPerSurah.set(r[0]!.surah, (runsPerSurah.get(r[0]!.surah) ?? 0) + 1);

  runs.forEach((run, i) => {
    const surah = run[0]!.surah;
    if (surah !== FATIHA && distinctAyahs(run) === 1) {
      const prev = runs[i - 1]?.[0]!.surah;
      const next = runs[i + 1]?.[0]!.surah;
      const alone = runsPerSurah.get(surah) === 1;
      const sandwiched = prev !== undefined && prev === next;
      if (alone || sandwiched) for (const l of run) stray.add(l);
      return;
    }
    const segs = segmentsOfRun(run);
    if (segs.some((s) => distinctAyahs(s) > 1)) {
      for (const s of segs) if (distinctAyahs(s) === 1) for (const l of s) stray.add(l);
    }
  });
  return stray;
}

function toSegment(locks: Lock[]): Segment {
  const ayahs = locks.map((l) => l.ayah);
  const surah = locks[0]!.surah;
  return {
    surah,
    fromAyah: Math.min(...ayahs),
    toAyah: Math.max(...ayahs),
    startSec: locks[0]!.timeSec,
    endSec: locks[locks.length - 1]!.timeSec,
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

/** Locks in time order (as tilawa emitted them) to the prayer summary. */
export function summarize(input: Lock[]): Summary {
  const locks = dedupe(input);
  const stray = strayLocks(locks);
  // Dropping strays can make two runs of the same surah adjacent; recomputing joins them.
  const ayahs = dedupe(locks.filter((l) => !stray.has(l)));
  const segments = runsOf(ayahs).flatMap(segmentsOfRun).map(toSegment);
  return { rakahs: groupRakahs(segments), ayahs, dropped: locks.filter((l) => stray.has(l)) };
}
