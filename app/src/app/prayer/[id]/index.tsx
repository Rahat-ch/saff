import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Linking,
  Modal,
  PanResponder,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
  Platform,
  type HostInstance,
  type ScrollViewInstance,
} from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import * as Haptics from "expo-haptics";
import * as Sharing from "expo-sharing";
import { Icon } from "../../../icon";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeOut,
  LinearTransition,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { passage, reflections, type Passage, type Reflection, type Reflections, type Segment } from "../../../api";
import { COMMUNITY_RULES, QURANREFLECT_TERMS, authorKey, withoutHidden } from "../../../community";
import { usePrayers } from "../../../prayers";
import { useReflection } from "../../../reflection";
import { ayahHref } from "../../../steps";
import { newShareId, shareReflection, shareStatus, signOut, useQuranId } from "../../../quranId";
import { audioFile, type Prayer } from "../../../store";
import { prayerMenu, renamePrayer } from "../../../prayerActions";
import { getSettings, useSetting } from "../../../settings";
import { SURAH_NAMES, clock, prayerTitle, rangeLabel } from "../../../surahs";
import { fonts, makeStyles, useTheme } from "../../../theme";
import { EASE_OUT, PressScale, Skeleton } from "../../../ui";

export default function PrayerDetail() {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { prayers, analyze, update, remove, progress } = usePrayers();
  const prayer = prayers.find((p) => p.id === id);
  const draft = useReflection(id);
  const reflection = draft.text;
  const scroll = useRef<ScrollViewInstance>(null);

  if (!prayer) return null;
  const started = new Date(prayer.startedAt);
  const rakahs = prayer.result?.rakahs ?? [];
  const recited = rakahs.flatMap((r) => r.segments.filter((s) => !s.isFatiha));

  function goBack() {
    router.canGoBack() ? router.back() : router.replace("/");
  }

  let cardIndex = 0;
  // Each recited passage's place among them, for links to the focused ayah view.
  let recitedIndex = 0;

  return (
    <ScrollView
      ref={scroll}
      // Leaves room for the keyboard, so the reflection box stays visible while typing.
      automaticallyAdjustKeyboardInsets
      contentContainerStyle={{ flexGrow: 1, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 24, paddingHorizontal: 20 }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
    >
      <View style={styles.topBar}>
        <Pressable onPress={goBack} hitSlop={14} style={styles.back}>
          <Icon name="chevron.left" tintColor={colors.text} size={17} />
          <Text style={styles.backText}>Prayers</Text>
        </Pressable>
        <Pressable onPress={() => prayerMenu(prayer, { update, remove }, goBack)} hitSlop={14} accessibilityLabel="More">
          <Icon name="ellipsis.circle" tintColor={colors.accent} size={22} />
        </Pressable>
      </View>

      <Animated.View entering={FadeInDown.duration(500).easing(EASE_OUT)}>
        <Pressable onPress={() => renamePrayer(prayer, { update })} style={styles.titleRow} accessibilityHint="Rename this prayer">
          <Text style={styles.title}>{prayerTitle(prayer)}</Text>
          <Icon name="pencil" tintColor={colors.textSoft} size={16} style={{ marginTop: 14 }} />
        </Pressable>
      </Animated.View>
      <Animated.Text entering={FadeInDown.delay(60).duration(500).easing(EASE_OUT)} style={styles.meta}>
        {started.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} ·{" "}
        {started.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · {clock(prayer.durationSec)}
      </Animated.Text>
      {prayer.autoStoppedAtSec !== undefined && (
        <Animated.Text entering={FadeInDown.delay(90).duration(500).easing(EASE_OUT)} style={styles.meta}>
          Saff stopped listening at {clock(prayer.autoStoppedAtSec)}, after the recited rak'ahs
        </Animated.Text>
      )}

      {prayer.status === "analyzing" && <Analyzing fraction={progress[prayer.id]} durationSec={prayer.durationSec} />}

      {prayer.status === "error" && (
        <Animated.View entering={FadeIn} style={styles.notice}>
          <Icon name="exclamationmark.circle" tintColor={colors.danger} size={22} />
          <Text style={styles.noticeText}>Couldn't analyze this prayer. {prayer.error}</Text>
          <PressScale style={styles.smallButton} onPress={() => analyze(prayer)}>
            <Text style={styles.smallButtonText}>Try again</Text>
          </PressScale>
        </Animated.View>
      )}
      {prayer.status === "recorded" && (
        <PressScale style={[styles.smallButton, { marginTop: 20 }]} onPress={() => analyze(prayer)}>
          <Text style={styles.smallButtonText}>Find the ayahs</Text>
        </PressScale>
      )}

      {prayer.status === "done" && recited.length === 0 && (
        <Animated.Text entering={FadeIn} style={styles.empty}>
          No recitation was recognized beyond Al-Fatiha. Dhuhr and Asr, and the last rak'ahs of Maghrib and Isha, are
          recited silently.
        </Animated.Text>
      )}

      {prayer.status === "done" && recited.length > 0 && (
        <Animated.View entering={FadeInDown.delay(120).duration(500).easing(EASE_OUT)} style={styles.chips}>
          {recited.map((s, i) => (
            <View key={i} style={styles.chip}>
              <Text style={styles.chipText}>
                {SURAH_NAMES[s.surah]} {s.fromAyah}
                {s.toAyah !== s.fromAyah ? `–${s.toAyah}` : ""}
              </Text>
            </View>
          ))}
        </Animated.View>
      )}

      {rakahs.map((r) => (
        <View key={r.index} style={styles.rakah}>
          <Animated.Text entering={FadeIn.delay(150 + cardIndex * 90)} style={styles.rakahLabel}>
            Rak'ah {r.index}
          </Animated.Text>
          {r.segments.map((s, i) => {
            const delay = 180 + cardIndex++ * 90;
            return s.isFatiha ? (
              <Animated.View key={i} entering={FadeInDown.delay(delay).duration(450).easing(EASE_OUT)} style={styles.fatiha}>
                <Icon name="book.pages" tintColor={colors.textSoft} size={14} />
                <Text style={styles.fatihaText}>Al-Fatiha · {clock(s.startSec)}</Text>
              </Animated.View>
            ) : (
              <Animated.View key={i} entering={FadeInDown.delay(delay).duration(500).easing(EASE_OUT)}>
                <SegmentCard segment={s} prayerId={prayer.id} seg={recitedIndex++} />
              </Animated.View>
            );
          })}
        </View>
      ))}

      {prayer.status === "done" && (
        <Animated.View entering={FadeInDown.delay(300 + cardIndex * 90).duration(500)} style={styles.reflectBox}>
          <Text style={styles.reflectTitle}>Prayer reflection</Text>
          <TextInput
            style={styles.input}
            multiline
            placeholder="What stayed with you from this prayer?"
            placeholderTextColor={colors.textSoft}
            value={reflection}
            onChangeText={draft.onChange}
            onBlur={draft.flush}
            accessibilityLabel="Prayer reflection"
            // The box is the last thing on the page: once the keyboard is up, scroll it into view.
            onFocus={() => setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 300)}
          />
          <ShareReflection
            text={reflection}
            segments={rakahs.flatMap((r) => r.segments)}
            shared={prayer.shared}
            onShared={(shared) => {
              draft.flush();
              update({ ...prayer, reflection, shared });
            }}
          />
        </Animated.View>
      )}

      {/* Pushes the note below to the bottom of the screen when the page is short. */}
      <View style={{ flexGrow: 1, minHeight: 32 }} />
      {audioFile(prayer).exists ? (
        <Pressable onPress={() => Sharing.shareAsync(audioFile(prayer).uri)} style={styles.share} hitSlop={10}>
          <Icon name="square.and.arrow.up" tintColor={colors.textSoft} size={15} />
          <Text style={styles.shareText}>Share the recording</Text>
        </Pressable>
      ) : (
        <View style={styles.share}>
          <Icon name="lock.shield" tintColor={colors.textSoft} size={15} />
          <Text style={styles.shareText}>The recording was deleted once the ayahs were found.</Text>
        </View>
      )}
    </ScrollView>
  );
}

/** Quran Foundation's limits for a note. */
const MIN_SHARE = 6;

/**
 * "Share with the community": posts the reflection publicly on QuranReflect, attached to the ayahs recited in this
 * prayer, as a note in the person's Quran ID account. Signing in with Quran ID happens on the first share.
 */
function ShareReflection({
  text,
  segments,
  shared,
  onShared,
}: {
  text: string;
  segments: Segment[];
  shared?: Prayer["shared"];
  onShared: (shared: NonNullable<Prayer["shared"]>) => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const name = useQuranId();
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const [agreed, setAgreed] = useSetting("communityRules");
  // The surahs chosen in the sheet, shared once the sheet has finished closing: iOS won't present Quran ID's sign-in
  // sheet while another sheet is still being dismissed, and the sign-in would then never return.
  const chosenRef = useRef<Segment[] | null>(null);
  const body = text.trim();
  const recited = segments.filter((s) => !s.isFatiha);
  const passages = recited.length > 0 ? recited : segments.filter((s) => s.isFatiha).slice(0, 1);
  // A share that failed after the app had shown it as sent can be tried again.
  const failed = shared?.status === "failed" && shared.text === body;
  const alreadyShared = shared && shared.text === body && !failed;

  // A share still publishing when the app got its answer: ask how it ended (once per visit).
  useEffect(() => {
    if (shared?.status !== "pending" || !shared.shareId) return;
    let live = true;
    shareStatus(shared.shareId)
      .then((r) => {
        if (live && r.status !== "pending") onShared({ ...shared, noteId: r.noteId, published: r.published, status: r.status });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [shared?.shareId, shared?.status]);

  if (passages.length === 0) return null;

  function open() {
    if (body.length < MIN_SHARE) {
      Alert.alert("Write a little more first", "A reflection needs at least a few words to be shared.");
      return;
    }
    Haptics.selectionAsync();
    if (agreed) return setPicking(true);
    Alert.alert("Community rules", COMMUNITY_RULES, [
      { text: "Read the terms", onPress: () => Linking.openURL(QURANREFLECT_TERMS) },
      { text: "Cancel", style: "cancel" },
      {
        text: "I agree",
        onPress: () => {
          setAgreed(true);
          setPicking(true);
        },
      },
    ]);
  }

  function choose(chosen: Segment[]) {
    chosenRef.current = chosen;
    setBusy(true);
    setPicking(false);
    // Android never says that the sheet has closed (onDismiss is iOS only), and doesn't need the wait.
    if (Platform.OS !== "ios") onSheetClosed();
  }

  function onSheetClosed() {
    const chosen = chosenRef.current;
    chosenRef.current = null;
    if (chosen) share(chosen);
  }

  async function share(chosen: Segment[]) {
    setBusy(true);
    try {
      const ranges = chosen.map((s) => (s.isFatiha ? "1:1-1:7" : `${s.surah}:${s.fromAyah}-${s.surah}:${s.toAyah}`));
      const shareId = newShareId();
      const r = await shareReflection(body, ranges, true, shareId);
      if (!r) return; // sign-in cancelled
      onShared({ text: body, noteId: r.noteId, published: r.published, status: r.status, at: new Date().toISOString(), shareId });
      const sent = r.published || r.status === "pending";
      Haptics.notificationAsync(sent ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning);
      if (!sent) {
        Alert.alert(
          "Saved, not yet public",
          "Your reflection was saved to your Quran.com notes, but publishing it to QuranReflect didn't complete. You can publish it from Quran.com.",
        );
      }
    } catch (e) {
      Alert.alert("Couldn't share", (e as Error).message || "Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.shareBox}>
      {alreadyShared ? (
        <View style={styles.sharedRow}>
          <Icon
            name={shared.published ? "checkmark.circle.fill" : shared.status === "pending" ? "paperplane.fill" : "tray.and.arrow.down"}
            tintColor={colors.accent}
            size={18}
          />
          <Text style={styles.sharedText}>
            {shared.published
              ? "Shared with the community on QuranReflect"
              : shared.status === "pending"
                ? "Sent to QuranReflect. It may take a minute to appear."
                : "Saved to your Quran.com notes"}
          </Text>
        </View>
      ) : (
        <PressScale style={[styles.shareButton, busy && { opacity: 0.6 }]} onPress={busy ? undefined : open} accessibilityRole="button">
          {busy ? <ActivityIndicator color={colors.buttonText} /> : <Icon name="person.2.fill" tintColor={colors.buttonText} size={16} />}
          <Text style={styles.shareButtonText}>{busy ? "Sharing…" : "Share with the community"}</Text>
        </PressScale>
      )}
      {failed && <Text style={styles.shareHint}>Your last share didn't go through. You can try again.</Text>}
      <Text style={styles.shareHint}>
        {name === undefined
          ? " "
          : name === null
            ? "Sign in with Quran ID to share your reflection on QuranReflect."
            : `Signed in with Quran ID${name ? ` as ${name}` : ""} · `}
        {name !== null && name !== undefined && (
          <Text style={styles.shareLink} onPress={() => signOut()}>
            Sign out
          </Text>
        )}
      </Text>
      <ShareSheet
        visible={picking}
        body={body}
        passages={passages}
        name={name}
        onCancel={() => setPicking(false)}
        onShare={choose}
        onClosed={onSheetClosed}
      />
    </View>
  );
}

/**
 * The share step, as an iOS page sheet (swipe down to cancel): the reflection, the recited surahs to attach it to
 * (all ticked to start; at least one), and who it will be posted as.
 */
function ShareSheet({
  visible,
  body,
  passages,
  name,
  onCancel,
  onShare,
  onClosed,
}: {
  visible: boolean;
  body: string;
  passages: Segment[];
  name: string | null | undefined;
  onCancel: () => void;
  onShare: (chosen: Segment[]) => void;
  onClosed: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [chosen, setChosen] = useState<boolean[]>(() => passages.map(() => true));
  useEffect(() => {
    if (visible) setChosen(passages.map(() => true));
  }, [visible, passages.length]);
  const picked = passages.filter((_, i) => chosen[i]);
  const label = (s: Segment) => (s.isFatiha ? "Al-Fatiha 1–7" : `${SURAH_NAMES[s.surah]} ${rangeLabel(s.surah, s.fromAyah, s.toAyah)}`);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onCancel}
      onDismiss={onClosed}
    >
      <View style={[styles.pickSheet, { paddingBottom: insets.bottom + 20 }]}>
        <View style={styles.sheetBar}>
          <Pressable onPress={onCancel} hitSlop={14}>
            <Text style={styles.sheetCancel}>Cancel</Text>
          </Pressable>
          <Text style={styles.pickTitle}>Share with the community</Text>
          <View style={{ width: 52 }} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 22, gap: 22 }}>
          <View style={styles.pickQuote}>
            <Text style={styles.pickQuoteText} numberOfLines={8}>
              {body}
            </Text>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={styles.rakahLabel}>Attach to</Text>
            {passages.map((s, i) => (
              <PressScale
                key={i}
                scale={0.985}
                style={[styles.pickRow, chosen[i] && styles.pickRowOn]}
                onPress={() => {
                  Haptics.selectionAsync();
                  setChosen((c) => c.map((v, j) => (j === i ? !v : v)));
                }}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: !!chosen[i] }}
              >
                <Icon
                  name={chosen[i] ? "checkmark.circle.fill" : "circle"}
                  tintColor={chosen[i] ? colors.accent : colors.textSoft}
                  size={22}
                />
                <Text style={styles.pickRowText}>{label(s)}</Text>
              </PressScale>
            ))}
            <Text style={styles.shareHint}>Others reading reflections on these ayahs will see yours.</Text>
          </View>
        </ScrollView>
        <View style={{ paddingHorizontal: 22, gap: 10 }}>
          <PressScale
            style={[styles.shareButton, picked.length === 0 && { opacity: 0.4 }]}
            onPress={picked.length === 0 ? undefined : () => onShare(picked)}
            accessibilityRole="button"
          >
            <Icon name="paperplane.fill" tintColor={colors.buttonText} size={16} />
            <Text style={styles.shareButtonText}>Share publicly</Text>
          </PressScale>
          <Text style={styles.shareHint}>
            {name
              ? `Posted on QuranReflect as ${name}.`
              : name === ""
                ? "Posted on QuranReflect under your Quran ID."
                : "You'll sign in with Quran ID first. It's posted on QuranReflect under your name."}
          </Text>
        </View>
      </View>
    </Modal>
  );
}

/** Recognition runs on the phone: a real progress bar through the recording. */
function Analyzing({ fraction, durationSec }: { fraction?: number; durationSec: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const started = fraction !== undefined;
  const f = fraction ?? 0;
  return (
    <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.analyzing}>
      <Icon name="waveform" tintColor={colors.accent} size={34} animationSpec={{ effect: { type: "pulse" }, repeating: true }} />
      <Text style={styles.noticeText}>{started ? "Finding each ayah…" : "Getting ready…"}</Text>
      <View style={styles.bar}>
        <View style={[styles.barFill, { width: `${Math.round(f * 100)}%` }]} />
      </View>
      <Text style={styles.cardMeta}>
        {started && durationSec > 0 ? `${clock(f * durationSec)} of ${clock(durationSec)} · on this phone` : "On this phone, no internet needed"}
      </Text>
      <View style={{ width: "100%", gap: 12, marginTop: 16 }}>
        <Skeleton width="45%" height={18} />
        <Skeleton width="90%" />
        <Skeleton width="75%" />
      </View>
    </Animated.View>
  );
}

function SegmentCard({ segment: s, prayerId, seg }: { segment: Segment; prayerId: string; seg: number }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [data, setData] = useState<Passage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    passage(s.surah, s.fromAyah, s.toAyah).then(setData, (e) => setError(String(e.message ?? e)));
  }, [s.surah, s.fromAyah, s.toAyah]);

  return (
    <Animated.View layout={LinearTransition.duration(280).easing(EASE_OUT)} style={styles.card}>
      <PressScale
        scale={0.985}
        onPress={() => {
          Haptics.selectionAsync();
          setOpen(!open);
        }}
        style={styles.cardHead}
      >
        <View style={{ flex: 1 }}>
          <Text style={styles.surah}>{data?.surah.nameSimple ?? SURAH_NAMES[s.surah]}</Text>
          <Text style={styles.cardMeta}>
            {data ? `${data.surah.translatedName} · ` : ""}
            {rangeLabel(s.surah, s.fromAyah, s.toAyah)} · {clock(s.startSec)}
          </Text>
        </View>
        {data && (
          <Animated.Text entering={FadeIn.duration(400)} style={styles.surahArabic}>
            {data.surah.nameArabic}
          </Animated.Text>
        )}
        <Icon name={open ? "chevron.up" : "chevron.down"} tintColor={colors.textSoft} size={13} style={{ marginLeft: 10 }} />
      </PressScale>

      {open && !data && !error && (
        <View style={{ gap: 12, marginTop: 18 }}>
          <Skeleton width="85%" height={20} style={{ alignSelf: "flex-end" }} />
          <Skeleton width="95%" />
          <Skeleton width="60%" />
        </View>
      )}
      {error && <Text style={[styles.cardMeta, { marginTop: 10 }]}>{error}</Text>}
      {open &&
        data?.verses.map((v, i) => (
          <Animated.View key={v.key} entering={FadeIn.delay(i * 40).duration(400)} style={styles.verse}>
            <PressScale
              scale={0.985}
              onPress={() => router.push(ayahHref(prayerId, seg, v.ayah))}
              accessibilityRole="button"
              accessibilityHint="Opens this ayah on its own, with your reflection"
            >
              <Text style={styles.arabic}>
                {v.textUthmani} <Text style={styles.ayahNum}>﴿{v.ayah}﴾</Text>
              </Text>
              <Text style={styles.translation}>
                <Text style={styles.ayahNumEn}>{v.ayah}. </Text>
                {v.translation}
              </Text>
            </PressScale>
          </Animated.View>
        ))}
      {open && data && <CommunityReflections segment={s} />}
    </Animated.View>
  );
}

/**
 * What others reflected on the same ayahs, from QuranReflect (read only, no sign-in). Hidden when there are none
 * or there's no signal and no earlier copy.
 */
function CommunityReflections({ segment: s }: { segment: Segment }) {
  const { colors } = useTheme();
  const styles = useStyles();
  const [data, setData] = useState<Reflections | null>(null);
  const [shown, setShown] = useState<{
    reflection: Reflection;
    from: Rect;
  } | null>(null);
  const cards = useRef(new Map<string, HostInstance>());
  const [expanded, setExpanded] = useState(false);
  const [blocked, setBlocked] = useSetting("blockedAuthors");
  const [hidden, setHidden] = useSetting("hiddenPosts");

  useEffect(() => {
    reflections(s.surah, s.fromAyah, s.toAyah).then(setData, () => setData(null));
  }, [s.surah, s.fromAyah, s.toAyah]);

  const posts = data ? withoutHidden(data.reflections, blocked, hidden) : [];
  if (posts.length === 0 && !shown) return null;
  return (
    <Animated.View
      entering={FadeIn.duration(400)}
      layout={LinearTransition.duration(280).easing(EASE_OUT)}
      style={styles.community}
    >
      <PressScale
        scale={0.985}
        style={styles.communityHead}
        onPress={() => {
          Haptics.selectionAsync();
          setExpanded(!expanded);
        }}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
      >
        <Icon name="person.2" tintColor={colors.accent} size={15} />
        <Text style={[styles.communityTitle, { flex: 1 }]}>
          {expanded ? "Others' reflections" : "See others' reflections"}
        </Text>
        <Icon name={expanded ? "chevron.up" : "chevron.down"} tintColor={colors.accent} size={12} />
      </PressScale>
      {expanded &&
        posts.map((r) => (
        <Animated.View key={r.id} entering={FadeInDown.duration(380).easing(EASE_OUT)}>
        <View
          collapsable={false}
          ref={(v) => {
            if (v) cards.current.set(r.id, v);
            else cards.current.delete(r.id);
          }}
          style={{ opacity: shown?.reflection.id === r.id ? 0 : 1 }}
        >
          <PressScale
            scale={0.985}
            style={styles.reflection}
            onPress={() => {
              Haptics.selectionAsync();
              cards.current
                .get(r.id)
                ?.measureInWindow((x, y, width, height) => setShown({ reflection: r, from: { x, y, width, height } }));
            }}
            accessibilityHint="Shows the whole reflection"
          >
            <Text style={styles.reflectionText} numberOfLines={4}>
              {r.excerpt}
            </Text>
            <View style={styles.reflectionMeta}>
              <Text style={styles.reflectionAuthor} numberOfLines={1}>
                {r.author.name}
                {r.author.verified ? " ✓" : ""} · {r.kind}
              </Text>
              {r.likes > 0 && (
                <View style={styles.likes}>
                  <Icon name="heart" tintColor={colors.textSoft} size={12} />
                  <Text style={styles.reflectionAuthor}>{r.likes}</Text>
                </View>
              )}
            </View>
          </PressScale>
        </View>
        </Animated.View>
        ))}
      {expanded && (
        <Text style={styles.communityCredit}>From QuranReflect by Quran Foundation · tap to read in full</Text>
      )}
      {shown && (
        <ReflectionSheet
          reflection={shown.reflection}
          from={shown.from}
          passage={s}
          onReport={(r) => setHidden([...getSettings().hiddenPosts, r.id])}
          onBlock={(r) => setBlocked([...getSettings().blockedAuthors, authorKey(r)])}
          onClosed={() => setShown(null)}
        />
      )}
    </Animated.View>
  );
}

type Rect = { x: number; y: number; width: number; height: number };

const OPEN_SPRING = { damping: 22, stiffness: 210, mass: 0.9 };
const CLOSE_MS = 300;
const SWIPE_OUT_MS = 320;
/** A downward drag past this many points, or a flick faster than this (points per ms), dismisses the panel. */
const SWIPE_DISMISS_PX = 130;
const SWIPE_DISMISS_VELOCITY = 0.9;

/**
 * One reflection in full. The tapped card grows into a large panel over a dimmed page, and shrinks back into
 * its place on close (Done, or a tap outside). The panel's content is laid out at full size from the start and
 * revealed as the panel grows, so the text never reflows mid-animation.
 */
function ReflectionSheet({
  reflection: r,
  from,
  passage: s,
  onReport,
  onBlock,
  onClosed,
}: {
  reflection: Reflection;
  from: Rect;
  passage: Segment;
  onReport: (r: Reflection) => void;
  onBlock: (r: Reflection) => void;
  onClosed: () => void;
}) {
  const { colors } = useTheme();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const win = useWindowDimensions();
  const to: Rect = {
    x: 12,
    y: insets.top + 16,
    width: win.width - 24,
    height: win.height - insets.top - insets.bottom - 32,
  };
  const p = useSharedValue(0);
  /** How far the panel is dragged down, in points. */
  const drag = useSharedValue(0);
  const closing = useRef(false);

  useEffect(() => {
    p.value = withSpring(1, OPEN_SPRING);
  }, []);

  /** Done, a tap outside, or the back gesture: the panel shrinks back into its card. */
  function close() {
    if (closing.current) return;
    closing.current = true;
    Haptics.selectionAsync();
    p.value = withTiming(0, { duration: CLOSE_MS, easing: EASE_OUT });
    drag.value = withTiming(0, { duration: CLOSE_MS, easing: EASE_OUT });
    setTimeout(onClosed, CLOSE_MS);
  }

  function report() {
    Alert.alert(
      "Report this reflection?",
      `It will be hidden in Saff. To report the reflection or ${r.author.name}, use the ••• menu on the QuranReflect page that opens. QuranReflect reviews reports.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Report",
          style: "destructive",
          onPress: () => {
            onReport(r);
            close();
            Linking.openURL(r.url);
          },
        },
      ],
    );
  }

  function block() {
    Alert.alert(`Block ${r.author.name}?`, "You won't see their reflections in Saff. You can undo this in Settings.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Block",
        style: "destructive",
        onPress: () => {
          onBlock(r);
          close();
        },
      },
    ]);
  }

  /** Swiped down far or fast enough: the panel carries on down off the screen as the page undims. */
  function swipeAway(velocity: number) {
    if (closing.current) return;
    closing.current = true;
    Haptics.selectionAsync();
    const ms = Math.round(Math.max(160, Math.min(SWIPE_OUT_MS, (win.height / Math.max(velocity, 0.5)) * 0.6)));
    drag.value = withTiming(win.height, { duration: ms, easing: EASE_OUT });
    setTimeout(onClosed, ms);
  }

  // The header (grabber, passage, Done) drags the panel directly: nothing else wants those touches.
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, g) => Math.abs(g.dy) > 4,
      onPanResponderMove: (_, g) => {
        // Down it follows the finger; pulled up, it resists.
        drag.value = g.dy > 0 ? g.dy : g.dy / 6;
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > SWIPE_DISMISS_PX || g.vy > SWIPE_DISMISS_VELOCITY) swipeAway(g.vy);
        else drag.value = withSpring(0, OPEN_SPRING);
      },
      onPanResponderTerminate: () => {
        drag.value = withSpring(0, OPEN_SPRING);
      },
    }),
  ).current;

  // In the text, iOS's own scroll view owns the drag. Pulled down past the top, its overscroll moves the panel
  // with the finger, and letting go far or fast enough dismisses it: the same feel as the header, natively.
  function onTextScroll(y: number) {
    if (closing.current) return;
    drag.value = y < 0 ? -y : 0;
  }
  function onTextRelease(y: number, velocityY: number) {
    if (y < -SWIPE_DISMISS_PX * 0.6 || (y < -12 && velocityY < -SWIPE_DISMISS_VELOCITY * 1.5)) {
      swipeAway(Math.max(1, -velocityY));
    }
  }

  const backdrop = useAnimatedStyle(() => ({
    opacity:
      interpolate(p.value, [0, 1], [0, 0.72], "clamp") * interpolate(drag.value, [0, win.height * 0.6], [1, 0], "clamp"),
  }));
  const panel = useAnimatedStyle(() => ({
    left: interpolate(p.value, [0, 1], [from.x, to.x]),
    top: interpolate(p.value, [0, 1], [from.y, to.y]),
    width: interpolate(p.value, [0, 1], [from.width, to.width]),
    height: interpolate(p.value, [0, 1], [from.height, to.height]),
    borderRadius: interpolate(p.value, [0, 1], [14, 26], "clamp") + interpolate(drag.value, [0, 200], [0, 8], "clamp"),
    transform: [
      { translateY: drag.value },
      { scale: interpolate(drag.value, [0, win.height], [1, 0.9], "clamp") },
    ],
  }));
  // The small card's look fades out quickly while the full reflection fades in behind it.
  const preview = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.35], [1, 0], "clamp"),
  }));
  const full = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0.25, 0.8], [0, 1], "clamp"),
    transform: [{ translateY: interpolate(p.value, [0, 1], [12, 0], "clamp") }],
  }));
  const published = r.publishedAt ? new Date(r.publishedAt) : null;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <Pressable style={StyleSheet.absoluteFill} onPress={close} accessibilityLabel="Close">
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: "black" }, backdrop]} />
      </Pressable>
      <Animated.View style={[styles.panel, panel]}>
        <Animated.View style={[StyleSheet.absoluteFill, { padding: 14 }, preview]} pointerEvents="none">
          <Text style={styles.reflectionText} numberOfLines={4}>
            {r.excerpt}
          </Text>
        </Animated.View>
        <Animated.View style={[{ width: to.width, height: to.height }, full]}>
          <View {...pan.panHandlers}>
            <View style={styles.grabber} />
            <View style={styles.sheetBar}>
              <Text style={styles.sheetPassage}>
                {SURAH_NAMES[s.surah]} {rangeLabel(s.surah, s.fromAyah, s.toAyah)}
              </Text>
              <Pressable onPress={close} hitSlop={14}>
                <Text style={styles.sheetDone}>Done</Text>
              </Pressable>
            </View>
          </View>
          <ScrollView
            contentContainerStyle={{ padding: 22, paddingBottom: 32 }}
            alwaysBounceVertical
            scrollEventThrottle={16}
            onScroll={(e) => onTextScroll(e.nativeEvent.contentOffset.y)}
            onScrollEndDrag={(e) => onTextRelease(e.nativeEvent.contentOffset.y, e.nativeEvent.velocity?.y ?? 0)}
          >
            <Text style={styles.sheetAuthor}>
              {r.author.name}
              {r.author.verified ? " ✓" : ""}
            </Text>
            <Text style={styles.sheetMeta}>
              {r.kind}
              {published && !isNaN(published.getTime())
                ? ` · ${published.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}`
                : ""}
            </Text>
            <Text style={styles.sheetBody} selectable>
              {r.body ?? r.excerpt}
            </Text>
            <View style={styles.sheetStats}>
              <Icon name="heart" tintColor={colors.textSoft} size={13} />
              <Text style={styles.sheetMeta}>{r.likes}</Text>
              <Icon name="bubble.left" tintColor={colors.textSoft} size={13} style={{ marginLeft: 12 }} />
              <Text style={styles.sheetMeta}>{r.comments}</Text>
            </View>
            <Text style={styles.communityCredit}>Shared on QuranReflect by Quran Foundation</Text>
            <View style={styles.sheetActions}>
              <Pressable onPress={report} hitSlop={8} accessibilityRole="button">
                <Text style={styles.sheetAction}>Report</Text>
              </Pressable>
              <Pressable onPress={block} hitSlop={8} accessibilityRole="button" style={{ flexShrink: 1 }}>
                <Text style={styles.sheetAction} numberOfLines={1}>
                  Block {r.author.name}
                </Text>
              </Pressable>
            </View>
          </ScrollView>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

const useStyles = makeStyles((c) => ({
  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  back: { flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8, alignSelf: "flex-start" },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 10, alignSelf: "flex-start" },
  backText: { color: c.text, fontSize: 17 },
  title: { color: c.text, fontSize: 40, fontFamily: fonts.display, marginTop: 10 },
  reflectTitle: { color: c.text, fontSize: 26, fontFamily: fonts.display, marginBottom: 12 },
  meta: { color: c.textSoft, fontSize: 14, marginTop: 2 },
  analyzing: { alignItems: "center", gap: 12, marginTop: 40, backgroundColor: c.surface, borderRadius: 20, padding: 24 },
  bar: { alignSelf: "stretch", height: 6, borderRadius: 3, backgroundColor: c.surfaceHi, overflow: "hidden" },
  barFill: { height: 6, borderRadius: 3, backgroundColor: c.accent },
  notice: { alignItems: "flex-start", gap: 10, marginTop: 24, backgroundColor: c.surface, borderRadius: 16, padding: 18 },
  noticeText: { color: c.text, fontSize: 16 },
  empty: { color: c.textSoft, fontSize: 15, marginTop: 24, lineHeight: 22 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 18 },
  chip: { backgroundColor: c.accentWash, borderRadius: 999, paddingVertical: 6, paddingHorizontal: 12 },
  chipText: { color: c.accent, fontSize: 13, fontWeight: "600" },
  smallButton: { backgroundColor: c.button, paddingVertical: 11, paddingHorizontal: 20, borderRadius: 999, alignSelf: "flex-start" },
  smallButtonText: { color: c.buttonText, fontWeight: "600", fontSize: 15 },
  rakah: { marginTop: 30 },
  rakahLabel: { color: c.textSoft, fontSize: 12, letterSpacing: 1.4, textTransform: "uppercase", marginBottom: 10, fontWeight: "600" },
  fatiha: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10, paddingLeft: 2 },
  fatihaText: { color: c.textSoft, fontSize: 15 },
  card: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, borderRadius: 18, padding: 18, marginBottom: 12, overflow: "hidden" },
  cardHead: { flexDirection: "row", alignItems: "center" },
  surah: { color: c.text, fontSize: 24, fontFamily: fonts.display },
  surahArabic: { color: c.text, fontSize: 26, fontFamily: fonts.arabicBold },
  cardMeta: { color: c.textSoft, fontSize: 13, marginTop: 2 },
  verse: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line, paddingTop: 16, paddingBottom: 6, marginTop: 14 },
  arabic: { color: c.text, fontSize: 28, lineHeight: 56, textAlign: "right", writingDirection: "rtl", fontFamily: fonts.arabic },
  ayahNum: { color: c.accent, fontSize: 20 },
  translation: { color: c.text, fontSize: 17, lineHeight: 25, marginTop: 6, fontFamily: fonts.display },
  ayahNumEn: { color: c.textSoft },
  reflectBox: { marginTop: 30 },
  shareBox: { marginTop: 14, gap: 10 },
  shareButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 9,
    backgroundColor: c.button,
    borderRadius: 999,
    paddingVertical: 13,
    paddingHorizontal: 20,
  },
  shareButtonText: { color: c.buttonText, fontWeight: "600", fontSize: 16 },
  sharedRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
  sharedText: { color: c.accent, fontSize: 15, fontWeight: "600", flex: 1 },
  shareHint: { color: c.textSoft, fontSize: 13, textAlign: "center" },
  shareLink: { color: c.accent },
  pickSheet: { flex: 1, backgroundColor: c.bg },
  pickTitle: { color: c.text, fontSize: 16, fontWeight: "600" },
  sheetCancel: { color: c.accent, fontSize: 17, width: 52 },
  pickQuote: { borderLeftWidth: 3, borderColor: c.accent, paddingLeft: 14, paddingVertical: 4 },
  pickQuoteText: { color: c.textSoft, fontSize: 16.5, lineHeight: 25 },
  pickRow: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: c.surface, borderRadius: 14, padding: 15 },
  pickRowOn: { backgroundColor: c.surfaceHi },
  pickRowText: { color: c.text, fontSize: 16.5, flex: 1 },
  community: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.line, marginTop: 14, paddingTop: 16, gap: 10 },
  communityHead: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 },
  communityTitle: { color: c.accent, fontSize: 14, fontWeight: "600" },
  reflection: { backgroundColor: c.surfaceHi, borderRadius: 14, padding: 14, gap: 8 },
  reflectionText: { color: c.textSoft, fontSize: 14.5, lineHeight: 21 },
  reflectionMeta: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  reflectionAuthor: { color: c.textSoft, fontSize: 12.5, flexShrink: 1 },
  likes: { flexDirection: "row", alignItems: "center", gap: 4 },
  communityCredit: { color: c.textSoft, fontSize: 11.5, marginTop: 2 },
  panel: { position: "absolute", backgroundColor: c.surfaceHi, overflow: "hidden" },
  grabber: { alignSelf: "center", width: 38, height: 5, borderRadius: 3, backgroundColor: c.line, marginTop: 8 },
  sheetBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: c.line,
  },
  sheetPassage: { color: c.textSoft, fontSize: 14, fontWeight: "600" },
  sheetDone: { color: c.accent, fontSize: 17, fontWeight: "600" },
  sheetAuthor: { color: c.text, fontSize: 24, fontFamily: fonts.display },
  sheetMeta: { color: c.textSoft, fontSize: 13.5 },
  sheetBody: { color: c.textSoft, fontSize: 17, lineHeight: 27, marginTop: 20 },
  sheetActions: { flexDirection: "row", gap: 28, marginTop: 22 },
  sheetAction: { color: c.danger, fontSize: 15, fontWeight: "600" },
  sheetStats: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 24, marginBottom: 10 },
  input: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, color: c.text, borderRadius: 16, padding: 16, minHeight: 120, fontSize: 16, lineHeight: 22, textAlignVertical: "top" },
  share: { flexDirection: "row", alignItems: "center", gap: 8, alignSelf: "center" },
  shareText: { color: c.textSoft, fontSize: 14 },
}));
