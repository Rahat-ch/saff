import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { useKeepAwake } from "expo-keep-awake";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn, FadeInUp } from "react-native-reanimated";
import { usePrayers } from "../prayers";
import { MAX_LISTEN_MIN, clock, prayerName } from "../surahs";
import { fonts, makeStyles } from "../theme";
import { BreathingRings, EASE_OUT, PressScale, meterToLevel } from "../ui";

// Stop after MAX_LISTEN_MIN and analyze what was heard: long nights are recorded one set of rak'ahs at a time, which
// keeps the battery cost and the analysis time down.
const MAX_MS = MAX_LISTEN_MIN * 60 * 1000;

export default function Listening() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const { recorderState, startedAt, stop, autoStopped } = usePrayers();
  useKeepAwake("listening", { suppressDeactivateWarnings: true });
  const listeningSince = useRef(startedAt?.toISOString());

  async function finish() {
    const p = await stop();
    // Close the full-screen modal, then push the prayer onto the home stack so it swipes back to home like any page.
    router.dismissAll();
    if (p) setTimeout(() => router.push(`/prayer/${p.id}`), 50);
  }

  useEffect(() => {
    if (recorderState.isRecording && recorderState.durationMillis > MAX_MS) finish();
  }, [recorderState.durationMillis]);

  // Saff stopped by itself after the recited rak'ahs: the result is waiting when the phone is unlocked.
  useEffect(() => {
    if (!autoStopped || autoStopped.startedAt !== listeningSince.current) return;
    router.dismissAll();
    setTimeout(() => router.push(`/prayer/${autoStopped.id}`), 50);
  }, [autoStopped]);

  return (
    <View style={[styles.root, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 28 }]}>
      <Animated.View entering={FadeInUp.duration(600).easing(EASE_OUT)} style={{ alignItems: "center" }}>
        <Text style={styles.prayer} accessibilityRole="header">
          {prayerName(startedAt ?? new Date())}
        </Text>
      </Animated.View>

      <Animated.View entering={FadeIn.delay(150).duration(900)} style={styles.center}>
        <BreathingRings size={260} active={recorderState.isRecording} level={meterToLevel(recorderState.metering)} />
        <View style={{ alignItems: "center" }} accessible accessibilityLabel={`Listening, ${clock(recorderState.durationMillis / 1000)}`}>
          <Text style={styles.kicker}>LISTENING</Text>
          <Text style={styles.timer}>{clock(recorderState.durationMillis / 1000)}</Text>
        </View>
      </Animated.View>

      <Animated.View entering={FadeInUp.delay(300).duration(600).easing(EASE_OUT)} style={{ gap: 22, alignSelf: "stretch" }}>
        <View style={{ alignItems: "center", gap: 6 }}>
          <Text style={styles.lock}>Lock your phone and pray.</Text>
          <Text style={styles.hint}>Saff keeps listening until you're done,{"\n"}for up to {MAX_LISTEN_MIN} minutes.</Text>
        </View>
        <PressScale onPress={finish} style={styles.done} scale={0.96} accessibilityRole="button">
          <Text style={styles.doneText}>Prayer finished</Text>
        </PressScale>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  root: { flex: 1, alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24, backgroundColor: c.bg },
  prayer: { color: c.text, fontSize: 40, fontFamily: fonts.display },
  center: { alignItems: "center", gap: 26 },
  kicker: { color: c.accent, fontSize: 13, letterSpacing: 3, fontWeight: "700" },
  timer: { color: c.text, fontSize: 56, fontFamily: fonts.display, marginTop: 4, fontVariant: ["tabular-nums"] },
  lock: { color: c.text, fontSize: 18 },
  hint: { color: c.textSoft, fontSize: 15, textAlign: "center", lineHeight: 22 },
  done: {
    alignSelf: "stretch",
    alignItems: "center",
    borderColor: c.line,
    borderWidth: 1,
    backgroundColor: c.surface,
    paddingVertical: 18,
    borderRadius: 999,
  },
  doneText: { color: c.text, fontSize: 18, fontWeight: "600" },
}));
