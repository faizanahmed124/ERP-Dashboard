// Page gate (Next's former "middleware"). Runs before every page load.
//
// With Frappe SSO configured, a full page load (open, reload, new tab) goes
// through Frappe unless this browser's SSO session was confirmed in the last
// SSO_RECHECK_MS, so whoever is signed in to Frappe *now* is who the dashboard
// sees, and their role is checked again. Password sessions and ?manual=1 (the
// backup sign-in form) are left alone. Client-side navigation inside the app
// is not a page load and is not affected.

import { NextResponse, type NextRequest } from "next/server";
import { COOKIE_NAME, auth, config as serverConfig, readCookie } from "@/server/auth";
import { isLoopbackHost } from "@/server/http";

const SSO_RECHECK_MS = 30 * 1000;

export function proxy(req: NextRequest) {
  if (req.method !== "GET") return NextResponse.next();

  // A document request only: not RSC navigation, prefetch, or fetch().
  const dest = req.headers.get("sec-fetch-dest");
  const isDocument = dest ? dest === "document" : String(req.headers.get("accept") ?? "").includes("text/html");
  if (!isDocument) return NextResponse.next();

  if (!serverConfig().ssoConfigured) return NextResponse.next();
  // Developer machine on localhost: SSO's callback is registered for the
  // hosted address only, so bouncing there would hit a dead end. Use the
  // normal password sign-in. The hosted address is never "localhost".
  if (isLoopbackHost(req.headers.get("host"))) return NextResponse.next();
  if (req.nextUrl.searchParams.has("manual")) return NextResponse.next();

  const info = auth.sessionInfo(readCookie(req.headers.get("cookie"), COOKIE_NAME));
  if (info?.via === "password") return NextResponse.next();
  if (info?.via === "sso" && Date.now() - (info.ssoAt ?? 0) < SSO_RECHECK_MS) return NextResponse.next();

  // Keep "/" unencoded: the hosted address answers a plain 404 to any URL
  // containing %2F before it reaches this server. "/" is legal in a query.
  const next = encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search).replace(/%2F/gi, "/");
  // The proxy wants an absolute URL. Build it from the address the browser
  // used (not Next's internal one), so the round trip returns to the same host.
  const host = req.headers.get("host") ?? req.nextUrl.host;
  const proto = req.headers.get("x-forwarded-proto") ?? req.nextUrl.protocol.replace(":", "");
  const res = NextResponse.redirect(`${proto}://${host}/api/auth/frappe/login?next=${next}`, 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

// Pages only: skip API routes, the Frappe relay, Next internals and any path
// with a file extension (static assets).
export const config = {
  matcher: ["/((?!api/|frappe-api/|_next/|.*\\..*).*)"],
};
