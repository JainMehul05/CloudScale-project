"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { Activity, ArrowUpRight, FolderGit2, GitBranch, GitFork, LayoutDashboard, Menu, Settings, Terminal, X } from "lucide-react";
import { Wordmark } from "@/components/ui/Wordmark";

const groups = [
  { label: "Deploy", links: [
    { title: "Overview", href: "/dashboard", icon: LayoutDashboard },
    { title: "Projects", href: "/dashboard/projects", icon: FolderGit2 },
    { title: "Deployments", href: "/dashboard/deployments", icon: GitBranch },
  ] },
  { label: "Observe", links: [
    { title: "Monitoring", href: "/dashboard/monitoring", icon: Activity },
    { title: "Logs Explorer", href: "/dashboard/logs", icon: Terminal },
  ] },
  { label: "Manage", links: [{ title: "Settings", href: "/dashboard/settings", icon: Settings }] },
];

export interface DashboardSidebarProps { className?: string }

export function DashboardSidebar({ className = "" }: DashboardSidebarProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);

  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) toggle.current?.focus();
  }

  return (
    <>
      <button ref={toggle} type="button" className="workspace-drawer-toggle" aria-label="Open dashboard navigation" aria-controls="dashboard-navigation" aria-expanded={open} onClick={() => setOpen(!open)} onKeyDown={(event) => { if (event.key === "Escape" && open) close(true); }}><Menu size={20} aria-hidden="true" /></button>
      {open && <div className="workspace-drawer-scrim" aria-hidden="true" onClick={() => close(true)} />}
      <aside id="dashboard-navigation" aria-label="Main navigation" className={`workspace-sidebar ${className}`} data-open={open} onKeyDown={(event) => { if (event.key === "Escape" && open) close(true); }}>
        <div className="workspace-sidebar-brand">
          <Link href="/dashboard" aria-label="CloudScale Dashboard" onClick={() => close()}><Wordmark /></Link>
          <button className="workspace-drawer-close" type="button" onClick={() => close(true)} aria-label="Close dashboard navigation"><X size={19} aria-hidden="true" /></button>
        </div>
        <nav className="workspace-nav" aria-label="Dashboard navigation">
          {groups.map(({ label, links }) => <div className="workspace-nav-group" key={label}>
            <p>{label}</p>
            {links.map(({ title, href, icon: Icon }) => {
              const active = pathname === href || (href !== "/dashboard" && pathname.startsWith(`${href}/`));
              return <Link key={href} href={href} aria-current={active ? "page" : undefined} onClick={() => close()}><Icon size={18} strokeWidth={1.65} aria-hidden="true" />{title}</Link>;
            })}
          </div>)}
        </nav>
        <div className="workspace-sidebar-footer">
          <a href="https://github.com/JainMehul05/CloudScale-project" target="_blank" rel="noopener noreferrer"><GitFork size={17} aria-hidden="true" /> Source repository <ArrowUpRight size={13} aria-hidden="true" /></a>
        </div>
      </aside>
    </>
  );
}
