// Sign in with Quran ID, to share a reflection on the ayahs the imam recited (see worker/src/auth.ts).
// The page makes the PKCE verifier and keeps it; the Worker holds the client secret and swaps the code for tokens.
// Sign-in leaves the page and comes back to /app/ with ?code=&state=; the state starts with "web_" so the Worker
// knows to send it here. Tokens are kept in this browser's localStorage.
import { QURAN_URL } from "./quran.ts";

const KEY = "saff-quran-id";
const PENDING = "saff-quran-id-pending";

type Session = { accessToken: string; refreshToken: string | null; expiresAt: number; name: string | null };
type TokenReply = { accessToken: string; refreshToken: string | null; expiresIn: number; name: string | null };
/** status "pending": Quran.com was still publishing when the Worker answered; it finishes on its own. */
export type ShareResult = { noteId: string | null; status: string; published: boolean; postId: string | null };

const base64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const randomString = (n: number) => base64url(crypto.getRandomValues(new Uint8Array(n)));

function load(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") as Session | null;
  } catch {
    return null;
  }
}

function save(s: Session | null) {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {}
}

function fromReply(r: TokenReply, previous?: Session | null): Session {
  return {
    accessToken: r.accessToken,
    refreshToken: r.refreshToken ?? previous?.refreshToken ?? null,
    expiresAt: Date.now() + (r.expiresIn - 60) * 1000,
    name: r.name ?? previous?.name ?? null,
  };
}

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
  if (!r.ok) throw Object.assign(new Error((j as { error?: string }).error ?? `Request failed (${r.status})`), { status: r.status });
  return j as T;
}

/** The signed-in name: null when signed out, "" when signed in without a name. */
export function signedInName(): string | null {
  const s = load();
  return s ? (s.name ?? "") : null;
}

export function signOut() {
  save(null);
}

/**
 * Leaves for Quran ID's sign-in page. `resume` is kept until the page comes back, so the caller can carry on
 * (for example, finish sharing) once signed in.
 */
export async function signIn(resume: unknown): Promise<never> {
  const verifier = randomString(32);
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
  const state = `web_${randomString(16)}`;
  const nonce = randomString(16);
  sessionStorage.setItem(PENDING, JSON.stringify({ verifier, state, resume }));
  location.href = `${QURAN_URL}/auth/start?code_challenge=${challenge}&state=${state}&nonce=${nonce}`;
  return new Promise<never>(() => {});
}

/**
 * Finishes a sign-in when the page was opened by Quran ID's answer (?code=&state=). Returns what was passed to
 * signIn() (or null when there was no sign-in to finish, or it was cancelled), and tidies the address bar.
 */
export async function finishSignIn(): Promise<{ resume: unknown } | null> {
  const q = new URLSearchParams(location.search);
  if (!q.has("state")) return null;
  history.replaceState(null, "", location.pathname);
  const pending = JSON.parse(sessionStorage.getItem(PENDING) ?? "null") as { verifier: string; state: string; resume: unknown } | null;
  sessionStorage.removeItem(PENDING);
  if (!pending || pending.state !== q.get("state")) throw new Error("Sign-in didn't complete. Please try again.");
  const error = q.get("error");
  if (error === "access_denied") return { resume: null };
  if (error) throw new Error(q.get("error_description") || "Quran ID couldn't sign you in.");
  const code = q.get("code");
  if (!code) throw new Error("Sign-in didn't complete. Please try again.");
  save(fromReply(await post<TokenReply>("/auth/token", { code, code_verifier: pending.verifier })));
  return { resume: pending.resume };
}

/** A valid access token, refreshed if needed; null when signed out (or the refresh token expired). */
async function accessToken(): Promise<string | null> {
  const s = load();
  if (!s) return null;
  if (Date.now() < s.expiresAt) return s.accessToken;
  if (!s.refreshToken) return save(null), null;
  try {
    const next = fromReply(await post<TokenReply>("/auth/refresh", { refreshToken: s.refreshToken }), s);
    save(next);
    return next.accessToken;
  } catch (e) {
    if ((e as { status?: number }).status === 401) return save(null), null;
    throw e;
  }
}

/**
 * Saves the reflection as a Quran Foundation note on the ayah ranges ("112:1-112:4") and publishes it to
 * QuranReflect. Returns null when not signed in: the caller should call signIn() and try again on return.
 */
export async function shareReflection(body: string, ranges: string[], id: string): Promise<ShareResult | null> {
  const token = await accessToken();
  if (!token) return null;
  try {
    return await post<ShareResult>("/share", { body, ranges, publish: true, id }, token);
  } catch (e) {
    // Timed out: the Worker had it and Quran.com finishes publishing even when slow. Count it as sent, so it
    // isn't posted twice by a retry.
    if ((e as { timedOut?: boolean }).timedOut) return { noteId: null, status: "pending", published: false, postId: null };
    if ((e as { status?: number }).status === 401) {
      save(null);
      return null;
    }
    throw e;
  }
}

export function newShareId(): string {
  return randomString(18);
}

/** How a share that was still publishing ended: "pending" while unknown, "failed" if Quran.com refused it. */
export async function shareStatus(id: string): Promise<ShareResult> {
  const r = await fetch(`${QURAN_URL}/share/status?id=${encodeURIComponent(id)}`);
  if (!r.ok) throw new Error(String(r.status));
  return (await r.json()) as ShareResult;
}
