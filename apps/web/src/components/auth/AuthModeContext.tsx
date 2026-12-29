"use client";

import { createContext, useContext, type ReactNode } from "react";

export interface AuthModeContextValue {
  managedIdentity: boolean;
  clerkConfigured: boolean;
}

const AuthModeContext = createContext<AuthModeContextValue>({
  managedIdentity: true,
  clerkConfigured: false,
});

export function AuthModeProvider({
  value,
  children,
}: {
  value: AuthModeContextValue;
  children: ReactNode;
}) {
  return <AuthModeContext.Provider value={value}>{children}</AuthModeContext.Provider>;
}

export function useAuthMode(): AuthModeContextValue {
  return useContext(AuthModeContext);
}
