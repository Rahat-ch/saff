import { useSyncExternalStore } from "react";
import { File, Paths } from "expo-file-system";

// The few things a user can change, in Documents/settings.json.
export type Settings = {
  /** Stop the mic once the recited rak'ahs are over (Maghrib, Isha, Fajr, Jumu'ah). */
  autoStop: boolean;
  /** "mihrab", "folio" or "isha"; anything else reads as Mihrab (see theme.tsx). */
  appearance?: string;
  /** Others' reflections left out on this phone (see community.ts). */
  blockedAuthors: string[];
  hiddenPosts: string[];
  /** Agreed to the community rules, asked before the first share. */
  communityRules: boolean;
};

const DEFAULTS: Settings = { autoStop: true, blockedAuthors: [], hiddenPosts: [], communityRules: false };
const file = new File(Paths.document, "settings.json");
let cache: Settings | null = null;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  return () => void listeners.delete(onChange);
}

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
  listeners.forEach((l) => l());
}

/** A setting as React state, saved on change and the same in every component that reads it. */
export function useSetting<K extends keyof Settings>(key: K): [Settings[K], (v: Settings[K]) => void] {
  const value = useSyncExternalStore(subscribe, () => getSettings()[key]);
  return [value, (v) => setSetting(key, v)];
}
