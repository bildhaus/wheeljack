import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { vi } from "vitest";
import { UtilityPanelSurface } from "./ParitySurfaces";
import type { PaneRuntime } from "./types";

function inbox(): ComponentProps<typeof UtilityPanelSurface> {
  const runtime: PaneRuntime = {
    nodeId: "node", adapterId: "codex-cli", sessionId: "session", historySessionId: "session",
    structured: true, status: "needs_input", transcript: "", structuredLines: [],
    messages: [{ id: "q", interactionId: "first", role: "system", kind: "question", text: "Which branch?" }],
  };
  return {
    open: true, compact: false, tab: "inbox", historyPage: "activity", width: 360, runtimes: [runtime],
    attention: [{
      id: "ops:task", sources: ["runtime"], title: "Build", detail: "", status: "needs_input",
      target: { kind: "ops", cardId: "task" }, runtimeNodeId: "node", activityIds: [], waitingTasks: ["Publish"],
    }],
    activity: [], sessions: [], sessionSearchResults: [], sessionSearchBusy: false,
    opsState: { version: 2, columns: [], cards: [], prd: "", tdd: "", eventCursors: {} },
    onOpenChange: vi.fn(), onTab: vi.fn(), onHistoryPage: vi.fn(), onWidth: vi.fn(), onOpenAttention: vi.fn(),
    onOpenActivity: vi.fn(), onOpenSession: vi.fn(), onSearchSessions: vi.fn(), onQueryRuntime: vi.fn(),
    onResumeRuntime: vi.fn(), onReviewTranscript: vi.fn(), onRespondRuntime: vi.fn(), onAcknowledgeAttention: vi.fn(),
    onAcknowledgeAll: vi.fn(), onRefreshGit: vi.fn(), onOpenTaskLane: vi.fn(), onResolveTaskLane: vi.fn(),
    onClearActivity: vi.fn(), onClearTranscripts: vi.fn(),
  };
}

test("answers in place and scopes drafts to one interaction, preserving failed replies", async () => {
  const user = userEvent.setup();
  const props = inbox();
  const runtime = props.runtimes[0];
  const { rerender } = render(<UtilityPanelSurface {...props} />);
  const answer = () => screen.getByRole("textbox", { name: "Answer the agent question" }) as HTMLTextAreaElement;
  expect(screen.getByText("Waiting on this task · Publish")).toBeTruthy();
  expect(document.activeElement).not.toBe(answer());
  expect((screen.getByRole("button", { name: "Send answer" }) as HTMLButtonElement).disabled).toBe(true);
  await user.type(answer(), " dev {Enter}");
  expect(props.onRespondRuntime).toHaveBeenCalledWith(runtime, true, "dev");
  expect(props.onOpenAttention).not.toHaveBeenCalled();
  const question = runtime.messages[0];
  rerender(<UtilityPanelSurface {...props} runtimes={[{ ...runtime, messages: [{ ...question, interactionState: "submitting" }] }]} />);
  expect(answer().disabled).toBe(true);
  rerender(<UtilityPanelSurface {...props} />);
  expect(answer().value).toBe(" dev ");
  const next = { ...runtime, messages: [{ ...question, interactionId: "second", choices: [{ id: "main", label: "Main branch" }] }] };
  rerender(<UtilityPanelSurface {...props} runtimes={[next]} />);
  expect(answer().value).toBe("");
  await user.click(screen.getByRole("button", { name: "Main branch" }));
  expect(props.onRespondRuntime).toHaveBeenLastCalledWith(next, true, "main");
});

test("opens a stalled queue separately from an agent question without resending", async () => {
  const user = userEvent.setup();
  const props = inbox();
  props.attention.push({
    id: "queue:session", sources: ["queue"], title: "Build", detail: "Delivery unconfirmed for prompt #1",
    status: "needs_input", target: { kind: "pane", nodeId: "node", sessionId: "session" },
    runtimeNodeId: "node", activityIds: [],
  });
  render(<UtilityPanelSurface {...props} />);
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  await user.click(screen.getByRole("button", { name: "Review queue" }));
  expect(props.onOpenAttention).toHaveBeenCalledWith(props.attention[1]);
  expect(props.onRespondRuntime).not.toHaveBeenCalled();
});
