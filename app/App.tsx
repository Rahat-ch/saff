import { useEffect, useState } from "react";
import { Alert, FlatList, Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import * as Linking from "expo-linking";
import * as Sharing from "expo-sharing";
import { Directory, File, Paths } from "expo-file-system";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";

const prayersDir = new Directory(Paths.document, "prayers");
const MAX_MS = 45 * 60 * 1000; // safety cap: stop after 45 minutes

function listPrayers(): File[] {
  if (!prayersDir.exists) prayersDir.create({ intermediates: true });
  return prayersDir
    .list()
    .filter((f): f is File => f instanceof File)
    .sort((a, b) => b.name.localeCompare(a.name));
}

function clock(ms: number) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export default function App() {
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const state = useAudioRecorderState(recorder, 500);
  const [prayers, setPrayers] = useState<File[]>(() => listPrayers());

  async function start() {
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
  }

  async function stop() {
    await recorder.stop();
    await setAudioModeAsync({ allowsRecording: false, allowsBackgroundRecording: false });
    if (recorder.uri) {
      const stamp = new Date().toISOString().slice(0, 16).replace("T", "_").replace(":", "-");
      await new File(recorder.uri).move(new File(prayersDir, `prayer_${stamp}.m4a`));
    }
    setPrayers(listPrayers());
  }

  // Tap-to-start entry point for the widget: saff://pray
  const url = Linking.useLinkingURL();
  useEffect(() => {
    if (url && Linking.parse(url).hostname === "pray" && !recorder.isRecording) start();
  }, [url]);

  useEffect(() => {
    if (state.isRecording && state.durationMillis > MAX_MS) stop();
  }, [state.durationMillis]);

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="light" />
      <Text style={styles.title}>Saff</Text>
      <Text style={styles.tagline}>Hear, understand, and reflect on what the imam recites.</Text>

      <View style={styles.center}>
        {state.isRecording ? (
          <>
            <Text style={styles.status}>Listening to the prayer</Text>
            <Text style={styles.timer}>{clock(state.durationMillis)}</Text>
            <Text style={styles.hint}>You can lock your phone and put it away.</Text>
            <Pressable style={[styles.button, styles.stop]} onPress={stop}>
              <Text style={styles.buttonText}>Prayer finished</Text>
            </Pressable>
          </>
        ) : (
          <Pressable style={styles.button} onPress={start}>
            <Text style={styles.buttonText}>Start prayer</Text>
          </Pressable>
        )}
      </View>

      <Text style={styles.section}>Recorded prayers</Text>
      <FlatList
        data={prayers}
        keyExtractor={(f) => f.uri}
        ListEmptyComponent={<Text style={styles.hint}>None yet.</Text>}
        renderItem={({ item }) => (
          <Pressable style={styles.row} onPress={() => Sharing.shareAsync(item.uri)}>
            <Text style={styles.rowText}>{item.name.replace("prayer_", "").replace(".m4a", "")}</Text>
            <Text style={styles.rowMeta}>{((item.size ?? 0) / 1e6).toFixed(1)} MB · Share</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0f1a17", paddingHorizontal: 20 },
  title: { color: "#f3ead3", fontSize: 34, fontWeight: "700", marginTop: 24 },
  tagline: { color: "#b9b29f", fontSize: 15, marginTop: 4 },
  center: { alignItems: "center", paddingVertical: 48, gap: 12 },
  status: { color: "#f3ead3", fontSize: 18 },
  timer: { color: "#f3ead3", fontSize: 56, fontVariant: ["tabular-nums"], fontWeight: "300" },
  hint: { color: "#8f8a7c", fontSize: 14, textAlign: "center" },
  button: { backgroundColor: "#2f7d62", paddingVertical: 18, paddingHorizontal: 40, borderRadius: 999, marginTop: 8 },
  stop: { backgroundColor: "#8a3b2e" },
  buttonText: { color: "white", fontSize: 18, fontWeight: "600" },
  section: { color: "#f3ead3", fontSize: 17, fontWeight: "600", marginBottom: 8 },
  row: { paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: "#2a3632" },
  rowText: { color: "#f3ead3", fontSize: 16 },
  rowMeta: { color: "#8f8a7c", fontSize: 13, marginTop: 2 },
});
