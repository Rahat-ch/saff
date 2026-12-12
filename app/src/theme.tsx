import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Appearance as RNAppearance, StyleSheet, type ImageSourcePropType } from "react-native";
import { getSettings, setSetting } from "./settings";

// Three appearances of the same Saff, chosen in Settings. Every component reads the same role names in each one.
// See docs/design/PLAN.md.
export type AppearanceName = "mihrab" | "folio" | "isha";
export const APPEARANCES: AppearanceName[] = ["mihrab", "folio", "isha"];

export type Palette = {
  /** The page. */
  bg: string;
  /** Cards, inputs and rows that sit on the page. */
  surface: string;
  /** A surface on a surface, or a selected one. */
  surfaceHi: string;
  /** Dividers and outlines. */
  line: string;
  text: string;
  textSoft: string;
  /** Links, labels, icons and the selected state. */
  accent: string;
  /** The accent at low opacity, for tinted fills. */
  accentWash: string;
  button: string;
  buttonText: string;
  danger: string;
};

export type Theme = {
  name: AppearanceName;
  label: string;
  role: string;
  dark: boolean;
  colors: Palette;
  /** The entrance artwork on the home screen. */
  art: ImageSourcePropType;
};

export const THEMES: Record<AppearanceName, Theme> = {
  mihrab: {
    name: "mihrab",
    label: "Mihrab",
    role: "Default",
    dark: true,
    art: require("../assets/art/mihrab.jpg"),
    colors: {
      bg: "#0C1D17",
      surface: "#13271F",
      surfaceHi: "#1B3229",
      line: "#2A4036",
      text: "#FFF9E9",
      textSoft: "#BBC6B9",
      accent: "#E9C68D",
      accentWash: "rgba(233,198,141,0.12)",
      button: "#EACD9C",
      buttonText: "#152E23",
      danger: "#EFA08A",
    },
  },
  folio: {
    name: "folio",
    label: "Folio",
    role: "Light",
    dark: false,
    art: require("../assets/art/folio.jpg"),
    colors: {
      bg: "#FFFAF0",
      surface: "#F6EEDC",
      surfaceHi: "#EDE3CC",
      line: "#DDD2BA",
      text: "#263E31",
      textSoft: "#636958",
      accent: "#8C5A25",
      accentWash: "rgba(140,90,37,0.10)",
      button: "#244A37",
      buttonText: "#FFFBEF",
      danger: "#A33D2A",
    },
  },
  isha: {
    name: "isha",
    label: "Isha",
    role: "Dark",
    dark: true,
    art: require("../assets/art/isha.jpg"),
    colors: {
      bg: "#10152C",
      surface: "#181E3B",
      surfaceHi: "#212849",
      line: "#2E3559",
      text: "#F7F5FF",
      textSoft: "#BCBFD7",
      accent: "#B7BFFF",
      accentWash: "rgba(183,191,255,0.12)",
      button: "#C5CCFF",
      buttonText: "#151832",
      danger: "#F2A7A7",
    },
  },
};

/** Saff's fixed identity, the same in every appearance: the gold arch on deep green. */
export const brand = { field: "#0D2C22", gold: "#F2D39D" };

export const fonts = {
  /** Built into iOS. */
  display: "Baskerville",
  displayItalic: "Baskerville-Italic",
  arabic: "Amiri_400Regular",
  arabicBold: "Amiri_700Bold",
};

/** An unknown or missing value is Mihrab. */
export function resolveAppearance(v: unknown): AppearanceName {
  return APPEARANCES.includes(v as AppearanceName) ? (v as AppearanceName) : "mihrab";
}

const ThemeContext = createContext<{ theme: Theme; setAppearance: (a: AppearanceName) => void }>({
  theme: THEMES.mihrab,
  setAppearance: () => {},
});

/** Native pieces (alerts, keyboard, sheets, switches) follow the chosen appearance, not the phone's. */
function applyNative(t: Theme) {
  try {
    RNAppearance.setColorScheme(t.dark ? "dark" : "light");
  } catch {}
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // Settings are read synchronously, so the first frame is already in the right appearance.
  const [name, setName] = useState(() => {
    const n = resolveAppearance(getSettings().appearance);
    applyNative(THEMES[n]);
    return n;
  });
  const value = useMemo(
    () => ({
      theme: THEMES[name],
      setAppearance: (a: AppearanceName) => {
        setSetting("appearance", a);
        applyNative(THEMES[a]);
        setName(a);
      },
    }),
    [name],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme() {
  return useContext(ThemeContext).theme;
}

export function useSetAppearance() {
  return useContext(ThemeContext).setAppearance;
}

/** A StyleSheet built from the current theme, made once per appearance. */
export function makeStyles<S extends Parameters<typeof StyleSheet.create>[0]>(
  build: (c: Palette, t: Theme) => S & Parameters<typeof StyleSheet.create>[0],
) {
  type T = Readonly<S>;
  const cache = new Map<AppearanceName, T>();
  return function useStyles(): T {
    const t = useTheme();
    let s = cache.get(t.name);
    if (!s) cache.set(t.name, (s = StyleSheet.create(build(t.colors, t))));
    return s;
  };
}
