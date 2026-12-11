import { File } from "expo-file-system";

export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? "http://192.168.1.91:8787";

export type Segment = {
  surah: number;
  fromAyah: number;
  toAyah: number;
  startSec: number;
  endSec: number;
  isFatiha: boolean;
};

export type Recognition = {
  durationSec: number;
  model: { id: string; tier: string };
  rakahs: { index: number; segments: Segment[] }[];
  ayahs: { surah: number; ayah: number; timeSec: number }[];
};

export type Passage = {
  surah: {
    number: number;
    nameSimple: string;
    nameArabic: string;
    translatedName: string;
    revelationPlace: string;
    versesCount: number;
  };
  verses: { ayah: number; key: string; textUthmani: string; translation: string }[];
};

export async function recognize(audioUri: string): Promise<Recognition> {
  const res = await fetch(`${API_URL}/api/recognize`, {
    method: "POST",
    headers: { "Content-Type": "audio/mp4" },
    body: new File(audioUri),
  });
  if (!res.ok) throw new Error(`Recognition failed (${res.status})`);
  return res.json();
}

const passageCache = new Map<string, Promise<Passage>>();

export function passage(surah: number, from: number, to: number): Promise<Passage> {
  const key = `${surah}:${from}-${to}`;
  let p = passageCache.get(key);
  if (!p) {
    p = fetch(`${API_URL}/api/passage?surah=${surah}&from=${from}&to=${to}`).then((r) => {
      if (!r.ok) throw new Error(`Couldn't load ${key} (${r.status})`);
      return r.json();
    });
    p.catch(() => passageCache.delete(key));
    passageCache.set(key, p);
  }
  return p;
}
