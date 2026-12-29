"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, Box, Check, Copy, GitBranch, ScanSearch, Terminal } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { StatusBadge, type DeploymentStatus } from "@/components/cloudscale/StatusBadge";
import { DeploymentLogViewer } from "@/components/DeploymentLogViewer";
import { EnvironmentVariableManager } from "@/components/EnvironmentVariableManager";
import { Button } from "@/components/ui/button";
import { inferFailedStage, pipeline, type DeploymentLogEntry } from "@/lib/deployment-log";

type Deployment = {
  id: string; projectId: string; status: DeploymentStatus; environment: string;
  createdAt: string; startedAt: string | null; completedAt: string | null; failedAt: string | null;
  commitSha: string | null; gitRef: string | null; pullRequest: number | null; liveUrl: string | null;
  retirementReason: string | null; resourcesRemovedAt: string | null;
  containerId: string | null; containerName: string | null; containerPort: number | null; imageName: string | null;
  project?: { name: string; githubRepo: string; branch: string };
};

function StageMap({ current, entries }: { current: DeploymentStatus; entries: DeploymentLogEntry[] }) {
  const [selection, setSelection] = useState<string>();
  const failureReport = current === "FAILED" ? inferFailedStage(entries) : null;
  const failure = failureReport?.stage;
  const selected = selection ?? failure ?? (pipeline.some(([id]) => id === current) ? current : undefined);
  const observations = entries.filter(entry => entry.stage === selected ||
    (failure === selected && entry === failureReport?.entry)).slice(-3);
  const index = pipeline.findIndex(([id]) => id === (failure || current));
  return <section className="atlas-stage-map" aria-label="Deployment pipeline">
    <div className="atlas-section-heading"><h2>Deployment pipeline</h2><span>Worker events</span></div>
    <ol>
      {pipeline.map(([id, label], position) => {
        const observed = entries.some(entry => entry.stage === id);
        const remaining = index >= 0 && position > index ? (failure ? "not-reached" : "pending") : "unknown";
        const state = id === failure ? "failed" : id === current ? (id === "RUNNING" ? "ready" : "active") :
          observed ? "recorded" : remaining;
        return <li key={id} data-state={state}>
          <button type="button" aria-pressed={selected === id} onClick={() => setSelection(id)}>
            <span>{state === "ready" ? <Check size={14} aria-hidden="true" /> :
              state === "failed" ? <AlertTriangle size={14} aria-hidden="true" /> : <i aria-hidden="true" />}</span>
            <strong>{label}</strong><small>{state === "unknown" ? "Unrecorded" : state === "not-reached" ? "Not reached" : state}</small>
          </button>
        </li>;
      })}
    </ol>
    {selected && <div className="atlas-stage-observations" aria-live="polite">
      {observations.length ? observations.map((entry, position) => <p key={entry.id ?? position}>
        {entry.timestamp && <time dateTime={entry.timestamp}>{new Date(entry.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</time>}<span>{entry.message.slice(0,240)}</span>
      </p>) : <p>No log entry is available for this stage.</p>}
    </div>}
  </section>;
}

function showDuration(deployment: Deployment) {
  if (!deployment.startedAt) return null;
  const end = deployment.completedAt || deployment.failedAt;
  if (!end) return null;
  const seconds = Math.max(0, Math.floor((Date.parse(end) - Date.parse(deployment.startedAt)) / 1000));
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`;
}

function DeploymentScreen({ id }: { id: string }) {
  const router = useRouter();
  const [deployment, setDeployment] = useState<Deployment>();
  const [problem, setProblem] = useState("");
  const [actionError, setActionError] = useState("");
  const [changing, setChanging] = useState(false);
  const [logs, setLogs] = useState<DeploymentLogEntry[]>([]);
  const [copyStatus, setCopyStatus] = useState("");
  const state = useRef<DeploymentStatus | null>(null);
  const request = useRef<AbortController | null>(null);
  const terminal = (status: DeploymentStatus | null) => status === "RUNNING" || status === "FAILED" || status === "STOPPED";
  const url = `/api/deployments/${encodeURIComponent(id)}`;

  const refresh = useCallback(async () => {
    request.current?.abort();
    const pending = new AbortController();
    request.current = pending;
    try {
      const response = await fetch(url + "/status", { cache: "no-store", signal: pending.signal });
      if (response.status === 404) { setProblem("Deployment not found."); return; }
      if (!response.ok) throw new Error();
      const data: Deployment = await response.json();
      if (pending.signal.aborted) return;
      state.current = data.status;
      setDeployment(data);
      setProblem("");
    } catch {
      if (!pending.signal.aborted) setProblem("Unable to load this deployment. Try again.");
    } finally {
      if (request.current === pending) request.current = null;
    }
  }, [url]);

  useEffect(() => {
    const startup = setTimeout(refresh, 0);
    const timer = setInterval(() => {
      if (!request.current && !terminal(state.current)) void refresh();
    }, 5000);
    return () => { clearTimeout(startup); request.current?.abort(); clearInterval(timer); };
  }, [refresh]);

  async function run(action: "start" | "restart" | "stop" | "cancel" | "delete") {
    if (changing) return;
    if (action === "stop" && !confirm("Stop this deployment?")) return;
    if (action === "cancel" && !confirm("Cancel this deployment?")) return;
    if (action === "delete" && !confirm("Delete this deployment and its recorded logs?")) return;
    setChanging(true);
    setActionError("");
    try {
      const response = await fetch(url + "/" + action, { method: action === "delete" ? "DELETE" : "POST" });
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        throw new Error(body?.error || `Unable to ${action} this deployment. Refresh its status and try again.`);
      }
      if (action === "delete") router.push("/dashboard");
      else if (action === "stop" || action === "cancel") await refresh();
      else {
        const result: { newDeploymentId: string } = await response.json();
        router.push(`/dashboard/deployments/${encodeURIComponent(result.newDeploymentId)}`);
      }
    } catch (error) {
      setActionError(error instanceof Error ? error.message : `Unable to ${action} this deployment. Refresh its status and try again.`);
    }
    finally { setChanging(false); }
  }

  if (!deployment || problem === "Deployment not found.") {
    return <DashboardLayout title="Deployment">
      {problem ? <div className="atlas-page-notice" role="alert"><h2>{problem}</h2><Button onClick={refresh}>Try again</Button><Link href="/dashboard/deployments">All deployments</Link></div> :
        <p className="atlas-page-notice" role="status">Loading deployment…</p>}
    </DashboardLayout>;
  }

  const failed = deployment.status === "FAILED";
  const revision = deployment.commitSha || deployment.gitRef?.replace(/^refs\/heads\//, "") || deployment.project?.branch;
  const duration = showDuration(deployment);
  const evidence = failed ? inferFailedStage(logs) : null;
  const rawLiveUrl = deployment.liveUrl && /^https?:\/\//i.test(deployment.liveUrl) ? deployment.liveUrl : null;
  const liveHref = rawLiveUrl && (deployment.commitSha ? `/deployments/${id}` : rawLiveUrl);
  const detail = [
    ["Container", deployment.containerName], ["Image", deployment.imageName],
    ["Port", deployment.containerPort?.toString()], ["Container ID", deployment.containerId],
  ].filter((item): item is [string, string] => Boolean(item[1]));

  return <DashboardLayout title="Deployment" description={deployment.project?.name}>
    <div className="atlas-deployment">
      <section className="atlas-deployment-head" aria-labelledby="release-heading">
        <nav aria-label="Deployment breadcrumb"><Link href="/dashboard/deployments">Deployments</Link>
          {deployment.project && <><span aria-hidden="true">/</span><Link href={`/dashboard/projects/${deployment.projectId}`}>{deployment.project.name}</Link></>}
        </nav>
        <div className="atlas-deployment-title">
          <div><h2 id="release-heading">Release <code>{id.slice(0,8)}</code></h2>
            <p><GitBranch size={16} aria-hidden="true" /><span>{revision || "Revision unrecorded"}</span>{deployment.pullRequest && <span>PR #{deployment.pullRequest}</span>}</p>
          </div>
          <StatusBadge status={deployment.status} />
        </div>
        <dl className="atlas-deploy-facts">
          <div><dt>Environment</dt><dd>{deployment.environment?.toLowerCase()}</dd></div>
          <div><dt>Created</dt><dd><time dateTime={deployment.createdAt}>{new Date(deployment.createdAt).toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</time></dd></div>
          {duration && <div><dt>Duration</dt><dd>{duration}</dd></div>}
          {deployment.retirementReason && <div><dt>Retirement</dt><dd>{deployment.retirementReason}</dd></div>}
        </dl>
        <div className="atlas-deploy-actions">
          {liveHref && <a className="atlas-ui-action" href={liveHref} target="_blank" rel="noopener noreferrer">{deployment.pullRequest ? "Open preview" : "Open live"} <ArrowUpRight size={16} aria-hidden="true" /></a>}
          <Link className="atlas-ui-action" href={`/dashboard/deployments/${id}/copilot`}><ScanSearch size={16} aria-hidden="true" />{failed ? "Analyze failure" : "Copilot"}</Link>
          {!terminal(deployment.status) && !deployment.retirementReason && <Button variant="outline" disabled={changing} onClick={() => run("cancel")}>Cancel</Button>}
          {deployment.status === "RUNNING" && <><Button variant="outline" disabled={changing} onClick={() => run("restart")}>Restart</Button><Button variant="outline" disabled={changing} onClick={() => run("stop")}>Stop</Button></>}
          {deployment.status === "STOPPED" && !deployment.retirementReason && <Button variant="outline" disabled={changing} onClick={() => run("start")}>Start</Button>}
          <Button className="atlas-delete" variant="destructive" disabled={changing} onClick={() => run("delete")}>Delete</Button>
        </div>
        {(problem || actionError) && <p className="atlas-page-notice" role="alert">{actionError || problem}</p>}
      </section>

      {failed && <section className="atlas-release-incident" aria-labelledby="incident-heading">
        <AlertTriangle size={21} aria-hidden="true" />
        <div><h2 id="incident-heading">{pipeline.find(([stage]) => stage === evidence?.stage)?.[1] ?? "Deployment"} failed</h2>
          {evidence?.message ? <p>{evidence.message.split(/\r?\n/)[0].slice(0,290)}</p> :
            <p>Check the deployment logs for the operation that failed.</p>}
        </div>
        <a href="#deployment-logs">Inspect logs <ArrowUpRight size={16} aria-hidden="true" /></a>
      </section>}

      <StageMap current={deployment.status} entries={logs} />
      <div className="atlas-deployment-grid">
        <div id="deployment-logs">
          <div className="atlas-section-heading"><h2><Terminal size={17} aria-hidden="true" /> Worker logs</h2>
            <Link href={`/dashboard/logs?deploymentId=${id}`}>Explore deployment logs <ArrowUpRight size={15} aria-hidden="true" /></Link>
          </div>
          <DeploymentLogViewer deploymentId={id} archived={failed || deployment.status === "STOPPED"} onLogs={setLogs} />
        </div>
        <aside aria-label="Deployment configuration">
          <EnvironmentVariableManager projectId={deployment.projectId} />
          <section className="atlas-runtime">
            <h2><Box size={17} aria-hidden="true" /> Runtime</h2>
            {detail.length ? <dl>{detail.map(([label, value]) => <div key={label}><dt>{label}</dt><dd><code>{value}</code>
              <button type="button" aria-label={`Copy ${label}`} onClick={async () => {
                try { await navigator.clipboard.writeText(value); setCopyStatus(`${label} copied.`); }
                catch { setCopyStatus("Could not copy."); }
              }}><Copy size={14} aria-hidden="true" /></button></dd></div>)}</dl> :
              <p>{deployment.resourcesRemovedAt ? "Runtime resources were removed." : "No container details recorded for this release."}</p>}
            <p className="sr-only" role="status">{copyStatus}</p>
          </section>
        </aside>
      </div>
    </div>
  </DashboardLayout>;
}

export default function DeploymentDetailPage() {
  const params = useParams<{ id: string }>();
  return <DeploymentScreen key={params.id} id={params.id} />;
}
