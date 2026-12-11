import { test } from "node:test";
import assert from "node:assert/strict";
import { cleanTranslation, QuranSource } from "../src/quran.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const chapter = {
  id: 2,
  name_simple: "Al-Baqarah",
  name_arabic: "البقرة",
  revelation_place: "madinah",
  verses_count: 286,
  translated_name: { name: "The Cow" },
};

function versePage(surah: number, page: number, perPage: number, count: number) {
  const verses = [];
  for (let n = (page - 1) * perPage + 1; n <= Math.min(page * perPage, count); n++) {
    verses.push({
      verse_number: n,
      verse_key: `${surah}:${n}`,
      text_uthmani: ` آية ${n}`,
      translations: [{ resource_id: 20, text: `Verse ${n}<sup foot_note=1>1</sup> text.` }],
    });
  }
  return { verses };
}

// A fake QF backend that records calls.
function fakeQf(opts: { granular?: boolean; expireFirstToken?: boolean } = {}) {
  const calls: { url: string; headers: Record<string, string>; body?: string }[] = [];
  let tokens = 0;
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body ? String(init.body) : undefined;
    calls.push({ url, headers, body });
    if (url.endsWith("/oauth2/token")) {
      const scope = new URLSearchParams(body).get("scope");
      if (opts.granular === false && scope !== "content") return json({ error: "invalid_scope" }, 400);
      tokens++;
      return json({ access_token: `tok${tokens}`, expires_in: 3600, token_type: "bearer" });
    }
    if (opts.expireFirstToken && headers["x-auth-token"] === "tok1") return json({ type: "invalid_token" }, 401);
    const u = new URL(url);
    if (u.pathname.endsWith("/chapters/2")) return json({ chapter });
    const page = Number(u.searchParams.get("page"));
    return json(versePage(2, page, Number(u.searchParams.get("per_page")), 286));
  }) as typeof fetch;
  return { calls, impl };
}

const qf = (impl: typeof fetch) =>
  new QuranSource({ clientId: "cid", clientSecret: "secret", fetch: impl, log: () => {} });

test("cleanTranslation strips footnotes and tags", () => {
  assert.equal(
    cleanTranslation('[All] praise is [due] to Allah<sup foot_note="1">1</sup>, Lord of the <i>worlds</i> -'),
    "[All] praise is [due] to Allah, Lord of the worlds -",
  );
});

test("QF: token once, auth headers, pages across a 50-ayah boundary", async () => {
  const { calls, impl } = fakeQf();
  const src = qf(impl);
  const p = await src.passage(2, 48, 53);
  assert.deepEqual(
    p.verses.map((v) => v.ayah),
    [48, 49, 50, 51, 52, 53],
  );
  assert.equal(p.verses[0]!.translation, "Verse 48 text.");
  assert.equal(p.verses[0]!.textUthmani, "آية 48");
  assert.equal(p.verses[0]!.key, "2:48");
  assert.deepEqual(p.surah, {
    number: 2,
    nameSimple: "Al-Baqarah",
    nameArabic: "البقرة",
    translatedName: "The Cow",
    revelationPlace: "madinah",
    versesCount: 286,
  });
  const tokenCalls = calls.filter((c) => c.url.endsWith("/oauth2/token"));
  assert.equal(tokenCalls.length, 1);
  assert.equal(tokenCalls[0]!.url, "https://oauth2.quran.foundation/oauth2/token");
  assert.equal(tokenCalls[0]!.headers.authorization, `Basic ${Buffer.from("cid:secret").toString("base64")}`);
  const api = calls.filter((c) => !c.url.endsWith("/oauth2/token"));
  assert.ok(api.every((c) => c.url.startsWith("https://apis.quran.foundation/content/api/v4/")));
  assert.ok(api.every((c) => c.headers["x-auth-token"] === "tok1" && c.headers["x-client-id"] === "cid"));
  assert.deepEqual(
    api.filter((c) => c.url.includes("by_chapter")).map((c) => new URL(c.url).searchParams.get("page")),
    ["1", "2"],
  );

  // Cached: a second call makes no requests.
  const n = calls.length;
  await src.passage(2, 48, 53);
  assert.equal(calls.length, n);
});

test("QF: falls back to the umbrella content scope on invalid_scope", async () => {
  const { calls, impl } = fakeQf({ granular: false });
  await qf(impl).passage(2, 1, 3);
  const scopes = calls.filter((c) => c.url.endsWith("/oauth2/token")).map((c) => new URLSearchParams(c.body).get("scope"));
  assert.deepEqual(scopes, ["content.quran.read content.translations.read", "content"]);
});

test("QF: a 401 re-requests the token and retries once", async () => {
  const { calls, impl } = fakeQf({ expireFirstToken: true });
  const p = await qf(impl).passage(2, 1, 2);
  assert.equal(p.verses.length, 2);
  assert.equal(calls.filter((c) => c.url.endsWith("/oauth2/token")).length, 2);
});

test("no credentials: public quran.com API without auth headers", async () => {
  const { calls, impl } = fakeQf();
  const src = new QuranSource({ fetch: impl, log: () => {} });
  assert.equal(src.source, "quran.com-public");
  await src.passage(2, 1, 1);
  assert.ok(calls.every((c) => c.url.startsWith("https://api.quran.com/api/v4/") && !c.headers["x-auth-token"]));
});

test("rejects bad ranges", async () => {
  const src = new QuranSource({ log: () => {} });
  await assert.rejects(async () => src.passage(115, 1, 1), { status: 400 });
  await assert.rejects(async () => src.passage(1, 5, 2), { status: 400 });
});
