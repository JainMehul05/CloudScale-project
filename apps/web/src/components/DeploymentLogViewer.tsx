"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, Copy, Download, Eraser, Maximize2, Minimize2, Pause, Play, RotateCw, Search, Terminal } from "lucide-react";
import { mergeLogs, normalizeLog, type DeploymentLogEntry } from "@/lib/deployment-log";

type Props = {
  deploymentId: string;
  initialLogs?: string;
  archived?: boolean;
  onLogs?: (entries: DeploymentLogEntry[]) => void;
};
type Connection = "connecting" | "live" | "archived" | "reconnecting" | "unavailable" | "denied";

function severity(entry: DeploymentLogEntry) {
  if (entry.stage === "FAILED" || /\b(error|failed|exception)\b/i.test(entry.message)) return "error";
  if (/\bwarn(?:ing)?\b/i.test(entry.message)) return "warning";
  return "info";
}

function parseHistory(value: unknown) {
  if (!value || typeof value !== "object" || !("logs" in value) || !Array.isArray(value.logs)) return null;
  return value.logs.flatMap(item => normalizeLog(item) ?? []).slice(-400);
}

export function DeploymentLogViewer({ deploymentId, initialLogs, archived = false, onLogs }: Props) {
  const [logs, setLogs] = useState<DeploymentLogEntry[]>(() => initialLogs?.split("\n").filter(Boolean).slice(-250).map(message => ({ message })) ?? []);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [attempt, setAttempt] = useState(0);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [follow, setFollow] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [copyStatus, setCopyStatus] = useState("");
  const output = useRef<HTMLDivElement>(null);
  const base = `/api/deployments/${encodeURIComponent(deploymentId)}/logs`;

  useEffect(() => {
    const cancellation = new AbortController();
    let snapshot: Promise<void> | undefined;
    let lastSnapshot = 0;
    let eventStream: EventSource | undefined;
    let pending: DeploymentLogEntry[] = [];
    let batch: ReturnType<typeof setTimeout> | undefined;
    queueMicrotask(() => { if (!cancellation.signal.aborted) setConnection("connecting"); });

    function readSaved(reportStatus: boolean) {
      if (snapshot || Date.now() - lastSnapshot < 2500) return;
      lastSnapshot = Date.now();
      snapshot = (async () => {
        try {
          const response = await fetch(base + "?view=history", { signal: cancellation.signal, cache: "no-store" });
          if ([401, 403, 404].includes(response.status)) {
            eventStream?.close();
            setLogs([]);
            setConnection("denied");
            return;
          }
          if (!response.ok) throw new Error("history unavailable");
          const entries = parseHistory(await response.json());
          if (!entries) throw new Error("invalid history");
          if (cancellation.signal.aborted) return;
          if (archived) setLogs(entries);
          else setLogs(current => mergeLogs(entries, current.filter(item => item.id && !item.id.startsWith("archive-"))));
          if (reportStatus) setConnection(archived ? "archived" : "reconnecting");
        } catch {
          if (!cancellation.signal.aborted && reportStatus) setConnection("unavailable");
        } finally { snapshot = undefined; }
      })();
    }

    if (archived) readSaved(true);
    else {
      eventStream = new EventSource(base);
      eventStream.onopen = () => setConnection("live");
      eventStream.addEventListener("historical", event => {
        try {
          const entries = parseHistory(JSON.parse(event.data));
          if (entries) setLogs(entries);
        } catch { readSaved(false); }
      });
      eventStream.onmessage = event => {
        try {
          const entry = normalizeLog(JSON.parse(event.data));
          if (!entry) return;
          pending.push(entry);
          if (pending.length > 400) pending = pending.slice(-400);
          if (batch) return;
          batch = setTimeout(() => {
            const lines = pending;
            pending = [];
            batch = undefined;
            if (!cancellation.signal.aborted) setLogs(current => mergeLogs(current, lines));
          }, 45);
        } catch { /* Ignore malformed worker events. */ }
      };
      eventStream.onerror = () => { setConnection("reconnecting"); readSaved(false); };
    }

    return () => {
      cancellation.abort();
      eventStream?.close();
      clearTimeout(batch);
    };
  }, [archived, attempt, base]);

  useEffect(() => onLogs?.(logs), [logs, onLogs]);
  useEffect(() => {
    if (follow && output.current) output.current.scrollTop = output.current.scrollHeight;
  }, [follow, logs]);

  const match = search.trim().toLowerCase();
  const filtered = logs.filter(entry => (!match || [entry.message, entry.stage || "", entry.traceId || ""].some(value => value.toLowerCase().includes(match))) &&
    (filter === "all" || severity(entry) === filter));
  const text = () => filtered.map(entry => [entry.timestamp, entry.stage, entry.message].filter(Boolean).join(" ")).join("\n");
  const connectionLabels: Record<Connection, string> = {
    archived: "Saved history", live: "Live", connecting: archived ? "Loading history" : "Connecting",
    reconnecting: "Reconnecting", unavailable: "History unavailable", denied: "Access unavailable",
  };
  const notice = connection === "reconnecting" ? "Live connection interrupted. Saved entries remain visible while CloudScale reconnects." :
    connection === "unavailable" ? "Saved logs could not be loaded. Retry to fetch them again." :
    connection === "denied" ? "This session cannot access these deployment logs." : "";
  const empty = logs.length ? "No log entries match these filters." :
    connection === "connecting" ? "Loading deployment logs…" :
    connection === "reconnecting" ? "Saved entries will appear here if available." :
    connection === "denied" || connection === "unavailable" ? "" : "No log entries have been recorded.";

  return <section className="atlas-terminal" aria-label="Deployment logs" data-expanded={expanded}>
    <div className="atlas-terminal-bar">
      <div className="atlas-terminal-heading"><Terminal size={18} aria-hidden="true" /><h3>Deployment logs</h3><span data-connection={connection} role="status">{connectionLabels[connection]}</span></div>
      <div className="atlas-terminal-actions">
        {archived ? <button type="button" title="Jump to latest log" aria-label="Jump to latest log" disabled={!filtered.length} onClick={() => {
          if (output.current) output.current.scrollTop = output.current.scrollHeight;
        }}><ArrowDownToLine size={16} /></button> :
          <button type="button" title={follow ? "Pause auto-scroll" : "Resume auto-scroll"} aria-label={follow ? "Pause auto-scroll" : "Resume auto-scroll"} onClick={() => setFollow(!follow)}>{follow ? <Pause size={16} /> : <Play size={16} />}</button>}
        <button type="button" title="Copy logs" aria-label="Copy logs" disabled={!filtered.length} onClick={async () => {
          try { await navigator.clipboard.writeText(text()); setCopyStatus("Logs copied."); }
          catch { setCopyStatus("Unable to copy logs."); }
        }}><Copy size={16} /></button>
        <button type="button" title="Download logs" aria-label="Download logs" disabled={!filtered.length} onClick={() => {
          const url = URL.createObjectURL(new Blob([text()], { type: "text/plain" }));
          const link = document.createElement("a");
          link.href = url; link.download = `deployment-${deploymentId.slice(0,8)}-logs.txt`; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}><Download size={16} /></button>
        <button type="button" title={expanded ? "Collapse log viewer" : "Expand log viewer"} aria-label={expanded ? "Collapse log viewer" : "Expand log viewer"} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}</button>
        <button type="button" title="Clear displayed logs" aria-label="Clear displayed logs" disabled={!logs.length} onClick={() => {
          setLogs([]); setCopyStatus("Display cleared. Saved logs are still available.");
        }}><Eraser size={16} /></button>
        {archived && <button type="button" title="Reload saved logs" aria-label="Reload saved logs" onClick={() => setAttempt(n => n + 1)}><RotateCw size={16} /></button>}
      </div>
    </div>
    <div className="atlas-terminal-filters">
      <label><Search size={16} aria-hidden="true" /><span className="sr-only">Search deployment logs</span><input type="search" value={search} onChange={event => setSearch(event.target.value)} placeholder="Search deployment logs" /></label>
      <select aria-label="Filter logs" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="all">All levels</option><option value="error">Errors</option><option value="warning">Warnings</option><option value="info">Info</option>
      </select>
    </div>
    {notice && <div className="atlas-terminal-notice"><p role="status">{notice}</p>{connection !== "denied" &&
      <button type="button" onClick={() => setAttempt(n => n + 1)}><RotateCw size={14} aria-hidden="true" /> Retry</button>}</div>}
    <div className="atlas-terminal-output" role="region" aria-label="Deployment log output" tabIndex={0} ref={output}>
      {!filtered.length && empty && <p className="atlas-terminal-empty">{empty}</p>}
      {filtered.map((entry, index) => <div className="atlas-terminal-line" key={entry.id ?? index} data-level={severity(entry)}>
        <span>{entry.timestamp ? new Date(entry.timestamp).toLocaleTimeString([], { hour12: false }) : ""}</span>
        <span>{entry.stage?.replaceAll("_", " ") ?? severity(entry)}</span>
        <code>{entry.message}</code>
      </div>)}
    </div>
    <div className="atlas-terminal-footer"><span>{filtered.length} {filtered.length === 1 ? "entry" : "entries"}</span><span role="status">{copyStatus}</span><span>{archived ? "Saved entries" : follow ? "Following latest" : "Auto-scroll paused"}</span></div>
  </section>;
}
