// Saff's only cloud piece: Quran text and translation from the Quran Foundation Content API.
// Recognition runs on the phone or in the browser; this Worker exists so the QF client_secret never ships in an app.
//
// GET /passage?surah=87&from=1&to=19      ->  Passage JSON (see src/quran.ts)
// GET /reflections?surah=112&from=1&to=4  ->  public QuranReflect reflections on those ayahs (src/reflect.ts, read only)
// GET /auth/start, /auth/callback; POST /auth/token, /auth/refresh, /share  ->  Quran ID sign-in and sharing (src/auth.ts)
// GET /health                         ->  which source and translation are in use
import { PassageError, QuranSource, type Passage } from "./quran.ts";
import { ReflectError, ReflectSource } from "./reflect.ts";
import { AuthError, QuranId } from "./auth.ts";

export interface Env {
  QF_CLIENT_ID?: string;
  QF_CLIENT_SECRET?: string;
  /** "prelive" until production access is approved. */
  QF_ENV?: string;
  QF_SCOPE?: string;
  /** Translation resource id. Pre-live only has 85 (M.A.S. Abdel Haleem); production also has 20 (Sahih International). */
  QF_TRANSLATION?: string;
  /** Quran ID sign-in client (the same app's credentials; pre-live until its user scopes are approved). */
  QF_AUTH_CLIENT_ID?: string;
  QF_AUTH_CLIENT_SECRET?: string;
  QF_AUTH_ENV?: string;
  SHARES?: KVNamespace;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
  "Access-Control-Max-Age": "86400",
};
// Reflections change slowly: a few hours is fresh enough.
const REFLECTIONS_CACHE_SECONDS = 60 * 60 * 6;
// Quran Foundation's terms allow caching their content for at most a week (without Content Sync).
const CACHE_SECONDS = 60 * 60 * 24 * 7;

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

function quranId(env: Env, url: URL): QuranId {
  const clientId = env.QF_AUTH_CLIENT_ID || env.QF_CLIENT_ID;
  const clientSecret = env.QF_AUTH_CLIENT_SECRET || env.QF_CLIENT_SECRET;
  if (!clientId || !clientSecret) throw new AuthError(503, "sign-in isn't configured");
  return new QuranId({ clientId, clientSecret, env: env.QF_AUTH_ENV ?? env.QF_ENV, origin: url.origin });
}

const redirect = (to: string) => new Response(null, { status: 302, headers: { Location: to, "Cache-Control": "no-store" } });

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const j = await req.json().catch(() => null);
  if (!j || typeof j !== "object") throw new AuthError(400, "expected a JSON body");
  return j as Record<string, unknown>;
}

/** How long /share waits for Quran.com before answering "pending"; quick failures still come back as errors. */
const SHARE_WAIT_MS = 4_000;
/** A share's id from the app: random, so it can't be guessed. */
const SHARE_ID = /^[A-Za-z0-9_-]{16,64}$/;
const SHARE_KEEP_SECONDS = 7 * 24 * 60 * 60;

async function auth(req: Request, url: URL, env: Env, ctx: ExecutionContext): Promise<Response | null> {
  const noStore = { "Cache-Control": "no-store" };
  if (req.method === "GET" && url.pathname === "/auth/start") return redirect(quranId(env, url).authorizeUrl(url.searchParams));
  if (req.method === "GET" && url.pathname === "/auth/callback") return redirect(quranId(env, url).appRedirect(url.searchParams));
  if (url.pathname === "/share/status" && req.method === "GET") {
    const id = url.searchParams.get("id") ?? "";
    if (!SHARE_ID.test(id)) throw new AuthError(400, "id is required");
    const saved = env.SHARES ? await env.SHARES.get(`share:${id}`) : null;
    // No record: still publishing, or it finished after the Worker stopped watching. Either way, not a known failure.
    return json(saved ? JSON.parse(saved) : { status: "pending" }, 200, noStore);
  }
  if (req.method !== "POST") return null;
  if (url.pathname === "/auth/token") {
    const b = await readJson(req);
    return json(await quranId(env, url).exchange(b.code, b.code_verifier), 200, noStore);
  }
  if (url.pathname === "/auth/refresh") {
    const b = await readJson(req);
    return json(await quranId(env, url).refresh(b.refreshToken), 200, noStore);
  }
  if (url.pathname === "/share") {
    const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw new AuthError(401, "sign in first");
    const input = await readJson(req);
    const id = typeof input.id === "string" && SHARE_ID.test(input.id) ? input.id : null;
    // Publishing to QuranReflect can keep Quran.com's notes API busy for over half a minute, and the note is created
    // either way. Past SHARE_WAIT_MS, answer "pending" and let the call finish in the background, recording how it
    // ended under the app's id; the app asks /share/status next time the prayer is opened.
    const work = quranId(env, url).share(token, input);
    const done = await Promise.race([work, new Promise<null>((r) => setTimeout(() => r(null), SHARE_WAIT_MS))]);
    if (done) return json(done, 200, noStore);
    const record = (outcome: unknown) =>
      id && env.SHARES ? env.SHARES.put(`share:${id}`, JSON.stringify(outcome), { expirationTtl: SHARE_KEEP_SECONDS }) : undefined;
    ctx.waitUntil(
      work.then(
        async (r) => {
          console.log(`share finished late: note ${r.noteId}, ${r.status}`);
          await record(r);
        },
        async (e) => {
          console.warn(`share failed late: ${(e as Error).message}`);
          await record({ noteId: null, status: "failed", published: false, postId: null, error: (e as Error).message });
        },
      ),
    );
    return json({ noteId: null, status: "pending", published: false, postId: null }, 202, noStore);
  }
  return null;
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
    const url = new URL(req.url);
    try {
      const authed = await auth(req, url, env, ctx);
      if (authed) return authed;
      if (req.method !== "GET") return json({ error: "method not allowed" }, 405);
      if (url.pathname === "/health") {
        const { primary } = sources(env);
        return json({ ok: true, source: primary ? `quran-foundation-${primary.env}` : "quran.com-public", translation: int(env.QF_TRANSLATION ?? "") || 85 });
      }
      if (url.pathname === "/reflections") return await reflections(url, env, ctx);
      if (url.pathname !== "/passage") return json({ error: "not found" }, 404);
      // Edge cache keyed on the normalized query, so ?to=7&from=1 and ?from=1&to=7 share an entry.
      const key = new Request(`${url.origin}/passage?c=7d&surah=${url.searchParams.get("surah")}&from=${url.searchParams.get("from")}&to=${url.searchParams.get("to")}`);
      const cache = (caches as unknown as { default: Cache }).default;
      const hit = await cache.match(key);
      if (hit) return hit;
      const res = await passage(url, env);
      // Only cache answers from QF, so a fallback answer is retried against QF later.
      if (res.headers.get("X-Saff-Source")?.startsWith("quran-foundation")) ctx.waitUntil(cache.put(key, res.clone()));
      return res;
    } catch (e) {
      const status = e instanceof PassageError || e instanceof ReflectError || e instanceof AuthError ? e.status : 500;
      return json({ error: (e as Error).message }, status);
    }
  },
};
