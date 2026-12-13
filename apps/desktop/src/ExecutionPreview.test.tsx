import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, test, vi } from "vitest";
import { callCore } from "./core";
import { ExecutionPreview } from "./ExecutionPreview";
import { parseOpsState } from "./opsOrchestration";

vi.mock("./core", () => ({ callCore: vi.fn() }));

const context = {
  projectId: "project", adapterId: "codex-cli",
  adapters: {
    "codex-cli": { name: "Codex", ready: true },
    "claude-code": { name: "Claude Code", ready: false },
  },
};
const state = parseOpsState({
  version: 2,
  cards: [
    { id: "active", title: "Active task", columnId: "active", expectedFiles: ["src/Shared.ts"] },
    { id: "one", title: "First task", expectedFiles: ["src/shared.ts", "ui/a.ts"],
      workerSpecialist: { name: "Builder", roleDescription: "Build", rationale: "UI", adapterId: "claude-code" } },
    { id: "two", title: "Second task", expectedFiles: ["ui\\a.ts"] },
    { id: "three", title: "Third task", expectedFiles: ["src/shared.ts"] },
    { id: "later", title: "Blocked", dependencyIds: ["one", "two"], dependencyKinds: { two: "soft" } },
    { id: "paused", title: "Not yet", paused: true },
    { id: "parent", title: "Parent objective", kind: "objective" },
  ],
});
const result = {
  concurrencyLimit: 3, claimedTaskIds: ["active"],
  starts: [{ taskId: "one", adapterId: "codex-cli" }, { taskId: "two", adapterId: "codex-cli" }],
  waitingTaskIds: ["three"],
};

test("previews parallel starts, specialist fallback, overlaps and reasons without launching", async () => {
  const user = userEvent.setup();
  vi.mocked(callCore).mockResolvedValueOnce(result);
  render(<ExecutionPreview context={context} state={state} limit={3} enabled={false} />);
  expect(callCore).not.toHaveBeenCalled();
  await user.click(screen.getByRole("button", { name: "Preview run" }));
  const drawer = within(await screen.findByRole("dialog", { name: "Execution preview" }));
  expect(await drawer.findByText("1 of 3 slots in use")).toBeTruthy();
  expect(drawer.getByText(/Builder · Claude Code · Not ready.*Codex/)).toBeTruthy();
  expect(drawer.getByText("Active task · First task")).toBeTruthy();
  expect(drawer.getByText("First task · Second task")).toBeTruthy();
  expect(drawer.getByText("Waiting for First task")).toBeTruthy();
  expect(drawer.getByText("Paused")).toBeTruthy();
  expect(drawer.getByText("Third task")).toBeTruthy();
  expect(drawer.queryByText("Parent objective")).toBeNull();
  expect(callCore).toHaveBeenCalledTimes(1);
  expect(callCore).toHaveBeenCalledWith("ops_scheduler_preview", expect.objectContaining({
    projectId: "project", adapterId: "codex-cli", concurrencyLimit: 3,
  }));
});

test("a refresh retries only the read and distinguishes unknown files from checked paths", async () => {
  const user = userEvent.setup();
  vi.mocked(callCore).mockClear().mockRejectedValueOnce(new Error("Database busy"))
    .mockResolvedValueOnce({ ...result, starts: [result.starts[0]] });
  const board = { ...state, cards: state.cards.map((card) => ({ ...card, expectedFiles: [] })) };
  render(<ExecutionPreview context={context} state={board} limit={3} enabled />);
  await user.click(screen.getByRole("button", { name: "Preview run" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Database busy");
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByText(/Files unknown for Active task, First task/)).toBeTruthy();
  expect(vi.mocked(callCore).mock.calls.map(([command]) => command)).toEqual(["ops_scheduler_preview", "ops_scheduler_preview"]);
});

test("edits paused pickup without launching and keeps unrelated dependency strengths", async () => {
  const user = userEvent.setup();
  const onLimitChange = vi.fn();
  const onUpdate = vi.fn();
  const onDependencies = vi.fn();
  const board = { ...state, cards: state.cards.map((card) => card.id !== "two" ? card : {
    ...card, dependencyIds: ["one", "other", "done"], dependencyKinds: { one: "soft" as const, other: "soft" as const },
  }) };
  vi.mocked(callCore).mockClear().mockResolvedValue(result);
  render(<ExecutionPreview context={context} state={board} limit={3} enabled={false}
    edits={{ maxLimit: 3, onLimitChange, onUpdate, onDependencies }} />);
  await user.click(screen.getByRole("button", { name: "Preview run" }));
  (await screen.findByRole("combobox", { name: "Concurrency limit" })).focus();
  await user.keyboard("{Enter}");
  expect(screen.queryByRole("option", { name: "4 at a time" })).toBeNull();
  await user.click(screen.getByRole("option", { name: "2 at a time" }));
  expect(onLimitChange).toHaveBeenCalledWith(2);
  (await screen.findByRole("combobox", { name: "Agent for First task" })).focus();
  await user.keyboard("{Enter}");
  await user.click(screen.getByRole("option", { name: "Codex" }));
  expect(onUpdate).toHaveBeenCalledWith(board.cards[1], { workerAdapterId: "codex-cli" });
  await user.click(screen.getByRole("button", { name: "Run Second task after First task" }));
  expect(onDependencies).toHaveBeenCalledWith(board.cards[2], ["one", "other", "done"], ["one", "done"]);
  expect(screen.queryByRole("button", { name: "Run First task after Second task" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Run First task after Active task" }));
  expect(onDependencies).toHaveBeenLastCalledWith(board.cards[1], ["active"], ["active"]);
  expect(callCore).toHaveBeenCalledTimes(1);
});

test("keeps recovery on its original adapter and prevents live queue edits", async () => {
  const user = userEvent.setup();
  const edits = { maxLimit: 3, onLimitChange: vi.fn(), onUpdate: vi.fn(), onDependencies: vi.fn() };
  const saved = { nodeId: "worker", sessionId: "session", adapterId: "codex-cli" };
  const board = { ...state, cards: state.cards.map((card) => card.id === "one" ? { ...card, workerCheckpoint: saved } : card) };
  vi.mocked(callCore).mockResolvedValue(result);
  const { rerender } = render(<ExecutionPreview context={context} state={board} limit={3} enabled={false} edits={edits} />);
  await user.click(screen.getByRole("button", { name: "Preview run" }));
  expect(await screen.findByText("Resume original session · Codex")).toBeTruthy();
  expect(screen.queryByRole("combobox", { name: "Agent for First task" })).toBeNull();
  rerender(<ExecutionPreview context={context} state={board} limit={3} enabled edits={edits} />);
  await screen.findByText("1 of 3 slots in use");
  expect(screen.queryByRole("combobox")).toBeNull();
  expect(screen.queryByRole("button", { name: /Run .* after/ })).toBeNull();
});
