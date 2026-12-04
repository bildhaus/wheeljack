import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { nextSearchIndex, searchViewportOffset, TerminalSearch } from "./TerminalSearch";
import { sendPaneCommand, subscribePaneCommands } from "./state/paneCommands";
import { publishTerminalFrame, resetTerminalFrames } from "./state/terminalFrames";
import type { TerminalFrame, TerminalSearchResult } from "./types";

const callCore = vi.hoisted(() => vi.fn());
vi.mock("./core", () => ({ callCore }));

const result: TerminalSearchResult = {
  sessionId: "session-one",
  truncated: false,
  scrollbackLineCount: 100,
  rows: 24,
  matches: [
    { line: 10, startCol: 0, endCol: 4 },
    { line: 60, startCol: 3, endCol: 7 },
    { line: 110, startCol: 1, endCol: 5 },
  ],
};

test("centres older matches and leaves on-screen matches at the live viewport", () => {
  expect(searchViewportOffset(110, 100, 24)).toBe(0);
  expect(searchViewportOffset(100, 100, 24)).toBe(0);
  expect(searchViewportOffset(60, 100, 24)).toBe(52);
  // The oldest lines cannot scroll past the top of the scrollback.
  expect(searchViewportOffset(2, 100, 24)).toBe(100);
});

test("steps through matches and wraps", () => {
  expect(nextSearchIndex(2, 3, -1)).toBe(1);
  expect(nextSearchIndex(0, 3, -1)).toBe(2);
  expect(nextSearchIndex(2, 3, 1)).toBe(0);
  expect(nextSearchIndex(0, 0, 1)).toBe(-1);
});

test("searches the session, starts at the newest match, and walks back with Enter", async () => {
  callCore.mockReset();
  callCore.mockResolvedValue(result);
  const onMatches = vi.fn();
  const onViewport = vi.fn();
  const onClose = vi.fn();
  render(<TerminalSearch frameKey="pane" sessionId="session-one" onMatches={onMatches} onViewport={onViewport} onClose={onClose} />);

  const input = screen.getByRole("textbox", { name: "Find in terminal" });
  expect(document.activeElement).toBe(input);
  fireEvent.change(input, { target: { value: "needle" } });

  await waitFor(() => expect(callCore).toHaveBeenCalledWith("terminal_search", { sessionId: "session-one", query: "needle" }));
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("3 of 3"));
  expect(onMatches).toHaveBeenLastCalledWith(result.matches, 2);
  expect(onViewport).toHaveBeenLastCalledWith(0);

  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByRole("status").textContent).toBe("2 of 3");
  expect(onMatches).toHaveBeenLastCalledWith(result.matches, 1);
  expect(onViewport).toHaveBeenLastCalledWith(52);

  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  expect(screen.getByRole("status").textContent).toBe("3 of 3");

  fireEvent.keyDown(input, { key: "Escape" });
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("reports no matches and an unavailable scrollback", async () => {
  callCore.mockReset();
  callCore.mockResolvedValueOnce({ ...result, matches: [] });
  const onMatches = vi.fn();
  const { unmount } = render(<TerminalSearch frameKey="pane" sessionId="session-one" onMatches={onMatches} onViewport={vi.fn()} onClose={vi.fn()} />);
  const input = screen.getByRole("textbox", { name: "Find in terminal" });
  fireEvent.change(input, { target: { value: "absent" } });
  // Pending is not "no matches": nothing is claimed until the core answers.
  expect(screen.getByRole("status").textContent).toBe("");
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("No matches"));

  callCore.mockRejectedValueOnce(new Error("unknown session: session-one"));
  fireEvent.change(input, { target: { value: "gone" } });
  await waitFor(() => expect(screen.getByRole("status").textContent).toContain("no longer available"));

  // Closing clears the marks it published.
  unmount();
  expect(onMatches).toHaveBeenLastCalledWith([], -1);
});

test("refreshes an open search after new output without moving the viewport or the active match", async () => {
  resetTerminalFrames();
  callCore.mockReset();
  callCore.mockResolvedValue(result);
  const onMatches = vi.fn();
  const onViewport = vi.fn();
  render(<TerminalSearch frameKey="pane" sessionId="session-one" onMatches={onMatches} onViewport={onViewport} onClose={vi.fn()} />);
  const input = screen.getByRole("textbox", { name: "Find in terminal" });

  // No search is open yet, so output alone must not query the core.
  act(() => publishTerminalFrame("pane", { sessionId: "session-one", rows: 24, cols: 80 } as TerminalFrame));
  await new Promise((resolve) => window.setTimeout(resolve, 450));
  expect(callCore).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "needle" } });
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("3 of 3"));
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByRole("status").textContent).toBe("2 of 3");
  const viewportCalls = onViewport.mock.calls.length;

  // Output arrives: one more match, and every line shifted.
  const shifted = {
    ...result,
    matches: [...result.matches.map((match) => ({ ...match, line: match.line + 1 })), { line: 120, startCol: 0, endCol: 5 }],
  };
  callCore.mockResolvedValue(shifted);
  act(() => {
    publishTerminalFrame("pane", { sessionId: "session-one", rows: 24, cols: 80 } as TerminalFrame);
    publishTerminalFrame("pane", { sessionId: "session-one", rows: 24, cols: 80 } as TerminalFrame);
  });
  await waitFor(() => expect(screen.getByRole("status").textContent).toBe("2 of 4"));
  expect(callCore).toHaveBeenCalledTimes(2);
  expect(onMatches).toHaveBeenLastCalledWith(shifted.matches, 1);
  expect(onViewport.mock.calls.length).toBe(viewportCalls);
});

test("pane commands reach only a mounted pane", () => {
  expect(sendPaneCommand("pane", "terminal.find")).toBe(false);
  const seen: string[] = [];
  const unsubscribe = subscribePaneCommands("pane", (command) => seen.push(command));
  act(() => {
    expect(sendPaneCommand("pane", "terminal.find")).toBe(true);
    expect(sendPaneCommand("other", "terminal.find")).toBe(false);
  });
  unsubscribe();
  expect(sendPaneCommand("pane", "terminal.find")).toBe(false);
  expect(seen).toEqual(["terminal.find"]);
});
