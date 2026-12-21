// Session-gated, read-only relay to Frappe. The Frappe API token lives only on
// the server and is attached here after the session cookie is checked; the
// browser never sees it, and an anonymous request never reaches Frappe.
//
// The relay only forwards; it never changes anything on the Frappe server.
// Writes are refused outright — the dashboard is read-only, so the relay is too.

import { config } from "@/server/auth";
import { currentUser, json } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How long to wait for Frappe to START answering. The body may take longer. */
const RELAY_HEADERS_TIMEOUT_MS = 60_000;

async function relay(req: Request): Promise<Response> {
  const user = currentUser(req);
  if (!user) return json(401, { error: "Not authenticated." });

  const { frappeBaseUrl, apiKey, apiSecret } = config();
  if (!frappeBaseUrl || !apiKey || !apiSecret) {
    return json(503, {
      error: "The dashboard server is missing its Frappe credentials.",
      hint: "Set FRAPPE_API_BASE_URL, FRAPPE_API_KEY and FRAPPE_API_SECRET in .env, then restart.",
    });
  }

  const url = new URL(req.url);
  const target = frappeBaseUrl + url.pathname.replace(/^\/frappe-api/, "") + url.search;

  // The timeout covers only the wait for Frappe's response headers. Once the
  // body starts streaming it is not cut off mid-way. If the browser goes away,
  // the upstream request is dropped with it.
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(new Error("timeout")), RELAY_HEADERS_TIMEOUT_MS);

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: req.method,
      headers: {
        Authorization: `token ${apiKey}:${apiSecret}`,
        Accept: req.headers.get("accept") ?? "application/json",
      },
      signal: AbortSignal.any([timeout.signal, req.signal]),
      cache: "no-store",
    });
  } catch (err) {
    if (!req.signal.aborted) {
      console.error(`[relay] ${user}: ${req.method} failed —`, (err as Error)?.message ?? err);
    }
    return json(502, {
      error: "Could not reach the Frappe server.",
      hint: "Check FRAPPE_API_BASE_URL in .env and that the Frappe site is up.",
    });
  } finally {
    clearTimeout(timer);
  }

  const headers = new Headers({ "Cache-Control": "no-store" });
  for (const name of ["content-type", "content-length", "content-disposition"]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Streamed rather than buffered, because employee photos come through here.
  return new Response(upstream.body, { status: upstream.status, headers });
}

export const GET = relay;
export const HEAD = relay;

const readOnly = () => json(405, { error: "Read-only." });
export const POST = readOnly;
export const PUT = readOnly;
export const PATCH = readOnly;
export const DELETE = readOnly;
