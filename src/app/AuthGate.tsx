"use client";

import { useEffect, type ReactNode } from "react";
import { AppShell } from "../components/layout/AppShell";
import { ConnectionError } from "../components/common/ConnectionError";
import { useConnectionState } from "../api/connectionStatus";
import { registerConnectionTest } from "../api/testConnection";
import { LoginPage } from "../views/LoginPage";
import { useAuth } from "../hooks/useAuth";

export function AuthGate({ children }: { children: ReactNode }) {
  const { state, signIn, signOut } = useAuth();

  // Exposes `window.testFrappeConnection()` for console diagnostics.
  useEffect(() => {
    registerConnectionTest();
  }, []);

  // Pages render their own loading state; when a fetch fails against the
  // Frappe backend the shared connection store flips and the whole shell
  // swaps to one explanatory error screen instead of a stuck spinner.
  const { ok } = useConnectionState();

  // The session lives in an HttpOnly cookie, so on a refresh only the server
  // can say whether we are signed in. Render nothing for that one round trip
  // rather than flashing the login screen at a signed-in user.
  if (state.status === "checking") return null;
  if (state.status === "out") return <LoginPage onSignIn={signIn} />;

  return (
    <AppShell user={state.user} onSignOut={signOut}>
      {ok ? children : <ConnectionError />}
    </AppShell>
  );
}
