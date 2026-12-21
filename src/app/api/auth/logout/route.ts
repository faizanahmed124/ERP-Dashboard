import { COOKIE_NAME, auth, clearedCookie, readCookie } from "@/server/auth";
import { json } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function POST(req: Request) {
  auth.destroySession(readCookie(req.headers.get("cookie"), COOKIE_NAME));
  return json(200, { ok: true }, [clearedCookie()]);
}

export function GET() {
  return json(405, { error: "Method not allowed." });
}
