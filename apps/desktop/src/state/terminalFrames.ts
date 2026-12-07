import { applyTerminalFrame, type TerminalBuffer } from "../terminalFrame";
import type { TerminalFrame } from "../types";
import { runtimesStore } from "./runtimesStore";

/**
 * Terminal frames are the hottest stream in the shell: the core emits up to one
 * per session every 17 ms. They deliberately bypass `runtimesStore` and React
 * state. Writing them into the runtime map re-rendered the whole shell for every
 * frame, and because frames are row deltas, any frame React batched away left
 * stale rows on screen.
 *
 * Each pane's accumulated screen lives here instead. Every frame is applied in
 * arrival order, so a surface that mounts later (canvas switch, chat/terminal
 * toggle) still reads a complete screen rather than the last delta.
 */
export interface TerminalScreen {
  buffer: TerminalBuffer;
  /** `performance.now()` when the newest frame reached the WebView. */
  receivedAt: number;
}

export type TerminalFrameListener = (screen: TerminalScreen, frame: TerminalFrame) => void;

const screens = new Map<string, TerminalScreen>();
const listeners = new Map<string, Set<TerminalFrameListener>>();

/** Apply one frame to the pane's screen and notify its mounted surface. */
export function publishTerminalFrame(
  nodeId: string,
  frame: TerminalFrame,
  receivedAt: number = performance.now(),
): void {
  const screen: TerminalScreen = {
    buffer: applyTerminalFrame(screens.get(nodeId)?.buffer, frame),
    receivedAt,
  };
  screens.set(nodeId, screen);
  const subscribers = listeners.get(nodeId);
  if (!subscribers) return;
  for (const listener of subscribers) listener(screen, frame);
}

/** Synchronous read of a pane's accumulated screen. */
export function currentTerminalScreen(nodeId: string): TerminalScreen | undefined {
  return screens.get(nodeId);
}

/** Forget a pane's screen, e.g. when its attached terminal detaches. */
export function clearTerminalFrames(nodeId: string): void {
  if (!screens.delete(nodeId)) return;
  const subscribers = listeners.get(nodeId);
  if (!subscribers) return;
  for (const listener of subscribers) listener(emptyScreen, emptyFrame);
}

export function subscribeTerminalFrames(
  nodeId: string,
  listener: TerminalFrameListener,
): () => void {
  let subscribers = listeners.get(nodeId);
  if (!subscribers) {
    subscribers = new Set();
    listeners.set(nodeId, subscribers);
  }
  subscribers.add(listener);
  return () => {
    const current = listeners.get(nodeId);
    if (!current) return;
    current.delete(listener);
    if (current.size === 0) listeners.delete(nodeId);
  };
}

/** Test seam: drop every screen and listener. */
export function resetTerminalFrames(): void {
  screens.clear();
  listeners.clear();
}

const emptyFrame = { sessionId: "", rows: 0, cols: 0 } as TerminalFrame;
const emptyScreen: TerminalScreen = {
  buffer: { sessionId: "", rows: new Map(), frame: emptyFrame },
  receivedAt: 0,
};

/** True for the placeholder delivered when a pane's screen is cleared. */
export function isClearedTerminalScreen(screen: TerminalScreen): boolean {
  return screen === emptyScreen;
}

// Screens are keyed by pane. Drop the ones whose runtime is gone so a closed pane
// does not pin its last screen for the lifetime of the WebView.
runtimesStore.subscribe((state, previous) => {
  if (state.runtimes === previous.runtimes || screens.size === 0) return;
  for (const nodeId of screens.keys()) {
    if (!(nodeId in state.runtimes)) screens.delete(nodeId);
  }
});
