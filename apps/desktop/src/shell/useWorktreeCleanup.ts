import { useEffect, useRef, useState, type Dispatch, type SetStateAction, type RefObject } from "react";
import { isTerminalSessionStatus } from "../agentRuntime";
import { callCore } from "../core";
import { type OpsAgentRole, appendOpsTaskEvent } from "../opsCoordination";
import { columnIdForRole, workspacePathsEqual } from "../opsOrchestration";
import { opsCardParticipantIds } from "../opsPresence";
import { opsStateRef } from "../state/opsStore";
import { currentRuntimes } from "../state/runtimesStore";
import { projectRef } from "../state/workspaceStore";
import { taskWorktreeCleanupPrompt } from "../taskWorktrees";
import type {
  Canvas,
  GitStatus,
  OpsCard,
  OpsState,
  OpsSteeringDirective,
  PaneRuntime,
} from "../types";
import { message } from "../values";

interface WorktreeCleanupDeps {
  persistOpsImmediately: (change: (current: OpsState) => OpsState, waitForProjection?: boolean) => Promise<OpsState>;
  setError: (nextError: string) => void;
  requestConfirmation: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
  setGit: Dispatch<SetStateAction<GitStatus | undefined>>;
  startupReady: boolean;
  safeStartupActive: boolean;
  canvas: Canvas | undefined;
  opsRevisionByProjectRef: RefObject<Map<string, number>>;
  opsState: OpsState;
  runtimes: Record<string, PaneRuntime>;
  queueOpsSteering: (card: OpsCard, text: string, metadata?: Pick<OpsSteeringDirective, "kind" | "conflictFiles">) => void;
  autonomousConcurrency: number;
  startAgentForOpsTask: (card: OpsCard, prompt?: string, role?: OpsAgentRole, preserveTaskState?: boolean) => Promise<boolean>;
}

/** Removes finished tasks' worktrees, asking an agent to preserve uncommitted work first. */
export function useWorktreeCleanup({
  persistOpsImmediately, setError, requestConfirmation, setGit, startupReady, safeStartupActive, canvas,
  opsRevisionByProjectRef, opsState, runtimes, queueOpsSteering, autonomousConcurrency, startAgentForOpsTask,
}: WorktreeCleanupDeps) {
  const [cleanupRetryVersion, setCleanupRetryVersion] = useState(0);
  const [taskWorkspaceSweepVersion, setTaskWorkspaceSweepVersion] = useState(0);
  const taskLaneCleanupIdsRef = useRef(new Set<string>());
  const taskWorkspaceSweepPendingRef = useRef(new Set<string>());
  const taskWorkspaceSweepCompletedRef = useRef(new Set<string>());
  const taskWorkspaceSweepAttemptsRef = useRef(new Map<string, number>());

  const queueOpsTaskLaneCleanup = async (
    card: OpsCard,
    requestedAction: NonNullable<NonNullable<OpsCard["taskLane"]>["cleanup"]>["action"],
  ) => {
    const currentCard = opsStateRef.current.cards.find((candidate) => candidate.id === card.id);
    if (!currentCard?.taskLane || currentCard.taskLane.closedAt) return;
    const timestamp = new Date().toISOString();
    const action = requestedAction;
    await persistOpsImmediately((current) => ({
      ...current,
      cards: current.cards.map((candidate) => candidate.id === card.id && candidate.taskLane
        ? appendOpsTaskEvent({
            ...candidate,
            taskLane: {
              ...candidate.taskLane,
              cleanup: { action, status: "queued", requestedAt: timestamp },
            },
            lastNote: `Queued task worktree cleanup before ${action}.`,
          }, {
            id: `manual:task-lane-cleanup:${timestamp}`,
            kind: "update",
            timestamp,
            message: `Queued task worktree cleanup before ${action}`,
          })
        : candidate),
    }));
  };

  const deleteOpsTask = async (card: OpsCard) => {
    try {
      const currentCard = opsStateRef.current.cards.find((candidate) => candidate.id === card.id);
      if (!currentCard) return;
      if (currentCard.taskLane && !currentCard.taskLane.closedAt) {
        await queueOpsTaskLaneCleanup(currentCard, "delete");
        return;
      }
      await persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.filter((item) => item.id !== card.id),
      }), true);
    } catch (cause) {
      setError(`Could not delete ${card.title}: ${message(cause)}`);
    }
  };

  const archiveDoneOpsTasks = async (cardIds: string[]) => {
    const activeRuntimes = Object.values(currentRuntimes());
    const { archiveDoneOpsCardsSafely } = await import("../opsArchive");
    const requestedIds = new Set(cardIds);
    const selected = opsStateRef.current.cards.filter((card) => requestedIds.has(card.id));
    const hasLiveAgent = (card: OpsCard) => opsCardParticipantIds(card, activeRuntimes).some((id) =>
      activeRuntimes.some((runtime) => runtime.nodeId === id && !isTerminalSessionStatus(runtime.status)));
    const laneCards = selected.filter((card) => card.taskLane && !card.taskLane.closedAt);
    const blockedCards = selected.filter((card) => !card.taskLane && hasLiveAgent(card));
    const immediateIds = selected.filter((card) => !card.taskLane && !hasLiveAgent(card)).map((card) => card.id);
    const timestamp = new Date().toISOString();
    await persistOpsImmediately((state) => {
      const queued = {
        ...state,
        cards: state.cards.map((card) => laneCards.some((candidate) => candidate.id === card.id) && card.taskLane
          ? appendOpsTaskEvent({
              ...card,
              taskLane: {
                ...card.taskLane,
                cleanup: { action: "archive", status: "queued", requestedAt: timestamp },
              },
              lastNote: "Queued task worktree cleanup before archive.",
            }, {
              id: `manual:task-lane-cleanup:${timestamp}:${card.id}`,
              kind: "update",
              timestamp,
              message: "Queued task worktree cleanup before archive",
            })
          : card),
      };
      return immediateIds.length ? archiveDoneOpsCardsSafely(queued, immediateIds, activeRuntimes) : queued;
    }, true);
    if (blockedCards.length) {
      setError(`${blockedCards.length} completed ${blockedCards.length === 1 ? "task still has" : "tasks still have"} an active agent without a task worktree.`);
    }
  };

  const restoreArchivedOpsTasks = async (cardIds: string[]) => {
    const { restoreArchivedOpsCards } = await import("../opsArchive");
    await persistOpsImmediately((state) => restoreArchivedOpsCards(state, cardIds), true);
  };

  const removeOpsTaskLane = async (card: OpsCard) => {
    if (!card.taskLane || card.taskLane.closedAt) return;
    const cleanup = card.taskLane.cleanup;
    if (!cleanup && !await requestConfirmation(
      `Resolve and remove ${card.taskLane.branch}?`,
      "wheeljack will remove the worktree as soon as it is clean. If it has local changes, the owning agent will preserve and commit valuable work first. The Git branch and task history remain available.",
    )) return;
    try {
      await queueOpsTaskLaneCleanup(card, cleanup?.action ?? "remove");
    } catch (cause) {
      setError(`Could not queue cleanup for ${card.taskLane.branch}: ${message(cause)}`);
    }
  };

  const setTaskLaneCleanupStatus = async (
    cardId: string,
    status: "queued" | "resolving" | "blocked",
    detail?: string,
    retryAt?: string,
    attempts?: number,
    requiresIntegration?: boolean,
  ) => {
    await persistOpsImmediately((current) => ({
      ...current,
      cards: current.cards.map((card) => card.id === cardId && card.taskLane?.cleanup
        ? {
            ...card,
            report: requiresIntegration === true ? undefined : card.report,
            reconciliation: requiresIntegration === true ? undefined : card.reconciliation,
            taskLane: {
              ...card.taskLane,
              cleanup: {
                ...card.taskLane.cleanup,
                status,
                message: detail,
                retryAt,
                attempts: attempts ?? card.taskLane.cleanup.attempts,
                requiresIntegration: requiresIntegration ?? card.taskLane.cleanup.requiresIntegration,
              },
            },
            lastNote: detail ?? card.lastNote,
          }
        : card),
    }));
  };

  const retryTaskLaneCleanup = async (cardId: string, detail: string) => {
    const cleanup = opsStateRef.current.cards.find((card) => card.id === cardId)?.taskLane?.cleanup;
    if (!cleanup) return;
    const attempts = (cleanup.attempts ?? 0) + 1;
    const retryDelay = attempts < 6
      ? Math.min(60_000, 1_000 * 2 ** Math.max(0, attempts - 1))
      : 5 * 60_000;
    const retryAt = new Date(Date.now() + retryDelay).toISOString();
    await setTaskLaneCleanupStatus(cardId, "queued", detail, retryAt, attempts);
  };

  const finalizeTaskLaneCleanup = async (
    card: OpsCard,
    registered: boolean,
    projectId: string,
    removedByProjectSweep = false,
  ) => {
    const currentCard = opsStateRef.current.cards.find((candidate) => candidate.id === card.id);
    const lane = currentCard?.taskLane;
    const cleanup = lane?.cleanup;
    const activeProject = projectRef.current;
    if (!currentCard || !lane || lane.closedAt || !cleanup || activeProject?.id !== projectId) return;
    let nextGit: GitStatus | undefined;
    if (registered) {
      const removed = await callCore("git_worktree_remove", {
        req: {
          projectPath: activeProject.path,
          worktreePath: lane.worktreePath,
          expectedBranch: lane.branch,
        },
      });
      nextGit = removed.status;
    }
    if (projectRef.current?.id !== projectId) return;
    const timestamp = new Date().toISOString();
    const note = registered
      ? `Removed task worktree; branch ${lane.branch} was preserved.`
      : removedByProjectSweep
        ? `Removed residual task workspace; branch ${lane.branch} was preserved.`
        : `Detached stale task lane ${lane.branch}; its unregistered path was left untouched.`;
    const { archiveDoneOpsCards } = cleanup.action === "archive" ? await import("../opsArchive") : { archiveDoneOpsCards: undefined };
    await persistOpsImmediately((current) => {
      const closed = {
        ...current,
        cards: current.cards.map((candidate) => candidate.id === card.id && candidate.taskLane
          ? appendOpsTaskEvent({
              ...candidate,
              taskLane: { ...candidate.taskLane, closedAt: timestamp, cleanup: undefined },
              lastNote: note,
            }, {
              id: `automatic:task-lane-closed:${timestamp}`,
              kind: "update",
              timestamp,
              message: note,
            })
          : candidate),
      };
      if (cleanup.action === "delete") {
        return { ...closed, cards: closed.cards.filter((candidate) => candidate.id !== card.id) };
      }
      if (cleanup.action === "archive") return archiveDoneOpsCards!(closed, [card.id]);
      return closed;
    }, true);
    if (nextGit) setGit(nextGit);
  };

  useEffect(() => {
    const activeProject = projectRef.current;
    if (!startupReady || safeStartupActive || !activeProject || canvas?.projectId !== activeProject.id) return;
    if (!opsRevisionByProjectRef.current.has(activeProject.id)
      || taskWorkspaceSweepPendingRef.current.has(activeProject.id)
      || taskWorkspaceSweepCompletedRef.current.has(activeProject.id)) return;
    const projectId = activeProject.id;
    const projectPath = activeProject.path;
    const attempts = (taskWorkspaceSweepAttemptsRef.current.get(projectId) ?? 0) + 1;
    taskWorkspaceSweepAttemptsRef.current.set(projectId, attempts);
    taskWorkspaceSweepPendingRef.current.add(projectId);
    const protectedPaths = [...opsState.cards, ...(opsState.archivedCards ?? [])]
      .flatMap((card) => card.taskLane && !card.taskLane.closedAt && !card.taskLane.cleanup
        ? [card.taskLane.worktreePath]
        : []);
    void callCore("git_task_workspaces_cleanup", {
      req: { projectPath, protectedPaths },
    }).then(async (result) => {
      if (projectRef.current?.id !== projectId) return;
      setGit(result.status);
      const removedPaths = [...result.removedWorktrees, ...result.removedResidualDirectories];
      for (const card of opsStateRef.current.cards) {
        if (!card.taskLane?.cleanup) continue;
        const removed = removedPaths.some((path) =>
          workspacePathsEqual(path, card.taskLane!.worktreePath));
        const registered = result.status.worktrees.some((worktree) =>
          workspacePathsEqual(worktree.path, card.taskLane!.worktreePath));
        const pathExists = removed || registered
          ? true
          : (await callCore("git_status", {
              path: card.taskLane.worktreePath,
              includeWorktrees: false,
            })).pathExists;
        if (removed || (!registered && !pathExists)) {
          await finalizeTaskLaneCleanup(card, false, projectId, true);
        }
      }
      const retryable = result.preserved.some((item) => item.retryable);
      if (!retryable || attempts >= 6) {
        taskWorkspaceSweepCompletedRef.current.add(projectId);
        return;
      }
      window.setTimeout(() => {
        if (projectRef.current?.id === projectId) {
          setCleanupRetryVersion((current) => current + 1);
        }
      }, Math.min(60_000, 1_000 * 2 ** (attempts - 1)));
    }).catch((cause) => {
      if (projectRef.current?.id !== projectId || attempts >= 6) {
        taskWorkspaceSweepCompletedRef.current.add(projectId);
        if (projectRef.current?.id === projectId) {
          setError(`Could not reconcile task workspaces: ${message(cause)}`);
        }
        return;
      }
      window.setTimeout(() => {
        if (projectRef.current?.id === projectId) {
          setCleanupRetryVersion((current) => current + 1);
        }
      }, Math.min(60_000, 1_000 * 2 ** (attempts - 1)));
    }).finally(() => taskWorkspaceSweepPendingRef.current.delete(projectId));
    // Project task workspaces reconcile once after durable Ops state loads, with bounded retries.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas?.projectId, cleanupRetryVersion, safeStartupActive, startupReady, taskWorkspaceSweepVersion]);

  useEffect(() => {
    const doneColumnIds = new Set(opsState.columns.filter((column) => column.role === "done").map((column) => column.id));
    const candidate = opsState.cards.find((card) =>
      doneColumnIds.has(card.columnId)
      && card.reconciliation?.status === "integrated"
      && Boolean(card.taskLane && !card.taskLane.closedAt && !card.taskLane.cleanup));
    if (!candidate) return;
    void queueOpsTaskLaneCleanup(candidate, "remove").catch((cause) => setError(`Could not queue automatic workspace cleanup: ${message(cause)}`));
    // Reconciled tasks own no long-lived worker workspace.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opsState.cards, opsState.columns]);

  useEffect(() => {
    const retryAt = opsState.cards.flatMap((card) => card.taskLane?.cleanup?.status === "queued" && card.taskLane.cleanup.retryAt
      ? [Date.parse(card.taskLane.cleanup.retryAt)]
      : []).filter(Number.isFinite).sort((left, right) => left - right)[0];
    if (retryAt === undefined) return;
    const timer = window.setTimeout(() => setCleanupRetryVersion((current) => current + 1), Math.max(0, retryAt - Date.now()));
    return () => window.clearTimeout(timer);
  }, [cleanupRetryVersion, opsState.cards]);

  useEffect(() => {
    const activeProject = projectRef.current;
    const now = new Date().toISOString();
    const candidates = opsState.cards.filter((card) => card.taskLane?.cleanup
      && !card.taskLane.closedAt
      && card.taskLane.cleanup.status !== "blocked"
      && (!card.taskLane.cleanup.retryAt || card.taskLane.cleanup.retryAt <= now));
    if (!activeProject || !candidates.length) return;
    const runtimeValues = Object.values(runtimes);
    const participantRuntimes = (card: OpsCard) => opsCardParticipantIds(card, runtimeValues)
      .flatMap((id) => runtimeValues.filter((runtime) => runtime.nodeId === id && !isTerminalSessionStatus(runtime.status)));
    const cleanupRuntimeCount = candidates.filter((card) => opsCardParticipantIds(card, runtimeValues).some((id) =>
      runtimeValues.some((runtime) => runtime.nodeId === id && !isTerminalSessionStatus(runtime.status)))).length;
    const candidate = candidates.find((card) =>
      !taskLaneCleanupIdsRef.current.has(card.id)
      && (card.taskLane?.cleanup?.status === "queued" || participantRuntimes(card).length === 0));
    if (!candidate?.taskLane?.cleanup) return;
    taskLaneCleanupIdsRef.current.add(candidate.id);
    void (async () => {
      const status = await callCore("git_status", { path: activeProject.path, includeWorktrees: true });
      if (projectRef.current?.id !== activeProject.id) return;
      setGit(status);
      const latest = opsStateRef.current.cards.find((card) => card.id === candidate.id);
      if (!latest?.taskLane?.cleanup || latest.taskLane.closedAt) return;
      const currentRuntimeValues = Object.values(currentRuntimes());
      const participants = opsCardParticipantIds(latest, currentRuntimeValues)
        .flatMap((id) => currentRuntimeValues.filter((runtime) => runtime.nodeId === id && !isTerminalSessionStatus(runtime.status)));
      const registered = status.worktrees.find((worktree) => workspacePathsEqual(worktree.path, latest.taskLane!.worktreePath));
      if (registered && registered.branch !== latest.taskLane.branch) {
        await setTaskLaneCleanupStatus(latest.id, "blocked", `Task lane expected ${latest.taskLane.branch}, but ${registered.branch} is registered at its path.`);
        return;
      }
      if ((!registered || !registered.dirty) && participants.length === 0) {
        const requiresIntegration = latest.taskLane.cleanup.action === "remove" && latest.taskLane.cleanup.requiresIntegration;
        if (requiresIntegration && registered) {
          if (latest.reconciliation?.status === "needs_human") return;
          if (!latest.report) {
            const timestamp = new Date().toISOString();
            await persistOpsImmediately((current) => ({
              ...current,
              cards: current.cards.map((candidate) => candidate.id === latest.id
                ? appendOpsTaskEvent({
                    ...candidate,
                    columnId: columnIdForRole(current, "review"),
                    report: {
                      status: "reported",
                      summary: "Task workspace cleanup finished.",
                      evidence: "The cleanup agent exited and the task worktree is clean; repository reconciliation is pending.",
                      checks: [],
                      risks: [],
                      reportedAt: timestamp,
                    },
                    reconciliation: { status: "queued", attempts: candidate.reconciliation?.attempts ?? 0, message: "Clean task commits are ready for automatic reconciliation.", updatedAt: timestamp },
                  }, {
                    id: `automatic:cleanup-report:${latest.id}:${timestamp}`,
                    kind: "handoff",
                    timestamp,
                    message: "Recovered cleanup completion from the clean task worktree.",
                  })
                : candidate),
            }));
            return;
          }
          if (latest.reconciliation?.status !== "integrated") return;
        }
        await finalizeTaskLaneCleanup(latest, Boolean(registered), activeProject.id);
        return;
      }
      if (latest.taskLane.cleanup.status === "queued" && participants.length > 0) {
        queueOpsSteering(latest, taskWorktreeCleanupPrompt(latest));
        const retryAt = new Date(Date.now() + 5_000).toISOString();
        await setTaskLaneCleanupStatus(latest.id, "resolving", undefined, retryAt, undefined, latest.taskLane.cleanup.action === "remove");
        return;
      }
      if (latest.taskLane.cleanup.status === "queued" && registered?.dirty && cleanupRuntimeCount < Math.max(1, autonomousConcurrency)) {
        const retryAt = new Date(Date.now() + 5_000).toISOString();
        await setTaskLaneCleanupStatus(latest.id, "resolving", undefined, retryAt, undefined, latest.taskLane.cleanup.action === "remove");
        const resolvingCard = opsStateRef.current.cards.find((card) => card.id === latest.id) ?? latest;
        const started = await startAgentForOpsTask(resolvingCard, taskWorktreeCleanupPrompt(resolvingCard), "worker", true);
        if (!started) await retryTaskLaneCleanup(latest.id, "No task agent was available to resolve this dirty worktree.");
        return;
      }
      if (latest.taskLane.cleanup.status === "resolving" && participants.length === 0 && registered?.dirty) {
        await retryTaskLaneCleanup(latest.id, "The cleanup agent finished, but the task worktree still has local changes.");
      }
    })().catch((cause) => {
      void retryTaskLaneCleanup(candidate.id, `Could not resolve task worktree: ${message(cause)}`).catch(() => undefined);
    }).finally(() => taskLaneCleanupIdsRef.current.delete(candidate.id));
    // Cleanup is driven entirely by durable lane intent plus runtime transitions.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autonomousConcurrency, cleanupRetryVersion, opsState, runtimes]);

  return {
    setTaskWorkspaceSweepVersion, taskWorkspaceSweepCompletedRef, taskWorkspaceSweepAttemptsRef,
    queueOpsTaskLaneCleanup, deleteOpsTask, archiveDoneOpsTasks, restoreArchivedOpsTasks, removeOpsTaskLane,
  };
}
