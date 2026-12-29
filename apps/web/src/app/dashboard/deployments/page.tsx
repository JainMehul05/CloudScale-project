"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, Plus, RotateCw, Search } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { DeploymentLedger, type DeploymentRecord } from "@/components/cloudscale/DeploymentLedger";
import { Button } from "@/components/ui/button";
import { useAuthMode } from "@/components/auth/AuthModeContext";

const states = ["RUNNING", "FAILED", "STOPPED", "QUEUED", "VALIDATING", "CLONING", "DETECTING", "BUILDING", "STARTING", "HEALTH_CHECK"];
const metrics = [
  ["totalDeployments", "Total releases"],
  ["runningDeployments", "Running"],
  ["failedDeployments", "Failed"],
  ["successRate", "Success rate"],
] as const;
type Totals = Partial<Record<typeof metrics[number][0], number>>;
type Sort = "createdAt" | "projectName" | "status";

export default function DeploymentsPage() {
  const [records, setRecords] = useState<DeploymentRecord[]>();
  const [totals, setTotals] = useState<Totals>();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<Sort>("createdAt");
  const [ascending, setAscending] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sessionError, setSessionError] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const router = useRouter();
  const { managedIdentity } = useAuthMode();

  useEffect(() => {
    const abort = new AbortController();
    let inFlight = false;
    async function read() {
      if (inFlight || document.hidden) return;
      inFlight = true;
      try {
        const [deployments, statistics] = await Promise.all(
          ["/api/deployments", "/api/projects/stats"].map(path => fetch(path, { cache:"no-store", signal: abort.signal })),
        );
        if (deployments.status === 401) {
          if (managedIdentity) {
            setSessionError(true);
            clearInterval(timer);
            return;
          }
          router.push("/auth/signin?callbackUrl=/dashboard/deployments");
          return;
        }
        if (!deployments.ok) throw new Error("deployments unavailable");
        const data: DeploymentRecord[] = await deployments.json();
        if (abort.signal.aborted) return;
        setRecords(data);
        setFailed(false);
        if (statistics.ok) setTotals(await statistics.json());
      } catch {
        if (!abort.signal.aborted) setFailed(true);
      } finally { inFlight = false; }
    }
    void read();
    const timer = setInterval(read, 10000);
    return () => { clearInterval(timer); abort.abort(); };
  }, [managedIdentity, refresh, router]);

  const terms = search.trim().toLowerCase();
  const results = records?.filter(record => (!filter || record.status === filter) && (!terms ||
    [record.projectName, record.id, record.commitSha, record.gitRef].some(value => value?.toLowerCase().includes(terms))))
    .sort((a, b) => a[sort].localeCompare(b[sort]) * (ascending ? 1 : -1));

  return <DashboardLayout title="Deployments" description="Release history across your projects">
    <div className="atlas-release-index">
      <section className="atlas-release-overview" aria-labelledby="release-index-heading">
        <div className="atlas-release-index-heading">
          <div><h2 id="release-index-heading">Release history</h2><p>Find a revision, inspect its logs, or manage its workload.</p></div>
          <Link href="/dashboard/projects/new" className="atlas-ui-action"><Plus size={16} aria-hidden="true" /> New Project</Link>
        </div>
        <dl className="workspace-overview-metrics" aria-label="Deployment totals">
          {metrics.map(([key, label]) => <div key={key}><dt>{label}</dt>
            <dd>{totals?.[key] == null ? "—" : key === "successRate" ? `${totals[key]}%` : totals[key]}</dd>
          </div>)}
        </dl>
      </section>
      <section aria-label="Deployment history">
        <div className="atlas-release-filters">
          <label><Search size={16} aria-hidden="true" /><span className="sr-only">Search deployments</span>
            <input type="search" placeholder="Search by project, branch or revision" value={search} onChange={event => setSearch(event.target.value)} />
          </label>
          <select aria-label="Filter deployments by status" value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="">All statuses</option>
            {states.map(state => <option key={state} value={state}>{state.replaceAll("_"," ")}</option>)}
          </select>
          <select aria-label="Sort deployments by" value={sort} onChange={event => setSort(event.target.value as Sort)}>
            <option value="createdAt">Created date</option><option value="projectName">Project</option><option value="status">Status</option>
          </select>
          <Button variant="outline" aria-label={ascending ? "Sort descending" : "Sort ascending"} onClick={() => setAscending(!ascending)}>
            {ascending ? <ArrowUp size={15} aria-hidden="true" /> : <ArrowDown size={15} aria-hidden="true" />}
          </Button>
        </div>
        {sessionError && <div className="workspace-ledger-message" role="alert"><span>Could not verify your workspace session. Reload to retry or sign out from the Account menu.</span>
          <button type="button" onClick={() => window.location.reload()}><RotateCw size={15} aria-hidden="true" /> Reload</button></div>}
        {failed && <div className="workspace-ledger-message" role="status"><span>Could not refresh the release history.</span>
          <button type="button" onClick={() => setRefresh(n => n + 1)}><RotateCw size={15} aria-hidden="true" /> Retry</button></div>}
        {results ? <>
          <p className="atlas-release-count">{results.length} of {records?.length} recorded deployments</p>
          {results.length ? <DeploymentLedger records={results} /> :
            <div className="workspace-ledger-message">{records?.length ? "No deployments match these filters." : "Create a project to see its first deployment here."}</div>}
        </> : !failed && <p className="workspace-ledger-message" role="status">Loading deployments…</p>}
      </section>
    </div>
  </DashboardLayout>;
}
