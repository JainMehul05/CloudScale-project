import type { ReactNode } from "react";
import { AuthVideoShell } from "@/components/auth/AuthVideoShell";
import "@/components/auth/AuthVideoShell.css";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return <AuthVideoShell>{children}</AuthVideoShell>;
}
