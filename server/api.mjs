// The server-side half of the dashboard: sign-in (password or Frappe SSO),
// sign-out, and the gated relay to Frappe.
//
// It is mounted two ways, and behaves identically in both:
//   • development — as Vite middleware on :5173 (see `vite.config.ts`)
//   • production  — by `server/index.mjs`, which also serves `dist/`
//
// Why the relay exists: the browser used to call Frappe directly with the API
// key and secret compiled into the bundle, so anyone who opened the page could
// read the token out of the JavaScript and query the HR data without signing
// in at all. The token now lives only here. The browser sends nothing but its
// session cookie, and a request without a valid session never reaches Frappe.
//
// This relay only forwards; it never changes anything on the Frappe server.
// Writes are refused outright (see ALLOWED_METHODS) — the dashboard is
// read-only, so the relay is too.
//
// Frappe SSO: /api/auth/frappe/login sends the browser to Frappe's OAuth2
// authorize endpoint. If the user is already signed in to Frappe (and the
// OAuth Client has "Skip Authorization"), Frappe returns straight to
// /api/auth/frappe/callback, which checks the user against AUTH_USER_1 /
// AUTH_USER_2 and creates the same `ats_sid` session the password login does.
//
// Frappe logout: a Server Script on Activity Log (operation = Logout) POSTs to
// /api/auth/frappe/logout-hook with SSO_HOOK_SECRET, and every dashboard
// session of that user is ended.

import { Readable, pipeline } from "node:stream";
import { randomBytes, timingSafeEqual } from "node:crypto";
import {
  COOKIE_NAME,
  INVALID_CREDENTIALS,
  clearedCookie,
  createAuth,
  readCookie,
  sessionCookie,
} from "./auth.mjs";

/** The dashboard only ever reads. Anything else is rejected before dialling out. */
const ALLOWED_METHODS = new Set(["GET", "HEAD"]);

const MAX_LOGIN_BODY_BYTES = 4 * 1024;

/** How long to wait for Frappe to START answering. The body may take longer. */
const RELAY_HEADERS_TIMEOUT_MS = 60_000;

const SSO_STATE_COOKIE = "ats_sso_state";
const SSO_NEXT_COOKIE = "ats_sso_next";

/**
 * An SSO session is trusted for this long after Frappe last confirmed it.
 * After that, the next full page load (open, reload, new tab) goes back
 * through Frappe, so whoever is signed in to Frappe *now* is who the
 * dashboard sees, and their role is checked again. Client-side navigation
 * inside the app is not affected.
 */
const SSO_RECHECK_MS = 30 * 1000;

/** Only a path inside this app, never another site or the API. */
function safeNext(value) {
  const v = String(value ?? "");
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/api/")) return "/";
  return v;
}

function send(res, status, payload, headers = {}) {
  if (res.headersSent || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_LOGIN_BODY_BYTES) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function clientAddress(req) {
  return req.socket?.remoteAddress ?? "unknown";
}

function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

function redirect(res, location, headers = {}) {
  res.writeHead(302, { Location: location, "Cache-Control": "no-store", ...headers });
  res.end();
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

export function createApiMiddleware(env) {
  const auth = createAuth(env);

  const frappeBaseUrl = (env.FRAPPE_API_BASE_URL ?? env.VITE_API_BASE_URL ?? "").replace(/\/+$/, "");
  const apiKey = env.FRAPPE_API_KEY ?? env.VITE_FRAPPE_API_KEY ?? "";
  const apiSecret = env.FRAPPE_API_SECRET ?? env.VITE_FRAPPE_API_SECRET ?? "";
  const secure = String(env.AUTH_COOKIE_SECURE ?? "").toLowerCase() === "true";

  // Frappe SSO settings. FRAPPE_BROWSER_URL is the address the user's browser
  // uses for Frappe; FRAPPE_API_BASE_URL is what this server uses.
  const frappeBrowserUrl = (env.FRAPPE_BROWSER_URL ?? frappeBaseUrl).replace(/\/+$/, "");
  const oauthClientId = env.OAUTH_CLIENT_ID ?? "";
  const oauthClientSecret = env.OAUTH_CLIENT_SECRET ?? "";
  const oauthRedirectUri = env.OAUTH_REDIRECT_URI ?? "";
  const ssoHookSecret = env.SSO_HOOK_SECRET ?? "";
  const ssoConfigured = Boolean(oauthClientId && oauthClientSecret && oauthRedirectUri && frappeBrowserUrl);

  /** Frappe role a user must have to open the dashboard. */
  const dashboardRole = (env.DASHBOARD_ROLE ?? "Dashboard Viewer").trim();

  function currentUser(req) {
    return auth.readSession(readCookie(req.headers.cookie, COOKIE_NAME));
  }

  /**
   * Role names of a Frappe user, read with the server-held API token.
   * Returns null if Frappe could not be asked (the caller then refuses entry).
   */
  async function frappeUserRoles(user) {
    if (!frappeBaseUrl || !apiKey || !apiSecret) return null;
    try {
      const r = await fetch(`${frappeBaseUrl}/api/resource/User/${encodeURIComponent(user)}`, {
        headers: { Authorization: `token ${apiKey}:${apiSecret}`, Accept: "application/json" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!r.ok) {
        console.error(`[sso] role lookup for ${user} failed: HTTP ${r.status}`);
        return null;
      }
      const doc = (await r.json().catch(() => ({})))?.data ?? {};
      return Array.isArray(doc.roles) ? doc.roles.map((row) => String(row.role)) : [];
    } catch (err) {
      console.error(`[sso] role lookup for ${user} failed —`, err?.message ?? err);
      return null;
    }
  }

  /**
   * Email and full name of a Frappe user, for the "Logged in as" line.
   * Looked up once with the server-held token and cached; a failed lookup is
   * not cached, so it is retried on the next call.
   */
  const profileCache = new Map();
  async function frappeProfile(user) {
    if (profileCache.has(user)) return profileCache.get(user);
    const fallback = { email: user.includes("@") ? user : "", fullName: "" };
    if (!frappeBaseUrl || !apiKey || !apiSecret) return fallback;
    try {
      const r = await fetch(`${frappeBaseUrl}/api/resource/User/${encodeURIComponent(user)}`, {
        headers: { Authorization: `token ${apiKey}:${apiSecret}`, Accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!r.ok) return fallback;
      const doc = (await r.json().catch(() => ({})))?.data ?? {};
      const profile = { email: doc.email || fallback.email, fullName: doc.full_name || "" };
      profileCache.set(user, profile);
      return profile;
    } catch {
      return fallback;
    }
  }

  async function handleLogin(req, res) {
    const address = clientAddress(req);
    if (auth.throttled(address)) {
      // Deliberately the same wording as a wrong password: a throttle message
      // would tell an attacker their guesses are being counted.
      send(res, 429, { error: INVALID_CREDENTIALS });
      return;
    }

    let credentials;
    try {
      credentials = JSON.parse(await readBody(req));
    } catch {
      send(res, 400, { error: INVALID_CREDENTIALS });
      return;
    }

    const username = credentials?.username;
    const password = credentials?.password;
    if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
      send(res, 400, { error: INVALID_CREDENTIALS });
      return;
    }

    const resolved = await auth.verify(username, password);
    if (!resolved) {
      auth.recordFailure(address);
      send(res, 401, { error: INVALID_CREDENTIALS });
      return;
    }

    auth.clearFailures(address);
    const sid = auth.createSession(resolved, { via: "password" });
    send(res, 200, { user: resolved }, { "Set-Cookie": sessionCookie(sid, { secure }) });
  }

  function handleLogout(req, res) {
    auth.destroySession(readCookie(req.headers.cookie, COOKIE_NAME));
    send(res, 200, { ok: true }, { "Set-Cookie": clearedCookie({ secure }) });
  }

  // ---------------- Frappe SSO ----------------

  function stateCookie(value, maxAge) {
    const flags = ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
    if (secure) flags.push("Secure");
    return `${SSO_STATE_COOKIE}=${value}; ${flags.join("; ")}`;
  }

  function nextCookie(value, maxAge) {
    const flags = ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
    if (secure) flags.push("Secure");
    return `${SSO_NEXT_COOKIE}=${encodeURIComponent(value)}; ${flags.join("; ")}`;
  }

  function htmlPage(res, status, title, bodyHtml, setCookie) {
    const headers = { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" };
    if (setCookie) headers["Set-Cookie"] = setCookie;
    res.writeHead(status, headers);
    res.end(`<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<body style="font-family:system-ui,sans-serif;padding:48px;max-width:560px">
<h2>${escapeHtml(title)}</h2><p>${bodyHtml}</p>
<p><a href="${escapeHtml(frappeBrowserUrl)}/app">Get Back to ATS HRMS</a></p></body>`);
  }

  function isLoopbackHost(hostHeader) {
    const h = String(hostHeader ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
    return h === "localhost" || h === "127.0.0.1" || h === "::1";
  }

  function handleSsoStart(req, res) {
    if (!ssoConfigured) {
      return htmlPage(
        res,
        503,
        "SSO configure nahi hai",
        "OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET aur OAUTH_REDIRECT_URI .env mein set karein, phir restart karein.",
      );
    }

    // If the user reached us on a different address than the callback uses,
    // move them there first — otherwise the state cookie is set on one host
    // and looked for on another, and the callback fails.
    const callback = new URL(oauthRedirectUri);
    if (isLoopbackHost(req.headers.host)) return redirect(res, "/?manual=1");
    if (req.headers.host && req.headers.host !== callback.host) {
      return redirect(res, `${callback.origin}${req.url}`);
    }

    const next = safeNext(new URL(req.url ?? "/", "http://localhost").searchParams.get("next"));
    const state = randomBytes(16).toString("hex");
    const params = new URLSearchParams({
      client_id: oauthClientId,
      response_type: "code",
      scope: "all openid",
      redirect_uri: oauthRedirectUri,
      state,
    });
    redirect(res, `${frappeBrowserUrl}/api/method/frappe.integrations.oauth2.authorize?${params}`, {
      "Set-Cookie": [stateCookie(state, 600), nextCookie(next, 600)],
    });
  }

  async function handleSsoCallback(req, res) {
    const query = new URL(req.url ?? "/", "http://localhost").searchParams;
    const next = safeNext(readCookie(req.headers.cookie, SSO_NEXT_COOKIE));
    const oldSid = readCookie(req.headers.cookie, COOKIE_NAME);
    const clearState = [stateCookie("", 0), nextCookie("", 0)];
    // Used when entry is refused: the browser's previous dashboard session
    // (possibly a different user's) must not survive a failed re-check.
    const refuse = () => {
      auth.destroySession(oldSid);
      return [...clearState, clearedCookie({ secure })];
    };

    const error = query.get("error");
    if (error) return htmlPage(res, 401, "Login cancel ho gaya", escapeHtml(error), clearState);

    const code = query.get("code");
    const state = query.get("state");
    const savedState = readCookie(req.headers.cookie, SSO_STATE_COOKIE);
    if (!code || !state || state !== savedState) {
      return htmlPage(
        res,
        400,
        "Login dobara karein",
        'Session expire ho gaya. <a href="/api/auth/frappe/login">Dobara try karein</a>',
        clearState,
      );
    }

    // 1) code -> access token. Server-to-server, so the client secret never
    //    reaches the browser.
    let accessToken = "";
    try {
      const tokenRes = await fetch(`${frappeBaseUrl}/api/method/frappe.integrations.oauth2.get_token`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: oauthRedirectUri,
          client_id: oauthClientId,
          client_secret: oauthClientSecret,
        }),
        signal: AbortSignal.timeout(30_000),
      });
      const data = await tokenRes.json().catch(() => ({}));
      accessToken = data?.access_token ?? "";
      if (!accessToken) {
        console.error("[sso] token exchange failed:", tokenRes.status, data?.error ?? data?.exc_type ?? "");
      }
    } catch (err) {
      console.error("[sso] token request failed —", err?.message ?? err);
    }
    if (!accessToken) {
      return htmlPage(
        res,
        502,
        "Login fail",
        "Frappe se token nahi mila. Client ID, Client Secret aur Redirect URI check karein.",
        clearState,
      );
    }

    // 2) Which Frappe user is this?
    let frappeUser = "";
    try {
      const meRes = await fetch(`${frappeBaseUrl}/api/method/frappe.auth.get_logged_user`, {
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
        signal: AbortSignal.timeout(30_000),
      });
      const me = await meRes.json().catch(() => ({}));
      frappeUser = String(me?.message ?? "").trim();
    } catch (err) {
      console.error("[sso] user lookup failed —", err?.message ?? err);
    }

    if (!frappeUser || frappeUser === "Guest") {
      console.warn("[sso] denied: Frappe did not return a signed-in user");
      return htmlPage(res, 401, "Login fail", "Frappe ne user nahi bataya. Dobara login karein.", refuse());
    }

    // 3) Only users with the dashboard role in Frappe get in.
    const roles = await frappeUserRoles(frappeUser);
    if (roles === null) {
      return htmlPage(
        res,
        502,
        "Permission check nahi ho saka",
        "Frappe se user ke roles nahi mil sake. FRAPPE_API_KEY wale user ke paas User doctype parhne ki permission honi chahiye.",
        refuse(),
      );
    }
    if (!roles.includes(dashboardRole)) {
      console.warn(`[sso] denied: ${frappeUser} (no "${dashboardRole}" role)`);
      return htmlPage(
        res,
        403,
        "You Dont Have Any Permission to Access External Dashboard",
        `User <b>${escapeHtml(frappeUser)}</b> have no <b>${escapeHtml(dashboardRole)}</b> role assigned.`,
        refuse(),
      );
    }

    // 4) Replace whatever session this browser had with one for this user.
    auth.destroySession(oldSid);
    const sid = auth.createSession(frappeUser, { via: "sso", ssoAt: Date.now() });
    console.log(`[sso] signed in: ${frappeUser}`);
    redirect(res, next, { "Set-Cookie": [...clearState, sessionCookie(sid, { secure })] });
  }

  /** Called by the Frappe server (Server Script) when a user logs out of Frappe. */
  async function handleFrappeLogoutHook(req, res) {
    if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
    if (!ssoHookSecret || !safeEqual(req.headers["x-hook-secret"], ssoHookSecret)) {
      return send(res, 403, { error: "Forbidden." });
    }

    let body;
    try {
      body = JSON.parse(await readBody(req));
    } catch {
      return send(res, 400, { error: "Bad request." });
    }

    const username = String(body?.user ?? "").trim();
    const ended = username ? auth.destroySessionsFor(username) : 0;
    if (ended) console.log(`[sso] Frappe logout: ${username}, ${ended} session(s) ended`);
    send(res, 200, { ok: true, ended });
  }

  // ---------------- /Frappe SSO ----------------

  /**
   * Relays one read to Frappe with the server-held token attached. The caller
   * has already been checked; this never runs for an anonymous request.
   */
  async function relayToFrappe(req, res, user) {
    if (!ALLOWED_METHODS.has(req.method)) {
      send(res, 405, { error: "Read-only." });
      return;
    }
    if (!frappeBaseUrl || !apiKey || !apiSecret) {
      send(res, 503, {
        error: "The dashboard server is missing its Frappe credentials.",
        hint: "Set FRAPPE_API_BASE_URL, FRAPPE_API_KEY and FRAPPE_API_SECRET in .env, then restart.",
      });
      return;
    }

    const target = frappeBaseUrl + req.url.replace(/^\/frappe-api/, "");

    // The timeout covers only the wait for Frappe's response headers. Once the
    // body starts streaming it is not cut off mid-way (that used to crash the
    // whole server). If the browser goes away, the upstream request is dropped.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error("timeout")), RELAY_HEADERS_TIMEOUT_MS);
    res.on("close", () => {
      if (!res.writableFinished) controller.abort(new Error("client closed"));
    });

    let upstream;
    try {
      upstream = await fetch(target, {
        method: req.method,
        headers: {
          // The same token the browser used to carry. It stops here now.
          Authorization: `token ${apiKey}:${apiSecret}`,
          Accept: req.headers.accept ?? "application/json",
        },
        signal: controller.signal,
      });
    } catch (err) {
      // The username is safe to log; nothing secret is.
      if (!res.destroyed) {
        console.error(`[relay] ${user}: ${req.method} failed —`, err?.message ?? err);
      }
      send(res, 502, {
        error: "Could not reach the Frappe server.",
        hint: "Check FRAPPE_API_BASE_URL in .env and that the Frappe site is up.",
      });
      return;
    } finally {
      clearTimeout(timer);
    }

    if (res.destroyed) return;

    const headers = { "Cache-Control": "no-store" };
    for (const name of ["content-type", "content-length", "content-disposition"]) {
      const value = upstream.headers.get(name);
      if (value) headers[name] = value;
    }
    res.writeHead(upstream.status, headers);
    if (!upstream.body) {
      res.end();
      return;
    }

    // Streamed rather than buffered, because employee photos come through here.
    // pipeline() handles errors on either side, so a broken stream can never
    // take the server down.
    pipeline(Readable.fromWeb(upstream.body), res, (err) => {
      if (err && err.code !== "ERR_STREAM_PREMATURE_CLOSE" && err.name !== "AbortError") {
        console.error(`[relay] ${user}: stream error —`, err?.message ?? err);
      }
    });
  }

  /**
   * Connect-style middleware. Returns without touching `res` for any path it
   * does not own, so Vite (dev) or the static handler (production) takes over.
   */
  /** A full page load of the app itself (not an asset, not an API call). */
  function isPageLoad(req, path) {
    if (req.method !== "GET") return false;
    if (path.startsWith("/api/") || path.startsWith("/frappe-api/")) return false;
    if (path.startsWith("/@") || path.startsWith("/src/") || path.startsWith("/node_modules/")) return false;
    if (/\.[a-z0-9]+$/i.test(path) && !path.endsWith(".html")) return false;
    const dest = req.headers["sec-fetch-dest"];
    if (dest) return dest === "document";
    return String(req.headers.accept ?? "").includes("text/html");
  }

  /**
   * Every page load goes through Frappe unless this browser's SSO session was
   * confirmed in the last SSO_RECHECK_MS. Password sessions and ?manual=1
   * (the backup sign-in form) are left alone.
   */
  function pageGate(req, res) {
    if (!ssoConfigured) return false;
    // Developer machine on localhost: SSO's callback is registered for the
    // hosted address only, so bouncing there would hit a dead end. Use the
    // normal password sign-in. The hosted address is never "localhost".
    if (isLoopbackHost(req.headers.host)) return false;
    if (new URL(req.url ?? "/", "http://localhost").searchParams.has("manual")) return false;
    const info = auth.sessionInfo(readCookie(req.headers.cookie, COOKIE_NAME));
    if (info?.via === "password") return false;
    if (info?.via === "sso" && Date.now() - info.ssoAt < SSO_RECHECK_MS) return false;
    // Keep "/" unencoded: the hosted address answers a plain 404 to any URL
    // containing %2F before it reaches this server. "/" is legal in a query.
    const nextParam = encodeURIComponent(req.url ?? "/").replace(/%2F/gi, "/");
    redirect(res, `/api/auth/frappe/login?next=${nextParam}`);
    return true;
  }

  return async function apiMiddleware(req, res, next) {
    const path = (req.url ?? "").split("?")[0];

    try {
      if (isPageLoad(req, path) && pageGate(req, res)) return;

      if (path === "/api/auth/login") {
        if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
        if (!auth.configured()) {
          return send(res, 503, {
            error: "No accounts are configured on the server.",
            hint: "Set AUTH_USER_1 / AUTH_PASSWORD_HASH_1 in .env (see .env.example), then restart.",
          });
        }
        return await handleLogin(req, res);
      }

      if (path === "/api/auth/logout") {
        if (req.method !== "POST") return send(res, 405, { error: "Method not allowed." });
        return handleLogout(req, res);
      }

      if (path === "/api/auth/frappe/login") {
        return handleSsoStart(req, res);
      }

      if (path === "/api/auth/frappe/callback") {
        return await handleSsoCallback(req, res);
      }

      if (path === "/api/auth/frappe/logout-hook") {
        return await handleFrappeLogoutHook(req, res);
      }

      if (path === "/api/auth/me") {
        const user = currentUser(req);
        if (!user) return send(res, 401, { error: "Not authenticated." });
        const profile = await frappeProfile(user);
        return send(res, 200, { user, email: profile.email, fullName: profile.fullName });
      }

      if (path.startsWith("/frappe-api/")) {
        const user = currentUser(req);
        if (!user) return send(res, 401, { error: "Not authenticated." });
        return await relayToFrappe(req, res, user);
      }
    } catch (err) {
      console.error("[api] unhandled error:", err?.message ?? err);
      send(res, 500, { error: "Server error." });
      return;
    }

    next();
  };
}