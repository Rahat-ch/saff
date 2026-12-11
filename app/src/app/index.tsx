import { useEffect, useState } from "react";
import { FlatList, Linking, StyleSheet, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  LinearTransition,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { usePrayers } from "../prayers";
import { SETUP_BYTES, isReady, prepare } from "../recognizer";
import type { Prayer } from "../store";
import { confirmAudiblePrayer, prayerMenu } from "../prayerActions";
import { MAX_LISTEN_MIN, SURAH_NAMES, prayerTitle } from "../surahs";
import { colors, fonts } from "../theme";
import { EASE_OUT, PressScale } from "../ui";
import { useSetting } from "../settings";

function summary(p: Prayer): string {
  if (p.status === "recording") return "Listening…";
  if (p.status === "analyzing") return "Finding the ayahs…";
  if (p.status === "error") return "Couldn't analyze · tap to retry";
  if (p.status === "recorded") return "Not analyzed yet";
  const names: string[] = [];
  for (const r of p.result?.rakahs ?? [])
    for (const s of r.segments) if (!s.isFatiha && !names.includes(SURAH_NAMES[s.surah])) names.push(SURAH_NAMES[s.surah]);
  return names.length ? names.join(" · ") : "Al-Fatiha only";
}

export default function Home() {
  const insets = useSafeAreaInsets();
  const { prayers, start, recorderState, update, remove } = usePrayers();

  async function onStart() {
    if (recorderState.isRecording) return router.push("/listening");
    if ((await confirmAudiblePrayer()) && (await start())) router.push("/listening");
  }

  return (
    <View style={{ flex: 1 }}>
      <LinearGradient colors={["#13261f", colors.bg]} style={StyleSheet.absoluteFill} end={{ x: 0.5, y: 0.45 }} />
      <FlatList
        data={prayers}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 24, paddingBottom: insets.bottom + 40, paddingHorizontal: 20 }}
        ListHeaderComponent={
          <View>
            <Animated.Text entering={FadeInDown.duration(600).easing(EASE_OUT)} style={styles.title}>
              Saff
            </Animated.Text>
            <Animated.Text entering={FadeInDown.delay(80).duration(600).easing(EASE_OUT)} style={styles.tagline}>
              Hear, understand, and reflect on what the imam recites.
            </Animated.Text>

            <Animated.View entering={FadeIn.delay(200).duration(700)} style={styles.hero}>
              <StartButton recording={recorderState.isRecording} onPress={onStart} />
              <Text style={[styles.hint, { marginTop: 26 }]}>
                {recorderState.isRecording ? "Listening now · tap to return" : "Tap right before the takbir"}
              </Text>
              {!recorderState.isRecording && (
                <Text style={[styles.hint, styles.subHint]}>
                  Tarawih or Qiyam? Start a new one before each set of rak'ahs. Saff listens for up to {MAX_LISTEN_MIN} minutes.
                </Text>
              )}
              {!recorderState.isRecording && <AutoStopSetting />}
            </Animated.View>

            <SetupCard />

            {prayers.length > 0 && <Text style={styles.section}>Your prayers</Text>}
          </View>
        }
        ListEmptyComponent={
          <Animated.View entering={FadeIn.delay(400)} style={styles.empty}>
            <Text style={styles.emptyTitle}>No prayers yet</Text>
            <Text style={styles.hint}>
              Start Saff when you join the congregation. After the salam, you'll see every surah and ayah the imam recited,
              with its meaning.
            </Text>
          </Animated.View>
        }
        // The credits sit at the bottom of the screen when the list is short.
        ListFooterComponentStyle={{ flexGrow: 1, justifyContent: "flex-end" }}
        ListFooterComponent={
          <Text style={styles.credits}>
            Recitation recognition by{" "}
            <Text style={styles.creditsLink} onPress={() => Linking.openURL("https://tilawa.dev")}>
              Tilawa (tilawa.dev)
            </Text>{" "}
            by Yazin, CC BY 4.0. Quran text and translation from the{" "}
            <Text style={styles.creditsLink} onPress={() => Linking.openURL("https://quran.foundation")}>
              Quran Foundation
            </Text>
            . Reference text from Tanzil.
          </Text>
        }
        renderItem={({ item, index }) => {
          const d = new Date(item.startedAt);
          return (
            <Animated.View
              entering={FadeInDown.delay(250 + Math.min(index, 8) * 60).duration(500).easing(EASE_OUT)}
              layout={LinearTransition.duration(300)}
            >
              <PressScale style={styles.row} onPress={() => router.push(`/prayer/${item.id}`)}
                onLongPress={() => prayerMenu(item, { update, remove })}
              >
                <View style={styles.rowIcon}>
                  <SymbolView
                    name={item.status === "analyzing" ? "waveform" : item.status === "error" ? "exclamationmark.circle" : "book.closed"}
                    tintColor={item.status === "error" ? colors.gold : colors.accentLight}
                    size={18}
                    animationSpec={item.status === "analyzing" ? { effect: { type: "pulse" }, repeating: true } : undefined}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>
                    {prayerTitle(item)}
                    <Text style={styles.rowDate}>  {d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}</Text>
                  </Text>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {summary(item)}
                  </Text>
                </View>
                <SymbolView name="chevron.right" tintColor={colors.muted} size={14} />
              </PressScale>
            </Animated.View>
          );
        }}
      />
    </View>
  );
}

/** Maghrib, Isha: stop the mic once the two recited rak'ahs are over, so the silent ones cost no battery. */
function AutoStopSetting() {
  const [on, setOn] = useSetting("autoStop");
  return (
    <View style={styles.setting}>
      <Text style={styles.settingText}>Stop listening after the recited rak'ahs</Text>
      <Switch value={on} onValueChange={setOn} trackColor={{ true: colors.accent }} accessibilityLabel="Stop listening after the recited rak'ahs" />
    </View>
  );
}

const mb = (n: number) => `${Math.round(n / 1e6)} MB`;

/** First run: download the recognition model on Wi-Fi, so the mosque needs no network. Gone once it's ready. */
function SetupCard() {
  const [ready, setReady] = useState(isReady);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (ready) return null;

  async function get() {
    setError(null);
    setLoaded(0);
    try {
      await prepare((n) => setLoaded(n));
      setReady(true);
    } catch (e: any) {
      setError(String(e?.message ?? e));
      setLoaded(null);
    }
  }

  const fraction = loaded === null ? 0 : loaded / SETUP_BYTES;
  return (
    <Animated.View entering={FadeInDown.delay(300).duration(500).easing(EASE_OUT)} style={styles.setup}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <SymbolView name="arrow.down.circle" tintColor={colors.accentLight} size={26} />
        <View style={{ flex: 1 }}>
          <Text style={styles.rowTitle}>Get Saff ready</Text>
          <Text style={styles.rowMeta}>
            {loaded === null
              ? `Download the recognition model once (${mb(SETUP_BYTES)}), ideally on Wi-Fi. After that Saff works with no signal.`
              : `Downloading… ${mb(loaded)} of ${mb(SETUP_BYTES)}`}
          </Text>
        </View>
      </View>
      {loaded !== null ? (
        <View style={styles.bar}>
          <View style={[styles.barFill, { width: `${Math.round(fraction * 100)}%` }]} />
        </View>
      ) : (
        <PressScale style={styles.setupButton} onPress={get}>
          <Text style={styles.setupButtonText}>{error ? "Try again" : `Download · ${mb(SETUP_BYTES)}`}</Text>
        </PressScale>
      )}
      {error && <Text style={[styles.rowMeta, { color: colors.gold }]}>{error}</Text>}
    </Animated.View>
  );
}

function StartButton({ recording, onPress }: { recording: boolean; onPress: () => void }) {
  // A slow glow behind the button, so it feels alive without being busy.
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, []);
  const glow = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 1], [0.25, 0.6]),
    transform: [{ scale: interpolate(t.value, [0, 1], [0.92, 1.08]) }],
  }));
  return (
    <View style={{ alignItems: "center", justifyContent: "center" }}>
      <Animated.View style={[styles.glow, glow]} />
      <PressScale onPress={onPress} scale={0.94} style={styles.start}>
        <SymbolView name={recording ? "waveform" : "person.2.wave.2"} tintColor="white" size={30} />
        <Text style={styles.startText}>{recording ? "Listening" : "Start prayer"}</Text>
      </PressScale>
    </View>
  );
}

const styles = StyleSheet.create({
  setting: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 18, paddingHorizontal: 8 },
  settingText: { color: colors.muted, fontSize: 14, flexShrink: 1 },
  title: { color: colors.cream, fontSize: 44, fontFamily: fonts.display },
  tagline: { color: "#b9b29f", fontSize: 15, marginTop: 2 },
  hero: { alignItems: "center", paddingTop: 44, paddingBottom: 40, gap: 18 },
  glow: { position: "absolute", width: 210, height: 210, borderRadius: 105, backgroundColor: colors.accent },
  start: {
    width: 172,
    height: 172,
    borderRadius: 86,
    backgroundColor: colors.accent,
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "#4fa585",
  },
  startText: { color: "white", fontSize: 18, fontWeight: "600" },
  hint: { color: colors.muted, fontSize: 14, textAlign: "center", lineHeight: 20 },
  subHint: { marginTop: 8, fontSize: 12.5, lineHeight: 18, opacity: 0.8, paddingHorizontal: 12 },
  section: { color: colors.cream, fontSize: 13, fontWeight: "600", letterSpacing: 1.2, textTransform: "uppercase", marginBottom: 10, opacity: 0.8 },
  empty: { alignItems: "center", gap: 8, paddingHorizontal: 16 },
  emptyTitle: { color: colors.cream, fontSize: 20, fontFamily: fonts.display },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: colors.card,
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
  },
  rowIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: colors.cardHi, alignItems: "center", justifyContent: "center" },
  rowTitle: { color: colors.cream, fontSize: 17, fontWeight: "600" },
  rowDate: { color: colors.muted, fontSize: 14, fontWeight: "400" },
  rowMeta: { color: colors.muted, fontSize: 14, marginTop: 2 },
  setup: { backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 14, marginBottom: 28 },
  setupButton: { backgroundColor: colors.accent, paddingVertical: 11, paddingHorizontal: 20, borderRadius: 999, alignSelf: "flex-start" },
  setupButtonText: { color: "white", fontWeight: "600", fontSize: 15 },
  bar: { height: 6, borderRadius: 3, backgroundColor: colors.cardHi, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3, backgroundColor: colors.accentLight },
  credits: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: "center", marginTop: 36, opacity: 0.8 },
  creditsLink: { color: colors.accentLight },
});
