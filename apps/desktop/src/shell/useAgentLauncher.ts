import { useRef, type Dispatch, type SetStateAction, type RefObject } from "react";
import { isAdapterReady } from "../adapterReadiness";
import { reserveAgentCallsign } from "../agentIdentity";
import { agentLaunchConfig, agentReadinessArgs, defaultAgentProfiles } from "../agentSettings";
import { botInput, botProfileForLaunch, botStandingPrompt } from "../bots";
import { callCore } from "../core";
import { appendOpsTaskEvent, applyOpsOrchestration, rollbackOptimisticOpsAgentStart } from "../opsCoordination";
import { coordinationBoardSyncRequest, opsTaskAgentPrompt } from "../opsPrompts";
import { type LayoutViewport, type PanePlacement, buildSmartLayout, insertPane, leaves, removePane } from "../splitTree";
import { opsStateRef } from "../state/opsStore";
import { currentRuntimes, setRuntimes } from "../state/runtimesStore";
import { canvasRef, focusedPaneIdRef, layoutModeRef, layoutRef, nodesRef, projectRef, setNodes } from "../state/workspaceStore";
import type {
  Adapter,
  AgentMessage,
  AgentProfile,
  BotProfile,
  Canvas,
  CanvasNode,
  JsonObject,
  LayoutMode,
  OpsCard,
  OpsOrchestrationAction,
  OpsState,
  PaneRuntime,
  Project,
  Session,
  SplitNode,
} from "../types";
import { message, stringValue } from "../values";
import { createShell, nextZIndex, persistNode, readLayoutViewport } from "./panes";
import { listSessions } from "./transcripts";
import type { SpawnAgentOptions } from "./types";

interface AgentLauncherDeps {
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: (nextError: string) => void;
  zoomedPaneId: string | null;
  stageRef: RefObject<HTMLDivElement | null>;
  layoutViewportRef: RefObject<LayoutViewport>;
  applyLayout: (root: SplitNode | null, focus: string | null, mode?: LayoutMode) => void;
  setZoomedPaneId: Dispatch<SetStateAction<string | null>>;
  setSessions: Dispatch<SetStateAction<Session[]>>;
  terminalWrite: (runtime: PaneRuntime, data: string | Uint8Array) => void;
  rollbackOptimisticPane: (nodeId: string, previousZoomedPaneId: string | null) => void;
  canvas: Canvas | undefined;
  nodes: CanvasNode[];
  agentPrompt: string;
  selectedAdapterId: string;
  project: Project | undefined;
  adapters: Adapter[];
  agentProfiles: AgentProfile[];
  canvases: Canvas[];
  setChatViews: Dispatch<SetStateAction<Set<string>>>;
  setAgentPrompt: Dispatch<SetStateAction<string>>;
  changeOps: (change: (current: OpsState) => OpsState) => void;
  persistOpsImmediately: (change: (current: OpsState) => OpsState, waitForProjection?: boolean) => Promise<OpsState>;
  ensureOpsTaskLane: (card: OpsCard) => Promise<{ cwd: string; worktreePath?: string; sharedNonGit: boolean; }>;
  setBots: Dispatch<SetStateAction<BotProfile[]>>;
  scheduleStructuredParse: (runtime: PaneRuntime, lines: string[]) => void;
  runtimes: Record<string, PaneRuntime>;
  nodeById: { [k: string]: CanvasNode; };
  requestConfirmation: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
  flushAgentComposition: (nodeId: string) => Promise<void>;
  writeQueuesRef: RefObject<Record<string, Promise<unknown>>>;
}

/** Opens and closes panes: agents, shells and data panes. */
export function useAgentLauncher({
  setBusy, setError, zoomedPaneId, stageRef, layoutViewportRef, applyLayout, setZoomedPaneId, setSessions,
  terminalWrite, rollbackOptimisticPane, canvas, nodes, agentPrompt, selectedAdapterId, project, adapters,
  agentProfiles, canvases, setChatViews, setAgentPrompt, changeOps, persistOpsImmediately, ensureOpsTaskLane,
  setBots, scheduleStructuredParse, runtimes, nodeById, requestConfirmation, flushAgentComposition,
  writeQueuesRef,
}: AgentLauncherDeps) {
  const pendingAgentCallsignsRef = useRef(new Set<string>());

  const spawnShell = async (
    placement: PanePlacement = "auto",
    targetPaneId = focusedPaneIdRef.current,
    initialCommand?: string,
  ): Promise<boolean> => {
    const activeCanvas = canvasRef.current;
    const activeProject = projectRef.current;
    if (!activeCanvas || !activeProject) return false;
    setBusy(true);
    setError("");
    const nodeId = `node_${crypto.randomUUID().replaceAll("-", "")}`;
    const timestamp = new Date().toISOString();
    const nodeCount = nodesRef.current.length;
    const title = `Shell ${nodeCount + 1}`;
    const previousZoomedPaneId = zoomedPaneId;
    const optimisticNode: CanvasNode = {
      id: nodeId,
      canvasId: activeCanvas.id,
      kind: "shell_terminal",
      title,
      x: 0,
      y: 0,
      width: 600,
      height: 360,
      zIndex: nodeCount + 1,
      data: {
        adapterId: "generic-shell",
        adapterName: "Shell",
        sessionId: `pending:${nodeId}`,
        status: "starting",
        cwd: activeProject.path,
        transport: "pty",
      },
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const optimisticRuntime: PaneRuntime = {
      nodeId,
      sessionId: `pending:${nodeId}`,
      historySessionId: `pending:${nodeId}`,
      adapterId: "generic-shell",
      structured: false,
      startedAt: timestamp,
      status: "starting",
      transcript: "Starting shell…",
      structuredLines: [],
      messages: [],
    };
    const optimisticLayout = insertPane(
      layoutRef.current,
      targetPaneId,
      nodeId,
      layoutModeRef.current,
      placement,
      readLayoutViewport(stageRef.current, layoutViewportRef.current),
    );
    setNodes((current) => [...current, optimisticNode]);
    setRuntimes((current) => ({ ...current, [nodeId]: optimisticRuntime }));
    applyLayout(optimisticLayout.root, nodeId, optimisticLayout.mode);
    if (zoomedPaneId) setZoomedPaneId(nodeId);
    try {
      const created = await createShell(activeCanvas, activeProject, nodeCount + 1, nodeId);
      setNodes((current) => current.map((candidate) => candidate.id === nodeId ? created.node : candidate));
      setRuntimes((current) => ({ ...current, [nodeId]: created.runtime }));
      setSessions((current) => [created.session, ...current]);
      if (initialCommand) terminalWrite(created.runtime, `${initialCommand}\r`);
      return true;
    } catch (cause) {
      rollbackOptimisticPane(nodeId, previousZoomedPaneId);
      setError(message(cause));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const spawnDataPane = async (
    kind: "markdown_note" | "task_checklist" | "browser_preview",
    placement: PanePlacement = "auto",
    targetPaneId = focusedPaneIdRef.current,
  ) => {
    if (!canvas) return;
    const details = {
      markdown_note: { label: "Note", data: { markdown: "" } },
      task_checklist: { label: "Checklist", data: { items: [] } },
      browser_preview: { label: "Browser Preview", data: { url: "" } },
    }[kind];
    setBusy(true);
    setError("");
    const timestamp = new Date().toISOString();
    const nodeId = `node_${crypto.randomUUID().replaceAll("-", "")}`;
    const optimisticNode: CanvasNode = {
      id: nodeId,
      canvasId: canvas.id,
      kind,
      title: `${details.label} ${nodes.filter((item) => item.kind === kind).length + 1}`,
      x: 0,
      y: 0,
      width: 600,
      height: 360,
      zIndex: nextZIndex(nodes),
      data: details.data,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const optimisticLayout = insertPane(
      layoutRef.current,
      targetPaneId,
      nodeId,
      layoutModeRef.current,
      placement,
      readLayoutViewport(stageRef.current, layoutViewportRef.current),
    );
    setNodes((current) => [...current, optimisticNode]);
    applyLayout(optimisticLayout.root, nodeId, optimisticLayout.mode);
    try {
      const saved = await callCore("canvas_upsert_node", {
        canvasId: canvas.id,
        node: optimisticNode,
      });
      setNodes((current) => current.map((candidate) => candidate.id === nodeId ? saved : candidate));
    } catch (cause) {
      rollbackOptimisticPane(nodeId, zoomedPaneId);
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  const spawnAgent = async (initialPrompt = agentPrompt, {
    task: opsTask,
    displayPrompt = initialPrompt,
    role: opsRole = "worker",
    adapterId: adapterIdOverride,
    origin,
    placement = "auto",
    bot,
    preserveTaskState = false,
    intent = "code",
  }: SpawnAgentOptions = {}): Promise<boolean> => {
    const launchAdapterId = bot?.snapshot.launch.adapterId ?? adapterIdOverride ?? selectedAdapterId;
    if (!canvas || !project || !launchAdapterId) return false;
    let adapter = adapters.find((candidate) => candidate.id === launchAdapterId);
    const baseProfile = agentProfiles.find((candidate) => candidate.adapterId === launchAdapterId)
      ?? defaultAgentProfiles().find((candidate) => candidate.adapterId === launchAdapterId);
    const profile = botProfileForLaunch(baseProfile, bot?.snapshot);
    const launchConfig = agentLaunchConfig(profile, project.agentAccess, intent);
    const readinessArgs = agentReadinessArgs(profile, project.agentAccess, intent);
    if (adapter && bot) {
      try {
        const probe = await callCore("adapter_probe", {
          adapterId: launchAdapterId,
          ...launchConfig,
        });
        adapter = { ...adapter, probe };
      } catch (cause) {
        setError(`Could not check ${bot.snapshot.name}: ${message(cause)}`);
        return false;
      }
    }
    if (!adapter || !isAdapterReady(adapter, readinessArgs)) {
      setError(`${adapter?.displayName ?? launchAdapterId} is not ready. Open Settings, rescan, and complete any sign-in or verification step.`);
      return false;
    }
    setBusy(true);
    setError("");
    const nodeId = `node_${crypto.randomUUID().replaceAll("-", "")}`;
    const callsignCanvases = canvases.map((candidate) => candidate.id === canvas.id
      ? { ...candidate, nodes: nodesRef.current }
      : candidate);
    const nodeTitle = reserveAgentCallsign(callsignCanvases, pendingAgentCallsignsRef.current);
    const initialMessages: AgentMessage[] = initialPrompt.trim()
      ? [{ id: crypto.randomUUID(), role: "user", kind: "message", text: displayPrompt.trim() }]
      : [];
    const timestamp = new Date().toISOString();
    const optimisticOpsCard = opsTask
      ? opsStateRef.current.cards.find((card) => card.id === opsTask.id)
      : undefined;
    const optimisticOpsAction = preserveTaskState ? "maintenance" : opsRole === "reviewer" ? "review" : "assign";
    const optimisticOpsEventId = opsTask
      ? `manual:${optimisticOpsAction}:${timestamp}:${nodeId}`
      : undefined;
    const pendingSessionId = `pending:${nodeId}`;
    const previousZoomedPaneId = zoomedPaneId;
    const optimisticNode: CanvasNode = {
      id: nodeId,
      canvasId: canvas.id,
      kind: "agent_terminal",
      title: nodeTitle,
      x: 0,
      y: 0,
      width: 600,
      height: 360,
      zIndex: nextZIndex(nodes),
      data: {
        adapterId: launchAdapterId,
        adapterName: adapter.displayName,
        sessionId: pendingSessionId,
        status: "starting",
        transport: "structured",
        protocol: adapter.streaming?.preferred?.protocol,
        taskId: opsTask?.id,
        taskRole: opsTask ? opsRole : undefined,
        autoCloseTaskAgent: Boolean(opsTask),
        preserveTaskState,
        parentAgentId: origin?.parentNodeId,
        parentSessionId: origin?.parentSessionId,
        autonomyDepth: origin?.autonomyDepth ?? 0,
        botSnapshot: bot?.snapshot as unknown as JsonObject | undefined,
        specialistRolePending: Boolean(bot && !initialPrompt.trim()),
      },
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const optimisticRuntime: PaneRuntime = {
      nodeId,
      sessionId: pendingSessionId,
      historySessionId: pendingSessionId,
      adapterId: launchAdapterId,
      structured: true,
      startedAt: timestamp,
      protocol: adapter.streaming?.preferred?.protocol,
      status: "starting",
      statusSummary: opsTask ? "Preparing task workspace…" : "Connecting to agent…",
      transcript: "",
      structuredLines: [],
      messages: initialMessages,
      turnStartLine: initialPrompt.trim() ? 0 : undefined,
      botProfileId: bot?.snapshot.profileId,
    };
    const optimisticLayout = insertPane(
      layoutRef.current,
      focusedPaneIdRef.current,
      nodeId,
      layoutModeRef.current,
      placement,
      readLayoutViewport(stageRef.current, layoutViewportRef.current),
    );
    setNodes((current) => [...current, optimisticNode]);
    setRuntimes((current) => ({ ...current, [nodeId]: optimisticRuntime }));
    setChatViews((current) => new Set(current).add(nodeId));
    setAgentPrompt("");
    applyLayout(optimisticLayout.root, nodeId, optimisticLayout.mode);
    if (zoomedPaneId) setZoomedPaneId(nodeId);
    if (optimisticOpsCard) {
      changeOps((current) => preserveTaskState ? {
        ...current,
        cards: current.cards.map((card) => card.id === optimisticOpsCard.id
          ? appendOpsTaskEvent({
              ...card,
              taskLane: card.taskLane?.cleanup ? {
                ...card.taskLane,
                cleanup: { ...card.taskLane.cleanup, agentId: nodeId },
              } : card.taskLane,
            }, {
              id: optimisticOpsEventId!,
              kind: "assignment",
              timestamp,
              message: `Assigned ${nodeTitle} to resolve task worktree cleanup`,
              targetId: nodeId,
            })
          : card),
      } : applyOpsOrchestration(
        current,
        optimisticOpsCard.id,
        optimisticOpsAction as OpsOrchestrationAction,
        nodeId,
        nodeTitle,
        timestamp,
      ));
    }
    let session: Session | undefined;
    let persisted = false;
    try {
      if (optimisticOpsCard && optimisticOpsAction === "assign") {
        // The core may be starting the same queued task. Whoever saves first owns it.
        const saved = await persistOpsImmediately((current) => current);
        if (!saved.cards.find((card) => card.id === optimisticOpsCard.id)?.assigneeIds.includes(nodeId)) {
          throw new Error("Another agent has already started this task.");
        }
      }
      const workspace = opsTask
        ? await ensureOpsTaskLane(opsTask)
        : { cwd: project.path, sharedNonGit: false };
      const coordination = opsTask
        ? await callCore("coordination_board_sync", { req: coordinationBoardSyncRequest(
            opsStateRef.current,
            project.path,
            currentRuntimes(),
            nodesRef.current,
            [nodeTitle],
          ) })
        : undefined;
      const taskPrompt = opsTask && coordination
        ? opsTaskAgentPrompt(initialPrompt, opsTask, opsRole, project.path, coordination, nodeTitle)
        : initialPrompt;
      const launchPrompt = taskPrompt.trim()
        ? botStandingPrompt(taskPrompt, bot?.snapshot)
        : taskPrompt;
      session = await callCore("agent_structured_spawn", {
        req: {
          nodeId,
          nodeTitle,
          adapterId: launchAdapterId,
          intent,
          canvasId: canvas.id,
          taskId: opsTask?.id,
          taskTitle: opsTask?.title,
          parentSessionId: origin?.parentSessionId,
          autonomyDepth: origin?.autonomyDepth ?? 0,
          cwd: workspace.cwd,
          prompt: launchPrompt.trim(),
          ...launchConfig,
        },
      });
      const node = await persistNode(canvas, {
        nodeId,
        title: nodeTitle,
        kind: "agent_terminal",
        adapterId: launchAdapterId,
        adapterName: adapter?.displayName ?? launchAdapterId,
        session,
        transport: "structured",
        protocol: session.protocol ?? adapter?.streaming?.preferred?.protocol,
        messages: initialMessages,
        taskId: opsTask?.id,
        taskRole: opsTask ? opsRole : undefined,
        autoCloseTaskAgent: Boolean(opsTask),
        preserveTaskState,
        parentAgentId: origin?.parentNodeId,
        parentSessionId: origin?.parentSessionId,
        autonomyDepth: origin?.autonomyDepth ?? 0,
        botSnapshot: bot?.snapshot,
        specialistRolePending: Boolean(bot && !initialPrompt.trim()),
        zIndex: nextZIndex(nodes),
      });
      persisted = true;
      const runtime: PaneRuntime = {
        nodeId,
        sessionId: session.id,
        historySessionId: session.id,
        adapterId: launchAdapterId,
        structured: true,
        protocol: session.protocol ?? adapter?.streaming?.preferred?.protocol,
        capabilities: session.capabilities,
        runtimeInstanceId: session.runtimeInstanceId ?? session.id,
        startedAt: session.startedAt ?? undefined,
        endedAt: session.endedAt ?? undefined,
        protocolSequence: 0,
        status: initialPrompt.trim() ? "running" : "ready",
        intent: session.intent ?? intent,
        promptDeliveries: [],
        transcript: "",
        structuredLines: [],
        messages: initialMessages,
        turnStartLine: initialPrompt.trim() ? 0 : undefined,
        historyHasMore: false,
        botProfileId: bot?.snapshot.profileId,
      };
      setNodes((current) => current.map((candidate) => candidate.id === nodeId ? node : candidate));
      setRuntimes((current) => ({ ...current, [nodeId]: runtime }));
      setSessions((current) => session ? [session, ...current] : current);
      origin?.onSpawned?.(node, session);
      if (bot?.profile) {
        void callCore("bot_upsert", {
          bot: botInput(bot.profile),
          recordLaunch: true,
        }).then((updated) => setBots((current) => current.map((item) => item.id === updated.id ? updated : item)))
          .catch((cause) => setError(`Agent started, but bot activity could not be recorded: ${message(cause)}`));
      }
      if (opsTask && workspace.sharedNonGit) {
        changeOps((current) => {
          const timestamp = new Date().toISOString();
          return {
            ...current,
            cards: current.cards.map((card) => card.id === opsTask.id
              ? appendOpsTaskEvent({
                  ...card,
                  lastNote: "Started in the shared checkout because this project is not a Git repository.",
                }, {
                  id: `manual:shared-non-git:${timestamp}`,
                  kind: "update",
                  timestamp,
                  message: "Started in shared checkout (non-Git project)",
                })
              : card),
          };
        });
      }
      void (async () => {
        for (let attempt = 0; attempt < 20; attempt++) {
          if (attempt) await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
          const recovered = await callCore("session_transcript_page", {
            sessionId: runtime.sessionId,
            limit: 500,
          }).catch(() => undefined);
          const lines = recovered?.text.split(/\r?\n/).filter(Boolean) ?? [];
          if (!lines.some((line) => line.trimStart().startsWith("{"))) continue;
          const hydratedRuntime = {
            ...runtime,
            transcript: recovered!.text,
            structuredLines: lines,
            protocolSequence: recovered?.endSeq ?? lines.length,
            historyBeforeSeq: recovered?.startSeq ?? undefined,
            historyHasMore: recovered?.hasMore ?? false,
          };
          setRuntimes((current) => current[nodeId]?.sessionId === runtime.sessionId ? ({
            ...current,
            [nodeId]: {
              ...current[nodeId],
              transcript: recovered!.text,
              structuredLines: lines,
              protocolSequence: recovered?.endSeq ?? lines.length,
              historyBeforeSeq: recovered?.startSeq ?? undefined,
              historyHasMore: recovered?.hasMore ?? false,
            },
          }) : current);
          scheduleStructuredParse(hydratedRuntime, lines);
          return;
        }
      })();
      return true;
    } catch (cause) {
      if (session) {
        void callCore("session_kill", { sessionId: session.id, terminationReason: "canceled" }).catch(() => undefined);
      }
      if (persisted) void callCore("canvas_delete_node", { canvasId: canvas.id, nodeId }).catch(() => undefined);
      rollbackOptimisticPane(nodeId, previousZoomedPaneId);
      if (optimisticOpsCard && optimisticOpsEventId) {
        changeOps((current) => rollbackOptimisticOpsAgentStart(
          current,
          optimisticOpsCard,
          nodeId,
          optimisticOpsEventId,
          opsRole,
          preserveTaskState,
        ));
      }
      setError(message(cause));
      return false;
    } finally {
      pendingAgentCallsignsRef.current.delete(nodeTitle);
      setBusy(false);
    }
  };

  /** Takes a pane that no longer exists off the canvas. */
  const dropPane = (nodeId: string) => {
    const prunedRoot = removePane(layoutRef.current, nodeId);
    const nextRoot = layoutModeRef.current === "auto"
      ? buildSmartLayout(
          leaves(prunedRoot),
          readLayoutViewport(stageRef.current, layoutViewportRef.current),
        )
      : prunedRoot;
    const remainingPaneIds = leaves(nextRoot);
    const nextFocus = focusedPaneIdRef.current && remainingPaneIds.includes(focusedPaneIdRef.current)
      ? focusedPaneIdRef.current
      : remainingPaneIds[0] ?? null;
    if (zoomedPaneId === nodeId) setZoomedPaneId(null);
    setNodes((current) => current.filter((node) => node.id !== nodeId));
    setRuntimes((current) => {
      const next = { ...current };
      delete next[nodeId];
      return next;
    });
    applyLayout(nextRoot, nextFocus);
  };

  const closePane = async (nodeId: string) => {
    if (!canvas) return;
    const runtime = runtimes[nodeId];
    const schedulerLeaseId = stringValue(nodeById[nodeId]?.data, "schedulerLeaseId");
    const assignedTask = runtime?.structured
      ? opsStateRef.current.cards.find((card) => card.assigneeIds.includes(nodeId) || card.reviewerId === nodeId)
      : undefined;
    const assignedColumnRole = opsStateRef.current.columns.find((column) => column.id === assignedTask?.columnId)?.role;
    const taskIsComplete = assignedColumnRole === "done";
    if (
      runtime &&
      ["running", "starting", "needs_input"].includes(runtime.status) &&
      !taskIsComplete &&
      !await requestConfirmation(
        assignedTask ? `Close ${nodeById[nodeId]?.title ?? "this agent"} without a handoff?` : `Stop ${nodeById[nodeId]?.title ?? "this session"}?`,
        assignedTask
          ? `This agent still owns “${assignedTask.title}”. Use Prepare handoff from the pane menu first if current progress is not recorded. Closing now preserves task history${assignedTask.taskLane && !assignedTask.taskLane.closedAt ? ", its task worktree, and all lane changes" : ""} and moves it to Needs you.`
          : "This session is still running. Stop the native session and close its workspace pane? Transcript history will be kept.",
      )
    ) return;
    setBusy(true);
    try {
      await flushAgentComposition(nodeId);
      if (runtime?.terminalSessionId) {
        await writeQueuesRef.current[runtime.terminalSessionId]?.catch(() => undefined);
        await callCore("pty_kill", { sessionId: runtime.terminalSessionId }).catch(() => undefined);
        delete writeQueuesRef.current[runtime.terminalSessionId];
      }
      if (runtime?.sessionId) {
        await writeQueuesRef.current[runtime.sessionId]?.catch(() => undefined);
        await callCore("session_kill", {
          sessionId: runtime.sessionId,
          terminationReason: taskIsComplete || runtime.status === "completed" ? "completed" : "canceled",
        });
        delete writeQueuesRef.current[runtime.sessionId];
      }
      if (assignedTask && runtime && !taskIsComplete && ["running", "starting", "needs_input"].includes(runtime.status)) {
        const timestamp = new Date().toISOString();
        changeOps((current) => ({
          ...current,
          cards: current.cards.map((card) => card.id === assignedTask.id
            ? appendOpsTaskEvent({
                ...card,
                agentStatuses: { ...card.agentStatuses, [nodeId]: "disconnected" },
                lastNote: "Agent terminal closed before task completion.",
              }, {
                id: `manual:close:${timestamp}:${nodeId}`,
                kind: "blocker",
                timestamp,
                callsign: nodeId,
                message: "Agent terminal closed before task completion",
              })
            : card),
        }));
      }
      if (schedulerLeaseId) {
        // Refused when the lease has already ended, which is fine.
        await callCore("ops_scheduler_recover", {
          leaseId: schedulerLeaseId,
          state: taskIsComplete || runtime?.status === "completed" ? "completed" : "released",
        }).catch(() => undefined);
      }
      await callCore("canvas_delete_node", {
        canvasId: canvas.id,
        nodeId,
        selectedNodeIds: [],
        focusedNodeId: null,
      });
      void callCore("attachment_gc", {}).catch(() => undefined);
      dropPane(nodeId);
      if (runtime?.sessionId) {
        const nextSessions = await listSessions(100).catch(() => undefined);
        if (nextSessions) setSessions(nextSessions);
      }
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  return {
    spawnShell, spawnDataPane, spawnAgent, dropPane, closePane,
  };
}
