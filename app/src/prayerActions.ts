import { ActionSheetIOS, Alert } from "react-native";
import * as Haptics from "expo-haptics";
import type { Prayer } from "./store";
import { PRAYER_NAMES, SILENT_PRAYERS, prayerName, prayerTitle } from "./surahs";

type Actions = { update: (p: Prayer) => Promise<void>; remove: (p: Prayer) => void };

/** Pick the prayer's name: the five daily prayers, Jumu'ah, Tarawih, Qiyam, Eid, or anything typed. */
export function renamePrayer(p: Prayer, { update }: Pick<Actions, "update">) {
  const current = prayerTitle(p);
  const options = [...PRAYER_NAMES, "Other…", "Cancel"];
  ActionSheetIOS.showActionSheetWithOptions(
    { title: "Which prayer was this?", options, cancelButtonIndex: options.length - 1 },
    (i) => {
      if (i === options.length - 1) return;
      if (i === options.length - 2) {
        Alert.prompt("Name this prayer", undefined, (text) => {
          const name = text?.trim();
          if (name) update({ ...p, name });
        }, "plain-text", current);
        return;
      }
      Haptics.selectionAsync();
      update({ ...p, name: PRAYER_NAMES[i] });
    },
  );
}

/** Asks first: the results and reflection go with it, and can't be brought back. */
export function deletePrayerConfirm(p: Prayer, { remove }: Pick<Actions, "remove">, afterDelete?: () => void) {
  if (p.status === "recording" || p.status === "analyzing") {
    Alert.alert("Not yet", p.status === "recording" ? "Finish the prayer first." : "Saff is still finding the ayahs. Try again when it's done.");
    return;
  }
  Alert.alert(`Delete ${prayerTitle(p)}?`, "Its surahs, ayahs and your reflection will be removed from this phone.", [
    { text: "Cancel", style: "cancel" },
    {
      text: "Delete",
      style: "destructive",
      onPress: () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        afterDelete?.();
        remove(p);
      },
    },
  ]);
}

/** Long-press on a prayer, or the ⋯ button on its page. */
export function prayerMenu(p: Prayer, actions: Actions, afterDelete?: () => void) {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  const options = ["Rename", "Delete", "Cancel"];
  ActionSheetIOS.showActionSheetWithOptions(
    { title: prayerTitle(p), options, destructiveButtonIndex: 1, cancelButtonIndex: 2 },
    (i) => {
      if (i === 0) renamePrayer(p, actions);
      if (i === 1) deletePrayerConfirm(p, actions, afterDelete);
    },
  );
}

/**
 * Dhuhr and Asr are recited silently, so listening would only drain the battery: ask before starting. The name is
 * guessed from the clock, so the user can go ahead when it's really another prayer (e.g. an early winter Maghrib).
 */
export function confirmAudiblePrayer(now = new Date()): Promise<boolean> {
  const name = prayerName(now);
  if (!SILENT_PRAYERS.includes(name)) return Promise.resolve(true);
  return new Promise((resolve) =>
    Alert.alert(
      `Is this ${name}?`,
      `In ${name} the imam recites silently, so Saff has nothing to hear and would only use your battery. ` +
        "Saff is for prayers recited aloud: Fajr, Maghrib, Isha, Jumu'ah, Tarawih and Qiyam.",
      [
        { text: "Don't start", style: "cancel", onPress: () => resolve(false) },
        { text: "It's another prayer", onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    ),
  );
}
