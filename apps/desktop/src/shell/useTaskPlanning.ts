import { useRef, type RefObject } from "react";
import {
  type AgentTaskCardProposal,
  agentTaskCardsFromProposal,
  opsDecompositionTaskId,
  opsDecompositionTaskPrompt,
} from "../agentProposals";
import { callCore } from "../core";
import { appendOpsTaskEvent } from "../opsCoordination";
import { columnIdForRole } from "../opsOrchestration";
import { opsDispatchableDecompositionKeys } from "../opsPresence";
import { opsStateRef } from "../state/opsStore";
import { currentRuntimes } from "../state/runtimesStore";
import type {
  Adapter,
  AgentImageAttachment,
  Canvas,
  OpsCard,
  OpsDecompositionProposal,
  OpsDecompositionTaskDraft,
  OpsState,
  PaneRuntime,
  Project,
  RouteAssignment,
  RouteExecuteResult,
  RoutePreview,
} from "../types";
import { message } from "../values";
import type { AgentDecompositionRequest, AgentTaskCardRequest, SpawnAgentOptions } from "./types";

interface TaskPlanningDeps {
  project: Project | undefined;
  selectedAdapterId: string;
  selectedAdapterReady: boolean;
  readyCodingAdapters: Adapter[];
  sendAgentPrompt: (runtime: PaneRuntime, prompt: string, displayPrompt?: string, images?: AgentImageAttachment[]) => Promise<boolean>;
  spawnAgent: (initialPrompt?: string, options?: SpawnAgentOptions) => Promise<boolean>;
  taskCardProposalHandlerRef: RefObject<((proposal: AgentTaskCardProposal) => Promise<void>) | undefined>;
  persistOpsImmediately: (change: (current: OpsState) => OpsState, waitForProjection?: boolean) => Promise<OpsState>;
  agentDecompositionRequestRef: RefObject<AgentDecompositionRequest | undefined>;
  agentName: (id: string) => string;
  previewAssignments: (assignments: RouteAssignment[]) => Promise<RoutePreview>;
  changeOps: (change: (current: OpsState) => OpsState) => void;
  canvas: Canvas | undefined;
  refreshPlan: () => Promise<void>;
}

/** Asks an agent to draft task cards or split a task, and saves what the person accepts. */
export function useTaskPlanning({
  project, selectedAdapterId, selectedAdapterReady, readyCodingAdapters, sendAgentPrompt, spawnAgent,
  taskCardProposalHandlerRef, persistOpsImmediately, agentDecompositionRequestRef, agentName,
  previewAssignments, changeOps, canvas, refreshPlan,
}: TaskPlanningDeps) {
  const agentTaskCardRequestRef = useRef<AgentTaskCardRequest | undefined>(undefined);

  const generateAgentTaskCards = async (brief: string): Promise<number> => {
    if (!project) throw new Error("Open a project before creating tasks.");
    const reusableRuntime = Object.values(currentRuntimes()).find((runtime) =>
      runtime.structured
      && runtime.adapterId === selectedAdapterId
      && Boolean(runtime.sessionId)
      && ["ready", "completed"].includes(runtime.status));
    if (!reusableRuntime && !selectedAdapterReady) {
      throw new Error("Verify the default coding agent in Settings before creating tasks.");
    }

    const previous = agentTaskCardRequestRef.current;
    if (previous) {
      window.clearTimeout(previous.timeout);
      previous.reject(new Error("A newer task brief replaced this request."));
    }
    const requestId = crypto.randomUUID();
    let resolveRequest!: (count: number) => void;
    let rejectRequest!: (cause: Error) => void;
    const completion = new Promise<number>((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    });
    void completion.catch(() => undefined);
    const timeout = window.setTimeout(() => {
      const request = agentTaskCardRequestRef.current;
      if (request?.requestId !== requestId) return;
      agentTaskCardRequestRef.current = undefined;
      request.reject(new Error("The agent did not return task cards within ten minutes. Your brief is still available to retry."));
    }, 600_000);
    agentTaskCardRequestRef.current = { requestId, timeout, resolve: resolveRequest, reject: rejectRequest };

    const existingCards = opsStateRef.current.cards.map((card) => ({
      id: card.id,
      title: card.title,
      detail: card.detail,
      lane: opsStateRef.current.columns.find((column) => column.id === card.columnId)?.role ?? card.columnId,
    }));
    const prompt = [
      `Turn the following general task brief into one or more implementation-ready wheeljack backlog cards for ${project.name}.`,
      `Task brief:\n${brief.trim()}`,
      "Inspect the repository README, documentation, source, tests, and build configuration enough to ground scope and verification in real project evidence. Do not edit files or implement the task.",
      "Return the smallest coherent set of cards. Use one card when the work should stay together; split only when separate outcomes, ordering, or verification justify it. Return at most 8 cards and avoid duplicating existing work.",
      "Each card needs a unique lowercase key, a concise action title, a complete outcome-focused detail, priority (`low`, `normal`, or `high`), observable definitionOfDone, optional constraints, a repository-valid verificationCommand, and reviewPolicy (`human`, `agent`, or `either`). Default reviewPolicy to `agent`.",
      `For work that needs a distinct specialist, optionally add workerSpecialist or reviewerSpecialist with name, standing roleDescription, rationale, and an adapterId from ${JSON.stringify(readyCodingAdapters.map((adapter) => adapter.id))}. Otherwise omit it.`,
      "Use dependencyKeys for dependencies among the new cards and existingDependencyIds only for dependencies on the existing cards listed below. Dependencies must be acyclic and every referenced key or ID must exist.",
      `Existing board cards:\n${JSON.stringify(existingCards, null, 2)}`,
      "Return exactly one final control line with no prose or code fence:",
      `wheeljack.task_cards ${JSON.stringify({ requestId, cards: [{ key: "task-key", title: "Concise action title", detail: "Complete outcome and context", priority: "normal", definitionOfDone: "Observable acceptance criteria", constraints: "", verificationCommand: "repository-valid command", reviewPolicy: "agent", dependencyKeys: [], existingDependencyIds: [], workerSpecialist: { name: "Focused specialist", roleDescription: "Standing role for this task", rationale: "Why this specialization helps", adapterId: selectedAdapterId } }] })}`,
      "Replace the example card with the complete card array.",
    ].join("\n\n");
    const displayPrompt = `Create wheeljack backlog cards from this brief:\n\n${brief.trim()}`;

    let started = false;
    try {
      started = reusableRuntime
        ? await sendAgentPrompt(reusableRuntime, prompt, displayPrompt)
        : await spawnAgent(prompt, { displayPrompt });
    } catch (cause) {
      const request = agentTaskCardRequestRef.current;
      if (request?.requestId === requestId) {
        window.clearTimeout(request.timeout);
        agentTaskCardRequestRef.current = undefined;
        request.reject(new Error(message(cause)));
      }
    }
    if (!started) {
      const request = agentTaskCardRequestRef.current;
      if (request?.requestId === requestId) {
        window.clearTimeout(request.timeout);
        agentTaskCardRequestRef.current = undefined;
        request.reject(new Error("The default agent could not start this task-card request."));
      }
    }
    return completion;
  };

  taskCardProposalHandlerRef.current = async (proposal) => {
    const request = agentTaskCardRequestRef.current;
    if (!request || request.requestId !== proposal.requestId) return;
    window.clearTimeout(request.timeout);
    agentTaskCardRequestRef.current = undefined;
    try {
      const additions = agentTaskCardsFromProposal(proposal, opsStateRef.current);
      await persistOpsImmediately((current) => ({ ...current, cards: [...current.cards, ...additions] }));
      request.resolve(additions.length);
    } catch (cause) {
      request.reject(new Error(`The agent returned task cards wheeljack could not add: ${message(cause)}`));
    }
  };

  const requestOpsDecomposition = (card: OpsCard, plannerId: string) => new Promise<OpsDecompositionProposal>((resolve, reject) => {
    const runtime = currentRuntimes()[plannerId];
    if (!runtime?.structured || !runtime.sessionId) {
      reject(new Error("Choose a connected structured agent."));
      return;
    }
    const prior = agentDecompositionRequestRef.current;
    if (prior) {
      window.clearTimeout(prior.timeout);
      prior.reject(new Error("A newer decomposition request replaced this one."));
    }
    const requestId = crypto.randomUUID();
    const timeout = window.setTimeout(() => {
      const request = agentDecompositionRequestRef.current;
      if (request?.requestId !== requestId) return;
      agentDecompositionRequestRef.current = undefined;
      request.reject(new Error("The planning agent did not return a decomposition within two minutes."));
    }, 120_000);
    agentDecompositionRequestRef.current = { requestId, parentId: card.id, timeout, resolve, reject };
    const agents = Object.values(currentRuntimes())
      .filter((candidate) => candidate.structured && candidate.sessionId)
      .map((candidate) => ({ id: candidate.nodeId, name: agentName(candidate.nodeId), status: candidate.status }));
    const example = {
      requestId,
      parentId: card.id,
      tasks: [{
        key: "short-stable-key",
        title: "Concrete outcome",
        detail: "Scoped implementation work",
        definitionOfDone: "Observable completion condition",
        constraints: "Important boundary",
        verificationCommand: "Focused runnable check",
        expectedFiles: ["path/to/file"],
        dependencyKeys: [],
        agentId: agents[0]?.id,
        workerSpecialist: {
          name: "Focused specialist",
          roleDescription: "Standing role for this child task",
          rationale: "Why specialization improves this task",
          adapterId: runtime.adapterId,
        },
      }],
    };
    void sendAgentPrompt(runtime, [
      `Decompose wheeljack Ops task ${card.id}: ${card.title}`,
      card.detail,
      card.definitionOfDone ? `Definition of done:\n${card.definitionOfDone}` : "",
      card.constraints ? `Constraints:\n${card.constraints}` : "",
      `Available agents:\n${JSON.stringify(agents, null, 2)}`,
      "Plan 2-6 implementation-ready child tasks. Dependencies must reference task keys. Keep file scopes non-overlapping where possible. Do not edit files or start work.",
      "Every child task must include a non-empty, observable definitionOfDone and a repository-valid verificationCommand. Do not use placeholders.",
      `When useful, add workerSpecialist or reviewerSpecialist with name, roleDescription, rationale, and an adapterId from ${JSON.stringify(readyCodingAdapters.map((adapter) => adapter.id))}; otherwise omit it.`,
      "Return exactly one final line and no prose before or after it:",
      `wheeljack.ops_decomposition ${JSON.stringify(example)}`,
    ].filter(Boolean).join("\n\n"));
  });

  const previewOpsDecomposition = async (parent: OpsCard, tasks: OpsDecompositionTaskDraft[]) => {
    if (tasks.some((task) => !task.definitionOfDone.trim() || !task.verificationCommand.trim())) {
      throw new Error("Every decomposed task needs a definition of done and verification command.");
    }
    const readyAgentIds = new Set(Object.values(currentRuntimes())
      .filter((runtime) => runtime.structured && runtime.sessionId && !["running", "in_progress", "starting", "blocked", "needs_input"].includes(runtime.status))
      .map((runtime) => runtime.nodeId));
    const dispatchKeys = opsDispatchableDecompositionKeys(tasks, readyAgentIds);
    const assignments = tasks
      .filter((task) => dispatchKeys.includes(task.key))
      .map((task) => ({
        target: task.agentId!,
        task: opsDecompositionTaskPrompt(parent, task),
        taskId: opsDecompositionTaskId(parent.id, task.key),
      }));
    return {
      dispatchKeys,
      preview: assignments.length ? await previewAssignments(assignments) : undefined,
    };
  };

  const commitOpsDecomposition = async (
    parent: OpsCard,
    tasks: OpsDecompositionTaskDraft[],
    dispatchKeys: string[],
    preview?: RoutePreview,
  ) => {
    if (tasks.some((task) => !task.definitionOfDone.trim() || !task.verificationCommand.trim())) {
      throw new Error("Every decomposed task needs a definition of done and verification command.");
    }
    const assignments = tasks.filter((task) => dispatchKeys.includes(task.key)).map((task) => ({
      target: task.agentId!,
      task: opsDecompositionTaskPrompt(parent, task),
      taskId: opsDecompositionTaskId(parent.id, task.key),
    }));
    const timestamp = new Date().toISOString();
    const ids = new Map(tasks.map((task) => [task.key, opsDecompositionTaskId(parent.id, task.key)]));
    changeOps((current) => ({
      ...current,
      cards: [
        ...current.cards.map((card) => card.id === parent.id
          ? appendOpsTaskEvent({ ...card, kind: "objective", columnId: columnIdForRole(current, "active") }, {
              id: `manual:decompose:${timestamp}`,
              kind: "update",
              timestamp,
              message: `Decomposed into ${tasks.length} child tasks`,
            })
          : card),
        ...tasks.filter((task) => !current.cards.some((card) => card.id === ids.get(task.key))).map((task): OpsCard => {
          const id = ids.get(task.key)!;
          return {
            id,
            kind: "task",
            parentId: parent.id,
            columnId: columnIdForRole(current, "queued"),
            title: task.title,
            detail: task.detail,
            assignee: "Unassigned",
            priority: parent.priority,
            assigneeIds: [],
            agentStatuses: {},
            expectedFiles: task.expectedFiles,
            lastNote: "Ready after decomposition",
            dependencyIds: task.dependencyKeys.flatMap((key) => ids.get(key) ?? []),
            dependencyKinds: Object.fromEntries(task.dependencyKeys.flatMap((key) => ids.get(key) ? [[ids.get(key)!, "soft"]] : [])),
            definitionOfDone: task.definitionOfDone,
            constraints: task.constraints,
            verificationCommand: task.verificationCommand,
            reviewPolicy: parent.reviewPolicy ?? "agent",
            workerSpecialist: task.workerSpecialist,
            reviewerSpecialist: task.reviewerSpecialist,
            events: [{
              id: `manual:decompose:${timestamp}:${task.key}`,
              kind: "update",
              timestamp,
              message: `Created from ${parent.title}; waiting in Ready`,
            }],
          };
        }),
      ],
    }));
    let result: RouteExecuteResult | undefined;
    let dispatchError = "";
    if (assignments.length) {
      try {
        result = await callCore("route_execute", { req: {
          workspaceId: canvas?.id ?? "",
          assignments,
          confirmationToken: preview?.confirmationToken,
        } });
      } catch (cause) {
        dispatchError = message(cause);
      }
    }
    const deliveredIds = new Set(result?.targets.filter((target) => target.delivered).map((target) => target.taskId));
    changeOps((current) => ({
      ...current,
      cards: current.cards.map((card) => {
        const task = tasks.find((candidate) => ids.get(candidate.key) === card.id);
        if (!task || !dispatchKeys.includes(task.key)) return card;
        const delivered = deliveredIds.has(card.id);
        const reason = result?.targets.find((target) => target.taskId === card.id)?.reason ?? dispatchError;
        return appendOpsTaskEvent(delivered ? {
          ...card,
          columnId: columnIdForRole(current, "active"),
          assignee: task.agentId ? agentName(task.agentId) : "Unassigned",
          assigneeIds: task.agentId ? [task.agentId] : [],
          agentStatuses: task.agentId ? { [task.agentId]: "running" } : {},
          lastNote: "Dispatched from decomposition",
          startedAt: timestamp,
        } : {
          ...card,
          lastNote: reason ? `Dispatch deferred: ${reason}` : card.lastNote,
        }, {
          id: `manual:dispatch:${timestamp}:${task.key}`,
          kind: delivered ? "assignment" : "update",
          timestamp,
          targetId: delivered ? task.agentId : undefined,
          message: delivered ? `Started from ${parent.title}` : reason ? `Dispatch deferred: ${reason}` : "Dispatch deferred",
        });
      }),
    }));
    await refreshPlan();
  };

  return {
    generateAgentTaskCards, requestOpsDecomposition, previewOpsDecomposition, commitOpsDecomposition,
  };
}
