import { Directory, File, Paths } from "expo-file-system";

// Quran text only, from Saff's Cloudflare Worker (worker/), which calls the Quran Foundation API.
// Recognition runs on the phone (src/recognizer.ts).
export const QURAN_URL = process.env.EXPO_PUBLIC_QURAN_URL ?? "https://saff-quran.rahat-19b.workers.dev";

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
  /** Seconds the phone took to recognize the recording (absent on results from the old server). */
  processingSec?: number;
  model: { id: string; tier: string };
  rakahs: { index: number; segments: Segment[] }[];
  ayahs: { surah: number; ayah: number; timeSec: number }[];
  /** Loudness, dBFS per second analyzed: lets a later version re-summarize without the audio. */
  levels?: number[];
  /** Set when analysis stopped after the recited rak'ahs: seconds of audio analyzed. */
  stoppedAtSec?: number;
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

const passageCache = new Map<string, Promise<Passage>>();
const quranDir = new Directory(Paths.document, "quran");

// Every passage is kept on disk, so a prayer's results reopen with no signal (e.g. at the mosque).
function cached(surah: number, from: number, to: number) {
  return new File(quranDir, `${surah}-${from}-${to}.json`);
}

async function load(surah: number, from: number, to: number): Promise<Passage> {
  const file = cached(surah, from, to);
  if (file.exists) {
    try {
      return JSON.parse(await file.text());
    } catch {}
  }
  const r = await fetch(`${QURAN_URL}/passage?surah=${surah}&from=${from}&to=${to}`);
  if (!r.ok) throw new Error(`Couldn't load the text (${r.status})`);
  const p: Passage = await r.json();
  try {
    if (!quranDir.exists) quranDir.create({ intermediates: true });
    if (!file.exists) file.create();
    file.write(JSON.stringify(p));
  } catch {}
  return p;
}

export function passage(surah: number, from: number, to: number): Promise<Passage> {
  const key = `${surah}:${from}-${to}`;
  let p = passageCache.get(key);
  if (!p) {
    p = load(surah, from, to).catch(() => {
      throw new Error("The text will appear when you're back online.");
    });
    p.catch(() => passageCache.delete(key));
    passageCache.set(key, p);
  }
  return p;
}
