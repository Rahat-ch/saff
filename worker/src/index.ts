// Saff's only cloud piece: Quran text and translation from the Quran Foundation Content API.
// Recognition runs on the phone or in the browser; this Worker exists so the QF client_secret never ships in an app.
//
// GET /passage?surah=87&from=1&to=19      ->  Passage JSON (see src/quran.ts)
// GET /reflections?surah=112&from=1&to=4  ->  public QuranReflect reflections on those ayahs (src/reflect.ts, read only)
// GET /health                         ->  which source and translation are in use
import { PassageError, QuranSource, type Passage } from "./quran.ts";
import { ReflectError, ReflectSource } from "./reflect.ts";

export interface Env {
  QF_CLIENT_ID?: string;
  QF_CLIENT_SECRET?: string;
  /** "prelive" until production access is approved. */
  QF_ENV?: string;
  QF_SCOPE?: string;
  /** Translation resource id. Pre-live only has 85 (M.A.S. Abdel Haleem); production also has 20 (Sahih International). */
  QF_TRANSLATION?: string;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
// Reflections change slowly: a few hours is fresh enough.
const REFLECTIONS_CACHE_SECONDS = 60 * 60 * 6;
// The Quran text doesn't change: cache passages at the edge and in clients for a long time.
const CACHE_SECONDS = 60 * 60 * 24 * 30;

// Per isolate: keeps the QF token and in-memory passages between requests.
let qf: { key: string; source: QuranSource } | undefined;
let publicSource: QuranSource | undefined;
let reflect: { key: string; source: ReflectSource } | undefined;

function reflectSource(env: Env): ReflectSource {
  if (!env.QF_CLIENT_ID || !env.QF_CLIENT_SECRET) throw new ReflectError(503, "reflections need Quran Foundation credentials");
  const key = `${env.QF_CLIENT_ID}:${env.QF_ENV}`;
  if (reflect?.key !== key) {
    reflect = { key, source: new ReflectSource({ clientId: env.QF_CLIENT_ID, clientSecret: env.QF_CLIENT_SECRET, env: env.QF_ENV }) };
  }
  return reflect.source;
}

async function reflections(url: URL, env: Env, ctx: ExecutionContext): Promise<Response> {
  const surah = int(url.searchParams.get("surah"));
  const from = int(url.searchParams.get("from"));
  const to = int(url.searchParams.get("to"));
  // v2: replies carry each post's full text.
  const key = new Request(`${url.origin}/reflections?v=2&surah=${surah}&from=${from}&to=${to}`);
  const cache = (caches as unknown as { default: Cache }).default;
  const hit = await cache.match(key);
  if (hit) return hit;
  const result = await reflectSource(env).onAyahs(surah, from, to);
  const res = json(result, 200, { "Cache-Control": `public, max-age=${REFLECTIONS_CACHE_SECONDS}` });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

function sources(env: Env) {
  const key = `${env.QF_CLIENT_ID}:${env.QF_ENV}:${env.QF_SCOPE}`;
  if (env.QF_CLIENT_ID && env.QF_CLIENT_SECRET && qf?.key !== key) {
    qf = {
      key,
      source: new QuranSource({
        clientId: env.QF_CLIENT_ID,
        clientSecret: env.QF_CLIENT_SECRET,
        env: env.QF_ENV,
        scope: env.QF_SCOPE,
        log: () => {},
      }),
    };
  }
  publicSource ??= new QuranSource({ log: () => {} });
  return { primary: env.QF_CLIENT_ID && env.QF_CLIENT_SECRET ? qf!.source : null, fallback: publicSource };
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", ...CORS, ...extra },
  });
}

const int = (v: string | null) => (v !== null && /^\d+$/.test(v) ? Number(v) : NaN);

async function passage(url: URL, env: Env): Promise<Response> {
  const surah = int(url.searchParams.get("surah"));
  const from = int(url.searchParams.get("from"));
  const to = int(url.searchParams.get("to"));
  const { primary, fallback } = sources(env);
  const qfTranslation = int(env.QF_TRANSLATION ?? "") || 85;
  let result: Passage;
  let source: string;
  try {
    if (!primary) throw new PassageError(503, "no QF credentials");
    result = await primary.passage(surah, from, to, qfTranslation);
    if (result.verses.length === 0 || result.verses.some((v) => !v.textUthmani)) throw new PassageError(502, "QF returned no text");
    source = `quran-foundation-${primary.env}`;
  } catch (e) {
    if (e instanceof PassageError && e.status === 400) throw e;
    // QF pre-live doesn't hold every surah; keep the app working with the public quran.com API (same shapes).
    result = await fallback.passage(surah, from, to, qfTranslation); // same translation as QF, so cards match
    source = "quran.com-public";
    if (primary) console.warn(`[passage] QF failed for ${surah}:${from}-${to}, used quran.com: ${(e as Error).message}`);
  }
  return json(result, 200, { "Cache-Control": `public, max-age=${CACHE_SECONDS}`, "X-Saff-Source": source });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
    const url = new URL(req.url);
    try {
      if (url.pathname === "/health") {
        const { primary } = sources(env);
        return json({ ok: true, source: primary ? `quran-foundation-${primary.env}` : "quran.com-public", translation: int(env.QF_TRANSLATION ?? "") || 85 });
      }
      if (url.pathname === "/reflections") return await reflections(url, env, ctx);
      if (url.pathname !== "/passage") return json({ error: "not found" }, 404);
      // Edge cache keyed on the normalized query, so ?to=7&from=1 and ?from=1&to=7 share an entry.
      const key = new Request(`${url.origin}/passage?surah=${url.searchParams.get("surah")}&from=${url.searchParams.get("from")}&to=${url.searchParams.get("to")}`);
      const cache = (caches as unknown as { default: Cache }).default;
      const hit = await cache.match(key);
      if (hit) return hit;
      const res = await passage(url, env);
      // Only cache answers from QF, so a fallback answer is retried against QF later.
      if (res.headers.get("X-Saff-Source")?.startsWith("quran-foundation")) ctx.waitUntil(cache.put(key, res.clone()));
      return res;
    } catch (e) {
      const status = e instanceof PassageError || e instanceof ReflectError ? e.status : 500;
      return json({ error: (e as Error).message }, status);
    }
  },
};
