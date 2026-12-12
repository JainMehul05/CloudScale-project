"use client";

import Image from "next/image";
import Link from "next/link";
import { Activity, ArrowUpRight, ScanSearch, Terminal } from "lucide-react";
import { useState } from "react";

const views = [
  { label: "Deployments", icon: Terminal, image: "/atlas/deployment.webp", title: "Every release has a record.", description: "Inspect its revision, operational stages and worker logs before you decide what to do next.", href: "/dashboard/deployments" },
  { label: "Monitoring", icon: Activity, image: "/atlas/monitoring.webp", title: "Know what needs attention.", description: "Follow deployment outcomes, runtime samples and correlated logs from the workloads you own.", href: "/dashboard/monitoring" },
  { label: "Copilot", icon: ScanSearch, image: "/atlas/copilot.webp", title: "Start with the evidence.", description: "Investigate a selected deployment with local inference and review eligible recovery actions before any workload changes.", href: "/dashboard/deployments" },
] as const;

export function ProductShowcase() {
  const [index, setIndex] = useState(0);
  const active = views[index];
  return <div className="atlas-showcase">
    <div className="atlas-showcase-tabs" role="group" aria-label="Explore workspace views">
      {views.map(({ label, icon: Icon }, i) => <button key={label} type="button" onClick={() => setIndex(i)} aria-pressed={index === i}><Icon size={17} aria-hidden="true" />{label}</button>)}
    </div>
    <figure className="atlas-showcase-screen">
      <picture>
        <source media="(max-width: 600px)" srcSet={active.image.replace(".webp", "-mobile.webp")} />
        <Image src={active.image} alt={`CloudScale ${active.label} screen from a local deployment fixture`} width={1260} height={740} sizes="(max-width: 850px) 94vw, 1100px" unoptimized />
      </picture>
      <figcaption>CloudScale workspace · Local fixture</figcaption>
    </figure>
    <div className="atlas-showcase-meta">
      <div><h3>{active.title}</h3><p>{active.description}</p></div>
      <Link className="atlas-link" prefetch={false} href={active.href}>Open {active.label === "Copilot" ? "a deployment" : active.label.toLowerCase()} <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </div>
  </div>;
}
