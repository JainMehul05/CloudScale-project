"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, ChevronDown, FileSearch, History, Plus, Radio, Search, Send, ShieldCheck, Terminal, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Answer } from "@/lib/copilot/diagnosis";
import { dockerParserFact } from "@/lib/copilot/confirmed-facts";
import { CopilotActions } from "./CopilotActions";

type Thread = { id: string; title: string };
type Scope = { enabled: boolean; scope: { project: { name: string }; status: string }; conversations?: Thread[] };
type Message = { role: "user"; content: string } | { role: "assistant"; content: Answer };

const progressStages = [
  { label: "Retrieve", status: "Retrieving deployment evidence" },
  { label: "Diagnose", status: "Generating a local diagnosis" },
  { label: "Verify", status: "Checking the cited evidence" },
];

function EvidenceLink({ citation, turn }: { citation: string; turn: number }) {
  const id = `turn-${turn}-${citation}`;
  return <a className="copilot-citation" href={`#${id}`} onClick={() => {
    const source = document.getElementById(id);
    if (source instanceof HTMLDetailsElement) {
      source.open = true;
      requestAnimationFrame(() => source.focus({ preventScroll: true }));
    }
  }} aria-label={`Show evidence ${citation}`}>[{citation}]</a>;
}

function Findings({ answer, turn }: { answer: Answer; turn: number }) {
  const { diagnosis, sources } = answer;
  const confirmed = answer.confirmedDockerError ?? dockerParserFact(sources);
  const certaintyLabel = diagnosis.certainty === "supported" ? "Supported by evidence" :
    diagnosis.certainty === "possible" ? "Possible explanation" : "Insufficient evidence";

  return <article className="copilot-case">
    <div className="copilot-conclusion">
      <p className="copilot-eyebrow">{confirmed ? <><ShieldCheck size={14} /> Confirmed by the worker log</> :
        <><FileSearch size={14} /> {certaintyLabel}</>}</p>
      {confirmed ? <>
        <h3>Docker rejected <code>{confirmed.instruction}</code> on line {confirmed.line}.</h3>
        <p><EvidenceLink citation={confirmed.citation} turn={turn} /></p>
      </> : <h3>{diagnosis.summary}</h3>}
    </div>

    {confirmed ? <div className="copilot-missing">
      <h4>Still unknown</h4>
      <p>The surrounding Dockerfile and intended replacement instruction.</p>
    </div> : <>
      {diagnosis.findings.length > 0 && <ul className="copilot-list">
        {diagnosis.findings.map(({ text, citation }, i) => <li key={i}>{text} <EvidenceLink citation={citation} turn={turn} /></li>)}
      </ul>}
      {diagnosis.missing.length > 0 && <div className="copilot-missing">
        <h4>Still unknown</h4>
        <ul className="copilot-list">{diagnosis.missing.map((item, i) => <li key={i}>{item}</li>)}</ul>
      </div>}
    </>}

    {(diagnosis.nextSteps.length > 0 || confirmed) && <div className="copilot-next">
      <h4>What to check next</h4>
      <ol className="copilot-list">
        {confirmed ? <li>Open the Dockerfile at line {confirmed.line} and compare the instruction with the intended build step.</li> :
          diagnosis.nextSteps.map((step, i) => <li key={i}>{step}</li>)}
      </ol>
    </div>}

    {sources.length > 0 && <section className="copilot-sources" aria-label="Cited evidence">
      <div className="copilot-section-label"><Terminal size={14} aria-hidden="true" /><h4>Cited evidence</h4><span>{sources.length}</span></div>
      {sources.map(source => <details key={source.id} id={`turn-${turn}-${source.id}`} tabIndex={-1} className="copilot-evidence">
        <summary><span className="copilot-source-id">[{source.id}]</span><span>{source.title}</span><ChevronDown aria-hidden="true" size={15} /></summary>
        <div className="copilot-evidence-content">
          <pre>{source.text}</pre>
          {source.href && <Link href={source.href}>Open source <ArrowUpRight size={14} aria-hidden="true" /></Link>}
        </div>
      </details>)}
    </section>}

    {confirmed && <details className="copilot-interpretation">
      <summary>Model interpretation <ChevronDown size={14} aria-hidden="true" /></summary>
      <div><p className="copilot-eyebrow">{certaintyLabel}</p><p>{diagnosis.summary}</p>
        {diagnosis.nextSteps.length > 0 && <ol className="copilot-list">{diagnosis.nextSteps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
      </div>
    </details>}
  </article>;
}

function InvestigationProgress({ progress }: { progress: string }) {
  const current = progressStages.findIndex(stage => stage.status === progress);
  return <div className="copilot-progress" role="status">
    <strong><Radio size={16} aria-hidden="true" />{progress}</strong>
    <ol aria-hidden="true">{progressStages.map((stage, i) =>
      <li key={stage.label} data-state={i === current ? "active" : i < current ? "done" : "waiting"}><i />{stage.label}</li>)}</ol>
  </div>;
}

async function loadJson(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init });
  if (!response.ok) throw new Error("Unable to open this deployment or conversation.");
  return response.json();
}

export function DeploymentCopilot({ deploymentId }: { deploymentId: string }) {
  const base = "/api/copilot?deploymentId=" + encodeURIComponent(deploymentId);
  const [data, setData] = useState<Scope>();
  const [messages, setMessages] = useState<Message[]>([]);
  const [thread, setThread] = useState("");
  const [question, setQuestion] = useState("");
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [reload, setReload] = useState(0);
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const busy = Boolean(progress) || loading;

  useEffect(() => {
    const abort = new AbortController();
    loadJson(base, { signal: abort.signal }).then(setData).catch(() => {
      if (!abort.signal.aborted) setError("Could not open this deployment. Check your session and try again.");
    });
    return () => { abort.abort(); request.current?.abort(); };
  }, [base, reload]);

  async function open(id: string, remove = false) {
    if (busy || request.current) return;
    setLoading(true);
    setError("");
    try {
      const path = base + "&conversationId=" + encodeURIComponent(id);
      if (remove) {
        await loadJson(path, { method: "DELETE" });
        setData(old => old && ({ ...old, conversations: old.conversations?.filter(row => row.id !== id) }));
      }
      setMessages(id && !remove ? (await loadJson(path)).messages : []);
      setThread(remove ? "" : id);
      setQuestion("");
      requestAnimationFrame(() => input.current?.focus());
    } catch { setError("Unable to update this conversation. Refresh and try again."); }
    finally { setLoading(false); }
  }

  async function ask() {
    if (busy || request.current || question.trim().length < 3) return;
    const abort = new AbortController();
    request.current = abort;
    setProgress("Starting investigation");
    setError("");
    try {
      const response = await fetch("/api/copilot", {
        method: "POST", signal: abort.signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ deploymentId, conversationId: thread || undefined, question }),
      });
      if (!response.ok) throw new Error((await response.json()).error);
      if (!response.body) throw new Error("The response was interrupted. Retry the question.");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let complete = false;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          abort.signal.throwIfAborted();
          if (done) break;
          buffer += value;
          const lines = buffer.split("\n");
          buffer = lines.pop()!;
          for (const line of lines) {
            const update = JSON.parse(line);
            if (update.error) throw new Error(update.error);
            if (update.progress) setProgress(update.progress);
            if (update.complete) {
              complete = true;
              setThread(update.conversationId);
              setMessages(old => [...old, { role: "user", content: update.question }, { role: "assistant", content: update.answer }]);
              setQuestion("");
              if (!thread) setData(old => old && ({ ...old, conversations: [
                { id: update.conversationId, title: update.question.slice(0, 90) }, ...(old.conversations || []),
              ].slice(0, 16) }));
            }
          }
        }
      } finally {
        reader.releaseLock();
      }
      if (!complete) throw new Error("The response was interrupted. Retry the question.");
    } catch (err) {
      setError(abort.signal.aborted ? "Investigation cancelled." : err instanceof Error ? err.message : "Request failed. Try again.");
    } finally {
      request.current = null;
      setProgress("");
      requestAnimationFrame(() => input.current?.focus());
    }
  }

  function cancelInvestigation() {
    request.current?.abort();
    setProgress("Cancelling investigation");
    setError("Investigation cancelled.");
  }

  return <div className="copilot-desk">
    <div className="copilot-scope-nav">
      <Link href={`/dashboard/deployments/${deploymentId}`}><ArrowLeft size={16} aria-hidden="true" /> Deployment details</Link>
      <Link href={`/dashboard/logs?deploymentId=${deploymentId}`}><Terminal size={15} aria-hidden="true" /> Explore logs <ArrowUpRight size={14} aria-hidden="true" /></Link>
    </div>
    {!data && !error && <p className="copilot-callout" role="status">Opening deployment…</p>}
    {!data && error && <p className="copilot-callout" role="alert">{error} <button onClick={() => { setError(""); setReload(v => v + 1); }}>Retry</button></p>}
    {data && <>
      <header className="copilot-scope">
        <div>
          <p className="copilot-eyebrow">Deployment investigation</p>
          <h2>{data.scope.project.name}</h2>
        </div>
        <div className="copilot-scope-meta"><code>#{deploymentId.slice(0, 12)}</code><span data-status={data.scope.status}>
          <i />{data.scope.status.replaceAll("_", " ")}</span></div>
      </header>
      {!data.enabled ? (
        <section className="copilot-disabled-panel" role="status" aria-labelledby="copilot-disabled-heading">
          <div className="copilot-disabled-main">
            <p className="copilot-eyebrow">Local inference unavailable</p>
            <h3 id="copilot-disabled-heading">Local Copilot is disabled on this host.</h3>
            <p>All deployment records, worker logs, and monitoring telemetry remain available for manual investigation. Enable the local Ollama/Qwen3 worker integration on the host to turn on evidence-grounded investigations and approval-gated recovery proposals.</p>
            <div className="copilot-disabled-links">
              <Link href={`/dashboard/deployments/${encodeURIComponent(deploymentId)}`}>Open deployment details <ArrowUpRight size={14} aria-hidden="true" /></Link>
              <Link href={`/dashboard/logs?deploymentId=${encodeURIComponent(deploymentId)}`}>Explore deployment logs <ArrowUpRight size={14} aria-hidden="true" /></Link>
              <Link href="/dashboard/monitoring">Open monitoring <ArrowUpRight size={14} aria-hidden="true" /></Link>
            </div>
          </div>
          <dl className="copilot-disabled-facts">
            <div><dt>Runtime mode</dt><dd>Disabled on host</dd></div>
            <div><dt>Data boundary</dt><dd>Local only (no external LLM)</dd></div>
            <div><dt>Manual evidence</dt><dd>Logs &amp; stage timeline active</dd></div>
          </dl>
        </section>
      ) :
      <div className="copilot-columns">
        <section className="copilot-thread" aria-label="Investigation">
          <div className="copilot-thread-content">
            {!messages.length && <div className="copilot-intro">
              <FileSearch size={24} aria-hidden="true" />
              <h3>Investigate this deployment.</h3>
              <p>Ask Copilot to explain what happened using this deployment’s records and logs.</p>
              <div className="copilot-prompts">
                {["What does the latest deployment evidence show?", "What changed since the previous deployment?", "Which stage failed and what should I check first?"].map(q =>
                  <button type="button" key={q} disabled={busy} onClick={() => { setQuestion(q); input.current?.focus(); }}>
                    {q}<ArrowUpRight size={15} aria-hidden="true" />
                  </button>)}
              </div>
            </div>}
            <div className="copilot-messages">
              {messages.map((m, i) => m.role === "user" ? <div key={i} className="copilot-question"><p>{m.content}</p></div> :
                <Findings key={i} turn={i} answer={m.content} />)}
            </div>
            {loading && <p className="copilot-callout" role="status">Updating conversation…</p>}
          </div>
          <form className="copilot-composer" onSubmit={e => { e.preventDefault(); void ask(); }}>
            {progress && <InvestigationProgress progress={progress} />}
            {error && <p className="copilot-form-error" role="alert">{error}</p>}
            <label htmlFor="copilot-question">{messages.length ? "Ask a follow-up" : "Your question"}</label>
            <div className="copilot-composer-row">
              <textarea ref={input} id="copilot-question" required maxLength={900} minLength={3} rows={2}
                value={question} readOnly={busy} onChange={e => setQuestion(e.target.value)} placeholder="Ask about this deployment. Leave out secrets." />
              {progress ? <Button key="cancel" type="button" variant="outline" disabled={progress === "Cancelling investigation"} onClick={cancelInvestigation}>Cancel</Button> :
                <Button key="submit" type="submit" disabled={loading || question.trim().length < 3}>{error && question ? <Search aria-hidden="true" /> : <Send aria-hidden="true" />}{error && question ? "Retry question" : "Investigate"}</Button>}
            </div>
          </form>
        </section>
        <section className="copilot-history" aria-labelledby="copilot-history-heading">
          <div className="copilot-rail-heading"><h3 id="copilot-history-heading"><History size={16} aria-hidden="true" /> Conversations</h3></div>
          <Button className="copilot-thread-new" disabled={busy} variant="outline" onClick={() => open("")}><Plus aria-hidden="true" /> New conversation</Button>
          {!data.conversations?.length && <p className="copilot-rail-muted">No saved questions for this deployment.</p>}
          {data.conversations && data.conversations.length > 0 && <ul className="copilot-thread-list">
            {data.conversations.map(row => <li key={row.id}><button disabled={busy} aria-current={thread === row.id || undefined}
              onClick={() => open(row.id)}>{row.title}</button></li>)}
          </ul>}
          {thread && <button type="button" className="copilot-thread-delete" disabled={busy} onClick={() => {
            if (confirm("Delete this conversation and all its answers?")) void open(thread, true);
          }}><Trash2 size={14} aria-hidden="true" /> Delete conversation</button>}
        </section>
        <CopilotActions deploymentId={deploymentId} />
      </div>}
    </>}
  </div>;
}
