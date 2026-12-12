// Sign in with Quran ID, to share a reflection on the ayahs the imam recited (see worker/src/auth.ts).
// The app makes the PKCE verifier and keeps it; the Worker holds the client secret and swaps the code for tokens.
// Tokens live in the iOS Keychain (expo-secure-store), never in the prayer files.
import { useEffect, useState } from "react";
import * as Crypto from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as WebBrowser from "expo-web-browser";
import { QURAN_URL } from "./api";

const KEY = "quran-id-session";
const APP_REDIRECT = "saff://auth";

type Session = { accessToken: string; refreshToken: string | null; expiresAt: number; name: string | null };
type TokenReply = { accessToken: string; refreshToken: string | null; expiresIn: number; name: string | null };

/** status "pending": Quran.com was still publishing when the Worker answered; it finishes on its own (no noteId yet). */
export type ShareResult = { noteId: string | null; status: string; published: boolean; postId: string | null };

const listeners = new Set<(name: string | null | undefined) => void>();
let current: Session | null | undefined; // undefined: not read from the Keychain yet

function base64url(b64: string): string {
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function randomString(bytes: number): string {
  const raw = Crypto.getRandomBytes(bytes);
  let bin = "";
  raw.forEach((b) => (bin += String.fromCharCode(b)));
  return base64url(btoa(bin));
}

/** The query of a URL like saff://auth/?code=…&state=… (RN's URL lacks searchParams on some versions). */
function queryOf(url: string): Record<string, string> {
  const q = url.split("?")[1]?.split("#")[0] ?? "";
  const out: Record<string, string> = {};
  for (const pair of q.split("&")) {
    if (!pair) continue;
    const [k, v = ""] = pair.split("=");
    out[decodeURIComponent(k!)] = decodeURIComponent(v.replace(/\+/g, " "));
  }
  return out;
}

async function load(): Promise<Session | null> {
  if (current !== undefined) return current;
  try {
    const raw = await SecureStore.getItemAsync(KEY);
    current = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    current = null;
  }
  return current;
}

async function save(s: Session | null) {
  current = s;
  if (s) await SecureStore.setItemAsync(KEY, JSON.stringify(s));
  else await SecureStore.deleteItemAsync(KEY);
  listeners.forEach((l) => l(s?.name ?? (s ? null : undefined)));
}

function fromReply(r: TokenReply, previous?: Session | null): Session {
  return {
    accessToken: r.accessToken,
    // Each refresh returns a new refresh token; keep the old one only if none came back.
    refreshToken: r.refreshToken ?? previous?.refreshToken ?? null,
    expiresAt: Date.now() + (r.expiresIn - 60) * 1000,
    name: r.name ?? previous?.name ?? null,
  };
}

/** Longest wait for the Worker (and Quran.com behind it) before giving up, so "Sharing…" can't hang. */
const TIMEOUT_MS = 30_000;

async function post<T>(path: string, body: unknown, token?: string): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  let r: Response;
  try {
    r = await fetch(`${QURAN_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
      signal: abort.signal,
    });
  } catch {
    if (abort.signal.aborted) throw Object.assign(new Error("Quran.com took too long to answer."), { timedOut: true });
    throw new Error("You seem to be offline. Please try again.");
  } finally {
    clearTimeout(timer);
  }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error((j as { error?: string }).error ?? `Request failed (${r.status})`) as Error & { status?: number };
    err.status = r.status;
    throw err;
  }
  return j as T;
}

/** Opens Quran ID's sign-in in a browser sheet. Resolves to the signed-in name, or null if the person cancelled. */
export async function signIn(): Promise<string | null> {
  const verifier = randomString(32);
  const challenge = base64url(
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }),
  );
  const state = randomString(16);
  const nonce = randomString(16);
  const start = `${QURAN_URL}/auth/start?code_challenge=${challenge}&state=${state}&nonce=${nonce}`;
  const result = await WebBrowser.openAuthSessionAsync(start, APP_REDIRECT);
  if (result.type !== "success") return null;
  const q = queryOf(result.url);
  if (q.state !== state) throw new Error("Sign-in didn't complete. Please try again.");
  if (q.error) {
    if (q.error === "access_denied") return null;
    throw new Error(q.error_description || "Quran ID couldn't sign you in.");
  }
  if (!q.code) throw new Error("Sign-in didn't complete. Please try again.");
  const reply = await post<TokenReply>("/auth/token", { code: q.code, code_verifier: verifier });
  const s = fromReply(reply);
  await save(s);
  return s.name ?? "";
}

export async function signOut() {
  await save(null);
}

/** A valid access token, refreshed if needed; null when signed out (or the refresh token expired). */
async function accessToken(): Promise<string | null> {
  const s = await load();
  if (!s) return null;
  if (Date.now() < s.expiresAt) return s.accessToken;
  if (!s.refreshToken) {
    await save(null);
    return null;
  }
  try {
    const reply = await post<TokenReply>("/auth/refresh", { refreshToken: s.refreshToken });
    const next = fromReply(reply, s);
    await save(next);
    return next.accessToken;
  } catch (e) {
    if ((e as { status?: number }).status === 401) {
      await save(null);
      return null;
    }
    throw e;
  }
}

/**
 * Saves the reflection as a Quran Foundation note on the given ayah ranges ("112:1-112:4"), and publishes it to
 * QuranReflect when `publish` is set. Signs in first if needed; null if the person cancelled sign-in.
 */
export async function shareReflection(body: string, ranges: string[], publish: boolean, id: string): Promise<ShareResult | null> {
  let token = await accessToken();
  if (!token) {
    const name = await signIn();
    if (name === null) return null;
    token = await accessToken();
    if (!token) throw new Error("Couldn't sign in. Please try again.");
  }
  try {
    return await post<ShareResult>("/share", { body, ranges, publish, id }, token);
  } catch (e) {
    // Timed out: the Worker had the request, and Quran.com finishes publishing even when slow. Count it as sent;
    // reporting a failure would invite a retry, which would post it twice.
    if ((e as { timedOut?: boolean }).timedOut) return { noteId: null, status: "pending", published: false, postId: null };
    // The token was revoked or expired early: sign in again once, then try the share once more.
    if ((e as { status?: number }).status !== 401) throw e;
    await save(null);
    if ((await signIn()) === null) return null;
    const again = await accessToken();
    if (!again) throw new Error("Couldn't sign in. Please try again.");
    return await post<ShareResult>("/share", { body, ranges, publish, id }, again).catch((err) => {
      if ((err as { timedOut?: boolean }).timedOut) return { noteId: null, status: "pending", published: false, postId: null };
      throw err;
    });
  }
}

/** A random id for one share, so its outcome can be looked up later. */
export function newShareId(): string {
  return randomString(18);
}

/** How a share that was still publishing ended: "pending" while unknown, "failed" if Quran.com refused it. */
export async function shareStatus(id: string): Promise<ShareResult> {
  const r = await fetch(`${QURAN_URL}/share/status?id=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as ShareResult;
}

/** The signed-in name: undefined while unknown, null when signed out, "" when signed in without a name. */
export function useQuranId(): string | null | undefined {
  const [name, setName] = useState<string | null | undefined>(current === undefined ? undefined : (current?.name ?? (current ? "" : null)));
  useEffect(() => {
    const l = (n: string | null | undefined) => setName(n === undefined ? null : (n ?? ""));
    listeners.add(l);
    load().then((s) => setName(s ? (s.name ?? "") : null));
    return () => {
      listeners.delete(l);
    };
  }, []);
  return name;
}
