"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, GitCommitHorizontal, ShieldCheck } from "lucide-react";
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

const pendingStates = ["QUEUED", "IN_PROGRESS"];
function resultMessage(result: Result) {
  switch (result.state) {
    case "RUNNING": return "Replacement passed its health check and is running.";
    case "REJECTED": return "Proposal rejected.";
    case "FAILED": return "The replacement failed. Open its deployment to inspect the worker logs.";
    case "QUEUED": return "The replacement is queued.";
    default: return "Replacement status — " + (result.deploymentStatus || result.state).replaceAll("_", " ");
  }
}

export function CopilotActions({ deploymentId }: { deploymentId: string }) {
  const [options, setOptions] = useState<Option[]>();
  const [proposal, setProposal] = useState<Proposal>();
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pollAgain, setPollAgain] = useState(0);
  const pending = Boolean(result && pendingStates.includes(result.state));
  const proposalId = proposal?.id;

  useEffect(() => {
    if (!proposalId || !pending) return;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const status: Result = await actionRequest("/" + proposalId);
        if (active) {
          setResult(status);
          setError("");
          if (pendingStates.includes(status.state)) timer = setTimeout(poll, 4000);
        }
      } catch {
        if (active) setError("Status check interrupted. Check again or open the replacement deployment.");
      }
    }
    timer = setTimeout(poll, 2000);
    return () => { active = false; clearTimeout(timer); };
  }, [pending, pollAgain, proposalId]);

  async function request(option?: Option, decision?: "approve" | "reject") {
    if (busy) return;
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

  return <section className="copilot-actions" aria-label="Deployment actions">
    <div className="copilot-rail-heading"><h3><ShieldCheck size={17} aria-hidden="true" /> Remediation</h3></div>
    {!proposal && !options && <>
      <p className="copilot-rail-muted">Review an eligible revision and approve its replacement before the worker starts it.</p>
      <Button variant="outline" disabled={busy} onClick={() => request()}>Review available actions</Button>
    </>}
    {!proposal && options?.length === 0 && <p className="copilot-rail-muted">Only the latest eligible GitHub production deployment can be rebuilt here.</p>}
    {!proposal && options?.map(o => <button className="copilot-action-option" type="button" key={o.sourceDeploymentId}
      onClick={() => request(o)} disabled={busy}><span>{o.label}</span><code><GitCommitHorizontal size={14} aria-hidden="true" />{o.revision.slice(0, 12)}</code></button>)}
    {proposal && !result && <div className="copilot-proposal">
      <h4>{proposal.label}</h4>
      <dl>
        <div><dt>Deployment under review</dt><dd><code>{deploymentId}</code></dd></div>
        {proposal.sourceDeploymentId !== deploymentId && <div><dt>Source deployment</dt><dd><code>{proposal.sourceDeploymentId}</code></dd></div>}
        <div><dt>Target revision</dt><dd><code>{proposal.revision}</code></dd></div>
        <div><dt>Effect</dt><dd>{proposal.consequence}</dd></div>
        <div><dt>Approval expires at</dt><dd>{new Date(proposal.expiresAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" })}</dd></div>
      </dl>
      <div className="copilot-action-buttons">
        <Button disabled={busy} onClick={() => request(undefined, "approve")}>Approve {proposal.action}</Button>
        <Button variant="outline" disabled={busy} onClick={() => request(undefined, "reject")}>Reject</Button>
      </div>
    </div>}
    {result && <div role="status" className="copilot-result" data-result={result.state}>
      <p>{resultMessage(result)}</p>
      {result.resultDeploymentId && <Link href={`/dashboard/deployments/${result.resultDeploymentId}`}>View replacement deployment <ArrowUpRight size={14} aria-hidden="true" /></Link>}
    </div>}
    {error && <p className="copilot-form-error" role="alert">{error}</p>}
    {error && pending && <Button variant="outline" onClick={() => { setError(""); setPollAgain(i => i + 1); }}>Check status again</Button>}
    {(error || result) && !pending && <Button variant="outline" disabled={busy} onClick={() => request()}>Refresh actions</Button>}
  </section>;
}
