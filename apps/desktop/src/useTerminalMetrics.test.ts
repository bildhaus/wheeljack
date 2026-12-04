import { act, renderHook } from "@testing-library/react";
import { percentile, useTerminalMetrics } from "./useTerminalMetrics";
import type { PaneRuntime } from "./types";

const runtime = { sessionId: "agent-session", terminalSessionId: "terminal-session" } as PaneRuntime;

test("percentile reads the requested rank and is undefined without samples", () => {
  expect(percentile([], 0.95)).toBeUndefined();
  expect(percentile([5, 1, 3], 0.5)).toBe(3);
  expect(percentile([5, 1, 3], 0.95)).toBe(5);
});

test("counts events and sequence gaps whether or not diagnostics are enabled", () => {
  const { result } = renderHook(() => useTerminalMetrics(false));
  act(() => {
    result.current.recordEvent(1);
    result.current.recordEvent(2);
    result.current.recordEvent(5);
    result.current.recordProtocolUpdate();
    result.current.refresh();
  });
  expect(result.current.summary).toMatchObject({ events: 3, gaps: 1, protocolUpdates: 1 });
});

test("collects no paint or input samples while diagnostics are disabled", () => {
  const { result } = renderHook(() => useTerminalMetrics(false));
  act(() => {
    result.current.recordInputSent("terminal-session");
    result.current.recordPaint(runtime, 4);
    result.current.recordResizePaint(4);
    result.current.recordCoreFrameBuild(4);
    result.current.refresh();
  });
  expect(result.current.summary).toMatchObject({ frameSamples: 0, inputSamples: 0, resizeSamples: 0 });
  expect(result.current.summary.coreP95).toBeUndefined();
});

test("pairs input with the next paint of the pane's terminal session and resets", () => {
  const { result } = renderHook(() => useTerminalMetrics(true));
  act(() => {
    result.current.recordInputSent("terminal-session");
    result.current.recordPaint(runtime, 4);
    // Only the first paint after the input is a round trip.
    result.current.recordPaint(runtime, 6);
    result.current.recordResizePaint(8);
  });
  expect(result.current.summary).toMatchObject({ frameSamples: 2, inputSamples: 1, resizeSamples: 1 });
  expect(result.current.summary.framePaintP95).toBe(6);

  act(() => result.current.reset());
  expect(result.current.summary).toMatchObject({ events: 0, frameSamples: 0, inputSamples: 0, resizeSamples: 0 });
  // A reset forgets the last sequence, so the next event is not a gap.
  act(() => {
    result.current.recordEvent(40);
    result.current.refresh();
  });
  expect(result.current.summary.gaps).toBe(0);
});
