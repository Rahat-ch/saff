// One ayah at a time, after the prayer: the Arabic, its meaning, and the prayer's reflection right below.
// Previous and next walk through the ayahs recited in this prayer, in order. Back returns to the summary.
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View, type ScrollViewInstance } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import { SymbolView } from "expo-symbols";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, { FadeIn } from "react-native-reanimated";
import { passage, type Passage } from "../../../api";
import { recitedSteps } from "../../../steps";
import { usePrayers } from "../../../prayers";
import { useReflection } from "../../../reflection";
import { SURAH_NAMES, prayerTitle } from "../../../surahs";
import { fonts, makeStyles, useTheme } from "../../../theme";
import { Ornament, PressScale, Skeleton } from "../../../ui";

export default function AyahReader() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = useStyles();
  const params = useLocalSearchParams<{ id: string; seg?: string; ayah?: string }>();
  const { prayers } = usePrayers();
  const prayer = prayers.find((p) => p.id === params.id);
  const steps = useMemo(() => recitedSteps(prayer?.result?.rakahs ?? []), [prayer?.result]);
  const [index, setIndex] = useState(() =>
    Math.max(0, steps.findIndex((s) => s.seg === Number(params.seg) && s.ayah === Number(params.ayah))),
  );
  const reflection = useReflection(params.id);
  const scroll = useRef<ScrollViewInstance>(null);

  const step = steps[index];
  const [data, setData] = useState<Passage | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!step) return;
    const s = step.segment;
    let live = true;
    setError(null);
    passage(s.surah, s.fromAyah, s.toAyah).then(
      (p) => live && setData(p),
      (e) => live && setError(String(e?.message ?? e)),
    );
    return () => {
      live = false;
    };
  }, [step?.seg]);

  if (!prayer || !step) return null;
  const title = prayerTitle(prayer);
  const verse = data && data.surah.number === step.segment.surah ? data.verses.find((v) => v.ayah === step.ayah) : undefined;
  const wholeSurah = data ? step.segment.fromAyah === 1 && step.segment.toAyah === data.surah.versesCount : false;
  // Short ayahs sit centred; longer ones read right to left from the right edge, like a page.
  const long = (verse?.textUthmani.length ?? 0) > 70;

  function go(delta: number) {
    const next = index + delta;
    if (next < 0 || next >= steps.length) return;
    Haptics.selectionAsync();
    reflection.flush();
    setIndex(next);
    router.setParams({ seg: String(steps[next].seg), ayah: String(steps[next].ayah) });
  }

  return (
    <ScrollView
      ref={scroll}
      automaticallyAdjustKeyboardInsets
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 32, paddingHorizontal: 24 }}
    >
      <View style={styles.topBar}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(`/prayer/${prayer.id}`))}
          hitSlop={14}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${title}`}
        >
          <SymbolView name="chevron.left" tintColor={colors.text} size={17} />
          <Text style={styles.backText}>{title}</Text>
        </Pressable>
      </View>

      <Animated.View key={`${step.seg}:${step.ayah}`} entering={FadeIn.duration(350)} style={styles.reader}>
        <Text style={styles.kicker} accessibilityRole="header">
          {title.toUpperCase()}  ·  RAK'AH {step.rakah}
        </Text>
        <Text style={styles.surah}>{data?.surah.nameSimple ?? SURAH_NAMES[step.segment.surah]}</Text>
        <Text style={styles.ref}>
          Surah {step.segment.surah}  ·  Ayah {step.ayah}
        </Text>

        <Ornament style={{ marginVertical: 26 }} />

        {verse ? (
          <>
            <Text style={[styles.arabic, long && styles.arabicLong]} selectable>
              {verse.textUthmani} <Text style={styles.marker}>﴿{verse.ayah}﴾</Text>
            </Text>
            <Text style={styles.meaning} selectable>
              {verse.translation}
            </Text>
          </>
        ) : error ? (
          <Text style={styles.error}>{error}</Text>
        ) : (
          <View style={{ gap: 14, alignItems: "center", alignSelf: "stretch" }}>
            <Skeleton width="80%" height={28} />
            <Skeleton width="70%" height={18} />
            <Skeleton width="50%" height={18} />
          </View>
        )}
      </Animated.View>

      <View style={styles.nav}>
        <NavButton icon="chevron.left" label="Previous ayah" disabled={index === 0} onPress={() => go(-1)} />
        <Text style={styles.count} accessibilityLabel={`Ayah ${step.pos} of ${step.len}${wholeSurah ? "" : " recited"}`}>
          {step.pos} of {step.len}
          {wholeSurah || !data ? "" : " recited"}
        </Text>
        <NavButton icon="chevron.right" label="Next ayah" disabled={index === steps.length - 1} onPress={() => go(1)} />
      </View>

      <View style={styles.reflect}>
        <View style={styles.reflectHead}>
          <Text style={styles.reflectTitle}>Prayer reflection</Text>
          <SymbolView name="pencil" tintColor={colors.accent} size={17} />
        </View>
        <TextInput
          style={styles.input}
          multiline
          placeholder="What stayed with you from this prayer?"
          placeholderTextColor={colors.textSoft}
          value={reflection.text}
          onChangeText={reflection.onChange}
          onBlur={reflection.flush}
          onFocus={() => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 300)}
          accessibilityLabel="Prayer reflection"
          accessibilityHint="Private to you. Share it from the prayer summary if you choose."
        />
        <Text style={styles.private}>Private until you choose to share it.</Text>
      </View>
    </ScrollView>
  );
}

function NavButton({ icon, label, disabled, onPress }: { icon: string; label: string; disabled: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const styles = useStyles();
  return (
    <PressScale
      onPress={disabled ? undefined : onPress}
      scale={0.92}
      style={[styles.navButton, disabled && { opacity: 0.35 }]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={6}
    >
      <SymbolView name={icon as any} tintColor={colors.text} size={16} />
    </PressScale>
  );
}

const useStyles = makeStyles((c) => ({
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", minHeight: 44 },
  back: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8 },
  backText: { color: c.text, fontSize: 17 },
  reader: { alignItems: "center", paddingTop: 36 },
  kicker: { color: c.accent, fontSize: 12.5, letterSpacing: 2.6, fontWeight: "700" },
  surah: { color: c.text, fontSize: 40, fontFamily: fonts.display, marginTop: 10, textAlign: "center" },
  ref: { color: c.textSoft, fontSize: 16, marginTop: 6 },
  arabic: {
    color: c.text,
    fontSize: 32,
    lineHeight: 64,
    fontFamily: fonts.arabic,
    writingDirection: "rtl",
    textAlign: "center",
    alignSelf: "stretch",
  },
  arabicLong: { textAlign: "right" },
  marker: { color: c.accent, fontSize: 24 },
  meaning: { color: c.text, fontSize: 21, lineHeight: 30, fontFamily: fonts.display, textAlign: "center", marginTop: 18 },
  error: { color: c.textSoft, fontSize: 15, textAlign: "center" },
  nav: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 36, marginTop: 34 },
  navButton: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 1,
    borderColor: c.line,
    alignItems: "center",
    justifyContent: "center",
  },
  count: { color: c.textSoft, fontSize: 16, minWidth: 64, textAlign: "center", fontVariant: ["tabular-nums"] },
  reflect: { marginTop: 40, borderTopWidth: 1, borderColor: c.line, paddingTop: 24 },
  reflectHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  reflectTitle: { color: c.text, fontSize: 26, fontFamily: fonts.display },
  input: {
    color: c.text,
    fontSize: 17,
    lineHeight: 24,
    minHeight: 96,
    marginTop: 12,
    paddingVertical: 10,
    textAlignVertical: "top",
    borderBottomWidth: 1,
    borderColor: c.line,
  },
  private: { color: c.textSoft, fontSize: 13, marginTop: 10 },
}));
