"use client";

import { useRef } from "react";
import { ArrowUpRight, Menu } from "lucide-react";

export function MobileReleaseNav({ repository }: { repository: string }) {
  const details = useRef<HTMLDetailsElement>(null);
  function close() { if (details.current) details.current.open = false; }

  return (
    <details ref={details} className="release-mobile-menu" onKeyDown={(event) => {
      if (event.key !== "Escape" || !details.current?.open) return;
      close();
      details.current.querySelector("summary")?.focus();
    }}>
      <summary><Menu size={20} aria-hidden="true" /><span className="sr-only">Navigation</span></summary>
      <nav aria-label="Mobile navigation">
        <a href="#workflow" onClick={close}>Workflow</a>
        <a href="#capabilities" onClick={close}>Capabilities</a>
        <a href={repository} onClick={close}>GitHub <ArrowUpRight size={14} aria-hidden="true" /></a>
      </nav>
    </details>
  );
}
