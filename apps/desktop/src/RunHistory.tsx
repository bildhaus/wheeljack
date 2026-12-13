import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./components/ui/sheet";
import { callCore } from "./core";
import { pendingAgentInteraction } from "./attention";
import type { PreviewContext } from "./ExecutionPreview";
import type { OpsRunSession } from "./generated/core";
import { deriveRuns, rerunBlocker, sessionLive, tokenLabel, wallTime, type SwarmRun } from "./opsRunHistory";
import { ProviderMark } from "./ProviderMark";
import { RunStateBadge } from "./RunStateBadge";
import { resolveRunState, visibleRunStateDetail } from "./runState";
import { History, Play, RefreshCw } from "./SargamIcon";
import type { OpsCard, OpsState, PaneRuntime } from "./types";

export interface RunActions {
  usageVersion: number;
  onSession: (session: OpsRunSession) => void;
  onRerun: (session: OpsRunSession, adapterId: string) => Promise<void>;
}

interface Props {
  context: PreviewContext;
  actions: RunActions;
  state: OpsState;
  runtimes: PaneRuntime[];
  pickup: boolean;
}

export function RunHistory(props: Props) {
  const [open, setOpen] = useState(false);
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button size="sm" variant="outline"><History />Run history</Button></SheetTrigger>
    <SheetContent className="wj-drawer" style={{ "--wj-drawer-width": "670px" } as CSSProperties}>
      <SheetHeader>
        <SheetTitle>Run history</SheetTitle>
        <SheetDescription>Overlapping task sessions form one run. Times show elapsed duration. Tokens are reported by providers.</SheetDescription>
      </SheetHeader>
      {open && <RunLog {...props} close={() => setOpen(false)} />}
    </SheetContent>
  </Sheet>;
}

function RunLog({ context, actions, state, runtimes, pickup, close }: Props & { close: () => void }) {
  const [sessions, setSessions] = useState<OpsRunSession[]>();
  const [selected, select] = useState("");
  const [comparison, compare] = useState("none");
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [now, setNow] = useState(Date.now);
  const sessionKey = runtimes.filter((r) => r.structured).map((r) => `${r.sessionId}:${r.status}`).join("|");
  useEffect(() => {
    let current = true;
    void callCore("ops_run_history", { projectId: context.projectId }).then((data) => {
      if (!current) return;
      setError("");
      setSessions(data);
    }).catch((cause) => { if (current) setError(String(cause)); });
    return () => { current = false; };
  }, [context.projectId, actions.usageVersion, sessionKey, refresh]);
  const runs = useMemo(() => deriveRuns(sessions ?? [], state), [sessions, state]);
  const run = runs.find((item) => item.id === selected) ?? runs[0];
  const other = runs.find((item) => item.id === comparison && item !== run);
  const live = run?.sessions.some(sessionLive) || other?.sessions.some(sessionLive);
  useEffect(() => {
    if (!live) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  const option = (item: SwarmRun) => <SelectItem key={item.id} value={item.id}>
    {item.sessions.some(sessionLive) ? "Live · " : ""}{new Date(item.sessions[0].startedAt).toLocaleString()} · {item.tasks[0].title}
  </SelectItem>;
  return <>
    <div className="flex items-end gap-2 border-b px-4 py-3 text-xs">
      {run && <>
        <label className="grid min-w-0 flex-1 gap-1">Run
          <Select value={run.id} onValueChange={(id) => { select(id); if (id === comparison) compare("none"); }}>
            <SelectTrigger size="sm" className="w-full" aria-label="Run"><SelectValue /></SelectTrigger>
            <SelectContent>{runs.map(option)}</SelectContent>
          </Select>
        </label>
        {runs.length > 1 && <label className="grid min-w-0 flex-1 gap-1">Compare with
          <Select value={other?.id ?? "none"} onValueChange={compare}>
            <SelectTrigger size="sm" className="w-full" aria-label="Compare with"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="none">None</SelectItem>{runs.filter((item) => item !== run).map(option)}</SelectContent>
          </Select>
        </label>}
      </>}
      <Button variant="ghost" size="icon-sm" aria-label="Refresh runs" onClick={() => setRefresh((n) => n + 1)}><RefreshCw /></Button>
    </div>
    <ScrollArea className="wj-drawer-body" key={run?.id}>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {!run && !error && <p className="text-sm text-muted-foreground">{sessions ? "No recorded task sessions in this project." : "Loading runs…"}</p>}
      {run && <div className="space-y-5 text-xs tabular-nums wrap-anywhere">
        <div className={other ? "grid grid-cols-2 gap-3" : ""}>
          {[run, other].map((item) => item && <section key={item.id} className="space-y-1 rounded-lg border bg-muted/30 p-3">
            <h3 className="wj-section-label">{item === run ? "Selected run" : "Comparison"}</h3>
            <div className="text-sm font-medium">{wallTime(item.sessions, now)} · {tokenLabel(item.sessions)}</div>
            <p>{item.tasks.length} {item.tasks.length === 1 ? "task" : "tasks"} · {item.tasks.filter((t) => t.outcome === "completed").length} completed · {item.tasks.filter((t) => t.outcome === "failed").length} failed</p>
          </section>)}
        </div>
        {other && <Comparison run={run} other={other} now={now} />}
        <Timeline run={run} />
        <section>
          <h3 className="wj-section-label">Tasks and agents</h3>
          <div className="divide-y">{run.tasks.map((task) => {
            const card = task.current ? state.cards.find((candidate) => candidate.id === task.id) : undefined;
            const last = task.sessions.at(-1)!;
            const active = task.sessions.some(sessionLive);
            const blocker = rerunBlocker(card, last, runtimes, pickup);
            return <article key={task.id} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-sm font-medium">{task.title}</strong>
                {active ? <span className="text-primary">Live</span> : <RunStateBadge status={task.outcome} variant="compact" />}
              </div>
              <div className="text-muted-foreground">{wallTime(task.sessions, now)} · {tokenLabel(task.sessions)}</div>
              {task.sessions.map((session) => {
                const runtime = runtimes.find((r) => r.sessionId === session.sessionId);
                const pending = runtime && pendingAgentInteraction(runtime.messages);
                const tool = runtime?.messages.slice().reverse().find((item) => item.kind === "tool" && item.streaming);
                const progress = card?.runProgress;
                const step = progress && Date.parse(progress.updatedAt) >= Date.parse(session.startedAt)
                  ? progress.steps.find((item) => item.state === "blocked" || item.state === "running") : undefined;
                const note = card?.events?.slice().reverse().find((event) => event.callsign === session.nodeId
                  && Date.parse(event.timestamp) >= Date.parse(session.startedAt));
                const action = sessionLive(session) && (pending?.text || tool?.tool || tool?.title
                  || visibleRunStateDetail(runtime?.status, runtime?.statusSummary) || step?.label || note?.message);
                return <div key={session.sessionId} className="border-l-2 pl-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <ProviderMark adapterId={session.adapterId} />
                    <span>{session.agentName} · {context.adapters[session.adapterId]?.name ?? session.adapterId}</span>
                    <span className="text-muted-foreground">{resolveRunState(runtime?.status ?? session.status).label}</span>
                    <Button variant="ghost" size="xs" className="ml-auto" onClick={() => { close(); actions.onSession(session); }}>
                      {sessionLive(session) ? "Open agent" : "Transcript"}
                    </Button>
                  </div>
                  {action && <p className="line-clamp-3" title={action}>{action}</p>}
                  {sessionLive(session) && !!note?.files?.length && <code>{note.files.join(", ")}</code>}
                </div>;
              })}
              {card?.reconciliation?.status === "needs_human" && <p className="text-destructive">{card.reconciliation.message}</p>}
              {!!task.files.length && <p>Declared files · <code>{task.files.join(", ")}</code></p>}
              {active && card?.taskLane && !card.taskLane.closedAt && <WorktreeChanges lane={card.taskLane} />}
              {task.current && ["failed", "disconnected"].includes(task.outcome) && (blocker
                ? <p className="text-muted-foreground">{blocker}</p>
                : <Rerun key={last.sessionId} session={last} adapters={context.adapters} onRerun={async (session, id) => {
                    await actions.onRerun(session, id);
                    select("");
                    setRefresh((n) => n + 1);
                  }} />)}
            </article>;
          })}</div>
        </section>
      </div>}
    </ScrollArea>
  </>;
}

function Comparison({ run, other, now }: { run: SwarmRun; other: SwarmRun; now: number }) {
  const tasks = new Map([...run.tasks, ...other.tasks].map((task) => [task.id, task.title]));
  return <table aria-label="Task comparison" className="w-full table-fixed text-left">
    <thead><tr><th>Task</th><th>Selected</th><th>Comparison</th></tr></thead>
    <tbody>{[...tasks].map(([id, title]) => <tr key={id} className="border-b align-top">
      <td className="py-2 pr-2">{title}</td>
      {[run, other].map((item) => {
        const task = item.tasks.find((candidate) => candidate.id === id);
        return <td key={item.id} className="py-2 pr-2">{task ? <>
          {resolveRunState(task.outcome).label} · {wallTime(task.sessions, now)}
          <div className="text-muted-foreground">{tokenLabel(task.sessions)}</div>
        </> : "—"}</td>;
      })}
    </tr>)}</tbody>
  </table>;
}

function Timeline({ run }: { run: SwarmRun }) {
  const [cursor, setCursor] = useState<number>();
  const [playing, setPlaying] = useState(false);
  const [limit, setLimit] = useState(12);
  const events = run.events;
  useEffect(() => {
    if (!playing || cursor === undefined) return;
    if (cursor >= events.length - 1) { setPlaying(false); return; }
    const timer = window.setTimeout(() => setCursor(cursor + 1), 1200);
    return () => window.clearTimeout(timer);
  }, [playing, cursor, events.length]);
  const count = cursor === undefined ? events.length : Math.min(cursor + 1, events.length);
  return <section>
    <div className="mb-2 flex items-center justify-between">
      <h3 className="wj-section-label">Timeline · {count} of {events.length}</h3>
      <div className="flex items-center gap-2">
        {cursor !== undefined && <Button size="xs" variant="ghost" onClick={() => { setPlaying(false); setCursor(undefined); }}>Latest</Button>}
        {events.length > 1 && <Button size="xs" variant="outline" onClick={() => {
          if (!playing && count === events.length) setCursor(0);
          setPlaying(!playing);
        }}>{playing ? "Pause" : <><Play />Replay</>}</Button>}
      </div>
    </div>
    {cursor !== undefined && <input type="range" aria-label="Replay event" className="mb-3 w-full" min={1} max={events.length} value={count}
      onChange={(event) => { setPlaying(false); setCursor(Number(event.target.value) - 1); }} />}
    <ol className="wj-inspector-events">{events.slice(Math.max(0, count - limit), count).reverse().map((event, i) =>
      <li key={count - i}><span /><div>
        <small>{new Date(event.at).toLocaleTimeString()} · {event.task.title}{event.actor && ` · ${event.actor}`}</small>
        <p className="line-clamp-3" title={event.message}>{event.message}</p>
        {!!event.files?.length && <code>{event.files.join(", ")}</code>}
      </div></li>)}</ol>
    {count > limit && <Button size="xs" variant="ghost" onClick={() => setLimit(limit + 30)}>Show earlier events</Button>}
  </section>;
}

function WorktreeChanges({ lane }: { lane: NonNullable<OpsCard["taskLane"]> }) {
  const [files, setFiles] = useState<string[]>();
  useEffect(() => {
    let active = true;
    let timer: number;
    const read = async () => {
      const status = await callCore("git_status", { path: lane.worktreePath, includeUntracked: true }).catch(() => undefined);
      if (!active) return;
      setFiles(status?.isRepo && status.branch === lane.branch ? status.changedFiles : undefined);
      timer = window.setTimeout(read, 5000);
    };
    void read();
    return () => { active = false; window.clearTimeout(timer); };
  }, [lane.worktreePath, lane.branch]);
  return <p>Uncommitted changes · <code>{files?.join(", ") || (files ? "None" : "Unavailable")}</code></p>;
}

function Rerun({ session, adapters, onRerun }: {
  session: OpsRunSession;
  adapters: PreviewContext["adapters"];
  onRerun: RunActions["onRerun"];
}) {
  const [open, setOpen] = useState(false);
  const [agent, setAgent] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!open) return <Button size="xs" variant="outline" onClick={() => setOpen(true)}>Rerun task</Button>;
  return <div className="space-y-2 rounded-md border p-3">
    <p>Start a new session with the current task contract and existing edits in <code>{session.cwd}</code>. This can use provider credits.</p>
    <div className="flex flex-wrap gap-2">
      <Select value={agent} disabled={busy} onValueChange={setAgent}>
        <SelectTrigger size="sm" aria-label="Rerun agent"><SelectValue placeholder="Choose agent" /></SelectTrigger>
        <SelectContent>{Object.entries(adapters).filter(([id]) => id !== "generic-shell").map(([id, adapter]) =>
          <SelectItem value={id} key={id} disabled={!adapter.ready}>{adapter.name}{!adapter.ready && " · Not ready"}</SelectItem>)}</SelectContent>
      </Select>
      <Button size="sm" disabled={busy || !adapters[agent]?.ready} onClick={async () => {
        setBusy(true);
        setError("");
        try { await onRerun(session, agent); setOpen(false); }
        catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
        finally { setBusy(false); }
      }}>Start rerun</Button>
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
    </div>
    {error && <p className="text-destructive" role="alert">{error}</p>}
  </div>;
}
