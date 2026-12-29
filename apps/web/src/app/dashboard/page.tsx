"use client";

export const dynamic = "force-dynamic";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Plus,
  Loader2,
  Server,
  ArrowRight,
} from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { ProjectCard } from "@/components/cloudscale/ProjectCard";
import { DeploymentLedger, type DeploymentRecord } from "@/components/cloudscale/DeploymentLedger";
import { DeploymentStatus } from "@/components/cloudscale/StatusBadge";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ActivityFeed } from "@/components/cloudscale/ActivityFeed";
import { useToast } from "@/components/cloudscale/ToastProvider";
import { useAuthMode } from "@/components/auth/AuthModeContext";
import { cn, componentStyles } from "@/lib/design-system";

interface ProjectData {
  id: string;
  name: string;
  githubRepo: string;
  branch: string;
  port: number;
  createdAt: string;
  latestDeployment?: {
    id: string;
    status: DeploymentStatus;
    createdAt: string;
    liveUrl?: string | null;
    deploymentUrl?: string | null;
  } | null;
  deploymentCount?: number;
}

interface StatsData {
  totalProjects: number;
  activeProjects: number;
  runningDeployments: number;
  totalDeployments: number;
  successfulDeployments: number;
  failedDeployments: number;
  successRate: number;
}

function ProjectSkeleton() {
  return (
    <div className={cn(componentStyles.card.base, componentStyles.card.hover, componentStyles.card.elevated, "p-5 space-y-4")}>
      <Skeleton className="h-6 w-1/3 rounded" />
      <Skeleton className="h-4 w-1/2 rounded" />
      <Skeleton className="h-4 w-1/4 rounded" />
      <div className="flex items-center gap-3 pt-4">
        <Skeleton className="h-6 w-24 rounded-full" />
        <Skeleton className="h-6 w-16 rounded-full" />
      </div>
    </div>
  );
}

function EmptyState({ icon: Icon, title, description, actionLabel, onAction, variant = "default" }: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel: string;
  onAction: () => void;
  variant?: "default" | "centered";
}) {
  return (
    <motion.div
      initial={{ y: 20 }}
      animate={{ y: 0 }}
      className={cn(
        componentStyles.card.base,
        componentStyles.card.hover,
        componentStyles.card.elevated,
        "p-5 md:p-6 text-center",
        variant === "centered" && "py-4 md:py-5"
      )}
      style={{ minHeight: variant === "centered" ? "240px" : "auto" }}
    >
      <motion.div
        initial={{ scale: 0.8 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 200, delay: 0.1 }}
        className="w-10 h-10 mx-auto mb-2 rounded-xl flex items-center justify-center border border-white/10"
        style={{ background: "linear-gradient(135deg, rgba(229,207,170,0.16) 0%, rgba(190,155,95,0.08) 100%)" }}
      >
        <Icon className="w-5 h-5 text-[#e5cfaa]" />
      </motion.div>
      <motion.h3
        initial={{ y: 10 }}
        animate={{ y: 0 }}
        transition={{ delay: 0.1 }}
        className="text-base font-medium text-white mb-1"
      >
        {title}
      </motion.h3>
      <motion.p
        initial={{ y: 10 }}
        animate={{ y: 0 }}
        transition={{ delay: 0.2 }}
        className="text-sm text-zinc-500 mb-3 max-w-sm mx-auto leading-relaxed"
      >
        {description}
      </motion.p>
      <motion.button
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
        onClick={onAction}
        className="inline-flex items-center gap-2 bg-gradient-to-b from-[#f8e7c7] to-[#d4b078] hover:brightness-105 text-[#1d170f] px-4 py-2 rounded-xl text-sm font-semibold border border-[#fff7e4]/50 transition-[filter,transform] duration-200 cursor-pointer"
      >
        <Plus className="w-4 h-4" />
        {actionLabel}
      </motion.button>
    </motion.div>
  );
}

export default function DashboardPage() {
  const [projects, setProjects] = useState<ProjectData[]>([]);
  const [recentDeployments, setRecentDeployments] = useState<DeploymentRecord[]>([]);
  const [activityRecords, setActivityRecords] = useState<DeploymentRecord[]>([]);
  const [activityHours, setActivityHours] = useState(24);
  const [inspectedActivity, setInspectedActivity] = useState<number>();
  const [activityLoadedAt, setActivityLoadedAt] = useState(0);
  const [deploymentsUnavailable, setDeploymentsUnavailable] = useState(false);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isDeploymentsLoading, setIsDeploymentsLoading] = useState(true);
  const [isStatsLoading, setIsStatsLoading] = useState(true);
  const [isDeployModalOpen, setIsDeployModalOpen] = useState(false);
  const [isDeploying, setIsDeploying] = useState(false);
  const [formData, setFormData] = useState({
    name: "",
    repository: "",
    branch: "main",
    framework: "Next.js",
  });
  const abortControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const intervalRef = useRef<NodeJS.Timeout | null>(null);
  const router = useRouter();
  const { addToast } = useToast();
  const { managedIdentity } = useAuthMode();
  const [sessionError, setSessionError] = useState(false);

  const handleUnauthorized = useCallback(() => {
    if (!mountedRef.current) return;
    if (managedIdentity) {
      // Never bounce back to /auth/signin while Clerk may still hold an active session.
      setSessionError(true);
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
      return;
    }
    router.push("/auth/signin?callbackUrl=/dashboard");
  }, [managedIdentity, router]);

  const fetchProjects = useCallback(async () => {
    if (!mountedRef.current) return;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const res = await fetch("/api/projects", {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        throw new Error("Failed to fetch projects");
      }
      const data = await res.json();
      if (mountedRef.current && !controller.signal.aborted) {
        setProjects(data);
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      if (!mountedRef.current) return;
      console.error("Failed to fetch projects:", error);
      addToast({ message: "Failed to load projects", type: "error" });
    } finally {
      if (mountedRef.current && abortControllerRef.current === controller) {
        setIsLoading(false);
      }
    }
  }, [addToast, handleUnauthorized]);

  const fetchRecentDeployments = useCallback(async () => {
    if (!mountedRef.current) return;

    try {
      const res = await fetch("/api/deployments", { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        throw new Error("Failed to fetch deployments");
      }
      const allDeployments: DeploymentRecord[] = await res.json();
      if (mountedRef.current) {
        setRecentDeployments(allDeployments.slice(0, 6));
        setActivityRecords(allDeployments.slice(0, 100));
        setActivityLoadedAt(Date.now());
        setDeploymentsUnavailable(false);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      console.error("Failed to fetch deployments:", error);
      setDeploymentsUnavailable(true);
    } finally {
      if (mountedRef.current) {
        setIsDeploymentsLoading(false);
      }
    }
  }, [handleUnauthorized]);

  const fetchStats = useCallback(async () => {
    if (!mountedRef.current) return;

    try {
      const res = await fetch("/api/projects/stats", { cache: "no-store" });
      if (!res.ok) {
        if (res.status === 401) {
          handleUnauthorized();
          return;
        }
        throw new Error("Failed to fetch stats");
      }
      const data = await res.json();
      if (mountedRef.current) {
        setStats(data);
      }
    } catch (error) {
      if (!mountedRef.current) return;
      console.error("Failed to fetch stats:", error);
    } finally {
      if (mountedRef.current) {
        setIsStatsLoading(false);
      }
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    mountedRef.current = true;
    const init = () => {
      fetchProjects();
      fetchRecentDeployments();
      fetchStats();
    };
    const startup = setTimeout(init, 0);

    intervalRef.current = setInterval(() => {
      fetchProjects();
      fetchRecentDeployments();
      fetchStats();
    }, 10000);

    return () => {
      mountedRef.current = false;
      clearTimeout(startup);
      if (intervalRef.current) clearInterval(intervalRef.current);
      if (abortControllerRef.current) abortControllerRef.current.abort();
    };
  }, [fetchProjects, fetchRecentDeployments, fetchStats]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mountedRef.current) return;
    setIsDeploying(true);

    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: formData.name,
          githubRepo: formData.repository,
          branch: formData.branch,
          framework: formData.framework,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json();
        throw new Error(errorData.error || "Failed to create project");
      }

      await res.json();
      await fetchProjects();
      await fetchRecentDeployments();
      await fetchStats();
      if (mountedRef.current) {
        setFormData({ name: "", repository: "", branch: "main", framework: "Next.js" });
        setIsDeployModalOpen(false);
        addToast({ message: "Project created successfully", type: "success" });
      }
    } catch (error) {
      if (mountedRef.current) {
        addToast({ message: error instanceof Error ? error.message : "Failed to create project", type: "error" });
      }
    } finally {
      if (mountedRef.current) {
        setIsDeploying(false);
      }
    }
  };

  const summary = [
    { label: "Projects", value: stats?.totalProjects, href: "/dashboard/projects" },
    { label: "Deployments", value: stats?.totalDeployments, href: "/dashboard/deployments" },
    { label: "Running", value: stats?.runningDeployments, href: "/dashboard/monitoring" },
    { label: "Failed", value: stats?.failedDeployments, href: "/dashboard/logs" },
  ];
  const newestFailure = activityRecords.find(row => row.status === "FAILED");
  const interval = activityHours * 3600000 / 12;
  const end = activityLoadedAt + 1;
  const bins = Array.from({ length: 12 }, (_, index) => ({
    start: end - (12 - index) * interval, total: 0, failed: 0,
  }));
  for (const item of activityRecords) {
    const bin = bins[Math.floor((Date.parse(item.createdAt) - bins[0].start) / interval)];
    if (!bin) continue;
    bin.total++;
    if (item.status === "FAILED") bin.failed++;
  }
  const peak = Math.max(1, ...bins.map(bin => bin.total));
  const inspected = bins.find(bin => bin.start === inspectedActivity) ?? bins.findLast(bin => bin.total > 0) ?? bins[11];
  const activityTime = (time: number) => new Date(time).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const deploymentCount = (count: number) => `${count} ${count === 1 ? "deployment" : "deployments"}`;

  return (
    <DashboardLayout
      title="Dashboard"
      description="Your release workspace."
    >
      <Dialog open={isDeployModalOpen} onOpenChange={setIsDeployModalOpen}>
      <div className="space-y-8">
        {sessionError && (
          <div role="alert" className="workspace-ledger-message">
            <span>Could not verify your workspace session. Reload to retry or sign out from the Account menu.</span>
            <button type="button" onClick={() => window.location.reload()}>Reload</button>
          </div>
        )}
        <section className="workspace-overview" aria-labelledby="overview-heading">
          <div className="workspace-overview-heading">
            <div><h2 id="overview-heading">Deployment overview</h2><p>Review current workloads and deployment outcomes.</p></div>
            <DialogTrigger render={<Button type="button" variant="default" className="gap-2" />}>
              <Plus size={17} aria-hidden="true" /> New Project
            </DialogTrigger>
          </div>
          <dl className="workspace-overview-metrics" aria-busy={isStatsLoading}>
            {summary.map(({ label, value, href }) => <div key={label}>
              <dt><Link href={href}>{label}<ArrowRight size={14} aria-hidden="true" /></Link></dt>
              <dd>{value ?? "—"}</dd>
            </div>)}
          </dl>
        </section>

        <div className="workspace-overview-grid">
          <section className="workspace-overview-releases" aria-labelledby="overview-releases-title">
            <div className="workspace-section-heading">
              <h2 id="overview-releases-title">Recent deployments</h2>
              <Link href="/dashboard/deployments">Deployment history <ArrowRight size={15} aria-hidden="true" /></Link>
            </div>
            {deploymentsUnavailable && <div className="workspace-ledger-message" role="status">
              <span>Could not refresh deployments.</span>
              <button type="button" onClick={fetchRecentDeployments}>Try again</button>
            </div>}
            {isDeploymentsLoading ? (
              <div className="workspace-ledger-message" role="status">Loading deployments…</div>
            ) : recentDeployments.length > 0 ? (
              <DeploymentLedger records={recentDeployments} />
            ) : !deploymentsUnavailable && (
              <div className="workspace-ledger-message">Your first deployment will appear here after you create a project.</div>
            )}
          </section>
          <div id="activity" className="workspace-overview-activity"><ActivityFeed limit={10} /></div>
          {!isDeploymentsLoading && activityRecords.length > 0 && <section className="atlas-overview-flow" aria-label="Recent deployment activity">
          <figure className="atlas-overview-signal">
            <div className="workspace-section-heading"><h2><Activity size={18} aria-hidden="true" /> Deployment activity</h2>
              <div role="group" aria-label="Activity range">{[6, 24].map(hours => (
                <button key={hours} type="button" aria-pressed={activityHours === hours} onClick={() => {
                  setActivityHours(hours);
                  setInspectedActivity(undefined);
                }}>{hours} h</button>
              ))}</div>
            </div>
            <div className="atlas-overview-bars" role="group" aria-label="Deployment activity intervals">{bins.map(({ start, total, failed }) => <button key={start} type="button"
              aria-label={`${new Date(start).toLocaleString()}, ${deploymentCount(total)}, ${failed} failed`}
              aria-pressed={inspected.start === start} onFocus={() => setInspectedActivity(start)}
              onPointerEnter={() => setInspectedActivity(start)} onClick={() => setInspectedActivity(start)}>
              <span aria-hidden="true" style={{ height: (total - failed) * 100 / peak + "%" }} />
              <span aria-hidden="true" style={{ height: failed * 100 / peak + "%" }} />
            </button>)}</div>
            <div className="atlas-overview-axis" aria-hidden="true">
              <span>{activityHours}h ago · {activityTime(bins[0].start)}</span>
              <span>{activityHours / 2}h ago · {activityTime(bins[6].start)}</span>
              <span>Now · {activityTime(end)}</span>
            </div>
            <figcaption><span>{activityTime(inspected.start)}–{activityTime(inspected.start + interval)} · {deploymentCount(inspected.total)} · {inspected.failed} failed</span>
              <span>{bins.reduce((sum, bin) => sum + bin.total, 0)} shown, up to 100 recent records</span></figcaption>
          </figure>
          {newestFailure && <aside className="atlas-overview-incident">
            <h3><AlertTriangle size={18} aria-hidden="true" /> Latest failed deployment</h3>
            <p>{newestFailure.projectName}</p>
            <Link href={`/dashboard/deployments/${newestFailure.id}/copilot`}>Analyze failure <ArrowRight size={15} aria-hidden="true" /></Link>
          </aside>}
        </section>}

          <div className="workspace-overview-projects" style={{ gridColumn: "1 / -1" }}>
            {/* Projects */}
            <motion.div
              initial={{ y: 20 }}
              animate={{ y: 0 }}
              transition={{ duration: 0.4, delay: 0.1 }}
              className="space-y-4"
            >
              <div className="flex items-center justify-between">
                <h2 className="text-xl font-semibold tracking-tight text-white">Your Projects</h2>
                <Link href="/dashboard/projects" className="flex items-center gap-1 text-sm text-zinc-400 hover:text-white">All projects <ArrowRight size={14} aria-hidden="true" /></Link>
              </div>

              {isLoading ? (
                <div className="workspace-project-grid" role="group" aria-busy="true" aria-label="Loading projects">
                  {[1, 2, 3].map((i) => <ProjectSkeleton key={i} />)}
                </div>
              ) : projects.length === 0 ? (
                <EmptyState
                  icon={Server}
                  title="No projects yet"
                  description="Deploy your first GitHub repository and CloudScale will handle builds, containers, and deployment automatically."
                  actionLabel="Deploy Your First Project"
                  onAction={() => setIsDeployModalOpen(true)}
                  variant="centered"
                />
              ) : (
                <div className="workspace-project-grid" role="list" aria-label="Projects">
                  {projects.map((project) => (
                    <ProjectCard
                      key={project.id}
                      project={project}
                      onDeploy={() => router.push(`/dashboard/projects/${project.id}`)}
                    />
                  ))}
                </div>
              )}
            </motion.div>

          </div>
        </div>
      </div>

        <DialogContent className="sm:max-w-lg max-h-[calc(100svh-2rem)] overflow-y-auto gap-0 rounded-md border border-border p-0">
                <div className="p-5 pr-12 border-b border-border">
                  <DialogTitle>New Project</DialogTitle>
                  <DialogDescription>Deploy a new project from GitHub.</DialogDescription>
                </div>

                <form onSubmit={handleCreateProject} className="p-5 space-y-5">
                  <div className="space-y-4">
                    <div>
                      <label htmlFor="overview-repository" className="block text-sm font-medium text-[#ded4c7] mb-1.5">Repository</label>
                      <input
                        id="overview-repository"
                        required
                        type="url"
                        placeholder="https://github.com/owner/repository"
                        value={formData.repository}
                        onChange={(e) => setFormData({ ...formData, repository: e.target.value })}
                        className="w-full bg-[#171613] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#e5cfaa]/50 focus:border-[#e5cfaa]/60 transition-colors"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label htmlFor="overview-name" className="block text-sm font-medium text-[#ded4c7] mb-1.5">Project Name</label>
                        <input
                          id="overview-name"
                          required
                          type="text"
                          placeholder="my-awesome-app"
                          value={formData.name}
                          onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                          className="w-full bg-[#171613] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#e5cfaa]/50 focus:border-[#e5cfaa]/60 transition-colors"
                        />
                      </div>
                      <div>
                        <label htmlFor="overview-framework" className="block text-sm font-medium text-[#ded4c7] mb-1.5">Framework</label>
                        <select
                          id="overview-framework"
                          value={formData.framework}
                          onChange={(e) => setFormData({ ...formData, framework: e.target.value })}
                          className="w-full bg-[#171613] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#e5cfaa]/50 focus:border-[#e5cfaa]/60 transition-colors appearance-none"
                        >
                          <option>Next.js</option>
                          <option>Node.js</option>
                          <option>React</option>
                          <option>Vue</option>
                          <option>Docker</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="overview-branch" className="block text-sm font-medium text-[#ded4c7] mb-1.5">Branch</label>
                      <input
                        id="overview-branch"
                        required
                        type="text"
                        value={formData.branch}
                        onChange={(e) => setFormData({ ...formData, branch: e.target.value })}
                        className="w-full bg-[#171613] border border-white/10 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-[#e5cfaa]/50 focus:border-[#e5cfaa]/60 transition-colors"
                      />
                    </div>
                  </div>

                  <div className="pt-4 flex justify-end gap-3 border-t border-white/10">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setIsDeployModalOpen(false)}
                      className="text-zinc-300 hover:text-white"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      disabled={isDeploying || !formData.repository || !formData.name}
                      className={cn(componentStyles.button.primary, "flex items-center gap-2", "disabled:opacity-50 disabled:cursor-not-allowed")}
                    >
                      {isDeploying ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Deploying...
                        </>
                      ) : (
                        <>
                          Create
                          <Plus className="w-4 h-4" />
                        </>
                      )}
                    </Button>
                  </div>
                </form>
        </DialogContent>
      </Dialog>
    </DashboardLayout>
  );
}
