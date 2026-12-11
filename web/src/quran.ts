// Quran text and translation for the passages Saff shows. Everything that knows where the text comes from is in
// this module, so the source can be swapped without touching the UI.
//
// TODO(QF): BuildGood asks for the Quran Foundation Content API. That API needs an OAuth2 client secret, which a
// static site can't hold. For now this calls the public api.quran.com v4 API from the browser (same response shapes,
// CORS open). To switch, point BASE at a QF endpoint (or a small token proxy) and add its auth headers in `get()`.

export const SAHIH_INTERNATIONAL = 20;
const BASE = "https://api.quran.com/api/v4";
const PER_PAGE = 50;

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

/** Removes footnote markers (<sup>…</sup>) and any other tags from a translation. */
export function cleanTranslation(html: string): string {
  return html
    .replace(/<sup\b[^>]*>[\s\S]*?<\/sup>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+([,.;:!?])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();
}

async function get<T>(path: string, params: Record<string, string | number>): Promise<T> {
  const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]));
  const res = await fetch(`${BASE}${path}?${qs}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Quran API ${res.status} for ${path}`);
  return (await res.json()) as T;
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

interface ChapterJson {
  id: number;
  name_simple: string;
  name_arabic: string;
  verses_count: number;
  translated_name?: { name: string };
}

const surahs = new Map<string, Promise<SurahInfo>>();
/** A surah's names and ayah count. Cached. */
export function surah(n: number): Promise<SurahInfo> {
  return memo(surahs, String(n), async () => {
    const { chapter: c } = await get<{ chapter: ChapterJson }>(`/chapters/${n}`, { language: "en" });
    return {
      number: c.id,
      nameSimple: c.name_simple,
      nameArabic: c.name_arabic,
      translatedName: c.translated_name?.name ?? "",
      versesCount: c.verses_count,
    };
  });
}

interface VerseJson {
  verse_number: number;
  verse_key: string;
  text_uthmani?: string;
  translations?: { resource_id: number; text: string }[];
}

const passages = new Map<string, Promise<Passage>>();
/** Ayahs `from`..`to` of surah `n`, with Uthmani text and the Sahih International translation. Cached. */
export function passage(n: number, from: number, to: number): Promise<Passage> {
  return memo(passages, `${n}:${from}-${to}`, async () => {
    const info = await surah(n);
    const last = Math.min(to, info.versesCount);
    const pages: number[] = [];
    for (let p = Math.floor((from - 1) / PER_PAGE) + 1; p <= Math.floor((last - 1) / PER_PAGE) + 1; p++) pages.push(p);
    const results = await Promise.all(
      pages.map((page) =>
        get<{ verses: VerseJson[] }>(`/verses/by_chapter/${n}`, {
          fields: "text_uthmani",
          translations: SAHIH_INTERNATIONAL,
          per_page: PER_PAGE,
          page,
        }),
      ),
    );
    const verses = results
      .flatMap((r) => r.verses)
      .filter((v) => v.verse_number >= from && v.verse_number <= last)
      .map((v) => {
        const t = v.translations?.find((x) => x.resource_id === SAHIH_INTERNATIONAL) ?? v.translations?.[0];
        return {
          ayah: v.verse_number,
          key: v.verse_key,
          textUthmani: (v.text_uthmani ?? "").trim(),
          translation: t ? cleanTranslation(t.text) : "",
        };
      });
    return { surah: info, verses };
  });
}
