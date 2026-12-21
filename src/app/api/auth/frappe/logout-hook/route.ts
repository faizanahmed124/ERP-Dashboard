// Called by the Frappe server (Server Script on Activity Log, operation =
// Logout) when a user logs out of Frappe; ends that user's dashboard sessions.

import { auth, config } from "@/server/auth";
import { json, readJson, safeEqual } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const { ssoHookSecret } = config();
  if (!ssoHookSecret || !safeEqual(req.headers.get("x-hook-secret"), ssoHookSecret)) {
    return json(403, { error: "Forbidden." });
  }

  let body: { user?: unknown } | null;
  try {
    body = (await readJson(req)) as typeof body;
  } catch {
    return json(400, { error: "Bad request." });
  }

  const username = String(body?.user ?? "").trim();
  const ended = username ? auth.destroySessionsFor(username) : 0;
  if (ended) console.log(`[sso] Frappe logout: ${username}, ${ended} session(s) ended`);
  return json(200, { ok: true, ended });
}

export function GET() {
  return json(405, { error: "Method not allowed." });
}
