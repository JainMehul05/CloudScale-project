"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

type Option = { action: string; sourceDeploymentId: string; revision: string; label: string; consequence: string };
type Proposal = Option & { id: string; expiresAt: string; confirmationToken: string };
type Result = { state: string; resultDeploymentId?: string; deploymentStatus?: string };

async function actionRequest(path: string, body?: object) {
  const response = await fetch("/api/copilot/actions" + path, body ? {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  } : { cache: "no-store" });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Unable to review this action.");
  return data;
}

export function CopilotActions({ deploymentId }: { deploymentId: string }) {
  const [options, setOptions] = useState<Option[]>();
  const [proposal, setProposal] = useState<Proposal>();
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = result && ["QUEUED", "IN_PROGRESS"].includes(result.state);

  useEffect(() => {
    if (!proposal || !pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status = await actionRequest("/" + proposal!.id);
        if (active) {
          setResult(status);
          setError("");
          if (["QUEUED", "IN_PROGRESS"].includes(status.state)) timer = setTimeout(poll, 4000);
        }
      } catch {
        if (active) setError("Status check interrupted. Open the replacement deployment for its current state.");
      }
    }
    timer = setTimeout(poll, 2000);
    return () => { active = false; clearTimeout(timer); };
  }, [pending, proposal]);

  async function request(option?: Option, decision?: "approve" | "reject") {
    setBusy(true);
    setError("");
    try {
      if (decision && proposal) {
        setResult(await actionRequest("/" + proposal.id, { decision, confirmationToken: proposal.confirmationToken }));
      } else if (option) {
        const { sourceDeploymentId, action } = option;
        setProposal((await actionRequest("", { deploymentId, sourceDeploymentId, action })).proposal);
      } else {
        setOptions((await actionRequest("?deploymentId=" + encodeURIComponent(deploymentId))).options);
        setProposal(undefined);
        setResult(undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action unavailable.");
    } finally { setBusy(false); }
  }

  return <section className="space-y-3 border-t border-white/15 pt-5" aria-label="Deployment actions">
    {!proposal && !options && <Button variant="outline" disabled={busy} onClick={() => request()}>Review available actions</Button>}
    {!proposal && options?.length === 0 && <p>Only the latest eligible GitHub production deployment can be rebuilt here.</p>}
    {!proposal && options?.map(o => <button className="block text-left underline underline-offset-4" key={o.sourceDeploymentId}
      onClick={() => request(o)} disabled={busy}>{o.label} · <code>{o.revision.slice(0, 12)}</code></button>)}
    {proposal && !result && <>
      <h3 className="font-semibold">{proposal.label}</h3>
      <code className="block break-all">{proposal.revision}</code>
      <p>{proposal.consequence}</p>
      <p>Approval expires at {new Date(proposal.expiresAt).toLocaleTimeString()}.</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => request(undefined, "approve")}>Approve {proposal.action}</Button>
        <Button variant="outline" disabled={busy} onClick={() => request(undefined, "reject")}>Reject</Button>
      </div>
    </>}
    {result && <div role="status" className="space-y-2">
      <p>{result.state === "RUNNING" ? "Replacement passed its health check and is running." :
        result.state === "REJECTED" ? "Proposal rejected." : "Replacement status — " + (result.deploymentStatus || result.state)}</p>
      {result.resultDeploymentId && <Link className="underline" href={`/dashboard/deployments/${result.resultDeploymentId}`}>View replacement deployment</Link>}
    </div>}
    {error && <p role="alert">{error}</p>}
    {(error || (result && !pending)) && <Button variant="outline" disabled={busy} onClick={() => request()}>Refresh actions</Button>}
  </section>;
}
