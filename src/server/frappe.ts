// Server-side lookups against Frappe, made with the server-held API token.

import { config } from "./auth";

/**
 * Role names of a Frappe user. Returns null if Frappe could not be asked (the
 * caller then refuses entry).
 */
export async function frappeUserRoles(user: string): Promise<string[] | null> {
  const { frappeBaseUrl, apiKey, apiSecret } = config();
  if (!frappeBaseUrl || !apiKey || !apiSecret) return null;
  try {
    const r = await fetch(`${frappeBaseUrl}/api/resource/User/${encodeURIComponent(user)}`, {
      headers: { Authorization: `token ${apiKey}:${apiSecret}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!r.ok) {
      console.error(`[sso] role lookup for ${user} failed: HTTP ${r.status}`);
      return null;
    }
    const doc = ((await r.json().catch(() => ({}))) as { data?: { roles?: { role: unknown }[] } })?.data ?? {};
    return Array.isArray(doc.roles) ? doc.roles.map((row) => String(row.role)) : [];
  } catch (err) {
    console.error(`[sso] role lookup for ${user} failed —`, (err as Error)?.message ?? err);
    return null;
  }
}

interface Profile {
  email: string;
  fullName: string;
}

const g = globalThis as typeof globalThis & { __atsProfiles?: Map<string, Profile> };
const profileCache = (g.__atsProfiles ??= new Map<string, Profile>());

/**
 * Email and full name of a Frappe user, for the "Logged in as" line. Looked up
 * once and cached; a failed lookup is not cached, so it is retried next call.
 */
export async function frappeProfile(user: string): Promise<Profile> {
  const cached = profileCache.get(user);
  if (cached) return cached;
  const fallback = { email: user.includes("@") ? user : "", fullName: "" };
  const { frappeBaseUrl, apiKey, apiSecret } = config();
  if (!frappeBaseUrl || !apiKey || !apiSecret) return fallback;
  try {
    const r = await fetch(`${frappeBaseUrl}/api/resource/User/${encodeURIComponent(user)}`, {
      headers: { Authorization: `token ${apiKey}:${apiSecret}`, Accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });
    if (!r.ok) return fallback;
    const doc = ((await r.json().catch(() => ({}))) as { data?: { email?: string; full_name?: string } })?.data ?? {};
    const profile = { email: doc.email || fallback.email, fullName: doc.full_name || "" };
    profileCache.set(user, profile);
    return profile;
  } catch {
    return fallback;
  }
}
