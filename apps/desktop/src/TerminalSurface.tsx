import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type CompositionEvent,
  type FormEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type WheelEvent,
} from "react";
import {
  currentTerminalScreen,
  isClearedTerminalScreen,
  subscribeTerminalFrames,
  type TerminalScreen,
} from "./state/terminalFrames";
import {
  bufferText,
  createTerminalPalette,
  graphemes,
  keyData,
  lineRangeAt,
  pasteData,
  selectedText,
  textCellWidth,
  urlAt,
  wordRangeAt,
  type Cell,
  type TerminalBuffer,
  type TerminalPalette,
} from "./terminalFrame";
import type { TerminalFrame, TerminalRun, TerminalSearchMatch } from "./types";

interface Props {
  active: boolean;
  /** Pane id whose screen this surface paints; see `state/terminalFrames`. */
  frameKey: string;
  fallbackText: string;
  onWrite: (data: string | Uint8Array) => void;
  onResize: (rows: number, cols: number) => void;
  onViewport: (displayOffset: number) => void;
  onPaint: (milliseconds: number) => void;
  onResizePaint: (milliseconds: number) => void;
  onContextMenuSelection?: (text: string) => void;
  onOpenLink?: (url: string) => void;
  /** Search matches to mark, addressed by absolute scrollback line. */
  highlights?: TerminalSearchMatch[];
  activeHighlight?: number;
}

const padding = 10;
const defaultLineHeight = 18;
/** The screen-reader mirror and DOM diagnostics trail output; they are not per-frame work. */
const mirrorIntervalMs = 120;
/** Releases the paint gate when the window is occluded and animation frames stop. */
const paintGateFallbackMs = 100;
const maxWheelLinesPerEvent = 12;
const simpleRun = /^[\x20-\x7e]*$/;

interface PaintStyle {
  key: string;
  fontSize: number;
  lineHeight: number;
  fontFamily: string;
  font: string;
  cellWidth: number;
  terminal: string;
  muted: string;
  cursor: string;
  selection: string;
  searchMatch: string;
  searchActive: string;
  foreground: string;
  reducedMotion: boolean;
  palette: TerminalPalette;
}

/** Selection rows are absolute scrollback lines so a selection follows its text. */
interface Selection {
  anchor: Cell;
  end: Cell;
}

interface PaintedCursor {
  row: number;
  col: number;
  shape: string;
}

export function shouldAnimateTerminalCursor(
  active: boolean,
  blinking: boolean,
  reducedMotion: boolean,
  visible: boolean,
): boolean {
  return active && blinking && !reducedMotion && visible;
}

/**
 * Converts a wheel event into whole terminal lines, carrying the fractional
 * remainder. Trackpads emit many small pixel deltas per gesture; treating each as
 * a full notch scrolled several lines per event.
 */
export function wheelLines(
  deltaY: number,
  deltaMode: number,
  lineHeight: number,
  pageRows: number,
  remainder: number,
): { lines: number; remainder: number } {
  const unit = deltaMode === 1 ? 1 : deltaMode === 2 ? Math.max(1, pageRows) : 1 / Math.max(1, lineHeight);
  const total = remainder + deltaY * unit;
  const whole = total < 0 ? Math.ceil(total) : Math.floor(total);
  const lines = Math.max(-maxWheelLinesPerEvent, Math.min(maxWheelLinesPerEvent, whole));
  // Dropping the excess beyond the cap keeps a flung gesture from scrolling long after it ends.
  return { lines, remainder: lines === whole ? total - whole : 0 };
}

export function TerminalSurface({
  active,
  frameKey,
  fallbackText,
  onWrite,
  onResize,
  onViewport,
  onPaint,
  onResizePaint,
  onContextMenuSelection,
  onOpenLink,
  highlights,
  activeHighlight = -1,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const mirrorRef = useRef<HTMLPreElement>(null);
  const screenRef = useRef<TerminalScreen | undefined>(undefined);
  const metricsRef = useRef({ cellWidth: 8, lineHeight: defaultLineHeight, rows: 24, cols: 80 });
  const selectionRef = useRef<Selection | undefined>(undefined);
  const mouseButtonRef = useRef(-1);
  const composingRef = useRef(false);
  const resizeTimerRef = useRef<number | undefined>(undefined);
  const resizeFrameRef = useRef<number | undefined>(undefined);
  const recordedFrameRef = useRef<number | undefined>(undefined);
  const paintStyleRef = useRef<PaintStyle | undefined>(undefined);
  const dirtyRowsRef = useRef(new Set<number>());
  const fullPaintRef = useRef(true);
  const paintedCursorRef = useRef<PaintedCursor | undefined>(undefined);
  const paintGateRef = useRef<{ frame?: number; timer?: number; pending: boolean } | undefined>(undefined);
  const mirrorTimerRef = useRef<number | undefined>(undefined);
  const wheelRemainderRef = useRef(0);
  const viewportTargetRef = useRef<{ offset: number; at: number } | undefined>(undefined);
  const viewportFrameRef = useRef<number | undefined>(undefined);
  const highlightsRef = useRef<Map<number, Array<{ from: number; to: number; active: boolean }>>>(new Map());
  const activeRef = useRef(active);
  const fallbackTextRef = useRef(fallbackText);
  const onPaintRef = useRef(onPaint);
  const onResizeRef = useRef(onResize);
  const onResizePaintRef = useRef(onResizePaint);
  const onViewportRef = useRef(onViewport);
  activeRef.current = active;
  fallbackTextRef.current = fallbackText;
  onPaintRef.current = onPaint;
  onResizeRef.current = onResize;
  onResizePaintRef.current = onResizePaint;
  onViewportRef.current = onViewport;

  const buffer = (): TerminalBuffer | undefined => screenRef.current?.buffer;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    if (!canvas || !host) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, host.clientWidth);
    const height = Math.max(1, host.clientHeight);
    let full = fullPaintRef.current;
    if (canvas.width !== Math.floor(width * ratio) || canvas.height !== Math.floor(height * ratio)) {
      canvas.width = Math.floor(width * ratio);
      canvas.height = Math.floor(height * ratio);
      full = true;
    }
    const context = canvas.getContext("2d");
    if (!context) return;
    const root = document.documentElement;
    const styleKey = `${root.className}|${root.style.cssText}`;
    let paintStyle = paintStyleRef.current;
    if (!paintStyle || paintStyle.key !== styleKey) {
      const style = getComputedStyle(host);
      const palette = createTerminalPalette();
      const fontSize = Number.parseFloat(style.getPropertyValue("--wj-terminal-size")) || 13;
      const fontFamily = style.getPropertyValue("--wj-code-font").trim() || "monospace";
      const font = `${fontSize}px ${fontFamily}`;
      context.font = font;
      paintStyle = {
        key: styleKey,
        fontSize,
        lineHeight: Math.ceil(fontSize * 1.38),
        fontFamily,
        font,
        cellWidth: Math.max(7, context.measureText("M").width),
        terminal: palette.theme("--terminal", "#0b0d11"),
        muted: palette.theme("--muted-foreground", "#858b98"),
        cursor: palette.theme("--terminal-cursor", "#ff7a45"),
        selection: palette.theme("--terminal-selection", "rgb(91 141 239 / 35%)"),
        searchMatch: palette.theme("--terminal-search", "rgb(245 206 114 / 32%)"),
        searchActive: palette.theme("--terminal-search-active", "rgb(245 206 114 / 72%)"),
        foreground: "#d9dce4",
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        palette,
      };
      paintStyleRef.current = paintStyle;
      full = true;
    }
    fullPaintRef.current = false;
    const { lineHeight, cellWidth } = paintStyle;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.textBaseline = "top";
    metricsRef.current.cellWidth = cellWidth;
    metricsRef.current.lineHeight = lineHeight;

    const screen = screenRef.current;
    if (!screen) {
      dirtyRowsRef.current.clear();
      paintedCursorRef.current = undefined;
      context.fillStyle = paintStyle.terminal;
      context.fillRect(0, 0, width, height);
      context.font = paintStyle.font;
      context.fillStyle = paintStyle.muted;
      fallbackTextRef.current
        .split(/\r?\n/)
        .slice(-Math.floor((height - padding * 2) / lineHeight))
        .forEach((line, index) => context.fillText(line, padding, padding + index * lineHeight));
      return;
    }

    const { rows, frame } = screen.buffer;
    const cursor = visibleCursor(frame, activeRef.current, paintStyle.reducedMotion);
    const selection = screenSelection(selectionRef.current, frame);
    const lastColumn = Math.max(0, Math.floor((width - padding * 2) / cellWidth) - 1);
    const base = selectionBase(frame);
    const rowHighlights = highlightsRef.current.size ? highlightsRef.current : undefined;
    const paintRow = (index: number) => {
      const y = padding + index * lineHeight;
      context.save();
      context.beginPath();
      context.rect(0, y, width, lineHeight);
      context.clip();
      context.fillStyle = paintStyle.terminal;
      context.fillRect(0, y, width, lineHeight);
      const row = rows.get(index);
      if (row) {
        for (const run of row.runs) {
          const background = runBackground(run, paintStyle.palette);
          if (!background) continue;
          context.fillStyle = background;
          context.fillRect(padding + run.column * cellWidth, y, Math.max(1, run.cellWidth) * cellWidth, lineHeight);
        }
      }
      if (selection && index >= selection.first.row && index <= selection.second.row) {
        const from = index === selection.first.row ? selection.first.col : 0;
        const to = index === selection.second.row ? selection.second.col : lastColumn;
        context.fillStyle = paintStyle.selection;
        context.fillRect(padding + from * cellWidth, y, Math.max(1, to - from + 1) * cellWidth, lineHeight);
      }
      for (const mark of rowHighlights?.get(index + base) ?? []) {
        context.fillStyle = mark.active ? paintStyle.searchActive : paintStyle.searchMatch;
        context.fillRect(padding + mark.from * cellWidth, y, (mark.to - mark.from + 1) * cellWidth, lineHeight);
      }
      if (row) {
        for (const run of row.runs) drawRun(context, y, run, cellWidth, lineHeight, paintStyle);
      }
      if (cursor && cursor.row === index) {
        context.fillStyle = paintStyle.cursor;
        const x = padding + cursor.col * cellWidth;
        if (cursor.shape.includes("underline")) context.fillRect(x, y + lineHeight - 2, cellWidth, 2);
        else if (cursor.shape.includes("beam") || cursor.shape.includes("bar")) context.fillRect(x, y, 2, lineHeight);
        else {
          context.globalAlpha = 0.68;
          context.fillRect(x, y, cellWidth, lineHeight);
          context.globalAlpha = 1;
        }
      }
      context.restore();
    };

    if (full) {
      context.fillStyle = paintStyle.terminal;
      context.fillRect(0, 0, width, height);
      for (const index of rows.keys()) {
        if (terminalRowVisible(index, height, lineHeight)) paintRow(index);
      }
      // The cursor may sit on a row the core has not sent content for yet.
      if (cursor && !rows.has(cursor.row) && terminalRowVisible(cursor.row, height, lineHeight)) paintRow(cursor.row);
    } else {
      const pending = dirtyRowsRef.current;
      const previous = paintedCursorRef.current;
      if (previous) pending.add(previous.row);
      if (cursor) pending.add(cursor.row);
      for (const index of pending) {
        if (terminalRowVisible(index, height, lineHeight)) paintRow(index);
      }
    }
    dirtyRowsRef.current.clear();
    paintedCursorRef.current = cursor;

    if (recordedFrameRef.current !== screen.receivedAt) {
      recordedFrameRef.current = screen.receivedAt;
      onPaintRef.current(performance.now() - screen.receivedAt);
    }
  }, []);

  /**
   * Paints at most once per animation frame. The first request in a frame paints
   * immediately so an echoed keystroke is not held for the next vsync; anything
   * else in the same frame coalesces into one trailing paint.
   */
  const requestPaint = useCallback((full = false) => {
    if (full) fullPaintRef.current = true;
    const gate = paintGateRef.current;
    if (gate) {
      gate.pending = true;
      return;
    }
    paint();
    const next: { frame?: number; timer?: number; pending: boolean } = { pending: false };
    const release = () => {
      if (paintGateRef.current !== next) return;
      if (next.frame !== undefined) cancelAnimationFrame(next.frame);
      window.clearTimeout(next.timer);
      paintGateRef.current = undefined;
      if (next.pending) requestPaint();
    };
    next.frame = requestAnimationFrame(release);
    next.timer = window.setTimeout(release, paintGateFallbackMs);
    paintGateRef.current = next;
  }, [paint]);

  const syncMirror = useCallback(() => {
    mirrorTimerRef.current = undefined;
    const host = hostRef.current;
    const mirror = mirrorRef.current;
    if (!host || !mirror) return;
    const current = screenRef.current?.buffer;
    const text = bufferText(current) || fallbackTextRef.current;
    if (mirror.textContent !== text) mirror.textContent = text;
    let styledRuns = 0;
    for (const row of current?.rows.values() ?? []) {
      for (const run of row.runs) {
        if (run.fg || run.bg || run.bold || run.dim || run.italic || run.underline || run.inverse) styledRuns++;
      }
    }
    const frame = current?.frame;
    host.dataset.alternateScreen = frame?.altScreen ? "true" : "false";
    host.dataset.mouseReporting = frame?.mouseReporting ? "true" : "false";
    host.dataset.scrollbackLines = String(frame?.scrollbackLineCount ?? 0);
    host.dataset.terminalRows = String(frame?.rows ?? 0);
    host.dataset.terminalCols = String(frame?.cols ?? 0);
    host.dataset.styledRuns = String(styledRuns);
  }, []);

  const scheduleMirror = useCallback(() => {
    if (mirrorTimerRef.current !== undefined) return;
    mirrorTimerRef.current = window.setTimeout(syncMirror, mirrorIntervalMs);
  }, [syncMirror]);

  // Frames arrive from the screen store, not through React. Each one marks only
  // the rows it changed, so steady output repaints a handful of rows per frame.
  useLayoutEffect(() => {
    const adopt = (screen: TerminalScreen | undefined) => {
      screenRef.current = screen && !isClearedTerminalScreen(screen) ? screen : undefined;
    };
    adopt(currentTerminalScreen(frameKey));
    // Only frames that arrive while mounted are paint-latency samples.
    recordedFrameRef.current = screenRef.current?.receivedAt;
    selectionRef.current = undefined;
    viewportTargetRef.current = undefined;
    requestPaint(true);
    syncMirror();
    const unsubscribe = subscribeTerminalFrames(frameKey, (screen, frame) => {
      const previous = screenRef.current?.buffer;
      adopt(screen);
      const next = screenRef.current?.buffer;
      const target = viewportTargetRef.current;
      if (target && next && next.frame.viewportOffset === target.offset) viewportTargetRef.current = undefined;
      const layoutChanged =
        !previous ||
        !next ||
        previous.sessionId !== next.sessionId ||
        previous.frame.rows !== next.frame.rows ||
        previous.frame.cols !== next.frame.cols ||
        Boolean(frame.gridRows?.length) ||
        // Selections and search marks are anchored to scrollback lines, so scrolling moves them on screen.
        ((selectionRef.current !== undefined || highlightsRef.current.size > 0) &&
          selectionBase(previous.frame) !== selectionBase(next.frame));
      if (layoutChanged) requestPaint(true);
      else {
        for (const row of frame.dirtyRows ?? []) dirtyRowsRef.current.add(row.index);
        requestPaint();
      }
      scheduleMirror();
    });
    return () => {
      unsubscribe();
      window.clearTimeout(mirrorTimerRef.current);
      mirrorTimerRef.current = undefined;
    };
  }, [frameKey, requestPaint, scheduleMirror, syncMirror]);

  useEffect(() => {
    requestPaint(true);
    syncMirror();
  }, [active, fallbackText, requestPaint, syncMirror]);

  useEffect(() => {
    const byLine = new Map<number, Array<{ from: number; to: number; active: boolean }>>();
    highlights?.forEach((match, index) => {
      const marks = byLine.get(match.line) ?? [];
      marks.push({ from: match.startCol, to: match.endCol, active: index === activeHighlight });
      byLine.set(match.line, marks);
    });
    highlightsRef.current = byLine;
    requestPaint(true);
  }, [activeHighlight, highlights, requestPaint]);

  // Repaint when the theme or terminal font changes; no frame may arrive to trigger it.
  useEffect(() => {
    const observer = new MutationObserver(() => requestPaint(true));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] });
    return () => observer.disconnect();
  }, [requestPaint]);

  useEffect(() => () => {
    const gate = paintGateRef.current;
    paintGateRef.current = undefined;
    if (gate?.frame !== undefined) cancelAnimationFrame(gate.frame);
    window.clearTimeout(gate?.timer);
    if (viewportFrameRef.current !== undefined) cancelAnimationFrame(viewportFrameRef.current);
  }, []);

  useEffect(() => {
    let timer: number | undefined;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tick = () => {
      const frame = screenRef.current?.buffer.frame;
      if (!frame?.cursor.blinking) return;
      if (!shouldAnimateTerminalCursor(active, true, reducedMotion, document.visibilityState !== "hidden")) return;
      requestPaint();
    };
    const sync = () => {
      window.clearInterval(timer);
      timer = undefined;
      if (!active || reducedMotion || document.visibilityState === "hidden") return;
      timer = window.setInterval(tick, 500);
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      window.clearInterval(timer);
    };
  }, [active, requestPaint]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const observer = new ResizeObserver(() => {
      if (resizeFrameRef.current !== undefined) return;
      resizeFrameRef.current = requestAnimationFrame(() => {
        resizeFrameRef.current = undefined;
        const started = performance.now();
        onResizePaintRef.current(performance.now() - started);
        window.clearTimeout(resizeTimerRef.current);
        resizeTimerRef.current = window.setTimeout(() => {
          const { cellWidth, lineHeight } = metricsRef.current;
          const rows = Math.max(1, Math.floor((host.clientHeight - padding * 2) / lineHeight));
          const cols = Math.max(1, Math.floor((host.clientWidth - padding * 2) / cellWidth));
          if (rows !== metricsRef.current.rows || cols !== metricsRef.current.cols) {
            metricsRef.current = { cellWidth, lineHeight, rows, cols };
            onResizeRef.current(rows, cols);
          }
          requestPaint(true);
        }, 90);
      });
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      if (resizeFrameRef.current !== undefined) cancelAnimationFrame(resizeFrameRef.current);
      window.clearTimeout(resizeTimerRef.current);
    };
  }, [requestPaint]);

  const selectionText = (): string => {
    const current = buffer();
    const selection = current && screenSelection(selectionRef.current, current.frame);
    return current && selection ? selectedText(current, selection.first, selection.second) : "";
  };

  const writeMouse = (
    cell: Cell,
    button: number,
    release: boolean,
    event: { shiftKey: boolean; altKey: boolean; ctrlKey: boolean },
    motion = false,
  ) => {
    const activeFrame = buffer()?.frame;
    if (!activeFrame) return;
    let code = button;
    if (event.shiftKey) code += 4;
    if (event.altKey) code += 8;
    if (event.ctrlKey) code += 16;
    if (motion) code += 32;
    const col = cell.col + 1;
    const row = cell.row + 1;
    onWrite(
      activeFrame.sgrMouse
        ? `\u001b[<${code};${col};${row}${release ? "m" : "M"}`
        : new Uint8Array([0x1b, 0x5b, 0x4d, legacy(code), legacy(col), legacy(row)]),
    );
  };

  const pointerCell = (event: { clientX: number; clientY: number; currentTarget: Element }): Cell => {
    const rect = event.currentTarget.getBoundingClientRect();
    return {
      row: Math.max(0, Math.floor((event.clientY - rect.top - padding) / metricsRef.current.lineHeight)),
      col: Math.max(0, Math.floor((event.clientX - rect.left - padding) / metricsRef.current.cellWidth)),
    };
  };

  const setSelection = (start: Cell, end: Cell) => {
    const base = selectionBase(buffer()?.frame);
    selectionRef.current = {
      anchor: { row: start.row + base, col: start.col },
      end: { row: end.row + base, col: end.col },
    };
    if (hostRef.current) hostRef.current.dataset.selectionActive = "true";
    requestPaint(true);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    inputRef.current?.focus({ preventScroll: true });
    const current = buffer();
    const activeFrame = current?.frame;
    const cell = pointerCell(event);
    if (activeFrame?.mouseReporting && !event.shiftKey) {
      mouseButtonRef.current = event.button;
      event.currentTarget.setPointerCapture(event.pointerId);
      writeMouse(cell, event.button, false, event);
      return;
    }
    if (event.button !== 0) return;
    if (current && onOpenLink && (event.metaKey || event.ctrlKey)) {
      const url = urlAt(current, cell);
      if (url) {
        onOpenLink(url);
        return;
      }
    }
    if (current && event.detail === 2) {
      const range = wordRangeAt(current, cell);
      setSelection(range.start, range.end);
      return;
    }
    if (current && event.detail >= 3) {
      const range = lineRangeAt(current, cell);
      setSelection(range.start, range.end);
      return;
    }
    setSelection(cell, cell);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const activeFrame = buffer()?.frame;
    const cell = pointerCell(event);
    if (activeFrame?.mouseReporting && !event.shiftKey) {
      const button = mouseButtonRef.current >= 0 ? mouseButtonRef.current : 3;
      const report =
        mouseButtonRef.current >= 0
          ? activeFrame.mouseDrag || activeFrame.mouseMotion
          : activeFrame.mouseMotion;
      if (report) writeMouse(cell, button, false, event, true);
      return;
    }
    if (selectionRef.current && event.buttons === 1) {
      selectionRef.current.end = { row: cell.row + selectionBase(activeFrame), col: cell.col };
      requestPaint(true);
    }
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const activeFrame = buffer()?.frame;
    if (activeFrame?.mouseReporting && !event.shiftKey && mouseButtonRef.current >= 0) {
      writeMouse(pointerCell(event), activeFrame.sgrMouse ? mouseButtonRef.current : 3, true, event);
    }
    mouseButtonRef.current = -1;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const activeFrame = buffer()?.frame;
    if (isTerminalPasteShortcut(event.key, event.ctrlKey, event.metaKey, event.altKey)) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "c" && selectionRef.current && buffer()) {
      const text = selectionText();
      if (text) void navigator.clipboard.writeText(text);
      event.preventDefault();
      return;
    }
    const encoded = keyData(
      event.key,
      { shift: event.shiftKey, alt: event.altKey, ctrl: event.ctrlKey },
      activeFrame?.applicationCursor ?? false,
      activeFrame?.applicationKeypad ?? false,
      event.code,
    );
    if (encoded) {
      onWrite(encoded);
      event.preventDefault();
    } else if (event.altKey && !event.ctrlKey && event.key.length === 1) {
      onWrite(`\u001b${event.key}`);
      event.preventDefault();
    }
  };

  const onInput = (event: FormEvent<HTMLTextAreaElement>) => {
    if (composingRef.current) return;
    const value = event.currentTarget.value;
    if (value) onWrite(value);
    event.currentTarget.value = "";
  };

  const onCompositionEnd = (event: CompositionEvent<HTMLTextAreaElement>) => {
    composingRef.current = false;
    if (event.data) onWrite(event.data);
    event.currentTarget.value = "";
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    event.preventDefault();
    onWrite(pasteData(event.clipboardData.getData("text"), buffer()?.frame.bracketedPaste ?? false));
  };

  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const activeFrame = buffer()?.frame;
    if (!terminalContextMenuAllowed(activeFrame?.mouseReporting ?? false, event.shiftKey)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onContextMenuSelection?.(selectionText());
  };

  const onWheel = (event: WheelEvent<HTMLDivElement>) => {
    const activeFrame = buffer()?.frame;
    if (!activeFrame) return;
    event.preventDefault();
    const { lines, remainder } = wheelLines(
      event.deltaY,
      event.deltaMode,
      metricsRef.current.lineHeight,
      activeFrame.rows,
      wheelRemainderRef.current,
    );
    wheelRemainderRef.current = remainder;
    if (lines === 0) return;
    const ticks = Math.abs(lines);
    if (activeFrame.mouseReporting && !event.shiftKey) {
      const button = lines < 0 ? 64 : 65;
      const cell = pointerCell(event);
      for (let index = 0; index < ticks; index++) writeMouse(cell, button, false, event);
    } else if (activeFrame.altScreen && activeFrame.alternateScroll && !event.shiftKey) {
      // Alternate scroll is on by default in the emulator. It only means "turn the
      // wheel into arrow keys" on the alternate screen (less, vim); in a shell the
      // wheel scrolls the scrollback.
      onWrite((lines < 0 ? "\u001b[A" : "\u001b[B").repeat(ticks));
    } else {
      // The core answers a viewport change with a full frame. Track the requested
      // offset locally and send at most one request per animation frame.
      const pending = viewportTargetRef.current;
      const base = pending && performance.now() - pending.at < 400 ? pending.offset : activeFrame.viewportOffset;
      const next = Math.max(0, Math.min(activeFrame.scrollbackLineCount, base - lines));
      if (next === base) return;
      viewportTargetRef.current = { offset: next, at: performance.now() };
      if (viewportFrameRef.current !== undefined) return;
      viewportFrameRef.current = requestAnimationFrame(() => {
        viewportFrameRef.current = undefined;
        const target = viewportTargetRef.current;
        if (target) onViewportRef.current(target.offset);
      });
    }
  };

  return (
    <div
      ref={hostRef}
      className="terminal"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onContextMenu={onContextMenu}
      onWheel={onWheel}
      role="application"
      aria-label="Terminal session"
    >
      <canvas ref={canvasRef} aria-hidden="true" />
      <textarea
        ref={inputRef}
        className="terminal-input"
        aria-label="Terminal input"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        onKeyDown={onKeyDown}
        onInput={onInput}
        onPaste={onPaste}
        onFocus={() => {
          if (buffer()?.frame.focusEvents) onWrite("\u001b[I");
        }}
        onBlur={() => {
          if (buffer()?.frame.focusEvents) onWrite("\u001b[O");
        }}
        onCompositionStart={() => {
          composingRef.current = true;
        }}
        onCompositionEnd={onCompositionEnd}
      />
      {/* Filled imperatively by syncMirror; React must not own its children. */}
      <pre ref={mirrorRef} className="sr-only" aria-label="Terminal output" />
    </div>
  );
}

export function terminalContextMenuAllowed(mouseReporting: boolean, shiftKey: boolean): boolean {
  return !mouseReporting || shiftKey;
}

export function isTerminalPasteShortcut(key: string, ctrlKey: boolean, metaKey: boolean, altKey: boolean): boolean {
  return (ctrlKey || metaKey) && !altKey && key.toLowerCase() === "v";
}

export function terminalRowVisible(row: number, height: number, lineHeight: number): boolean {
  const top = padding + row * lineHeight;
  return top < height && top + lineHeight > 0;
}

/** Absolute scrollback line of screen row 0. Stable for a line until it leaves the scrollback. */
function selectionBase(frame: TerminalFrame | undefined): number {
  return frame ? (frame.scrollbackLineCount ?? 0) - (frame.viewportOffset ?? 0) : 0;
}

/** Projects the absolute selection onto the visible screen, or nothing when it is off screen. */
export function screenSelection(
  selection: Selection | undefined,
  frame: TerminalFrame,
): { first: Cell; second: Cell } | undefined {
  if (!selection) return undefined;
  const base = selectionBase(frame);
  const ordered =
    selection.anchor.row < selection.end.row ||
    (selection.anchor.row === selection.end.row && selection.anchor.col <= selection.end.col);
  const start = ordered ? selection.anchor : selection.end;
  const finish = ordered ? selection.end : selection.anchor;
  const lastRow = Math.max(0, frame.rows - 1);
  const lastCol = Math.max(0, frame.cols - 1);
  const firstRow = start.row - base;
  const secondRow = finish.row - base;
  if (secondRow < 0 || firstRow > lastRow) return undefined;
  return {
    first: firstRow < 0 ? { row: 0, col: 0 } : { row: firstRow, col: start.col },
    second: secondRow > lastRow ? { row: lastRow, col: lastCol } : { row: secondRow, col: finish.col },
  };
}

function visibleCursor(frame: TerminalFrame, active: boolean, reducedMotion: boolean): PaintedCursor | undefined {
  const cursor = frame.cursor;
  if (!cursor?.visible || cursor.row < 0) return undefined;
  const blinkingNow = shouldAnimateTerminalCursor(
    active,
    cursor.blinking,
    reducedMotion,
    document.visibilityState !== "hidden",
  );
  if (blinkingNow && Math.floor(performance.now() / 500) % 2 !== 0) return undefined;
  return { row: cursor.row, col: cursor.col, shape: cursor.shape.toLowerCase() };
}

function runBackground(run: TerminalRun, palette: TerminalPalette): string | null {
  return palette.color(run.inverse ? run.fg : run.bg, true, false);
}

function drawRun(
  context: CanvasRenderingContext2D,
  y: number,
  run: TerminalRun,
  cellWidth: number,
  lineHeight: number,
  style: PaintStyle,
) {
  context.fillStyle = style.palette.color(run.inverse ? run.bg : run.fg, false, run.dim) ?? style.foreground;
  context.font = `${run.italic ? "italic " : ""}${run.bold ? "600 " : ""}${style.font}`;
  const x = padding + run.column * cellWidth;
  if (simpleRun.test(run.text)) {
    if (run.text.trim()) context.fillText(run.text, x, y + 1);
  } else {
    // Wide and fallback-font glyphs do not advance by one cell, so a run drawn as a
    // single string drifts off the grid. Place each grapheme on its own cell.
    let column = 0;
    for (const grapheme of graphemes(run.text)) {
      const cells = textCellWidth(grapheme);
      if (cells === 0) continue;
      if (grapheme !== " ") context.fillText(grapheme, x + column * cellWidth, y + 1);
      column += cells;
    }
  }
  if (run.underline) context.fillRect(x, y + lineHeight - 2, Math.max(1, run.cellWidth) * cellWidth, 1);
}

function legacy(value: number): number {
  return Math.max(32, Math.min(255, value + 32));
}
