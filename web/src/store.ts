// Prayers analyzed in this browser, kept in localStorage: the surahs and ayahs found, and the reflection. No audio and
// no Quran text is kept (the text is fetched again when a prayer is opened).
import type { Rakah } from "./summarize.ts";

export interface SharedReflection {
  text: string;
  noteId: string | null;
  published: boolean;
  status: string;
  at: string;
  shareId?: string;
}

export interface SavedPrayer {
  id: string;
  /** Chosen by the user; otherwise named from the time it started. */
  name?: string;
  startedAt: string;
  durationSec: number;
  rakahs: Rakah[];
  reflection?: string;
  shared?: SharedReflection;
  sample?: boolean;
}

const KEY = "saff-prayers";

export function listPrayers(): SavedPrayer[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as SavedPrayer[];
    return Array.isArray(list) ? list.sort((a, b) => b.startedAt.localeCompare(a.startedAt)) : [];
  } catch {
    return [];
  }
}

function write(list: SavedPrayer[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {}
}

export function getPrayer(id: string): SavedPrayer | undefined {
  return listPrayers().find((p) => p.id === id);
}

export function savePrayer(p: SavedPrayer) {
  write([p, ...listPrayers().filter((x) => x.id !== p.id)]);
}

export function deletePrayer(id: string) {
  write(listPrayers().filter((x) => x.id !== id));
}

export function newId(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}
