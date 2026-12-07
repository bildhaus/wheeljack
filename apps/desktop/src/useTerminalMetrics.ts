import { useCallback, useMemo, useRef, useState } from "react";
import type { PaneRuntime } from "./types";

/**
 * Event, paint, and round-trip samples for the diagnostics footer and the smoke
 * harness. Samples live in refs and the summary is recomputed on a throttle, so
 * measuring a paint does not itself cause a render for every frame.
 *
 * Paint and input samples are only collected when `enabled`: in a normal session
 * nothing reads them, and recording them re-rendered the shell per keystroke echo.
 */
interface GateMetrics {
  events: number;
  protocolUpdates: number;
  sequenceGaps: number;
  framePaints: number[];
  inputPaints: number[];
  resizePaints: number[];
  coreFrameBuilds: number[];
  startedAt: number;
}

const freshMetrics = (): GateMetrics => ({
  events: 0,
  protocolUpdates: 0,
  sequenceGaps: 0,
  framePaints: [],
  inputPaints: [],
  resizePaints: [],
  coreFrameBuilds: [],
  startedAt: performance.now(),
});

const MAX_METRIC_SAMPLES = 4000;
/** How many events or paints pass between summary refreshes. */
const REFRESH_EVERY = 30;

/** Samples are a sliding window; an unbounded array leaks for the session's lifetime. */
function pushMetricSample(samples: number[], value: number) {
  samples.push(value);
  if (samples.length > MAX_METRIC_SAMPLES) samples.splice(0, samples.length - MAX_METRIC_SAMPLES / 2);
}

export function percentile(values: number[], amount: number): number | undefined {
  if (!values.length) return undefined;
  const ordered = [...values].sort((left, right) => left - right);
  return ordered[Math.min(ordered.length - 1, Math.floor(ordered.length * amount))];
}

export function useTerminalMetrics(enabled: boolean) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const [version, setVersion] = useState(0);
  const metricsRef = useRef(freshMetrics());
  const sequenceRef = useRef<number | undefined>(undefined);
  const inputSentAtRef = useRef<Record<string, number>>({});
  const paintCountRef = useRef(0);

  /** Counts one core event and notes a gap in the envelope sequence. */
  const recordEvent = useCallback((sequence: number) => {
    const metrics = metricsRef.current;
    metrics.events++;
    if (sequenceRef.current !== undefined && sequence !== sequenceRef.current + 1) metrics.sequenceGaps++;
    sequenceRef.current = sequence;
    if (metrics.events === 1 || metrics.events % REFRESH_EVERY === 0) setVersion((value) => value + 1);
  }, []);

  const recordProtocolUpdate = useCallback(() => {
    metricsRef.current.protocolUpdates++;
  }, []);

  const recordCoreFrameBuild = useCallback((milliseconds: number) => {
    if (enabledRef.current) pushMetricSample(metricsRef.current.coreFrameBuilds, milliseconds);
  }, []);

  /** Marks when input was sent to a session, so its next paint is a round-trip sample. */
  const recordInputSent = useCallback((sessionId: string) => {
    if (enabledRef.current) inputSentAtRef.current[sessionId] = performance.now();
  }, []);

  const recordPaint = useCallback((runtime: PaneRuntime, milliseconds: number) => {
    if (!enabledRef.current) return;
    const metrics = metricsRef.current;
    const now = performance.now();
    let measuredRoundTrip = false;
    pushMetricSample(metrics.framePaints, milliseconds);
    const inputKey = runtime.terminalSessionId ?? runtime.sessionId;
    const inputSentAt = inputSentAtRef.current[inputKey];
    if (inputSentAt !== undefined) {
      pushMetricSample(metrics.inputPaints, now - inputSentAt);
      delete inputSentAtRef.current[inputKey];
      measuredRoundTrip = true;
    }
    paintCountRef.current++;
    if (measuredRoundTrip || paintCountRef.current === 1 || paintCountRef.current % REFRESH_EVERY === 0) {
      setVersion((value) => value + 1);
    }
  }, []);

  const recordResizePaint = useCallback((milliseconds: number) => {
    if (!enabledRef.current) return;
    const samples = metricsRef.current.resizePaints;
    pushMetricSample(samples, milliseconds);
    if (samples.length === 1 || samples.length % REFRESH_EVERY === 0) setVersion((value) => value + 1);
  }, []);

  /** Recomputes the summary now rather than at the next throttled refresh. */
  const refresh = useCallback(() => setVersion((value) => value + 1), []);

  const reset = useCallback(() => {
    metricsRef.current = freshMetrics();
    paintCountRef.current = 0;
    inputSentAtRef.current = {};
    sequenceRef.current = undefined;
    setVersion((value) => value + 1);
  }, []);

  const summary = useMemo(() => {
    void version;
    const metrics = metricsRef.current;
    return {
      startedAt: metrics.startedAt,
      events: metrics.events,
      protocolUpdates: metrics.protocolUpdates,
      gaps: metrics.sequenceGaps,
      inputPaintP95: percentile(metrics.inputPaints, 0.95),
      resizePaintP95: percentile(metrics.resizePaints, 0.95),
      framePaintP95: percentile(metrics.framePaints, 0.95),
      coreP95: percentile(metrics.coreFrameBuilds, 0.95),
      inputSamples: metrics.inputPaints.length,
      resizeSamples: metrics.resizePaints.length,
      frameSamples: metrics.framePaints.length,
      elapsed: (performance.now() - metrics.startedAt) / 1000,
    };
  }, [version]);

  return {
    summary,
    recordEvent,
    recordProtocolUpdate,
    recordCoreFrameBuild,
    recordInputSent,
    recordPaint,
    recordResizePaint,
    refresh,
    reset,
  };
}
