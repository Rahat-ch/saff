import { test } from "node:test";
import assert from "node:assert/strict";
import { excerpt, fullText, ReflectSource, toReflections, REFLECTIONS_SCOPE } from "../src/reflect.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const post = (id: number, languageName: string, body: string, extra: object = {}) => ({
  id,
  body,
  languageName,
  postTypeName: "Reflection",
  likesCount: 3,
  commentsCount: 1,
  publishedAt: "2025-01-01T00:00:00.000Z",
  author: { firstName: "Amina", lastName: " Y", username: "amina", verified: false, avatarUrls: { small: "https://x/a.png" } },
  ...extra,
});

test("excerpt keeps short posts whole and cuts long ones at a word", () => {
  assert.deepEqual(excerpt("  Say:\n\nHe is  One. "), { text: "Say: He is One.", truncated: false });
  const long = "word ".repeat(100);
  const e = excerpt(long, 50);
  assert.equal(e.truncated, true);
  assert.ok(e.text.endsWith("word…") && e.text.length <= 51, e.text);
});

test("fullText keeps paragraphs and drops extra blank lines and spaces", () => {
  assert.equal(fullText("  First   line \r\n\n\n\nSecond\tpara  \n"), "First line\n\nSecond para");
});

test("only English posts with a body, up to the limit, linked to QuranReflect", () => {
  const r = toReflections([post(1, "Arabic", "عربي"), post(2, "English", "  "), post(3, "English", "First"), post(4, "English", "Second"), post(5, "English", "Third")], 2);
  assert.deepEqual(r.map((x) => x.id), ["3", "4"]);
  assert.equal(r[0]!.author.name, "Amina Y");
  assert.equal(r[0]!.url, "https://quranreflect.com/posts/3");
  assert.equal(r[0]!.author.avatar, "https://x/a.png");
});

test("asks for a read-only token and filters the feed by the ayahs", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.endsWith("/oauth2/token")) return json({ access_token: "t", expires_in: 3600 });
    return json({ total: 57, data: [post(9, "English", "On sincerity")] });
  }) as typeof fetch;
  const src = new ReflectSource({ clientId: "id", clientSecret: "s", env: "prelive", fetch: fake });
  const r = await src.onAyahs(112, 1, 4);
  assert.equal(new URLSearchParams(String(calls[0]!.init!.body)).get("scope"), REFLECTIONS_SCOPE);
  const feed = new URL(calls[1]!.url);
  assert.equal(feed.origin + feed.pathname, "https://apis-prelive.quran.foundation/quran-reflect/v1/posts/feed");
  assert.equal(feed.searchParams.get("filter[references][0][chapterId]"), "112");
  assert.equal(feed.searchParams.get("filter[references][0][to]"), "4");
  assert.equal(calls[1]!.init!.method ?? "GET", "GET");
  assert.deepEqual({ total: r.total, ids: r.reflections.map((x) => x.id) }, { total: 57, ids: ["9"] });
  await src.onAyahs(1, 1, 7);
  assert.equal(calls.filter((c) => c.url.endsWith("/oauth2/token")).length, 1, "token reused");
});

test("rejects bad ranges", async () => {
  const src = new ReflectSource({ clientId: "id", clientSecret: "s", fetch: (async () => json({})) as typeof fetch });
  await assert.rejects(src.onAyahs(115, 1, 2), /surah/);
  await assert.rejects(src.onAyahs(2, 5, 3), /from and to/);
});
