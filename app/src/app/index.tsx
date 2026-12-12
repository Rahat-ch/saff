import { useState } from "react";
import { FlatList, Image, Pressable, Text, View, useWindowDimensions } from "react-native";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { SymbolView } from "expo-symbols";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInDown, LinearTransition } from "react-native-reanimated";
import { usePrayers } from "../prayers";
import { SETUP_BYTES, isReady, prepare } from "../recognizer";
import type { Prayer } from "../store";
import { confirmAudiblePrayer, prayerMenu } from "../prayerActions";
import { MAX_LISTEN_MIN, SURAH_NAMES, prayerTitle } from "../surahs";
import { fonts, makeStyles, useTheme } from "../theme";
import { EASE_OUT, PressScale, Wordmark } from "../ui";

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

/** "Today", "Yesterday", or a short date. */
function day(d: Date): string {
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(new Date()) - start(d)) / 86400000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, days < 7 ? { weekday: "long" } : { month: "short", day: "numeric" });
}

export default function Home() {
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const theme = useTheme();
  const { colors } = theme;
  const styles = useStyles();
  const { prayers, start, recorderState, update, remove } = usePrayers();
  const [ready, setReady] = useState(isReady);
  // The artwork is the entrance; it stays short enough that Start prayer is on screen on small phones.
  const artHeight = Math.round(Math.min(win.width * 0.98, win.height * 0.46));

  async function onStart() {
    if (recorderState.isRecording) return router.push("/listening");
    if ((await confirmAudiblePrayer()) && (await start())) router.push("/listening");
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={prayers}
        keyExtractor={(p) => p.id}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: insets.bottom + 40 }}
        ListHeaderComponent={
          <View>
            <View style={{ height: artHeight }}>
              <Animated.View entering={FadeIn.duration(700)} style={{ position: "absolute", inset: 0 }}>
                <Image source={theme.art} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessible={false} />
              </Animated.View>
              <LinearGradient
                colors={[colors.bg + "00", colors.bg]}
                locations={[0, 1]}
                style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: artHeight * 0.42 }}
              />
              <View style={[styles.header, { paddingTop: insets.top + 10 }]}>
                <Wordmark />
                <Pressable
                  onPress={() => router.push("/settings")}
                  hitSlop={10}
                  style={styles.settingsButton}
                  accessibilityRole="button"
                  accessibilityLabel="Settings"
                  accessibilityHint="Appearance, auto-stop and credits"
                >
                  <SymbolView name="slider.horizontal.3" tintColor={colors.text} size={20} />
                </Pressable>
              </View>
            </View>

            <View style={styles.hero}>
              {ready ? (
                <Animated.View entering={FadeIn.duration(500)} style={{ gap: 14 }}>
                  <PressScale onPress={onStart} scale={0.97} style={styles.start} accessibilityRole="button">
                    <SymbolView name="waveform" tintColor={colors.buttonText} size={20} />
                    <Text style={styles.startText}>{recorderState.isRecording ? "Listening · return" : "Start prayer"}</Text>
                  </PressScale>
                  <Text style={styles.hint}>
                    {recorderState.isRecording ? "Saff is listening now" : "Tap just before the takbir"}
                  </Text>
                  {!recorderState.isRecording && (
                    <Text style={styles.subHint}>
                      Tarawih or Qiyam? Start a new one before each set of rak'ahs. Saff listens for up to {MAX_LISTEN_MIN}{" "}
                      minutes.
                    </Text>
                  )}
                </Animated.View>
              ) : (
                <SetupCard onReady={() => setReady(true)} />
              )}
            </View>

            {prayers.length > 0 && (
              <Text style={styles.section} accessibilityRole="header">
                Your prayers
              </Text>
            )}
          </View>
        }
        ListEmptyComponent={
          <Animated.View entering={FadeIn.delay(400)} style={styles.empty}>
            <Text style={styles.emptyTitle}>No prayers yet</Text>
            <Text style={styles.subHint}>
              Start Saff when you join the congregation. After the salam, you'll see every surah and ayah the imam recited,
              with its meaning.
            </Text>
          </Animated.View>
        }
        ItemSeparatorComponent={() => <View style={styles.divider} />}
        renderItem={({ item, index }) => {
          const needsAction = item.status === "error" || item.status === "recorded";
          return (
            <Animated.View
              entering={FadeInDown.delay(150 + Math.min(index, 8) * 50).duration(500).easing(EASE_OUT)}
              layout={LinearTransition.duration(300)}
              style={{ paddingHorizontal: 24 }}
            >
              <PressScale
                scale={0.985}
                style={styles.row}
                onPress={() => router.push(`/prayer/${item.id}`)}
                onLongPress={() => prayerMenu(item, { update, remove })}
                accessibilityRole="button"
                accessibilityHint="Opens the prayer. Touch and hold for more."
              >
                <View style={{ flex: 1, gap: 3 }}>
                  <Text style={styles.rowTitle}>{prayerTitle(item)}</Text>
                  <Text style={[styles.rowMeta, needsAction && { color: colors.accent }]} numberOfLines={1}>
                    {item.status === "analyzing" && (
                      <SymbolView name="waveform" tintColor={colors.accent} size={12} animationSpec={{ effect: { type: "pulse" }, repeating: true }} />
                    )}
                    {item.status === "analyzing" ? " " : ""}
                    {summary(item)}
                  </Text>
                </View>
                <Text style={styles.rowDate}>{day(new Date(item.startedAt))}</Text>
                <SymbolView name="chevron.right" tintColor={colors.textSoft} size={13} />
              </PressScale>
            </Animated.View>
          );
        }}
      />
    </View>
  );
}

const mb = (n: number) => `${Math.round(n / 1e6)} MB`;

/** First run, in place of Start prayer: download the recognition model on Wi-Fi, so the mosque needs no network. */
function SetupCard({ onReady }: { onReady: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [loaded, setLoaded] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function get() {
    setError(null);
    setLoaded(0);
    try {
      await prepare((n) => setLoaded(n));
      onReady();
    } catch (e: any) {
      setError(String(e?.message ?? e));
      setLoaded(null);
    }
  }

  const fraction = loaded === null ? 0 : loaded / SETUP_BYTES;
  return (
    <Animated.View entering={FadeInDown.delay(200).duration(500).easing(EASE_OUT)} style={styles.setup}>
      <View style={{ gap: 4 }}>
        <Text style={styles.setupTitle}>Get Saff ready</Text>
        <Text style={styles.rowMeta}>
          {loaded === null
            ? `Download the recognition model once (${mb(SETUP_BYTES)}), ideally on Wi-Fi. After that Saff works with no signal.`
            : `Downloading… ${mb(loaded)} of ${mb(SETUP_BYTES)}`}
        </Text>
      </View>
      {loaded !== null ? (
        <View style={styles.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}>
          <View style={[styles.barFill, { width: `${Math.round(fraction * 100)}%` }]} />
        </View>
      ) : (
        <PressScale style={styles.start} onPress={get} scale={0.97} accessibilityRole="button">
          <SymbolView name="arrow.down.circle" tintColor={colors.buttonText} size={18} />
          <Text style={styles.startText}>{error ? "Try again" : `Download · ${mb(SETUP_BYTES)}`}</Text>
        </PressScale>
      )}
      {error && <Text style={[styles.rowMeta, { color: colors.danger }]}>{error}</Text>}
    </Animated.View>
  );
}

const useStyles = makeStyles((c) => ({
  header: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24 },
  settingsButton: { width: 44, height: 44, alignItems: "center", justifyContent: "center", marginRight: -10 },
  hero: { paddingHorizontal: 24, marginTop: -34, paddingBottom: 36 },
  start: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    minHeight: 60,
    borderRadius: 999,
    backgroundColor: c.button,
    shadowColor: "#000",
    shadowOpacity: 0.18,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
  },
  startText: { color: c.buttonText, fontSize: 19, fontWeight: "600" },
  hint: { color: c.textSoft, fontSize: 15.5, textAlign: "center" },
  subHint: { color: c.textSoft, fontSize: 13, lineHeight: 19, textAlign: "center", opacity: 0.85, paddingHorizontal: 12 },
  section: { color: c.text, fontSize: 28, fontFamily: fonts.display, paddingHorizontal: 24, marginBottom: 6 },
  empty: { alignItems: "center", gap: 8, paddingHorizontal: 32 },
  emptyTitle: { color: c.text, fontSize: 22, fontFamily: fonts.display },
  divider: { height: 1, backgroundColor: c.line, marginHorizontal: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 16, minHeight: 64 },
  rowTitle: { color: c.text, fontSize: 18, fontWeight: "600" },
  rowMeta: { color: c.textSoft, fontSize: 15 },
  rowDate: { color: c.textSoft, fontSize: 15 },
  setup: { backgroundColor: c.surface, borderRadius: 20, padding: 18, gap: 16, borderWidth: 1, borderColor: c.line },
  setupTitle: { color: c.text, fontSize: 22, fontFamily: fonts.display },
  bar: { height: 6, borderRadius: 3, backgroundColor: c.surfaceHi, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3, backgroundColor: c.accent },
}));
