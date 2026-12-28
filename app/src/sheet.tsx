// Menus and text prompts. iPhone uses its own (ActionSheetIOS, Alert.prompt). Android has neither, and its alerts hold
// three buttons at most, so SheetHost draws a bottom sheet there.
import { useEffect, useState } from "react";
import { ActionSheetIOS, Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fonts, makeStyles, useTheme } from "./theme";

type Menu = { kind: "menu"; title: string; options: string[]; destructive?: number; onPick: (index: number) => void };
type Prompt = { kind: "prompt"; title: string; initial: string; onSubmit: (text: string) => void };
type Sheet = Menu | Prompt;

let show: ((s: Sheet) => void) | null = null;

/** A list of choices with Cancel. `onPick` gets the index, and isn't called on Cancel. */
export function showMenu({ title, options, destructive, onPick }: Omit<Menu, "kind">) {
  if (Platform.OS !== "ios") return show?.({ kind: "menu", title, options, destructive, onPick });
  ActionSheetIOS.showActionSheetWithOptions(
    { title, options: [...options, "Cancel"], destructiveButtonIndex: destructive, cancelButtonIndex: options.length },
    (i) => {
      if (i < options.length) onPick(i);
    },
  );
}

/** Asks for a line of text. `onSubmit` isn't called on Cancel. */
export function showPrompt({ title, initial, onSubmit }: Omit<Prompt, "kind">) {
  if (Platform.OS !== "ios") return show?.({ kind: "prompt", title, initial, onSubmit });
  Alert.prompt(title, undefined, (text) => onSubmit(text ?? ""), "plain-text", initial);
}

/** Draws the Android sheets. Rendered once, at the root. */
export function SheetHost() {
  const styles = useStyles();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [text, setText] = useState("");
  useEffect(() => {
    show = (s) => {
      setText(s.kind === "prompt" ? s.initial : "");
      setSheet(s);
    };
    return () => {
      show = null;
    };
  }, []);
  if (Platform.OS === "ios" || !sheet) return null;

  const close = () => setSheet(null);
  const submit = () => {
    if (sheet.kind !== "prompt") return;
    close();
    sheet.onSubmit(text);
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={close} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <Pressable style={styles.scrim} onPress={close} accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 12 }]}>
          <Text style={styles.title} accessibilityRole="header">
            {sheet.title}
          </Text>
          {sheet.kind === "menu" ? (
            <ScrollView style={{ flexGrow: 0 }}>
              {sheet.options.map((label, i) => (
                <Row
                  key={label}
                  label={label}
                  color={i === sheet.destructive ? colors.danger : colors.text}
                  onPress={() => {
                    close();
                    sheet.onPick(i);
                  }}
                />
              ))}
            </ScrollView>
          ) : (
            <>
              <TextInput
                style={styles.input}
                value={text}
                onChangeText={setText}
                onSubmitEditing={submit}
                autoFocus
                selectTextOnFocus
                returnKeyType="done"
                selectionColor={colors.accent}
                accessibilityLabel={sheet.title}
              />
              <Row label="Save" color={colors.accent} onPress={submit} />
            </>
          )}
          <Row label="Cancel" color={colors.textSoft} onPress={close} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function Row({ label, color, onPress }: { label: string; color: string; onPress: () => void }) {
  const styles = useStyles();
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} style={styles.row} android_ripple={{ color: colors.line }} accessibilityRole="button">
      <Text style={[styles.rowText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) => ({
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.5)" },
  sheet: { maxHeight: "75%", backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 22 },
  title: { color: c.text, fontFamily: fonts.display, fontSize: 22, paddingHorizontal: 24, paddingBottom: 10 },
  row: { paddingHorizontal: 24, paddingVertical: 15 },
  rowText: { fontSize: 17 },
  input: {
    color: c.text,
    backgroundColor: c.surface,
    borderColor: c.line,
    borderWidth: 1,
    borderRadius: 14,
    marginHorizontal: 24,
    marginVertical: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 17,
  },
}));
