"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { GitFork, Link2, Unlink2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

const defaults = { dockerfile: "Dockerfile", context: ".", healthPath: "/health", port: 3000, memoryMb: 512, cpuPercent: 50 };
type Repository = { id: string; name: string; branch: string };
type Connection = {
  installationId: string;
  repository: string;
  repositoryId: string;
  productionBranch: string;
  autoDeploy: boolean;
  previews: boolean;
  settings: typeof defaults;
};

const initial = {
  installationId: "", repositoryId: "", productionBranch: "main", autoDeploy: false, previews: false,
  ...defaults,
};

async function requestJson(url: string, options?: RequestInit) {
  const response = await fetch(url, { cache: "no-store", ...options });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(result?.error || "GitHub request failed.");
  return result;
}

export function GitHubProjectSettings({ projectId }: { projectId: string }) {
  const endpoint = `/api/projects/${projectId}/github`;
  const [connection, setConnection] = useState<Connection | null>(null);
  const [installations, setInstallations] = useState<string[]>([]);
  const [repositories, setRepositories] = useState<Repository[]>([]);
  const [page, setPage] = useState(0);
  const [more, setMore] = useState(false);
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const cancelDisconnect = useRef<HTMLButtonElement>(null);
  const operations = useRef(new Set<AbortController>());

  useEffect(() => {
    const controller = new AbortController();
    const pending = operations.current;
    requestJson(endpoint, { signal: controller.signal }).then(({ connection, installations }) => {
      if (controller.signal.aborted) return;
      setConnection(connection);
      setInstallations(installations);
      if (connection) {
        const { installationId, repositoryId, productionBranch, autoDeploy, previews, settings } = connection;
        setForm({ ...defaults, ...settings, installationId, repositoryId, productionBranch, autoDeploy, previews });
      }
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setError(error.message);
    }).finally(() => {
      if (!controller.signal.aborted) setBusy(false);
    });
    return () => { controller.abort(); pending.forEach(request => request.abort()); pending.clear(); };
  }, [endpoint]);

  function update<Key extends keyof typeof initial>(key: Key, value: (typeof initial)[Key]) {
    setForm(state => ({ ...state, [key]: value }));
    setMessage("");
  }

  async function loadRepositories(installationId: string, next: number) {
    setBusy(true);
    setError("");
    const request = new AbortController();
    operations.current.add(request);
    try {
      const query = new URLSearchParams({ installation: installationId, page: String(next) });
      const data = await requestJson(`${endpoint}?${query}`, { signal: request.signal });
      if (request.signal.aborted) return;
      setRepositories(current => next === 1 ? data.repositories : [...current, ...data.repositories]);
      setPage(next);
      setMore(data.more);
    } catch (error) {
      if (!request.signal.aborted) setError((error as Error).message);
    } finally {
      operations.current.delete(request);
      if (!request.signal.aborted) setBusy(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setConnection(await requestJson(endpoint, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form),
      }));
      setMessage("GitHub settings saved.");
    } catch (error) {
      setError((error as Error).message);
    } finally { setBusy(false); }
  }

  async function disconnect() {
    if (busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await requestJson(endpoint, { method: "DELETE" });
      setConnection(null);
      setForm(initial);
      setRepositories([]);
      setPage(0);
      setMore(false);
      setConfirmDisconnect(false);
      setMessage("GitHub repository disconnected. Preview cleanup has been requested.");
    } catch (error) {
      setError((error as Error).message);
    } finally { setBusy(false); }
  }

  return <section className="atlas-project-panel atlas-github-panel" aria-labelledby="github-deployment">
    <div className="atlas-github-connection">
      <div><h3 id="github-deployment"><GitFork size={18} aria-hidden="true" />GitHub deployment</h3>
        <p>{connection ? connection.repository : "Link an installed GitHub App to automate releases."}</p></div>
      <span className="atlas-github-state" data-connected={Boolean(connection)}>{connection ? <Link2 size={14} aria-hidden="true" /> : <Unlink2 size={14} aria-hidden="true" />}{connection ? "Connected" : "Disconnected"}</span>
    </div>
    {error && !confirmDisconnect && <p role="alert" className="atlas-project-error">{error}</p>}
    {message && <p role="status">{message}</p>}
    {busy && <p role="status">Working…</p>}
    {!busy && !installations.length && <p>Ask your CloudScale administrator for access to a GitHub App installation.</p>}
    {!!installations.length && <form onSubmit={save} aria-busy={busy}>
      <fieldset disabled={busy}>
        <legend>Source connection</legend>
        <div className="atlas-github-fields">
          <label className="atlas-github-field"><span>Installation</span>
            <select required value={form.installationId} onChange={event => {
              const installationId = event.target.value;
              setForm({ ...form, installationId, repositoryId: "" });
              setMessage("");
              setRepositories([]);
              setPage(0);
              setMore(false);
              if (installationId) void loadRepositories(installationId, 1);
            }}>
              <option value="">Select an installation</option>
              {installations.map(id => <option key={id}>{id}</option>)}
            </select>
          </label>
          <label className="atlas-github-field"><span>Repository</span>
            <select required value={form.repositoryId} onChange={event => {
              const selected = repositories.find(repository => repository.id === event.target.value);
              setMessage("");
              setForm(state => ({ ...state, repositoryId: event.target.value, productionBranch: selected?.branch || state.productionBranch }));
            }}>
              <option value="">Select a repository</option>
              {connection && connection.installationId === form.installationId &&
                !repositories.some(repository => repository.id === connection.repositoryId) &&
                <option value={connection.repositoryId}>{connection.repository}</option>}
              {repositories.map(repository => <option key={repository.id} value={repository.id}>{repository.name}</option>)}
            </select>
          </label>
          <label className="atlas-github-field"><span>Production branch</span>
            <input required value={form.productionBranch} onChange={event => update("productionBranch", event.target.value)} />
          </label>
        </div>
        {form.installationId && (page === 0 || more) &&
          <Button className="justify-self-start" type="button" variant="outline" onClick={() => loadRepositories(form.installationId, page + 1)}>{page ? "Load more repositories" : "Load repositories"}</Button>}
        {page > 0 && !repositories.length && <p>No repositories are available for this installation.</p>}
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Automation</legend>
        <div className="atlas-github-options">
          <label><input type="checkbox" checked={form.autoDeploy} onChange={event => update("autoDeploy", event.target.checked)} />Deploy pushes automatically</label>
          <label><input type="checkbox" checked={form.previews} onChange={event => update("previews", event.target.checked)} />Preview same-repository pull requests</label>
        </div>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>Build and runtime</legend>
        <div className="atlas-github-fields">
          {(["dockerfile", "context", "healthPath"] as const).map(key => <label className="atlas-github-field" key={key}>
            <span>{{ dockerfile: "Dockerfile path", context: "Build context", healthPath: "Health check path" }[key]}</span>
            <input required value={form[key]} onChange={event => update(key, event.target.value)} />
          </label>)}
          {([
            ["port", "Container port", 1024, 65535],
            ["memoryMb", "Memory limit (MiB)", 64, 512],
            ["cpuPercent", "CPU limit (%)", 10, 50],
          ] as const).map(([key, label, min, max]) => <label className="atlas-github-field" key={key}>
            <span>{label}</span><input required type="number" min={min} max={max} value={form[key] || ""} onChange={event => update(key, Number(event.target.value))} />
          </label>)}
        </div>
      </fieldset>
      <div className="atlas-project-actions"><Button type="submit" disabled={busy || !form.repositoryId}>Save GitHub settings</Button></div>
    </form>}
    {connection && <div className="atlas-github-disconnect">
      <div><h4>Remove automation</h4><p>Stop receiving GitHub events for this project and request cleanup of its pull-request previews.</p></div>
      <Dialog open={confirmDisconnect} onOpenChange={open => { if (!busy) { setConfirmDisconnect(open); setError(""); } }}>
        <DialogTrigger render={<Button variant="outline" disabled={busy} />}>Disconnect GitHub</DialogTrigger>
        <DialogContent initialFocus={cancelDisconnect} showCloseButton={!busy}>
          <DialogTitle>Disconnect {connection.repository}?</DialogTitle>
          <DialogDescription>Pushes and pull requests will stop triggering builds. CloudScale will request cleanup of existing previews.</DialogDescription>
          {error && <p role="alert" className="atlas-project-error">{error}</p>}
          <DialogFooter><DialogClose render={<Button ref={cancelDisconnect} variant="outline" disabled={busy} />}>Cancel</DialogClose>
            <Button type="button" variant="destructive" disabled={busy} onClick={disconnect}>{busy ? "Disconnecting…" : "Confirm disconnect"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>}
  </section>;
}
