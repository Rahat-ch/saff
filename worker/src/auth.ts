// Quran ID sign-in for the Saff app, and sharing a reflection as a Quran Foundation note (optionally on QuranReflect).
//
// Production redirect URIs must be public HTTPS, so Quran ID returns to this Worker, which hands the one-time code on
// to the app (saff://auth). The app holds the PKCE verifier, so the code is useless to anyone else; the Worker holds
// the client secret, so the app never does. Tokens go back to the app, which keeps them in the iOS Keychain.
//
// GET  /auth/start?code_challenge=&state=&nonce=  ->  302 to Quran ID's sign-in page
// GET  /auth/callback?code=&state=                ->  302 to saff://auth?code=&state=
//      (or to the web app, https://trysaff.com/app/, when the state starts with "web_": the website made it)
// POST /auth/token    { code, code_verifier }     ->  { accessToken, refreshToken, expiresIn, name }
// POST /auth/refresh  { refreshToken }            ->  same shape
// POST /share  Authorization: Bearer <access>  { body, ranges, publish }  ->  { noteId, published, postId?, status }

const HOSTS = {
  production: {
    authorize: "https://oauth2.quran.com/oauth2/auth",
    token: "https://oauth2.quran.foundation/oauth2/token",
    api: "https://apis.quran.foundation",
  },
  prelive: {
    authorize: "https://prelive-oauth2.quran.com/oauth2/auth",
    token: "https://prelive-oauth2.quran.foundation/oauth2/token",
    api: "https://apis-prelive.quran.foundation",
  },
} as const;

export const AUTH_SCOPE = "openid offline_access profile note";
export const APP_REDIRECT = "saff://auth";
/** Where sign-ins started by the web app return. A fixed address, never taken from the request. */
export const WEB_REDIRECT = "https://trysaff.com/app/";
/** The web app starts its state with this, so the callback knows to send the answer back to the website. */
export const WEB_STATE_PREFIX = "web_";
/** Quran Foundation's limits for a note body. */
export const MIN_NOTE = 6;
export const MAX_NOTE = 10_000;
const RANGE = /^(\d+):(\d+)-(\d+):(\d+)$/;

export class AuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type Fetch = typeof fetch;

export interface AuthConfig {
  clientId: string;
  clientSecret: string;
  env?: string;
  /** This Worker's origin, e.g. https://saff-quran.example.workers.dev */
  origin: string;
  fetch?: Fetch;
}

export interface Session {
  accessToken: string;
  refreshToken: string | null;
  expiresIn: number;
  name: string | null;
}

/** The display name in an ID token (not verified: used only to show "Signed in as …"). */
export function nameFromIdToken(idToken: string | undefined): string | null {
  if (!idToken) return null;
  try {
    const part = idToken.split(".")[1]!.replace(/-/g, "+").replace(/_/g, "/");
    const json = JSON.parse(decodeURIComponent(escape(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "=")))));
    const full = [json.given_name, json.family_name].filter(Boolean).join(" ");
    return json.name || full || json.preferred_username || json.nickname || null;
  } catch {
    return null;
  }
}

/** "112:1-112:4" for ayahs 1-4 of surah 112: the range format notes use. */
export function noteRange(surah: number, from: number, to: number): string {
  return `${surah}:${from}-${surah}:${to}`;
}

const param = (v: string | null, re: RegExp) => (v !== null && re.test(v) ? v : null);

export class QuranId {
  readonly env: keyof typeof HOSTS;
  private readonly cfg: AuthConfig;
  private readonly fetch: Fetch;

  constructor(cfg: AuthConfig) {
    this.cfg = cfg;
    this.env = cfg.env === "production" ? "production" : "prelive";
    this.fetch = cfg.fetch ?? ((input, init) => fetch(input, init));
  }

  get redirectUri(): string {
    return `${this.cfg.origin}/auth/callback`;
  }

  /** Quran ID's sign-in page for this app, with the app's PKCE challenge, state and nonce. */
  authorizeUrl(q: URLSearchParams): string {
    const challenge = param(q.get("code_challenge"), /^[A-Za-z0-9_-]{43,128}$/);
    const state = param(q.get("state"), /^[A-Za-z0-9_-]{16,128}$/);
    const nonce = param(q.get("nonce"), /^[A-Za-z0-9_-]{16,128}$/);
    if (!challenge || !state || !nonce) throw new AuthError(400, "code_challenge, state and nonce are required");
    const p = new URLSearchParams({
      response_type: "code",
      client_id: this.cfg.clientId,
      redirect_uri: this.redirectUri,
      scope: AUTH_SCOPE,
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    return `${HOSTS[this.env].authorize}?${p}`;
  }

  /** Where Quran ID's answer goes: on to the app (or the web app), code (or error) and state untouched. */
  appRedirect(q: URLSearchParams): string {
    const out = new URLSearchParams();
    for (const k of ["code", "state", "error", "error_description"]) {
      const v = q.get(k);
      if (v !== null) out.set(k, v.slice(0, 2000));
    }
    const web = q.get("state")?.startsWith(WEB_STATE_PREFIX);
    return `${web ? WEB_REDIRECT : APP_REDIRECT}?${out}`;
  }

  private async tokenRequest(body: Record<string, string>): Promise<Session> {
    const res = await this.fetch(HOSTS[this.env].token, {
      method: "POST",
      headers: {
        Authorization: `Basic ${btoa(`${this.cfg.clientId}:${this.cfg.clientSecret}`)}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams(body),
    });
    const j = (await res.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      id_token?: string;
      error?: string;
      error_description?: string;
    };
    if (!res.ok || !j.access_token) {
      throw new AuthError(res.status === 400 || res.status === 401 ? 401 : 502, `Quran ID: ${j.error ?? res.status} ${j.error_description ?? ""}`.trim());
    }
    return { accessToken: j.access_token, refreshToken: j.refresh_token ?? null, expiresIn: j.expires_in ?? 3600, name: nameFromIdToken(j.id_token) };
  }

  async exchange(code: unknown, verifier: unknown): Promise<Session> {
    if (typeof code !== "string" || !code || typeof verifier !== "string" || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
      throw new AuthError(400, "code and code_verifier are required");
    }
    return this.tokenRequest({ grant_type: "authorization_code", code, redirect_uri: this.redirectUri, code_verifier: verifier });
  }

  async refresh(refreshToken: unknown): Promise<Session> {
    if (typeof refreshToken !== "string" || !refreshToken) throw new AuthError(400, "refreshToken is required");
    return this.tokenRequest({ grant_type: "refresh_token", refresh_token: refreshToken });
  }

  /**
   * Saves the user's reflection as a note on the recited ayahs, and with `publish` also on QuranReflect
   * (`saveToQR`). Never retried: a 200 can be a partial save, so the publication status is passed back as is.
   */
  async share(accessToken: string, input: { body?: unknown; ranges?: unknown; publish?: unknown }) {
    const body = typeof input.body === "string" ? input.body.trim() : "";
    if (body.length < MIN_NOTE || body.length > MAX_NOTE) throw new AuthError(400, `The reflection must be ${MIN_NOTE} to ${MAX_NOTE} characters`);
    const ranges = Array.isArray(input.ranges) ? input.ranges.filter((r): r is string => typeof r === "string" && RANGE.test(r)) : [];
    if (ranges.length === 0 || ranges.length > 20) throw new AuthError(400, "ranges must be 1-20 ayah ranges like 112:1-112:4");
    const res = await this.fetch(`${HOSTS[this.env].api}/auth/v1/notes`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "x-auth-token": accessToken,
        "x-client-id": this.cfg.clientId,
      },
      body: JSON.stringify({ body, ranges, saveToQR: input.publish === true }),
    });
    const j = (await res.json().catch(() => ({}))) as {
      data?: { id?: string | number; publication?: { status?: string; stage?: string; postId?: string | number } };
      message?: string;
    };
    if (!res.ok || !j.data?.id) {
      throw new AuthError(res.status === 401 ? 401 : res.status === 422 || res.status === 400 ? 400 : 502, `Notes: ${res.status} ${j.message ?? ""}`.trim());
    }
    const pub = j.data.publication;
    return {
      noteId: String(j.data.id),
      status: pub?.status ?? "not_requested",
      published: pub?.status === "published",
      postId: pub?.postId !== undefined ? String(pub.postId) : null,
    };
  }
}
