import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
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
import { recognize } from "./api";
import { audioFile, beginRecording, finishRecording, listPrayers, recoverInterrupted, savePrayer, type Prayer } from "./store";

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
  stop: () => Promise<Prayer | null>;
  analyze: (p: Prayer) => Promise<void>;
  update: (p: Prayer) => Promise<void>;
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
  const busy = useRef(false);
  const current = useRef<Prayer | null>(null);

  // A prayer still marked "recording" at launch was cut off when iOS closed the app. Recover and analyze it.
  useEffect(() => {
    recoverInterrupted(listPrayers()).then((recovered) => {
      for (const p of recovered) {
        upsert(p);
        if (p.status === "recorded") analyze(p);
      }
    });
  }, []);

  function upsert(p: Prayer) {
    setPrayers((list) => [p, ...list.filter((x) => x.id !== p.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
  }

  async function update(p: Prayer) {
    upsert(p);
    await savePrayer(p);
  }

  async function analyze(p: Prayer) {
    const analyzing: Prayer = { ...p, status: "analyzing", error: undefined };
    await update(analyzing);
    try {
      const result = await recognize(audioFile(p).uri);
      await update({ ...analyzing, status: "done", result });
      // Privacy: once the ayahs are identified, the prayer audio isn't needed. Keep only the results.
      try {
        const audio = audioFile(p);
        if (audio.exists) audio.delete();
      } catch {}
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e: any) {
      await update({ ...analyzing, status: "error", error: String(e?.message ?? e) });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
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
      }
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      return true;
    } catch (e: any) {
      Alert.alert("Couldn't start listening", String(e?.message ?? e));
      return false;
    } finally {
      busy.current = false;
    }
  }

  async function stop() {
    if (busy.current || !recorder.isRecording) return null;
    busy.current = true;
    try {
      const durationSec = recorder.currentTime;
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const started = current.current;
      current.current = null;
      setStartedAt(null);
      if (!started) return null;
      const p = await finishRecording({ ...started, tempUri: recorder.uri ?? started.tempUri }, durationSec);
      upsert(p);
      analyze(p);
      return p;
    } finally {
      busy.current = false;
    }
  }

  return (
    <PrayersContext.Provider value={{ prayers, recorder, recorderState, startedAt, start, stop, analyze, update }}>
      {children}
    </PrayersContext.Provider>
  );
}
