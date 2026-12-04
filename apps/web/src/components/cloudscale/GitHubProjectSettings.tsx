"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";

const defaults = { dockerfile: "Dockerfile", context: ".", healthPath: "/health", port: 3000, memoryMb: 512, cpuPercent: 50 };
type Settings = typeof defaults;
type Repository = { id: string; name: string; branch: string };
type Connection = {
  installationId: string;
  repository: string;
  repositoryId: string;
  productionBranch: string;
  autoDeploy: boolean;
  previews: boolean;
  settings: Settings;
};

const initial = {
  installationId: "", repositoryId: "", productionBranch: "main", autoDeploy: false, previews: false,
  ...defaults,
};
const field = "mt-1 w-full rounded-md border border-border bg-background px-3 py-2";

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

  useEffect(() => {
    const controller = new AbortController();
    requestJson(endpoint, { signal: controller.signal }).then(({ connection, installations }) => {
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
    return () => controller.abort();
  }, [endpoint]);

  async function loadRepositories(installationId: string, next: number) {
    setBusy(true);
    setError("");
    try {
      const data = await requestJson(`${endpoint}?installation=${installationId}&page=${next}`);
      setRepositories((current) => next === 1 ? data.repositories : [...current, ...data.repositories]);
      setPage(next);
      setMore(data.more);
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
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
    } finally {
      setBusy(false);
    }
  }

  async function disconnect() {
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
      setMessage("GitHub repository disconnected. Preview cleanup has been requested.");
    } catch (error) {
      setError((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-lg border border-border p-5">
      <h2 className="text-lg font-semibold">GitHub deployment</h2>
      <p className="my-2 text-sm text-muted-foreground">
        {connection ? `Connected to ${connection.repository}` : "No GitHub repository connected."}
      </p>
      {error && <p role="alert" className="my-2 text-sm text-red-500">{error}</p>}
      {message && <p role="status" className="my-2 text-sm">{message}</p>}
      {busy && <p role="status" className="my-2 text-sm">Working…</p>}
      {!busy && !installations.length && <p className="text-sm">Ask the CloudScale administrator for access to a GitHub App installation.</p>}
      {!!installations.length && (
        <form onSubmit={save} className="mt-4 space-y-4">
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            <label>Installation
              <select className={field} required value={form.installationId} onChange={(event) => {
                const installationId = event.target.value;
                setForm({ ...form, installationId, repositoryId: "" });
                setRepositories([]);
                setPage(0);
                setMore(false);
                if (installationId) void loadRepositories(installationId, 1);
              }}>
                <option value="">Select an installation</option>
                {installations.map((id) => <option key={id}>{id}</option>)}
              </select>
            </label>
            <label>Repository
              <select className={field} required value={form.repositoryId} onChange={(event) => {
                const selection = repositories.find((repository) => repository.id === event.target.value);
                setForm({ ...form, repositoryId: event.target.value, productionBranch: selection?.branch || form.productionBranch });
              }}>
                <option value="">Select a repository</option>
                {connection && connection.installationId === form.installationId &&
                  !repositories.some((repository) => repository.id === connection.repositoryId) &&
                  <option value={connection.repositoryId}>{connection.repository}</option>}
                {repositories.map((repository) => <option key={repository.id} value={repository.id}>{repository.name}</option>)}
              </select>
            </label>
            {form.installationId && (page === 0 || more) && (
              <Button type="button" variant="outline" onClick={() => loadRepositories(form.installationId, page + 1)}>
                {page ? "Load more repositories" : "Load repositories"}
              </Button>
            )}
            {page > 0 && !repositories.length && <p>No repositories are available for this installation.</p>}
            <label>Production branch
              <input className={field} required value={form.productionBranch}
                onChange={(event) => setForm({ ...form, productionBranch: event.target.value })} />
            </label>
            {(["dockerfile", "context", "healthPath"] as const).map((key) => (
              <label key={key}>{{ dockerfile: "Dockerfile path", context: "Build context", healthPath: "Health check path" }[key]}
                <input className={field} required value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
              </label>
            ))}
            {([
              ["port", "Container port", 1024, 65535],
              ["memoryMb", "Memory limit (MiB)", 64, 512],
              ["cpuPercent", "CPU limit (%)", 10, 50],
            ] as const).map(([key, label, min, max]) => (
              <label key={key}>{label}
                <input className={field} required type="number" min={min} max={max} value={form[key]}
                  onChange={(event) => setForm({ ...form, [key]: Number(event.target.value) })} />
              </label>
            ))}
            <label className="flex gap-2"><input type="checkbox" checked={form.autoDeploy}
              onChange={(event) => setForm({ ...form, autoDeploy: event.target.checked })} /> Deploy pushes automatically</label>
            <label className="flex gap-2"><input type="checkbox" checked={form.previews}
              onChange={(event) => setForm({ ...form, previews: event.target.checked })} /> Preview same-repository pull requests</label>
          </fieldset>
          <Button type="submit" disabled={busy || !form.repositoryId}>Save GitHub settings</Button>
        </form>
      )}
      {connection && <Button className="mt-4" variant="outline" disabled={busy} onClick={disconnect}>Disconnect GitHub</Button>}
    </section>
  );
}
