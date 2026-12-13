import { isTerminalSessionStatus } from "./agentRuntime";
import type { OpsRunSession } from "./generated/core";
import { opsCardParticipantIds } from "./opsPresence";
import type { OpsCard, OpsState, PaneRuntime } from "./types";

export interface RunTask {
  id: string;
  title: string;
  sessions: OpsRunSession[];
  current: boolean;
  files: string[];
  outcome: string;
}

interface RunEvent {
  at: string;
  task: RunTask;
  actor?: string;
  message: string;
  files?: string[];
}

export interface SwarmRun {
  id: string;
  sessions: OpsRunSession[];
  tasks: RunTask[];
  events: RunEvent[];
}

export function sessionLive(session: OpsRunSession) {
  return !session.endedAt && !isTerminalSessionStatus(session.status);
}

export function tokenLabel(sessions: OpsRunSession[]) {
  const known = sessions.filter((session) => session.inputTokens != null && session.outputTokens != null);
  if (!known.length) return "Tokens unavailable";
  const input = known.reduce((sum, row) => sum + row.inputTokens!, 0);
  const output = known.reduce((sum, row) => sum + row.outputTokens!, 0);
  return `${input.toLocaleString()} in · ${output.toLocaleString()} out${known.length < sessions.length ? " · partial" : ""}`;
}

export function wallTime(sessions: OpsRunSession[], now: number) {
  const start = Date.parse(sessions[0].startedAt);
  let end = start;
  for (const session of sessions) {
    if (!session.endedAt && !sessionLive(session)) return "Time unavailable";
    end = Math.max(end, session.endedAt ? Date.parse(session.endedAt) : now);
  }
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
  return `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`;
}

// A run is one continuous interval of overlapping task sessions in this project.
// Bind task evidence to the attempt that existed then, never to a later retry.
export function deriveRuns(sessions: OpsRunSession[], state: OpsState): SwarmRun[] {
  const cards = new Map([...(state.archivedCards ?? []), ...state.cards].map((card) => [card.id, card]));
  const runs: SwarmRun[] = [];
  const latest = new Map<string, { task: RunTask; run: SwarmRun }>();
  let end = 0;
  for (const session of [...sessions].sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt))) {
    const start = Date.parse(session.startedAt);
    if (!runs.length || start > end) runs.push({ id: session.sessionId, sessions: [], tasks: [], events: [] });
    end = Math.max(end, sessionLive(session) ? Infinity : Date.parse(session.endedAt ?? session.startedAt));
    const run = runs.at(-1)!;
    const card = cards.get(session.taskId);
    const prior = latest.get(session.taskId);
    let task = prior?.run === run ? prior.task : undefined;
    if (!task) {
      task = { id: session.taskId, title: session.taskTitle || card?.title || session.taskId,
        sessions: [], files: [], current: false, outcome: session.status };
      run.tasks.push(task);
      latest.set(session.taskId, { task, run });
    }
    run.sessions.push(session);
    task.sessions.push(session);
    task.outcome = session.status;
    const actor = session.agentName || session.adapterId;
    run.events.push({ at: session.startedAt, actor, task, message: session.resumedFromSessionId ? "Session resumed" : "Agent started" });
    if (session.endedAt) run.events.push({ at: session.endedAt, actor, task,
      message: `Session ${session.status}${session.exitCode != null ? ` · exit ${session.exitCode}` : ""}` });
  }
  const nextStart = new Map<string, number>();
  for (const run of runs.reverse()) {
    for (const task of run.tasks) {
      const card = cards.get(task.id);
      // Plan assigns a new pane before Git and the provider finish launching.
      const first = task.sessions[0];
      const assignment = !first.resumedFromSessionId && card?.events?.find((event) =>
        event.id.startsWith("manual:assign:") && event.targetId === first.nodeId);
      const start = Math.min(Date.parse(first.startedAt), Date.parse(assignment ? assignment.timestamp : first.startedAt));
      const until = nextStart.get(task.id) ?? Infinity;
      nextStart.set(task.id, start);
      task.current = until === Infinity;
      const names = new Map(task.sessions.map((session) => [session.nodeId, session.agentName]));
      const claims = new Set<string>();
      for (const event of card?.events ?? []) {
        const time = Date.parse(event.timestamp);
        if (!(time >= start && time < until)) continue;
        const actor = event.callsign || event.targetId;
        run.events.push({ at: event.timestamp, task, actor: actor && (names.get(actor) || state.agentLabels?.[actor] || actor),
          message: event.message, files: event.files });
        for (const file of event.files ?? []) claims.add(file);
        if (event.id.startsWith("verification:") && time >= Date.parse(task.sessions.at(-1)!.startedAt)) {
          if (event.status === "failed") task.outcome = "failed";
          if (event.status === "passed") task.outcome = "completed";
        }
      }
      task.files = task.current && card ? card.expectedFiles : [...claims];
      if (task.sessions.some(sessionLive)) task.outcome = "running";
      else if (task.current && card) {
        if (card.completedAt || card.reconciliation?.status === "integrated") task.outcome = "completed";
        else if (card.verificationRun?.status === "failed") task.outcome = "failed";
        else if (card.report) task.outcome = "review";
      }
    }
    run.events.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }
  return runs;
}

export function rerunBlocker(card: OpsCard | undefined, session: OpsRunSession, runtimes: PaneRuntime[], pickup: boolean) {
  if (!card || card.id !== session.taskId || card.completedAt || card.paused || card.taskLane?.closedAt || card.taskLane?.cleanup
    || card.reconciliation?.status === "integrated" || card.verificationRun?.status === "running") return "The task is no longer available for rerun.";
  const checkpoint = card.workerCheckpoint;
  if (checkpoint ? checkpoint.sessionId !== session.sessionId || checkpoint.nodeId !== session.nodeId
    : card.assigneeIds.length !== 1 || card.assigneeIds[0] !== session.nodeId) return "A different worker owns this task.";
  if (sessionLive(session) || (card.report ? card.verificationRun?.status !== "failed" : !["failed", "disconnected"].includes(session.status))) {
    return "Only stopped workers or failed checks can be rerun.";
  }
  if (pickup) return "Pause autonomous pickup before starting a rerun.";
  const participants = opsCardParticipantIds(card, runtimes);
  if (runtimes.some((runtime) => (participants.includes(runtime.nodeId) || runtime.nodeId === session.nodeId)
    && !isTerminalSessionStatus(runtime.status))) return "A task agent is still active.";
  const worker = runtimes.find((runtime) => runtime.nodeId === session.nodeId);
  if (worker && (worker.sessionId || worker.historySessionId) !== session.sessionId) return "The worker has a newer session.";
  if (worker?.promptDeliveries?.some((item) => !["delivered", "canceled"].includes(item.state))) return "Resolve the pending prompt queue first.";
}
