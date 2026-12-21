// Small response helpers shared by the auth route handlers.

import { timingSafeEqual } from "node:crypto";
import { COOKIE_NAME, auth, config, readCookie } from "./auth";

export const SSO_STATE_COOKIE = "ats_sso_state";
export const SSO_NEXT_COOKIE = "ats_sso_next";

/** Only a path inside this app, never another site or the API. */
export function safeNext(value: unknown): string {
  const v = String(value ?? "");
  if (!v.startsWith("/") || v.startsWith("//") || v.startsWith("/api/")) return "/";
  return v;
}

export function json(status: number, payload: unknown, cookies: string[] = []): Response {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(JSON.stringify(payload), { status, headers });
}

/** A relative redirect, exactly as the old server sent it. */
export function redirect(location: string, cookies: string[] = []): Response {
  const headers = new Headers({ Location: location, "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  return new Response(null, { status: 302, headers });
}

export function escapeHtml(s: unknown): string {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );
}

export function htmlPage(status: number, title: string, bodyHtml: string, cookies: string[] = []): Response {
  const headers = new Headers({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
  for (const c of cookies) headers.append("Set-Cookie", c);
  const body = `<!doctype html><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<body style="font-family:system-ui,sans-serif;padding:48px;max-width:560px">
<h2>${escapeHtml(title)}</h2><p>${bodyHtml}</p>
<p><a href="${escapeHtml(config().frappeBrowserUrl)}/app">Get Back to ATS HRMS</a></p></body>`;
  return new Response(body, { status, headers });
}

export function safeEqual(a: unknown, b: unknown): boolean {
  const x = Buffer.from(String(a ?? ""));
  const y = Buffer.from(String(b ?? ""));
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}

export function isLoopbackHost(hostHeader: string | null): boolean {
  const h = String(hostHeader ?? "").replace(/:\d+$/, "").replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "127.0.0.1" || h === "::1";
}

/**
 * The client's address, for the sign-in throttle. Next puts the connecting
 * socket's address at the END of X-Forwarded-For; the last entry is the one
 * added by the hop closest to us, so a client cannot choose it by sending the
 * header itself.
 */
export function clientAddress(req: Request): string {
  const chain = (req.headers.get("x-forwarded-for") ?? "").split(",");
  return chain[chain.length - 1]?.trim() || "unknown";
}

export function currentUser(req: Request): string | null {
  return auth.readSession(readCookie(req.headers.get("cookie"), COOKIE_NAME));
}

/** Reads a small JSON body, refusing anything over `max` bytes. */
export async function readJson(req: Request, max = 4 * 1024): Promise<unknown> {
  const text = await req.text();
  if (Buffer.byteLength(text) > max) throw new Error("body too large");
  return JSON.parse(text);
}
