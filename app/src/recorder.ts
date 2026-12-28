// The iPhone recorder: expo-audio. Android has its own, in recorder.android.ts.
import { useMemo } from "react";
import {
  AudioQuality,
  IOSOutputFormat,
  RecordingPresets,
  type RecordingOptions,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import type { ListeningState, PrayerRecorder } from "./recorderTypes";

/** How often live analysis reads what the recorder has written. */
const TICK_MS = 5000;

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

export function usePrayerRecorder(): { recorder: PrayerRecorder; state: ListeningState } {
  const audio = useAudioRecorder(RECORDING);
  const state = useAudioRecorderState(audio, 100);
  const recorder = useMemo<PrayerRecorder>(
    () => ({
      get isRecording() {
        return audio.isRecording;
      },
      get uri() {
        return audio.uri;
      },
      get currentTime() {
        return audio.currentTime;
      },
      async start() {
        await setAudioModeAsync({
          allowsRecording: true,
          playsInSilentMode: true, // iOS refuses recording unless this is on
          allowsBackgroundRecording: true,
          shouldPlayInBackground: true,
          interruptionMode: "doNotMix",
        });
        await audio.prepareToRecordAsync();
        audio.record();
      },
      async stop() {
        await audio.stop();
        await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false });
      },
      onTick(cb) {
        const id = setInterval(cb, TICK_MS);
        return () => clearInterval(id);
      },
    }),
    [audio],
  );
  return { recorder, state };
}
