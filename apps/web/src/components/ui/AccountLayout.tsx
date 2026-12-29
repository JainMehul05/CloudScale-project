import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Wordmark } from "./Wordmark";
import { AccountAsideField } from "./AccountAsideField";
import "./account-premium.css";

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
      <AccountAsideField>
        <div className="account-aside-art" />
        <div className="account-aside-copy">
          <p className="account-aside-title">Your code.<br />Your infrastructure.</p>
          <div className="account-aside-caption"><span>GitHub</span><i/><span>Docker</span><i/><span>Runtime</span></div>
        </div>
      </AccountAsideField>
    </div>
  );
}

export function accountCallback(value: string | null) {
  return value?.startsWith("/") && !value.startsWith("//") && !value.includes("\\") ? value : "/dashboard";
}
