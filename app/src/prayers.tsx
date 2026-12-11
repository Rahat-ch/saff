import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { Alert } from "react-native";
import * as Haptics from "expo-haptics";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
  type AudioRecorder,
  type RecorderState,
} from "expo-audio";
import { recognize } from "./api";
import { addRecording, audioFile, listPrayers, savePrayer, type Prayer } from "./store";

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
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const recorderState = useAudioRecorderState(recorder, 100);
  const [prayers, setPrayers] = useState<Prayer[]>(() => listPrayers());
  const [startedAt, setStartedAt] = useState<Date | null>(null);
  const busy = useRef(false);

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
      const result = await recognize(audioFile(p.id).uri);
      await update({ ...analyzing, status: "done", result });
      // Privacy: once the ayahs are identified, the prayer audio isn't needed. Keep only the results.
      try {
        const audio = audioFile(p.id);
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
      setStartedAt(new Date());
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
      if (!recorder.uri) return null;
      const p = await addRecording(recorder.uri, startedAt ?? new Date(), durationSec);
      upsert(p);
      setStartedAt(null);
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
