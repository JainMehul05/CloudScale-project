import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Box, GitBranch, Radio, ScanSearch } from "lucide-react";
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
      <aside className="account-aside" aria-label="CloudScale deployment workflow">
        <div className="account-aside-art" aria-hidden="true"><i /><i /><i /><i /></div>
        <div className="account-aside-copy">
          <p className="account-aside-title">From revision<br />to recovery.</p>
          <div className="account-aside-pipeline">
            <span><GitBranch size={16} aria-hidden="true" /> Source</span><ArrowRight size={13} aria-hidden="true" />
            <span><Box size={16} aria-hidden="true" /> Build</span><ArrowRight size={13} aria-hidden="true" />
            <span><Radio size={16} aria-hidden="true" /> Release</span><ArrowRight size={13} aria-hidden="true" />
            <span><ScanSearch size={16} aria-hidden="true" /> Investigate</span>
          </div>
        </div>
      </aside>
    </div>
  );
}

export function accountCallback(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/dashboard";
}
