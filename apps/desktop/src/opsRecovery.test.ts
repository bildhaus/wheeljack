import { expect, test } from "vitest";
import { applyOpsOrchestration } from "./opsCoordination";
import { parseOpsState } from "./opsOrchestration";
import { needsHumanAcceptance } from "./opsPresence";
import { checkpointPrompt, recoveryBlocker } from "./opsRecovery";
import type { PaneRuntime } from "./types";

const now = "2026-12-11T10:00:00Z";
// A worker's task as the core queues it for recovery.
const queued = { version: 2, cards: [{
  id: "task", title: "Migrate", detail: "Keep the API", columnId: "queued", assigneeIds: [],
  lastNote: "Schema ready", workerAdapterId: "claude-code", attemptCount: 1, retryAt: now,
  workerCheckpoint: { nodeId: "worker", adapterId: "claude-code", sessionId: "prior" },
  taskLane: { kind: "git-worktree", worktreePath: "/task", cwd: "/task/app", branch: "task", baseCommit: "base" },
  runProgress: { runId: "progress", updatedAt: now, steps: [{ id: "schema", label: "Create schema", state: "done" }] },
  events: [{ id: "verification:check", kind: "update", timestamp: now, runId: "check", status: "passed", message: "bun test — passed" }],
}] };
const runtime: PaneRuntime = { nodeId: "worker", adapterId: "claude-code", sessionId: "", historySessionId: "prior",
  structured: true, status: "disconnected", transcript: "", structuredLines: [], messages: [] };

test("a queued recovery survives reload and resuming by hand keeps the worktree and progress", () => {
  const restored = parseOpsState(queued);
  const card = restored.cards[0];
  expect(card).toMatchObject({ workerCheckpoint: queued.cards[0].workerCheckpoint, workerAdapterId: "claude-code", retryAt: now });
  const prompt = checkpointPrompt(card, "Keep the API");
  for (const detail of ["Keep the API", "Schema ready", "Create schema", "bun test", "passed"]) expect(prompt).toContain(detail);
  const resumed = applyOpsOrchestration(restored, "task", "resume", "worker", "Claude").cards[0];
  expect(resumed.taskLane).toEqual(card.taskLane);
  expect(resumed.runProgress).toEqual(card.runProgress);
  expect(resumed.workerCheckpoint).toBeUndefined();
  expect(resumed.retryAt).toBeUndefined();
  expect(resumed.assigneeIds).toEqual(["worker"]);
  expect(applyOpsOrchestration(restored, "task", "release").cards[0].workerCheckpoint).toBeUndefined();
});

test("a mismatched or busy session cannot take over a checkpoint", () => {
  const card = parseOpsState(queued).cards[0];
  expect(recoveryBlocker(card, runtime)).toBeUndefined();
  for (const patch of [{ adapterId: "other" }, { sessionId: "new" }, { nodeId: "other" }, { status: "running" }, { structured: false }]) {
    expect(recoveryBlocker(card, { ...runtime, ...patch })).toBeTruthy();
  }
});

test("a person's acceptance survives reload", () => {
  const card = (humanAcceptedAt?: string) => parseOpsState({ version: 2, cards: [{
    ...queued.cards[0], reviewPolicy: "human",
    verificationRun: { sessionId: "check", command: "bun test", startedAt: now, worktreePath: "/task", cwd: "/task/app",
      baseCommit: "base", status: "passed", snapshotId: "tested", exitCode: 0, humanAcceptedAt },
  }] }).cards[0];
  expect(needsHumanAcceptance(card())).toBe(true);
  expect(needsHumanAcceptance(card(now))).toBe(false);
});
