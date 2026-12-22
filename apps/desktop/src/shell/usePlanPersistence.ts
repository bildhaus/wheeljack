import { useCallback, useRef, type Dispatch, type SetStateAction, type RefObject } from "react";
import { callCore } from "../core";
import { appendOpsTaskEvent } from "../opsCoordination";
import { canonicalTaskLaneCwd, mergeConcurrentOpsState, parseOpsState, workspacePathsEqual } from "../opsOrchestration";
import { coordinationBoardSyncRequest } from "../opsPrompts";
import { opsStateRef, setOpsState } from "../state/opsStore";
import { currentRuntimes } from "../state/runtimesStore";
import { canvasRef, nodesRef, projectRef } from "../state/workspaceStore";
import type {
  Canvas,
  CanvasNode,
  JsonObject,
  OpsCard,
  OpsState,
  PaneRuntime,
  Project,
  ProjectDocuments,
  ProjectOpsStateRecord,
} from "../types";
import { message } from "../values";
import { projectDocumentRevisions, projectSpecificationDocumentWrites } from "./projectDocuments";

interface PlanPersistenceDeps {
  documentWriteQueueRef: RefObject<Promise<void>>;
  projectDocumentsRef: RefObject<ProjectDocuments | undefined>;
  documentConflict: ProjectDocuments | undefined;
  setDocumentSaveStatus: Dispatch<SetStateAction<"idle" | "saving" | "saved" | "conflict" | "error">>;
  documentWritePendingRef: RefObject<boolean>;
  setProjectDocuments: Dispatch<SetStateAction<ProjectDocuments | undefined>>;
  setDocumentConflict: Dispatch<SetStateAction<ProjectDocuments | undefined>>;
  planActiveCanvasIdsRef: RefObject<Set<string>>;
  setError: (nextError: string) => void;
  project: Project | undefined;
  runtimes: Record<string, PaneRuntime>;
  activatePlan: (canvasId?: string | undefined) => void;
}

/** Saves the open project's Plan: merges with what the core saved, retries conflicts, and keeps the project files in step. */
export function usePlanPersistence({
  documentWriteQueueRef, projectDocumentsRef, documentConflict, setDocumentSaveStatus, documentWritePendingRef,
  setProjectDocuments, setDocumentConflict, planActiveCanvasIdsRef, setError, project, runtimes, activatePlan,
}: PlanPersistenceDeps) {
  const opsTimerRef = useRef<number | undefined>(undefined);
  const opsRevisionByProjectRef = useRef(new Map<string, number>());
  const opsBaseByProjectRef = useRef(new Map<string, OpsState>());
  /** Counts Plans adopted from the core, so a queued save can tell it is out of date. */
  const opsAdoptionsRef = useRef(0);
  const opsPersistQueueRef = useRef<Promise<void>>(Promise.resolve());
  const opsProjectionQueueRef = useRef<Promise<void>>(Promise.resolve());

  const saveProjectDocuments = useCallback(async (next: OpsState, activeProject: Project) => {
    const pending = documentWriteQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        const documents = projectDocumentsRef.current;
        if (!documents || documents.projectPath !== activeProject.path || documentConflict) return;
        const writes = projectSpecificationDocumentWrites(next, documents);
        if (!writes.length) {
          setDocumentSaveStatus("saved");
          return;
        }
        documentWritePendingRef.current = true;
        setDocumentSaveStatus("saving");
        try {
          const preview = await callCore("project_documents_preview_write", {
            req: { projectPath: activeProject.path, writes },
          });
          const saved = await callCore("project_documents_commit_write", {
            req: {
              projectPath: activeProject.path,
              writes,
              confirmationToken: preview.confirmationToken,
            },
          });
          projectDocumentsRef.current = saved;
          setProjectDocuments(saved);
          setDocumentSaveStatus("saved");
        } catch (cause) {
          const disk = await callCore("project_documents_read", {
            projectPath: activeProject.path,
          }).catch(() => undefined);
          if (disk && projectDocumentRevisions(disk) !== projectDocumentRevisions(documents)) {
            setDocumentConflict(disk);
            setDocumentSaveStatus("conflict");
          } else {
            setDocumentSaveStatus("error");
          }
          throw cause;
        } finally {
          documentWritePendingRef.current = false;
        }
      });
    documentWriteQueueRef.current = pending;
    await pending;
  }, [documentConflict, documentWritePendingRef, documentWriteQueueRef, projectDocumentsRef, setDocumentConflict, setDocumentSaveStatus, setProjectDocuments]);

  const syncOpsProjections = useCallback(async (
    next: OpsState,
    activeProject: Project,
    activeRuntimes: Record<string, PaneRuntime>,
    activeNodes: CanvasNode[],
  ) => {
    // SQLite is the live task authority. Only PRD/TDD text is mirrored to files;
    // KANBAN.md is imported/exported explicitly so task execution cannot dirty
    // the integration target checkout.
    await saveProjectDocuments(next, activeProject);
    await callCore("coordination_board_sync", { req: coordinationBoardSyncRequest(
      next,
      activeProject.path,
      activeRuntimes,
      activeNodes,
    ) });
  }, [saveProjectDocuments]);

  const queueOpsProjection = useCallback((
    next: OpsState,
    activeProject: Project,
    activeRuntimes: Record<string, PaneRuntime>,
    activeNodes: CanvasNode[],
  ) => {
    const projection = opsProjectionQueueRef.current
      .catch(() => undefined)
      .then(() => syncOpsProjections(next, activeProject, activeRuntimes, activeNodes));
    opsProjectionQueueRef.current = projection;
    return projection;
  }, [syncOpsProjections]);

  /** Merges a Plan the core saved into what is on screen, keeping unsaved edits. */
  const adoptOpsState = useCallback((record: ProjectOpsStateRecord, local: OpsState): OpsState => {
    const remote = parseOpsState(record.state as unknown as JsonObject);
    const baseline = opsBaseByProjectRef.current.get(record.projectId) ?? remote;
    const onScreen = projectRef.current?.id === record.projectId && canvasRef.current?.projectId === record.projectId;
    const merged = mergeConcurrentOpsState(baseline, onScreen ? opsStateRef.current : local, remote);
    opsRevisionByProjectRef.current.set(record.projectId, record.revision);
    opsBaseByProjectRef.current.set(record.projectId, remote);
    if (onScreen) {
      opsAdoptionsRef.current++;
      setOpsState(merged);
    }
    return merged;
  }, []);

  const persistOps = useCallback(async (
    next: OpsState,
    activeProject: Project,
    adoptions: number,
  ): Promise<OpsState> => {
    try {
      // A Plan adopted since this save was queued is already merged with these edits.
      let state = adoptions !== opsAdoptionsRef.current && projectRef.current?.id === activeProject.id
        ? opsStateRef.current : next;
      for (let attempt = 0; ; attempt++) {
        try {
          const saved = await callCore("ops_project_state_save", {
            projectId: activeProject.id,
            state,
            expectedRevision: opsRevisionByProjectRef.current.get(activeProject.id) ?? 0,
          });
          opsRevisionByProjectRef.current.set(activeProject.id, saved.revision);
          opsBaseByProjectRef.current.set(activeProject.id, state);
          return state;
        } catch (cause) {
          // The core writes this Plan too, so a busy project can move more than once.
          if (attempt === 4 || !message(cause).toLowerCase().includes("revision conflict")) throw cause;
          const canonical = await callCore("ops_project_state_get", { projectId: activeProject.id });
          if (!canonical) throw cause;
          state = adoptOpsState(canonical, state);
        }
      }
    } catch (cause) {
      throw new Error(`Could not save task state: ${message(cause)}`);
    }
  }, [adoptOpsState]);

  const persistOpsQueued = useCallback((
    next: OpsState,
    activeCanvas: Canvas,
    activeProject: Project,
    activeRuntimes: Record<string, PaneRuntime>,
    activeNodes: CanvasNode[],
    waitForProjection = true,
  ) => {
    if (!planActiveCanvasIdsRef.current.has(activeCanvas.id)) return Promise.resolve();
    const adoptions = opsAdoptionsRef.current;
    const pending = opsPersistQueueRef.current
      .catch(() => undefined)
      .then(() => persistOps(next, activeProject, adoptions));
    opsPersistQueueRef.current = pending.then(() => undefined);
    // Callers report the failure. The queue only has to outlive it.
    opsPersistQueueRef.current.catch(() => undefined);
    const projected = pending.then(
      (saved) => queueOpsProjection(saved, activeProject, activeRuntimes, activeNodes),
      () => undefined,
    );
    if (!waitForProjection) {
      void projected.catch((cause) => setError(`Could not refresh task projections: ${message(cause)}`));
    }
    return waitForProjection ? pending.then(() => projected) : pending;
  }, [persistOps, queueOpsProjection, setError, planActiveCanvasIdsRef]);

  const queueOpsSave = (next: OpsState) => {
    const activeCanvas = canvasRef.current;
    const activeProject = project;
    if (!activeCanvas || !activeProject) return;
    const activeNodes = nodesRef.current;
    window.clearTimeout(opsTimerRef.current);
    const adoptions = opsAdoptionsRef.current;
    opsTimerRef.current = window.setTimeout(() => {
      const latest = adoptions !== opsAdoptionsRef.current && projectRef.current?.id === activeProject.id
        ? opsStateRef.current : next;
      void persistOpsQueued(latest, activeCanvas, activeProject, runtimes, activeNodes)
        .catch((cause) => {
          setDocumentSaveStatus((current) => current === "saving" ? "error" : current);
          setError(message(cause));
        });
    }, 160);
  };

  const changeOps = (change: (current: OpsState) => OpsState) => {
    activatePlan();
    setOpsState((current) => {
      const next = change(current);
      queueOpsSave(next);
      return next;
    });
  };

  async function persistOpsImmediately(change: (current: OpsState) => OpsState, waitForProjection = false): Promise<OpsState> {
    const activeCanvas = canvasRef.current;
    const activeProject = projectRef.current;
    if (!activeCanvas || !activeProject) throw new Error("Open a project before starting a task agent.");
    if (activeCanvas.projectId !== activeProject.id) throw new Error("The active task workspace no longer belongs to the opened project.");
    activatePlan(activeCanvas.id);
    window.clearTimeout(opsTimerRef.current);
    const next = change(opsStateRef.current);
    setOpsState(next);
    await persistOpsQueued(
      next,
      activeCanvas,
      activeProject,
      currentRuntimes(),
      nodesRef.current,
      waitForProjection,
    );
    return projectRef.current?.id === activeProject.id ? opsStateRef.current : next;
  }

  async function ensureOpsTaskLane(card: OpsCard): Promise<{ cwd: string; worktreePath?: string; sharedNonGit: boolean }> {
    if (!project) throw new Error("Open a project before starting a task agent.");
    const task = opsStateRef.current.cards.find((candidate) => candidate.id === card.id);
    if (!task) throw new Error("This Ops task no longer exists.");
    if (task.taskLane?.closedAt) {
      throw new Error(`The task worktree was removed on ${task.taskLane.closedAt}. Create a new task or recover branch ${task.taskLane.branch} manually.`);
    }
    if (task.taskLane) {
      const status = await callCore("git_status", {
        path: project.path,
        includeWorktrees: true,
      });
      const registered = status.worktrees.find((worktree) =>
        workspacePathsEqual(worktree.path, task.taskLane!.worktreePath));
      if (!registered || registered.branch !== task.taskLane.branch) {
        throw new Error(`Task lane ${task.taskLane.branch} is missing or points at a different worktree. Restore ${task.taskLane.worktreePath} before resuming.`);
      }
      const canonicalCwd = canonicalTaskLaneCwd(project.path, status.worktrees, registered.path);
      if (!canonicalCwd || !workspacePathsEqual(task.taskLane.cwd, canonicalCwd)) {
        throw new Error(`Task lane working directory does not match its registered project-relative path: ${task.taskLane.cwd}`);
      }
      const cwdStatus = await callCore("git_status", {
        path: canonicalCwd,
        includeWorktrees: false,
      });
      if (!cwdStatus.pathExists || !cwdStatus.isRepo || cwdStatus.branch !== task.taskLane.branch) {
        throw new Error(`Task lane working directory is missing or branch-mismatched: ${canonicalCwd}`);
      }
      return { cwd: canonicalCwd, worktreePath: registered.path, sharedNonGit: false };
    }
    const status = await callCore("git_status", {
      path: project.path,
      includeWorktrees: false,
    });
    if (!status.isRepo) return { cwd: project.path, sharedNonGit: true };
    const created = await callCore("git_worktree_create", {
      req: { projectPath: project.path, taskId: task.id },
    });
    const timestamp = new Date().toISOString();
    const taskLane = {
      kind: "git-worktree" as const,
      worktreePath: created.worktree.path,
      cwd: created.cwd,
      branch: created.worktree.branch,
      baseCommit: created.baseCommit,
    };
    try {
      await persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((candidate) => candidate.id === task.id
          ? appendOpsTaskEvent({ ...candidate, taskLane }, {
              id: `manual:task-lane:${timestamp}`,
              kind: "update",
              timestamp,
              message: `Created task worktree ${taskLane.branch}`,
            })
          : candidate),
      }));
    } catch (cause) {
      throw new Error(`Task worktree ${taskLane.branch} was created at ${taskLane.worktreePath}, but its Ops binding could not be saved. No agent was started. ${message(cause)}`);
    }
    return { cwd: taskLane.cwd, worktreePath: taskLane.worktreePath, sharedNonGit: false };
  }

  return {
    opsTimerRef, opsRevisionByProjectRef, opsBaseByProjectRef, opsPersistQueueRef, opsProjectionQueueRef,
    queueOpsProjection, adoptOpsState, persistOpsQueued, changeOps, persistOpsImmediately, ensureOpsTaskLane,
  };
}
