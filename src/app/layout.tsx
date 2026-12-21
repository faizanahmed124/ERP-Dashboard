import type { Metadata } from "next";
import type { ReactNode } from "react";
import "../index.css";
import { AuthGate } from "./AuthGate";

export const metadata: Metadata = {
  title: "ATS Synthetic — Workforce",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  // The theme attribute is set on <html> by useTheme on the client, so the
  // server markup and the client DOM legitimately differ there.
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <AuthGate>{children}</AuthGate>
      </body>
    </html>
  );
}
