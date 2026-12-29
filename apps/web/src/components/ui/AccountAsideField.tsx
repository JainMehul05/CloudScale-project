"use client";

import { useEffect, useRef, type ReactNode } from "react";

export function AccountAsideField({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0;
    let tx = 58, ty = 38, cx = 58, cy = 38;

    function tick() {
      raf = 0;
      if (reduced.matches || document.hidden) return;
      cx += (tx - cx) * 0.14;
      cy += (ty - cy) * 0.14;
      el?.style.setProperty("--ax", `${cx.toFixed(1)}%`);
      el?.style.setProperty("--ay", `${cy.toFixed(1)}%`);
      if (Math.hypot(tx - cx, ty - cy) > 0.15) raf = requestAnimationFrame(tick);
    }

    function move(e: PointerEvent) {
      if (reduced.matches || !fine.matches || e.pointerType === "touch") return;
      const r = el?.getBoundingClientRect();
      if (!r || !r.width || !r.height) return;
      tx = Math.min(92, Math.max(8, ((e.clientX - r.left) / r.width) * 100));
      ty = Math.min(88, Math.max(10, ((e.clientY - r.top) / r.height) * 100));
      if (!raf) raf = requestAnimationFrame(tick);
    }

    function reset() {
      tx = 58;
      ty = 38;
      if (!raf && !reduced.matches) raf = requestAnimationFrame(tick);
    }

    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerleave", reset);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerleave", reset);
    };
  }, []);

  return (
    <aside ref={ref} className="account-aside" aria-hidden="true">
      {children}
    </aside>
  );
}
