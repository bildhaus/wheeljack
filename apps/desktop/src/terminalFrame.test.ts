import {
  applyTerminalFrame,
  bufferText,
  createTerminalPalette,
  keyData,
  lineRangeAt,
  pasteData,
  selectedText,
  textCellWidth,
  urlAt,
  wordRangeAt,
} from "./terminalFrame";
import { isTerminalPasteShortcut, screenSelection, shouldAnimateTerminalCursor, terminalContextMenuAllowed, terminalRowVisible, wheelLines } from "./TerminalSurface";
import type { TerminalFrame, TerminalRow } from "./types";

const textRow = (index: number, text: string, cellWidth = text.length): TerminalRow => ({
  index,
  runs: [{ column: 0, cellWidth, text, fg: "Foreground", bg: "Background", flags: 0, bold: false, italic: false, underline: false, inverse: false, dim: false }],
});

const frame = (overrides: Partial<TerminalFrame> = {}): TerminalFrame => ({
  sessionId: "session-one",
  rows: 2,
  cols: 8,
  cursor: { row: 0, col: 0, visible: true, shape: "block", blinking: false },
  altScreen: false,
  mouseReporting: false,
  sgrMouse: false,
  mouseDrag: false,
  mouseMotion: false,
  alternateScroll: false,
  applicationCursor: false,
  applicationKeypad: false,
  bracketedPaste: false,
  focusEvents: false,
  insertMode: false,
  lineWrap: true,
  originMode: false,
  kittyKeyboard: false,
  viewportOffset: 0,
  scrollbackLineCount: 0,
  scrollbackLimit: 4000,
  ...overrides,
});

test("animates a blinking cursor only in the active visible terminal", () => {
  expect(shouldAnimateTerminalCursor(true, true, false, true)).toBe(true);
  expect(shouldAnimateTerminalCursor(false, true, false, true)).toBe(false);
  expect(shouldAnimateTerminalCursor(true, true, false, false)).toBe(false);
  expect(shouldAnimateTerminalCursor(true, true, true, true)).toBe(false);
  expect(shouldAnimateTerminalCursor(true, false, false, true)).toBe(false);
});

test("applies full frames then dirty rows", () => {
  const full = applyTerminalFrame(undefined, frame({
    gridRows: [{ index: 0, runs: [{ column: 0, cellWidth: 5, text: "hello", fg: "Foreground", bg: "Background", flags: 0, bold: false, italic: false, underline: false, inverse: false, dim: false }] }],
  }));
  const delta = applyTerminalFrame(full, frame({
    dirtyRows: [{ index: 1, runs: [{ column: 0, cellWidth: 5, text: "world", fg: "Foreground", bg: "Background", flags: 0, bold: false, italic: false, underline: false, inverse: false, dim: false }] }],
  }));
  expect(bufferText(delta)).toBe("hello\nworld");
});

test("encodes application cursor, control, and bracketed paste input", () => {
  expect(keyData("ArrowUp", { shift: false, alt: false, ctrl: false }, true)).toBe("\u001bOA");
  expect(keyData("c", { shift: false, alt: false, ctrl: true }, false)).toBe("\u0003");
  expect(pasteData("one\ntwo", true)).toBe("\u001b[200~one\rtwo\u001b[201~");
});

test("leaves platform paste shortcuts to the textarea clipboard event", () => {
  expect(isTerminalPasteShortcut("v", true, false, false)).toBe(true);
  expect(isTerminalPasteShortcut("V", false, true, false)).toBe(true);
  expect(isTerminalPasteShortcut("v", true, false, true)).toBe(false);
});

test("preserves wide and combining graphemes in selection", () => {
  const buffer = applyTerminalFrame(undefined, frame({
    rows: 1,
    cols: 4,
    gridRows: [{ index: 0, runs: [
      { column: 0, cellWidth: 3, text: "界e\u0301", fg: "Foreground", bg: "Background", flags: 0, bold: false, italic: false, underline: false, inverse: false, dim: false },
      { column: 3, cellWidth: 1, text: "!", fg: "Foreground", bg: "Background", flags: 0, bold: false, italic: false, underline: false, inverse: false, dim: false },
    ] }],
  }));
  expect(selectedText(buffer, { row: 0, col: 0 }, { row: 0, col: 3 })).toBe("界e\u0301!");
  expect(textCellWidth("界")).toBe(2);
  expect(textCellWidth("e\u0301")).toBe(1);
});

test("encodes function keys, keypad, and punctuation controls", () => {
  expect(keyData("F5", { shift: false, alt: false, ctrl: false }, false)).toBe("\u001b[15~");
  expect(keyData("1", { shift: false, alt: false, ctrl: false }, false, true, "Numpad1")).toBe("\u001bOq");
  expect(keyData("[", { shift: false, alt: false, ctrl: true }, false)).toBe("\u001b");
});

test("reserves unmodified right-click for mouse-aware terminal apps", () => {
  expect(terminalContextMenuAllowed(false, false)).toBe(true);
  expect(terminalContextMenuAllowed(true, false)).toBe(false);
  expect(terminalContextMenuAllowed(true, true)).toBe(true);
});

test("skips terminal rows outside the visible canvas", () => {
  expect(terminalRowVisible(0, 100, 18)).toBe(true);
  expect(terminalRowVisible(5, 100, 18)).toBe(false);
});

test("turns trackpad pixel deltas into whole lines and carries the remainder", () => {
  // A trackpad gesture is many small events; none of them alone is a line.
  let remainder = 0;
  let scrolled = 0;
  for (let index = 0; index < 9; index++) {
    const step = wheelLines(4, 0, 18, 24, remainder);
    remainder = step.remainder;
    scrolled += step.lines;
  }
  expect(scrolled).toBe(2);
  expect(wheelLines(-100, 0, 18, 24, 0).lines).toBe(-5);
  expect(wheelLines(3, 1, 18, 24, 0)).toEqual({ lines: 3, remainder: 0 });
  expect(wheelLines(1, 2, 18, 24, 0).lines).toBe(12);
  // One flung event cannot scroll further than the per-event cap.
  expect(wheelLines(5000, 0, 18, 24, 0)).toEqual({ lines: 12, remainder: 0 });
});

test("selects the word or line under the pointer", () => {
  const buffer = applyTerminalFrame(undefined, frame({
    cols: 40,
    gridRows: [textRow(0, "cd ~/src/wheel-jack && ls")],
  }));
  expect(wordRangeAt(buffer, { row: 0, col: 6 })).toEqual({ start: { row: 0, col: 3 }, end: { row: 0, col: 18 } });
  expect(wordRangeAt(buffer, { row: 0, col: 2 })).toEqual({ start: { row: 0, col: 2 }, end: { row: 0, col: 2 } });
  expect(lineRangeAt(buffer, { row: 0, col: 6 })).toEqual({ start: { row: 0, col: 0 }, end: { row: 0, col: 39 } });
});

test("finds the URL under a cell and ignores trailing punctuation", () => {
  const buffer = applyTerminalFrame(undefined, frame({
    cols: 60,
    gridRows: [textRow(0, "see https://example.com/a?b=1, then (http://localhost:3000).")],
  }));
  expect(urlAt(buffer, { row: 0, col: 4 })).toBe("https://example.com/a?b=1");
  expect(urlAt(buffer, { row: 0, col: 28 })).toBe("https://example.com/a?b=1");
  expect(urlAt(buffer, { row: 0, col: 29 })).toBeUndefined();
  expect(urlAt(buffer, { row: 0, col: 40 })).toBe("http://localhost:3000");
  expect(urlAt(buffer, { row: 0, col: 0 })).toBeUndefined();
});

test("maps URL columns across wide characters", () => {
  // "界" occupies two cells, so the URL starts one column later than its string index.
  const buffer = applyTerminalFrame(undefined, frame({
    cols: 40,
    gridRows: [textRow(0, "界 https://example.com", 22)],
  }));
  expect(urlAt(buffer, { row: 0, col: 2 })).toBeUndefined();
  expect(urlAt(buffer, { row: 0, col: 3 })).toBe("https://example.com");
});

test("keeps a selection attached to its scrollback lines", () => {
  const selection = { anchor: { row: 10, col: 2 }, end: { row: 11, col: 5 } };
  // Selected at the bottom of a 4-row screen with 8 lines of scrollback.
  expect(screenSelection(selection, frame({ rows: 4, cols: 20, scrollbackLineCount: 8 }))).toEqual({
    first: { row: 2, col: 2 },
    second: { row: 3, col: 5 },
  });
  // Two more lines of output: the same text is now two rows higher.
  expect(screenSelection(selection, frame({ rows: 4, cols: 20, scrollbackLineCount: 10 }))).toEqual({
    first: { row: 0, col: 2 },
    second: { row: 1, col: 5 },
  });
  // Partly scrolled off the top: clamp to the visible part.
  expect(screenSelection(selection, frame({ rows: 4, cols: 20, scrollbackLineCount: 11 }))).toEqual({
    first: { row: 0, col: 0 },
    second: { row: 0, col: 5 },
  });
  expect(screenSelection(selection, frame({ rows: 4, cols: 20, scrollbackLineCount: 20 }))).toBeUndefined();
  // Scrolling the viewport back brings it into view again.
  expect(screenSelection(selection, frame({ rows: 4, cols: 20, scrollbackLineCount: 20, viewportOffset: 10 }))).toEqual({
    first: { row: 0, col: 2 },
    second: { row: 1, col: 5 },
  });
  // A reversed drag is normalised.
  expect(screenSelection({ anchor: selection.end, end: selection.anchor }, frame({ rows: 4, cols: 20, scrollbackLineCount: 8 }))?.first).toEqual({ row: 2, col: 2 });
});

test("a palette resolves each theme variable once", () => {
  document.documentElement.style.setProperty("--terminal-ansi-1", "#aa0000");
  const palette = createTerminalPalette();
  expect(palette.color("Named(Red)", false)).toBe("#aa0000");
  document.documentElement.style.setProperty("--terminal-ansi-1", "#00aa00");
  // Still the first answer: the painter builds a new palette when the theme changes.
  expect(palette.color("Named(Red)", false)).toBe("#aa0000");
  expect(createTerminalPalette().color("Named(Red)", false)).toBe("#00aa00");
  expect(palette.color("Spec(Rgb { r: 1, g: 2, b: 3 })", true)).toBe("rgb(1 2 3)");
  expect(palette.color("Named(Background)", true)).toBeNull();
  document.documentElement.style.removeProperty("--terminal-ansi-1");
});
