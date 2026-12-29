"use client";

import Image from "next/image";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  Copy,
  FileText,
  Pause,
  Play,
  RotateCcw,
  ScanLine,
  Search,
  ShieldCheck,
  XCircle,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useEffect, useState } from "react";

type ViewKey = "deployments" | "monitoring" | "logs" | "copilot";

const views: {
  key: ViewKey;
  label: string;
  icon: typeof Boxes;
  image: string;
  detail: string;
  href: string;
  action: string;
  inspect: string[];
}[] = [
  {
    key: "deployments",
    label: "Deployments",
    icon: Boxes,
    image: "deployment",
    detail: "Follow a revision across worker stages, inspect runtime health and jump straight to incident context.",
    href: "/dashboard/deployments",
    action: "Open deployments",
    inspect: ["Exact Git revision and branch", "Recorded worker stage outcomes", "Lifecycle and recovery controls"],
  },
  {
    key: "monitoring",
    label: "Monitoring",
    icon: Activity,
    image: "monitoring",
    detail: "Read recorded deployment outcomes and available CPU/memory samples in a selected time window.",
    href: "/dashboard/monitoring",
    action: "Open monitoring",
    inspect: ["Zero vs missing sample clarity", "Interactive interval readout", "Time-window outcome trends"],
  },
  {
    key: "logs",
    label: "Logs",
    icon: FileText,
    image: "logs",
    detail: "Filter worker events by severity, search messages and expand full trace context without leaving the release.",
    href: "/dashboard/logs",
    action: "Open logs",
    inspect: ["Severity filtering and search", "Pause/resume stream inspection", "Trace ID and deployment link"],
  },
  {
    key: "copilot",
    label: "Copilot",
    icon: ScanLine,
    image: "copilot",
    detail: "Trace a build failure to confirmed worker logs and review explicit human-approved recovery actions.",
    href: "/dashboard/deployments",
    action: "Open a deployment",
    inspect: ["Confirmed facts vs unknowns", "Inline cited evidence", "Approval-gated rollback preview"],
  },
];

const pipelineStages = [
  { name: "Queue", status: "recorded", time: "13:25:39", duration: "0.4s", detail: "Job enqueued on deployment-queue for commit b623db9a (main).", event: "queue.enqueued" },
  { name: "Clone", status: "recorded", time: "13:25:40", duration: "1.8s", detail: "Shallow clone verified against GitHub App installation token.", event: "git.checkout" },
  { name: "Detect", status: "recorded", time: "13:25:42", duration: "0.6s", detail: "Dockerfile detected at repository root. Secrets excluded from build context.", event: "build.detect" },
  { name: "Build", status: "recorded", time: "13:25:43", duration: "9.4s", detail: "Multi-stage image built and tagged cloudscale/demo-api:b623db9a.", event: "docker.build" },
  { name: "Start", status: "recorded", time: "13:25:52", duration: "2.1s", detail: "Hardened container started with read-only rootfs and 512 MB limit.", event: "docker.start" },
  { name: "Health", status: "ready", time: "13:25:55", duration: "1.2s", detail: "HTTP readiness check returned 200 OK on internal port 3000.", event: "health.ok" },
] as const;

const telemetrySeries = {
  "6h": [
    { label: "08:00", cpu: 14, mem: 38, releases: 0 },
    { label: "09:00", cpu: 18, mem: 41, releases: 1 },
    { label: "10:00", cpu: 26, mem: 46, releases: 0 },
    { label: "11:00", cpu: 22, mem: 44, releases: 0 },
    { label: "12:00", cpu: 31, mem: 52, releases: 2 },
    { label: "13:00", cpu: 19, mem: 43, releases: 1 },
  ],
  "24h": [
    { label: "16:00", cpu: 16, mem: 39, releases: 1 },
    { label: "20:00", cpu: 24, mem: 45, releases: 0 },
    { label: "00:00", cpu: 11, mem: 35, releases: 0 },
    { label: "04:00", cpu: 10, mem: 34, releases: 0 },
    { label: "08:00", cpu: 29, mem: 51, releases: 2 },
    { label: "12:00", cpu: 21, mem: 44, releases: 1 },
  ],
} as const;

const baseLogs = [
  { id: "l1", time: "13:25:40", level: "INFO", message: "Cloned repository at exact revision b623db9a (main)", trace: "trace_8f2a10c4" },
  { id: "l2", time: "13:25:43", level: "INFO", message: "Excluding .git, node_modules and .env* from build context", trace: "trace_8f2a10c4" },
  { id: "l3", time: "13:25:49", level: "WARN", message: "Layer cache miss on RUN npm ci — rebuilding dependencies", trace: "trace_8f2a10c4" },
  { id: "l4", time: "13:25:52", level: "INFO", message: "Container created with read-only rootfs (512 MB, 0.5 CPU)", trace: "trace_8f2a10c4" },
  { id: "l5", time: "13:25:54", level: "ERROR", message: "Probe 1/3 timed out waiting on port 3000 (cold start)", trace: "trace_8f2a10c4" },
  { id: "l6", time: "13:25:55", level: "INFO", message: "Readiness probe passed (200 OK) · release marked RUNNING", trace: "trace_8f2a10c4" },
] as const;

const streamExtras = [
  { id: "l7", time: "13:26:08", level: "INFO", message: "OTLP batch exported (12 spans, 42 ms latency)", trace: "trace_9c14b2e1" },
  { id: "l8", time: "13:26:15", level: "WARN", message: "Memory usage reached 52% of container limit during warmup", trace: "trace_9c14b2e1" },
] as const;

function DeploymentsDemo() {
  const [stage, setStage] = useState(5);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setStage((current) => {
        if (current >= pipelineStages.length - 1) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, 650);
    return () => clearInterval(timer);
  }, [playing]);

  const current = pipelineStages[stage];
  const progress = Math.round(((stage + 1) / pipelineStages.length) * 100);

  return (
    <div className="ps-demo" aria-label="Interactive deployment pipeline fixture">
      <div className="ps-demo-head">
        <div>
          <p className="ps-eyebrow">Synthetic release · #b623db9a</p>
          <h3>demo-api <span className="ps-chip ps-chip-ok">RUNNING</span></h3>
        </div>
        <button
          type="button"
          className="ps-pill-btn"
          onClick={() => {
            if (playing) {
              setPlaying(false);
            } else {
              if (stage >= pipelineStages.length - 1) setStage(0);
              setPlaying(true);
            }
          }}
        >
          {playing ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          {playing ? "Pause replay" : stage === pipelineStages.length - 1 ? "Replay stages" : "Play stages"}
        </button>
      </div>
      <div className="ps-progress-bar" aria-hidden="true"><i style={{ transform: `scaleX(${progress / 100})` }} /></div>
      <ol className="ps-pipeline" aria-label="Select deployment stage">
        {pipelineStages.map((item, idx) => (
          <li key={item.name} data-state={idx < stage ? "done" : idx === stage ? "active" : "pending"}>
            <button type="button" aria-pressed={idx === stage} onClick={() => { setPlaying(false); setStage(idx); }}>
              <span className="ps-stage-dot" aria-hidden="true" />
              <strong>{item.name}</strong>
              <small>{item.duration}</small>
            </button>
          </li>
        ))}
      </ol>
      <div className="ps-stage-detail" role="status" aria-live="polite">
        <div className="ps-stage-meta">
          <code>{current.event}</code>
          <span>{current.time}</span>
          <span>Stage {stage + 1} / {pipelineStages.length}</span>
        </div>
        <p>{current.detail}</p>
      </div>
    </div>
  );
}

function MonitoringDemo() {
  const [windowKey, setWindowKey] = useState<"6h" | "24h">("6h");
  const [selected, setSelected] = useState(4);
  const series = telemetrySeries[windowKey];
  const point = series[selected] ?? series[series.length - 1];
  const xAt = (idx: number) => 24 + idx * (352 / (series.length - 1));
  const yCpu = (v: number) => 118 - v * 1.9;
  const yMem = (v: number) => 118 - v * 1.45;
  const cpuLine = series.map((s, i) => `${xAt(i)},${yCpu(s.cpu)}`).join(" ");
  const memLine = series.map((s, i) => `${xAt(i)},${yMem(s.mem)}`).join(" ");

  return (
    <div className="ps-demo" aria-label="Interactive monitoring telemetry fixture">
      <div className="ps-demo-head">
        <div>
          <p className="ps-eyebrow">Synthetic workload telemetry</p>
          <h3>CPU &amp; Memory profile</h3>
        </div>
        <div className="ps-toggle-group" role="group" aria-label="Time window">
          {(["6h", "24h"] as const).map((key) => (
            <button key={key} type="button" aria-pressed={windowKey === key} onClick={() => setWindowKey(key)}>
              {key}
            </button>
          ))}
        </div>
      </div>
      <div className="ps-chart-wrap">
        <svg viewBox="0 0 400 132" role="img" aria-label={`Synthetic CPU and memory chart for ${windowKey}`}>
          <line x1="24" y1="22" x2="376" y2="22" className="ps-grid-line" />
          <line x1="24" y1="70" x2="376" y2="70" className="ps-grid-line" />
          <line x1="24" y1="118" x2="376" y2="118" className="ps-grid-line" />
          <line x1={xAt(selected)} y1="16" x2={xAt(selected)} y2="118" className="ps-cursor-line" />
          <polyline points={memLine} className="ps-line-mem" />
          <polyline points={cpuLine} className="ps-line-cpu" />
          {series.map((s, i) => (
            <g key={s.label}>
              <circle cx={xAt(i)} cy={yCpu(s.cpu)} r={i === selected ? 4.5 : 3} className="ps-dot-cpu" />
              <circle cx={xAt(i)} cy={yMem(s.mem)} r={i === selected ? 4 : 2.5} className="ps-dot-mem" />
              <rect
                x={xAt(i) - 28}
                y="0"
                width="56"
                height="132"
                fill="transparent"
                className="ps-hit"
                onMouseEnter={() => setSelected(i)}
                onClick={() => setSelected(i)}
              />
            </g>
          ))}
        </svg>
        <div className="ps-chart-ticks" role="group" aria-label="Select telemetry sample">
          {series.map((s, i) => (
            <button key={s.label} type="button" aria-pressed={selected === i} onClick={() => setSelected(i)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>
      <dl className="ps-stats" aria-live="polite">
        <div><dt>Interval</dt><dd>{point.label}</dd></div>
        <div><dt>CPU</dt><dd className="ps-accent">{point.cpu}%</dd></div>
        <div><dt>Memory</dt><dd>{point.mem}% of 512 MB</dd></div>
        <div><dt>Releases</dt><dd>{point.releases}</dd></div>
      </dl>
    </div>
  );
}

function LogsDemo() {
  const [level, setLevel] = useState<"ALL" | "INFO" | "WARN" | "ERROR">("ALL");
  const [query, setQuery] = useState("");
  const [streaming, setStreaming] = useState(false);
  const [extraCount, setExtraCount] = useState(0);
  const [expanded, setExpanded] = useState<string | null>("l5");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!streaming) return;
    const id = setInterval(() => {
      setExtraCount((n) => (n < streamExtras.length ? n + 1 : 0));
    }, 1500);
    return () => clearInterval(id);
  }, [streaming]);

  const rows = [...baseLogs, ...streamExtras.slice(0, extraCount)].filter((row) => {
    const okLevel = level === "ALL" || row.level === level;
    const okQuery = !query.trim() || row.message.toLowerCase().includes(query.trim().toLowerCase());
    return okLevel && okQuery;
  });

  async function copyVisible() {
    const text = rows.map((r) => `${r.time} [${r.level}] ${r.message}`).join("\n");
    try { await navigator.clipboard.writeText(text); } catch { /* Optional in sandboxed contexts */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  }

  return (
    <div className="ps-demo" aria-label="Interactive logs explorer fixture">
      <div className="ps-demo-head">
        <label className="ps-search">
          <Search size={13} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter synthetic log events..."
            aria-label="Filter synthetic log events"
          />
        </label>
        <div className="ps-toggle-group" role="group" aria-label="Severity filter">
          {(["ALL", "INFO", "WARN", "ERROR"] as const).map((lvl) => (
            <button key={lvl} type="button" aria-pressed={level === lvl} onClick={() => setLevel(lvl)}>
              {lvl}
            </button>
          ))}
        </div>
        <button type="button" className="ps-pill-btn" onClick={() => setStreaming((v) => !v)} aria-pressed={streaming}>
          {streaming ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
          {streaming ? "Pause" : "Stream"}
        </button>
        <button type="button" className="ps-icon-btn" onClick={copyVisible} aria-label="Copy visible logs" title="Copy visible logs">
          {copied ? <CheckCircle2 size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
        </button>
      </div>
      <ul className="ps-log-list">
        {rows.length === 0 ? (
          <li className="ps-log-empty">No synthetic events match the current filter.</li>
        ) : (
          rows.map((row) => (
            <li key={row.id} data-level={row.level}>
              <button type="button" aria-expanded={expanded === row.id} onClick={() => setExpanded(expanded === row.id ? null : row.id)}>
                <time>{row.time}</time>
                <span className="ps-log-level">{row.level}</span>
                <code>{row.message}</code>
                <ChevronRight size={13} aria-hidden="true" />
              </button>
              {expanded === row.id && (
                <div className="ps-log-trace">
                  <span>Trace: <code>{row.trace}</code></span>
                  <span>Source: <code>worker / demo-api</code></span>
                </div>
              )}
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

function CopilotDemo() {
  const [citeOpen, setCiteOpen] = useState(true);
  const [approval, setApproval] = useState<"idle" | "approved" | "rejected">("idle");

  return (
    <div className="ps-demo" aria-label="Interactive AI Copilot and recovery fixture">
      <div className="ps-demo-head">
        <div>
          <p className="ps-eyebrow">Synthetic investigation · Fixture only</p>
          <h3>Build failure traced to Dockerfile step 4</h3>
        </div>
        <span className="ps-chip ps-chip-err">FAILED</span>
      </div>
      <div className="ps-copilot-finding">
        <p className="ps-finding-label">Confirmed fact</p>
        <p>
          Docker rejected <code>COPY .env.production ./</code> because <code>.env*</code> is excluded from the build context.
          <button type="button" className="ps-cite-btn" aria-expanded={citeOpen} onClick={() => setCiteOpen((v) => !v)}>
            [log:14]
          </button>
        </p>
        {citeOpen && (
          <pre className="ps-cite-box">13:18:44 ERROR Step 4/8 : COPY .env.production ./{"\n"}13:18:44 ERROR COPY failed: file not found in build context (.dockerignore)</pre>
        )}
        <p className="ps-finding-muted"><strong>Unknown:</strong> Whether runtime secrets are already configured in Production environment variables.</p>
      </div>
      <div className="ps-approval-card">
        <div>
          <p className="ps-finding-label"><ShieldCheck size={13} aria-hidden="true" /> Human-approved recovery preview</p>
          <p>Rebuild previous verified revision <code>a41c80f2</code> (does not revert DB schema or env vars).</p>
        </div>
        {approval === "idle" ? (
          <div className="ps-approval-actions">
            <button type="button" className="ps-pill-btn ps-pill-primary" onClick={() => setApproval("approved")}>Approve preview</button>
            <button type="button" className="ps-pill-btn" onClick={() => setApproval("rejected")}>Decline</button>
          </div>
        ) : (
          <div className="ps-approval-outcome" role="status" aria-live="polite">
            {approval === "approved" ? (
              <span><CheckCircle2 size={14} aria-hidden="true" /> Simulated approval recorded — worker rebuild queued (fixture only).</span>
            ) : (
              <span><XCircle size={14} aria-hidden="true" /> Recovery declined — no action executed (fixture only).</span>
            )}
            <button type="button" className="ps-icon-btn" onClick={() => setApproval("idle")} aria-label="Reset recovery preview">
              <RotateCcw size={13} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export function ProductShowcase() {
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<"interactive" | "capture">("interactive");
  const [zoomed, setZoomed] = useState(false);
  const active = views[index];

  return (
    <div className="living-showcase">
      <div className="living-showcase-tabs" role="group" aria-label="Explore workspace views">
        {views.map(({ label, icon: Icon }, i) => (
          <button
            key={label}
            type="button"
            onClick={() => {
              setIndex(i);
              setZoomed(false);
            }}
            aria-pressed={index === i}
          >
            <Icon size={16} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>
      <div className="premium-showcase-grid">
        <figure className="living-showcase-screen" data-field-hover>
          <div className="premium-screen-toolbar">
            <span>{active.label}<span className="ps-toolbar-detail"> / {mode === "interactive" ? "Interactive synthetic fixture" : "Recorded capture"}</span></span>
            <div className="ps-toolbar-actions">
              <div className="ps-mode-switch" role="group" aria-label="Showcase display mode">
                <button type="button" aria-pressed={mode === "interactive"} onClick={() => { setMode("interactive"); setZoomed(false); }}>Interactive</button>
                <button type="button" aria-pressed={mode === "capture"} onClick={() => setMode("capture")}>Capture</button>
              </div>
              {mode === "capture" && (
                <button
                  type="button"
                  aria-pressed={zoomed}
                  aria-label={zoomed ? "Fit workspace view" : "Magnify workspace view"}
                  onClick={() => setZoomed(!zoomed)}
                >
                  {zoomed ? <ZoomOut size={17} /> : <ZoomIn size={17} />}
                </button>
              )}
            </div>
          </div>
          {mode === "interactive" ? (
            <div className="ps-demo-stage" key={active.key}>
              {active.key === "deployments" && <DeploymentsDemo />}
              {active.key === "monitoring" && <MonitoringDemo />}
              {active.key === "logs" && <LogsDemo />}
              {active.key === "copilot" && <CopilotDemo />}
            </div>
          ) : (
            <div
              className="premium-screen-viewport"
              data-zoomed={zoomed}
              tabIndex={zoomed ? 0 : undefined}
              aria-label={zoomed ? "Scrollable magnified workspace screenshot" : undefined}
            >
              <picture>
                <source media="(max-width: 650px)" srcSet={`/living/${active.image}-mobile.webp`} />
                <Image
                  src={`/living/${active.image}.webp`}
                  alt={`CloudScale ${active.label} screen from a local deployment fixture`}
                  width={1260}
                  height={740}
                  sizes="(max-width: 850px) 94vw, 1120px"
                  unoptimized
                />
              </picture>
            </div>
          )}
          <figcaption>
            {mode === "interactive"
              ? "Synthetic client-side fixture · No live backend requests or real inference"
              : "Captured CloudScale workspace · Local fixture"}
          </figcaption>
        </figure>
        <div className="living-showcase-meta">
          <div>
            <h3>{active.label}</h3>
            <p>{active.detail}</p>
            <ul>
              {active.inspect.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
          <Link className="living-underlined" prefetch={false} href={active.href}>
            {active.action} <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
