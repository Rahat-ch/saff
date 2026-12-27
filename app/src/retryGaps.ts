// A second look at a rak'ah whose surah wasn't recognized. Whether tilawa locks onto a short surah in a noisy room
// depends on where it starts listening, so the audio after that Fatiha is replayed from a few starting points, a little
// louder, and a surah counts only when most tries find it. Measured on the Jumu'ah of 25 Dec 2026 (Al-Kawthar missed):
// 26 of 29 starting points recover it, and 82 stretches with nothing to find gave no wrong surah.
//
// No I/O of its own (it reads through a ByteSource), so the same code runs on the phone and in Node.
import type { EngineEvent } from "@tilawa/core";
import { HEADER_BYTES, type AnalysisResult, type ByteSource, type SessionLike } from "./analysis.ts";
import { FATIHA, summarize, type Lock, type Summary } from "./summarize.ts";
import { parseWavHeader, pcm16ToMono } from "./wav.ts";

/** Each try starts this many seconds from the Fatiha's last lock. */
export const RETRY_OFFSETS_SEC = [-10, -5, 0];
/** A surah counts when at least this many tries find it. */
export const RETRY_VOTES = 2;
/** Louder audio locks more often on quiet gaps; more than 2x distorts. */
export const RETRY_GAIN = 2;
/** Listen at most this long after the Fatiha... */
export const RETRY_WINDOW_SEC = 60;
/** ...and stop this long before the next rak'ah's first lock, so its Fatiha isn't in the window. */
export const RETRY_BEFORE_NEXT_SEC = 20;
/** Shorter gaps than this have no room for a surah. */
export const MIN_GAP_SEC = 10;
/** A Fatiha with fewer different ayahs than this may itself be a false hit: not worth a second look. */
export const MIN_FATIHA_AYAHS = 3;
/** Never more than this many gaps in one recording, so a long bad recording can't keep the phone busy. */
export const MAX_GAPS = 6;

export interface Gap {
  /** The Fatiha's last lock. */
  fromSec: number;
  toSec: number;
}

/** Rak'ahs where a clear Fatiha was recognized and nothing after it. `endSec`: seconds of audio analyzed. */
export function findGaps(summary: Summary, endSec: number): Gap[] {
  const gaps: Gap[] = [];
  summary.rakahs.forEach((r, i) => {
    const fatiha = r.segments[r.segments.length - 1];
    if (!fatiha?.isFatiha) return;
    const heard = summary.ayahs.filter((l) => l.surah === FATIHA && l.timeSec >= fatiha.startSec && l.timeSec <= fatiha.endSec);
    if (new Set(heard.map((l) => l.ayah)).size < MIN_FATIHA_AYAHS) return;
    const next = summary.rakahs[i + 1]?.segments[0]?.startSec;
    const toSec = Math.min(fatiha.endSec + RETRY_WINDOW_SEC, endSec, next === undefined ? Infinity : next - RETRY_BEFORE_NEXT_SEC);
    if (toSec - fatiha.endSec >= MIN_GAP_SEC) gaps.push({ fromSec: fatiha.endSec, toSec });
  });
  return gaps.slice(0, MAX_GAPS);
}

/** The locks of the surah most tries agree on (from the try that heard most of it), or null. */
export function vote(tries: Lock[][]): Lock[] | null {
  const bySurah = new Map<number, Lock[][]>();
  for (const locks of tries) {
    const found = summarize(locks).ayahs.filter((l) => l.surah !== FATIHA);
    for (const surah of new Set(found.map((l) => l.surah))) {
      // The raw locks, not the deduped ones: they carry the words heard, which later rules count.
      const from = found.find((l) => l.surah === surah)!.timeSec;
      const all = locks.filter((l) => l.surah === surah && l.timeSec >= from);
      bySurah.set(surah, [...(bySurah.get(surah) ?? []), all]);
    }
  }
  const agreed = [...bySurah.values()].filter((t) => t.length >= RETRY_VOTES);
  // Two surahs that both win are a sign of noise, not of an answer.
  if (agreed.length !== 1) return null;
  return agreed[0]!.reduce((best, t) => (t.length > best.length ? t : best));
}

export interface RetryHooks {
  /** Called after every second of audio; may await (e.g. to let the UI breathe). */
  onChunk?: () => void | Promise<void>;
}

/**
 * Replays each gap in `r` and returns `r` with the locks of the surahs found put in place. Returns `r` itself when
 * there is no gap or nothing was agreed on.
 */
export async function retryGaps(
  r: AnalysisResult,
  startSession: () => SessionLike,
  src: ByteSource,
  hooks: RetryHooks = {},
): Promise<AnalysisResult> {
  const gaps = findGaps(summarize(r.locks, { levels: r.levels }), Math.min(r.durationSec, r.levels.length));
  if (gaps.length === 0) return r;
  const size = src.size();
  const wav = parseWavHeader(await src.read(0, Math.min(size, HEADER_BYTES)), size);
  const second = wav.sampleRate * 2 * wav.channels;

  async function listen(fromSec: number, toSec: number): Promise<Lock[]> {
    const locks: Lock[] = [];
    const session = startSession();
    try {
      session.subscribe((e: EngineEvent) => {
        if (e.type !== "position" || e.state !== "locked") return;
        const w = e.observed[0]?.word;
        if (w) locks.push({ surah: w.surah, ayah: w.ayah, word: w.word, timeSec: fromSec + Math.round(e.timeMs) / 1000 });
      });
      for (let t = fromSec; t < toSec; t++) {
        const samples = pcm16ToMono(await src.read(wav.dataStart + t * second, second), wav.channels);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.max(-1, Math.min(1, samples[i]! * RETRY_GAIN));
        await session.pushAudio(samples, wav.sampleRate);
        await hooks.onChunk?.();
      }
      await session.end();
    } finally {
      session.dispose();
    }
    return locks;
  }

  let locks = r.locks;
  for (const gap of gaps) {
    const tries: Lock[][] = [];
    // Whole seconds, so reads stay on sample boundaries.
    for (const o of RETRY_OFFSETS_SEC) tries.push(await listen(Math.max(0, Math.floor(gap.fromSec + o)), Math.floor(gap.toSec)));
    const found = vote(tries)?.filter((l) => l.timeSec > gap.fromSec);
    if (!found?.length) continue;
    // Whatever the first pass locked in the gap was already judged a false hit.
    locks = [...locks.filter((l) => l.timeSec <= gap.fromSec || l.timeSec > gap.toSec), ...found].sort((a, b) => a.timeSec - b.timeSec);
  }
  return locks === r.locks ? r : { ...r, locks };
}
