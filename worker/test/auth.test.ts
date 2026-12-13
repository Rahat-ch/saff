import { test } from "node:test";
import assert from "node:assert/strict";
import { AUTH_SCOPE, nameFromIdToken, noteRange, QuranId } from "../src/auth.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const b64url = (s: string) => btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

function client(fake?: typeof fetch) {
  return new QuranId({ clientId: "cid", clientSecret: "sec", env: "prelive", origin: "https://w.example", fetch: fake });
}

test("start sends the app's PKCE challenge, state and nonce to Quran ID, with the Worker as redirect", () => {
  const u = new URL(client().authorizeUrl(new URLSearchParams({ code_challenge: CHALLENGE, state: "s".repeat(20), nonce: "n".repeat(20) })));
  assert.equal(u.origin + u.pathname, "https://prelive-oauth2.quran.com/oauth2/auth");
  assert.equal(u.searchParams.get("redirect_uri"), "https://w.example/auth/callback");
  assert.equal(u.searchParams.get("scope"), AUTH_SCOPE);
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("client_id"), "cid");
  assert.throws(() => client().authorizeUrl(new URLSearchParams({ state: "s".repeat(20) })), /required/);
});

test("callback hands code and state (or the error) on to the app", () => {
  assert.equal(client().appRedirect(new URLSearchParams({ code: "abc", state: "xyz", extra: "no" })), "saff://auth?code=abc&state=xyz");
  assert.equal(client().appRedirect(new URLSearchParams({ error: "access_denied", state: "xyz" })), "saff://auth?state=xyz&error=access_denied");
  // A sign-in started on the website goes back to the website, always the fixed address.
  assert.equal(
    client().appRedirect(new URLSearchParams({ code: "abc", state: "web_xyz" })),
    "https://trysaff.com/app/?code=abc&state=web_xyz",
  );
});

test("token exchange uses the secret, the verifier and the Worker redirect; returns the name from the ID token", async () => {
  let seen: { url: string; init?: RequestInit } | undefined;
  const idToken = `x.${b64url(JSON.stringify({ sub: "u1", name: "Rahat C" }))}.y`;
  const fake = (async (url: string, init?: RequestInit) => {
    seen = { url, init };
    return json({ access_token: "at", refresh_token: "rt", expires_in: 3600, id_token: idToken });
  }) as typeof fetch;
  const s = await client(fake).exchange("the-code", VERIFIER);
  assert.deepEqual(s, { accessToken: "at", refreshToken: "rt", expiresIn: 3600, name: "Rahat C" });
  const body = new URLSearchParams(String(seen!.init!.body));
  assert.equal(seen!.url, "https://prelive-oauth2.quran.foundation/oauth2/token");
  assert.equal(body.get("grant_type"), "authorization_code");
  assert.equal(body.get("code_verifier"), VERIFIER);
  assert.equal(body.get("redirect_uri"), "https://w.example/auth/callback");
  assert.equal((seen!.init!.headers as Record<string, string>).Authorization, `Basic ${btoa("cid:sec")}`);
  await assert.rejects(client(fake).exchange("c", "short"), /code_verifier/);
});

test("a rejected code is a 401", async () => {
  const fake = (async () => json({ error: "invalid_grant" }, 400)) as typeof fetch;
  await assert.rejects(client(fake).exchange("c", VERIFIER), (e: { status: number }) => e.status === 401);
});

test("share posts a note on the recited ranges, publishing to QuranReflect only when asked", async () => {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fake = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return json({ success: true, data: { id: 42, publication: { noteId: "42", status: "published", stage: "complete", postId: 7 } } });
  }) as typeof fetch;
  const r = await client(fake).share("at", { body: "  It stayed with me.  ", ranges: [noteRange(112, 1, 4), "bad"], publish: true });
  assert.deepEqual(r, { noteId: "42", status: "published", published: true, postId: "7" });
  assert.equal(calls[0]!.url, "https://apis-prelive.quran.foundation/auth/v1/notes");
  assert.deepEqual(JSON.parse(String(calls[0]!.init!.body)), { body: "It stayed with me.", ranges: ["112:1-112:4"], saveToQR: true });
  const h = calls[0]!.init!.headers as Record<string, string>;
  assert.equal(h["x-auth-token"], "at");
  assert.equal(h["x-client-id"], "cid");
  await client(fake).share("at", { body: "Private thought", ranges: ["1:1-1:7"], publish: false });
  assert.equal(JSON.parse(String(calls[1]!.init!.body)).saveToQR, false);
});

test("share refuses a too-short reflection or no ranges", async () => {
  const fake = (async () => json({})) as typeof fetch;
  await assert.rejects(client(fake).share("at", { body: "hi", ranges: ["1:1-1:7"] }), /characters/);
  await assert.rejects(client(fake).share("at", { body: "long enough", ranges: [] }), /ranges/);
});

test("nameFromIdToken falls back through name fields and survives junk", () => {
  assert.equal(nameFromIdToken(`a.${b64url(JSON.stringify({ given_name: "Amina", family_name: "Y" }))}.c`), "Amina Y");
  assert.equal(nameFromIdToken("not-a-jwt"), null);
  assert.equal(nameFromIdToken(undefined), null);
});
