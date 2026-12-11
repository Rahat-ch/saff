import { useEffect } from "react";
import { AppState } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as SplashScreen from "expo-splash-screen";
import * as Updates from "expo-updates";
import { useFonts } from "expo-font";
import { DMSerifDisplay_400Regular } from "@expo-google-fonts/dm-serif-display";
import { Amiri_400Regular, Amiri_700Bold } from "@expo-google-fonts/amiri";
import { PrayersProvider } from "../prayers";
import { colors } from "../theme";

// Deep links (saff://pray from the widget) still get the home screen underneath, so back and swipe go home.
export const unstable_settings = { initialRouteName: "index" };

SplashScreen.preventAutoHideAsync();

// Pick up over-the-air fixes when the app comes back to the foreground.
function useForegroundUpdateCheck() {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    const sub = AppState.addEventListener("change", async (state) => {
      if (state !== "active") return;
      try {
        const r = await Updates.checkForUpdateAsync();
        if (r.isAvailable) {
          await Updates.fetchUpdateAsync();
          await Updates.reloadAsync();
        }
      } catch {}
    });
    return () => sub.remove();
  }, []);
}

export default function RootLayout() {
  const [loaded] = useFonts({ DMSerifDisplay_400Regular, Amiri_400Regular, Amiri_700Bold });
  useForegroundUpdateCheck();

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);
  if (!loaded) return null;

  return (
    <PrayersProvider>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
          animation: "default",
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="prayer/[id]" options={{ gestureEnabled: true, fullScreenGestureEnabled: true }} />
        <Stack.Screen
          name="listening"
          options={{ presentation: "fullScreenModal", animation: "fade", gestureEnabled: false }}
        />
        <Stack.Screen name="pray" options={{ animation: "none" }} />
      </Stack>
    </PrayersProvider>
  );
}
