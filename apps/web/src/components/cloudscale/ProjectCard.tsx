"use client";

import Link from "next/link";
import { ArrowUpRight, GitBranch, GitFork, Settings, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { StatusBadge, type DeploymentStatus } from "./StatusBadge";
import { cn } from "@/lib/design-system";

export interface ProjectData {
  id: string;
  name: string;
  githubRepo: string;
  branch: string;
  port?: number;
  createdAt: Date | string;
  latestDeployment?: {
    id: string;
    status: DeploymentStatus;
    createdAt: Date | string;
    liveUrl?: string | null;
    deploymentUrl?: string | null;
  } | null;
  deploymentCount?: number;
}

export interface ProjectCardProps {
  project: ProjectData;
  className?: string;
  onDeploy?: (projectId: string) => void;
  onSettings?: (projectId: string) => void;
  onDelete?: (projectId: string) => void;
  onViewDeployment?: (deploymentId: string) => void;
  variant?: "default" | "compact";
}

export function ProjectCard({
  project, className, onDeploy, onSettings, onDelete, onViewDeployment, variant = "default",
}: ProjectCardProps) {
  const latest = project.latestDeployment;
  const repo = project.githubRepo.replace(/^https:\/\/github\.com\//i, "").replace(/\.git\/?$/, "");
  const projectHref = `/dashboard/projects/${project.id}`;
  const building = latest?.status === "BUILDING" || latest?.status === "STARTING" || latest?.status === "HEALTH_CHECK";
  const created = new Date(latest?.createdAt ?? project.createdAt);

  return <article className={cn("atlas-project-card", className)} data-variant={variant} role="listitem">
    <div className="atlas-project-card-identity">
      <span className="atlas-project-card-icon"><GitFork size={19} aria-hidden="true" /></span>
      <div>
        <Link className="atlas-project-card-name" href={projectHref}>{project.name}</Link>
        <p title={project.githubRepo}>{repo}</p>
      </div>
    </div>
    <div className="atlas-project-card-source">
      <span><GitBranch size={15} aria-hidden="true" />{project.branch}</span>
      {!!project.port && <span>Port {project.port}</span>}
      {project.deploymentCount !== undefined && <span>{project.deploymentCount} deployments</span>}
    </div>
    <div className="atlas-project-card-release">
      {latest ? <StatusBadge status={latest.status} showDot /> : <span className="atlas-project-muted">No deployment</span>}
      <span className="atlas-project-muted"><time dateTime={created.toISOString()}>{created.toLocaleDateString()}</time></span>
      {latest && (onViewDeployment ?
        <button type="button" className="atlas-project-text-link" onClick={() => onViewDeployment(latest.id)}>Latest release <ArrowUpRight size={14} aria-hidden="true" /></button> :
        <Link className="atlas-project-text-link" href={`/dashboard/deployments/${latest.id}`}>Latest release <ArrowUpRight size={14} aria-hidden="true" /></Link>)}
    </div>
    <div className="atlas-project-card-actions">
      {variant === "default" && onDeploy && <Button type="button" variant="outline" onClick={() => onDeploy(project.id)} disabled={building}>{building ? "Deploying…" : "Deploy"}</Button>}
      {onSettings
        ? <Button type="button" variant="ghost" size="icon" aria-label="Project settings" onClick={() => onSettings(project.id)}><Settings size={16} aria-hidden="true" /></Button>
        : <Link className="atlas-project-icon-action" aria-label={`Settings for ${project.name}`} href={projectHref + "/settings"}><Settings size={17} aria-hidden="true" /></Link>}
      {onDelete && <Button type="button" variant="ghost" size="icon" aria-label="Delete project" onClick={() => onDelete(project.id)}><Trash2 size={16} aria-hidden="true" /></Button>}
    </div>
  </article>;
}
