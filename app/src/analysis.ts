// Feeds a 16-bit WAV recording to a tilawa session 1 s at a time, either in one pass (a finished recording) or while
// it is still being recorded (live), and collects the locks. No I/O of its own: it reads through a ByteSource, so
// the same code runs on the phone (expo-file-system) and in Node tests.
//
// Batch and live give identical results because they push exactly the same chunks: whole seconds of audio, in
// order, and only the very last chunk of the recording may be shorter. The end-of-recitation detector runs every
// CHECK_EVERY_SEC seconds of audio fed, so both paths stop at the same chunk too.
import type { EngineEvent } from "@tilawa/core";
import { levelDb } from "./summarize.ts";
import { parseWavHeader, pcm16ToMono, type WavInfo } from "./wav.ts";
import { recitationOverAt, type StopContext, type WordLock } from "./endOfRecitation.ts";

/** The part of a tilawa session Analysis uses. */
export interface SessionLike {
  subscribe(listener: (e: EngineEvent) => void): () => void;
  pushAudio(samples: Float32Array, sampleRate: number): Promise<unknown>;
  end(): Promise<unknown>;
  dispose(): void;
}

/** A file that may still be growing. Implementations open the file per call and close it before returning. */
export interface ByteSource {
  size(): number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** The detector runs every this many seconds of audio fed. */
export const CHECK_EVERY_SEC = 5;
/** Enough bytes to hold the WAV header, including the 4 KB padding chunk iOS writes first. */
export const HEADER_BYTES = 16384;
/** While recording, stay this many seconds behind the end of the file, in case the recorder's last write is partial. */
export const LIVE_MARGIN_SEC = 1;
/** Seconds read from the file per read call. */
const READ_SEC = 10;

export interface AnalysisResult {
  locks: WordLock[];
  /** Loudness, dBFS per second of audio fed. */
  levels: number[];
  /** Length of the whole recording (not just what was analyzed). */
  durationSec: number;
  /** Set when the detector stopped the analysis: seconds of audio analyzed. */
  stoppedAtSec?: number;
}

export interface FeedHooks {
  /** Called after every chunk with the fraction of the file fed so far; may await (e.g. to let the UI breathe). */
  onChunk?: (fraction: number) => void | Promise<void>;
  /** Checked before each chunk of a poll: true ends the poll early, between whole chunks (e.g. the recorder stopped). */
  interrupted?: () => boolean;
}

export class Analysis {
  readonly locks: WordLock[] = [];
  readonly levels: number[] = [];
  /** Bytes of audio data pushed to the session. */
  bytesFed = 0;
  /** Seconds of audio analyzed when the detector fired, or null. */
  stoppedAtSec: number | null = null;
  private wav: WavInfo | null = null;
  private session: SessionLike | null = null;
  private ended = false;

  private readonly startSession: () => SessionLike;
  readonly stop: StopContext | null;

  /** `startSession` is called once, when the header has been read. `stop` null: never stop early. */
  constructor(startSession: () => SessionLike, stop: StopContext | null = null) {
    this.startSession = startSession;
    this.stop = stop;
  }

  /** Seconds of audio pushed (the last one may be partial). */
  get secondsFed(): number {
    return this.levels.length;
  }

  get stopped(): boolean {
    return this.stoppedAtSec !== null;
  }

  /** The header seen so far (sample rate, channels, where the audio starts), or null before the first read. */
  get format(): WavInfo | null {
    return this.wav;
  }

  /** Seconds of audio in a file of `size` bytes not yet fed (0 before the header is read). */
  behindSec(size: number): number {
    if (!this.wav) return 0;
    const byteRate = this.wav.sampleRate * 2 * this.wav.channels;
    return Math.max(0, (size - this.wav.dataStart - this.bytesFed) / byteRate);
  }

  private get chunkBytes(): number {
    return this.wav!.sampleRate * 2 * this.wav!.channels;
  }

  private begin(wav: WavInfo) {
    this.wav = wav;
    const session = this.startSession();
    this.session = session;
    session.subscribe((e: EngineEvent) => {
      if (e.type !== "position" || e.state !== "locked") return;
      const w = e.observed[0]?.word;
      if (w) this.locks.push({ surah: w.surah, ayah: w.ayah, word: w.word, timeSec: Math.round(e.timeMs) / 1000 });
    });
  }

  private async push(bytes: Uint8Array) {
    const samples = pcm16ToMono(bytes, this.wav!.channels);
    this.levels.push(levelDb(samples));
    await this.session!.pushAudio(samples, this.wav!.sampleRate);
    this.bytesFed += bytes.length;
    if (this.stop && this.levels.length % CHECK_EVERY_SEC === 0) {
      if (recitationOverAt(this.locks, this.levels.length, this.stop) !== null) this.stoppedAtSec = this.levels.length;
    }
  }

  /** Feeds up to `chunks` whole seconds from the current position. Returns the seconds fed. */
  private async feedWhole(src: ByteSource, chunks: number, total: number, hooks: FeedHooks): Promise<number> {
    const chunk = this.chunkBytes;
    const going = () => !this.stopped && !hooks.interrupted?.();
    let fed = 0;
    while (fed < chunks && going()) {
      const n = Math.min(READ_SEC, chunks - fed);
      const bytes = await src.read(this.wav!.dataStart + this.bytesFed, n * chunk);
      const whole = Math.floor(bytes.length / chunk);
      for (let i = 0; i < whole && going(); i++, fed++) {
        await this.push(bytes.subarray(i * chunk, (i + 1) * chunk));
        await hooks.onChunk?.(this.bytesFed / total);
      }
      if (whole < n) break; // the file was shorter than it said
    }
    return fed;
  }

  /**
   * While recording: feeds the whole seconds written since the last poll, staying LIVE_MARGIN_SEC behind the end of
   * the file. Returns the seconds fed.
   */
  async poll(src: ByteSource, hooks: FeedHooks = {}): Promise<number> {
    if (this.ended || this.stopped) return 0;
    const size = src.size();
    if (!this.wav) {
      if (size < HEADER_BYTES) return 0;
      this.begin(parseWavHeader(await src.read(0, HEADER_BYTES), size));
    }
    const available = size - this.wav!.dataStart - this.bytesFed - LIVE_MARGIN_SEC * this.chunkBytes;
    const chunks = Math.floor(available / this.chunkBytes);
    return chunks > 0 ? this.feedWhole(src, chunks, size, hooks) : 0;
  }

  /**
   * After recording (or for a finished file, from the start): feeds the rest of the audio, the last partial second
   * included, ends the session and returns the locks. Throws if the header no longer matches what was read live.
   */
  async finish(src: ByteSource, hooks: FeedHooks = {}): Promise<AnalysisResult> {
    if (this.ended) throw new Error("Analysis already finished");
    const size = src.size();
    const wav = parseWavHeader(await src.read(0, Math.min(size, HEADER_BYTES)), size);
    if (!this.wav) this.begin(wav);
    else if (wav.dataStart !== this.wav.dataStart || wav.sampleRate !== this.wav.sampleRate || wav.channels !== this.wav.channels) {
      throw new Error(`The recording's header changed (audio at ${this.wav.dataStart}, now ${wav.dataStart})`);
    }
    this.wav = wav;
    const left = Math.max(0, wav.dataBytes - this.bytesFed);
    const chunks = Math.floor(left / this.chunkBytes);
    await this.feedWhole(src, chunks, wav.dataBytes, hooks);
    const rest = wav.dataBytes - this.bytesFed;
    if (!this.stopped && rest > 0 && rest < this.chunkBytes) {
      const bytes = await src.read(wav.dataStart + this.bytesFed, rest);
      if (bytes.length > 0) await this.push(bytes);
    }
    await hooks.onChunk?.(1);
    this.ended = true;
    await this.session!.end();
    const frameBytes = 2 * wav.channels;
    return {
      locks: this.locks,
      levels: this.levels,
      durationSec: Math.round((wav.dataBytes / frameBytes / wav.sampleRate) * 10) / 10,
      ...(this.stoppedAtSec !== null ? { stoppedAtSec: this.stoppedAtSec } : {}),
    };
  }

  dispose() {
    this.ended = true;
    this.session?.dispose();
  }
}
