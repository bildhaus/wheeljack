// Pure Plan transitions a person makes: pause and orchestration actions, and agent
// identity normalisation. The core applies what agents report (ops_plan.rs).
import { columnIdForRole } from "./opsOrchestration";
import { opsCanCompleteWithOverride } from "./opsPresence";
import type { CanvasNode, OpsCard, OpsOrchestrationAction, OpsState, OpsTaskEvent } from "./types";

export type OpsAgentRole = "worker" | "reviewer";

export function opsAgentIdentityKey(value: string): string {
  return value.trim().toLocaleLowerCase();
}

export function canonicalOpsAgentId(value: string, aliases: Record<string, string>): string {
  return aliases[opsAgentIdentityKey(value)] ?? value;
}

export function opsAgentAliases(nodes: Array<Pick<CanvasNode, "id" | "title">>): Record<string, string> {
  const titles = new Map<string, string[]>();
  const aliases: Record<string, string> = {};
  for (const node of nodes) {
    aliases[opsAgentIdentityKey(node.id)] = node.id;
    const key = opsAgentIdentityKey(node.title);
    titles.set(key, [...(titles.get(key) ?? []), node.id]);
  }
  for (const [title, ids] of titles) {
    if (ids.length === 1) aliases[title] = ids[0];
  }
  return aliases;
}

export function normalizeOpsAgentIdentities(current: OpsState, aliases: Record<string, string>): OpsState {
  if (!Object.keys(aliases).length) return current;
  return {
    ...current,
    cards: current.cards.map((card) => {
      const agentStatuses: Record<string, string> = {};
      for (const [id, status] of Object.entries(card.agentStatuses)) {
        agentStatuses[canonicalOpsAgentId(id, aliases)] = status;
      }
      const agentFiles: Record<string, string[]> = {};
      for (const [id, files] of Object.entries(card.agentFiles ?? {})) {
        const canonicalId = canonicalOpsAgentId(id, aliases);
        agentFiles[canonicalId] = [...new Set([...(agentFiles[canonicalId] ?? []), ...files])];
      }
      return {
        ...card,
        assigneeIds: [...new Set(card.assigneeIds.map((id) => canonicalOpsAgentId(id, aliases)))],
        reviewerId: card.reviewerId ? canonicalOpsAgentId(card.reviewerId, aliases) : undefined,
        agentStatuses,
        agentFiles,
        expectedFiles: [...new Set([...card.expectedFiles, ...Object.values(agentFiles).flat()])],
        events: card.events?.map((event) => ({
          ...event,
          callsign: event.callsign ? canonicalOpsAgentId(event.callsign, aliases) : undefined,
          targetId: event.targetId ? canonicalOpsAgentId(event.targetId, aliases) : undefined,
        })),
      };
    }),
  };
}

export function appendOpsTaskEvent(card: OpsCard, event: OpsTaskEvent): OpsCard {
  const events = card.events ?? [];
  if (events.some((candidate) => candidate.id === event.id)) return card;
  return { ...card, events: [...events, event].slice(-80) };
}

export function recordVerificationHistory(card: OpsCard): OpsCard {
  const run = card.verificationRun;
  if (!run || run.status === "running") return card;
  return appendOpsTaskEvent(card, {
    id: `verification:${run.sessionId}`, kind: "update", timestamp: run.endedAt ?? run.startedAt,
    runId: run.sessionId, status: run.status,
    message: `${run.command} — ${run.status}${run.exitCode == null ? "" : ` (exit ${run.exitCode})`}${run.snapshotId ? ` · ${run.snapshotId}` : ""}`,
  });
}

export function applyOpsPauseRequest(
  current: OpsState,
  cardId: string,
  agentId?: string,
  timestamp = new Date().toISOString(),
): OpsState {
  return {
    ...current,
    cards: current.cards.map((card) => card.id === cardId
      ? appendOpsTaskEvent({
          ...card,
          columnId: card.assigneeIds.length ? card.columnId : columnIdForRole(current, "queued"),
          lastNote: card.assigneeIds.length
            ? "Pause requested; waiting for the agent to report paused."
            : "Returned to Ready because no agent was assigned.",
        }, {
          id: `manual:pause-request:${timestamp}:${agentId ?? ""}`,
          kind: "update",
          timestamp,
          targetId: agentId,
          message: card.assigneeIds.length ? "Pause requested" : "Returned to Ready; no agent was assigned",
        })
      : card),
  };
}

export function applyOpsOrchestration(
  current: OpsState,
  cardId: string,
  action: OpsOrchestrationAction,
  agentId?: string,
  agentLabel?: string,
  timestamp = new Date().toISOString(),
): OpsState {
  return {
    ...current,
    cards: current.cards.map((card) => {
      if (card.id !== cardId) return card;
      if (action === "complete" && !opsCanCompleteWithOverride(card)) return card;
      const target = agentLabel || agentId;
      const baseEvent = {
        id: `manual:${action}:${timestamp}:${agentId ?? ""}`,
        timestamp,
        targetId: agentId,
      };
      if (action === "assign" || action === "transfer" || action === "resume") {
        const sourceId = card.assigneeIds[0];
        const source = sourceId ? card.assignee || sourceId : undefined;
        const message = action === "resume"
          ? "Work resumed"
          : action === "transfer"
          ? `${source || "Previous owner"} handed off to ${target || "a new owner"}`
          : target ? `Task assigned to ${target}` : "Task assigned";
        return appendOpsTaskEvent({
          ...card,
          columnId: columnIdForRole(current, "active"),
          workerCheckpoint: undefined,
          assigneeIds: agentId ? [agentId] : card.assigneeIds,
          assignee: target || card.assignee,
          agentStatuses: agentId ? { [agentId]: "assigned" } : card.agentStatuses,
          startedAt: card.startedAt || timestamp,
          completedAt: undefined,
          pausedAt: undefined,
          paused: false,
          reviewerId: undefined,
          verificationRun: undefined,
          approvalAttempt: undefined,
          report: undefined,
          reconciliation: undefined,
          retryAt: undefined,
          steeringDirective: card.steeringDirective?.kind === "file_conflict" ? undefined : card.steeringDirective,
        }, { ...baseEvent, kind: action === "transfer" ? "handoff" : action === "resume" ? "update" : "assignment", message, callsign: action === "transfer" ? sourceId : undefined });
      }
      if (action === "review") {
        return appendOpsTaskEvent({
          ...card,
          columnId: columnIdForRole(current, "review"),
          reviewerId: agentId,
          pausedAt: undefined,
          paused: false,
          approvalAttempt: undefined,
        }, { ...baseEvent, kind: "update", message: target ? `Review requested from ${target}` : "Review requested", callsign: card.assigneeIds[0] });
      }
      if (action === "pause") {
        return appendOpsTaskEvent({
          ...card,
          columnId: columnIdForRole(current, "queued"),
          agentStatuses: Object.fromEntries(Object.keys(card.agentStatuses).map((id) => [id, "paused"])),
          pausedAt: timestamp,
          paused: true,
          approvalAttempt: undefined,
        }, { ...baseEvent, kind: "pause", message: "Work paused" });
      }
      if (action === "release") {
        return appendOpsTaskEvent({
          ...card,
          columnId: columnIdForRole(current, "queued"),
          workerCheckpoint: undefined,
          retryAt: undefined,
          assignee: "Unassigned",
          assigneeIds: [],
          reviewerId: undefined,
          agentStatuses: {},
          agentFiles: undefined,
          startedAt: undefined,
          completedAt: undefined,
          pausedAt: undefined,
          paused: false,
          verificationRun: undefined,
          approvalAttempt: undefined,
          runProgress: undefined,
          steeringDirective: undefined,
        }, { ...baseEvent, kind: "update", message: "Returned to Ready; previous ownership released" });
      }
      return appendOpsTaskEvent({
        ...card,
        columnId: columnIdForRole(current, "done"),
        agentStatuses: Object.fromEntries(Object.keys(card.agentStatuses).map((id) => [id, "done"])),
        completedAt: timestamp,
        pausedAt: undefined,
        paused: false,
        approvalAttempt: undefined,
      }, { ...baseEvent, kind: "completion", message: action === "approve" ? "Reconciled and integrated" : "Completed with human override" });
    }),
  };
}

export function rollbackOptimisticOpsAgentStart(
  current: OpsState,
  snapshot: OpsCard,
  nodeId: string,
  eventId: string,
  role: OpsAgentRole,
  preserveTaskState = false,
): OpsState {
  return {
    ...current,
    cards: current.cards.map((card) => {
      if (card.id !== snapshot.id) return card;
      const events = card.events ?? [];
      const optimisticEventIndex = events.findIndex((event) => event.id === eventId);
      if (optimisticEventIndex < 0) return card;
      const superseded = events
        .slice(optimisticEventIndex + 1)
        .some((event) => !event.id.startsWith("manual:task-lane:"));
      if (superseded) return card;
      const stillOwnedByOptimisticAgent = preserveTaskState
        ? card.taskLane?.cleanup?.agentId === nodeId
        : role === "reviewer"
        ? card.reviewerId === nodeId
        : card.assigneeIds.length === 1 && card.assigneeIds[0] === nodeId;
      if (!stillOwnedByOptimisticAgent) return card;
      return {
        ...card,
        columnId: snapshot.columnId,
        assignee: snapshot.assignee,
        assigneeIds: snapshot.assigneeIds,
        agentStatuses: snapshot.agentStatuses,
        startedAt: snapshot.startedAt,
        completedAt: snapshot.completedAt,
        pausedAt: snapshot.pausedAt,
        paused: snapshot.paused,
        reviewerId: snapshot.reviewerId,
        verificationRun: snapshot.verificationRun,
        approvalAttempt: snapshot.approvalAttempt,
        workerCheckpoint: snapshot.workerCheckpoint,
        retryAt: snapshot.retryAt,
        report: snapshot.report,
        reconciliation: snapshot.reconciliation,
        steeringDirective: snapshot.steeringDirective,
        events: events.filter((event) => event.id !== eventId),
      };
    }),
  };
}
