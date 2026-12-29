"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { signOut } from "next-auth/react";
import { SignOutButton } from "@clerk/nextjs";
import { Activity, ChevronDown, LogOut, Menu, Search, Settings, Shield, User } from "lucide-react";
import { useAuthMode } from "@/components/auth/AuthModeContext";

export interface DashboardHeaderProps {
  title: string;
  description?: string;
  className?: string;
  onSearch?: () => void;
  onNotifications?: () => void;
  onMenuClick?: () => void;
}

export function DashboardHeader({ title, description, className = "", onSearch, onNotifications, onMenuClick }: DashboardHeaderProps) {
  const { managedIdentity, clerkConfigured } = useAuthMode();
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !menu.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  return (
    <header className={`workspace-header ${className}`}>
      <div className="workspace-header-text">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      <div className="workspace-header-actions">
        <button className="workspace-header-search" type="button" aria-label="Search" aria-haspopup="dialog" onClick={onSearch ?? ((event) => window.dispatchEvent(new CustomEvent("cloudscale:commands", { detail: event.currentTarget })))}>
          <Search size={17} aria-hidden="true" /><span>Search</span><kbd>Ctrl K</kbd>
        </button>
        {onNotifications
          ? <button className="workspace-icon-button" type="button" aria-label="Activity" onClick={onNotifications}><Activity size={17} aria-hidden="true" /></button>
          : <Link className="workspace-icon-button" href="/dashboard#activity" aria-label="Activity"><Activity size={17} aria-hidden="true" /></Link>}
        <div ref={menu} className="workspace-account" onKeyDown={(event) => {
          if (event.key === "Escape" && open) { setOpen(false); trigger.current?.focus(); }
        }}>
          <button ref={trigger} type="button" className="workspace-account-button" aria-label="User menu" aria-expanded={open} aria-controls={menuId} onClick={() => setOpen(!open)}>
            <span><User size={16} aria-hidden="true" /></span><b>Account</b><ChevronDown size={14} aria-hidden="true" />
          </button>
          {open && <div id={menuId} className="workspace-account-popover">
            {managedIdentity && (
              <Link href="/dashboard/account" onClick={() => setOpen(false)}><Shield size={16} aria-hidden="true" /> Identity &amp; Security</Link>
            )}
            <Link href="/dashboard/settings" onClick={() => setOpen(false)}><Settings size={16} aria-hidden="true" /> Settings</Link>
            {managedIdentity && clerkConfigured ? (
              <SignOutButton redirectUrl="/">
                <button type="button" onClick={() => setOpen(false)}><LogOut size={16} aria-hidden="true" /> Sign out</button>
              </SignOutButton>
            ) : managedIdentity ? (
              <Link href="/auth/clerk/sign-in" onClick={() => setOpen(false)}><LogOut size={16} aria-hidden="true" /> Sign in</Link>
            ) : (
              <button type="button" onClick={() => { setOpen(false); void signOut({ callbackUrl: "/" }); }}><LogOut size={16} aria-hidden="true" /> Sign out</button>
            )}
          </div>}
        </div>
        {onMenuClick && <button type="button" className="workspace-icon-button" aria-label="Open menu" onClick={onMenuClick}><Menu size={17} aria-hidden="true" /></button>}
      </div>
    </header>
  );
}
