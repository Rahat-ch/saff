import { useEffect } from "react";
import { AppState } from "react-native";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import * as Updates from "expo-updates";
import { useFonts } from "expo-font";
import { Amiri_400Regular, Amiri_700Bold } from "@expo-google-fonts/amiri";
import { PrayersProvider } from "../prayers";
import { SheetHost } from "../sheet";
import { ThemeProvider, useTheme } from "../theme";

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
  const [loaded] = useFonts({ Amiri_400Regular, Amiri_700Bold });
  useForegroundUpdateCheck();

  useEffect(() => {
    if (loaded) SplashScreen.hideAsync();
  }, [loaded]);
  if (!loaded) return null;

  return (
    <ThemeProvider>
      <PrayersProvider>
        <Screens />
      </PrayersProvider>
    </ThemeProvider>
  );
}

function Screens() {
  const theme = useTheme();
  return (
    <>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: theme.colors.bg },
          // Set on every screen: iOS asks each screen for its status bar style, and the default follows the phone's
          // light or dark mode rather than the appearance chosen in Saff.
          statusBarStyle: theme.dark ? "light" : "dark",
          animation: "default",
        }}
      >
        <Stack.Screen name="index" />
        <Stack.Screen name="prayer/[id]/index" options={{ gestureEnabled: true, fullScreenGestureEnabled: true }} />
        <Stack.Screen name="prayer/[id]/ayah" options={{ gestureEnabled: true, fullScreenGestureEnabled: true }} />
        <Stack.Screen
          name="listening"
          options={{ presentation: "fullScreenModal", animation: "fade", gestureEnabled: false }}
        />
        <Stack.Screen name="settings" options={{ presentation: "formSheet", sheetGrabberVisible: true, sheetAllowedDetents: [0.9] }} />
        <Stack.Screen name="pray" options={{ animation: "none" }} />
      </Stack>
      <SheetHost />
    </>
  );
}
