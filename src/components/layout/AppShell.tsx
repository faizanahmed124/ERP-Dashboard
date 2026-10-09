import type { ReactNode } from "react";
import { Sidebar } from "./Sidebar";
import { SignedInAs } from "./SignedInAs";

interface Props {
  children: ReactNode;
  user: string;
  onSignOut: () => void;
}

export function AppShell({ children, user, onSignOut }: Props) {
  return (
    <div className="app-shell">
      <Sidebar user={user} onSignOut={onSignOut} />
      <main className="main">
        {/* Top strip: who is signed in, right-aligned above the page. */}
        <div
          style={{
            display: "flex",
            justifyContent: "flex-end",
            alignItems: "center",
            minWidth: 0,
            paddingBottom: 12,
            marginBottom: 16,
            borderBottom: "1px solid color-mix(in srgb, currentColor 12%, transparent)",
          }}
        >
          <SignedInAs />
        </div>
        {children}
      </main>
    </div>
  );
}