"use client";

import Link from "next/link";
import { Activity, AlertTriangle, Clock3, Copy, Pause, Play, RotateCw, Terminal } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import type { monitoringLogs, monitoringOverview, MonitoringWindow } from "@/lib/monitoring";
import { DashboardLayout } from "./DashboardLayout";

type Overview = Awaited<ReturnType<typeof monitoringOverview>>;
type Logs = NonNullable<Awaited<ReturnType<typeof monitoringLogs>>>;
const ranges: MonitoringWindow[] = ["15m", "1h", "6h", "24h"];
const panel = "rounded-xl border border-white/10 bg-[#23211c] p-4 sm:p-5";
const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-white/15 px-3 text-sm text-zinc-200 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-40";
const inputClass = "min-h-10 min-w-0 rounded-lg border border-white/15 bg-[#171613] px-3 text-sm text-zinc-100 focus-visible:outline-2 focus-visible:outline-cyan-300";
const dateTime = (value: string | Date) => new Date(value).toLocaleString();

function Trend({ timeline }: { timeline: Overview["timeline"] }) {
  const max = Math.max(1, ...timeline.map((item) => item.succeeded + item.failed + item.other));
  return (
    <div role="group" aria-label="Deployments by time and outcome" className="mt-4">
      <div className="flex h-36 items-end gap-1.5 border-b border-white/15 px-1 sm:gap-3">
        {timeline.map((item) => (
          <div key={item.from} role="img" className="flex min-w-0 flex-1 flex-col justify-end" tabIndex={0}
            aria-label={`${dateTime(item.from)}, ${item.succeeded} succeeded, ${item.failed} failed, ${item.other} other`}
            title={`${dateTime(item.from)} · ${item.succeeded} succeeded · ${item.failed} failed · ${item.other} other`}>
            <div className="rounded-t-sm bg-zinc-500" style={{ height: 130 * item.other / max }} />
            <div className="bg-rose-400" style={{ height: 130 * item.failed / max }} />
            <div className="bg-emerald-400" style={{ height: 130 * item.succeeded / max }} />
          </div>
        ))}
      </div>
      <div className="mt-2 flex justify-between text-xs text-zinc-400">
        <span>{new Date(timeline[0].from).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
        <span>12 time buckets · peak {max} deployments</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-zinc-300">
        <span className="text-emerald-300">● Succeeded</span>
        <span className="text-rose-300">● Failed</span>
        <span className="text-zinc-300">● Other states</span>
      </div>
    </div>
  );
}

function OverviewPanel({ data }: { data: Overview }) {
  const counters = [
    { title: "Running", value: data.counts.RUNNING ?? 0, icon: Activity, accent: "text-emerald-300" },
    { title: "Failed", value: data.counts.FAILED ?? 0, icon: AlertTriangle, accent: "text-rose-300" },
    { title: "Queued", value: data.counts.QUEUED ?? 0, icon: Terminal, accent: "text-cyan-300" },
    { title: "P95 processing time", value: data.durationP95 === null ? "—" : `${(data.durationP95 / 1000).toFixed(1)} s`, icon: Clock3, accent: "text-teal-300" },
  ];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {counters.map(({ title, value, icon: Icon, accent }) => (
          <div className={panel} key={title}>
            <p className="flex min-h-10 items-start gap-2 text-sm text-zinc-300"><Icon className={`mt-0.5 size-4 shrink-0 ${accent}`} aria-hidden="true" />{title}</p>
            <p className="text-2xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
        <section className={panel}>
          <h2 className="text-base font-semibold">Deployment outcomes</h2>
          <p className="mt-1 text-sm text-zinc-400">By creation time within the selected range</p>
          {data.deployments.length ? <Trend timeline={data.timeline} /> : <p className="py-10 text-sm text-zinc-400">No deployments in this time range.</p>}
          {data.truncated && <p className="mt-3 text-xs text-amber-300">Showing the latest 500 deployments in this range.</p>}
        </section>
        <section className={panel}>
          <h2 className="text-base font-semibold">Recent failures</h2>
          {data.failures.length ? <ul className="mt-2 divide-y divide-white/10">
            {data.failures.map((row) => <li key={row.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <Link className="min-w-0 break-words text-rose-200 hover:underline" href={`/dashboard/deployments/${row.id}`}>{row.project.name}</Link>
              <time className="text-xs text-zinc-400">{dateTime(row.failedAt ?? row.createdAt)}</time>
            </li>)}
          </ul> : <p className="py-6 text-sm text-zinc-400">No failed deployments in this time range.</p>}
        </section>
      </div>
        {data.resources?.length > 0 && <section className={panel}>
          <h2 className="text-base font-semibold">Workload resources</h2>
          <ul className="divide-y divide-white/10">
            {data.resources.map(row => {
              const [latest] = row.samples;
              return <li className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm" key={row.id}>
                <Link className="underline" href={`/dashboard/deployments/${row.id}`}>{row.projectName}</Link>
                <span>{latest.cpuPercent}% CPU · {Math.round(latest.memoryBytes / 1048576)} / {Math.round(latest.limitBytes / 1048576)} MiB · {dateTime(new Date(latest.at))}</span>
              </li>;
            })}
          </ul>
        </section>}
        <section className={panel}>
          <h2 className="text-base font-semibold">Recent deployments</h2>
        <ul className="mt-2 divide-y divide-white/10">
          {data.deployments.map((row) => <li key={row.id} className="grid gap-1 py-3 text-sm sm:grid-cols-[1fr_auto_auto] sm:items-center sm:gap-4">
            <Link className="min-w-0 break-words text-cyan-200 hover:underline" href={`/dashboard/deployments/${row.id}`}>{row.project.name}</Link>
            <span className={row.status === "FAILED" ? "text-rose-300" : "text-zinc-300"}>{row.status.replaceAll("_", " ")}</span>
            <time className="text-xs text-zinc-400">{dateTime(row.createdAt)}</time>
          </li>)}
        </ul>
        {!data.deployments.length && <p className="py-6 text-sm text-zinc-400">Deploy a project to start collecting activity.</p>}
      </section>
    </>
  );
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
  const [copyStatus, setCopyStatus] = useState("");
  const cursor = cursors.at(-1) ?? "";
  const params = new URLSearchParams({ range, level, q: query, cursor, deploymentId: deploymentId ?? "" });
  const endpoint = `/api/monitoring${isLogs ? "/logs" : ""}?${params}`;
  const key = `${endpoint}:${revision}`;
  const [result, setResult] = useState<{ key: string; data?: Overview | Logs; error?: string }>();
  const loaded = result?.key === key ? result : undefined;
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
        if (!controller.signal.aborted) setResult({ key, data });
      } catch (error) {
        if (!controller.signal.aborted) {
          setResult({ key, error: error instanceof Error ? error.message : "Monitoring data is unavailable." });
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
  }, [endpoint, key, live, cursor]);

  const logs = isLogs ? loaded?.data as Logs | undefined : undefined;
  const overview = isLogs ? undefined : loaded?.data as Overview | undefined;
  function search(event: FormEvent) {
    event.preventDefault();
    setCursors([]);
    setQuery(draft.trim());
  }

  return (
    <DashboardLayout title={isLogs ? "Logs Explorer" : "Monitoring"} description="Deployment telemetry for your projects">
      <div className="mx-auto flex max-w-6xl min-w-0 flex-col gap-4 text-zinc-100">
        <nav aria-label="Monitoring pages" className="flex flex-wrap gap-2">
          <Link className={`${button} ${!isLogs ? "border-cyan-500/60 text-cyan-200" : ""}`} aria-current={!isLogs ? "page" : undefined} href="/dashboard/monitoring">Overview</Link>
          <Link className={`${button} ${isLogs ? "border-cyan-500/60 text-cyan-200" : ""}`} aria-current={isLogs ? "page" : undefined} href="/dashboard/logs">Logs Explorer</Link>
        </nav>
        <form onSubmit={search} className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-xs font-medium text-zinc-300">Time range
            <select className={inputClass} value={range} onChange={(event) => { setCursors([]); setRange(event.target.value as MonitoringWindow); }}>
              {ranges.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
          {isLogs && <>
            <label className="grid gap-1 text-xs font-medium text-zinc-300">Level
              <select className={inputClass} value={level} onChange={(event) => { setCursors([]); setLevel(event.target.value); }}>
                <option value="all">All levels</option><option value="info">Info</option><option value="warn">Warning</option><option value="error">Error</option>
              </select>
            </label>
            <label className="grid min-w-40 flex-1 gap-1 text-xs font-medium text-zinc-300">Search messages
              <input className={inputClass} type="search" value={draft} maxLength={96} placeholder="Filter messages in each page" onChange={(event) => setDraft(event.target.value)} />
            </label>
            <button className={button}>Search</button>
            <button type="button" className={button} aria-pressed={live} onClick={() => {
              if (!live) setCursors([]);
              setLive(!live);
            }}>
              {live ? <Pause className="size-4" aria-hidden="true" /> : <Play className="size-4" aria-hidden="true" />}
              {live ? "Pause updates" : "Live updates"}
            </button>
          </>}
          <button type="button" className={button} onClick={() => setRevision((value) => value + 1)}><RotateCw className="size-4" aria-hidden="true" /> Refresh</button>
        </form>
          {deploymentId && <div className="flex flex-wrap gap-4 text-sm text-cyan-200">
            <Link href={`/dashboard/deployments/${deploymentId}`} className="hover:underline">Back to deployment</Link>
            <Link href={`/dashboard/deployments/${deploymentId}/copilot`} className="hover:underline">Open Copilot</Link>
          </div>}
        {!loaded && <div className={panel} role="status">Loading telemetry…</div>}
        {loaded?.error && <div className={panel} role="alert">{loaded.error} Use Refresh to retry.</div>}
        {overview && <OverviewPanel data={overview} />}
        {logs && <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Deployment logs</h2><span className="text-xs text-zinc-400">{logs.logs.length} entries on this page</span>
          </div>
          <div className="mt-2 divide-y divide-white/10">
            {logs.logs.map((line) => (
              <details key={line.id} className="py-2">
                <summary className="min-w-0 cursor-pointer text-sm focus-visible:outline-2 focus-visible:outline-cyan-300">
                  <span className={line.level === "error" ? "mr-2 text-rose-300" : "mr-2 text-cyan-200"}>{line.level.toUpperCase()}</span>
                  <time className="mr-2 text-xs text-zinc-400">{dateTime(line.timestamp)}</time>
                  <span className="wrap-anywhere font-mono">{line.message.slice(0, 180)}{line.message.length > 180 ? "…" : ""}</span>
                </summary>
                <div className="mt-3 space-y-2 rounded-md bg-black/35 p-3 text-xs">
                  <p className="break-words text-zinc-300">{line.projectName} · {line.stage}</p>
                  <pre className="whitespace-pre-wrap wrap-anywhere text-zinc-100">{line.message}</pre>
                  {line.traceId && <p className="wrap-anywhere font-mono text-cyan-200">Trace {line.traceId}</p>}
                  <button type="button" className={button} onClick={() => {
                    if (!navigator.clipboard) { setCopyStatus("Clipboard unavailable."); return; }
                    void navigator.clipboard.writeText(line.message).then(() => setCopyStatus("Log copied."), () => setCopyStatus("Clipboard unavailable."));
                  }}><Copy aria-hidden="true" className="size-4" /> Copy message</button>
                </div>
              </details>
            ))}
          </div>
          {!logs.logs.length && <p className="py-8 text-sm text-zinc-400">No log entries match this page of the selected range.</p>}
          {logs.nextCursor && <p className="mt-3 text-xs text-zinc-400">Older entries are available. Each page scans up to 100 logs.</p>}
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" className={button} disabled={!cursors.length} onClick={() => setCursors(cursors.slice(0, -1))}>Newer</button>
            <button type="button" className={button} disabled={!logs.nextCursor} onClick={() => { setLive(false); setCursors([...cursors, logs.nextCursor!]); }}>Older</button>
            <span className="text-xs text-zinc-300" role="status">{copyStatus}</span>
          </div>
        </section>}
      </div>
    </DashboardLayout>
  );
}
