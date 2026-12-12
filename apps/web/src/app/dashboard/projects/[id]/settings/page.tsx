"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, GitFork, Settings2, Trash2 } from "lucide-react";
import { DashboardLayout } from "@/components/cloudscale/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { GitHubProjectSettings } from "@/components/cloudscale/GitHubProjectSettings";
import { useToast } from "@/components/cloudscale/ToastProvider";

type Project = { id: string; name: string; repository: string; branch: string; deployments?: { id: string }[] };
const sections = [
  { id: "general", label: "General", icon: Settings2 },
  { id: "github", label: "GitHub", icon: GitFork },
  { id: "danger", label: "Danger Zone", icon: Trash2 },
] as const;

export default function ProjectSettingsPage() {
  const { id } = useParams<{ id: string }>();
  return <ProjectSettings key={id} id={id} />;
}

function ProjectSettings({ id }: { id: string }) {
  const router = useRouter();
  const { addToast } = useToast();
  const [project, setProject] = useState<Project>();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [bootError, setBootError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [section, setSection] = useState<(typeof sections)[number]["id"]>("general");
  const [operation, setOperation] = useState<"save" | "delete">();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const cancelDelete = useRef<HTMLButtonElement>(null);
  const endpoint = `/api/projects/${id}`;

  useEffect(() => {
    const request = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: request.signal }).then(async response => {
      if (!response.ok) throw new Error(response.status === 404 || response.status === 403
        ? "This project does not exist or is unavailable to your account."
        : "CloudScale could not load these settings.");
      const data = await response.json();
      if (!request.signal.aborted) { setProject(data); setName(data.name); }
    }).catch(error => {
      if (!request.signal.aborted) setBootError(error.message || "CloudScale could not load these settings.");
    });
    return () => request.abort();
  }, [attempt, endpoint]);

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!project || operation) return;
    const next = name.trim();
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(next)) { setError("Use up to 80 letters, numbers, hyphens, or underscores."); return; }
    setOperation("save");
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: next }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "CloudScale could not update the project.");
      setProject({ ...project, name: data.name }); setName(data.name);
      addToast({ message: "Project updated.", type: "success" });
    } catch (error) {
      setError(error instanceof Error ? error.message : "CloudScale could not update the project.");
    } finally { setOperation(undefined); }
  }

  async function remove() {
    if (operation) return;
    setOperation("delete");
    setError("");
    try {
      const response = await fetch(endpoint, { method: "DELETE" });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "CloudScale could not delete the project.");
      setDeleteOpen(false);
      addToast({ message: "Project deleted.", type: "success" });
      router.push("/dashboard/projects");
    } catch (error) {
      setError(error instanceof Error ? error.message : "CloudScale could not delete the project.");
    } finally { setOperation(undefined); }
  }

  return <DashboardLayout title="Project settings" description={project?.name}>
    <div className="atlas-projects atlas-project-settings">
      <nav className="atlas-project-path" aria-label="Project navigation">
        <Link href={`/dashboard/projects/${id}`}><ArrowLeft size={16} aria-hidden="true" /> Back to project</Link>
      </nav>
      {!project ? <section className="atlas-project-panel atlas-project-empty">
        {bootError ? <><p role="alert">{bootError}</p><Button variant="outline" onClick={() => { setBootError(""); setAttempt(n => n + 1); }}>Retry</Button></> : <p role="status">Loading settings…</p>}
      </section> : <>
        <header className="atlas-project-heading"><h2>Project configuration</h2><p>Manage identity, GitHub automation and project removal for {project.name}.</p></header>
        <div className="atlas-project-settings-layout">
          <nav className="atlas-project-panel atlas-project-settings-nav" aria-label="Project settings sections">
            {sections.map(({ id, label, icon: Icon }) => <button key={id} type="button" aria-pressed={section === id} onClick={() => { setError(""); setSection(id); }}><Icon size={16} aria-hidden="true" />{label}</button>)}
          </nav>
          {section === "general" && <form className="atlas-project-panel atlas-project-settings-content" onSubmit={update}>
            <h3>Project identity</h3>
            <div className="atlas-project-field">
              <label htmlFor="project-settings-name">Project name</label><input id="project-settings-name" value={name} onChange={event => { setName(event.target.value); setError(""); }} aria-invalid={Boolean(error)} autoComplete="off" required />
              <p>Use letters, numbers, hyphens, or underscores.</p>
            </div>
            <dl className="atlas-project-definitions"><div><dt>Source repository</dt><dd>{project.repository.replace(/^https:\/\/github\.com\//, "")}</dd></div><div><dt>Default branch</dt><dd>{project.branch}</dd></div></dl>
            {error && <p role="alert" className="atlas-project-error">{error}</p>}
            <div className="atlas-project-actions"><Button type="submit" disabled={!!operation || name.trim() === project.name}>{operation === "save" ? "Saving…" : "Save Changes"}</Button></div>
          </form>}
          {section === "github" && <GitHubProjectSettings projectId={id} />}
          {section === "danger" && <section className="atlas-project-panel atlas-project-settings-content atlas-project-danger">
            <div><h3>Delete project</h3><p>Remove this project and its configuration permanently. Existing deployments must be deleted first.</p></div>
            <Dialog open={deleteOpen} onOpenChange={open => { if (operation !== "delete") { setDeleteOpen(open); setError(""); } }}>
              <DialogTrigger render={<Button variant="destructive" />}><Trash2 size={17} aria-hidden="true" />Delete Project</DialogTrigger>
              <DialogContent initialFocus={cancelDelete} showCloseButton={operation !== "delete"}>
                <DialogTitle>Delete {project.name}?</DialogTitle>
                <DialogDescription>This removes its configuration and environment variables. CloudScale will refuse deletion while any deployment remains.</DialogDescription>
                {error && <p role="alert" className="atlas-project-error">{error}</p>}
                <DialogFooter><DialogClose render={<Button ref={cancelDelete} variant="outline" disabled={operation === "delete"} />}>Cancel</DialogClose>
                  <Button type="button" variant="destructive" disabled={!!operation} onClick={remove}>{operation === "delete" ? "Deleting…" : "Confirm deletion"}</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </section>}
        </div>
      </>}
    </div>
  </DashboardLayout>;
}
