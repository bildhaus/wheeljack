import { expect, test } from "vitest";
import type { OpsRunSession } from "./generated/core";
import { deriveRuns, rerunBlocker, tokenLabel, wallTime } from "./opsRunHistory";
import { parseOpsState } from "./opsOrchestration";
import { applyOpsOrchestration, rollbackOptimisticOpsAgentStart } from "./opsCoordination";

const at = (second: number) => new Date(Date.UTC(2026, 11, 12, 1, 0, second)).toISOString();
const session = (id: string, taskId: string, start: number, end?: number): OpsRunSession => ({
  sessionId: id, nodeId: id, taskId, agentName: id, adapterId: "codex-cli", cwd: "/task",
  status: end ? "failed" : "running", startedAt: at(start), endedAt: end ? at(end) : undefined,
});
const state = parseOpsState({ version: 2, cards: [{
  id: "a", title: "Schema", columnId: "active", assigneeIds: ["new"], lastNote: "Only current",
  expectedFiles: ["current.ts"], events: [
    { id: "one", timestamp: at(2), kind: "blocker", callsign: "first", message: "Old blocker", files: ["old.ts"] },
    { id: "two", timestamp: at(22), kind: "update", callsign: "new", message: "New attempt" },
  ],
}] });

test("overlapping sessions form one run, repeat tasks keep their own evidence, and active time is wall time", () => {
  const sessions = [session("new", "a", 20), session("second", "b", 3, 9), session("first", "a", 0, 5),
    session("third", "b", 8, 11)];
  const [latest, older] = deriveRuns(sessions, state);
  expect(older.tasks.map((task) => task.id)).toEqual(["a", "b"]);
  expect(wallTime(older.sessions, Date.parse(at(40)))).toBe("11s");
  expect(wallTime(older.tasks[1].sessions, Date.parse(at(40)))).toBe("8s");
  expect(wallTime(latest.sessions, Date.parse(at(40)))).toBe("20s");
  expect(older.tasks[0].files).toEqual(["old.ts"]);
  expect(older.events.some((event) => event.message === "Old blocker")).toBe(true);
  expect(older.events.some((event) => event.message === "New attempt")).toBe(false);
  expect(latest.tasks[0].files).toEqual(["current.ts"]);
  expect(latest.events.some((event) => event.message === "Old blocker")).toBe(false);
  expect(older.tasks[0].current).toBe(false);
});

test("reported token totals distinguish partial observations, real zero and missing usage", () => {
  const missing = session("one", "a", 1, 3);
  const reported = { ...missing, inputTokens: 0, outputTokens: 0 };
  expect(tokenLabel([missing])).toBe("Tokens unavailable");
  expect(tokenLabel([reported])).toBe("0 in · 0 out");
  expect(tokenLabel([reported, { ...reported, inputTokens: 40, outputTokens: 5 }, missing])).toBe("40 in · 5 out · partial");
});

test("only a failed worker on the current task can be rerun", () => {
  const old = session("first", "a", 1, 4);
  const failed = session("new", "a", 20, 25);
  const card = state.cards[0];
  expect(rerunBlocker(card, failed, [], false)).toBeUndefined();
  expect(rerunBlocker(card, old, [], false)).toBeTruthy();
  expect(rerunBlocker(card, failed, [], true)).toMatch(/pickup/i);
  expect(rerunBlocker(card, { ...failed, status: "running", endedAt: undefined }, [], false)).toBeTruthy();
  expect(rerunBlocker({ ...card, completedAt: at(26) }, failed, [], false)).toBeTruthy();
  expect(rerunBlocker({ ...card, assigneeIds: ["other"] }, failed, [], false)).toBeTruthy();
  expect(rerunBlocker({ ...card, assigneeIds: [], workerCheckpoint: { nodeId: "new", sessionId: "new", adapterId: "codex-cli" } }, failed, [], false)).toBeUndefined();
});

test("failed rerun launch restores the pending checkpoint and retry details", () => {
  const before = { ...state.cards[0], workerCheckpoint: { nodeId: "new", sessionId: "new", adapterId: "codex-cli" },
    retryAt: at(40), reconciliation: { status: "retrying" as const, message: "Exit 1", attempts: 1, updatedAt: at(26) } };
  const optimistic = applyOpsOrchestration({ ...state, cards: [before] }, "a", "assign", "replacement", "Worker");
  const eventId = optimistic.cards[0].events!.at(-1)!.id;
  const restored = rollbackOptimisticOpsAgentStart(optimistic, before, "replacement", eventId, "worker");
  expect(restored.cards[0]).toMatchObject(before);
});

test("an optimistic assignment belongs to the worker it launched even before its native start timestamp", () => {
  const assignment = { id: "manual:assign:19:new", kind: "assignment" as const, timestamp: at(19), message: "Replacement assigned", targetId: "new" };
  const board = { ...state, cards: [{ ...state.cards[0], events: [assignment] }] };
  const [rerun, previous] = deriveRuns([session("first", "a", 1, 5), session("new", "a", 20)], board);
  expect(rerun.events.map((event) => event.message)).toContain(assignment.message);
  expect(previous.events.map((event) => event.message)).not.toContain(assignment.message);
});
