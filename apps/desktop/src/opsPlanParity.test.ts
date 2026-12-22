// The core applies these rules to work it runs on its own; the shell applies them to
// what a person does. Both replay one fixture. After changing a rule on purpose, run
// this file with WHEELJACK_UPDATE_FIXTURES=1, then make the core's tests pass again.
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import { nextAgentCallsign } from "./agentIdentity";
import { agentLaunchConfig, agentProfilesFromSettings } from "./agentSettings";
import { botStandingPrompt, effectivePaneAgentProfile, specialistSnapshot } from "./bots";
import { applyOpsOrchestration, recordVerificationHistory } from "./opsCoordination";
import { opsVerificationPassed } from "./opsPresence";
import { buildOpsActionPrompt, coordinationBoardSyncRequest, opsTaskAgentPrompt } from "./opsPrompts";
import { checkpointPrompt } from "./opsRecovery";
import type { AgentProfile, BotSnapshot, JsonObject, OpsCard, OpsState } from "./types";

const path = resolve(import.meta.dirname, "../../../crates/wheeljack-core/src/tests/fixtures/ops_plan.json");
const at = "2026-01-02T03:04:05.678Z";

const lane = { kind: "git-worktree" as const, worktreePath: "/work/task", cwd: "/work/task/app", branch: "wheeljack/task-1", baseCommit: "abc" };
const passedRun = {
  status: "passed" as const, command: "bun test", sessionId: "check", startedAt: "2026-01-01T00:00:00.000Z",
  endedAt: "2026-01-01T00:01:00.000Z", exitCode: 0, worktreePath: "/work/task", baseCommit: "abc", cwd: "/work/task/app", snapshotId: "snap",
};
const card = (patch: Partial<OpsCard> = {}): OpsCard => ({
  id: "task", columnId: "review", title: "Build it", detail: "All of it.", assignee: "Atlas", priority: "normal",
  assigneeIds: ["worker"], agentStatuses: { worker: "completed", other: "running" }, expectedFiles: ["a.ts"], lastNote: "Half done",
  definitionOfDone: "It works", constraints: "Keep the API", verificationCommand: "bun test", taskLane: lane,
  agentFiles: { worker: ["a.ts"] }, dependencyIds: ["dependency", "gone"], startedAt: "2026-01-01T00:00:00.000Z",
  verificationRun: passedRun, reviewerId: "other", retryAt: at, attemptCount: 2,
  report: { status: "reported", summary: "s", evidence: "e", checks: [], risks: [], reportedAt: at },
  reconciliation: { status: "queued", attempts: 1, message: "m", updatedAt: at },
  workerCheckpoint: { nodeId: "worker", sessionId: "session", adapterId: "codex-cli" },
  runProgress: { runId: "run", updatedAt: at, steps: [{ id: "1", label: "Create schema", state: "done" }, { id: "2", label: "Wire it", state: "running" }] },
  steeringDirective: { id: "d", text: "t", createdAt: at, status: "queued", kind: "file_conflict" },
  events: [{ id: "verification:old", kind: "update", timestamp: at, message: "old check — failed" }],
  ...patch,
});
const state = (patch: Partial<OpsCard> = {}): OpsState => ({
  version: 2,
  columns: [{ id: "todo", title: "Ready", role: "queued" }, { id: "doing", title: "Active", role: "active" }, { id: "review", title: "Review", role: "review" }, { id: "done", title: "Done", role: "done" }],
  cards: [card(patch), card({ id: "dependency", title: "Schema", columnId: "done", parentId: "objective" }), card({ id: "objective", title: "Goal", kind: "objective", assignee: "Unassigned" })],
  prd: "", tdd: "", eventCursors: {},
});
const bareCard = { id: "task", columnId: "todo", title: "Bare", detail: "", assignee: "Unassigned", priority: "", assigneeIds: [], agentStatuses: {}, expectedFiles: [], lastNote: "" } as OpsCard;
const bare: OpsState = { ...state(), cards: [bareCard] };

const suggestion = { name: "Schema keeper", roleDescription: "Owns the schema — carefully ✨", rationale: "Fits" };
const profile = (adapterId: string, patch: Partial<AgentProfile> = {}): AgentProfile =>
  ({ adapterId, provider: "openai", model: "model-x", thinking: "high", approvalPolicy: "on-request", ...patch });
const snapshot = { ...specialistSnapshot({ ...suggestion, adapterId: "claude-code" }, profile("claude-code"), "key") };
const savedProfiles = [
  { adapterId: "codex-cli", provider: "openai", model: "big", thinking: "ultra", approvalPolicy: "never" },
  { adapterId: "claude-code", provider: "bad value!", model: "opus", thinking: "ultra", approvalPolicy: "" },
  { adapterId: "opencode", model: "x".repeat(200), thinking: "off" },
];

const run: Record<string, (input: any) => unknown> = {
  orchestrate: ({ state, action, agent }) => applyOpsOrchestration(state, "task", action, agent?.[0], agent?.[1], at),
  history: ({ card }) => recordVerificationHistory(card),
  passed: ({ card, snapshotId }) => opsVerificationPassed(card, snapshotId),
  workPrompt: ({ state }) => buildOpsActionPrompt(state, state.cards[0], "assign"),
  checkpointPrompt: ({ card }) => checkpointPrompt(card, "Keep the API"),
  workerPrompt: ({ card, projectPath, agentsPath, callsign }) =>
    opsTaskAgentPrompt(" Do it ", card, "worker", projectPath, { boardId: "b", tasksPath: "/board/TASKS.md", agentsPath }, callsign),
  boardTasks: ({ state }) => coordinationBoardSyncRequest(state, "/p", {}, []).tasks,
  profile: ({ saved, adapterId }) => agentProfilesFromSettings({ agentProfiles: saved }).find((item) => item.adapterId === adapterId) ?? null,
  launch: ({ profile, full }) => agentLaunchConfig(profile ?? undefined, full ? "full" : "default"),
  specialist: ({ suggestion, profile }) => specialistSnapshot(suggestion, profile, "project:task:worker"),
  paneProfile: ({ base, data }) => effectivePaneAgentProfile(base ?? undefined, data as JsonObject) ?? null,
  standingPrompt: ({ snapshot }) => botStandingPrompt(" Do it ", (snapshot ?? undefined) as BotSnapshot | undefined),
  callsign: ({ titles }) => nextAgentCallsign(titles),
};

const adapters = ["codex-cli", "claude-code", "opencode", "pi-coding-agent"];
const inputs: Array<[string, string, unknown]> = [
  ...(["assign", "resume", "review", "release", "approve"] as const).flatMap((action): Array<[string, string, unknown]> => [
    [`${action} with an agent`, "orchestrate", { action, agent: ["node", "Vega"], state: state() }],
    [`${action} without an agent`, "orchestrate", { action, state: state({ steeringDirective: { id: "d", text: "t", createdAt: at, status: "queued" } }) }],
    [`${action} on a bare card`, "orchestrate", { action, agent: ["node", ""], state: bare }],
  ]),
  ["event history is bounded", "orchestrate", { action: "assign", state: state({ events: Array.from({ length: 80 }, (_, index) => ({ id: `e${index}`, kind: "update", timestamp: at, message: "m" })) }) }],
  ["records a finished check", "history", { card: card() }],
  ["records a check once", "history", { card: recordVerificationHistory(card()) }],
  ["ignores a running check", "history", { card: card({ verificationRun: { ...passedRun, status: "running" } }) }],
  ["records a check without results", "history", { card: card({ verificationRun: { ...passedRun, status: "failed", exitCode: undefined, snapshotId: undefined, endedAt: undefined } }) }],
  ["passes on the same snapshot", "passed", { card: card(), snapshotId: "snap" }],
  ["fails on another snapshot", "passed", { card: card(), snapshotId: "later" }],
  ["fails without a snapshot", "passed", { card: card() }],
  ["fails when the command changed", "passed", { card: card({ verificationCommand: "bun lint" }), snapshotId: "snap" }],
  ["fails when the worktree moved", "passed", { card: card({ taskLane: { ...lane, worktreePath: "/work/Task" } }), snapshotId: "snap" }],
  ["Windows paths ignore case and slashes", "passed", { snapshotId: "snap", card: card({ taskLane: { ...lane, worktreePath: "C:\\Work\\Task\\", cwd: "C:/work/task" }, verificationRun: { ...passedRun, worktreePath: "c:/work/task", cwd: "c:\\work\\task" } }) }],
  ["fails when the worktree closed", "passed", { card: card({ taskLane: { ...lane, closedAt: at } }), snapshotId: "snap" }],
  ["shared checkout passes without evidence paths", "passed", { card: card({ taskLane: undefined, verificationRun: { ...passedRun, worktreePath: "", baseCommit: "" } }) }],
  ["shared checkout rejects lane evidence", "passed", { card: card({ taskLane: undefined }) }],
  ["work prompt with contract and dependencies", "workPrompt", { state: state() }],
  ["work prompt for a bare card", "workPrompt", { state: bare }],
  ["checkpoint prompt with history", "checkpointPrompt", { card: card() }],
  ["checkpoint prompt for a bare card", "checkpointPrompt", { card: bareCard }],
  ["worker prompt with a contract", "workerPrompt", { card: card(), projectPath: "/project", agentsPath: "/board/agents", callsign: "Atlas" }],
  ["worker prompt without a contract", "workerPrompt", { card: { ...bareCard, constraints: " Quote \"this\" " }, projectPath: "C:\\project\\", agentsPath: "C:\\board\\agents", callsign: "_Ünit 7_" }],
  ["board tasks skip objectives", "boardTasks", { state: state({ assignee: "Atlas / Vega / " }) }],
  ...[...adapters, "custom"].flatMap((adapterId): Array<[string, string, unknown]> => [
    [`saved profile for ${adapterId}`, "profile", { saved: savedProfiles, adapterId }],
    [`default profile for ${adapterId}`, "profile", { saved: null, adapterId }],
  ]),
  ...adapters.flatMap((adapterId) => [true, false].map((full): [string, string, unknown] =>
    [`launch ${adapterId} with ${full ? "full" : "default"} access`, "launch", { full, profile: profile(adapterId) }])),
  ["launch Claude with no effort or policy", "launch", { full: false, profile: profile("claude-code", { thinking: "minimal", approvalPolicy: "" }) }],
  ["launch a custom adapter", "launch", { full: true, profile: null }],
  ["specialist with its own adapter", "specialist", { suggestion: { ...suggestion, adapterId: "claude-code" }, profile: profile("claude-code") }],
  ["specialist without a provider", "specialist", { suggestion, profile: profile("codex-cli", { provider: "" }) }],
  ["pane profile without changes", "paneProfile", { base: profile("codex-cli"), data: {} }],
  ["pane profile with a specialist", "paneProfile", { base: profile("claude-code"), data: { botSnapshot: snapshot } }],
  ["pane profile with a specialist and no base", "paneProfile", { base: null, data: { botSnapshot: { ...snapshot, launch: { adapterId: "custom" } } } }],
  ["pane profile changed on the pane", "paneProfile", { base: profile("claude-code"), data: { botSnapshot: snapshot, agentProfile: { model: "sonnet", thinking: "low" } } }],
  ["standing prompt", "standingPrompt", { snapshot }],
  ["prompt without a standing role", "standingPrompt", { snapshot: null }],
  ["first callsign", "callsign", { titles: [] }],
  ["callsigns ignore case and gaps", "callsign", { titles: [" atlas ", "BEACON", "Delta"] }],
  ["callsigns wrap", "callsign", { titles: ["Atlas", "Beacon", "Cipher", "Delta", "Echo", "Forge", "Ion", "Kepler", "Nova", "Orbit", "Pulse", "Relay", "Slate", "Vector", "Vega", "Rook", "Atlas-2"] }],
];

const wire = (value: unknown) => JSON.parse(JSON.stringify(value ?? null));

test("the shell and the core share one set of Plan and launch rules", () => {
  const cases = wire(inputs.map(([name, rule, input]) => ({ name, rule, input, expected: run[rule](input) ?? null })));
  if (process.env.WHEELJACK_UPDATE_FIXTURES) writeFileSync(path, `${JSON.stringify(cases, null, 1)}\n`);
  expect(JSON.parse(readFileSync(path, "utf8"))).toEqual(cases);
});
