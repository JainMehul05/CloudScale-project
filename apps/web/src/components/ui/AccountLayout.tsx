import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "./Wordmark";

export function AccountLayout({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  return (
    <div className="account-layout">
      <header className="account-header">
        <Link href="/" aria-label="CloudScale home"><Wordmark /></Link>
        <Link className="account-back" href="/"><ArrowLeft size={16} aria-hidden="true" /> Back to home</Link>
      </header>
      <main className="account-main">
        <div className="account-inner">
          <h1>{title}</h1>
          <p className="account-description">{description}</p>
          {children}
        </div>
      </main>
      <aside className="account-aside" aria-hidden="true">
        <div className="account-aside-art" />
        <div className="account-aside-copy">
          <p className="account-aside-title">Trace a release<br />to its source.</p>
        </div>
      </aside>
    </div>
  );
}

export function accountCallback(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/dashboard";
}
