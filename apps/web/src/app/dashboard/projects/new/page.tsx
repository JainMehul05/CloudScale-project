"use client";

import { useState, useSyncExternalStore, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, ArrowRight, GitBranch, GitFork, SquareTerminal } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/cloudscale/ToastProvider";

const subscribeToHydration = () => () => {};
const initial = { repository: "", name: "", branch: "main" };

function repositoryPath(value: string) {
  const path = value.trim().replace(/^https:\/\/github\.com\//i, "").replace(/\/$/, "");
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(path) ? path : null;
}

export default function NewProjectPage() {
  const router = useRouter();
  const { addToast } = useToast();
  const hydrated = useSyncExternalStore(subscribeToHydration, () => true, () => false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof typeof initial | "request", string>>>({});
  const source = repositoryPath(form.repository);

  function change(key: keyof typeof initial, value: string) {
    setForm(previous => ({ ...previous, [key]: value }));
    setErrors(previous => ({ ...previous, [key]: undefined, request: undefined }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const problems: typeof errors = {};
    if (!source) problems.repository = "Enter a GitHub repository as owner/repository or an HTTPS GitHub URL.";
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(form.name.trim())) problems.name = "Enter a valid project name. Use up to 80 letters, numbers, hyphens, or underscores.";
    if (!form.branch.trim()) problems.branch = "Enter the branch to deploy.";
    setErrors(problems);
    const invalid = Object.keys(problems)[0];
    if (invalid) {
      event.currentTarget.querySelector<HTMLElement>(`#${invalid}`)?.focus();
      return;
    }

    setBusy(true);
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: form.name.trim(), githubRepo: "https://github.com/" + source, branch: form.branch.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "CloudScale could not create the project.");
      addToast({ message: "Project created and deployment queued.", type: "success" });
      router.push(`/dashboard/projects/${data.id}`);
    } catch (error) {
      setErrors({ request: error instanceof Error ? error.message : "CloudScale could not create the project." });
    } finally {
      setBusy(false);
    }
  }

  return <DashboardLayout title="New project" description="Create a project and queue its first Docker build.">
    <div className="atlas-projects atlas-project-setup">
      <nav className="atlas-project-path" aria-label="Project navigation"><Link href="/dashboard/projects"><ArrowLeft size={16} aria-hidden="true" /> Back to projects</Link></nav>
      <header className="atlas-project-heading">
        <h2>Connect a repository.</h2>
        <p>Choose the source and branch CloudScale should build for your first deployment.</p>
      </header>
      <form className="atlas-setup-grid" onSubmit={submit} noValidate aria-busy={busy}>
        <div className="atlas-project-panel atlas-setup-fields">
          <fieldset disabled={busy}>
            <legend><span>01</span> GitHub source</legend>
            <div className="atlas-project-field">
              <label htmlFor="repository">GitHub repository</label>
              <div className="atlas-input-icon"><GitFork size={17} aria-hidden="true" /><input id="repository" type="text" autoCapitalize="none" spellCheck={false} autoComplete="off" placeholder="owner/repository" value={form.repository} required aria-invalid={Boolean(errors.repository)} aria-describedby="repository-hint" onChange={event => change("repository", event.target.value)} /></div>
              <p id="repository-hint" className={errors.repository && "atlas-project-error"}>{errors.repository || "Paste an HTTPS GitHub URL or enter owner/repository."}</p>
            </div>
            <div className="atlas-project-field">
              <label htmlFor="branch">Branch</label>
              <div className="atlas-input-icon"><GitBranch size={16} aria-hidden="true" /><input id="branch" type="text" autoCapitalize="none" spellCheck={false} autoComplete="off" value={form.branch} required aria-invalid={Boolean(errors.branch)} aria-describedby="branch-hint" onChange={event => change("branch", event.target.value)} /></div>
              <p id="branch-hint" className={errors.branch && "atlas-project-error"}>{errors.branch || "Enter the branch containing your Dockerfile."}</p>
            </div>
          </fieldset>
          <fieldset disabled={busy}>
            <legend><span>02</span> Project identity</legend>
            <div className="atlas-project-field">
              <label htmlFor="name">Project name</label>
              <input id="name" type="text" autoComplete="off" placeholder="my-service" value={form.name} required aria-invalid={Boolean(errors.name)} aria-describedby="name-hint" onChange={event => change("name", event.target.value)} />
              <p id="name-hint" className={errors.name && "atlas-project-error"}>{errors.name || "Use a name that identifies this service in your workspace."}</p>
            </div>
          </fieldset>
        </div>
        <aside className="atlas-project-panel atlas-setup-review">
          <h3><SquareTerminal size={19} aria-hidden="true" /> First deployment</h3>
          <dl className="atlas-project-definitions">
            <div><dt>Repository</dt><dd>{source || "Choose a repository"}</dd></div>
            <div><dt>Branch</dt><dd>{form.branch.trim() || "Choose a branch"}</dd></div>
            <div><dt>Project</dt><dd>{form.name.trim() || "Enter a name"}</dd></div>
            <div><dt>Environment</dt><dd>Production</dd></div>
          </dl>
          <p>Your configured worker reads the source and queues a Docker build. GitHub App automation can be linked from project settings.</p>
          {errors.request && <p role="alert" className="atlas-project-error">{errors.request}</p>}
          <div className="atlas-project-actions">
            <Button type="submit" disabled={busy || !hydrated}>{busy ? "Creating project…" : "Create Project"}<ArrowRight size={16} aria-hidden="true" /></Button>
            <Link className="atlas-project-text-link" href="/dashboard/projects">Cancel</Link>
          </div>
        </aside>
      </form>
    </div>
  </DashboardLayout>;
}
