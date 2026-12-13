import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { callCore } from "./core";
import { RunHistory } from "./RunHistory";
import type { OpsRunSession } from "./generated/core";
import { parseOpsState } from "./opsOrchestration";
import type { PaneRuntime } from "./types";

vi.mock("./core", () => ({ callCore: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });

const context = {
  projectId: "p", adapterId: "codex-cli",
  adapters: { "codex-cli": { name: "Codex", ready: false }, "claude-code": { name: "Claude Code", ready: true } },
};
const state = parseOpsState({ version: 2, cards: [{
  id: "a", title: "Schema", columnId: "active", assigneeIds: ["worker"], expectedFiles: ["scope.ts"],
  taskLane: { kind: "git-worktree", worktreePath: "/task", cwd: "/task", branch: "task", baseCommit: "base" },
  events: [{ id: "blocked", timestamp: "2026-12-12T12:00:03Z", kind: "blocker", message: "Missing schema" }],
}] });
const failed: OpsRunSession = {
  sessionId: "s", taskId: "a", nodeId: "worker", agentName: "Alex", adapterId: "codex-cli", cwd: "/task",
  startedAt: "2026-12-12T12:00:00Z", endedAt: "2026-12-12T12:00:10Z", status: "failed", exitCode: 17, inputTokens: 123, outputTokens: 45,
};
const earlier = { ...failed, sessionId: "first", status: "completed", taskTitle: "Previous title",
  startedAt: "2026-12-11T12:00:00Z", endedAt: "2026-12-11T12:00:06Z", exitCode: 0 };

async function openHistory() {
  const user = userEvent.setup();
  const actions = { usageVersion: 0, onRerun: vi.fn(async () => {}), onSession: vi.fn() };
  render(<RunHistory context={context} actions={actions} state={state} pickup={false} runtimes={[]} />);
  expect(callCore).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Run history" }));
  return { user, actions };
}

test("comparison and timeline playback never submit a prompt or launch an agent", async () => {
  vi.mocked(callCore).mockResolvedValue([earlier, failed]);
  const { user, actions } = await openHistory();
  expect(await screen.findByText("Missing schema")).toBeTruthy();
  screen.getByRole("combobox", { name: "Compare with" }).focus();
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("option", { name: /Previous title/ }));
  const table = within(screen.getByRole("table", { name: "Task comparison" }));
  expect(table.getByText(/10s/)).toBeTruthy();
  expect(table.getByText(/6s/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Replay" }));
  expect(screen.getByRole("slider", { name: "Replay event" }).getAttribute("value")).toBe("1");
  expect(screen.queryByText("Missing schema")).toBeNull();
  await user.click(screen.getByRole("button", { name: "Latest" }));
  expect(screen.getByText("Session failed · exit 17")).toBeTruthy();
  expect(callCore).toHaveBeenCalledTimes(1);
  expect(actions.onRerun).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Transcript" }));
  expect(actions.onSession).toHaveBeenCalledWith(failed);
});

test("rerun requires a deliberate ready-agent choice and surfaces stale task errors", async () => {
  vi.mocked(callCore).mockResolvedValue([failed]);
  const { user, actions } = await openHistory();
  actions.onRerun.mockRejectedValueOnce(new Error("Worktree changed"));
  await user.click(await screen.findByRole("button", { name: "Rerun task" }));
  const start = screen.getByRole("button", { name: "Start rerun" }) as HTMLButtonElement;
  expect(start.disabled).toBe(true);
  screen.getByRole("combobox", { name: "Rerun agent" }).focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("option", { name: /Codex/ }).getAttribute("aria-disabled")).toBe("true");
  await user.click(screen.getByRole("option", { name: "Claude Code" }));
  expect(actions.onRerun).not.toHaveBeenCalled();
  await user.click(start);
  expect((await screen.findByRole("alert")).textContent).toBe("Worktree changed");
  expect(actions.onRerun).toHaveBeenCalledWith(failed, "claude-code");
});

test("live status shows what the agent is doing alongside actual changes and declared files", async () => {
  vi.mocked(callCore).mockResolvedValueOnce([{ ...failed, status: "running", endedAt: undefined }])
    .mockResolvedValueOnce({ branch: "task", isRepo: true, pathExists: true, dirty: true, githubRemote: false, changedFiles: [" M edit.ts"], worktrees: [] });
  const worker: PaneRuntime = { nodeId: "worker", sessionId: "s", historySessionId: "s", structured: true,
    adapterId: "codex-cli", messages: [], structuredLines: [], transcript: "", status: "needs_input", statusSummary: "Waiting for schema approval" };
  render(<RunHistory context={context} actions={{ usageVersion: 0, onSession: vi.fn(), onRerun: vi.fn() }}
    state={state} pickup runtimes={[worker]} />);
  await userEvent.setup().click(screen.getByRole("button", { name: "Run history" }));
  expect(await screen.findByText("Waiting for schema approval")).toBeTruthy();
  expect(await screen.findByText(/M edit.ts/)).toBeTruthy();
  expect(screen.getByText("scope.ts")).toBeTruthy();
  expect(screen.queryByText("Rerun task")).toBeNull();
});
