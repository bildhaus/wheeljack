import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction, type RefObject } from "react";
import { callCore } from "../core";
import type { ShellSurface } from "../ParitySurfaces";
import { type LayoutViewport, buildSmartLayout, leaves, removePane, sameLayout, smartLayoutColumns } from "../splitTree";
import { currentRuntimes, setRuntimes } from "../state/runtimesStore";
import {
  canvasRef,
  focusedPaneIdRef,
  layoutModeRef,
  layoutRef,
  nodesRef,
  setCanvas,
  setCanvases,
  setFocusedPaneId,
  setLayout,
  setLayoutMode,
  setNodes,
} from "../state/workspaceStore";
import type { Canvas, LayoutMode, Project, SplitNode } from "../types";
import { message } from "../values";
import { nextCanvasName, readLayoutViewport } from "./panes";

interface CanvasesDeps {
  setError: (nextError: string) => void;
  setChatViews: Dispatch<SetStateAction<Set<string>>>;
  setZoomedPaneId: Dispatch<SetStateAction<string | null>>;
  stageRef: RefObject<HTMLDivElement | null>;
  layoutViewportRef: RefObject<LayoutViewport>;
  surface: ShellSurface;
  canvas: Canvas | undefined;
  project: Project | undefined;
  setBusy: Dispatch<SetStateAction<boolean>>;
  canvases: Canvas[];
  activateCanvas: (canvasSummary: Canvas, authoritative?: boolean) => Promise<void>;
  requestConfirmation: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
  opsTimerRef: RefObject<number | undefined>;
}

/** Creates, renames and deletes canvases, and saves their pane layout. */
export function useCanvases({
  setError, setChatViews, setZoomedPaneId, stageRef, layoutViewportRef, surface, canvas, project, setBusy,
  canvases, activateCanvas, requestConfirmation, opsTimerRef,
}: CanvasesDeps) {
  const [canvasMenuId, setCanvasMenuId] = useState<string>();
  const [canvasNameDraft, setCanvasNameDraft] = useState("");
  const layoutTimerRef = useRef<number | undefined>(undefined);

  const persistLayout = useCallback((root: SplitNode | null, activeCanvas: Canvas, mode: LayoutMode) =>
    callCore("canvas_layout_save", {
      canvasId: activeCanvas.id,
      layout: { version: 1, mode, root },
    }), []);

  const saveLayout = useCallback((root: SplitNode | null, mode: LayoutMode) => {
    const activeCanvas = canvasRef.current;
    if (!activeCanvas) return;
    window.clearTimeout(layoutTimerRef.current);
    layoutTimerRef.current = window.setTimeout(() => {
      void persistLayout(root, activeCanvas, mode).catch((cause) => setError(message(cause)));
    }, 120);
  }, [persistLayout, setError]);

  const applyLayout = (
    root: SplitNode | null,
    focus: string | null,
    mode: LayoutMode = layoutModeRef.current,
  ) => {
    setLayout(root);
    setLayoutMode(mode);
    setFocusedPaneId(focus);
    saveLayout(root, mode);
  };

  const rollbackOptimisticPane = (nodeId: string, previousZoomedPaneId: string | null) => {
    setNodes((current) => current.filter((candidate) => candidate.id !== nodeId));
    const nextRuntimes = { ...currentRuntimes() };
    delete nextRuntimes[nodeId];
    setRuntimes(nextRuntimes);
    setChatViews((current) => {
      const next = new Set(current);
      next.delete(nodeId);
      return next;
    });
    const nextRoot = removePane(layoutRef.current, nodeId);
    const remainingPaneIds = leaves(nextRoot);
    const nextFocus = focusedPaneIdRef.current === nodeId
      ? remainingPaneIds.at(-1) ?? null
      : focusedPaneIdRef.current;
    applyLayout(nextRoot, nextFocus, layoutModeRef.current);
    setZoomedPaneId((current) => current === nodeId ? previousZoomedPaneId : current);
  };

  const enableSmartLayout = () => {
    const viewport = readLayoutViewport(stageRef.current, layoutViewportRef.current);
    layoutViewportRef.current = viewport;
    applyLayout(buildSmartLayout(leaves(layoutRef.current), viewport), focusedPaneIdRef.current, "auto");
  };

  useEffect(() => {
    const stage = stageRef.current;
    if (surface !== "terminal" || !stage) return;
    let frame = 0;
    const sync = () => {
      frame = 0;
      const previousViewport = layoutViewportRef.current;
      const nextViewport = readLayoutViewport(stage, previousViewport);
      layoutViewportRef.current = nextViewport;
      if (layoutModeRef.current !== "auto") return;
      const paneIds = leaves(layoutRef.current);
      if (!paneIds.length) return;
      const previousColumns = smartLayoutColumns(paneIds.length, previousViewport);
      const nextColumns = smartLayoutColumns(paneIds.length, nextViewport);
      const nextRoot = buildSmartLayout(paneIds, nextViewport);
      if (previousColumns === nextColumns && sameLayout(layoutRef.current, nextRoot)) return;
      setLayout(nextRoot);
      saveLayout(nextRoot, "auto");
    };
    const observer = new ResizeObserver(() => {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(sync);
    });
    observer.observe(stage);
    sync();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [canvas?.id, saveLayout, surface, layoutViewportRef, stageRef]);

  const createCanvas = async () => {
    if (!project) return;
    setBusy(true);
    setError("");
    try {
      const created = await callCore("canvas_create_project", {
        projectId: project.id,
        name: nextCanvasName(canvases),
      });
      setCanvases((current) => [...current, created]);
      setCanvasMenuId(undefined);
      await activateCanvas(created);
    } catch (cause) {
      setError(`Could not create a canvas: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const openCanvasMenu = async (item: Canvas) => {
    if (item.id !== canvasRef.current?.id) await activateCanvas(item);
    setCanvasNameDraft(item.name);
    setCanvasMenuId(item.id);
  };

  const renameCanvas = async () => {
    const name = canvasNameDraft.trim();
    if (!canvas || !name || name === canvas.name) {
      setCanvasMenuId(undefined);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const renamed = await callCore("canvas_rename", { canvasId: canvas.id, name });
      setCanvases((current) => current.map((item) => item.id === renamed.id ? renamed : item));
      setCanvas(renamed);
      setCanvasMenuId(undefined);
    } catch (cause) {
      setError(`Could not rename ${canvas.name}: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const deleteCanvas = async () => {
    const activeCanvas = canvasRef.current;
    if (!activeCanvas || canvases.length <= 1) return;
    const canvasHasRuntimes = nodesRef.current.some((node) => Boolean(currentRuntimes()[node.id]));
    if (canvasHasRuntimes) {
      setError(`Close every runtime pane on ${activeCanvas.name} before deleting the canvas.`);
      return;
    }
    if (!await requestConfirmation(
      `Delete ${activeCanvas.name}?`,
      "All panes and layout on this canvas will be removed. Project Plan tasks and session transcripts are preserved.",
    )) return;
    setBusy(true);
    setError("");
    try {
      window.clearTimeout(layoutTimerRef.current);
      window.clearTimeout(opsTimerRef.current);
      await callCore("canvas_delete", { canvasId: activeCanvas.id });
      const remaining = canvases.filter((item) => item.id !== activeCanvas.id);
      setCanvases(remaining);
      setCanvasMenuId(undefined);
      // Never leave the workspace store pointing at a deleted canvas while the
      // surviving canvas hydrates. Otherwise a failed/late save or pane launch
      // can target the removed foreign key.
      setCanvas(remaining[0]);
      await activateCanvas(remaining[0]);
    } catch (cause) {
      setError(`Could not delete ${activeCanvas.name}: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  return {
    canvasMenuId, setCanvasMenuId, canvasNameDraft, setCanvasNameDraft, layoutTimerRef, persistLayout,
    applyLayout, rollbackOptimisticPane, enableSmartLayout, createCanvas, openCanvasMenu, renameCanvas,
    deleteCanvas,
  };
}
