"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Box, GitBranch, GitCommitHorizontal, GitFork, Rocket, Settings, Terminal } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { StatusBadge, type DeploymentStatus } from "@/components/cloudscale/StatusBadge";
import { EnvironmentVariableManager } from "@/components/EnvironmentVariableManager";
import { useToast } from "@/components/cloudscale/ToastProvider";
import { Button } from "@/components/ui/button";

type Release = {
  id: string;
  status: DeploymentStatus;
  createdAt: string;
  commitSha?: string | null;
  gitRef?: string | null;
  pullRequest?: number | null;
  liveUrl?: string | null;
  deploymentUrl?: string | null;
  containerPort?: number | null;
};

type Project = {
  id: string;
  name: string;
  repository: string;
  branch: string;
  status: DeploymentStatus;
  url: string | null;
  createdAt: string;
  lastDeploymentId?: string | null;
  deployments: Release[];
};

const environments = ["PRODUCTION", "PREVIEW", "DEVELOPMENT"] as const;
const cancelStates: DeploymentStatus[] = ["QUEUED", "VALIDATING", "CLONING", "DETECTING", "BUILDING", "STARTING", "HEALTH_CHECK"];
const stopStates: DeploymentStatus[] = ["RUNNING"];
const retryStates: DeploymentStatus[] = ["RUNNING", "FAILED", "STOPPED"];

export default function ProjectDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <ProjectWorkspace key={id} projectId={id} />;
}

function ProjectWorkspace({ projectId }: { projectId: string }) {
  const endpoint = `/api/projects/${projectId}`;
  const { addToast } = useToast();
  const [project, setProject] = useState<Project>();
  const [error, setError] = useState("");
  const [environment, setEnvironment] = useState<(typeof environments)[number]>("PRODUCTION");
  const [operation, setOperation] = useState("");
  const refreshController = useRef<AbortController | null>(null);

  const refresh = useCallback(async () => {
    if (refreshController.current) return;
    const request = new AbortController();
    refreshController.current = request;
    try {
      const response = await fetch(endpoint, { cache: "no-store", signal: request.signal });
      if (!response.ok) throw new Error(response.status === 404 || response.status === 403
        ? "This project does not exist or is unavailable to your account."
        : "CloudScale could not refresh this project.");
      const data = await response.json();
      if (!request.signal.aborted) { setProject(data); setError(""); }
    } catch (error) {
      if (!request.signal.aborted) setError(error instanceof Error ? error.message : "CloudScale could not refresh this project.");
    } finally {
      if (refreshController.current === request) refreshController.current = null;
    }
  }, [endpoint]);

  useEffect(() => {
    const firstRefresh = setTimeout(refresh, 0);
    const interval = setInterval(() => { if (!document.hidden) void refresh(); }, 10000);
    return () => {
      clearTimeout(firstRefresh);
      clearInterval(interval);
      refreshController.current?.abort();
      refreshController.current = null;
    };
  }, [refresh]);

  async function send(url: string, key: string, success: string, body?: object) {
    if (operation) return;
    setOperation(key);
    try {
      const response = await fetch(url, {
        method: "POST",
        ...(body && { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "The deployment request failed.");
      addToast({ message: success, type: "success" });
      refreshController.current?.abort();
      refreshController.current = null;
      await refresh();
    } catch (error) {
      addToast({ message: error instanceof Error ? error.message : "The deployment request failed.", type: "error" });
    } finally { setOperation(""); }
  }

  if (!project) return <DashboardLayout title="Project">
    <div className="atlas-projects">
      <nav className="atlas-project-path" aria-label="Project navigation"><Link href="/dashboard/projects"><ArrowLeft size={16} aria-hidden="true" /> Back to projects</Link></nav>
      <section className="atlas-project-panel atlas-project-empty">
        {error ? <><p role="alert">{error}</p><Button variant="outline" onClick={refresh}>Retry</Button></> : <p role="status">Loading project…</p>}
      </section>
    </div>
  </DashboardLayout>;

  const releases = project.deployments ?? [];
  const latest = releases[0];
  const healthy = releases.filter(release => release.status === "RUNNING").length;
  const failures = releases.filter(release => release.status === "FAILED").length;
  const repository = project.repository.replace(/^https:\/\/github\.com\//i, "");
  const repoHref = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(project.repository) ? project.repository : null;

  return <DashboardLayout title={project.name} description="Source, releases and deployment configuration.">
    <div className="atlas-projects">
      <nav className="atlas-project-path" aria-label="Project navigation"><Link href="/dashboard/projects"><ArrowLeft size={16} aria-hidden="true" /> Projects</Link><span>/</span><span aria-current="page">{project.name}</span></nav>
      <header className="atlas-project-panel atlas-project-banner">
        <div className="atlas-project-heading atlas-project-heading-row">
          <div>
            <div className="atlas-project-title-line"><h2>{project.name}</h2><StatusBadge status={project.status} /></div>
            <p className="atlas-project-repo"><GitFork size={17} aria-hidden="true" />{repoHref ? <a href={repoHref} target="_blank" rel="noreferrer">{repository} <ArrowUpRight size={15} aria-hidden="true" /></a> : repository}</p>
          </div>
          <Link className="atlas-project-outline" href={`/dashboard/projects/${project.id}/settings`}><Settings size={17} aria-hidden="true" />Settings</Link>
        </div>
        <div className="atlas-project-release-controls">
          <span className="atlas-project-branch"><GitBranch size={16} aria-hidden="true" />{project.branch}</span>
          <label className="atlas-project-environment"><span>Deployment environment</span>
            <select value={environment} onChange={event => setEnvironment(event.target.value as typeof environment)}>
              {environments.map(value => <option key={value} value={value}>{value[0] + value.slice(1).toLowerCase()}</option>)}
            </select>
          </label>
          <Button type="button" disabled={!!operation} onClick={() => send(endpoint + "/deploy", "deploy", "Deployment queued.", { environment })}><Rocket size={16} aria-hidden="true" />{operation === "deploy" ? "Queueing…" : "Deploy"}</Button>
          {project.url && <a className="atlas-project-text-link" href={project.url} target="_blank" rel="noreferrer">Open live service <ArrowUpRight size={16} aria-hidden="true" /></a>}
        </div>
      </header>
      {error && <div className="atlas-project-notice" role="status">{error}<Button variant="outline" onClick={refresh}>Retry</Button></div>}
      <div className="atlas-project-workspace-grid">
        <section className="atlas-project-panel atlas-release-list" aria-labelledby="project-releases">
          <div className="atlas-project-section-heading">
            <div><h3 id="project-releases">Deployment history</h3><p>Up to 10 recent releases for this project.</p></div>
            {latest && <Link className="atlas-project-text-link" href={`/dashboard/deployments/${latest.id}/copilot`}>Open Copilot <ArrowUpRight size={15} aria-hidden="true" /></Link>}
          </div>
          <dl className="atlas-project-metrics" aria-label="Recent release totals">
            <div><dt>Releases</dt><dd>{releases.length}</dd></div>
            <div><dt>Running</dt><dd>{healthy}</dd></div>
            <div><dt>Failed</dt><dd>{failures}</dd></div>
          </dl>
          {releases.length ? <ol className="atlas-project-releases" aria-label="Deployments">
            {releases.map(release => {
              const actions = [
                ...(cancelStates.includes(release.status) ? [{ path: "cancel", label: "Cancel", success: "Cancellation requested." }] : []),
                ...(stopStates.includes(release.status) ? [{ path: "stop", label: "Stop", success: "Deployment stopped." }] : []),
                ...(retryStates.includes(release.status) ? [{ path: "restart", label: release.status === "RUNNING" ? "Restart" : "Retry", success: "Replacement queued." }] : []),
              ];
              const liveUrl = release.liveUrl && /^https?:\/\//.test(release.liveUrl) ? release.liveUrl : "";
              const deploymentUrl = release.deploymentUrl && /^https?:\/\//.test(release.deploymentUrl) ? release.deploymentUrl : "";
              return <li key={release.id}>
              <GitCommitHorizontal size={20} aria-hidden="true" />
              <div className="atlas-project-release-name"><Link href={`/dashboard/deployments/${release.id}`}>Release <code>{release.id.slice(0, 8)}</code></Link>
                <p>{release.pullRequest ? `PR #${release.pullRequest}` : release.commitSha ? release.commitSha.slice(0, 12) : release.gitRef || project.branch} · <time dateTime={release.createdAt}>{new Date(release.createdAt).toLocaleString([], { year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</time></p>
              </div>
              <StatusBadge status={release.status} />
              <div className="atlas-project-release-menu">
                <Link className="atlas-project-icon-action" href={`/dashboard/logs?deploymentId=${release.id}`} aria-label={`Logs for release ${release.id.slice(0, 8)}`}><Terminal size={17} aria-hidden="true" /></Link>
                {(actions.length > 0 || liveUrl || deploymentUrl) && <details>
                  <summary aria-label={`Actions for release ${release.id.slice(0, 8)}`}>Actions</summary>
                  <div>{liveUrl && <a href={liveUrl} target="_blank" rel="noreferrer">Open live service</a>}
                    {deploymentUrl && deploymentUrl !== liveUrl && <a href={deploymentUrl} target="_blank" rel="noreferrer">Open deployment URL</a>}
                    {actions.map(({ path, label, success }) => <button key={path} type="button" disabled={!!operation} onClick={() => {
                      if (confirm(`${label} release ${release.id.slice(0, 8)}?`)) void send(`/api/deployments/${release.id}/${path}`, `${path}:${release.id}`, success);
                    }}>{label}</button>)}</div>
                </details>}
              </div>
            </li>;
            })}
          </ol> : <p className="atlas-project-notice">No deployments have been recorded for this project.</p>}
        </section>
        <aside className="atlas-project-config" aria-label="Project configuration">
          <section className="atlas-project-panel atlas-project-source">
            <h3><Box size={18} aria-hidden="true" /> Project information</h3>
            <dl className="atlas-project-definitions">
              <div><dt>Source branch</dt><dd>{project.branch}</dd></div>
              <div><dt>Project ID</dt><dd>{project.id}</dd></div>
              {latest?.containerPort && <div><dt>Latest container port</dt><dd>{latest.containerPort}</dd></div>}
              <div><dt>Created</dt><dd><time dateTime={project.createdAt}>{new Date(project.createdAt).toLocaleDateString()}</time></dd></div>
            </dl>
          </section>
          <EnvironmentVariableManager projectId={project.id} />
        </aside>
      </div>
    </div>
  </DashboardLayout>;
}
