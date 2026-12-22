import { useRef, type Dispatch, type SetStateAction } from "react";
import { isAdapterReady } from "../adapterReadiness";
import {
  agentStatusAfterInteraction,
  appendPendingAgentUserMessage,
  mergeAgentMessages,
  setAgentInteractionState,
} from "../agentRuntime";
import { agentLaunchConfig, agentProjectAccessConfig, agentReadinessArgs } from "../agentSettings";
import { pendingAgentInteraction } from "../attention";
import { botSnapshotFromNode, botStandingPrompt, effectivePaneAgentProfile } from "../bots";
import { callCore } from "../core";
import { applyOpsOrchestration, recordVerificationHistory } from "../opsCoordination";
import { columnIdForRole, resolveAgentCwd } from "../opsOrchestration";
import { opsCurrentCardForAgent } from "../opsPresence";
import { checkpointPrompt, recoveryBlocker } from "../opsRecovery";
import { opsStateRef } from "../state/opsStore";
import { currentRuntimes, setRuntimes } from "../state/runtimesStore";
import { clearTerminalFrames, publishTerminalFrame } from "../state/terminalFrames";
import { canvasRef, nodesRef, projectRef, setNodes } from "../state/workspaceStore";
import type {
  Adapter,
  AgentImageAttachment,
  AgentMessage,
  AgentProfile,
  Canvas,
  CanvasNode,
  JsonObject,
  OpsCard,
  OpsOrchestrationAction,
  OpsState,
  PaneRuntime,
  Project,
  PromptDelivery,
  Session,
} from "../types";
import { message, numberValue, stringValue } from "../values";
import { encodeBase64, supportsAttachedTerminal } from "./panes";

interface AgentSessionDeps {
  recordInputSent: (sessionId: string) => void;
  setError: (nextError: string) => void;
  setChatViews: Dispatch<SetStateAction<Set<string>>>;
  project: Project | undefined;
  canvas: Canvas | undefined;
  agentProfiles: AgentProfile[];
  persistAgentNodeState: (nodeId: string, messages: AgentMessage[], status?: string, dataPatch?: JsonObject) => void;
  nodes: CanvasNode[];
  adapters: Adapter[];
  setBusy: Dispatch<SetStateAction<boolean>>;
  opsActionPrompt: (card: OpsCard, action: OpsOrchestrationAction) => string;
  ensureOpsTaskLane: (card: OpsCard) => Promise<{ cwd: string; worktreePath?: string; sharedNonGit: boolean; }>;
  setSessions: Dispatch<SetStateAction<Session[]>>;
  persistOpsImmediately: (change: (current: OpsState) => OpsState, waitForProjection?: boolean) => Promise<OpsState>;
}

/** Talks to running agents and terminals: prompts, answers, cancelling, resuming and queued deliveries. */
export function useAgentSession({
  recordInputSent, setError, setChatViews, project, canvas, agentProfiles, persistAgentNodeState, nodes,
  adapters, setBusy, opsActionPrompt, ensureOpsTaskLane, setSessions, persistOpsImmediately,
}: AgentSessionDeps) {
  const resumingNodeIds = useRef(new Set<string>());
  const writeQueuesRef = useRef<Record<string, Promise<unknown>>>({});
  const terminalAttachPendingRef = useRef(new Set<string>());

  const terminalWrite = (runtime: PaneRuntime, data: string | Uint8Array) => {
    const sessionId = runtime.terminalSessionId ?? (!runtime.structured ? runtime.sessionId : undefined);
    if (!sessionId) return;
    recordInputSent(sessionId);
    const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
    const previous = writeQueuesRef.current[sessionId] ?? Promise.resolve();
    const pending = previous.catch(() => undefined).then(() => callCore("pty_write", {
      sessionId,
      dataBase64: encodeBase64(bytes),
    }));
    writeQueuesRef.current[sessionId] = pending;
    void pending.catch((cause) => setError(message(cause))).finally(() => {
      if (writeQueuesRef.current[sessionId] === pending) delete writeQueuesRef.current[sessionId];
    });
  };

  const terminalResize = (runtime: PaneRuntime, rows: number, cols: number) => {
    const sessionId = runtime.terminalSessionId ?? (!runtime.structured ? runtime.sessionId : undefined);
    if (!sessionId) return;
    void callCore("pty_resize", { sessionId, rows, cols }).catch(
      (cause) => setError(message(cause)),
    );
  };

  const terminalViewport = async (runtime: PaneRuntime, displayOffset: number) => {
    const sessionId = runtime.terminalSessionId ?? (!runtime.structured ? runtime.sessionId : undefined);
    if (!sessionId) return;
    try {
      const frame = await callCore("terminal_viewport", {
        sessionId,
        displayOffset,
      });
      if (currentRuntimes()[runtime.nodeId]) publishTerminalFrame(runtime.nodeId, frame);
    } catch (cause) {
      setError(message(cause));
    }
  };

  const toggleAgentView = async (runtime: PaneRuntime) => {
    if (!supportsAttachedTerminal(runtime) || terminalAttachPendingRef.current.has(runtime.nodeId)) return;
    terminalAttachPendingRef.current.add(runtime.nodeId);
    try {
      if (runtime.terminalSessionId) {
        setChatViews((current) => new Set(current).add(runtime.nodeId));
        setRuntimes((current) => ({
          ...current,
          [runtime.nodeId]: {
            ...current[runtime.nodeId],
            terminalSessionId: undefined,
          },
        }));
        clearTerminalFrames(runtime.nodeId);
        await callCore("pty_kill", { sessionId: runtime.terminalSessionId }).catch(() => undefined);
        return;
      }
      const attached = await callCore("agent_structured_terminal_attach", {
        sessionId: runtime.sessionId,
      });
      clearTerminalFrames(runtime.nodeId);
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          terminalSessionId: attached.id,
        },
      }));
      setChatViews((current) => {
        const next = new Set(current);
        next.delete(runtime.nodeId);
        return next;
      });
    } catch (cause) {
      setError(`Could not open the attached terminal: ${message(cause)}`);
    } finally {
      terminalAttachPendingRef.current.delete(runtime.nodeId);
    }
  };

  const sendAgentPrompt = async (runtime: PaneRuntime, prompt: string, displayPrompt = prompt, images: AgentImageAttachment[] = []) => {
    if (!project || !canvas || (!prompt.trim() && !images.length)) return false;
    if (runtime.structured && runtime.status === "disconnected") {
      return resumeAgent(runtime, prompt, displayPrompt, images);
    }
    const previousStatus = runtime.status;
    const agentNode = nodesRef.current.find((node) => node.id === runtime.nodeId);
    const snapshot = agentNode ? botSnapshotFromNode(agentNode.data) : undefined;
    const rolePending = Boolean(agentNode?.data.specialistRolePending && snapshot);
    const submittedPrompt = rolePending ? botStandingPrompt(prompt, snapshot) : prompt;
    const clientPromptId = runtime.structured ? crypto.randomUUID() : undefined;
    const userMessage: AgentMessage = {
      id: crypto.randomUUID(),
      role: "user",
      kind: "message",
      text: displayPrompt.trim(),
      images,
      deliveryId: clientPromptId,
      deliveryState: clientPromptId ? "queued" : undefined,
    };
    const nextMessages = [...runtime.messages, userMessage];
    const previousStartedAt = runtime.startedAt;
    const previousEndedAt = runtime.endedAt;
    const turnStartedAt = new Date().toISOString();
    const turnWasActive = ["starting", "running", "needs_input", "canceling"].includes(runtime.status);
    setRuntimes((current) => {
      const latest = current[runtime.nodeId];
      if (!latest) return current;
      return {
        ...current,
        [runtime.nodeId]: {
          ...latest,
          startedAt: turnStartedAt,
          endedAt: undefined,
          status: turnWasActive ? latest.status : "starting",
          statusSummary: turnWasActive ? latest.statusSummary : "Starting turn…",
          turnStartLine: latest.protocolSequence ?? latest.structuredLines.length,
          messages: mergeAgentMessages(latest.messages, [userMessage]),
        },
      };
    });
    try {
      const baseProfile = agentProfiles.find((candidate) => candidate.adapterId === runtime.adapterId);
      const profile = effectivePaneAgentProfile(baseProfile, agentNode?.data ?? {});
      const promptPayload = {
        sessionId: runtime.sessionId,
        nodeId: runtime.nodeId,
        prompt: submittedPrompt.trim(),
        historyText: displayPrompt.trim(),
        standingRoleApplied: rolePending,
        imagePaths: images.map((image) => image.path),
        terminalText: runtime.transcript,
        canvasId: canvas.id,
        workspacePath: project.path,
        taskId: stringValue(agentNode?.data ?? {}, "taskId") || undefined,
        ...(profile ? { provider: profile.provider, model: profile.model, thinking: profile.thinking } : {}),
        ...agentProjectAccessConfig(profile, project.agentAccess, runtime.intent ?? "code"),
      };
      const delivery = clientPromptId
        ? await callCore("session_prompt_submit", {
            ...promptPayload,
            clientPromptId,
            mode: turnWasActive ? "next" : "auto",
          })
        : undefined;
      if (!clientPromptId) await callCore("session_prompt_send", promptPayload);
      setRuntimes((current) => {
        const latest = current[runtime.nodeId];
        if (!latest) return current;
        return {
          ...current,
          [runtime.nodeId]: {
            ...latest,
            endedAt: undefined,
            status: turnWasActive ? latest.status
              : ["needs_input", "canceling", "failed", "completed", "canceled"].includes(latest.status)
              ? latest.status
              : "running",
            messages: mergeAgentMessages(latest.messages, nextMessages),
            statusSummary: turnWasActive && delivery
              ? `Prompt #${delivery.seq} queued for the next turn.`
              : latest.status === "needs_input"
              ? latest.statusSummary
              : undefined,
          },
        };
      });
      const liveRuntime = currentRuntimes()[runtime.nodeId];
      persistAgentNodeState(
        runtime.nodeId,
        liveRuntime?.messages ?? nextMessages,
        liveRuntime?.status ?? "running",
        rolePending ? { specialistRolePending: false } : {},
      );
      return true;
    } catch (cause) {
      const detail = message(cause);
      setRuntimes((current) => {
        const latest = current[runtime.nodeId];
        if (!latest) return current;
        return {
          ...current,
          [runtime.nodeId]: {
            ...latest,
            startedAt: previousStartedAt,
            endedAt: previousEndedAt,
            status: previousStatus,
            statusSummary: detail,
            turnStartLine: runtime.turnStartLine,
            messages: latest.messages.filter((item) => item.id !== userMessage.id),
          },
        };
      });
      setError(`Prompt blocked: ${detail}`);
      return false;
    }
  };

  const prepareAgentHandoff = (runtime: PaneRuntime) => {
    const task = opsStateRef.current.cards.find((card) => card.assigneeIds.includes(runtime.nodeId) || card.reviewerId === runtime.nodeId);
    void sendAgentPrompt(runtime, task
      ? `Prepare a concise handoff for wheeljack task ${task.id}: ${task.title}. Record completed work, files changed, verification performed, blockers, and the exact next action. Do not begin new work.`
      : "Prepare a concise handoff of the current work. Record completed work, files changed, verification performed, blockers, and the exact next action. Do not begin new work.");
  };

  const respondToAgent = async (runtime: PaneRuntime, approved: boolean, response?: string) => {
    const interaction = pendingAgentInteraction(runtime.messages);
    if (!interaction) return false;
    setRuntimes((current) => ({
      ...current,
      [runtime.nodeId]: {
        ...current[runtime.nodeId],
        messages: setAgentInteractionState(current[runtime.nodeId].messages, interaction.id, "submitting"),
      },
    }));
    try {
      const answer = response?.trim() || (approved ? "Approved" : "Denied");
      await callCore("agent_structured_respond", {
        sessionId: runtime.sessionId,
        interactionId: interaction.interactionId,
        approved,
        response: answer,
        interactionState: interaction.kind === "question"
          ? approved ? "answered" : "canceled"
          : approved ? "approved" : "denied",
      });
      const interactionState = interaction.kind === "question"
        ? approved ? "answered" : "canceled"
        : approved ? "approved" : "denied";
      const liveRuntime = currentRuntimes()[runtime.nodeId] ?? runtime;
      const liveMessages = liveRuntime.messages;
      const nextMessages: AgentMessage[] = [
        ...setAgentInteractionState(liveMessages, interaction.id, interactionState),
        {
          id: crypto.randomUUID(),
          role: "user",
          kind: "interaction_response",
          text: interaction.kind === "question" ? approved ? answer : "Canceled" : approved ? "Approved" : "Denied",
        },
      ];
      const nextStatus = agentStatusAfterInteraction(liveRuntime.status, nextMessages);
      setRuntimes((current) => {
        const messages = mergeAgentMessages(current[runtime.nodeId].messages, nextMessages);
        const status = agentStatusAfterInteraction(current[runtime.nodeId].status, messages);
        return {
          ...current,
          [runtime.nodeId]: {
            ...current[runtime.nodeId],
            status,
            messages,
            statusSummary: status === current[runtime.nodeId].status ? current[runtime.nodeId].statusSummary : undefined,
          },
        };
      });
      persistAgentNodeState(runtime.nodeId, nextMessages, nextStatus);
      return true;
    } catch (cause) {
      const detail = message(cause);
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          status: "needs_input",
          statusSummary: detail,
          messages: setAgentInteractionState(current[runtime.nodeId].messages, interaction.id, "pending"),
        },
      }));
      setError(detail);
      return false;
    }
  };

  const cancelAgentTurn = async (runtime: PaneRuntime) => {
    const previousStatus = runtime.status;
    const interaction = pendingAgentInteraction(runtime.messages);
    setRuntimes((current) => ({
      ...current,
      [runtime.nodeId]: {
        ...current[runtime.nodeId],
        status: "canceling",
        statusSummary: "Stopping the current turn…",
      },
    }));
    try {
      await callCore("agent_structured_cancel", {
        sessionId: runtime.sessionId,
        interactionId: interaction?.interactionId,
      });
      if (interaction) {
        const liveMessages = currentRuntimes()[runtime.nodeId]?.messages ?? runtime.messages;
        const canceledMessages = setAgentInteractionState(liveMessages, interaction.id, "canceled");
        setRuntimes((current) => ({
          ...current,
          [runtime.nodeId]: {
            ...current[runtime.nodeId],
            messages: setAgentInteractionState(current[runtime.nodeId].messages, interaction.id, "canceled"),
          },
        }));
        persistAgentNodeState(runtime.nodeId, canceledMessages);
      }
      return true;
    } catch (cause) {
      const detail = message(cause);
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          status: previousStatus,
          statusSummary: detail,
        },
      }));
      setError(detail);
      return false;
    }
  };

  const reviewTranscript = async (runtime: PaneRuntime) => {
    const sessionId = runtime.sessionId || runtime.historySessionId;
    if (!sessionId) return;
    try {
      const transcript = await callCore("session_transcript_page", { sessionId, limit: 500 });
      const text = `Recovered transcript\n\n${transcript.text}`;
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          transcript: [current[runtime.nodeId].transcript, text].filter(Boolean).join("\n"),
          messages: current[runtime.nodeId].structured
            ? [...current[runtime.nodeId].messages, { id: crypto.randomUUID(), role: "system", kind: "status", text }]
            : current[runtime.nodeId].messages,
        },
      }));
    } catch (cause) {
      setError(`Transcript unavailable: ${message(cause)}`);
    }
  };

  const loadOlderAgentHistory = async (runtime: PaneRuntime) => {
    if (!runtime.historyHasMore || runtime.historyLoading || runtime.historyBeforeSeq === undefined) return;
    setRuntimes((current) => ({
      ...current,
      [runtime.nodeId]: { ...current[runtime.nodeId], historyLoading: true },
    }));
    try {
      const page = await callCore("session_transcript_page", {
        sessionId: runtime.historySessionId,
        beforeSeq: runtime.historyBeforeSeq,
        limit: 500,
      });
      const live = currentRuntimes()[runtime.nodeId] ?? runtime;
      const transcript = `${page.text}${live.transcript}`;
      const lines = transcript.split(/\r?\n/).filter(Boolean);
      const parsed = await callCore("agent_protocol_parse", { req: {
        adapterId: runtime.adapterId,
        protocol: runtime.protocol,
        nodeId: runtime.nodeId,
        lines,
        limit: Math.min(5_000, Math.max(160, lines.length)),
      } });
      const messages = parsed.messages.map((item) => ({
        ...item,
        tool: item.kind === "tool" ? item.title ?? "Tool" : undefined,
        status: ["status", "approval", "question", "error"].includes(item.kind) ? item.kind : undefined,
      }));
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          transcript,
          structuredLines: lines,
          messages,
          historyBeforeSeq: page.startSeq ?? undefined,
          historyHasMore: page.hasMore,
          historyLoading: false,
        },
      }));
    } catch (cause) {
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: { ...current[runtime.nodeId], historyLoading: false },
      }));
      setError(`Earlier agent history unavailable: ${message(cause)}`);
    }
  };

  const queryAgentStatus = async (runtime: PaneRuntime) => {
    const sessionId = runtime.sessionId || runtime.historySessionId;
    if (!sessionId) return;
    try {
      const transcript = await callCore("session_transcript_page", { sessionId, limit: 50 });
      const summary = transcript.text.trim().split(/\r?\n/).filter(Boolean).slice(-3).join("\n") || "No transcript output yet.";
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: { ...current[runtime.nodeId], statusSummary: summary },
      }));
    } catch (cause) {
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: { ...current[runtime.nodeId], statusSummary: `Status unavailable: ${message(cause)}` },
      }));
    }
  };

  const resumeAgent = async (runtime: PaneRuntime, prompt = "", displayPrompt = prompt, images: AgentImageAttachment[] = []): Promise<boolean> => {
    if (resumingNodeIds.current.has(runtime.nodeId)) return false;
    resumingNodeIds.current.add(runtime.nodeId);
    try {
      return await reconnectAgent(runtime, prompt, displayPrompt, images);
    } finally {
      resumingNodeIds.current.delete(runtime.nodeId);
    }
  };

  const reconnectAgent = async (runtime: PaneRuntime, prompt: string, displayPrompt: string, images: AgentImageAttachment[]): Promise<boolean> => {
    if (!project || !canvas || !["failed", "disconnected"].includes(runtime.status)) return false;
    if (runtime.structured && runtime.capabilities?.resume === false) {
      setError(`${runtime.adapterId} does not support resumable structured sessions.`);
      return false;
    }
    const node = nodes.find((candidate) => candidate.id === runtime.nodeId);
    const snapshot = node ? botSnapshotFromNode(node.data) : undefined;
    const baseProfile = agentProfiles.find((candidate) => candidate.adapterId === runtime.adapterId);
    const profile = effectivePaneAgentProfile(baseProfile, node?.data ?? {});
    const intent = runtime.intent ?? "code";
    const launchConfig = agentLaunchConfig(profile, project.agentAccess, intent);
    let adapter = adapters.find((candidate) => candidate.id === runtime.adapterId);
    if (adapter && (snapshot || node?.data.agentProfile)) {
      const probe = await callCore("adapter_probe", {
        adapterId: runtime.adapterId,
        ...launchConfig,
      }).catch(() => undefined);
      if (probe) adapter = { ...adapter, probe };
    }
    if (adapter && !isAdapterReady(adapter, agentReadinessArgs(profile, project.agentAccess, intent))) adapter = undefined;
    if (!node || !adapter) {
      setError(`${runtime.adapterId} is not ready. Open Settings and rescan adapters.`);
      return false;
    }
    setRuntimes((current) => ({
      ...current,
      [runtime.nodeId]: {
        ...current[runtime.nodeId],
        status: "starting",
        statusSummary: "Reconnecting agent…",
      },
    }));
    setBusy(true);
    let spawned: Session | undefined;
    try {
      const priorSessionId = runtime.sessionId || runtime.historySessionId;
      const cards = opsStateRef.current.cards;
      const task = cards.find((card) => card.id === node.data.taskId
        && (card.workerCheckpoint?.nodeId === runtime.nodeId || card.assigneeIds.includes(runtime.nodeId) || card.reviewerId === runtime.nodeId))
        ?? opsCurrentCardForAgent(opsStateRef.current, runtime.nodeId);
      const bound = cards.find((card) => card.id === node.data.taskId);
      if (node.data.taskRole === "worker" && bound && bound.events?.some((event) =>
        event.id.startsWith("manual:rerun:") && event.targetId === runtime.nodeId)) {
        throw new Error("A new worker took over this task. Open its current pane in Run.");
      }
      if (task?.workerCheckpoint) {
        const blocker = recoveryBlocker(task, runtime);
        if (blocker) throw new Error(blocker);
      }
      const submittedPrompt = prompt.trim() || (task
        ? task.reviewerId === runtime.nodeId ? opsActionPrompt(task, "review") : checkpointPrompt(task, opsActionPrompt(task, "assign"))
        : "");
      const submittedDisplayPrompt = displayPrompt.trim() || submittedPrompt;
      const rolePending = Boolean(node.data.specialistRolePending && snapshot && submittedPrompt);
      const effectivePrompt = rolePending ? botStandingPrompt(submittedPrompt, snapshot) : submittedPrompt;
      const nextMessages = submittedPrompt || images.length
        ? appendPendingAgentUserMessage(runtime.messages, {
            id: crypto.randomUUID(),
            role: "user",
            kind: "message",
            text: submittedDisplayPrompt,
            images,
          })
        : runtime.messages;
      const persistedCwd = typeof node.data.cwd === "string" ? node.data.cwd : undefined;
      const cwd = task?.taskLane
        ? (await ensureOpsTaskLane(task)).cwd
        : resolveAgentCwd(project.path, undefined, persistedCwd);
      if (projectRef.current?.id !== project.id || canvasRef.current?.id !== canvas.id) throw new Error("The workspace changed.");
      if (task?.workerCheckpoint) {
        const latest = opsStateRef.current.cards.find((item) => item.id === task.id);
        if (latest?.workerCheckpoint?.sessionId !== priorSessionId || latest.paused || latest.completedAt || latest.assigneeIds.length || latest.report
          || latest.columnId !== columnIdForRole(opsStateRef.current, "queued")) throw new Error("The task changed before recovery.");
      }
      spawned = runtime.structured
        ? await callCore("agent_structured_spawn", {
            req: {
              nodeId: runtime.nodeId,
              nodeTitle: node.title,
              adapterId: runtime.adapterId,
              intent,
              canvasId: canvas.id,
              taskId: task?.id,
              taskTitle: task?.title,
              parentSessionId: stringValue(node.data, "parentSessionId") || undefined,
              autonomyDepth: numberValue(node.data, "autonomyDepth") ?? 0,
              cwd,
              prompt: effectivePrompt,
              imagePaths: images.map((image) => image.path),
              resumeSessionId: priorSessionId,
              ...launchConfig,
            },
          })
        : await callCore("pty_spawn", {
            req: { nodeId: runtime.nodeId, nodeTitle: node.title, adapterId: runtime.adapterId, args: [], cwd, rows: 24, cols: 100 },
          });
      const updated = await callCore("canvas_upsert_node", {
        canvasId: canvas.id,
        node: {
          ...node,
          data: {
            ...node.data,
            sessionId: spawned.id,
            schedulerLeaseId: null,
            cwd: spawned.cwd,
            status: submittedPrompt || images.length ? "running" : "ready",
            protocol: spawned.protocol ?? runtime.protocol,
            runtimeCapabilities: spawned.capabilities,
            runtimeInstanceId: spawned.runtimeInstanceId ?? spawned.id,
            intent: spawned.intent ?? intent,
            specialistRolePending: rolePending ? false : node.data.specialistRolePending,
            chatPreview: [...nextMessages].reverse().find((message) => message.text.trim())?.text.trim().slice(0, 320),
          },
          updatedAt: new Date().toISOString(),
        },
      });
      setNodes((current) => current.map((candidate) => candidate.id === updated.id ? updated : candidate));
      setSessions((current) => [spawned!, ...current]);
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          sessionId: spawned!.id,
          historySessionId: spawned!.id,
          startedAt: spawned!.startedAt ?? undefined,
          endedAt: spawned!.endedAt ?? undefined,
          protocol: spawned!.protocol ?? runtime.protocol,
          capabilities: spawned!.capabilities,
          runtimeInstanceId: spawned!.runtimeInstanceId ?? spawned!.id,
          intent: spawned!.intent ?? intent,
          protocolSequence: 0,
          status: submittedPrompt || images.length ? "running" : "ready",
          statusSummary: submittedPrompt || images.length
            ? "Session resumed and message sent."
            : "Session resumed.",
          structuredLines: [],
          messages: nextMessages,
          promptDeliveries: undefined,
          turnStartLine: submittedPrompt || images.length ? 0 : undefined,
        },
      }));
      if (task && (task.workerCheckpoint || (task.assigneeIds.includes(runtime.nodeId) && !task.report && !task.completedAt && !task.paused))) {
        await persistOpsImmediately((current) => {
          const latest = current.cards.find((item) => item.id === task.id);
          if (!latest || latest.report || latest.completedAt || latest.paused || latest.verificationRun?.status === "running") return current;
          if (task.workerCheckpoint ? latest.workerCheckpoint?.sessionId !== priorSessionId : !latest.assigneeIds.includes(runtime.nodeId)) return current;
          const saved = { ...current, cards: current.cards.map((item) => item === latest ? recordVerificationHistory(item) : item) };
          return applyOpsOrchestration(saved, task.id, "resume", runtime.nodeId, node.title);
        });
      }
      if (runtime.structured) {
        const resumedSessionId = spawned.id;
        try {
          const deliveries = await callCore("session_prompt_list", { sessionId: resumedSessionId });
          setRuntimes((current) => current[runtime.nodeId]?.sessionId === resumedSessionId
            ? { ...current, [runtime.nodeId]: { ...current[runtime.nodeId], promptDeliveries: deliveries } }
            : current);
        } catch (cause) {
          setError(`Session resumed, but its prompt queue could not be refreshed: ${message(cause)}`);
        }
      }
      return true;
    } catch (cause) {
      if (spawned) void callCore("session_kill", { sessionId: spawned.id, terminationReason: "canceled" }).catch(() => undefined);
      setRuntimes((current) => ({
        ...current,
        [runtime.nodeId]: {
          ...current[runtime.nodeId],
          status: runtime.status,
          statusSummary: message(cause),
        },
      }));
      setError(`Could not resume ${node.title}: ${message(cause)}`);
      return false;
    } finally {
      setBusy(false);
    }
  };

  const editAgentPromptDelivery = async (runtime: PaneRuntime, delivery: PromptDelivery, prompt: string, images: AgentImageAttachment[]) => {
    if (!project || !canvas || (!prompt.trim() && !images.length)) return false;
    const agentNode = nodesRef.current.find((node) => node.id === runtime.nodeId);
    const snapshot = agentNode ? botSnapshotFromNode(agentNode.data) : undefined;
    const submittedPrompt = snapshot && delivery.payload?.standingRoleApplied
      ? botStandingPrompt(prompt, snapshot)
      : prompt;
    try {
      const updated = await callCore("session_prompt_edit", {
        deliveryId: delivery.id,
        sessionId: delivery.sessionId,
        nodeId: runtime.nodeId,
        prompt: submittedPrompt.trim(),
        historyText: prompt.trim(),
        standingRoleApplied: Boolean(snapshot && delivery.payload?.standingRoleApplied),
        imagePaths: images.map((image) => image.path),
        canvasId: canvas.id,
        workspacePath: project.path,
        taskId: stringValue(agentNode?.data ?? {}, "taskId") || undefined,
      });
      void callCore("attachment_gc", {}).catch(() => undefined);
      setRuntimes((current) => {
        const latest = current[runtime.nodeId];
        if (!latest) return current;
        return {
          ...current,
          [runtime.nodeId]: {
            ...latest,
            messages: latest.messages.map((item) => item.deliveryId === delivery.id
              ? { ...item, text: prompt.trim(), images, deliveryState: updated.state }
              : item),
          },
        };
      });
      return true;
    } catch (cause) {
      setError(`Could not edit queued prompt: ${message(cause)}`);
      return false;
    }
  };

  const retryAgentPromptDelivery = async (runtime: PaneRuntime, delivery: PromptDelivery) => {
    try {
      const updated = await callCore("session_prompt_retry", { deliveryId: delivery.id });
      setRuntimes((current) => {
        const latest = current[runtime.nodeId];
        return latest ? {
          ...current,
          [runtime.nodeId]: {
            ...latest,
            messages: latest.messages.map((item) => item.deliveryId === delivery.id ? { ...item, deliveryState: updated.state } : item),
          },
        } : current;
      });
      return true;
    } catch (cause) {
      setError(`Could not retry queued prompt: ${message(cause)}`);
      return false;
    }
  };

  const cancelAgentPromptDelivery = async (runtime: PaneRuntime, delivery: PromptDelivery) => {
    try {
      const updated = await callCore("session_prompt_cancel", { deliveryId: delivery.id });
      void callCore("attachment_gc", {}).catch(() => undefined);
      setRuntimes((current) => {
        const latest = current[runtime.nodeId];
        return latest ? {
          ...current,
          [runtime.nodeId]: {
            ...latest,
            messages: latest.messages.map((item) => item.deliveryId === delivery.id ? { ...item, deliveryState: updated.state } : item),
          },
        } : current;
      });
      return true;
    } catch (cause) {
      setError(`Could not cancel queued prompt: ${message(cause)}`);
      return false;
    }
  };

  return {
    resumingNodeIds, writeQueuesRef, terminalWrite, terminalResize, terminalViewport, toggleAgentView,
    sendAgentPrompt, prepareAgentHandoff, respondToAgent, cancelAgentTurn, reviewTranscript,
    loadOlderAgentHistory, queryAgentStatus, resumeAgent, editAgentPromptDelivery, retryAgentPromptDelivery,
    cancelAgentPromptDelivery,
  };
}
