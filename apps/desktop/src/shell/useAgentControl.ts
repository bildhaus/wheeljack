import { useCallback, useState, type RefObject } from "react";
import { callCore } from "../core";
import { type OpsAgentRole, applyOpsOrchestration } from "../opsCoordination";
import { opsResolveFileConflict } from "../opsPresence";
import { coordinationBoardSyncRequest } from "../opsPrompts";
import { opsStateRef } from "../state/opsStore";
import { currentRuntimes } from "../state/runtimesStore";
import { canvasRef, nodesRef } from "../state/workspaceStore";
import type {
  AgentControlAudit,
  AgentControlRequest,
  AgentImageAttachment,
  OpsCard,
  OpsOrchestrationAction,
  OpsState,
  PaneRuntime,
  Project,
  RouteAssignment,
  RoutePreview,
} from "../types";
import { message, numberValue, stringValue } from "../values";
import type { SpawnAgentOptions } from "./types";

interface AgentControlDeps {
  agentControlHandlerRef: RefObject<((runtime: PaneRuntime, request: AgentControlRequest) => Promise<void>) | undefined>;
  sendAgentPrompt: (runtime: PaneRuntime, prompt: string, displayPrompt?: string, images?: AgentImageAttachment[]) => Promise<boolean>;
  requestConfirmation: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
  spawnAgent: (initialPrompt?: string, options?: SpawnAgentOptions) => Promise<boolean>;
  project: Project | undefined;
  refreshPlan: () => Promise<void>;
  assertTaskLaneTarget: (card: OpsCard, target: string) => void;
  opsActionPrompt: (card: OpsCard, action: OpsOrchestrationAction) => string;
  previewAssignments: (assignments: RouteAssignment[]) => Promise<RoutePreview>;
  changeOps: (change: (current: OpsState) => OpsState) => void;
  agentName: (id: string) => string;
}

/** Carries out what one agent asks of another, within the autonomy policy. */
export function useAgentControl({
  agentControlHandlerRef, sendAgentPrompt, requestConfirmation, spawnAgent, project, refreshPlan,
  assertTaskLaneTarget, opsActionPrompt, previewAssignments, changeOps, agentName,
}: AgentControlDeps) {
  const [agentControlAudit, setAgentControlAudit] = useState<AgentControlAudit[]>([]);

  const refreshAgentControlAudit = useCallback(async () => {
    const activeCanvas = canvasRef.current;
    if (!activeCanvas) {
      setAgentControlAudit([]);
      return;
    }
    const audit = await callCore("agent_control_audit", {
      canvasId: activeCanvas.id,
      limit: 100,
    });
    setAgentControlAudit(audit);
  }, []);

  agentControlHandlerRef.current = async (sourceRuntime, control) => {
    const activeCanvas = canvasRef.current;
    const sourceNode = nodesRef.current.find((node) => node.id === sourceRuntime.nodeId);
    if (!activeCanvas || !sourceNode) throw new Error("The requesting agent is no longer attached to this workspace.");
    const waitForPromptableAgent = async (nodeId: string, timeoutMilliseconds = 120_000) => {
      const deadline = performance.now() + timeoutMilliseconds;
      while (performance.now() < deadline) {
        const runtime = currentRuntimes()[nodeId];
        if (!runtime || runtime.status === "disconnected") return undefined;
        if (!runtime.structured && runtime.status === "running") return runtime;
        if (["ready", "completed", "failed", "canceled"].includes(runtime.status)) return runtime;
        await new Promise<void>((resolve) => window.setTimeout(resolve, 250));
      }
      return undefined;
    };
    const authorization = await callCore("agent_control_authorize", { req: {
      requestId: control.id,
      sourceSessionId: sourceRuntime.sessionId,
      sourceNodeId: sourceRuntime.nodeId,
      canvasId: activeCanvas.id,
      action: control.action,
      target: control.target,
      message: control.message,
      taskId: control.taskId,
      adapterId: control.adapterId,
      files: control.files,
    } });
    const recordResult = async (success: boolean, resultMessage: string, targetNodeId?: string | null, childNodeId?: string) => {
      await callCore("agent_control_result", { req: {
        requestId: control.id,
        sourceSessionId: sourceRuntime.sessionId,
        success,
        message: resultMessage,
        targetNodeId,
        childNodeId,
      } });
      await refreshAgentControlAudit().catch(() => undefined);
      const feedback = `wheeljack control result ${control.id}: ${success ? "succeeded" : "failed"}. ${resultMessage}`;
      void waitForPromptableAgent(sourceRuntime.nodeId).then(async (liveSource) => {
        if (!liveSource || liveSource.sessionId !== sourceRuntime.sessionId) return;
        await sendAgentPrompt(liveSource, feedback).catch(() => false);
      });
    };
    if (authorization.decision === "deny") {
      await recordResult(false, authorization.reason, authorization.targetNodeId);
      return;
    }
    if (authorization.decision === "ask") {
      const confirmed = await requestConfirmation(
        `${sourceNode.title} requests ${control.action.replaceAll("_", " ")}`,
        [
          control.message,
          control.target ? `Target: ${control.target}` : "",
          control.taskId ? `Task: ${control.taskId}` : "",
          control.files ? `Remaining file claims:\n${control.files.length ? control.files.join("\n") : "None"}` : "",
        ].filter(Boolean).join("\n\n"),
      );
      if (!confirmed) {
        await recordResult(false, "User denied the requested autonomous action.", authorization.targetNodeId);
        return;
      }
    }

    try {
      let resultMessage = "Action completed.";
      let targetNodeId = authorization.targetNodeId;
      let childNodeId: string | undefined;
      if (control.action === "list_agents") {
        const roster = nodesRef.current
          .filter((node) => node.kind === "agent_terminal")
          .map((node) => ({
            id: node.id,
            name: node.title,
            adapterId: stringValue(node.data, "adapterId"),
            status: currentRuntimes()[node.id]?.status ?? (stringValue(node.data, "status") || "unknown"),
            taskId: stringValue(node.data, "taskId") || undefined,
            autonomyDepth: numberValue(node.data, "autonomyDepth") ?? 0,
          }));
        resultMessage = `Agents in this workspace:\n${JSON.stringify(roster, null, 2)}`;
      } else if (control.action === "send_message") {
        const targetRuntime = targetNodeId ? await waitForPromptableAgent(targetNodeId) : undefined;
        if (!targetRuntime) throw new Error("The target agent did not become available for the message.");
        const delivered = await sendAgentPrompt(
          targetRuntime,
          `Message from ${sourceNode.title}:\n\n${control.message?.trim() ?? ""}`,
        );
        if (!delivered) throw new Error("The target agent rejected the message.");
        resultMessage = "Message delivered.";
      } else if (control.action === "spawn_agent") {
        const started = await spawnAgent(
          control.message?.trim() ?? "",
          {
            adapterId: control.adapterId || sourceRuntime.adapterId,
            origin: {
              parentNodeId: sourceRuntime.nodeId,
              parentSessionId: sourceRuntime.sessionId,
              autonomyDepth: authorization.nextDepth,
              onSpawned: (node) => { childNodeId = node.id; },
            },
          },
        );
        if (!started || !childNodeId) throw new Error("The child agent could not be started.");
        resultMessage = "Started child agent.";
      } else if (control.action === "resolve_file_conflict") {
        if (!project?.path || activeCanvas.projectId !== project.id) {
          throw new Error("The active project is no longer available.");
        }
        const card = opsStateRef.current.cards.find((candidate) => candidate.id === control.taskId);
        if (!card) throw new Error(`Task ${control.taskId ?? ""} was not found.`);
        const resolved = opsResolveFileConflict(
          opsStateRef.current,
          card.id,
          sourceRuntime.nodeId,
          control.files ?? [],
        );
        const updatedCard = resolved.cards.find((candidate) => candidate.id === card.id);
        const remainingFiles = updatedCard?.agentFiles?.[sourceRuntime.nodeId] ?? [];
        const priorFiles = card.agentFiles?.[sourceRuntime.nodeId]
          ?? (card.assigneeIds.length === 1 ? card.expectedFiles : []);
        const remainingSet = new Set(remainingFiles);
        const releasedFiles = priorFiles.filter((file) => !remainingSet.has(file));
        const board = await callCore("coordination_board_sync", { req: coordinationBoardSyncRequest(
          opsStateRef.current,
          project.path,
          currentRuntimes(),
          nodesRef.current,
        ) });
        const currentStatus = card.agentStatuses[sourceRuntime.nodeId] ?? "";
        const status = ["queued", "running", "in_progress", "blocked", "needs_input", "review", "completed", "done", "paused"]
          .includes(currentStatus)
          ? currentStatus
          : "running";
        await callCore("coordination_board_ensure", { req: {
          cwd: project.path,
          boardId: board.boardId,
          callsigns: [sourceNode.title],
          agentEvent: {
            callsign: sourceNode.title,
            task: card.title,
            taskId: card.id,
            status,
            expectedFiles: remainingFiles,
            note: control.message?.trim() || `Released overlapping file claims: ${releasedFiles.join(", ")}`,
          },
        } });
        await refreshPlan();
        resultMessage = releasedFiles.length
          ? `Released overlapping file claims: ${releasedFiles.join(", ")}.`
          : "Updated the task's file claims to remove the overlap.";
      } else {
        const card = opsStateRef.current.cards.find((candidate) => candidate.id === control.taskId);
        if (!card) throw new Error(`Task ${control.taskId ?? ""} was not found.`);
        const sourceOwnsTask = card.assigneeIds.includes(sourceRuntime.nodeId) || card.reviewerId === sourceRuntime.nodeId;
        if (!sourceOwnsTask) throw new Error("The requesting agent does not own this task.");
        const note = control.message?.trim();
        if (targetNodeId) {
          assertTaskLaneTarget(card, targetNodeId);
          if (!await waitForPromptableAgent(targetNodeId)) {
            throw new Error("The target agent did not become available for the task transition.");
          }
          const action = control.action === "handoff_task" ? "transfer" : "review";
          const assignment = {
            target: targetNodeId,
            task: `${opsActionPrompt(card, action)}${note ? `\n\nAgent note:\n${note}` : ""}`,
            taskId: card.id,
          };
          const preview = await previewAssignments([assignment]);
          const routed = await callCore("route_execute", { req: {
            workspaceId: activeCanvas.id,
            assignments: [assignment],
            confirmationToken: preview.confirmationToken,
          } });
          if (!routed.targets.some((target) => target.delivered)) {
            throw new Error(routed.targets[0]?.reason ?? routed.message);
          }
          changeOps((current) => applyOpsOrchestration(
            current,
            card.id,
            action,
            targetNodeId,
            agentName(targetNodeId),
          ));
          resultMessage = control.action === "handoff_task" ? "Task handed off." : "Review requested.";
        } else {
          const role: OpsAgentRole = control.action === "request_review" ? "reviewer" : "worker";
          const prompt = `${opsActionPrompt(card, control.action === "request_review" ? "review" : "resume")}${note ? `\n\nAgent note:\n${note}` : ""}`;
          const started = await spawnAgent(
            prompt,
            {
              task: card,
              role,
              adapterId: control.adapterId || sourceRuntime.adapterId,
              origin: {
                parentNodeId: sourceRuntime.nodeId,
                parentSessionId: sourceRuntime.sessionId,
                autonomyDepth: authorization.nextDepth,
                onSpawned: (node) => { childNodeId = node.id; },
              },
            },
          );
          if (!started || !childNodeId) throw new Error("The fresh task agent could not be started.");
          if (control.action === "handoff_task") {
            changeOps((current) => applyOpsOrchestration(
              current,
              card.id,
              "transfer",
              childNodeId,
              agentName(childNodeId!),
            ));
          }
          resultMessage = control.action === "handoff_task"
            ? "Task handed off."
            : "Fresh reviewer started.";
        }
        await refreshPlan();
      }
      await recordResult(true, resultMessage, targetNodeId, childNodeId);
    } catch (cause) {
      const detail = message(cause);
      await recordResult(false, detail, authorization.targetNodeId);
      throw cause;
    }
  };

  return {
    agentControlAudit, refreshAgentControlAudit,
  };
}
