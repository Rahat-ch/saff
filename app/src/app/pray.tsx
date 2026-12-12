// saff://pray: the widget and Control Center entry point. Start listening straight away (after a check in Dhuhr and Asr).
import { useEffect } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { usePrayers } from "../prayers";
import { confirmAudiblePrayer } from "../prayerActions";
import { useTheme } from "../theme";

export default function Pray() {
  const { start } = usePrayers();
  const { colors } = useTheme();
  useEffect(() => {
    confirmAudiblePrayer()
      .then((go) => go && start())
      .then((ok) => (ok ? router.replace("/listening") : router.replace("/")));
  }, []);
  return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
}
