// Pure Plan transitions driven by agents: coordination-board events, pause and
// orchestration actions, and agent identity normalisation.
import { parseOpsTaskContractProposal, withoutOpsTaskContractProposal } from "./agentProposals";
import { columnIdForRole, parseOpsRunProgress } from "./opsOrchestration";
import { opsCanCompleteWithOverride } from "./opsPresence";
import { resolveRunState } from "./runState";
import type { CanvasNode, CoordinationEvents, OpsCard, OpsOrchestrationAction, OpsState, OpsTaskEvent } from "./types";

export type OpsAgentRole = "worker" | "reviewer";

export function applyCoordinationEvents(
  current: OpsState,
  response: CoordinationEvents,
  agentAliases: Record<string, string> = {},
): OpsState {
  let cards = normalizeOpsAgentIdentities(current, agentAliases).cards;
  for (const event of response.events) {
    cards = cards.map((card) => {
      if (card.id !== event.taskId) return card;
      const callsign = canonicalOpsAgentId(event.callsign, agentAliases);
      const contractProposal = ["completed", "done"].includes(event.status)
        ? parseOpsTaskContractProposal(event.handoff ?? "")
        : undefined;
      const contractApplies = contractProposal?.taskId === card.id;
      const contractHandoff = contractApplies ? withoutOpsTaskContractProposal(event.handoff ?? "") : event.handoff ?? "";
      const parsedReport = parseOpsTaskReportHandoff(contractHandoff);
      const visibleHandoff = parsedReport.evidence;
      const maintenanceAgent = Boolean(card.taskLane?.cleanup?.requiresIntegration && (card.events ?? []).some((entry) =>
        entry.id.startsWith("manual:maintenance:") && entry.targetId === callsign));
      const agentStatuses = { ...card.agentStatuses, [callsign]: event.status };
      const agentFiles = { ...card.agentFiles, [callsign]: event.expectedFiles };
      let columnId = card.columnId;
      const statuses = Object.values(agentStatuses);
      if (["blocked", "needs_input", "failed", "disconnected", "review"].includes(event.status)) columnId = columnIdForRole(current, "review");
      else if (event.status === "paused") columnId = columnIdForRole(current, "queued");
      else if (event.status === "completed" && statuses.every((status) => status === "completed" || status === "done")) columnId = columnIdForRole(current, "review");
      else if (event.status === "done" && statuses.every((status) => status === "done")) columnId = columnIdForRole(current, "review");
      else if ((event.status === "running" || event.status === "in_progress") && !maintenanceAgent) columnId = columnIdForRole(current, "active");
      const kind = coordinationEventKind({ ...event, callsign }, card);
      const reported = ["completed", "done"].includes(event.status);
      // The agent log can drain after its process has exited.
      if (card.workerCheckpoint?.nodeId === callsign && ["running", "in_progress", "failed", "disconnected"].includes(event.status)) {
        columnId = card.columnId;
      }
      const report = reported ? {
        status: "reported" as const,
        summary: parsedReport.summary || (visibleHandoff || event.note || "Worker completed the task.").split(/\r?\n/)[0].slice(0, 500),
        evidence: visibleHandoff || event.note || "Worker reported completion.",
        checks: parsedReport.checks,
        risks: parsedReport.risks,
        reportedAt: event.timestamp,
        agentId: callsign,
      } : card.report;
      const reconciliation = reported ? {
        status: card.reviewPolicy === "human" ? "needs_human" as const : "queued" as const,
        attempts: card.reconciliation?.attempts ?? 0,
        message: card.reviewPolicy === "human" ? "This task explicitly requires human acceptance." : "Worker evidence is ready for automatic reconciliation.",
        updatedAt: event.timestamp,
      } : card.reconciliation;
      return appendOpsTaskEvent({
        ...card,
        columnId,
        ...(reported && card.workerCheckpoint ? { workerCheckpoint: undefined, retryAt: undefined } : {}),
        agentStatuses,
        agentFiles,
        expectedFiles: [...new Set(Object.values(agentFiles).flat())],
        lastNote: visibleHandoff || event.note || card.lastNote,
        definitionOfDone: card.definitionOfDone?.trim() || (contractApplies ? contractProposal.definitionOfDone : ""),
        constraints: card.constraints?.trim() || (contractApplies ? contractProposal.constraints : ""),
        verificationCommand: card.verificationCommand?.trim() || (contractApplies ? contractProposal.verificationCommand : ""),
        verificationRun: reported ? undefined : card.verificationRun,
        runProgress: parseOpsRunProgress(event.progress) ?? card.runProgress,
        approvalAttempt: undefined,
        report,
        reconciliation,
        taskLane: reported && card.taskLane?.cleanup?.requiresIntegration
          ? { ...card.taskLane, cleanup: { ...card.taskLane.cleanup, retryAt: undefined } }
          : card.taskLane,
        startedAt: card.startedAt || (["running", "in_progress"].includes(event.status) ? event.timestamp : undefined),
        completedAt: columnId === columnIdForRole(current, "done")
          ? event.timestamp
          : ["running", "in_progress"].includes(event.status) ? undefined : card.completedAt,
        pausedAt: event.status === "paused" ? event.timestamp : ["running", "in_progress"].includes(event.status) ? undefined : card.pausedAt,
        paused: event.status === "paused" ? true : ["running", "in_progress"].includes(event.status) ? false : card.paused,
      }, {
        id: event.id,
        kind,
        timestamp: event.timestamp,
        message: visibleHandoff || event.note || coordinationStatusLabel(event.status),
        callsign,
        files: event.expectedFiles,
        status: event.status,
        runId: event.runId ?? event.progress?.runId,
      });
    });
  }
  return { ...current, cards, eventCursors: response.cursors };
}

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

export function coordinationEventKind(event: CoordinationEvents["events"][number], card: OpsCard): OpsTaskEvent["kind"] {
  if (event.handoff) return "handoff";
  if (["blocked", "needs_input", "failed", "disconnected"].includes(event.status)) return "blocker";
  if (event.status === "review") return "review";
  if (event.status === "completed" || event.status === "done") return "completion";
  if (event.status === "paused") return "pause";
  if (["running", "in_progress"].includes(event.status) && !card.agentStatuses[event.callsign]) return "assignment";
  return "update";
}

export function coordinationStatusLabel(status: string): string {
  return resolveRunState(status).label;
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

export function parseOpsTaskReportHandoff(value: string): { summary: string; checks: string[]; risks: string[]; evidence: string } {
  const marker = "wheeljack.report ";
  let summary = "";
  let checks: string[] = [];
  let risks: string[] = [];
  const evidenceLines: string[] = [];
  for (const line of value.split(/\r?\n/)) {
    if (!line.trimStart().startsWith(marker)) {
      evidenceLines.push(line);
      continue;
    }
    try {
      const payload = JSON.parse(line.trimStart().slice(marker.length)) as Record<string, unknown>;
      summary = typeof payload.summary === "string" ? payload.summary.trim().slice(0, 500) : "";
      checks = Array.isArray(payload.checks)
        ? payload.checks.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim().slice(0, 500)).slice(0, 20)
        : [];
      risks = Array.isArray(payload.risks)
        ? payload.risks.filter((item): item is string => typeof item === "string" && Boolean(item.trim())).map((item) => item.trim().slice(0, 500)).slice(0, 20)
        : [];
    } catch {
      evidenceLines.push(line);
    }
  }
  return { summary, checks, risks, evidence: evidenceLines.join("\n").trim() };
}
