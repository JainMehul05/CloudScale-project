"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowUpRight, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { Answer } from "@/lib/copilot/diagnosis";
import { CopilotActions } from "./CopilotActions";

type Thread = { id: string; title: string };
type Scope = { enabled: boolean; scope: { project: { name: string }; status: string }; conversations?: Thread[] };
type Message = { role: "user"; content: string } | { role: "assistant"; content: Answer };

function Findings({ answer, turn }: { answer: Answer; turn: number }) {
  const { diagnosis, sources } = answer;
  return <article className="space-y-4 border-l-2 border-[var(--signal)] pl-4">
    <p className="text-xs font-semibold uppercase tracking-wider text-[#ffc3a5]">
      {diagnosis.certainty === "supported" ? "Supported by evidence" : diagnosis.certainty === "possible" ? "Possible explanation" : "Insufficient evidence"}
    </p>
    <h3 className="text-lg font-semibold leading-snug">{diagnosis.summary}</h3>
    {diagnosis.findings.map(({ text, citation }, i) => <p key={i}>{text} <a className="font-mono text-[#ffc3a5] underline" href={`#turn-${turn}-${citation}`}>[{citation}]</a></p>)}
    {diagnosis.missing.length > 0 && <p><strong>Still needed</strong> · {diagnosis.missing.join(" ")}</p>}
    {diagnosis.nextSteps.length > 0 && <div><h4 className="font-semibold">What to check next</h4>
      <ol className="list-decimal space-y-1 pl-5">{diagnosis.nextSteps.map((step, i) => <li key={i}>{step}</li>)}</ol></div>}
    {sources.map(source => <div key={source.id} id={`turn-${turn}-${source.id}`} tabIndex={-1}
      className="scroll-mt-28 border-t border-white/15 pt-3 text-sm">
      <p className="font-semibold">[{source.id}] {source.title}</p>
      <p className="mt-1 whitespace-pre-wrap font-mono text-xs leading-5 text-[#d7cebd]">{source.text}</p>
      {source.href && <Link className="inline-flex items-center gap-1 py-2 underline" href={source.href}>Open source <ArrowUpRight size={14} /></Link>}
    </div>)}
  </article>;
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
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const busy = Boolean(progress) || loading;

  useEffect(() => {
    const abort = new AbortController();
    loadJson(base, { signal: abort.signal }).then(setData).catch(() => {
      if (!abort.signal.aborted) setError("Could not open this deployment. Check your session and try again.");
    });
    return () => { abort.abort(); request.current?.abort(); };
  }, [base]);

  async function open(id: string, remove = false) {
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
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let complete = false;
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
    setProgress("");
    setError("Investigation cancelled.");
  }

  return <div className="mx-auto max-w-5xl space-y-5 text-sm leading-6 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Link className="inline-flex items-center gap-2 hover:underline" href={`/dashboard/deployments/${deploymentId}`}><ArrowLeft size={17} /> Deployment details</Link>
      <Link className="underline" href={`/dashboard/logs?deploymentId=${deploymentId}`}>Explore logs</Link>
    </div>
    {!data && !error && <p role="status">Opening deployment…</p>}
    {!data && error && <p role="alert">{error} <button className="underline" onClick={() => location.reload()}>Retry</button></p>}
    {data && <>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-white/15 pb-4">
        <h2 className="text-2xl font-semibold tracking-tight">{data.scope.project.name}</h2>
        <code>#{deploymentId.slice(0, 12)}</code><span>{data.scope.status}</span>
      </header>
      {!data.enabled ? <p role="status">Local Copilot is disabled on this host. You can still inspect deployment details and logs.</p> :
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_250px]">
        <section className="min-w-0 space-y-6" aria-label="Investigation">
          {!messages.length && <div className="space-y-3">
            <h3 className="text-lg font-semibold">What would you like to investigate?</h3>
            {["What does the latest deployment evidence show?", "What changed since the previous deployment?", "Which stage failed and what should I check first?"].map(q =>
              <button type="button" key={q} disabled={busy} className="flex w-full items-center justify-between gap-3 border-b border-white/10 py-2 text-left hover:text-[#ffc3a5]"
                onClick={() => { setQuestion(q); input.current?.focus(); }}>{q}<ArrowUpRight className="shrink-0" size={16} /></button>)}
          </div>}
          {messages.map((m, i) => m.role === "user" ? <p key={i} className="text-lg font-semibold">{m.content}</p> : <Findings key={i} turn={i} answer={m.content} />)}
          <form onSubmit={e => { e.preventDefault(); void ask(); }} className="space-y-3">
            <label className="font-semibold" htmlFor="copilot-question">{messages.length ? "Ask a follow-up" : "Your question"}</label>
            <textarea ref={input} id="copilot-question" required maxLength={900} minLength={3} rows={3}
              className="block w-full rounded-md border border-[#777064] bg-[var(--surface-input)] p-3 text-base"
              value={question} readOnly={busy} onChange={e => setQuestion(e.target.value)} placeholder="Ask about this deployment. Leave out secrets." />
            <div className="flex flex-wrap items-center gap-3">
              {progress ? <Button key="cancel" type="button" variant="outline" onClick={cancelInvestigation}>Cancel</Button> :
              <Button key="submit" type="submit" disabled={loading || question.trim().length < 3}><Search />{error && question ? "Retry question" : "Investigate"}</Button>}
              <p role="status">{progress}</p>
            </div>
            {error && <p role="alert" className="text-[#ffc3a5]">{error}</p>}
          </form>
          <CopilotActions deploymentId={deploymentId} />
        </section>
        <aside className="min-w-0 space-y-3 rounded-lg border border-white/15 bg-[var(--surface-panel)] p-4">
          <h3 className="font-semibold">Conversations</h3>
          <Button disabled={busy} variant="outline" onClick={() => open("")}>New conversation</Button>
          {!data.conversations?.length && <p className="text-[var(--surface-muted)]">No saved questions for this deployment.</p>}
          {data.conversations?.map(row => <button key={row.id} disabled={busy} aria-current={thread === row.id || undefined}
            className="block w-full border-t border-white/15 py-2 text-left hover:underline aria-current:text-[#ffc3a5]" onClick={() => open(row.id)}>{row.title}</button>)}
          {thread && <button disabled={busy} className="py-2 text-[#ffb59f] underline" onClick={() => {
            if (confirm("Delete this conversation and all its answers?")) void open(thread, true);
          }}>Delete conversation</button>}
        </aside>
      </div>}
    </>}
  </div>;
}
