import { StrictMode } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import { TerminalSurface } from "./TerminalSurface";
import { publishTerminalFrame, resetTerminalFrames } from "./state/terminalFrames";
import type { TerminalFrame } from "./types";

function frame(overrides: Partial<TerminalFrame>): TerminalFrame {
  return {
    sessionId: "session",
    rows: 24,
    cols: 80,
    cursor: { row: 0, col: 0, visible: true, shape: "block", blinking: false },
    altScreen: false,
    mouseReporting: false,
    sgrMouse: false,
    mouseDrag: false,
    mouseMotion: false,
    // The emulator's default: on in every session, shell or not.
    alternateScroll: true,
    applicationCursor: false,
    applicationKeypad: false,
    bracketedPaste: false,
    focusEvents: false,
    insertMode: false,
    lineWrap: true,
    originMode: false,
    kittyKeyboard: false,
    viewportOffset: 0,
    scrollbackLineCount: 4000,
    scrollbackLimit: 4000,
    gridRows: [{ index: 0, runs: [] }],
    dirtyRows: [],
    ...overrides,
  } as TerminalFrame;
}

async function wheelUp(initial: TerminalFrame) {
  resetTerminalFrames();
  publishTerminalFrame("pane", initial);
  const onViewport = vi.fn();
  const onWrite = vi.fn();
  const { container } = render(
    <StrictMode>
      <TerminalSurface active frameKey="pane" fallbackText="" onWrite={onWrite} onResize={() => {}} onViewport={onViewport} onPaint={() => {}} onResizePaint={() => {}} />
    </StrictMode>,
  );
  const host = container.querySelector(".terminal");
  if (!host) throw new Error("terminal host missing");
  for (let index = 0; index < 5; index++) fireEvent.wheel(host, { deltaY: -40, deltaMode: 0 });
  // The viewport request is sent on the next animation frame.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
  return { onViewport, onWrite };
}

test("the wheel scrolls a shell's scrollback even though alternate scroll is on by default", async () => {
  const { onViewport, onWrite } = await wheelUp(frame({}));
  expect(onViewport).toHaveBeenCalled();
  expect(onViewport.mock.calls.at(-1)?.[0]).toBeGreaterThan(0);
  expect(onWrite).not.toHaveBeenCalled();
});

test("the wheel becomes arrow keys on the alternate screen", async () => {
  const { onViewport, onWrite } = await wheelUp(frame({ altScreen: true }));
  expect(onViewport).not.toHaveBeenCalled();
  expect(onWrite).toHaveBeenCalled();
  expect(String(onWrite.mock.calls[0][0])).toContain("\u001b[A");
});
