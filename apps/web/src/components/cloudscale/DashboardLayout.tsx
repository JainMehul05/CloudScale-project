"use client";

import type { ReactNode } from "react";
import { MotionConfig } from "framer-motion";
import { CommandPalette } from "./CommandPalette";
import { DashboardHeader } from "./DashboardHeader";
import { DashboardSidebar } from "./DashboardSidebar";

export interface DashboardLayoutProps {
  children: ReactNode;
  title: string;
  description?: string;
  headerClassName?: string;
  sidebarClassName?: string;
  onMenuClick?: () => void;
}

export function DashboardLayout({ children, title, description, headerClassName, sidebarClassName, onMenuClick }: DashboardLayoutProps) {
  return (
    <MotionConfig reducedMotion="user">
      <div className="workspace-shell">
        <a className="skip-link" href="#workspace-content">Skip to workspace content</a>
        <DashboardSidebar className={sidebarClassName} />
        <div className="workspace-body">
          <DashboardHeader title={title} description={description} className={headerClassName} onMenuClick={onMenuClick} />
          <main className="workspace-main" id="workspace-content"><div><div>{children}</div></div></main>
        </div>
        <CommandPalette />
      </div>
    </MotionConfig>
  );
}

export function DashboardLayoutWithoutSidebar({ children, title, description, headerClassName }: Pick<DashboardLayoutProps, "children" | "title" | "description" | "headerClassName">) {
  return (
    <div className="workspace-shell workspace-shell-simple">
      <DashboardHeader title={title} description={description} className={headerClassName} />
      <main className="workspace-main"><div><div>{children}</div></div></main>
    </div>
  );
}
