import { useEffect, useRef, useState } from "react";
import { Alert, FlatList, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as Linking from "expo-linking";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import { recognize } from "./src/api";
import { PrayerScreen } from "./src/PrayerScreen";
import { addRecording, audioFile, listPrayers, savePrayer, type Prayer } from "./src/store";
import { SURAH_NAMES, clock, prayerName } from "./src/surahs";
import { colors } from "./src/theme";

const MAX_MS = 45 * 60 * 1000; // safety cap: stop after 45 minutes

function summary(p: Prayer): string {
  if (p.status === "analyzing") return "Finding the ayahs…";
  if (p.status === "error") return "Couldn't analyze · tap to retry";
  if (p.status === "recorded") return "Not analyzed yet";
  const surahs: string[] = [];
  for (const r of p.result?.rakahs ?? [])
    for (const s of r.segments)
      if (!s.isFatiha && !surahs.includes(SURAH_NAMES[s.surah])) surahs.push(SURAH_NAMES[s.surah]);
  return surahs.length ? surahs.join(" · ") : "Al-Fatiha only";
}

export default function App() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 500);
  const [prayers, setPrayers] = useState<Prayer[]>(() => listPrayers());
  const [openId, setOpenId] = useState<string | null>(null);
  const startedAt = useRef<Date | null>(null);
  const stopping = useRef(false);

  function upsert(p: Prayer) {
    setPrayers((list) => [p, ...list.filter((x) => x.id !== p.id)].sort((a, b) => b.startedAt.localeCompare(a.startedAt)));
  }

  async function analyze(p: Prayer) {
    const analyzing: Prayer = { ...p, status: "analyzing", error: undefined };
    upsert(analyzing);
    await savePrayer(analyzing);
    try {
      const result = await recognize(audioFile(p.id).uri);
      const done: Prayer = { ...analyzing, status: "done", result };
      upsert(done);
      await savePrayer(done);
    } catch (e: any) {
      const failed: Prayer = { ...analyzing, status: "error", error: String(e?.message ?? e) };
      upsert(failed);
      await savePrayer(failed);
    }
  }

  async function start() {
    if (recorder.isRecording) return;
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Microphone needed", "Saff needs the microphone to hear the recitation.");
      return;
    }
    await setAudioModeAsync({
      allowsRecording: true,
      allowsBackgroundRecording: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMix",
    });
    await recorder.prepareToRecordAsync();
    recorder.record();
    startedAt.current = new Date();
    setOpenId(null);
  }

  async function stop() {
    if (stopping.current) return;
    stopping.current = true;
    try {
      const durationSec = recorder.currentTime;
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false });
      if (!recorder.uri) return;
      const p = await addRecording(recorder.uri, startedAt.current ?? new Date(), durationSec);
      upsert(p);
      setOpenId(p.id);
      analyze(p);
    } finally {
      stopping.current = false;
    }
  }

  // Tap-to-start entry point used by the widget and control: saff://pray
  // Listen for every open, not just URL changes, so tapping the widget twice still works.
  useEffect(() => {
    const handle = (url: string | null) => {
      if (url && Linking.parse(url).hostname === "pray") start();
    };
    Linking.getInitialURL().then(handle);
    const sub = Linking.addEventListener("url", (e) => handle(e.url));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (state.isRecording && state.durationMillis > MAX_MS) stop();
  }, [state.durationMillis]);

  const open = prayers.find((p) => p.id === openId);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      {open && !state.isRecording ? (
        <PrayerScreen prayer={open} onBack={() => setOpenId(null)} onRetry={analyze} onChange={upsert} />
      ) : (
        <View style={styles.home}>
          <Text style={styles.title}>Saff</Text>
          <Text style={styles.tagline}>Hear, understand, and reflect on what the imam recites.</Text>

          <View style={styles.center}>
            {state.isRecording ? (
              <>
                <Text style={styles.status}>Listening to {prayerName(startedAt.current ?? new Date())}</Text>
                <Text style={styles.timer}>{clock(state.durationMillis / 1000)}</Text>
                <Text style={styles.hint}>Lock your phone and pray. Tap below after the salam.</Text>
                <Pressable style={[styles.button, styles.stop]} onPress={stop}>
                  <Text style={styles.buttonText}>Prayer finished</Text>
                </Pressable>
              </>
            ) : (
              <>
                <Pressable style={styles.button} onPress={start}>
                  <Text style={styles.buttonText}>Start prayer</Text>
                </Pressable>
                <Text style={styles.hint}>Tap as you join the row.</Text>
              </>
            )}
          </View>

          <Text style={styles.section}>Your prayers</Text>
          <FlatList
            data={prayers}
            keyExtractor={(p) => p.id}
            ListEmptyComponent={<Text style={styles.hint}>Your prayers will appear here.</Text>}
            renderItem={({ item }) => {
              const d = new Date(item.startedAt);
              return (
                <Pressable style={styles.row} onPress={() => setOpenId(item.id)}>
                  <Text style={styles.rowText}>
                    {prayerName(d)} · {d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}
                  </Text>
                  <Text style={styles.rowMeta}>{summary(item)}</Text>
                </Pressable>
              );
            }}
          />
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  home: { flex: 1, paddingHorizontal: 20 },
  title: { color: colors.cream, fontSize: 34, fontWeight: "700", marginTop: 24 },
  tagline: { color: "#b9b29f", fontSize: 15, marginTop: 4 },
  center: { alignItems: "center", paddingVertical: 48, gap: 12 },
  status: { color: colors.cream, fontSize: 18 },
  timer: { color: colors.cream, fontSize: 56, fontVariant: ["tabular-nums"], fontWeight: "300" },
  hint: { color: colors.muted, fontSize: 14, textAlign: "center" },
  button: { backgroundColor: colors.accent, paddingVertical: 18, paddingHorizontal: 40, borderRadius: 999, marginTop: 8 },
  stop: { backgroundColor: colors.stop },
  buttonText: { color: "white", fontSize: 18, fontWeight: "600" },
  section: { color: colors.cream, fontSize: 17, fontWeight: "600", marginBottom: 8 },
  row: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  rowText: { color: colors.cream, fontSize: 16 },
  rowMeta: { color: colors.muted, fontSize: 13, marginTop: 2 },
});
