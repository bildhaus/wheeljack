import { appendOpsTaskEvent, recordVerificationHistory } from "./opsCoordination";
import { columnIdForRole } from "./opsOrchestration";
import type { OpsCard, OpsState, PaneRuntime, PromptDelivery } from "./types";

export function queueWorkerRecovery(state: OpsState, taskId: string, runtime: PaneRuntime, detail: string, now = new Date().toISOString()): OpsState {
  const card = state.cards.find((item) => item.id === taskId);
  if (!card || card.completedAt || card.paused || card.report || card.taskLane?.closedAt || card.verificationRun?.status === "running"
    || card.columnId === columnIdForRole(state, "done") || card.assigneeIds.length !== 1 || card.assigneeIds[0] !== runtime.nodeId) return state;

  const attempts = (card.attemptCount ?? 0) + 1;
  const checkpoint = { nodeId: runtime.nodeId, sessionId: runtime.sessionId || runtime.historySessionId, adapterId: runtime.adapterId };
  const queued = appendOpsTaskEvent({
    ...recordVerificationHistory(card),
    columnId: columnIdForRole(state, "queued"), assigneeIds: [], workerCheckpoint: checkpoint,
    verificationRun: undefined, approvalAttempt: undefined, attemptCount: attempts,
    retryAt: new Date(Date.parse(now) + retryDelay(attempts)).toISOString(),
    reconciliation: { status: "retrying", message: detail, attempts, updatedAt: now },
  }, {
    id: `scheduler:resume:${checkpoint.sessionId}`, timestamp: now, kind: "update", targetId: runtime.nodeId,
    message: `${detail} Scheduled recovery from the last session.`,
  });
  return { ...state, cards: state.cards.map((item) => item === card ? queued : item) };
}

export function retryDelay(attempts: number) {
  return attempts < 5 ? Math.min(30_000, 1_000 * 2 ** Math.max(0, attempts - 1)) : 5 * 60_000;
}

export function recoveryBlocker(card: OpsCard, runtime: PaneRuntime | undefined, deliveries: Pick<PromptDelivery, "state">[]) {
  const saved = card.workerCheckpoint;
  if (!saved?.sessionId || !runtime?.structured || runtime.capabilities?.resume === false || runtime.nodeId !== saved.nodeId
    || runtime.adapterId !== saved.adapterId || (runtime.sessionId || runtime.historySessionId) !== saved.sessionId
    || !["failed", "disconnected"].includes(runtime.status)) return "The original agent session is unavailable for recovery.";
  if (deliveries.some(({ state }) => state !== "canceled" && state !== "delivered")) return "Review the prompt queue before resuming the worker.";
}

export function holdWorkerRecovery(state: OpsState, taskId: string, message: string): OpsState {
  const task = state.cards.find((card) => card.id === taskId);
  if (!task?.workerCheckpoint) return state;
  const now = new Date().toISOString();
  const held = appendOpsTaskEvent({
    ...task, columnId: columnIdForRole(state, "active"), assigneeIds: [task.workerCheckpoint.nodeId],
    workerCheckpoint: undefined, retryAt: undefined,
    reconciliation: { status: "needs_human", message, attempts: task.attemptCount ?? 0, updatedAt: now },
  }, {
    id: `scheduler:hold:${task.workerCheckpoint.sessionId}`, timestamp: now, kind: "blocker",
    message, targetId: task.workerCheckpoint.nodeId,
  });
  return { ...state, cards: state.cards.map((card) => card === task ? held : card) };
}

export function checkpointPrompt(card: OpsCard, contract: string) {
  const checks = recordVerificationHistory(card).events?.filter((event) => event.id.startsWith("verification:")).slice(-3);
  return [
    `Resume wheeljack task ${card.id} from the last checkpoint. Inspect existing edits before continuing. Preserve uncommitted work.`,
    contract,
    card.lastNote && `Last handoff: ${card.lastNote}`,
    card.runProgress?.steps.map((step) => `[${step.state}] ${step.label}`).join("\n"),
    checks?.length && `Prior local checks (historical only):\n${checks.map((event) => event.message).join("\n")}`,
    "Report fresh evidence and blockers before finishing.",
  ].filter(Boolean).join("\n\n");
}
