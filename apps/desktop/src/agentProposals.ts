// Parsers for the structured proposals agents emit in their replies
// (`wheeljack.task_cards`, `wheeljack.project_document`, `wheeljack.control`, ...).
import type {
  AgentControlRequest,
  AgentSpecialistSuggestion,
  OpsCard,
  OpsDecompositionProposal,
  OpsDecompositionTaskDraft,
  ProjectDocumentKind,
} from "./types";
import { specialistSuggestion } from "./bots";
import { columnIdForRole } from "./opsOrchestration";
import { opsDecompositionHasCycle } from "./opsPresence";
import type { OpsState } from "./types";

export interface AgentTaskCardDraft {
  key: string;
  title: string;
  detail: string;
  priority: "low" | "normal" | "high";
  definitionOfDone: string;
  constraints: string;
  verificationCommand: string;
  reviewPolicy: "human" | "agent" | "either";
  dependencyKeys: string[];
  existingDependencyIds: string[];
  workerSpecialist?: AgentSpecialistSuggestion;
  reviewerSpecialist?: AgentSpecialistSuggestion;
}

export interface AgentTaskCardProposal {
  requestId: string;
  cards: AgentTaskCardDraft[];
}

export type AgentProjectDocumentProposal =
  | { requestId: string; kind: ProjectDocumentKind; content: string }
  | { requestId: string; documents: Record<ProjectDocumentKind, string> };

export function parseAgentTaskCardProposals(text: string): AgentTaskCardProposal[] {
  const marker = "wheeljack.task_cards ";
  const values: string[] = [text];
  try {
    const visit = (value: unknown) => {
      if (typeof value === "string") values.push(value);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(JSON.parse(text));
  } catch {
    // Raw line protocols are valid too.
  }
  const proposals = new Map<string, AgentTaskCardProposal>();
  for (const value of values) {
    for (const line of value.split(/\r?\n/)) {
      const index = line.indexOf(marker);
      if (index < 0) continue;
      try {
        const raw = JSON.parse(line.slice(index + marker.length)) as Record<string, unknown>;
        if (typeof raw.requestId !== "string" || !raw.requestId.trim() || !Array.isArray(raw.cards) || raw.cards.length < 1 || raw.cards.length > 8) continue;
        const cards = raw.cards.flatMap((candidate): AgentTaskCardDraft[] => {
          if (!candidate || typeof candidate !== "object") return [];
          const card = candidate as Record<string, unknown>;
          const priority = typeof card.priority === "string" ? card.priority : "normal";
          const reviewPolicy = typeof card.reviewPolicy === "string" ? card.reviewPolicy : "agent";
          const dependencyKeys = card.dependencyKeys ?? [];
          const existingDependencyIds = card.existingDependencyIds ?? [];
          const workerSpecialist = specialistSuggestion(card.workerSpecialist);
          const reviewerSpecialist = specialistSuggestion(card.reviewerSpecialist);
          if (
            typeof card.key !== "string"
            || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(card.key)
            || typeof card.title !== "string"
            || !card.title.trim()
            || typeof card.detail !== "string"
            || !card.detail.trim()
            || !["low", "normal", "high"].includes(priority)
            || typeof card.definitionOfDone !== "string"
            || !card.definitionOfDone.trim()
            || typeof card.verificationCommand !== "string"
            || !card.verificationCommand.trim()
            || !["human", "agent", "either"].includes(reviewPolicy)
            || !Array.isArray(dependencyKeys)
            || dependencyKeys.some((key) => typeof key !== "string")
            || !Array.isArray(existingDependencyIds)
            || existingDependencyIds.some((id) => typeof id !== "string")
            || (card.workerSpecialist !== undefined && !workerSpecialist)
            || (card.reviewerSpecialist !== undefined && !reviewerSpecialist)
          ) return [];
          return [{
            key: card.key,
            title: card.title.trim(),
            detail: card.detail.trim(),
            priority: priority as AgentTaskCardDraft["priority"],
            definitionOfDone: card.definitionOfDone.trim(),
            constraints: typeof card.constraints === "string" ? card.constraints.trim() : "",
            verificationCommand: card.verificationCommand.trim(),
            reviewPolicy: reviewPolicy as AgentTaskCardDraft["reviewPolicy"],
            dependencyKeys: dependencyKeys.map((key) => key.trim()),
            existingDependencyIds: existingDependencyIds.map((id) => id.trim()),
            workerSpecialist,
            reviewerSpecialist,
          }];
        });
        if (cards.length !== raw.cards.length || new Set(cards.map((card) => card.key)).size !== cards.length) continue;
        const proposal = { requestId: raw.requestId, cards };
        proposals.set(JSON.stringify(proposal), proposal);
      } catch {
        // Ignore partial streaming lines until the complete proposal arrives.
      }
    }
  }
  return [...proposals.values()];
}

export function agentTaskCardsFromProposal(
  proposal: AgentTaskCardProposal,
  state: OpsState,
  createId: () => string = () => crypto.randomUUID().replaceAll("-", ""),
): OpsCard[] {
  const existingIds = new Set(state.cards.map((card) => card.id));
  const knownTitles = new Set(state.cards.map((card) => card.title.trim().toLocaleLowerCase()));
  const idsByKey = new Map(proposal.cards.map((card) => [card.key, createId()]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string) => {
    if (visited.has(key)) return;
    if (visiting.has(key)) throw new Error("New task dependencies contain a cycle.");
    const card = proposal.cards.find((candidate) => candidate.key === key);
    if (!card) throw new Error(`New task dependency ${key} does not exist.`);
    visiting.add(key);
    for (const dependencyKey of card.dependencyKeys) visit(dependencyKey);
    visiting.delete(key);
    visited.add(key);
  };
  for (const card of proposal.cards) {
    const normalizedTitle = card.title.trim().toLocaleLowerCase();
    if (knownTitles.has(normalizedTitle)) throw new Error(`Task title already exists: ${card.title}`);
    knownTitles.add(normalizedTitle);
    if (card.dependencyKeys.includes(card.key)) throw new Error(`Task ${card.title} cannot depend on itself.`);
    if (card.existingDependencyIds.some((id) => !existingIds.has(id))) throw new Error(`Task ${card.title} references an unknown existing dependency.`);
    visit(card.key);
  }
  const queuedColumnId = columnIdForRole(state, "queued");
  return proposal.cards.map((card) => ({
    id: idsByKey.get(card.key)!,
    columnId: queuedColumnId,
    title: card.title,
    detail: card.detail,
    assignee: "Unassigned",
    priority: card.priority,
    assigneeIds: [],
    agentStatuses: {},
    expectedFiles: [],
    lastNote: "",
    definitionOfDone: card.definitionOfDone,
    constraints: card.constraints,
    verificationCommand: card.verificationCommand,
    reviewPolicy: card.reviewPolicy,
    workerSpecialist: card.workerSpecialist,
    reviewerSpecialist: card.reviewerSpecialist,
    dependencyIds: [...new Set([
      ...card.dependencyKeys.map((key) => idsByKey.get(key)!),
      ...card.existingDependencyIds,
    ])],
  }));
}

export function parseProjectDocumentProposals(line: string): AgentProjectDocumentProposal[] {
  const values: string[] = [line];
  try {
    const visit = (value: unknown) => {
      if (typeof value === "string") values.push(value);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(JSON.parse(line));
  } catch {
    // Raw line protocols are valid too.
  }
  const proposals = new Map<string, AgentProjectDocumentProposal>();
  for (const value of values) {
    for (const candidate of value.split(/\r?\n/)) {
      for (const marker of ["wheeljack.project_document ", "wheeljack.project_documents "]) {
        const index = candidate.indexOf(marker);
        if (index < 0) continue;
        try {
          const proposal = JSON.parse(candidate.slice(index + marker.length)) as Record<string, unknown>;
          if (marker.endsWith("documents ")) {
            const documents = proposal.documents as Record<string, unknown> | undefined;
            if (
              typeof proposal.requestId === "string" &&
              documents &&
              ["kanban", "prd", "tdd"].every((kind) => typeof documents[kind] === "string")
            ) {
              const parsed = {
                requestId: proposal.requestId,
                documents: {
                  kanban: documents.kanban as string,
                  prd: documents.prd as string,
                  tdd: documents.tdd as string,
                },
              };
              proposals.set(JSON.stringify(parsed), parsed);
            }
          } else if (
            typeof proposal.requestId === "string" &&
            ["kanban", "prd", "tdd"].includes(String(proposal.kind)) &&
            typeof proposal.content === "string"
          ) {
            const parsed = proposal as { requestId: string; kind: ProjectDocumentKind; content: string };
            proposals.set(JSON.stringify(parsed), parsed);
          }
        } catch {
          // Ignore partial streaming lines until the complete proposal arrives.
        }
      }
    }
  }
  return [...proposals.values()];
}

export function parseProjectDocumentProposal(line: string): AgentProjectDocumentProposal | undefined {
  return parseProjectDocumentProposals(line)[0];
}

export function parseAgentControlRequests(text: string): AgentControlRequest[] {
  const marker = "wheeljack.control ";
  const values: string[] = [text];
  try {
    const visit = (value: unknown) => {
      if (typeof value === "string") values.push(value);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(JSON.parse(text));
  } catch {
    // Raw line protocols are valid too.
  }
  const requests = new Map<string, AgentControlRequest>();
  for (const value of values) {
    for (const line of value.split(/\r?\n/)) {
      const index = line.indexOf(marker);
      if (index < 0) continue;
      try {
        const raw = JSON.parse(line.slice(index + marker.length).trim()) as Record<string, unknown>;
        const action = raw.action;
        if (
          typeof raw.id !== "string" ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(raw.id) ||
          !["list_agents", "send_message", "spawn_agent", "handoff_task", "request_review", "resolve_file_conflict"].includes(String(action))
        ) continue;
        const request: AgentControlRequest = {
          id: raw.id,
          action: action as AgentControlRequest["action"],
          target: typeof raw.target === "string" ? raw.target : undefined,
          message: typeof raw.message === "string" ? raw.message : undefined,
          taskId: typeof raw.taskId === "string" ? raw.taskId : undefined,
          adapterId: typeof raw.adapterId === "string" ? raw.adapterId : undefined,
          files: Array.isArray(raw.files) ? raw.files.filter((file): file is string => typeof file === "string") : undefined,
        };
        if (
          (["send_message", "spawn_agent"].includes(request.action) && !request.message?.trim()) ||
          (request.action === "send_message" && !request.target?.trim()) ||
          (["handoff_task", "request_review", "resolve_file_conflict"].includes(request.action) && !request.taskId?.trim()) ||
          (request.action === "resolve_file_conflict" && (
            !Array.isArray(raw.files) || raw.files.some((file) => typeof file !== "string")
          ))
        ) continue;
        requests.set(request.id, request);
      } catch {
        // Ignore partial streaming lines until the complete directive arrives.
      }
    }
  }
  return [...requests.values()];
}

export function parseOpsTaskContractProposal(text: string): {
  taskId: string;
  definitionOfDone: string;
  constraints: string;
  verificationCommand: string;
} | undefined {
  const marker = "wheeljack.ops_contract ";
  for (const line of text.split(/\r?\n/)) {
    const index = line.indexOf(marker);
    if (index < 0) continue;
    try {
      const raw = JSON.parse(line.slice(index + marker.length).trim()) as Record<string, unknown>;
      if (
        typeof raw.taskId !== "string" || !raw.taskId.trim() ||
        typeof raw.definitionOfDone !== "string" || !raw.definitionOfDone.trim() ||
        typeof raw.verificationCommand !== "string" || !raw.verificationCommand.trim()
      ) continue;
      return {
        taskId: raw.taskId,
        definitionOfDone: raw.definitionOfDone.trim(),
        constraints: typeof raw.constraints === "string" ? raw.constraints.trim() : "",
        verificationCommand: raw.verificationCommand.trim(),
      };
    } catch {
      // Ignore malformed contract directives and leave the card visibly incomplete.
    }
  }
  return undefined;
}

export function withoutOpsTaskContractProposal(text: string): string {
  return text.split(/\r?\n/)
    .filter((line) => !line.includes("wheeljack.ops_contract "))
    .join("\n")
    .trim();
}

export function parseOpsDecompositionProposal(line: string): OpsDecompositionProposal | undefined {
  const marker = "wheeljack.ops_decomposition ";
  const values: string[] = [line];
  try {
    const visit = (value: unknown) => {
      if (typeof value === "string") values.push(value);
      else if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") Object.values(value).forEach(visit);
    };
    visit(JSON.parse(line));
  } catch {
    // Raw line protocols are valid too.
  }
  for (const value of values) {
    const index = value.indexOf(marker);
    if (index < 0) continue;
    try {
      const raw = JSON.parse(value.slice(index + marker.length)) as Record<string, unknown>;
      if (typeof raw.requestId !== "string" || typeof raw.parentId !== "string" || !Array.isArray(raw.tasks) || raw.tasks.length < 2 || raw.tasks.length > 6) continue;
      const tasks = raw.tasks.flatMap((candidate): OpsDecompositionTaskDraft[] => {
        if (!candidate || typeof candidate !== "object") return [];
        const task = candidate as Record<string, unknown>;
        if (
          typeof task.key !== "string" ||
          !/^[a-z0-9][a-z0-9-]{0,39}$/.test(task.key) ||
          typeof task.title !== "string" ||
          typeof task.detail !== "string" ||
          typeof task.definitionOfDone !== "string" ||
          !task.definitionOfDone.trim() ||
          typeof task.verificationCommand !== "string" ||
          !task.verificationCommand.trim()
        ) return [];
        return [{
          key: task.key,
          title: task.title,
          detail: task.detail,
          definitionOfDone: typeof task.definitionOfDone === "string" ? task.definitionOfDone : "",
          constraints: typeof task.constraints === "string" ? task.constraints : "",
          verificationCommand: typeof task.verificationCommand === "string" ? task.verificationCommand : "",
          expectedFiles: Array.isArray(task.expectedFiles) ? task.expectedFiles.filter((file): file is string => typeof file === "string") : [],
          dependencyKeys: Array.isArray(task.dependencyKeys) ? task.dependencyKeys.filter((key): key is string => typeof key === "string") : [],
          agentId: typeof task.agentId === "string" ? task.agentId : undefined,
          workerSpecialist: specialistSuggestion(task.workerSpecialist),
          reviewerSpecialist: specialistSuggestion(task.reviewerSpecialist),
        }];
      });
      const keys = new Set(tasks.map((task) => task.key));
      if (
        tasks.length !== raw.tasks.length ||
        raw.tasks.some((candidate) => {
          if (!candidate || typeof candidate !== "object") return true;
          const task = candidate as Record<string, unknown>;
          return (task.workerSpecialist !== undefined && !specialistSuggestion(task.workerSpecialist))
            || (task.reviewerSpecialist !== undefined && !specialistSuggestion(task.reviewerSpecialist));
        }) ||
        keys.size !== tasks.length ||
        tasks.some((task) => task.dependencyKeys.some((key) => !keys.has(key) || key === task.key)) ||
        opsDecompositionHasCycle(tasks)
      ) continue;
      return { requestId: raw.requestId, parentId: raw.parentId, tasks };
    } catch {
      // Ignore partial streaming lines until the complete proposal arrives.
    }
  }
  return undefined;
}

export function opsDecompositionTaskId(parentId: string, key: string) {
  return `${parentId}:${key}`;
}

export function opsDecompositionTaskPrompt(parent: OpsCard, task: OpsDecompositionTaskDraft) {
  return [
    `Work on Ops child task: ${task.title}`,
    `Parent task: ${parent.title}`,
    task.detail,
    task.definitionOfDone ? `Definition of done:\n${task.definitionOfDone}` : "",
    task.constraints ? `Constraints:\n${task.constraints}` : "",
    task.verificationCommand ? `Verification:\n${task.verificationCommand}` : "",
    task.expectedFiles.length ? `Expected files:\n${task.expectedFiles.map((file) => `- ${file}`).join("\n")}` : "",
  ].filter(Boolean).join("\n\n");
}
