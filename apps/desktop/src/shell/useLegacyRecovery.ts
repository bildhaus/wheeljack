import { useEffect, useRef } from "react";
import { appendOpsTaskEvent } from "../opsCoordination";
import { currentRuntimes } from "../state/runtimesStore";
import { projectRef } from "../state/workspaceStore";
import type { Canvas, OpsState, PaneRuntime } from "../types";
import { message } from "../values";
import type { SpawnAgentOptions } from "./types";

interface LegacyRecoveryDeps {
  canvas: Canvas | undefined;
  safeStartupActive: boolean;
  opsState: OpsState;
  persistOpsImmediately: (change: (current: OpsState) => OpsState, waitForProjection?: boolean) => Promise<OpsState>;
  selectedAdapterReady: boolean;
  spawnAgent: (initialPrompt?: string, options?: SpawnAgentOptions) => Promise<boolean>;
  selectedAdapterId: string;
  setError: (nextError: string) => void;
  runtimes: Record<string, PaneRuntime>;
}

/** Runs one agent to recover tasks saved before results were reconciled automatically. */
export function useLegacyRecovery({
  canvas, safeStartupActive, opsState, persistOpsImmediately, selectedAdapterReady, spawnAgent,
  selectedAdapterId, setError, runtimes,
}: LegacyRecoveryDeps) {
  const legacyRecoverySpawnPendingRef = useRef(new Set<string>());
  const legacyRecoveryCompletionPendingRef = useRef(new Set<string>());
  const legacyRecoveryRuntimeRef = useRef(new Map<string, string>());

  useEffect(() => {
    const activeProject = projectRef.current;
    if (!activeProject || !canvas || safeStartupActive) return;
    const recoveryCards = opsState.cards.filter((card) =>
      (card.reconciliation?.status === "awaiting_repair"
        && card.reconciliation.reason === "legacy_recovery")
      || (card.reconciliation?.status === "retrying"
        && card.reconciliation.message?.includes("project recovery must resolve it without discarding files.")));
    if (!recoveryCards.length) return;
    const recoveryCardIds = new Set(recoveryCards.map((card) => card.id));
    const recoveryEvent = recoveryCards
      .flatMap((card) => card.events ?? [])
      .filter((event) => event.id.startsWith("automatic:legacy-recovery:"))
      .sort((left, right) => left.timestamp.localeCompare(right.timestamp))
      .at(-1);
    const recoveryCompleted = recoveryEvent && recoveryCards
      .flatMap((card) => card.events ?? [])
      .some((event) => event.id.startsWith("automatic:legacy-recovery-complete:")
        && event.targetId === recoveryEvent.targetId
        && event.timestamp >= recoveryEvent.timestamp);
    const recoveryRuntimeId = legacyRecoveryRuntimeRef.current.get(activeProject.id)
      ?? (!recoveryCompleted ? recoveryEvent?.targetId : undefined);
    const recoveryRuntime = recoveryRuntimeId
      ? currentRuntimes()[recoveryRuntimeId]
      : undefined;
    if (recoveryRuntime && ["starting", "running", "in_progress", "needs_input"].includes(recoveryRuntime.status)) return;
    if (recoveryRuntime?.status === "completed") {
      if (legacyRecoveryCompletionPendingRef.current.has(activeProject.id)) return;
      legacyRecoveryCompletionPendingRef.current.add(activeProject.id);
      const timestamp = new Date().toISOString();
      void persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((card) => recoveryCardIds.has(card.id)
          ? appendOpsTaskEvent({
              ...card,
              reconciliation: {
                status: "queued",
                attempts: 0,
                message: "Project recovery completed; task evidence is ready for reconciliation.",
                updatedAt: timestamp,
              },
            }, {
              id: `automatic:legacy-recovery-complete:${timestamp}:${card.id}`,
              kind: "update",
              timestamp,
              message: "Project recovery completed",
              targetId: recoveryRuntime.nodeId,
            })
          : card),
      })).finally(() => {
        legacyRecoveryCompletionPendingRef.current.delete(activeProject.id);
        legacyRecoveryRuntimeRef.current.delete(activeProject.id);
      });
      return;
    }
    if (recoveryRuntimeId) legacyRecoveryRuntimeRef.current.delete(activeProject.id);
    if (!selectedAdapterReady || legacyRecoverySpawnPendingRef.current.has(activeProject.id)) return;
    legacyRecoverySpawnPendingRef.current.add(activeProject.id);
    const inventory = recoveryCards.map((card) => ({
      id: card.id,
      title: card.title,
      branch: card.taskLane?.branch,
      baseCommit: card.taskLane?.baseCommit,
      worktreePath: card.taskLane?.worktreePath,
    }));
    const prompt = [
      `Recover legacy wheeljack task state for ${activeProject.path}.`,
      "Act as the single project reconciler. Inspect the main checkout, every listed branch, every registered worktree, and every orphan task directory. Preserve all valuable staged, unstaged, untracked, and committed work. Commit uncommitted work on the correct task branch, integrate completed branches into the opened branch in a coherent order, resolve overlaps, and run repository-relevant checks.",
      "Never reset, discard, or overwrite work. Do not delete a task directory unless every file is committed and integrated; archive uncertain copies instead. Treat opened-checkout changes that are not clearly attributable to a listed legacy task as active work, even when they predate your inventory. Also treat files that appear or change after inventory as active concurrent work. Leave active work untouched, do not wait on or commit it, and do not let it block legacy recovery. Finish with a concise recovery report after every legacy artifact is integrated, preserved, or safely archived.",
      `Recovery inventory:\n${JSON.stringify(inventory, null, 2)}`,
    ].join("\n\n");
    void spawnAgent(prompt, { adapterId: selectedAdapterId, origin: {
      autonomyDepth: 0,
      onSpawned: (node) => {
        legacyRecoveryRuntimeRef.current.set(activeProject.id, node.id);
        const timestamp = new Date().toISOString();
        void persistOpsImmediately((current) => ({
          ...current,
          cards: current.cards.map((card) => recoveryCardIds.has(card.id)
            ? appendOpsTaskEvent({
                ...card,
                reconciliation: {
                  ...card.reconciliation,
                  status: "awaiting_repair",
                  attempts: card.reconciliation?.attempts ?? 0,
                  reason: "legacy_recovery",
                  message: `Project recovery is running with ${node.title}.`,
                  updatedAt: timestamp,
                },
              }, card.id === recoveryCards[0].id ? {
                id: `automatic:legacy-recovery:${timestamp}`,
                kind: "assignment",
                timestamp,
                message: `Started one project recovery agent for ${recoveryCards.length} legacy tasks`,
                targetId: node.id,
              } : {
                id: `automatic:legacy-recovery-linked:${timestamp}:${card.id}`,
                kind: "update",
                timestamp,
                message: "Included in project recovery",
                targetId: node.id,
              })
            : card),
        })).catch(() => undefined);
      },
    } }).then((started) => {
      if (!started) legacyRecoveryRuntimeRef.current.delete(activeProject.id);
    }).catch((cause) => {
      legacyRecoveryRuntimeRef.current.delete(activeProject.id);
      setError(`Project recovery could not start: ${message(cause)}`);
    }).finally(() => {
      legacyRecoverySpawnPendingRef.current.delete(activeProject.id);
    });
    // Recovery is one project-scoped agent; card events provide durable restart linkage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canvas, opsState.cards, runtimes, safeStartupActive, selectedAdapterId, selectedAdapterReady]);
}
