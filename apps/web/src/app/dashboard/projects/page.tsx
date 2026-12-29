"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDownWideNarrow, GitFork, Plus, RotateCw, Search } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { ProjectCard, type ProjectData } from "@/components/cloudscale/ProjectCard";
import { useAuthMode } from "@/components/auth/AuthModeContext";

const statuses = ["RUNNING", "BUILDING", "FAILED", "STOPPED", "QUEUED", "VALIDATING", "CLONING", "DETECTING", "STARTING", "HEALTH_CHECK"];
const shortStatus = (status: string) => status.replaceAll("_", " ").toLowerCase().replace(/^./, letter => letter.toUpperCase());

export default function ProjectsPage() {
  const router = useRouter();
  const [projects, setProjects] = useState<ProjectData[]>();
  const [error, setError] = useState("");
  const [sessionError, setSessionError] = useState(false);
  const { managedIdentity } = useAuthMode();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [sort, setSort] = useState<"createdAt" | "name">("createdAt");
  const [ascending, setAscending] = useState(false);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    let controller: AbortController | undefined;
    async function refresh() {
      if (controller || document.hidden) return;
      const request = new AbortController();
      controller = request;
      try {
        const response = await fetch("/api/projects", { cache: "no-store", signal: request.signal });
        if (response.status === 401) {
          if (managedIdentity) {
            setSessionError(true);
            clearInterval(timer);
            return;
          }
          router.push("/auth/signin?callbackUrl=/dashboard/projects");
          return;
        }
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (!request.signal.aborted) { setProjects(data); setError(""); }
      } catch {
        if (!request.signal.aborted) setError("CloudScale could not refresh your projects.");
      } finally {
        if (controller === request) controller = undefined;
      }
    }
    void refresh();
    const timer = setInterval(refresh, 10000);
    return () => { clearInterval(timer); controller?.abort(); };
  }, [attempt, managedIdentity, router]);

  const rows = useMemo(() => {
    const match = query.trim().toLowerCase();
    return (projects ?? []).filter(project =>
      (status === "all" || (project.latestDeployment?.status ?? "none") === status)
      && (!match || [project.name, project.githubRepo, project.branch].some(value => value.toLowerCase().includes(match))),
    ).sort((left, right) => {
      const compare = sort === "name"
        ? left.name.localeCompare(right.name)
        : +new Date(left.createdAt) - +new Date(right.createdAt);
      return compare * (ascending ? 1 : -1);
    });
  }, [ascending, projects, query, sort, status]);

  return <DashboardLayout title="Projects" description="Find your repositories and follow their releases.">
    <div className="atlas-projects">
      <header className="atlas-project-heading atlas-project-heading-row">
        <div><h2>Project directory</h2><p>Open a project to queue a release, inspect its deployments or manage its configuration.</p></div>
        <Link href="/dashboard/projects/new" className="atlas-project-primary"><Plus size={17} aria-hidden="true" />New Project</Link>
      </header>
      <section className="atlas-project-panel atlas-project-directory" aria-label="Project directory">
        <div className="atlas-project-toolbar">
          <label className="atlas-project-search"><Search size={17} aria-hidden="true" /><span className="sr-only">Search projects</span>
            <input type="search" placeholder="Search projects…" value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <select aria-label="Filter projects by status" value={status} onChange={event => setStatus(event.target.value)}>
            <option value="all">All statuses</option><option value="none">No deployment</option>
            {statuses.map(value => <option key={value} value={value}>{shortStatus(value)}</option>)}
          </select>
          <select aria-label="Sort projects by" value={sort} onChange={event => setSort(event.target.value as typeof sort)}>
            <option value="createdAt">Created date</option><option value="name">Name</option>
          </select>
          <button className="atlas-project-icon-action" type="button" aria-label={ascending ? "Sort descending" : "Sort ascending"} aria-pressed={ascending} onClick={() => setAscending(previous => !previous)}>
            <ArrowDownWideNarrow size={17} aria-hidden="true" />
          </button>
        </div>
        {sessionError && <div role="alert" className="atlas-project-notice"><span>Could not verify your workspace session. Reload to retry or sign out from the Account menu.</span><button type="button" className="atlas-project-text-link" onClick={() => window.location.reload()}><RotateCw size={15} aria-hidden="true" /> Reload</button></div>}
        {error && <div role="status" className="atlas-project-notice"><span>{error}</span><button type="button" className="atlas-project-text-link" onClick={() => retry(n => n + 1)}><RotateCw size={15} aria-hidden="true" /> Retry</button></div>}
        {projects === undefined && !error && <p className="atlas-project-notice" role="status">Loading projects…</p>}
        {projects !== undefined && rows.length === 0 && <div className="atlas-project-empty"><GitFork size={21} aria-hidden="true" />
          <h3>{projects.length ? "No matching projects" : "No projects yet"}</h3>
          {projects.length ? <button type="button" className="atlas-project-text-link" onClick={() => { setQuery(""); setStatus("all"); }}>Clear search and filters</button> :
            <Link className="atlas-project-text-link" href="/dashboard/projects/new">Create a project</Link>}
        </div>}
        {rows.length > 0 && <>
          <div className="atlas-project-column-labels" aria-hidden="true"><span>Project</span><span>Source branch</span><span>Production release</span><span /></div>
          <div role="list" aria-label="Projects">{rows.map(project => <ProjectCard key={project.id} project={project} variant="compact" />)}</div>
        </>}
        {projects !== undefined && <p className="atlas-project-count" role="status">{rows.length} of {projects.length} {projects.length === 1 ? "project" : "projects"}</p>}
      </section>
    </div>
  </DashboardLayout>;
}
