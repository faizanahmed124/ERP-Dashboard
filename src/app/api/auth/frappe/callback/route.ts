// Frappe SSO return leg: exchanges the code for a token, finds out which
// Frappe user it is, checks their role, and starts the same `ats_sid` session
// the password sign-in does.

import { COOKIE_NAME, auth, clearedCookie, config, readCookie, sessionCookie } from "@/server/auth";
import { frappeUserRoles } from "@/server/frappe";
import { SSO_NEXT_COOKIE, SSO_STATE_COOKIE, escapeHtml, htmlPage, redirect, safeNext } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function expired(name: string): string {
  const flags = ["Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (config().secure) flags.push("Secure");
  return `${name}=; ${flags.join("; ")}`;
}

export async function GET(req: Request) {
  const { frappeBaseUrl, oauthRedirectUri, oauthClientId, oauthClientSecret, dashboardRole } = config();
  const cookieHeader = req.headers.get("cookie");
  const query = new URL(req.url).searchParams;
  const next = safeNext(readCookie(cookieHeader, SSO_NEXT_COOKIE));
  const oldSid = readCookie(cookieHeader, COOKIE_NAME);
  const clearState = [expired(SSO_STATE_COOKIE), expired(SSO_NEXT_COOKIE)];
  // Used when entry is refused: the browser's previous dashboard session
  // (possibly a different user's) must not survive a failed re-check.
  const refuse = () => {
    auth.destroySession(oldSid);
    return [...clearState, clearedCookie()];
  };

  const error = query.get("error");
  if (error) return htmlPage(401, "Login cancel ho gaya", escapeHtml(error), clearState);

  const code = query.get("code");
  const state = query.get("state");
  const savedState = readCookie(cookieHeader, SSO_STATE_COOKIE);
  if (!code || !state || state !== savedState) {
    return htmlPage(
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
      cache: "no-store",
    });
    const data = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: string;
      exc_type?: string;
    };
    accessToken = data?.access_token ?? "";
    if (!accessToken) {
      console.error("[sso] token exchange failed:", tokenRes.status, data?.error ?? data?.exc_type ?? "");
    }
  } catch (err) {
    console.error("[sso] token request failed —", (err as Error)?.message ?? err);
  }
  if (!accessToken) {
    return htmlPage(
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
      cache: "no-store",
    });
    const me = (await meRes.json().catch(() => ({}))) as { message?: unknown };
    frappeUser = String(me?.message ?? "").trim();
  } catch (err) {
    console.error("[sso] user lookup failed —", (err as Error)?.message ?? err);
  }

  if (!frappeUser || frappeUser === "Guest") {
    console.warn("[sso] denied: Frappe did not return a signed-in user");
    return htmlPage(401, "Login fail", "Frappe ne user nahi bataya. Dobara login karein.", refuse());
  }

  // 3) Only users with the dashboard role in Frappe get in.
  const roles = await frappeUserRoles(frappeUser);
  if (roles === null) {
    return htmlPage(
      502,
      "Permission check nahi ho saka",
      "Frappe se user ke roles nahi mil sake. FRAPPE_API_KEY wale user ke paas User doctype parhne ki permission honi chahiye.",
      refuse(),
    );
  }
  if (!roles.includes(dashboardRole)) {
    console.warn(`[sso] denied: ${frappeUser} (no "${dashboardRole}" role)`);
    return htmlPage(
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
  return redirect(next, [...clearState, sessionCookie(sid)]);
}
