// saff://pray: the widget and Control Center entry point. Start listening straight away.
import { useEffect } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { usePrayers } from "../prayers";
import { colors } from "../theme";

export default function Pray() {
  const { start } = usePrayers();
  useEffect(() => {
    start().then((ok) => router.replace(ok ? "/listening" : "/"));
  }, []);
  return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
}
