import { useState } from "react";
import { File, Paths } from "expo-file-system";

// The few things a user can change, in Documents/settings.json.
export type Settings = {
  /** Stop the mic once the recited rak'ahs are over (Maghrib, Isha, Fajr, Jumu'ah). */
  autoStop: boolean;
  /** "mihrab", "folio" or "isha"; anything else reads as Mihrab (see theme.tsx). */
  appearance?: string;
};

const DEFAULTS: Settings = { autoStop: true };
const file = new File(Paths.document, "settings.json");
let cache: Settings | null = null;

export function getSettings(): Settings {
  if (!cache) {
    try {
      cache = { ...DEFAULTS, ...(file.exists ? JSON.parse(file.textSync()) : {}) };
    } catch {
      cache = { ...DEFAULTS };
    }
  }
  return cache!;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  cache = { ...getSettings(), [key]: value };
  try {
    if (!file.exists) file.create();
    file.write(JSON.stringify(cache));
  } catch {}
}

/** A setting as React state, saved on change. */
export function useSetting<K extends keyof Settings>(key: K): [Settings[K], (v: Settings[K]) => void] {
  const [value, setValue] = useState(() => getSettings()[key]);
  return [value, (v) => (setSetting(key, v), setValue(v))];
}
