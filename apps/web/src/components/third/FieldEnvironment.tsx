"use client";

import { useEffect, useRef } from "react";

export function FieldEnvironment() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const surface = canvas.current;
    const sequence = surface?.closest<HTMLElement>(".living-sequence");
    const site = sequence?.closest<HTMLElement>(".living-site");
    const light = sequence?.querySelector<HTMLElement>(".living-light");
    const context = surface?.getContext("2d");
    if (!surface || !context || !sequence || !site || !light) return;

    const view = surface, ctx = context, root = sequence, glow = light;
    const fine = matchMedia("(hover: hover) and (pointer: fine)");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let w = 0, h = 0, raf = 0, clock = 0, last = 0;
    let px = 0.62, py = 0.4, tx = px, ty = py, present = false, energy = 0, velocity = 0, targetSpeed = 0;
    let hover: HTMLElement | null = null;
    let hoverRect: DOMRect | null = null;

    function follow(event: PointerEvent) {
      if (reduced.matches || !fine.matches || event.pointerType === "touch") return;
      const nextX = event.clientX / window.innerWidth;
      const nextY = event.clientY / window.innerHeight;
      targetSpeed = Math.min(1, Math.hypot(nextX - tx, nextY - ty) * 14);
      tx = nextX;
      ty = nextY;
      present = true;

      const target = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-field-hover]") : null;
      if (hover !== target) {
        clearHover();
        hover = target;
      }
      if (hover) {
        hoverRect ??= hover.getBoundingClientRect();
        hover.style.setProperty("--local-x", (2 * (event.clientX - hoverRect.left) / hoverRect.width - 1).toFixed(3));
        hover.style.setProperty("--local-y", (2 * (event.clientY - hoverRect.top) / hoverRect.height - 1).toFixed(3));
      }
      wake();
    }

    function clearHover() {
      hover?.style.removeProperty("--local-x");
      hover?.style.removeProperty("--local-y");
      hover = null;
      hoverRect = null;
    }

    function reset() {
      present = false;
      targetSpeed = 0;
      clearHover();
      wake();
    }

    function measure() {
      const scale = Math.min(1, 840 / Math.max(view.clientWidth, view.clientHeight, 1));
      w = Math.max(1, Math.round(view.clientWidth * scale));
      h = Math.max(1, Math.round(view.clientHeight * scale));
      view.width = w;
      view.height = h;
      reset();
    }

    function allowed() {
      return !document.hidden && !reduced.matches && root.dataset.mode === "interactive" && root.dataset.motion === "on" && root.dataset.paused !== "true";
    }

    function wake() {
      if (!allowed()) {
        cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
      } else if (!raf) raf = requestAnimationFrame(draw);
    }

    function draw(now: number) {
      raf = 0;
      if (!allowed()) return;
      if (last && now - last < 27) { wake(); return; }
      const dt = last ? Math.min(now - last, 80) : 33;
      last = now;
      clock += dt / 1000;
      const approach = 1 - Math.exp(-dt / 170);
      energy += ((present ? 1 : 0) - energy) * approach;
      px += ((present ? tx : 0.62) - px) * approach;
      py += ((present ? ty : 0.4) - py) * approach;
      velocity += (targetSpeed - velocity) * approach;
      targetSpeed *= 0.68;
      const x = px * w, y = py * h;
      glow.style.transform = `translate3d(${((px - 0.62) * 260).toFixed(1)}px,${((py - 0.4) * 185).toFixed(1)}px,0)`;
      ctx.clearRect(0, 0, w, h);

      // One low-resolution layer for the field. Each point responds only inside the local light.
      const spacing = w < 420 ? 23 : 28;
      const pulse = (clock * 34) % (w + 200) - 100;
      const radius = Math.min(w * 0.31, 184);
      const radiusSq = radius * radius;
      const activePointer = energy > 0.008;
      ctx.fillStyle = "#e5cda2";
      // Base grid batch — single alpha reduces canvas state churn during scroll compositing.
      ctx.globalAlpha = 0.10;
      for (let row = spacing; row < h; row += spacing) {
        const dy = row - y;
        const rowShift = row * 0.42;
        for (let col = spacing; col < w; col += spacing) {
          const dx = col - x;
          const distSq = activePointer ? dx * dx + dy * dy : radiusSq;
          const inRadius = activePointer && distSq < radiusSq;
          const shimmer = Math.max(0, 1 - Math.abs(col - pulse - rowShift) / 84);
          if (!inRadius && shimmer === 0) {
            ctx.fillRect(col, row, 1, 1);
            continue;
          }
          const influence = inRadius ? energy * (1 - Math.sqrt(distSq) / radius) ** 2 : 0;
          ctx.globalAlpha = 0.10 + 0.17 * shimmer + 0.49 * influence;
          const size = 1 + influence * 1.6;
          ctx.fillRect(col + dx * influence * velocity * 0.14, row + dy * influence * velocity * 0.14, size, size);
          ctx.globalAlpha = 0.10;
        }
      }
      if (energy > 0.02) {
        ctx.globalAlpha = energy * 0.46;
        ctx.strokeStyle = "#dbc19b";
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        ctx.moveTo(x - 12, y); ctx.lineTo(x - 4, y);
        ctx.moveTo(x + 4, y); ctx.lineTo(x + 12, y);
        ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 4);
        ctx.moveTo(x, y + 4); ctx.lineTo(x, y + 12);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      wake();
    }

    const size = new ResizeObserver(measure);
    const motion = new MutationObserver(wake);
    size.observe(view);
    motion.observe(root, { attributes: true, attributeFilter: ["data-mode", "data-motion", "data-paused"] });
    site.addEventListener("pointermove", follow, { passive: true });
    site.addEventListener("pointerleave", reset);
    window.addEventListener("blur", reset);
    window.addEventListener("scroll", clearHover, { passive: true });
    document.addEventListener("visibilitychange", reset);
    reduced.addEventListener("change", reset);
    fine.addEventListener("change", reset);
    measure();

    return () => {
      cancelAnimationFrame(raf);
      size.disconnect();
      motion.disconnect();
      clearHover();
      site.removeEventListener("pointermove", follow);
      site.removeEventListener("pointerleave", reset);
      window.removeEventListener("blur", reset);
      window.removeEventListener("scroll", clearHover);
      document.removeEventListener("visibilitychange", reset);
      reduced.removeEventListener("change", reset);
      fine.removeEventListener("change", reset);
    };
  }, []);

  return <canvas className="premium-field" ref={canvas} aria-hidden="true" />;
}
