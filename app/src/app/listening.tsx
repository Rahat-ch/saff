import { useEffect } from "react";
import { StyleSheet, Text, View } from "react-native";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useKeepAwake } from "expo-keep-awake";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInUp } from "react-native-reanimated";
import { usePrayers } from "../prayers";
import { clock, prayerName } from "../surahs";
import { colors, fonts } from "../theme";
import { BreathingRings, EASE_OUT, PressScale, meterToLevel } from "../ui";

const MAX_MS = 3 * 60 * 60 * 1000; // safety cap: 3 hours, long enough for tahajjud and taraweeh

export default function Listening() {
  const insets = useSafeAreaInsets();
  const { recorderState, startedAt, stop } = usePrayers();
  useKeepAwake("listening", { suppressDeactivateWarnings: true });

  async function finish() {
    const p = await stop();
    // Close the full-screen modal, then push the prayer onto the home stack so it swipes back to home like any page.
    router.dismissAll();
    if (p) setTimeout(() => router.push(`/prayer/${p.id}`), 50);
  }

  useEffect(() => {
    if (recorderState.isRecording && recorderState.durationMillis > MAX_MS) finish();
  }, [recorderState.durationMillis]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 28 }]}>
      <LinearGradient colors={[colors.bgDeep, "#10221b", colors.bgDeep]} style={StyleSheet.absoluteFill} />

      <Animated.View entering={FadeInUp.duration(600).easing(EASE_OUT)} style={{ alignItems: "center" }}>
        <Text style={styles.kicker}>LISTENING</Text>
        <Text style={styles.prayer}>{prayerName(startedAt ?? new Date())}</Text>
      </Animated.View>

      <Animated.View entering={FadeIn.delay(150).duration(900)} style={styles.center}>
        <BreathingRings size={280} active={recorderState.isRecording} level={meterToLevel(recorderState.metering)} />
        <Text style={styles.timer}>{clock(recorderState.durationMillis / 1000)}</Text>
      </Animated.View>

      <Animated.View entering={FadeInUp.delay(300).duration(600).easing(EASE_OUT)} style={{ alignItems: "center", gap: 18 }}>
        <Text style={styles.hint}>Lock your phone and pray.{"\n"}Saff keeps listening until you're done.</Text>
        <PressScale onPress={finish} style={styles.done} scale={0.95}>
          <Text style={styles.doneText}>Prayer finished</Text>
        </PressScale>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24 },
  kicker: { color: colors.accentLight, fontSize: 12, letterSpacing: 3, fontWeight: "600" },
  prayer: { color: colors.cream, fontSize: 40, fontFamily: fonts.display, marginTop: 6 },
  center: { alignItems: "center", gap: 28 },
  timer: { color: colors.cream, fontSize: 52, fontWeight: "200", fontVariant: ["tabular-nums"] },
  hint: { color: colors.muted, fontSize: 15, textAlign: "center", lineHeight: 22 },
  done: {
    backgroundColor: "rgba(243,234,211,0.08)",
    borderColor: "rgba(243,234,211,0.2)",
    borderWidth: 1,
    paddingVertical: 18,
    paddingHorizontal: 44,
    borderRadius: 999,
  },
  doneText: { color: colors.cream, fontSize: 18, fontWeight: "600" },
});
