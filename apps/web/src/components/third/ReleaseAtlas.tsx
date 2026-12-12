"use client";

import dynamic from "next/dynamic";
import { Activity, Box, GitBranch, RotateCcw, ScanSearch, Server } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { lifecycle } from "./lifecycle";

const InfrastructureScene = dynamic(() => import("./InfrastructureScene"), { ssr: false });
const icons = [GitBranch, Box, Server, Activity, ScanSearch, RotateCcw];

export function ReleaseAtlas() {
  const [stage, setStage] = useState(0);
  const [enabled, setEnabled] = useState(false);
  const [ready, setReady] = useState(false);
  const scene = useRef<HTMLDivElement>(null);
  const selected = lifecycle[stage];

  useEffect(() => {
    const element = scene.current;
    if (!element) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    let near = false;
    const update = () => setEnabled(near && !preference.matches && !connection?.saveData);
    const observer = new IntersectionObserver(([entry]) => { near ||= entry.isIntersecting; update(); }, { rootMargin: "100px" });
    observer.observe(element);
    preference.addEventListener("change", update);
    return () => { observer.disconnect(); preference.removeEventListener("change", update); };
  }, []);

  return <div className="atlas-experience" id="atlas">
    <div className="atlas-volume" ref={scene} data-ready={enabled && ready} data-stage={stage}>
      <div className="atlas-grid" aria-hidden="true" />
      <picture className="atlas-fallback">
        <source media="(max-width: 600px)" srcSet={`/atlas/stage-${stage}-600.webp`} />
        <img src={`/atlas/stage-${stage}-1200.webp`} alt="" width={1200} height={600} decoding="async" />
      </picture>
      {enabled && <InfrastructureScene stage={stage} className="atlas-canvas" onReadyChange={setReady} />}
      <div className="atlas-volume-caption"><span aria-hidden="true" /> Illustrated deployment</div>
      <div className="atlas-volume-label" aria-hidden="true">{selected.kind}</div>
    </div>
    <div className="atlas-stage-layout">
      <div className="atlas-stage-controls" role="group" aria-label="Explore deployment stages">
        {lifecycle.map(({ name }, index) => {
          const Icon = icons[index];
          return <button key={name} type="button" aria-pressed={stage === index} onClick={() => setStage(index)}>
            <Icon size={17} strokeWidth={1.65} aria-hidden="true" /><span>{name}</span>
          </button>;
        })}
      </div>
      <div className="atlas-stage-description" aria-live="polite">
        <strong>{selected.title}</strong><p>{selected.body}</p>
      </div>
    </div>
  </div>;
}
