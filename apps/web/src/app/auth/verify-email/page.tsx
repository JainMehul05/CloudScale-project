import { Suspense } from "react";
import { AccountLayout } from "@/components/ui/AccountLayout";
import VerifyEmailContent from "./VerifyEmailContent";

export default function VerifyEmailPage() {
  return <AccountLayout title="Verify your email" description="Confirm your address to finish setting up your account."><Suspense fallback={<p role="status">Verifying email…</p>}><VerifyEmailContent /></Suspense></AccountLayout>;
}
