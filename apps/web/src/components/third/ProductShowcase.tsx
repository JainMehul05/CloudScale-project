"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";

const views = [
  { label: "Deployments", image: "deployment", detail: "Inspect the revision, worker stages and incident details for a release.", href: "/dashboard/deployments", action: "Open deployments" },
  { label: "Monitoring", image: "monitoring", detail: "Read recorded outcomes and available workload samples in their time window.", href: "/dashboard/monitoring", action: "Open monitoring" },
  { label: "Logs", image: "logs", detail: "Filter worker events and open the evidence behind an incident.", href: "/dashboard/logs", action: "Open logs" },
  { label: "Copilot", image: "copilot", detail: "Investigate a release with a local model and review eligible recovery actions.", href: "/dashboard/deployments", action: "Open a deployment" },
] as const;

export function ProductShowcase() {
  const [index, setIndex] = useState(0);
  const active = views[index];
  return <div className="living-showcase">
    <div className="living-showcase-tabs" role="group" aria-label="Explore workspace views">
      {views.map(({ label }, i) => <button key={label} type="button" onClick={() => setIndex(i)} aria-pressed={index === i}>{label}</button>)}
    </div>
    <figure className="living-showcase-screen">
      <picture>
        <source media="(max-width: 650px)" srcSet={`/living/${active.image}-mobile.webp`} />
        <Image src={`/living/${active.image}.webp`} alt={`CloudScale ${active.label} screen from a local deployment fixture`}
          width={1260} height={740} sizes="(max-width: 850px) 94vw, 1120px" unoptimized />
      </picture>
      <figcaption>CloudScale workspace · Local fixture</figcaption>
    </figure>
    <div className="living-showcase-meta">
      <p>{active.detail}</p>
      <Link className="living-underlined" prefetch={false} href={active.href}>{active.action} <ArrowUpRight size={16} aria-hidden="true" /></Link>
    </div>
  </div>;
}
