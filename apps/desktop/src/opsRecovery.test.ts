import { expect, test } from "vitest";
import { applyCoordinationEvents, applyOpsOrchestration } from "./opsCoordination";
import { parseOpsState } from "./opsOrchestration";
import { checkpointPrompt, holdWorkerRecovery, queueWorkerRecovery, recoveryBlocker } from "./opsRecovery";
import type { PaneRuntime } from "./types";

const now = "2026-12-11T10:00:00Z";
const state = parseOpsState({ version: 2, cards: [{
  id: "task", title: "Migrate", detail: "Keep the API", columnId: "active", assigneeIds: ["worker"],
  lastNote: "Schema ready", workerAdapterId: "claude-code",
  taskLane: { kind: "git-worktree", worktreePath: "/task", cwd: "/task/app", branch: "task", baseCommit: "base" },
  runProgress: { runId: "progress", updatedAt: now, steps: [{ id: "schema", label: "Create schema", state: "done" }] },
  verificationRun: { sessionId: "check", command: "bun test", startedAt: now, worktreePath: "/task", cwd: "/task/app",
    baseCommit: "base", status: "passed", snapshotId: "old", humanAcceptedAt: now, exitCode: 0 },
}] });
const runtime: PaneRuntime = { nodeId: "worker", adapterId: "claude-code", sessionId: "", historySessionId: "prior",
  structured: true, status: "disconnected", transcript: "", structuredLines: [], messages: [] };

test("resumes the same worker after reload, keeping progress and prior checks as history only", () => {
  const queued = queueWorkerRecovery(state, "task", runtime, "Process exited", now);
  const restored = parseOpsState(JSON.parse(JSON.stringify(queued)));
  const card = restored.cards[0];
  expect(card.workerCheckpoint).toEqual({ nodeId: "worker", adapterId: "claude-code", sessionId: "prior" });
  expect(card.workerAdapterId).toBe("claude-code");
  expect(card.assigneeIds).toEqual([]);
  expect(card.retryAt).toBeTruthy();
  expect(card.verificationRun).toBeUndefined();
  expect(card.events).toContainEqual(expect.objectContaining({ runId: "check", status: "passed" }));
  const prompt = checkpointPrompt(card, "Keep the API");
  for (const detail of ["Keep the API", "Schema ready", "Create schema", "bun test", "passed"]) expect(prompt).toContain(detail);
  const resumed = applyOpsOrchestration(restored, "task", "resume", "worker", "Claude").cards[0];
  expect(resumed.taskLane).toEqual(state.cards[0].taskLane);
  expect(resumed.runProgress).toEqual(state.cards[0].runProgress);
  expect(resumed.workerCheckpoint).toBeUndefined();
  expect(resumed.retryAt).toBeUndefined();
  expect(resumed.assigneeIds).toEqual(["worker"]);
  expect(applyOpsOrchestration(restored, "task", "release").cards[0].workerCheckpoint).toBeUndefined();
});

test("a stale failure cannot take a task from a replacement or restart finished work", () => {
  for (const patch of [{ assigneeIds: ["new"] }, { columnId: "done" }, { paused: true }, { verificationRun: { ...state.cards[0].verificationRun!, status: "running" as const } }]) {
    const changed = { ...state, cards: [{ ...state.cards[0], ...patch }] };
    expect(queueWorkerRecovery(changed, "task", runtime, "Old exit", now)).toBe(changed);
  }
});

test("a mismatched or busy session and unresolved deliveries prevent unattended resume", () => {
  const card = queueWorkerRecovery(state, "task", runtime, "Exit", now).cards[0];
  expect(recoveryBlocker(card, runtime, [])).toBeUndefined();
  for (const patch of [{ adapterId: "other" }, { sessionId: "new" }, { nodeId: "other" }, { status: "running" }, { structured: false }]) {
    expect(recoveryBlocker(card, { ...runtime, ...patch }, [])).toBeTruthy();
  }
  for (const state of ["indeterminate", "queued", "blocked", "failed", "dispatching"] as const)
    expect(recoveryBlocker(card, runtime, [{ state }])).toMatch(/queue/i);
  expect(recoveryBlocker(card, runtime, [{ state: "canceled" }, { state: "delivered" }])).toBeUndefined();
});

test("a blocked recovery retains the owner and records a blocker instead of scheduling a fresh start", () => {
  const queued = queueWorkerRecovery(state, "task", runtime, "Exit", now);
  const held = holdWorkerRecovery(queued, "task", "Missing cursor");
  expect(held.cards[0]).toMatchObject({
    assigneeIds: ["worker"], columnId: "active", taskLane: state.cards[0].taskLane,
    reconciliation: { status: "needs_human", message: "Missing cursor" },
  });
  expect(held.cards[0].events?.at(-1)?.kind).toBe("blocker");
  expect(held.cards[0].retryAt).toBeUndefined();
  expect(held.cards[0].workerCheckpoint).toBeUndefined();
  expect(holdWorkerRecovery(held, "task", "Old failure")).toBe(held);
});

test("late worker events update the handoff without displacing a pending retry, but a final report cancels it", () => {
  const queued = queueWorkerRecovery(state, "task", runtime, "Exit", now);
  const event = {
    id: "late", taskId: "task", task: "Migrate", callsign: "worker", status: "failed", note: "Saved schema",
    handoff: null, expectedFiles: [], runId: null, progress: null, timestamp: now,
  };
  const updated = applyCoordinationEvents(queued, { events: [event], cursors: {}, warnings: [] });
  expect(updated.cards[0]).toMatchObject({ columnId: "queued", lastNote: "Saved schema", workerCheckpoint: queued.cards[0].workerCheckpoint });
  const reported = applyCoordinationEvents(updated, { events: [{ ...event, id: "final", status: "completed" }], cursors: {}, warnings: [] });
  expect(reported.cards[0].columnId).toBe("review");
  expect(reported.cards[0].workerCheckpoint).toBeUndefined();
  expect(reported.cards[0].retryAt).toBeUndefined();
});
