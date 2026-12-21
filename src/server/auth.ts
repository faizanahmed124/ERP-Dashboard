// Credential check + session store for the dashboard's two fixed accounts.
//
// There is no user table and no registration: the two accounts come from
// server-side environment variables (AUTH_USER_1/AUTH_PASSWORD_HASH_1 and
// AUTH_USER_2/AUTH_PASSWORD_HASH_2). Only bcrypt hashes are ever stored —
// generate them with `npm run hash-password`, which never writes the plain
// text anywhere.
//
// The same two accounts are also the only ones allowed through Frappe SSO
// (see `allowedUser`).
//
// Nothing in this file is reachable from the browser bundle; it is imported
// only by route handlers and `src/proxy.ts`, which run in Node.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import bcrypt from "bcryptjs";

export const COOKIE_NAME = "ats_sid";

/** The one message the client is ever shown for a failed sign-in. */
export const INVALID_CREDENTIALS = "Invalid username or password.";

/**
 * Server-side idle cap. The cookie itself is a browser-session cookie (no
 * Max-Age), so closing the browser already ends the session; this only stops
 * abandoned sessions living in memory forever.
 */
const IDLE_TIMEOUT_MS = 12 * 60 * 60 * 1000;

/** Brute-force throttle: attempts allowed per client address per window. */
const MAX_ATTEMPTS = 10;
/**
 * Per-account ceiling, across all addresses. Without a trusted reverse proxy
 * a client can write its own X-Forwarded-For, so the per-address limit alone
 * could be sidestepped; this one cannot. Set higher so that it is a backstop
 * rather than an easy way to lock a real user out.
 */
const MAX_ATTEMPTS_PER_ACCOUNT = 30;
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

/**
 * Compared against when the username is unknown, so a wrong username costs the
 * same time as a wrong password and the two cannot be told apart.
 */
const DECOY_HASH = bcrypt.hashSync(randomBytes(32).toString("hex"), 12);

interface Account {
  username: string;
  hash: string;
}

export interface SessionMeta {
  via?: "password" | "sso";
  ssoAt?: number;
}

interface SessionEntry extends SessionMeta {
  username: string;
  lastSeen: number;
}

/**
 * Next runs dotenv-expand over `.env`, which treats the `$2b$12$…` inside a
 * bcrypt hash as variable references and mangles it. When the value that
 * reached process.env is not hash-shaped, read the key's literal text from the
 * `.env` file instead, so hashes work exactly as `npm run hash-password`
 * prints them, no `\$` escaping needed.
 */
function literalEnv(key: string): string {
  const value = (process.env[key] ?? "").trim();
  if (!value || /^\$2[aby]\$/.test(value)) return value;
  try {
    for (const line of readFileSync(resolve(process.cwd(), ".env"), "utf8").split("\n")) {
      const trimmed = line.trim();
      if (trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq < 0 || trimmed.slice(0, eq).trim() !== key) continue;
      return trimmed.slice(eq + 1).trim().replace(/^(["'])(.*)\1$/, "$2");
    }
  } catch {
    // no .env file: the value from the environment stands
  }
  return value;
}

function readAccounts(): Map<string, Account> {
  const accounts = new Map<string, Account>();
  for (const slot of [1, 2]) {
    const username = (process.env[`AUTH_USER_${slot}`] ?? "").trim();
    const hash = literalEnv(`AUTH_PASSWORD_HASH_${slot}`);
    if (!username || !hash) continue;
    if (!/^\$2[aby]\$/.test(hash)) {
      // Never echo the value — it is a secret even when it is malformed.
      throw new Error(
        `AUTH_PASSWORD_HASH_${slot} is not a bcrypt hash. Generate it with \`npm run hash-password\`.`,
      );
    }
    accounts.set(username.toLowerCase(), { username, hash });
  }
  return accounts;
}

function createAuth() {
  const accounts = readAccounts();
  const sessions = new Map<string, SessionEntry>();
  /** client address -> { count, resetAt } */
  const attempts = new Map<string, { count: number; resetAt: number }>();

  const accountKey = (username: unknown) => `acct:${String(username ?? "").trim().toLowerCase()}`;

  function throttled(address: string, username?: unknown): boolean {
    const over = (key: string, max: number) => {
      const entry = attempts.get(key);
      return Boolean(entry && Date.now() <= entry.resetAt && entry.count >= max);
    };
    return (
      over(address, MAX_ATTEMPTS) ||
      (username !== undefined && over(accountKey(username), MAX_ATTEMPTS_PER_ACCOUNT))
    );
  }

  function recordFailure(address: string, username?: unknown): void {
    const now = Date.now();
    for (const key of username === undefined ? [address] : [address, accountKey(username)]) {
      const entry = attempts.get(key);
      if (!entry || now > entry.resetAt) {
        attempts.set(key, { count: 1, resetAt: now + ATTEMPT_WINDOW_MS });
      } else {
        entry.count += 1;
      }
    }
  }

  /**
   * Resolves to the account's display name, or null. Always runs one bcrypt
   * comparison, so timing does not reveal whether the username exists.
   */
  async function verify(username: unknown, password: unknown): Promise<string | null> {
    const key = String(username ?? "").trim().toLowerCase();
    const account = accounts.get(key) ?? null;
    const ok = await bcrypt.compare(String(password ?? ""), account ? account.hash : DECOY_HASH);
    return ok && account ? account.username : null;
  }

  /** `meta` records how the session was made, so SSO sessions can be re-checked. */
  function createSession(username: string, meta: SessionMeta = {}): string {
    const sid = randomBytes(32).toString("hex");
    sessions.set(sid, { ...meta, username, lastSeen: Date.now() });
    return sid;
  }

  /** The whole session entry (username + meta), or null. Does not refresh idle time. */
  function sessionInfo(sid: string | null): SessionEntry | null {
    if (!sid) return null;
    const entry = sessions.get(sid);
    if (!entry) return null;
    if (Date.now() - entry.lastSeen > IDLE_TIMEOUT_MS) {
      sessions.delete(sid);
      return null;
    }
    return entry;
  }

  /** The signed-in username for this request, or null. Refreshes idle time. */
  function readSession(sid: string | null): string | null {
    const entry = sessionInfo(sid);
    if (!entry) return null;
    entry.lastSeen = Date.now();
    return entry.username;
  }

  function destroySession(sid: string | null): void {
    if (sid) sessions.delete(sid);
  }

  /**
   * For Frappe SSO: the configured account name if this Frappe user is one of
   * the two allowed accounts, otherwise null. No password involved — Frappe
   * has already authenticated the user.
   */
  function allowedUser(name: unknown): string | null {
    const account = accounts.get(String(name ?? "").trim().toLowerCase());
    return account ? account.username : null;
  }

  /** Ends every dashboard session of this user (used on Frappe logout). */
  function destroySessionsFor(username: string): number {
    const key = String(username ?? "").trim().toLowerCase();
    let count = 0;
    for (const [sid, entry] of sessions) {
      if (entry.username.toLowerCase() === key) {
        sessions.delete(sid);
        count += 1;
      }
    }
    return count;
  }

  return {
    configured: () => accounts.size > 0,
    throttled,
    recordFailure,
    clearFailures: (address: string) => attempts.delete(address),
    verify,
    createSession,
    readSession,
    sessionInfo,
    destroySession,
    allowedUser,
    destroySessionsFor,
  };
}

export type Auth = ReturnType<typeof createAuth>;

// The session store lives in memory, and Next may evaluate this module more
// than once (the proxy and each route handler are bundled separately, and dev
// reloads them on edit). Pinning it to globalThis keeps one store per process,
// so a session created by /api/auth/login is the one the proxy later sees.
const globalForAuth = globalThis as typeof globalThis & { __atsAuth?: Auth };

// Created on first use, not at import, so `next build` does not need the
// secrets and a malformed hash fails the request that needs it.
export const auth: Auth = new Proxy({} as Auth, {
  get: (_, prop) => (globalForAuth.__atsAuth ??= createAuth())[prop as keyof Auth],
});

/** Reads one cookie out of a raw `Cookie:` header. */
export function readCookie(header: string | null | undefined, name: string): string | null {
  for (const part of String(header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== name) continue;
    return decodeURIComponent(part.slice(eq + 1).trim());
  }
  return null;
}

/**
 * A browser-session cookie: HttpOnly so script cannot read it, SameSite=Lax so
 * it is not sent on cross-site requests, and no Max-Age so it dies with the
 * browser. `secure` must stay off while the dashboard is served over plain
 * HTTP on the LAN — a Secure cookie is simply dropped there, which would make
 * sign-in appear to succeed and then fail.
 */
export function sessionCookie(sid: string): string {
  const flags = ["Path=/", "HttpOnly", "SameSite=Lax"];
  if (config().secure) flags.push("Secure");
  return `${COOKIE_NAME}=${sid}; ${flags.join("; ")}`;
}

export function clearedCookie(): string {
  const flags = ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (config().secure) flags.push("Secure");
  return `${COOKIE_NAME}=; ${flags.join("; ")}`;
}

/** Deployment settings, read from the environment Next loads from `.env`. */
export function config() {
  const env = process.env;
  const frappeBaseUrl = (env.FRAPPE_API_BASE_URL ?? "").replace(/\/+$/, "");
  const frappeBrowserUrl = (env.FRAPPE_BROWSER_URL ?? frappeBaseUrl).replace(/\/+$/, "");
  const oauthClientId = env.OAUTH_CLIENT_ID ?? "";
  const oauthClientSecret = env.OAUTH_CLIENT_SECRET ?? "";
  const oauthRedirectUri = env.OAUTH_REDIRECT_URI ?? "";
  return {
    frappeBaseUrl,
    apiKey: env.FRAPPE_API_KEY ?? "",
    apiSecret: env.FRAPPE_API_SECRET ?? "",
    secure: String(env.AUTH_COOKIE_SECURE ?? "").toLowerCase() === "true",
    // FRAPPE_BROWSER_URL is the address the user's browser uses for Frappe;
    // FRAPPE_API_BASE_URL is what this server uses.
    frappeBrowserUrl,
    oauthClientId,
    oauthClientSecret,
    oauthRedirectUri,
    ssoHookSecret: env.SSO_HOOK_SECRET ?? "",
    ssoConfigured: Boolean(oauthClientId && oauthClientSecret && oauthRedirectUri && frappeBrowserUrl),
    /** Frappe role a user must have to open the dashboard. */
    dashboardRole: (env.DASHBOARD_ROLE ?? "Dashboard Viewer").trim(),
  };
}
