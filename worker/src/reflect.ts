// Public QuranReflect reflections on a range of ayahs (Quran Foundation, read only).
// Client credentials with the `content.reflections.read` scope: no user sign-in, nothing is ever written.

const HOSTS = {
  production: { auth: "https://oauth2.quran.foundation", api: "https://apis.quran.foundation/quran-reflect/v1" },
  prelive: { auth: "https://prelive-oauth2.quran.foundation", api: "https://apis-prelive.quran.foundation/quran-reflect/v1" },
} as const;
export const REFLECTIONS_SCOPE = "content.reflections.read";
/** QuranReflect's language id for English. */
const ENGLISH = 2;
export const EXCERPT_CHARS = 260;

export interface Reflection {
  id: string;
  author: { name: string; username: string; verified: boolean; avatar: string | null };
  /** "Reflection" or "Lesson". */
  kind: string;
  excerpt: string;
  /** The whole post, paragraphs kept (shown in Saff's reflection sheet). */
  body: string;
  /** The excerpt is shorter than the post. */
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
  /** Posts QuranReflect holds on these ayahs (all languages). */
  total: number;
  reflections: Reflection[];
}

export class ReflectError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

interface PostJson {
  id: number | string;
  body?: string;
  languageName?: string;
  postTypeName?: string;
  likesCount?: number;
  commentsCount?: number;
  publishedAt?: string;
  author?: {
    firstName?: string;
    lastName?: string;
    fullName?: string;
    username?: string;
    verified?: boolean;
    avatarUrls?: { small?: string; medium?: string };
  };
}

/** The first `max` characters of a post, cut at a word, with whitespace collapsed. */
export function excerpt(body: string, max = EXCERPT_CHARS): { text: string; truncated: boolean } {
  const flat = body.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return { text: flat, truncated: false };
  const cut = flat.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return { text: `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, "")}…`, truncated: true };
}

/** A post's text with paragraphs kept: trailing spaces trimmed, runs of blank lines collapsed to one. */
export function fullText(body: string): string {
  return body
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Feed posts to what Saff shows: English posts only, a short excerpt, a link to the full post. */
export function toReflections(posts: PostJson[], limit: number): Reflection[] {
  return posts
    .filter((p) => p.languageName === "English" && (p.body ?? "").trim().length > 0)
    .slice(0, limit)
    .map((p) => {
      const a = p.author ?? {};
      const name = (a.fullName || `${a.firstName ?? ""} ${a.lastName ?? ""}`).replace(/\s+/g, " ").trim() || a.username || "QuranReflect member";
      const { text, truncated } = excerpt(p.body ?? "");
      return {
        id: String(p.id),
        author: { name, username: a.username ?? "", verified: !!a.verified, avatar: a.avatarUrls?.small ?? null },
        kind: p.postTypeName ?? "Reflection",
        excerpt: text,
        body: fullText(p.body ?? ""),
        truncated,
        likes: p.likesCount ?? 0,
        comments: p.commentsCount ?? 0,
        publishedAt: p.publishedAt ?? "",
        url: `https://quranreflect.com/posts/${p.id}`,
      };
    });
}

type Fetch = typeof fetch;

export class ReflectSource {
  readonly env: keyof typeof HOSTS;
  private readonly clientId: string;
  private readonly clientSecret: string;
  private readonly fetch: Fetch;
  private token: { value: string; expiresAt: number } | null = null;

  constructor(opts: { clientId: string; clientSecret: string; env?: string; fetch?: Fetch }) {
    this.clientId = opts.clientId;
    this.clientSecret = opts.clientSecret;
    this.env = opts.env === "prelive" ? "prelive" : "production";
    this.fetch = opts.fetch ?? ((input, init) => fetch(input, init)); // unbound `fetch` throws "Illegal invocation" on Workers
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expiresAt) return this.token.value;
    const res = await this.fetch(`${HOSTS[this.env].auth}/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${this.clientId}:${this.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({ grant_type: "client_credentials", scope: REFLECTIONS_SCOPE }),
    });
    const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
    if (!res.ok || !body.access_token) throw new ReflectError(502, `QuranReflect token request failed: ${res.status} ${body.error ?? ""}`.trim());
    this.token = { value: body.access_token, expiresAt: Date.now() + ((body.expires_in ?? 3600) - 60) * 1000 };
    return body.access_token;
  }

  /** The most liked English reflections on ayahs `from`..`to` of a surah. */
  async onAyahs(surah: number, from: number, to: number, limit = 3, retried = false): Promise<Reflections> {
    if (!Number.isInteger(surah) || surah < 1 || surah > 114) throw new ReflectError(400, "surah must be 1-114");
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > 286) {
      throw new ReflectError(400, "from and to must be ayah numbers with from <= to");
    }
    const params = new URLSearchParams({
      "filter[references][0][chapterId]": String(surah),
      "filter[references][0][from]": String(from),
      "filter[references][0][to]": String(to),
      languages: String(ENGLISH),
      tab: "popular",
      limit: "20",
    });
    const res = await this.fetch(`${HOSTS[this.env].api}/posts/feed?${params}`, {
      headers: { Accept: "application/json", "x-auth-token": await this.accessToken(), "x-client-id": this.clientId },
    });
    if (res.status === 401 && !retried) {
      this.token = null;
      return this.onAyahs(surah, from, to, limit, true);
    }
    if (!res.ok) throw new ReflectError(502, `QuranReflect ${res.status}: ${(await res.text().catch(() => "")).slice(0, 200)}`);
    const body = (await res.json()) as { data?: PostJson[]; total?: number };
    const posts = body.data ?? [];
    return { surah, from, to, total: body.total ?? posts.length, reflections: toReflections(posts, limit) };
  }
}
