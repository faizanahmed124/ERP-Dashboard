import { INVALID_CREDENTIALS, auth, sessionCookie } from "@/server/auth";
import { clientAddress, json, readJson } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!auth.configured()) {
    return json(503, {
      error: "No accounts are configured on the server.",
      hint: "Set AUTH_USER_1 / AUTH_PASSWORD_HASH_1 in .env (see .env.example), then restart.",
    });
  }

  const address = clientAddress(req);

  let credentials: { username?: unknown; password?: unknown } | null;
  try {
    credentials = (await readJson(req)) as typeof credentials;
  } catch {
    return json(400, { error: INVALID_CREDENTIALS });
  }

  const username = credentials?.username;
  const password = credentials?.password;
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) {
    return json(400, { error: INVALID_CREDENTIALS });
  }

  if (auth.throttled(address, username)) {
    // Deliberately the same wording as a wrong password: a throttle message
    // would tell an attacker their guesses are being counted.
    return json(429, { error: INVALID_CREDENTIALS });
  }

  const resolved = await auth.verify(username, password);
  if (!resolved) {
    auth.recordFailure(address, username);
    return json(401, { error: INVALID_CREDENTIALS });
  }

  auth.clearFailures(address);
  const sid = auth.createSession(resolved, { via: "password" });
  return json(200, { user: resolved }, [sessionCookie(sid)]);
}

export function GET() {
  return json(405, { error: "Method not allowed." });
}
