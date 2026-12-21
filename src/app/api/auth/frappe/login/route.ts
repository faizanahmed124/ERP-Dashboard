// Starts Frappe SSO: sends the browser to Frappe's OAuth2 authorize endpoint.

import { randomBytes } from "node:crypto";
import { config } from "@/server/auth";
import { SSO_NEXT_COOKIE, SSO_STATE_COOKIE, htmlPage, isLoopbackHost, redirect, safeNext } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function ssoCookie(name: string, value: string, maxAge: number): string {
  const flags = ["Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAge}`];
  if (config().secure) flags.push("Secure");
  return `${name}=${value}; ${flags.join("; ")}`;
}

export function GET(req: Request) {
  const { ssoConfigured, oauthRedirectUri, oauthClientId, frappeBrowserUrl } = config();
  if (!ssoConfigured) {
    return htmlPage(
      503,
      "SSO configure nahi hai",
      "OAUTH_CLIENT_ID, OAUTH_CLIENT_SECRET aur OAUTH_REDIRECT_URI .env mein set karein, phir restart karein.",
    );
  }

  const url = new URL(req.url);
  const host = req.headers.get("host");

  // If the user reached us on a different address than the callback uses,
  // move them there first — otherwise the state cookie is set on one host
  // and looked for on another, and the callback fails.
  const callback = new URL(oauthRedirectUri);
  if (isLoopbackHost(host)) return redirect("/?manual=1");
  if (host && host !== callback.host) {
    return redirect(`${callback.origin}${url.pathname}${url.search}`);
  }

  const next = safeNext(url.searchParams.get("next"));
  const state = randomBytes(16).toString("hex");
  const params = new URLSearchParams({
    client_id: oauthClientId,
    response_type: "code",
    scope: "all openid",
    redirect_uri: oauthRedirectUri,
    state,
  });
  return redirect(`${frappeBrowserUrl}/api/method/frappe.integrations.oauth2.authorize?${params}`, [
    ssoCookie(SSO_STATE_COOKIE, state, 600),
    ssoCookie(SSO_NEXT_COOKIE, encodeURIComponent(next), 600),
  ]);
}
