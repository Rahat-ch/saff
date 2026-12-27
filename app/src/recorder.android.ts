// The Android recorder: our own native module (modules/saff-recorder). expo-audio can't write WAV on Android while
// keeping the microphone on with the screen locked. JS timers also stop when the screen locks, so the module sends the
// ticks that drive live analysis and auto-stop.
import { useEffect, useState } from "react";
import { requireNativeModule, type NativeModule } from "expo";
import { requestNotificationPermissionsAsync } from "expo-audio";
import { File, Paths } from "expo-file-system";
import { MAX_LISTEN_MIN } from "./surahs";
import type { ListeningState, PrayerRecorder } from "./recorderTypes";

type NativeState = { durationMillis: number; metering: number; ended: boolean };

declare class SaffRecorderModule extends NativeModule<{ onTick: (s: NativeState) => void }> {
  start(path: string, maxSeconds: number): Promise<void>;
  stop(): Promise<number>;
  getState(): NativeState;
}

const native = requireNativeModule<SaffRecorderModule>("SaffRecorder");

let active = false;
let uri: string | null = null;

const recorder: PrayerRecorder = {
  get isRecording() {
    return active;
  },
  get uri() {
    return uri;
  },
  get currentTime() {
    return native.getState().durationMillis / 1000;
  },
  async start() {
    // For the "Saff is listening" notification. Recording works without it, so a "no" doesn't matter.
    await requestNotificationPermissionsAsync().catch(() => {});
    const file = new File(Paths.document, `recording-${Date.now()}.wav`);
    // The native limit is a last resort, a little after the one in JS.
    await native.start(decodeURIComponent(file.uri.replace(/^file:\/\//, "")), MAX_LISTEN_MIN * 60 + 15);
    uri = file.uri;
    active = true;
  },
  async stop() {
    await native.stop();
    active = false;
  },
  onTick(cb) {
    const sub = native.addListener("onTick", cb);
    return () => sub.remove();
  },
};

const IDLE: ListeningState = { isRecording: false, durationMillis: 0 };
const read = (): ListeningState => (active ? { isRecording: true, ...native.getState() } : IDLE);

export function usePrayerRecorder(): { recorder: PrayerRecorder; state: ListeningState } {
  const [state, setState] = useState<ListeningState>(IDLE);
  useEffect(() => {
    const update = () => setState(read()); // the same IDLE object while idle, so nothing renders
    const id = setInterval(update, 100); // on screen: the timer and the level
    const sub = native.addListener("onTick", update); // locked: enough for the time limit
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, []);
  return { recorder, state };
}
