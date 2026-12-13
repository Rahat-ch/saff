// Quran text and translation for the passages Saff shows, from Saff's Cloudflare Worker (worker/), which calls the
// Quran Foundation Content API and keeps its client secret out of the browser. Everything that knows where the text
// comes from is in this module.

const BASE = import.meta.env.VITE_QURAN_URL ?? "https://saff-quran.rahat-19b.workers.dev";

export interface PassageVerse {
  ayah: number;
  key: string;
  textUthmani: string;
  translation: string;
}

export interface SurahInfo {
  number: number;
  nameSimple: string;
  nameArabic: string;
  translatedName: string;
  versesCount: number;
}

export interface Passage {
  surah: SurahInfo;
  verses: PassageVerse[];
}

/** Keeps a promise in `cache` under `key`, and forgets it if it fails so a later call retries. */
function memo<T>(cache: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
  let p = cache.get(key);
  if (!p) {
    p = load();
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

const passages = new Map<string, Promise<Passage>>();
/** Ayahs `from`..`to` of surah `n`, with Uthmani text and an English translation. Cached. */
export function passage(n: number, from: number, to: number): Promise<Passage> {
  return memo(passages, `${n}:${from}-${to}`, async () => {
    const res = await fetch(`${BASE}/passage?surah=${n}&from=${from}&to=${to}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Quran text ${res.status} for ${n}:${from}-${to}`);
    const p = (await res.json()) as Passage;
    return { ...p, verses: p.verses.map((v) => ({ ...v, translation: v.translation ?? "" })) };
  });
}

/** A surah's names and ayah count. */
export function surah(n: number): Promise<SurahInfo> {
  return passage(n, 1, 1).then((p) => p.surah);
}

/** A public QuranReflect reflection on a passage (read only, no sign-in). Same shape as the iPhone app's. */
export interface Reflection {
  id: string;
  author: { name: string; username: string; verified: boolean; avatar: string | null };
  kind: string;
  excerpt: string;
  body?: string;
  truncated: boolean;
  likes: number;
  comments: number;
  publishedAt: string;
  url: string;
}

export interface Reflections {
  surah: number;
  from: number;
  to: number;
  total: number;
  reflections: Reflection[];
}

const reflectionCache = new Map<string, Promise<Reflections>>();
/** What others reflected on ayahs `from`..`to` of surah `n`, from QuranReflect through the Worker. */
export function reflections(n: number, from: number, to: number): Promise<Reflections> {
  return memo(reflectionCache, `${n}:${from}-${to}`, async () => {
    const res = await fetch(`${BASE}/reflections?v=2&surah=${n}&from=${from}&to=${to}`, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`Reflections ${res.status}`);
    return (await res.json()) as Reflections;
  });
}

export const QURAN_URL = BASE;
