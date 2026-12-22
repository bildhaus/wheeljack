// Turns the Plan into KANBAN.md, PRD.md and TDD.md writes, and agent proposals back into documents.
import type { AgentProjectDocumentProposal } from "../agentProposals";
import { renderKanban } from "../opsOrchestration";
import type { OpsState, ProjectDocumentKind, ProjectDocumentWrite, ProjectDocumentWritePreview, ProjectDocuments } from "../types";

export interface PendingDocumentWrite {
  title: string;
  projectPath: string;
  writes: ProjectDocumentWrite[];
  preview: ProjectDocumentWritePreview;
}

export function projectDocumentName(kind: ProjectDocumentKind): string {
  return `${kind.toUpperCase()}.md`;
}

export function mergeAgentProjectDocumentProposal(
  requestId: string,
  kinds: ProjectDocumentKind[],
  current: Partial<Record<ProjectDocumentKind, string>>,
  proposal: AgentProjectDocumentProposal,
): Partial<Record<ProjectDocumentKind, string>> | undefined {
  if (proposal.requestId !== requestId) return undefined;
  const next = { ...current };
  if ("documents" in proposal) {
    for (const kind of kinds) next[kind] = proposal.documents[kind];
    return next;
  }
  if (!kinds.includes(proposal.kind)) return undefined;
  next[proposal.kind] = proposal.content;
  return next;
}

export function projectDocumentRevisions(documents: ProjectDocuments): string {
  return (["kanban", "prd", "tdd"] as const)
    .map((kind) => documents.documents[kind].revision)
    .join(":");
}

export function projectDocumentWrites(
  state: OpsState,
  documents: ProjectDocuments,
  force = false,
): ProjectDocumentWrite[] {
  const contents = {
    kanban: renderKanban(state),
    prd: state.prd,
    tdd: state.tdd,
  };
  return (["kanban", "prd", "tdd"] as const).flatMap((kind) => {
    const document = documents.documents[kind];
    if (!document.exists || (kind === "kanban" && !force && document.format !== "wheeljack-v1")) return [];
    const content = contents[kind];
    if (!force && document.content === content) return [];
    return [{ kind, content, expectedRevision: document.revision }];
  });
}

export function projectSpecificationDocumentWrites(
  state: OpsState,
  documents: ProjectDocuments,
  force = false,
): ProjectDocumentWrite[] {
  return projectDocumentWrites(state, documents, force).filter((write) => write.kind !== "kanban");
}

export function projectDocumentTemplate(kind: "prd" | "tdd", name: string): string {
  return kind === "prd"
    ? `# ${name} product requirements\n\n## Outcome\n\nDescribe the user-visible outcome.\n\n## Workflow\n\n1. Define the primary workflow.\n2. Identify approval and recovery points.\n\n## Constraints\n\n- Local-first by default.\n- Preserve existing project and session data.\n\n## Acceptance criteria\n\n- The workflow is usable with keyboard and screen reader.\n- Packaged Windows and macOS builds behave consistently.\n`
    : `# ${name} technical design\n\n## Architecture\n\nReact owns presentation; wheeljack-core owns durable state and native sessions.\n\n## Data contracts\n\nDocument protocol-v2 requests, events, and recovery behavior.\n\n## Risks\n\n- Terminal fidelity under concurrent output.\n- Platform differences between WebView2 and WKWebView.\n\n## Validation\n\n- Focused reducer and host tests.\n- Actual Tauri runtime interaction.\n- Packaged smoke test on Windows and macOS.\n`;
}
