import { beforeEach } from "vitest";
import { bufferText } from "../terminalFrame";
import type { PaneRuntime, TerminalFrame, TerminalRow } from "../types";
import { runtimesStore, setRuntimes } from "./runtimesStore";
import {
  clearTerminalFrames,
  currentTerminalScreen,
  isClearedTerminalScreen,
  publishTerminalFrame,
  resetTerminalFrames,
  subscribeTerminalFrames,
} from "./terminalFrames";

const row = (index: number, text: string): TerminalRow => ({
  index,
  runs: [{ column: 0, cellWidth: text.length, text, fg: "Foreground", bg: "Background", flags: 0, bold: false, italic: false, underline: false, inverse: false, dim: false }],
});

const frame = (overrides: Partial<TerminalFrame> = {}): TerminalFrame => ({
  sessionId: "session-one",
  rows: 3,
  cols: 8,
  cursor: { row: 0, col: 0, visible: true, shape: "block", blinking: false },
  viewportOffset: 0,
  scrollbackLineCount: 0,
  scrollbackLimit: 4000,
  ...overrides,
} as TerminalFrame);

const runtime = (nodeId: string): PaneRuntime => ({ nodeId, sessionId: `session-${nodeId}` } as PaneRuntime);

beforeEach(() => {
  resetTerminalFrames();
  runtimesStore.setState({ runtimes: {} });
});

// Frames are row deltas. When they travelled through React state, two frames in one
// render batch collapsed into the last one and the first delta's rows were lost.
test("applies every delta in order even when no surface is mounted", () => {
  publishTerminalFrame("pane", frame({ gridRows: [row(0, "one")] }));
  publishTerminalFrame("pane", frame({ dirtyRows: [row(1, "two")] }));
  publishTerminalFrame("pane", frame({ dirtyRows: [row(2, "three")] }));

  expect(bufferText(currentTerminalScreen("pane")?.buffer)).toBe("one\ntwo\nthree");
});

test("notifies only the pane that received the frame", () => {
  const seen: string[] = [];
  const unsubscribe = subscribeTerminalFrames("a", (screen) => seen.push(bufferText(screen.buffer)));
  publishTerminalFrame("a", frame({ gridRows: [row(0, "alpha")] }), 12);
  publishTerminalFrame("b", frame({ gridRows: [row(0, "beta")] }));
  expect(seen).toEqual(["alpha"]);
  expect(currentTerminalScreen("a")?.receivedAt).toBe(12);

  unsubscribe();
  publishTerminalFrame("a", frame({ dirtyRows: [row(1, "more")] }));
  expect(seen).toEqual(["alpha"]);
});

test("starts a fresh screen when the pane's session changes", () => {
  publishTerminalFrame("pane", frame({ gridRows: [row(0, "old"), row(1, "rows")] }));
  publishTerminalFrame("pane", frame({ sessionId: "session-two", dirtyRows: [row(0, "new")] }));
  expect(bufferText(currentTerminalScreen("pane")?.buffer)).toBe("new");
});

test("clearing a pane tells its surface the screen is gone", () => {
  const cleared: boolean[] = [];
  subscribeTerminalFrames("pane", (screen) => cleared.push(isClearedTerminalScreen(screen)));
  publishTerminalFrame("pane", frame({ gridRows: [row(0, "text")] }));
  clearTerminalFrames("pane");
  clearTerminalFrames("pane");
  expect(cleared).toEqual([false, true]);
  expect(currentTerminalScreen("pane")).toBeUndefined();
});

test("drops screens for panes whose runtime was removed", () => {
  setRuntimes({ a: runtime("a"), b: runtime("b") });
  publishTerminalFrame("a", frame({ gridRows: [row(0, "a")] }));
  publishTerminalFrame("b", frame({ gridRows: [row(0, "b")] }));

  setRuntimes((current) => ({ a: current.a }));
  expect(currentTerminalScreen("a")).toBeDefined();
  expect(currentTerminalScreen("b")).toBeUndefined();
});

test("a frame never writes to the runtime store", () => {
  setRuntimes({ a: runtime("a") });
  let notifications = 0;
  const unsubscribe = runtimesStore.subscribe(() => notifications++);
  publishTerminalFrame("a", frame({ gridRows: [row(0, "a")] }));
  publishTerminalFrame("a", frame({ dirtyRows: [row(1, "b")] }));
  unsubscribe();
  expect(notifications).toBe(0);
});
