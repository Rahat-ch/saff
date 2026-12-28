/** Records a prayer to a 16 kHz mono 16-bit WAV that can be read while it grows. One per platform: recorder.ts (iPhone), recorder.android.ts. */
export interface PrayerRecorder {
  readonly isRecording: boolean;
  /** The file being written, or the last one written. */
  readonly uri: string | null;
  /** Seconds recorded so far. */
  readonly currentTime: number;
  /** Starts recording, and keeps going with the screen locked. Microphone permission must be granted. */
  start(): Promise<void>;
  stop(): Promise<void>;
  /** Calls `cb` about every 5 seconds while recording, with the screen locked too. Returns the unsubscribe function. */
  onTick(cb: () => void): () => void;
}

export interface ListeningState {
  isRecording: boolean;
  durationMillis: number;
  /** Input level in dBFS. */
  metering?: number;
  /** The recording stopped by itself and still needs stop(). */
  ended?: boolean;
}
