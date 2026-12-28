// Settings, from the control on the home screen: Appearance, auto-stop, and the credits.
import { Alert, Image, Linking, Platform, Pressable, ScrollView, Switch, Text, View } from "react-native";
import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import { Icon } from "../icon";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSetting } from "../settings";
import { APPEARANCES, THEMES, fonts, makeStyles, useSetAppearance, useTheme, type Theme } from "../theme";
import { PressScale } from "../ui";

// Ash-Sharh 94:5, in the translation the app shows (M.A.S. Abdel Haleem, from the Worker).
const SAMPLE_ARABIC = "فَإِنَّ مَعَ ٱلْعُسْرِ يُسْرًا";
const SAMPLE_MEANING = "So truly where there is hardship there is also ease.";

// The website's page covers Android once PR #12 is merged; until then Android has its own.
const PRIVACY_URL =
  Platform.OS === "android"
    ? "https://github.com/Rahat-ch/saff/blob/android/docs/privacy-android.md"
    : "https://trysaff.com/privacy";

export default function Settings() {
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const setAppearance = useSetAppearance();
  const styles = useStyles();
  const [autoStop, setAutoStop] = useSetting("autoStop");
  const [blocked, setBlocked] = useSetting("blockedAuthors");

  return (
    <ScrollView
      style={{ backgroundColor: theme.colors.bg }}
      contentContainerStyle={{ padding: 22, paddingBottom: insets.bottom + 32, gap: 30 }}
    >
      <View style={styles.bar}>
        <Text style={styles.title} accessibilityRole="header">
          Settings
        </Text>
        <Pressable onPress={() => router.back()} hitSlop={14} accessibilityRole="button">
          <Text style={styles.done}>Done</Text>
        </Pressable>
      </View>

      <View style={{ gap: 12 }}>
        <Text style={styles.section}>Appearance</Text>
        <View style={styles.previews} accessibilityRole="radiogroup">
          {APPEARANCES.map((name) => (
            <View key={name} style={{ flex: 1, minWidth: 0 }}>
              <Preview
                theme={THEMES[name]}
                selected={theme.name === name}
                onPress={() => {
                  if (theme.name !== name) Haptics.selectionAsync();
                  setAppearance(name);
                }}
              />
            </View>
          ))}
        </View>
      </View>

      <View style={{ gap: 12 }}>
        <Text style={styles.section}>Listening</Text>
        <View style={styles.row}>
          <View style={{ flex: 1, gap: 3 }}>
            <Text style={styles.rowTitle}>Stop after the recited rak'ahs</Text>
            <Text style={styles.rowMeta}>In Fajr, Maghrib, Isha and Jumu'ah, so the silent rak'ahs cost no battery.</Text>
          </View>
          <Switch
            value={autoStop}
            onValueChange={setAutoStop}
            trackColor={{ true: theme.colors.button }}
            thumbColor={autoStop ? theme.colors.buttonText : undefined}
            accessibilityLabel="Stop listening after the recited rak'ahs"
          />
        </View>
      </View>

      {blocked.length > 0 && (
        <View style={{ gap: 12 }}>
          <Text style={styles.section}>Community</Text>
          <Pressable
            style={styles.row}
            accessibilityRole="button"
            onPress={() =>
              Alert.alert("Unblock everyone?", "You'll see their reflections again.", [
                { text: "Cancel", style: "cancel" },
                { text: "Unblock", onPress: () => setBlocked([]) },
              ])
            }
          >
            <Text style={[styles.rowTitle, { flex: 1 }]}>
              {blocked.length === 1 ? "1 person blocked" : `${blocked.length} people blocked`}
            </Text>
            <Text style={styles.done}>Unblock</Text>
          </Pressable>
        </View>
      )}

      <Text style={styles.credits}>
        Recitation recognition by{" "}
        <Text style={styles.link} onPress={() => Linking.openURL("https://tilawa.dev")}>
          Tilawa (tilawa.dev)
        </Text>{" "}
        by Yazin, CC BY 4.0. Quran text and translation from the{" "}
        <Text style={styles.link} onPress={() => Linking.openURL("https://quran.foundation")}>
          Quran Foundation
        </Text>
        . Reference text from Tanzil.
      </Text>
      <Text
        style={[styles.credits, styles.link]}
        onPress={() => Linking.openURL(PRIVACY_URL)}
        accessibilityRole="link"
      >
        Privacy policy
      </Text>
    </ScrollView>
  );
}

/** A small page in one appearance: its artwork, a sample ayah and its meaning, and the primary button. */
function Preview({ theme: t, selected, onPress }: { theme: Theme; selected: boolean; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  const c = t.colors;
  return (
    <PressScale
      onPress={onPress}
      scale={0.97}
      style={{ gap: 10 }}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={`${t.label}, ${t.role}`}
    >
      <View style={[styles.card, { backgroundColor: c.bg, borderColor: selected ? colors.accent : colors.line }, selected && styles.cardOn]}>
        <Image source={t.art} style={styles.art} resizeMode="cover" />
        <View style={{ padding: 10, gap: 6, alignItems: "center" }}>
          <Text style={[styles.arabic, { color: c.text }]} numberOfLines={1} adjustsFontSizeToFit>
            {SAMPLE_ARABIC}
          </Text>
          <Text style={[styles.meaning, { color: c.textSoft }]} numberOfLines={3}>
            {SAMPLE_MEANING}
          </Text>
          <View style={[styles.miniButton, { backgroundColor: c.button }]}>
            <Text style={[styles.miniButtonText, { color: c.buttonText }]}>Start prayer</Text>
          </View>
        </View>
      </View>
      <View style={styles.labelRow}>
        <Icon
          name={selected ? "checkmark.circle.fill" : "circle"}
          tintColor={selected ? colors.accent : colors.textSoft}
          size={18}
        />
        <View>
          <Text style={styles.label}>{t.label}</Text>
          <Text style={styles.role}>{t.role}</Text>
        </View>
      </View>
    </PressScale>
  );
}

const useStyles = makeStyles((c) => ({
  bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingTop: 6 },
  title: { color: c.text, fontSize: 30, fontFamily: fonts.display },
  done: { color: c.accent, fontSize: 17, fontWeight: "600" },
  section: { color: c.textSoft, fontSize: 12.5, letterSpacing: 1.6, fontWeight: "700", textTransform: "uppercase" },
  previews: { flexDirection: "row", gap: 10 },
  card: { borderRadius: 16, borderWidth: 1.5, overflow: "hidden" },
  cardOn: { borderWidth: 2 },
  art: { width: "100%", height: 54 },
  arabic: { fontFamily: fonts.arabic, fontSize: 18, lineHeight: 34, writingDirection: "rtl" },
  meaning: { fontFamily: fonts.display, fontSize: 12, lineHeight: 15, textAlign: "center", minHeight: 45 },
  miniButton: { borderRadius: 999, paddingVertical: 6, alignSelf: "stretch", alignItems: "center", marginTop: 2 },
  miniButtonText: { fontSize: 11, fontWeight: "700" },
  labelRow: { flexDirection: "row", alignItems: "center", gap: 7, paddingLeft: 2 },
  label: { color: c.text, fontSize: 15, fontWeight: "600" },
  role: { color: c.textSoft, fontSize: 12.5 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, backgroundColor: c.surface, borderRadius: 16, padding: 16 },
  rowTitle: { color: c.text, fontSize: 16, fontWeight: "600" },
  rowMeta: { color: c.textSoft, fontSize: 13.5, lineHeight: 19 },
  credits: { color: c.textSoft, fontSize: 12.5, lineHeight: 19, textAlign: "center" },
  link: { color: c.accent },
}));
