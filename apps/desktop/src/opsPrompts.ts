// What task agents are told: the task itself, and the coordination contract around it.
// The core builds the worker prompts for tasks it starts; the shared cases in
// crates/wheeljack-core/src/tests/fixtures/ops_plan.json keep the two in step.
import type { OpsAgentRole } from "./opsCoordination";
import { opsVerificationContractIssues } from "./opsPresence";
import type { CanvasNode, OpsCard, OpsOrchestrationAction, OpsState, PaneRuntime } from "./types";

export interface CoordinationBoardFiles {
  boardId: string;
  tasksPath: string;
  agentsPath: string;
}

export function buildOpsActionPrompt(state: Pick<OpsState, "cards">, card: OpsCard, action: OpsOrchestrationAction): string {
  const dependencies = (card.dependencyIds ?? [])
    .map((id) => state.cards.find((candidate) => candidate.id === id)?.title)
    .filter(Boolean);
  const contract = [
    card.definitionOfDone ? `Definition of done:\n${card.definitionOfDone}` : "",
    card.constraints ? `Constraints:\n${card.constraints}` : "",
    card.verificationCommand ? `Verification:\n${card.verificationCommand}` : "",
  ].filter(Boolean).join("\n\n");
  if (action === "pause") return `Request a pause for Ops task: ${card.title}\n\nPreserve current progress, record a concise handoff, report status as paused, and wait for reassignment or resume.`;
  if (action === "resume") return `Resume Ops task: ${card.title}\n\n${card.detail}\n\nContinue from the recorded handoff and report verification evidence when finished.`;
  if (action === "review") return `Review Ops task: ${card.title}\n\n${card.detail}\n\nInspect the implementation and evidence without modifying project files. Start the final handoff with exactly REVIEW VERDICT: APPROVE or REVIEW VERDICT: REQUEST CHANGES, then explain the evidence and blockers.`;
  return `${action === "transfer" ? "Take ownership of" : "Work on"} Ops task: ${card.title}\n\n${card.detail}${contract ? `\n\n${contract}` : ""}${dependencies.length ? `\n\nDependencies:\n${dependencies.map((title) => `- ${title}`).join("\n")}` : ""}`.trim();
}

export function coordinationBoardSyncRequest(
  state: OpsState,
  cwd: string,
  runtimes: Record<string, PaneRuntime>,
  nodes: CanvasNode[],
  extraCallsigns: string[] = [],
) {
  const objectiveIds = new Set(state.cards.filter((card) => card.kind === "objective" || state.cards.some((candidate) => candidate.parentId === card.id)).map((card) => card.id));
  return {
    cwd,
    callsigns: [...new Set([
      ...nodes.flatMap((node) => runtimes[node.id]?.structured ? [node.title] : []),
      ...extraCallsigns,
    ])],
    tasks: state.cards.filter((card) => !objectiveIds.has(card.id)).map((card) => ({
      id: card.id,
      title: card.title,
      detail: card.detail,
      status: card.columnId,
      assignees: card.assignee.toLowerCase() === "unassigned"
        ? []
        : card.assignee.split(" / ").map((item) => item.trim()).filter(Boolean),
      priority: card.priority,
    })),
  };
}

export function opsTaskAgentPrompt(
  prompt: string,
  card: OpsCard,
  role: OpsAgentRole,
  projectPath: string,
  board: CoordinationBoardFiles,
  callsign: string,
): string {
  const separator = board.agentsPath.includes("\\") ? "\\" : "/";
  const logName = callsign.replace(/[^A-Za-z0-9._-]/g, "-").replace(/^[-_.]+|[-_.]+$/g, "") || "agent";
  const missingContract = role === "worker" && opsVerificationContractIssues(card).length > 0;
  const contractProposal = `wheeljack.ops_contract ${JSON.stringify({
    taskId: card.id,
    definitionOfDone: card.definitionOfDone?.trim() || "<observable completion criteria derived from the finished implementation>",
    constraints: card.constraints?.trim() || "",
    verificationCommand: card.verificationCommand?.trim() || "<repository-valid command that verifies this implementation>",
  })}`;
  return [
    `You are a fresh, dedicated ${role} for wheeljack task ${card.id}: ${card.title}.`,
    `Do not claim unrelated tasks or reuse this session for other work.`,
    role === "reviewer" ? "Review only: inspect the implementation and evidence without modifying project files." : missingContract ? "Implement only this task's objective, then derive its missing verification contract from the finished implementation and repository." : "Implement only this task's contract and verify the result.",
    "",
    "Read before acting:",
    `- ${board.tasksPath} (authoritative live task contract)`,
    `- ${projectPath}${projectPath.endsWith("\\") || projectPath.endsWith("/") ? "" : separator}KANBAN.md only as optional planning context; it may be a snapshot and is never live task status`,
    `- Relevant peer logs under ${board.agentsPath}`,
    "",
    "Coordination lifecycle:",
    `- Your callsign is ${callsign}. Append status events only to ${board.agentsPath}${separator}${logName}.ndjson.`,
    `- Each line is one JSON object with taskId ${card.id}, callsign, task, status, expectedFiles, note, and handoff. You may also include runId and an explicit progress snapshot: { runId, updatedAt, currentStepId?, steps: [{ id, label, state }] }, where state is pending, running, blocked, done, or failed.`,
    "- Report only steps you actually know. Omit progress entirely when you cannot report it truthfully.",
    "- Append running before work; append blocked or needs_input when stuck.",
    role === "worker"
      ? `- If expectedFiles overlaps another active task, use list_agents and send_message to agree on one owner. The yielding agent must emit resolve_file_conflict with taskId ${card.id} and its complete remaining files list; do not edit an overlapping file until one owner remains.`
      : "- If you find overlapping file claims, notify the owning workers; do not edit claimed files during review.",
    role === "reviewer"
      ? "- Before your final response, append completed with a handoff whose first line is exactly REVIEW VERDICT: APPROVE or REVIEW VERDICT: REQUEST CHANGES, followed by concise evidence."
      : missingContract
        ? `- Before your final response, derive the missing contract, run its verification command, commit valuable task changes when working in Git, then append completed with a handoff whose first two lines are exactly the directives below (replace placeholders); put concise evidence on following lines:\n${contractProposal}\nwheeljack.report {"summary":"<outcome>","checks":["<command> — passed"],"risks":[]}`
        : "- Before your final response, run the relevant checks, commit valuable task changes when working in Git, then append completed with a handoff containing one exact `wheeljack.report` JSON line with summary, only checks actually run (including outcome), and known risks; for example: `wheeljack.report {\"summary\":\"Implemented the task\",\"checks\":[\"bun test — passed\"],\"risks\":[]}`. Put concise supporting evidence on following lines. wheeljack will reconcile and integrate the report automatically; do not request a separate reviewer unless risk requires one.",
    "",
    "Task instruction:",
    prompt.trim(),
  ].join("\n");
}
