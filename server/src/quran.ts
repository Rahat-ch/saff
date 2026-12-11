// Passages from the Quran Foundation Content API (OAuth2 client credentials).
// Without QF credentials it falls back to the public api.quran.com v4 API, which has the same shapes.

export const SAHIH_INTERNATIONAL = 20;

const QF_HOSTS = {
  production: { auth: "https://oauth2.quran.foundation", api: "https://apis.quran.foundation/content/api/v4" },
  prelive: { auth: "https://prelive-oauth2.quran.foundation", api: "https://apis-prelive.quran.foundation/content/api/v4" },
} as const;
const PUBLIC_API = "https://api.quran.com/api/v4";
const MAX_CACHED_PASSAGES = 2000;

// New Backend/server apps hold the granular scopes and get invalid_scope for `content`; older credentials
// hold `content`. Try granular first, then the umbrella scope.
const SCOPES = ["content.quran.read content.translations.read", "content"];

export interface PassageVerse {
  ayah: number;
  key: string;
  textUthmani: string;
  translation: string | null;
}

export interface Passage {
  surah: {
    number: number;
    nameSimple: string;
    nameArabic: string;
    translatedName: string;
    revelationPlace: string;
    versesCount: number;
  };
  verses: PassageVerse[];
}

export class PassageError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Fetch = typeof fetch;

export interface QuranSourceOptions {
  clientId?: string;
  clientSecret?: string;
  env?: string;
  scope?: string;
  fetch?: Fetch;
  log?: (msg: string) => void;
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

interface ChapterJson {
  id: number;
  name_simple: string;
  name_arabic: string;
  revelation_place: string;
  verses_count: number;
  translated_name?: { name: string };
}

interface VerseJson {
  verse_number: number;
  verse_key: string;
  text_uthmani?: string;
  translations?: { resource_id: number; text: string }[];
}

export class QuranSource {
  readonly source: "quran-foundation" | "quran.com-public";
  readonly env: keyof typeof QF_HOSTS | null;
  private readonly base: string;
  private readonly opts: QuranSourceOptions;
  private readonly fetch: Fetch;
  private token: { value: string; expiresAt: number } | null = null;
  private scope: string | undefined;
  private readonly chapters = new Map<number, Promise<ChapterJson>>();
  private readonly passages = new Map<string, Promise<Passage>>();

  constructor(opts: QuranSourceOptions = {}) {
    this.opts = opts;
    this.fetch = opts.fetch ?? fetch;
    this.scope = opts.scope;
    const log = opts.log ?? ((m: string) => console.warn(m));
    if (opts.clientId && opts.clientSecret) {
      this.source = "quran-foundation";
      this.env = opts.env === "prelive" ? "prelive" : "production";
      this.base = QF_HOSTS[this.env].api;
      if (this.env === "prelive") log("[quran] QF_ENV=prelive: the pre-live dataset only has surahs 1 and 2.");
    } else {
      this.source = "quran.com-public";
      this.env = null;
      this.base = PUBLIC_API;
      log("[quran] QF_CLIENT_ID / QF_CLIENT_SECRET not set: falling back to the public api.quran.com v4 API.");
    }
  }

  static fromEnv(fetchImpl?: Fetch): QuranSource {
    return new QuranSource({
      clientId: process.env.QF_CLIENT_ID,
      clientSecret: process.env.QF_CLIENT_SECRET,
      env: process.env.QF_ENV,
      scope: process.env.QF_SCOPE,
      fetch: fetchImpl,
    });
  }

  private async requestToken(scope: string): Promise<Response> {
    const { clientId, clientSecret } = this.opts;
    return this.fetch(`${QF_HOSTS[this.env!].auth}/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "client_credentials", scope }),
    });
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const scopes = this.scope ? [this.scope] : SCOPES;
    let lastError = "";
    for (const scope of scopes) {
      const res = await this.requestToken(scope);
      const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
      if (res.ok && body.access_token) {
        this.scope = scope;
        // Re-request a minute before the token expires (3600 s lifetime).
        const ttl = (body.expires_in ?? 3600) - 60;
        this.token = { value: body.access_token, expiresAt: Date.now() + ttl * 1000 };
        return body.access_token;
      }
      lastError = `${res.status} ${body.error ?? ""}`.trim();
      if (body.error !== "invalid_scope") break;
    }
    throw new PassageError(502, `Quran Foundation token request failed: ${lastError}`);
  }

  private async get<T>(path: string, params: Record<string, string | number>, retried = false): Promise<T> {
    const url = `${this.base}${path}?${new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)]))}`;
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.source === "quran-foundation") {
      headers["x-auth-token"] = await this.accessToken();
      headers["x-client-id"] = this.opts.clientId!;
    }
    const res = await this.fetch(url, { headers });
    if (res.status === 401 && this.source === "quran-foundation" && !retried) {
      this.token = null;
      return this.get(path, params, true);
    }
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new PassageError(res.status === 404 ? 404 : 502, `Content API ${res.status} for ${path}: ${text.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  private chapter(n: number): Promise<ChapterJson> {
    let p = this.chapters.get(n);
    if (!p) {
      p = this.get<{ chapter: ChapterJson }>(`/chapters/${n}`, { language: "en" }).then((r) => r.chapter);
      p.catch(() => this.chapters.delete(n));
      this.chapters.set(n, p);
    }
    return p;
  }

  /** Ayahs `from`..`to` of a surah with Uthmani text and one translation (`null` for none). Cached in memory. */
  passage(surah: number, from: number, to: number, translation: number | null = SAHIH_INTERNATIONAL): Promise<Passage> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) throw new PassageError(400, "surah must be 1-114");
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from) {
      throw new PassageError(400, "from and to must be ayah numbers with 1 <= from <= to");
    }
    const key = `${surah}:${from}-${to}:${translation ?? "none"}`;
    let p = this.passages.get(key);
    if (!p) {
      p = this.loadPassage(surah, from, to, translation);
      p.catch(() => this.passages.delete(key));
      this.passages.set(key, p);
      if (this.passages.size > MAX_CACHED_PASSAGES) this.passages.delete(this.passages.keys().next().value!);
    }
    return p;
  }

  private async loadPassage(surah: number, from: number, to: number, translation: number | null): Promise<Passage> {
    const ch = await this.chapter(surah);
    if (from > ch.verses_count) throw new PassageError(400, `surah ${surah} has ${ch.verses_count} ayahs`);
    const last = Math.min(to, ch.verses_count);
    const perPage = 50;
    const pages: number[] = [];
    for (let pg = Math.floor((from - 1) / perPage) + 1; pg <= Math.floor((last - 1) / perPage) + 1; pg++) pages.push(pg);
    const params = { fields: "text_uthmani", per_page: perPage, ...(translation ? { translations: translation } : {}) };
    const results = await Promise.all(
      pages.map((page) => this.get<{ verses: VerseJson[] }>(`/verses/by_chapter/${surah}`, { ...params, page })),
    );
    const verses = results
      .flatMap((r) => r.verses)
      .filter((v) => v.verse_number >= from && v.verse_number <= last)
      .map((v) => {
        const t = v.translations?.find((x) => x.resource_id === translation) ?? v.translations?.[0];
        return {
          ayah: v.verse_number,
          key: v.verse_key,
          textUthmani: (v.text_uthmani ?? "").trim(),
          translation: translation && t ? cleanTranslation(t.text) : null,
        };
      });
    return {
      surah: {
        number: ch.id,
        nameSimple: ch.name_simple,
        nameArabic: ch.name_arabic,
        translatedName: ch.translated_name?.name ?? "",
        revelationPlace: ch.revelation_place,
        versesCount: ch.verses_count,
      },
      verses,
    };
  }
}
