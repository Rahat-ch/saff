import { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import * as Sharing from "expo-sharing";
import { passage, type Passage, type Segment } from "./api";
import { audioFile, savePrayer, type Prayer } from "./store";
import { SURAH_NAMES, clock, prayerName, rangeLabel } from "./surahs";
import { colors } from "./theme";

type Props = { prayer: Prayer; onBack: () => void; onRetry: (p: Prayer) => void; onChange: (p: Prayer) => void };

export function PrayerScreen({ prayer, onBack, onRetry, onChange }: Props) {
  const started = new Date(prayer.startedAt);
  const [reflection, setReflection] = useState(prayer.reflection ?? "");

  async function saveReflection() {
    if (reflection === (prayer.reflection ?? "")) return;
    const next = { ...prayer, reflection };
    await savePrayer(next);
    onChange(next);
  }

  const rakahs = prayer.result?.rakahs ?? [];
  const recited = rakahs.flatMap((r) => r.segments.filter((s) => !s.isFatiha));

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <Pressable onPress={onBack} hitSlop={12}>
        <Text style={styles.back}>‹ Prayers</Text>
      </Pressable>
      <Text style={styles.title}>{prayerName(started)}</Text>
      <Text style={styles.meta}>
        {started.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })} ·{" "}
        {started.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })} · {clock(prayer.durationSec)}
      </Text>

      {prayer.status === "analyzing" && (
        <View style={styles.notice}>
          <ActivityIndicator color={colors.cream} />
          <Text style={styles.noticeText}>Listening back to the recitation…</Text>
        </View>
      )}
      {prayer.status === "error" && (
        <View style={styles.notice}>
          <Text style={styles.noticeText}>Couldn't analyze this prayer. {prayer.error}</Text>
          <Pressable style={styles.smallButton} onPress={() => onRetry(prayer)}>
            <Text style={styles.smallButtonText}>Try again</Text>
          </Pressable>
        </View>
      )}
      {prayer.status === "recorded" && (
        <Pressable style={styles.smallButton} onPress={() => onRetry(prayer)}>
          <Text style={styles.smallButtonText}>Find the ayahs</Text>
        </Pressable>
      )}

      {prayer.status === "done" && recited.length === 0 && (
        <Text style={styles.empty}>
          No recitation was recognized beyond Al-Fatiha. Quiet prayers (Dhuhr, Asr) and the last rak'ahs of Maghrib and
          Isha are recited silently.
        </Text>
      )}

      {rakahs.map((r) => (
        <View key={r.index} style={styles.rakah}>
          <Text style={styles.rakahLabel}>Rak'ah {r.index}</Text>
          {r.segments.map((s, i) =>
            s.isFatiha ? (
              <Text key={i} style={styles.fatiha}>
                Al-Fatiha · {clock(s.startSec)}
              </Text>
            ) : (
              <SegmentCard key={i} segment={s} />
            ),
          )}
        </View>
      ))}

      {prayer.status === "done" && (
        <View style={styles.reflectBox}>
          <Text style={styles.section}>Reflection</Text>
          <TextInput
            style={styles.input}
            multiline
            placeholder="What stayed with you from this prayer?"
            placeholderTextColor={colors.muted}
            value={reflection}
            onChangeText={setReflection}
            onBlur={saveReflection}
          />
        </View>
      )}

      <Pressable onPress={() => Sharing.shareAsync(audioFile(prayer.id).uri)} style={{ marginTop: 32 }}>
        <Text style={styles.link}>Share the recording</Text>
      </Pressable>
    </ScrollView>
  );
}

function SegmentCard({ segment: s }: { segment: Segment }) {
  const [data, setData] = useState<Passage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(true);

  useEffect(() => {
    passage(s.surah, s.fromAyah, s.toAyah).then(setData, (e) => setError(String(e.message ?? e)));
  }, [s.surah, s.fromAyah, s.toAyah]);

  return (
    <View style={styles.card}>
      <Pressable onPress={() => setOpen(!open)} style={styles.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.surah}>{data?.surah.nameSimple ?? SURAH_NAMES[s.surah]}</Text>
          <Text style={styles.cardMeta}>
            {data ? `${data.surah.translatedName} · ` : ""}
            {rangeLabel(s.surah, s.fromAyah, s.toAyah)} · {clock(s.startSec)}
          </Text>
        </View>
        {data && <Text style={styles.surahArabic}>{data.surah.nameArabic}</Text>}
      </Pressable>
      {open && !data && !error && <ActivityIndicator color={colors.muted} style={{ marginVertical: 12 }} />}
      {error && <Text style={styles.cardMeta}>{error}</Text>}
      {open &&
        data?.verses.map((v) => (
          <View key={v.key} style={styles.verse}>
            <Text style={styles.arabic}>
              {v.textUthmani} <Text style={styles.ayahNum}>﴿{v.ayah}﴾</Text>
            </Text>
            <Text style={styles.translation}>
              <Text style={styles.ayahNumEn}>{v.ayah}. </Text>
              {v.translation}
            </Text>
          </View>
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, paddingBottom: 80 },
  back: { color: colors.accentLight, fontSize: 17 },
  title: { color: colors.cream, fontSize: 32, fontWeight: "700", marginTop: 16 },
  meta: { color: colors.muted, fontSize: 14, marginTop: 4 },
  notice: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 24, flexWrap: "wrap" },
  noticeText: { color: colors.cream, fontSize: 15, flexShrink: 1 },
  empty: { color: colors.muted, fontSize: 15, marginTop: 24, lineHeight: 22 },
  smallButton: { backgroundColor: colors.accent, paddingVertical: 10, paddingHorizontal: 18, borderRadius: 999, alignSelf: "flex-start", marginTop: 16 },
  smallButtonText: { color: "white", fontWeight: "600" },
  rakah: { marginTop: 28 },
  rakahLabel: { color: colors.muted, fontSize: 13, letterSpacing: 1, textTransform: "uppercase", marginBottom: 8 },
  fatiha: { color: colors.muted, fontSize: 15, marginBottom: 10 },
  card: { backgroundColor: colors.card, borderRadius: 16, padding: 16, marginBottom: 12 },
  cardHead: { flexDirection: "row", alignItems: "center" },
  surah: { color: colors.cream, fontSize: 20, fontWeight: "600" },
  surahArabic: { color: colors.cream, fontSize: 24 },
  cardMeta: { color: colors.muted, fontSize: 13, marginTop: 2 },
  verse: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line, paddingVertical: 14, marginTop: 10 },
  arabic: { color: colors.cream, fontSize: 24, lineHeight: 44, textAlign: "right", writingDirection: "rtl" },
  ayahNum: { color: colors.accentLight, fontSize: 18 },
  translation: { color: "#d8d1bd", fontSize: 15, lineHeight: 22, marginTop: 8 },
  ayahNumEn: { color: colors.muted },
  reflectBox: { marginTop: 28 },
  section: { color: colors.cream, fontSize: 17, fontWeight: "600", marginBottom: 8 },
  input: { backgroundColor: colors.card, color: colors.cream, borderRadius: 12, padding: 14, minHeight: 110, fontSize: 16, textAlignVertical: "top" },
  link: { color: colors.accentLight, fontSize: 15 },
});
