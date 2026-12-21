import { frappeProfile } from "@/server/frappe";
import { currentUser, json } from "@/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = currentUser(req);
  if (!user) return json(401, { error: "Not authenticated." });
  const profile = await frappeProfile(user);
  return json(200, { user, email: profile.email, fullName: profile.fullName });
}
