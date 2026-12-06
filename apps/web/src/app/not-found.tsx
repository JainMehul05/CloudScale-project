import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { AccountLayout } from "@/components/ui/AccountLayout";

export default function NotFound() {
  return (
    <AccountLayout title="Page not found" description="This address may have changed or the page may have been removed.">
      <div className="account-link-row">
        <Link className="release-button" href="/dashboard">
          Open dashboard <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </div>
    </AccountLayout>
  );
}
