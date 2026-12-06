"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Activity, ArrowRight, FolderGit2, GitBranch, LayoutDashboard, Plus, Search, Settings, Terminal } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

const destinations = [
  { label: "Create a project", description: "Deploy a GitHub repository", href: "/dashboard/projects/new", icon: Plus, keywords: "new build import github" },
  { label: "Projects", description: "Manage repositories and project settings", href: "/dashboard/projects", icon: FolderGit2, keywords: "github repository environment source" },
  { label: "Deployments", description: "Review release history and lifecycle controls", href: "/dashboard/deployments", icon: GitBranch, keywords: "release stop start restart build status" },
  { label: "Logs Explorer", description: "Search deployment logs", href: "/dashboard/logs", icon: Terminal, keywords: "output trace errors log terminal" },
  { label: "Monitoring", description: "Review deployment health and processing time", href: "/dashboard/monitoring", icon: Activity, keywords: "metrics health monitoring analytics" },
  { label: "Overview", description: "Return to the workspace dashboard", href: "/dashboard", icon: LayoutDashboard, keywords: "home dashboard activity" },
  { label: "Settings", description: "Manage your account and security", href: "/dashboard/settings", icon: Settings, keywords: "preferences account profile security" },
];

export function CommandPalette() {
  const router = useRouter();
  const listId = useId();
  const field = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  const search = query.trim().toLowerCase();
  const results = destinations.filter(({ label, description, keywords }) =>
    search.split(/\s+/).every((part) => `${label} ${description} ${keywords}`.toLowerCase().includes(part))
  );
  const selected = results[index];

  useEffect(() => {
    function show(source?: HTMLElement) {
      if (open) return;
      const active = document.activeElement;
      opener.current = source ?? (active instanceof HTMLElement && active !== document.body
        ? active
        : document.querySelector<HTMLButtonElement>("button.workspace-header-search"));
      setOpen(true);
    }
    function onHeader(event: Event) {
      if (event instanceof CustomEvent && event.detail instanceof HTMLElement) show(event.detail);
      else show();
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      show();
    }
    window.addEventListener("cloudscale:commands", onHeader);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("cloudscale:commands", onHeader);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function changeOpen(value: boolean) {
    setOpen(value);
    if (!value) { setQuery(""); setIndex(0); }
  }

  function go(href: string) {
    changeOpen(false);
    router.push(href);
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.max(0, Math.min(results.length - 1, index + (event.key === "ArrowDown" ? 1 : -1)));
      setIndex(next);
      document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: "nearest" });
    }
    if (event.key === "Enter" && selected) {
      event.preventDefault();
      go(selected.href);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        className="workspace-command max-h-[calc(100svh-2rem)] max-w-[calc(100%-2rem)] gap-0 overflow-hidden rounded-md p-0 sm:max-w-lg"
        initialFocus={field}
        finalFocus={() => opener.current ?? true}
      >
        <DialogTitle className="sr-only">Workspace search</DialogTitle>
        <DialogDescription className="sr-only">Find workspace pages. Use the arrow keys to choose a result.</DialogDescription>
        <div className="workspace-command-field">
          <Search size={18} aria-hidden="true" />
          <input
            ref={field}
            role="combobox"
            aria-label="Command search"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={selected ? `${listId}-${index}` : undefined}
            value={query}
            onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
            onKeyDown={onSearchKey}
            placeholder="Find a workspace page"
          />
        </div>
        <ul className="workspace-command-results" role="listbox" aria-label="Workspace pages" id={listId}>
          {results.map(({ label, description, href, icon: Icon }, position) => (
            <li key={href} role="presentation">
              <button type="button" role="option" tabIndex={-1} aria-selected={position === index}
                id={`${listId}-${position}`} onClick={() => go(href)}>
                <Icon size={17} aria-hidden="true" />
                <span><strong>{label}</strong><small>{description}</small></span>
                <ArrowRight size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
        {results.length === 0 && <p className="workspace-command-empty" role="status">No matching pages.</p>}
      </DialogContent>
    </Dialog>
  );
}
