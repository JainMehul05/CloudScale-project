"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { Box, GitBranch, Radio } from "lucide-react";

const stages = [
  {
    key: "source",
    label: "Source",
    icon: GitBranch,
    heading: "Pin a revision",
    description: "Every build begins from a specific GitHub revision.",
    artifact: "Git checkout",
    event: "Fetch source from GitHub",
  },
  {
    key: "build",
    label: "Build",
    icon: Box,
    heading: "Package the application",
    description: "Image layers package the application and its dependencies.",
    artifact: "Docker image",
    event: "Build image from checked-out source",
  },
  {
    key: "runtime",
    label: "Release",
    icon: Radio,
    heading: "Verify the running container",
    description: "The deployment is marked running after health checks pass.",
    artifact: "Docker workload",
    event: "Start container and verify readiness",
  },
] as const;

const imagePath = (key: string, size: number) => `/release-record/${key}-${size}.webp`;

export function ReleaseDiagram() {
  const [active, setActive] = useState(1);
  const [visited, setVisited] = useState([1]);
  const [displayed, setDisplayed] = useState(1);
  const [artwork, setArtwork] = useState<Partial<Record<number, "ready" | "failed">>>({});
  const requested = useRef(1);
  const stage = stages[active];

  function select(index: number) {
    requested.current = index;
    setActive(index);
    if (artwork[index] === "ready") setDisplayed(index);
    setVisited((previous) => previous.includes(index) ? previous : [...previous, index]);
  }

  function finishArtwork(index: number, state: "ready" | "failed") {
    setArtwork((previous) => ({ ...previous, [index]: state }));
    if (state === "ready" && requested.current === index) setDisplayed(index);
  }

  return (
    <figure className="release-diagram" aria-labelledby="release-example-title">
      <div className="release-diagram-head">
        <span id="release-example-title">Source to runtime</span>
        <span>Interactive example</span>
      </div>
      <div className="release-diagram-art">
        <div className="release-diagram-fallback" aria-hidden="true"><i /><i /><i /></div>
        <noscript><style>{`
          .release-diagram-art picture { display: none; }
          .release-diagram-fallback::after { content: ""; position: absolute; inset: 0; background: url(/release-record/build-1200.webp) 50% 54% / cover; }
          @media (max-width: 550px) { .release-diagram-fallback::after { background-image: url(/release-record/build-600.webp); } }
        `}</style></noscript>
        {visited.map((index) => {
          const image = stages[index];
          return (
            <picture key={image.key} data-active={index === displayed && artwork[index] !== "failed"}>
              <source media="(max-width: 550px)" srcSet={`${imagePath(image.key, 600)} 1x, ${imagePath(image.key, 1200)} 2x`} />
              <Image
                alt=""
                src={imagePath(image.key, 1200)}
                width={1200}
                height={840}
                loading="eager"
                fetchPriority={index === 1 ? "high" : "auto"}
                onLoad={() => finishArtwork(index, "ready")}
                onError={() => finishArtwork(index, "failed")}
                unoptimized
              />
            </picture>
          );
        })}
        {artwork[active] === "failed" ? (
          <span className="release-art-state" role="status">Stage image unavailable</span>
        ) : active !== displayed && (
          <span className="release-art-state" role="status">Loading stage image</span>
        )}
      </div>
      <div className="release-stage-buttons" role="group" aria-label="Example deployment stage">
        {stages.map(({ label, icon: Icon }, index) => (
          <button type="button" key={label} aria-pressed={active === index} aria-controls="release-stage-record" onClick={() => select(index)}>
            <Icon size={16} aria-hidden="true" />
            {label}
            <span className="release-stage-index" aria-hidden="true">0{index + 1}</span>
          </button>
        ))}
      </div>
      <figcaption className="release-diagram-caption" id="release-stage-record" aria-live="polite" aria-atomic="true">
        <div className="release-stage-caption">
          <strong>{stage.heading}</strong>
          <span>{stage.description}</span>
        </div>
        <dl className="release-artifact">
          <div><dt>Artifact</dt><dd>{stage.artifact}</dd></div>
          <div><dt>Worker action</dt><dd>{stage.event}</dd></div>
        </dl>
      </figcaption>
    </figure>
  );
}
