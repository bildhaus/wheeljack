import { expect, test } from "vitest";
import { parseOpsState } from "./opsOrchestration";
import { needsHumanAcceptance } from "./opsPresence";
import { finishVerification, verificationIntervention, verificationKey } from "./opsVerification";
import type { OpsCard } from "./types";

const card: OpsCard = {
  id: "task", title: "Build", detail: "", columnId: "review", priority: "normal",
  assignee: "Worker", assigneeIds: [], agentStatuses: {}, lastNote: "", expectedFiles: [],
  report: { status: "reported", summary: "Done", evidence: "", checks: ["bun test — passed"], risks: [], reportedAt: "now" },
  taskLane: { kind: "git-worktree", worktreePath: "/task", cwd: "/task/app", branch: "task", baseCommit: "base" },
  verificationCommand: "bun test",
  verificationRun: {
    status: "running", sessionId: "one", command: "bun test", startedAt: "now",
    worktreePath: "/task", cwd: "/task/app", baseCommit: "base", snapshotId: "before",
  },
};

test("only a successful local exit for the unchanged task queues integration", () => {
  expect(finishVerification(card, "one", 0, "before").reconciliation?.status).toBe("queued");
  expect(finishVerification({ ...card, reviewPolicy: "human" }, "one", 0, "before").reconciliation?.status).toBe("needs_human");
  for (const result of [
    finishVerification(card, "one", 1, "before"),
    finishVerification(card, "one", undefined),
    finishVerification(card, "one", 0, "after"),
    finishVerification(card, "one", 0),
    finishVerification(card, "one", 0, "before", "Session canceled"),
    finishVerification({ ...card, verificationCommand: "other" }, "one", 0, "before"),
  ]) {
    expect(result.reconciliation).toMatchObject({ status: "needs_human", reason: "verification" });
  }
  expect(finishVerification(card, "old", 0, "before")).toBe(card);
});

test("shared tasks still need a successful exit", () => {
  const shared = { ...card, taskLane: undefined, verificationRun: { ...card.verificationRun!, baseCommit: "", worktreePath: "", snapshotId: undefined } };
  expect(finishVerification(shared, "one", 0).reconciliation?.status).toBe("queued");
  expect(finishVerification(shared, "one", 1).reconciliation?.status).toBe("needs_human");
});

test("session approval is scoped to project, path and exact command", () => {
  const project = { id: "a", path: "/repo" };
  const key = verificationKey(project, "bun test");
  expect(verificationKey({ ...project, id: "b" }, "bun test")).not.toBe(key);
  expect(verificationKey({ ...project, path: "/other" }, "bun test")).not.toBe(key);
  expect(verificationKey(project, "bun test && echo changed")).not.toBe(key);
});

test("acceptance survives reload for the tested snapshot and expires when Git rejects it", () => {
  const checked = finishVerification({ ...card, reviewPolicy: "human" }, "one", 0, "before");
  const accepted = { ...checked, verificationRun: { ...checked.verificationRun!, humanAcceptedAt: "2026-12-12T20:00:00Z" } };
  const restored = parseOpsState({ version: 2, cards: [accepted] }).cards[0];
  expect(needsHumanAcceptance(restored)).toBe(false);
  const stale = verificationIntervention(restored, "Task changed after verification.");
  expect(needsHumanAcceptance(stale)).toBe(true);
  const replacement = finishVerification({
    ...stale, verificationRun: { ...stale.verificationRun!, sessionId: "two", status: "running", snapshotId: "after" },
  }, "two", 0, "after");
  expect(needsHumanAcceptance(replacement)).toBe(true);
  expect(replacement.reconciliation?.status).toBe("needs_human");
});
