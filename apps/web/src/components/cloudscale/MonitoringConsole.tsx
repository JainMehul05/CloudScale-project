"use client";

import Link from "next/link";
import { Activity, AlertTriangle, ArrowLeft, ArrowRight, ArrowUpRight, ChevronDown, Clock3, Copy, Cpu, Pause, Play, RotateCw, Search, Terminal } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { monitoringLogs, monitoringOverview, MonitoringWindow } from "@/lib/monitoring";
import { DashboardLayout } from "./DashboardLayout";

type Overview = Awaited<ReturnType<typeof monitoringOverview>>;
type Logs = NonNullable<Awaited<ReturnType<typeof monitoringLogs>>>;
type Result = { endpoint: string; revision: number; data?: Overview | Logs; error?: string };
const ranges: MonitoringWindow[] = ["15m", "1h", "6h", "24h"];
const rangeLabels: Record<MonitoringWindow, string> = { "15m": "Last 15 min", "1h": "Last hour", "6h": "Last 6 hours", "24h": "Last 24 hours" };
const time = (value: string | Date) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const preciseTime = (value: string | Date) => new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const dateTime = (value: string | Date) => new Date(value).toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const deploymentPath = (id: string) => "/dashboard/deployments/" + encodeURIComponent(id);
const logsPath = (id: string) => "/dashboard/logs?deploymentId=" + encodeURIComponent(id);
const statusText = (status: string) => status.charAt(0) + status.slice(1).toLowerCase().replaceAll("_", " ");

function Trend({ timeline, generatedAt }: Pick<Overview, "timeline" | "generatedAt">) {
  const [selected, setSelected] = useState<number>();
  const bars = useRef<(HTMLButtonElement | null)[]>([]);
  const peak = Math.max(1, ...timeline.map((item) => item.succeeded + item.failed + item.other));
  const shown = timeline[selected ?? timeline.length - 1];
  const middle = timeline[Math.floor(timeline.length / 2)];

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const last = timeline.length - 1;
    const next = { ArrowLeft: Math.max(0, index - 1), ArrowRight: Math.min(last, index + 1), Home: 0, End: last }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    bars.current[next]?.focus();
  }

  return (
    <figure className="atlas-trend" aria-labelledby="atlas-outcomes">
      <div className="atlas-chart-key">
        <span className="atlas-good">Succeeded</span>
        <span className="atlas-incident">Failed</span>
        <span className="atlas-other">Other</span>
      </div>
      <div className="atlas-chart">
        <div className="atlas-chart-axis" aria-hidden="true"><span>{peak}</span><span>0</span></div>
        <div className="atlas-chart-field" role="group" aria-label="Deployment counts per time interval">
          {timeline.map((item, index) => {
            const label = time(item.from) + ", " + item.succeeded + " succeeded, " + item.failed + " failed, " + item.other + " other";
            return <button type="button" key={item.from} ref={(node) => { bars.current[index] = node; }}
              className="atlas-chart-bar" aria-label={label} aria-pressed={index === (selected ?? timeline.length - 1)}
              tabIndex={index === (selected ?? timeline.length - 1) ? 0 : -1}
              onKeyDown={(event) => moveFocus(event, index)} onClick={() => setSelected(index)} onFocus={() => setSelected(index)}>
              <span aria-hidden="true" className="atlas-chart-stack">
                <i className="atlas-good" style={{ flexBasis: (item.succeeded / peak * 100) + "%" }} />
                <i className="atlas-incident" style={{ flexBasis: (item.failed / peak * 100) + "%" }} />
                <i className="atlas-other" style={{ flexBasis: (item.other / peak * 100) + "%" }} />
              </span>
            </button>;
          })}
        </div>
      </div>
      <div className="atlas-chart-hours" aria-hidden="true">
        <time dateTime={timeline[0].from}>{time(timeline[0].from)}</time>
        <time dateTime={middle.from}>{time(middle.from)}</time>
        <time dateTime={generatedAt}>{time(generatedAt)}</time>
      </div>
      <figcaption className="atlas-chart-selection">
        <time dateTime={shown.from}>{dateTime(shown.from)}</time>
        <span>{shown.succeeded} succeeded · {shown.failed} failed · {shown.other} other</span>
      </figcaption>
    </figure>
  );
}

function ResourceHistory({ samples }: { samples: Overview["resources"][number]["samples"] }) {
  const history = [...samples].sort((a, b) => a.at - b.at);
  const [selectedAt, setSelectedAt] = useState<number>();
  const selected = history.find(sample => sample.at === selectedAt) ?? history[history.length - 1];
  const available = history.length > 1;
  const start = history[0].at;
  const duration = Math.max(1, history[history.length - 1].at - start);
  const cpuFloor = Math.max(100, ...history.map(sample => sample.cpuPercent));
  const marker = 3 + 154 * (selected.at - start) / duration;
  const points = (values: number[], maximum: number) => values.map((value, index) =>
    String(3 + 154 * (history[index].at - start) / duration) + "," + String(37 - 34 * value / maximum)).join(" ");

  return <details className="atlas-resource-history">
    <summary>Inspect {history.length} recorded {history.length === 1 ? "sample" : "samples"} <ChevronDown size={13} aria-hidden="true" /></summary>
    {available && <div className="atlas-resource-graphs">
      <figure><figcaption>CPU · {cpuFloor.toFixed(0)}% scale</figcaption>
        <svg viewBox="0 0 160 40" role="img" aria-label="Recorded CPU utilization over time">
          <path d="M3 37H157M3 20H157M3 3H157" className="atlas-history-grid" />
          <polyline points={points(history.map(sample => sample.cpuPercent), cpuFloor)} />
          <line x1={marker} x2={marker} y1="3" y2="37" />
        </svg></figure>
      <figure><figcaption>Memory · limit utilization</figcaption>
        <svg viewBox="0 0 160 40" role="img" aria-label="Recorded memory utilization relative to container limit">
          <path d="M3 37H157M3 20H157M3 3H157" className="atlas-history-grid" />
          <polyline points={points(history.map(sample => Math.min(100, sample.memoryBytes / sample.limitBytes * 100)), 100)} />
          <line x1={marker} x2={marker} y1="3" y2="37" />
        </svg></figure>
      <div className="atlas-resource-scrubber">
        <label>Recorded sample <input type="range" min={0} max={history.length - 1}
          value={history.indexOf(selected)} aria-valuetext={dateTime(new Date(selected.at))}
          onChange={event => setSelectedAt(history[Number(event.target.value)].at)} />
        </label>
        <span>{preciseTime(new Date(start))}–{preciseTime(new Date(history[history.length - 1].at))}</span>
      </div>
    </div>}
    <p className="atlas-resource-reading"><time dateTime={new Date(selected.at).toISOString()}>{dateTime(new Date(selected.at))}</time>
      <strong>{selected.cpuPercent.toFixed(1)}% CPU · {Math.round(selected.memoryBytes / 1048576)} MiB memory</strong></p>
  </details>;
}

function OverviewPanel({ data }: { data: Overview }) {
  const counters = [
    { title: "Running", value: data.counts.RUNNING ?? 0, icon: Activity, kind: "good", scope: "All projects" },
    { title: "Failed", value: data.counts.FAILED ?? 0, icon: AlertTriangle, kind: "incident", scope: "All projects" },
    { title: "Queued", value: data.counts.QUEUED ?? 0, icon: Terminal, kind: "signal", scope: "All projects" },
    { title: "P95 processing time", value: data.durationP95 === null ? "—" : (data.durationP95 / 1000).toFixed(1) + " s", icon: Clock3, kind: "signal", scope: "Selected range" },
  ];
  return (
    <>
      <dl className="atlas-metric-rail" aria-label="Deployment metrics">
        {counters.map(({ title, value, icon: Icon, kind, scope }) => (
          <div className={"atlas-metric atlas-" + kind} key={title}>
            <dt>{title}<Icon size={16} aria-hidden="true" /></dt>
            <dd>{value}<span>{scope}</span></dd>
          </div>
        ))}
      </dl>
      <div className="atlas-observation-grid">
        <section className="atlas-panel atlas-outcomes" aria-labelledby="atlas-outcomes">
          <header className="atlas-panel-heading">
            <div><h2 id="atlas-outcomes">Deployment outcomes</h2><p>By creation time in the selected range</p></div>
            <Activity size={20} aria-hidden="true" />
          </header>
          {data.deployments.length
            ? <Trend timeline={data.timeline} generatedAt={data.generatedAt} />
            : <div className="atlas-empty atlas-empty-chart"><Activity size={24} aria-hidden="true" /><p>No deployments in this time range.</p></div>}
          {data.truncated && <p className="atlas-note">Showing the latest 500 deployments in this range.</p>}
        </section>
        <section className="atlas-panel atlas-failures" aria-labelledby="atlas-failures">
          <header className="atlas-panel-heading">
            <div><h2 id="atlas-failures">Recent failures</h2><p>In the selected range</p></div>
            <span className="atlas-count">{data.failures.length}</span>
          </header>
          {data.failures.length ? <ul className="atlas-failure-list">
            {data.failures.map((row) => {
              const failedAt = row.failedAt ?? row.createdAt;
              return <li key={row.id}>
                <AlertTriangle size={15} aria-hidden="true" className="atlas-incident" />
                <div>
                  <Link href={deploymentPath(row.id)}>{row.project.name}</Link>
                  <time dateTime={new Date(failedAt).toISOString()}>{dateTime(failedAt)}</time>
                </div>
                <Link className="atlas-minilink" href={logsPath(row.id)} aria-label={"Explore failure logs for " + row.project.name}>Logs<ArrowUpRight size={13} aria-hidden="true" /></Link>
              </li>;
            })}
          </ul> : <div className="atlas-empty"><p>No failed deployments in this time range.</p></div>}
        </section>
      </div>
      {data.resources?.length > 0 && <section className="atlas-panel" aria-labelledby="atlas-resources">
        <header className="atlas-panel-heading">
          <div><h2 id="atlas-resources">Workload resources</h2><p>Latest container samples and recorded history</p></div>
          <Cpu size={20} aria-hidden="true" />
        </header>
        <ul className="atlas-resources">
          {data.resources.map((row) => {
            const [sample] = row.samples;
            const percent = Math.round(Math.min(1, sample.memoryBytes / sample.limitBytes) * 100);
            const memory = Math.round(sample.memoryBytes / 1048576) + " / " + Math.round(sample.limitBytes / 1048576) + " MiB";
            return <li key={row.id}>
              <div><Link href={deploymentPath(row.id)}>{row.projectName} <code>Release {row.id.slice(0, 8)}</code></Link>
                <time dateTime={new Date(sample.at).toISOString()}>{dateTime(new Date(sample.at))}</time></div>
              <p><span>CPU</span> <strong>{sample.cpuPercent.toFixed(1)}%</strong></p>
              <div className="atlas-resource-memory">
                <span>Memory</span><strong>{memory}</strong>
                <div className="atlas-resource-track" aria-hidden="true"><i style={{ width: percent + "%" }} /></div>
              </div>
              <ResourceHistory samples={row.samples} />
            </li>;
          })}
        </ul>
      </section>}
      <section className="atlas-panel" aria-labelledby="atlas-recent">
        <header className="atlas-panel-heading">
          <div><h2 id="atlas-recent">Recent deployments</h2></div>
          <Link className="atlas-minilink" href="/dashboard/deployments">All deployments<ArrowRight size={15} aria-hidden="true" /></Link>
        </header>
        {data.deployments.length ? <ul className="atlas-releases">
          {data.deployments.map((row) => <li key={row.id}>
            <Link href={deploymentPath(row.id)}>{row.project.name}<ArrowUpRight size={14} aria-hidden="true" /></Link>
            <span className="atlas-environment">{statusText(row.environment)}</span>
            <span className={"atlas-state atlas-state-" + row.status.toLowerCase()}>{statusText(row.status)}</span>
            <time dateTime={new Date(row.createdAt).toISOString()}>{dateTime(row.createdAt)}</time>
          </li>)}
        </ul> : <div className="atlas-empty"><p>Deploy a project to start collecting activity.</p></div>}
      </section>
    </>
  );
}

function LogEntries({ data, page, live, copyStatus, onCopy, onOlder, onNewer }: {
  data: Logs; page: number; live: boolean; copyStatus: string;
  onCopy: (message: string) => void; onOlder: (cursor: string) => void; onNewer: () => void;
}) {
  return <section className="atlas-panel atlas-terminal" aria-labelledby="atlas-log-entries">
    <header className="atlas-panel-heading">
      <div className="atlas-terminal-label"><Terminal size={20} aria-hidden="true" />
        <div><h2 id="atlas-log-entries">Deployment logs</h2><p>{data.logs.length} {data.logs.length === 1 ? "entry" : "entries"} on this page</p></div>
      </div>
      {live && <span className="atlas-live-status">Updates every 10 s</span>}
    </header>
    {data.logs.length ? <>
      <div className="atlas-log-columns" aria-hidden="true"><span>Timestamp</span><span>Level</span><span>Message</span></div>
      {data.logs.map((line) => {
        const preview = line.message.slice(0, 180).replace(/\s+/g, " ").trim();
        return <details key={line.id} className="atlas-log-row">
          <summary className="atlas-log-summary">
            <time dateTime={new Date(line.timestamp).toISOString()} title={dateTime(line.timestamp)}>{preciseTime(line.timestamp)}</time>
            <span className={"atlas-log-level atlas-log-" + line.level}>{line.level.toUpperCase()}</span>
            <span className="atlas-log-preview">{preview || "(empty message)"}{line.message.length > 180 ? "…" : ""}</span>
            <ChevronDown size={16} className="atlas-log-chevron" aria-hidden="true" />
          </summary>
          <div className="atlas-log-detail">
            <div className="atlas-log-detail-heading">
              <div><Link href={deploymentPath(line.deploymentId)}>{line.projectName}</Link><span>{line.stage.replaceAll("_", " ")}</span></div>
              <button type="button" className="atlas-button" onClick={() => onCopy(line.message)}><Copy size={15} aria-hidden="true" />Copy message</button>
            </div>
            <pre>{line.message}</pre>
            {line.traceId && <p className="atlas-trace"><span>Trace</span> <code>{line.traceId}</code></p>}
          </div>
        </details>;
      })}
    </> : <div className="atlas-empty atlas-empty-logs"><Search size={24} aria-hidden="true" /><p>No log entries match this page of the selected range.</p>
      {data.nextCursor && <p>Try an older page or adjust the filters.</p>}
    </div>}
    <footer className="atlas-log-footer">
      <div>
        <button type="button" className="atlas-button" disabled={page < 2} onClick={onNewer}><ArrowLeft size={15} aria-hidden="true" />Newer</button>
        <span className="atlas-page-number">Page {page}</span>
        <button type="button" className="atlas-button" disabled={!data.nextCursor} onClick={() => { if (data.nextCursor) onOlder(data.nextCursor); }}>Older<ArrowRight size={15} aria-hidden="true" /></button>
      </div>
      <span role="status">{copyStatus}</span>
      {!!data.nextCursor && <span>Search checks up to 100 log records per page.</span>}
    </footer>
  </section>;
}

export function MonitoringConsole({ view = "overview", deploymentId }: { view?: "overview" | "logs"; deploymentId?: string }) {
  const isLogs = view === "logs";
  const [range, setRange] = useState<MonitoringWindow>("1h");
  const [level, setLevel] = useState("all");
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [cursors, setCursors] = useState<string[]>([]);
  const [revision, setRevision] = useState(0);
  const [live, setLive] = useState(false);
  const [copy, setCopy] = useState({ endpoint: "", message: "" });
  const cursor = cursors.at(-1) ?? "";
  const params = new URLSearchParams({ range, level, q: query, cursor, deploymentId: deploymentId ?? "" });
  const endpoint = "/api/monitoring" + (isLogs ? "/logs" : "") + "?" + params;
  const [result, setResult] = useState<Result>();
  const loaded = result?.endpoint === endpoint ? result : undefined;
  const refreshing = !!loaded?.data && loaded.revision !== revision;

  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const response = await fetch(endpoint, { signal: controller.signal, cache: "no-store" });
        if (!response.ok) throw new Error(response.status === 404 ? "Deployment unavailable." : "Monitoring data is unavailable.");
        const data: Overview | Logs = await response.json();
        if (!controller.signal.aborted) setResult({ endpoint, revision, data });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ endpoint, revision, error: error instanceof Error ? error.message : "Monitoring data is unavailable." });
        }
      } finally {
        pending = false;
      }
    }
    void refresh();
    const timer = live && !cursor ? window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 10_000) : undefined;
    return () => {
      window.clearInterval(timer);
      controller.abort();
    };
  }, [endpoint, revision, live, cursor]);

  const logs = isLogs ? loaded?.data as Logs | undefined : undefined;
  const overview = isLogs ? undefined : loaded?.data as Overview | undefined;
  function search(event: FormEvent) {
    event.preventDefault();
    setCursors([]);
    setQuery(draft.trim());
  }

  async function copyLog(message: string) {
    try {
      await navigator.clipboard.writeText(message);
      setCopy({ endpoint, message: "Log copied." });
    } catch {
      setCopy({ endpoint, message: "Clipboard unavailable." });
    }
  }

  return (
    <DashboardLayout title={isLogs ? "Logs Explorer" : "Monitoring"} description={isLogs ? "Search deployment output across your projects" : "Deployment health across your projects"}>
      <div className="atlas-ops">
        <div className="atlas-ops-toolbar">
          <nav aria-label="Monitoring pages" className="atlas-ops-tabs">
            <Link aria-current={!isLogs ? "page" : undefined} href="/dashboard/monitoring"><Activity size={16} aria-hidden="true" />Overview</Link>
            <Link aria-current={isLogs ? "page" : undefined} href="/dashboard/logs"><Terminal size={16} aria-hidden="true" />Logs Explorer</Link>
          </nav>
          {!isLogs && <form onSubmit={search} className="atlas-overview-controls">
            <label><span className="sr-only">Time range</span>
              <select className="atlas-field" value={range} onChange={(event) => setRange(event.target.value as MonitoringWindow)}>
                {ranges.map((value) => <option key={value} value={value}>{rangeLabels[value]}</option>)}
              </select>
            </label>
            <button type="button" className="atlas-button" disabled={refreshing} onClick={() => setRevision((value) => value + 1)}><RotateCw size={15} aria-hidden="true" />Refresh</button>
          </form>}
        </div>
        {deploymentId && <div className="atlas-ops-scope">
          <span>Deployment <code>{deploymentId.slice(0, 8)}</code></span>
          <div><Link href={deploymentPath(deploymentId)}>Back to deployment<ArrowUpRight size={14} aria-hidden="true" /></Link>
            <Link href={deploymentPath(deploymentId) + "/copilot"}>Open Copilot<ArrowUpRight size={14} aria-hidden="true" /></Link></div>
        </div>}
        {isLogs && <form onSubmit={search} className="atlas-log-filter" role="search" aria-label="Filter deployment logs">
          <div className="atlas-log-search">
            <label className="sr-only" htmlFor="atlas-search-messages">Search messages</label>
            <Search size={17} aria-hidden="true" />
            <input className="atlas-field" id="atlas-search-messages" type="search" value={draft} maxLength={96} placeholder="Search log messages" onChange={(event) => setDraft(event.target.value)} />
            <button className="atlas-button atlas-search-submit">Search</button>
          </div>
          <div className="atlas-log-controls">
            <label><span className="sr-only">Time range</span>
              <select className="atlas-field" value={range} onChange={(event) => { setCursors([]); setRange(event.target.value as MonitoringWindow); }}>
                {ranges.map((value) => <option key={value} value={value}>{rangeLabels[value]}</option>)}
              </select>
            </label>
            <label><span className="sr-only">Level</span>
              <select className="atlas-field" value={level} onChange={(event) => { setCursors([]); setLevel(event.target.value); }}>
                <option value="all">All levels</option><option value="info">Info</option><option value="warn">Warning</option><option value="error">Error</option>
              </select>
            </label>
            <button type="button" className="atlas-button" aria-pressed={live} onClick={() => {
              if (!live) setCursors([]);
              setLive(!live);
            }}>
              {live ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
              {live ? "Pause updates" : "Live updates"}
            </button>
            <button type="button" className="atlas-button" disabled={refreshing} onClick={() => setRevision((value) => value + 1)}><RotateCw size={15} aria-hidden="true" />Refresh</button>
          </div>
          {query && <button type="button" className="atlas-clear" onClick={() => { setCursors([]); setQuery(""); setDraft(""); }}>Clear search</button>}
        </form>}
        {!loaded && <div className="atlas-panel atlas-ops-message" role="status"><Activity size={19} aria-hidden="true" />Loading telemetry…</div>}
        {refreshing && <p className="sr-only" role="status">Refreshing telemetry…</p>}
        {loaded?.error && <div className="atlas-panel atlas-ops-message atlas-warning" role="alert"><AlertTriangle size={19} aria-hidden="true" />{loaded.error} Use Refresh to retry.</div>}
        {overview && <OverviewPanel data={overview} />}
        {logs && <LogEntries data={logs} page={cursors.length + 1} live={live} copyStatus={copy.endpoint === endpoint ? copy.message : ""}
          onCopy={(message) => { void copyLog(message); }}
          onOlder={(next) => { setLive(false); setCursors((current) => [...current, next]); }}
          onNewer={() => setCursors((current) => current.slice(0, -1))} />}
      </div>
    </DashboardLayout>
  );
}
