import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { MAX_LISTEN_MIN } from "./surahs";
import { Alert } from "react-native";
import * as Haptics from "expo-haptics";
import {
  AudioQuality,
  IOSOutputFormat,
  RecordingPresets,
  type RecordingOptions,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type AudioRecorder,
  type RecorderState,
} from "expo-audio";
import { recognizeFile, prepare, isReady, startLiveAnalysis, warmUp, type LiveAnalysis } from "./recognizer";
import { stopContext } from "./endOfRecitation";
import type { Recognition } from "./api";
import { getSettings } from "./settings";
import { KEEP_RECORDINGS } from "./variant";
import { audioFile, beginRecording, deletePrayer, finishRecording, listPrayers, recoverInterrupted, savePrayer, type Prayer } from "./store";

/** How often live analysis reads what the recorder has written. */
const LIVE_POLL_MS = 5000;
/** Stop the mic by itself only if live analysis was keeping up this closely when the recitation ended. */
const MAX_BEHIND_FOR_AUTO_STOP_SEC = 10;

/** Ends analysis after the recited rak'ahs, unless the user turned that off. */
const stopFor = (startedAt: Date, name?: string) => (getSettings().autoStop ? stopContext(startedAt, name) : null);

// 16 kHz mono 16-bit WAV: what the recognizer wants, and still readable if the app is closed mid-recording
// (AAC/m4a files are unreadable until the recorder finalizes them). About 1.9 MB per minute.
const RECORDING: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: ".wav",
  sampleRate: 16000,
  numberOfChannels: 1,
  bitRate: 256000,
  isMeteringEnabled: true,
  directory: "document",
  ios: {
    extension: ".wav",
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.MAX,
    sampleRate: 16000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
};

type Ctx = {
  prayers: Prayer[];
  recorder: AudioRecorder;
  recorderState: RecorderState;
  startedAt: Date | null;
  start: () => Promise<boolean>;
  stop: (opts?: { auto?: boolean }) => Promise<Prayer | null>;
  /** Set when Saff stopped listening by itself (after the recited rak'ahs). */
  autoStopped: Prayer | null;
  analyze: (p: Prayer) => Promise<void>;
  /** Fraction (0..1) of each analyzing prayer's audio processed so far, by prayer id. */
  progress: Record<string, number>;
  update: (p: Prayer) => Promise<void>;
  /** Deletes a prayer and its audio. Not while it is being recorded or analyzed. */
  remove: (p: Prayer) => void;
};

const PrayersContext = createContext<Ctx | null>(null);

export function usePrayers() {
  const ctx = useContext(PrayersContext);
  if (!ctx) throw new Error("usePrayers outside PrayersProvider");
  return ctx;
}

export function PrayersProvider({ children }: { children: ReactNode }) {
  const recorder = useAudioRecorder(RECORDING);
  const recorderState = useAudioRecorderState(recorder, 100);
  const [prayers, setPrayers] = useState<Prayer[]>(() => listPrayers());
  const [startedAt, setStartedAt] = useState<Date | null>(null);
  const [progress, setProgress] = useState<Record<string, number>>({});
  /** The prayer Saff last stopped listening to by itself, for the listening screen to show. */
  const [autoStopped, setAutoStopped] = useState<Prayer | null>(null);
  const busy = useRef(false);
  const current = useRef<Prayer | null>(null);
  // Live analysis of the prayer being recorded (null when it couldn't start: it is then analyzed after the prayer).
  const live = useRef<LiveAnalysis | null>(null);
  const livePoll = useRef<ReturnType<typeof setInterval> | null>(null);

  // A prayer still marked "recording" at launch was cut off when iOS closed the app. Recover and analyze it.
  useEffect(() => {
    // Then analyze every prayer still waiting: recorded but never analyzed (e.g. no model yet), or left
    // "analyzing" when the app was closed mid-analysis. Nobody should have to tap to get their results.
    recoverInterrupted(listPrayers()).then(async (recovered) => {
      for (const p of recovered) upsert(p);
      const waiting = listPrayers().filter((p) => (p.status === "recorded" || p.status === "analyzing") && audioFile(p).exists);
      for (const p of waiting.reverse()) await analyze(p); // oldest first, one at a time
    });
  }, []);

  function upsert(p: Prayer) {
    setPrayers((list) => [p, ...list.filter((x) => x.id !== p.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
  }

  async function update(p: Prayer) {
    upsert(p);
    await savePrayer(p);
  }

  function remove(p: Prayer) {
    if (p.status === "recording" || p.status === "analyzing") return;
    deletePrayer(p);
    setPrayers((list) => list.filter((x) => x.id !== p.id));
  }

  /** Saves the result, then deletes the audio: once the ayahs are identified it isn't needed (Saff Dev keeps it). */
  async function succeed(analyzing: Prayer, result: Recognition) {
    await update({ ...analyzing, status: "done", result });
    if (KEEP_RECORDINGS) return void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    try {
      const audio = audioFile(analyzing);
      if (audio.exists) audio.delete();
    } catch {}
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }

  async function analyze(p: Prayer) {
    const analyzing: Prayer = { ...p, status: "analyzing", error: undefined };
    await update(analyzing);
    const report = (f: number) => setProgress((m) => ({ ...m, [p.id]: f }));
    try {
      if (!isReady()) {
        try {
          await prepare();
        } catch (e: any) {
          throw new Error(
            `Saff needs to download its recognition model once (34 MB). Connect to the internet and try again. (${e?.message ?? e})`,
          );
        }
      }
      report(0);
      // Stop analyzing once the recited rak'ahs are over (Maghrib, Isha: the silent rak'ahs hold nothing to find).
      const result = await recognizeFile(audioFile(p).uri, report, stopFor(new Date(p.startedAt), p.name));
      await succeed(analyzing, result);
    } catch (e: any) {
      await update({ ...analyzing, status: "error", error: String(e?.message ?? e) });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    } finally {
      setProgress(({ [p.id]: _, ...rest }) => rest);
    }
  }

  /** Finishes the live analysis of a prayer just recorded: only the last seconds are left. Falls back to batch. */
  async function finishLive(p: Prayer, lv: LiveAnalysis) {
    const analyzing: Prayer = { ...p, status: "analyzing", error: undefined };
    await update(analyzing);
    const report = (f: number) => setProgress((m) => ({ ...m, [p.id]: f }));
    let result: Recognition;
    try {
      result = await lv.finish(audioFile(p).uri, report);
    } catch {
      setProgress(({ [p.id]: _, ...rest }) => rest);
      return analyze(p); // live couldn't be trusted: analyze the whole recording, as before
    }
    try {
      await succeed(analyzing, result);
    } finally {
      setProgress(({ [p.id]: _, ...rest }) => rest);
    }
  }

  /**
   * Reads the newly recorded seconds. Once the recited rak'ahs are over (Maghrib, Isha...), stops listening by itself,
   * but only if live analysis is healthy and was keeping up: any doubt, and Saff listens until the tap or the cap.
   */
  async function pollLive() {
    const lv = live.current;
    if (!lv) return;
    await lv.poll();
    if (lv !== live.current || lv.failed || !lv.recitationOver) return;
    const behind = lv.behindWhenOverSec;
    if (behind === null || behind > MAX_BEHIND_FOR_AUTO_STOP_SEC) return;
    stop({ auto: true });
  }

  function stopLivePolling() {
    if (livePoll.current) clearInterval(livePoll.current);
    livePoll.current = null;
  }

  async function start() {
    if (recorder.isRecording) return true;
    if (busy.current) return false;
    busy.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        Alert.alert("Microphone needed", "Saff needs the microphone to hear the recitation.");
        return false;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true, // iOS refuses recording unless this is on
        allowsBackgroundRecording: true,
        shouldPlayInBackground: true,
        interruptionMode: "doNotMix",
      });
      await recorder.prepareToRecordAsync();
      recorder.record();
      const now = new Date();
      setStartedAt(now);
      if (recorder.uri) {
        current.current = await beginRecording(recorder.uri, now, ".wav");
        upsert(current.current);
        // Analyze while the prayer goes on, a few seconds at a time, so the results are ready right after the salam.
        live.current?.cancel();
        live.current = startLiveAnalysis(recorder.uri, stopFor(now));
        stopLivePolling();
        if (live.current) livePoll.current = setInterval(pollLive, LIVE_POLL_MS);
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      warmUp(); // load the model while the prayer goes on, so results come sooner after the salam
      return true;
    } catch (e: any) {
      Alert.alert("Couldn't start listening", String(e?.message ?? e));
      return false;
    } finally {
      busy.current = false;
    }
  }

  // Backstop for the listening cap when the listening screen isn't open (it stops at the cap and shows the result).
  useEffect(() => {
    if (recorderState.isRecording && recorderState.durationMillis > (MAX_LISTEN_MIN * 60 + 3) * 1000) stop();
  }, [recorderState.durationMillis]);

  /** Stops listening and analyzes. `auto`: Saff stopped by itself, while the user is still praying (no haptic). */
  async function stop({ auto = false }: { auto?: boolean } = {}) {
    if (busy.current || !recorder.isRecording) return null;
    busy.current = true;
    try {
      const durationSec = recorder.currentTime;
      stopLivePolling();
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false });
      if (!auto) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const started = current.current;
      current.current = null;
      setStartedAt(null);
      const lv = live.current;
      live.current = null;
      if (!started) {
        lv?.cancel();
        return null;
      }
      await lv?.settle(); // no read of the file while it moves
      const recorded = await finishRecording({ ...started, tempUri: recorder.uri ?? started.tempUri }, durationSec);
      const p: Prayer = auto ? { ...recorded, autoStoppedAtSec: Math.round(durationSec) } : recorded;
      if (auto) {
        await savePrayer(p);
        console.info(`[saff] stopped listening by itself at ${Math.round(durationSec)} s, after the recited rak'ahs`);
      }
      upsert(p);
      if (auto) setAutoStopped(p);
      if (lv && !lv.failed) finishLive(p, lv);
      else {
        lv?.cancel();
        analyze(p);
      }
      return p;
    } finally {
      busy.current = false;
    }
  }

  return (
    <PrayersContext.Provider value={{ prayers, recorder, recorderState, startedAt, start, stop, autoStopped, analyze, progress, update, remove }}>
      {children}
    </PrayersContext.Provider>
  );
}
