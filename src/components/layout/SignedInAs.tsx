import { useEffect, useState } from "react";

interface Me {
  user: string;
  email?: string;
  fullName?: string;
}

/**
 * "Logged in as <Frappe username>" for the top bar. Reads the signed-in user
 * from the dashboard server (/api/auth/me).
 */
export function SignedInAs() {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: Me | null) => {
        if (alive && data?.user) setMe(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!me) return null;

  // The Frappe login name (e.g. "Administrator" or "saad@…"), as asked;
  // full name and email are in the tooltip.
  const name = me.user;
  const tooltip = [me.fullName, me.email].filter(Boolean).join(" · ") || name;

  return (
    <span
      title={tooltip}
      style={{
        display: "inline-flex",
        alignItems: "baseline",
        gap: 6,
        fontSize: 13,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        maxWidth: "100%",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      <span style={{ opacity: 0.65 }}>Logged in as</span>
      <strong style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis" }}>
        {name}
      </strong>
    </span>
  );
}
