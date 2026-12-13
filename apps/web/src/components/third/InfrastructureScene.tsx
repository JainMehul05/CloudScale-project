"use client";

import { useEffect, useRef } from "react";
import { infrastructureRenderer, writeStageWeights } from "./infrastructure-renderer";
import { lastChapter, type LivingTimeline, type ProjectedAnchor } from "./living-timeline";

type Props = {
  stage: number;
  className?: string;
  onReadyChange?: (ready: boolean) => void;
  onSceneState?: (state: SceneState) => void;
  timeline?: LivingTimeline;
  onProjection?: (anchor: ProjectedAnchor, index: number) => void;
};

export type SceneState = "waiting" | "ready" | "fallback" | "lost";

const stageIndex = (value: number) => Number.isInteger(value) && value >= 0 && value < 6 ? value : 0;

export default function InfrastructureScene({ stage, className, onReadyChange, onSceneState, timeline, onProjection }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef(stageIndex(stage));
  const callbackRef = useRef(onReadyChange);
  const stateRef = useRef(onSceneState);
  const projectionRef = useRef(onProjection);
  const updateRef = useRef<() => void>(null);

  useEffect(() => { callbackRef.current = onReadyChange; }, [onReadyChange]);
  useEffect(() => { stateRef.current = onSceneState; }, [onSceneState]);
  useEffect(() => { projectionRef.current = onProjection; }, [onProjection]);
  useEffect(() => {
    stageRef.current = stageIndex(stage);
    updateRef.current?.();
  }, [stage]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const navigatorHints = navigator as Navigator & { connection?: { saveData?: boolean }; deviceMemory?: number };
    if (navigatorHints.connection?.saveData) {
      canvas.dataset.sceneState = "fallback";
      callbackRef.current?.(false);
      return;
    }
    function report(state: SceneState) {
      if (canvas) canvas.dataset.sceneState = state;
      stateRef.current?.(state);
    }
    report("waiting");
    callbackRef.current?.(false);

    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const coarse = matchMedia("(pointer: coarse)");
    const stages = new Float32Array(6);
    stages[stageRef.current] = 1;
    let renderer: ReturnType<typeof infrastructureRenderer> = null;
    let width = 0, height = 0;
    let frame = 0, idle = 0, deadline = 0;
    let lastFrame = 0, sceneTime = 0, slowFrames = 0, attempts = 0;
    let pointerX = 0, pointerY = 0, easedX = 0, easedY = 0;
    let touchOrigin: number | null = null;
    let low = coarse.matches || (navigatorHints.deviceMemory ?? 8) < 4;
    let inView = !("IntersectionObserver" in window);
    let disposed = false, unable = false, lost = false, ready = false, idleTimeout = false;

    function setReady(next: boolean) {
      if (ready === next) return;
      ready = next;
      callbackRef.current?.(next);
    }

    function resize() {
      if (!canvas) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      if (renderer && width > 0 && height > 0) renderer.resize(width, height, window.devicePixelRatio || 1, low);
    }

    function paint(at: number) {
      frame = 0;
      if (!canvas || disposed || !inView || document.hidden || !width || !height || !renderer) return;
      const elapsed = lastFrame ? Math.min(at - lastFrame, 100) : 16.7;
      lastFrame = at;
      // Sustained missed frames lower fill cost once. A suspended tab never feeds this sample.
      slowFrames = elapsed > 24 ? slowFrames + (timeline ? 2 : 1) : Math.max(0, slowFrames - (timeline ? 1 : 2));
      if (!low && slowFrames >= (timeline ? 8 : 14)) {
        low = true;
        resize();
        canvas.dataset.sceneQuality = "reduced";
      }
      const mix = reduced.matches ? 1 : 1 - Math.exp(-elapsed / 148);
      let converging = false;
      const progress = timeline ? timeline.read() * lastChapter : undefined;
      const entry = timeline?.readEntry();
      if (progress !== undefined) writeStageWeights(progress, stages);
      else {
        for (let i = 0; i < stages.length; i++) {
          const target = stageRef.current === i ? 1 : 0;
          stages[i] += (target - stages[i]) * mix;
          if (Math.abs(target - stages[i]) > 0.001) converging = true;
        }
      }
      easedX += ((reduced.matches ? 0 : pointerX) - easedX) * mix;
      easedY += ((reduced.matches ? 0 : pointerY) - easedY) * mix;
      if (!reduced.matches) sceneTime += elapsed / 1000;
      const aspect = width / height;
      // Reversing the scroll restores the same geometry, indicators and signal position.
      const time = progress === undefined ? sceneTime : (entry ?? 1) * 0.8 + progress * 1.6;
      renderer.draw({ stages, pointerX: easedX, pointerY: easedY, time: reduced.matches && progress === undefined ? 0 : time, aspect, entry });
      if (progress !== undefined) {
        const index = Math.round(progress);
        const anchor = renderer.projectStage(index);
        if (anchor) projectionRef.current?.(anchor, index);
      }
      if (!ready) {
        report("ready");
        setReady(true);
      }
      if (!reduced.matches && ((!timeline && at < deadline) || converging || Math.abs(pointerX - easedX) + Math.abs(pointerY - easedY) > 0.002)) {
        frame = requestAnimationFrame(paint);
      } else {
        lastFrame = 0;
      }
    }

    function initialize() {
      idle = 0;
      if (!canvas || disposed || unable || lost || !inView || document.hidden) return;
      if (!width || !height) return;
      try {
        renderer = timeline ? infrastructureRenderer(canvas, { look: "living" }) : infrastructureRenderer(canvas);
      } catch {
        renderer = null;
      }
      if (!renderer) {
        if (timeline && ++attempts < 3) {
          idleTimeout = true;
          idle = window.setTimeout(initialize, 180 * attempts);
          return;
        }
        unable = true;
        report("fallback");
        callbackRef.current?.(false);
        return;
      }
      canvas.dataset.sceneQuality = low ? "reduced" : "normal";
      resize();
      wake();
    }

    function wake(duration = 1400) {
      if (!inView || document.hidden || lost || unable || disposed) return;
      deadline = performance.now() + duration;
      if (renderer && !frame) frame = requestAnimationFrame(paint);
      if (!renderer && !idle) {
        idleTimeout = typeof window.requestIdleCallback !== "function";
        idle = idleTimeout ? window.setTimeout(initialize, 32) : window.requestIdleCallback(initialize, { timeout: 900 });
      }
    }

    function suspend() {
      cancelAnimationFrame(frame);
      frame = 0;
      lastFrame = 0;
      if (!idle) return;
      if (idleTimeout) window.clearTimeout(idle);
      else window.cancelIdleCallback(idle);
      idle = 0;
    }

    function visibility() {
      if (document.hidden) suspend();
      else wake();
    }

    function contextLost(event: Event) {
      event.preventDefault();
      if (!canvas) return;
      lost = true;
      suspend();
      renderer?.dispose();
      renderer = null;
      report("lost");
      setReady(false);
    }

    function contextRestored() {
      lost = false;
      unable = false;
      attempts = 0;
      wake();
    }

    function resetPointer() {
      touchOrigin = null;
      pointerX = 0;
      pointerY = 0;
      wake(750);
    }

    function pointerMove(event: PointerEvent) {
      if (!canvas || reduced.matches || !width || !height) return;
      if (event.pointerType === "touch") {
        if (timeline) return;
        if (touchOrigin === null) return;
        pointerX = Math.min(1, Math.max(-1, (event.clientX - touchOrigin) / 100));
      } else {
        pointerX = Math.max(-1, Math.min(1, (event.offsetX / width) * 2 - 1));
        pointerY = Math.max(-1, Math.min(1, (event.offsetY / height) * 2 - 1));
      }
      wake(450);
    }

    function pointerDown(event: PointerEvent) {
      if (event.pointerType === "touch") touchOrigin = event.clientX;
    }

    const intersection = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
      inView = entries[0]?.isIntersecting ?? false;
      if (inView) wake(2400);
      else suspend();
    }) : null;
    const observer = new ResizeObserver(() => { resize(); wake(600); });
    intersection?.observe(canvas);
    observer.observe(canvas);
    resize();
    document.addEventListener("visibilitychange", visibility);
    reduced.addEventListener("change", resetPointer);
    canvas.addEventListener("webglcontextlost", contextLost);
    canvas.addEventListener("webglcontextrestored", contextRestored);
    canvas.addEventListener("pointermove", pointerMove, { passive: true });
    canvas.addEventListener("pointerdown", pointerDown, { passive: true });
    canvas.addEventListener("pointerleave", resetPointer);
    canvas.addEventListener("pointercancel", resetPointer);
    canvas.addEventListener("pointerup", resetPointer);
    updateRef.current = () => wake(2800);
    const stopTimeline = timeline?.subscribe(() => wake(800));
    wake(2400);

    return () => {
      disposed = true;
      suspend();
      intersection?.disconnect();
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      reduced.removeEventListener("change", resetPointer);
      canvas.removeEventListener("webglcontextlost", contextLost);
      canvas.removeEventListener("webglcontextrestored", contextRestored);
      canvas.removeEventListener("pointermove", pointerMove);
      canvas.removeEventListener("pointerdown", pointerDown);
      canvas.removeEventListener("pointerleave", resetPointer);
      canvas.removeEventListener("pointercancel", resetPointer);
      canvas.removeEventListener("pointerup", resetPointer);
      renderer?.dispose();
      stopTimeline?.();
      updateRef.current = null;
    };
  }, [timeline]);

  return <canvas
    ref={canvasRef}
    className={className}
    aria-hidden="true"
    data-scene-state="waiting"
    style={{ position: "absolute", inset: 0, display: "block", width: "100%", height: "100%", touchAction: "pan-y" }}
  />;
}
