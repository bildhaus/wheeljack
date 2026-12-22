import { useRef, useState, type Dispatch, type SetStateAction, type RefObject } from "react";
import type { AgentProjectDocumentProposal } from "../agentProposals";
import { callCore } from "../core";
import {
  hasProjectPlanDocuments,
  kanbanVerificationContractIssues,
  mergeProjectDocuments,
  mergeProjectSpecificationDocuments,
  renderKanban,
} from "../opsOrchestration";
import { opsVerificationContractIssues } from "../opsPresence";
import { addDocumentStarterTasks } from "../opsStarterTasks";
import type { OpsPage, ShellSurface } from "../ParitySurfaces";
import { type PendingDocumentWrite, projectDocumentName } from "./projectDocuments";
import { opsStateRef, setOpsState } from "../state/opsStore";
import { currentRuntimes } from "../state/runtimesStore";
import { canvasRef, nodesRef, projectRef } from "../state/workspaceStore";
import type {
  AgentImageAttachment,
  Canvas,
  CanvasNode,
  OpsState,
  PaneRuntime,
  Project,
  ProjectDocumentKind,
  ProjectDocumentWrite,
  ProjectDocuments,
} from "../types";
import { message } from "../values";
import {
  mergeAgentProjectDocumentProposal,
  projectDocumentRevisions,
  projectDocumentTemplate,
  projectSpecificationDocumentWrites,
} from "./projectDocuments";
import type { AgentDocumentRequest, SpawnAgentOptions } from "./types";

interface ProjectDocumentsDeps {
  project: Project | undefined;
  documentWritePendingRef: RefObject<boolean>;
  activatePlan: (canvasId?: string | undefined) => void;
  projectDocumentsRef: RefObject<ProjectDocuments | undefined>;
  setDocumentConflict: Dispatch<SetStateAction<ProjectDocuments | undefined>>;
  setDocumentSaveStatus: Dispatch<SetStateAction<"idle" | "saving" | "saved" | "conflict" | "error">>;
  setProjectDocuments: Dispatch<SetStateAction<ProjectDocuments | undefined>>;
  changeOps: (change: (current: OpsState) => OpsState) => void;
  setError: (nextError: string) => void;
  opsTimerRef: RefObject<number | undefined>;
  persistOpsQueued: (next: OpsState, activeCanvas: Canvas, activeProject: Project, activeRuntimes: Record<string, PaneRuntime>, activeNodes: CanvasNode[], waitForProjection?: boolean) => Promise<void> | Promise<OpsState>;
  documentConflict: ProjectDocuments | undefined;
  runtimes: Record<string, PaneRuntime>;
  selectedAdapterReady: boolean;
  sendAgentPrompt: (runtime: PaneRuntime, prompt: string, displayPrompt?: string, images?: AgentImageAttachment[]) => Promise<boolean>;
  spawnAgent: (initialPrompt?: string, options?: SpawnAgentOptions) => Promise<boolean>;
  documentProposalHandlerRef: RefObject<((proposal: AgentProjectDocumentProposal) => void) | undefined>;
  setOpsPage: Dispatch<SetStateAction<OpsPage>>;
  showSurface: (nextSurface: ShellSurface) => void;
}

/** Edits, reviews and generates KANBAN.md, PRD.md and TDD.md. */
export function useProjectDocuments({
  project, documentWritePendingRef, activatePlan, projectDocumentsRef, setDocumentConflict,
  setDocumentSaveStatus, setProjectDocuments, changeOps, setError, opsTimerRef, persistOpsQueued,
  documentConflict, runtimes, selectedAdapterReady, sendAgentPrompt, spawnAgent, documentProposalHandlerRef,
  setOpsPage, showSurface,
}: ProjectDocumentsDeps) {
  const [pendingDocumentWrite, setPendingDocumentWrite] = useState<PendingDocumentWrite>();
  const agentDocumentRequestRef = useRef<AgentDocumentRequest | undefined>(undefined);

  const refreshProjectDocuments = async (nextProject = project, force = false) => {
    if (!nextProject?.path || (documentWritePendingRef.current && !force)) return;
    const next = await callCore("project_documents_read", {
      projectPath: nextProject.path,
    });
    if (projectRef.current?.id !== nextProject.id) return;
    if (hasProjectPlanDocuments(next) && canvasRef.current?.projectId === nextProject.id) {
      activatePlan(canvasRef.current.id);
    }
    const current = projectDocumentsRef.current;
    if (
      !force &&
      current?.projectPath === next.projectPath &&
      projectDocumentRevisions(current) === projectDocumentRevisions(next)
    ) return;
    if (
      !force &&
      current?.projectPath === next.projectPath &&
      projectSpecificationDocumentWrites(opsStateRef.current, current).length > 0
    ) {
      setDocumentConflict(next);
      setDocumentSaveStatus("conflict");
      return;
    }
    projectDocumentsRef.current = next;
    setProjectDocuments(next);
    setDocumentConflict(undefined);
    setDocumentSaveStatus("saved");
    const merged = mergeProjectSpecificationDocuments(opsStateRef.current, next);
    setOpsState(merged);
  };

  const updateOpsDocument = (kind: "prd" | "tdd", value: string) => {
    setDocumentSaveStatus("saving");
    changeOps((current) => ({ ...current, [kind]: value }));
  };

  const reviewProjectDocumentWrites = async (title: string, writes: ProjectDocumentWrite[], requireCompleteTaskContracts = false) => {
    if (!project || !writes.length) return;
    const baseline = projectDocumentsRef.current;
    try {
      const preview = await callCore("project_documents_preview_write", {
        req: { projectPath: project.path, writes },
      });
      const kanbanWrite = preview.writes.find((write) => write.kind === "kanban");
      const contractIssues = requireCompleteTaskContracts && kanbanWrite
        ? kanbanVerificationContractIssues(kanbanWrite.content)
        : [];
      if (contractIssues.length) {
        throw new Error(`The agent returned incomplete task contracts for: ${contractIssues.join(", ")}. Re-run project analysis.`);
      }
      setPendingDocumentWrite({
        title,
        projectPath: project.path,
        writes: preview.writes,
        preview,
      });
    } catch (cause) {
      setError(message(cause));
      const disk = await callCore("project_documents_read", {
        projectPath: project.path,
      }).catch(() => undefined);
      if (disk && baseline && projectDocumentRevisions(disk) !== projectDocumentRevisions(baseline)) {
        setDocumentConflict(disk);
        setDocumentSaveStatus("conflict");
      } else {
        setDocumentSaveStatus("error");
      }
    }
  };

  const commitPendingDocumentWrite = async () => {
    if (!pendingDocumentWrite) return;
    activatePlan();
    const baseline = projectDocumentsRef.current;
    setDocumentSaveStatus("saving");
    try {
      window.clearTimeout(opsTimerRef.current);
      if (canvasRef.current && projectRef.current) {
        await persistOpsQueued(opsStateRef.current, canvasRef.current, projectRef.current, currentRuntimes(), nodesRef.current);
      }
      const saved = await callCore("project_documents_commit_write", {
        req: {
          projectPath: pendingDocumentWrite.projectPath,
          writes: pendingDocumentWrite.writes,
          confirmationToken: pendingDocumentWrite.preview.confirmationToken,
        },
      });
      projectDocumentsRef.current = saved;
      setProjectDocuments(saved);
      setDocumentConflict(undefined);
      setDocumentSaveStatus("saved");
      const merged = mergeProjectDocuments(opsStateRef.current, saved);
      setOpsState(merged);
      const activeCanvas = canvasRef.current;
      const activeProject = projectRef.current;
      if (activeCanvas && activeProject && activeProject.path === pendingDocumentWrite.projectPath) {
        await persistOpsQueued(merged, activeCanvas, activeProject, currentRuntimes(), nodesRef.current);
      }
      setPendingDocumentWrite(undefined);
    } catch (cause) {
      setError(message(cause));
      setPendingDocumentWrite(undefined);
      if (project) {
        const disk = await callCore("project_documents_read", {
          projectPath: project.path,
        }).catch(() => undefined);
        if (disk && baseline && projectDocumentRevisions(disk) !== projectDocumentRevisions(baseline)) {
          setDocumentConflict(disk);
          setDocumentSaveStatus("conflict");
        } else {
          setDocumentSaveStatus("error");
        }
      }
    }
  };

  const createProjectDocument = (kind: ProjectDocumentKind) => {
    const documents = projectDocumentsRef.current;
    const document = documents?.documents[kind];
    if (!documents || !document || document.exists) return;
    const content = kind === "kanban"
      ? renderKanban(opsStateRef.current)
      : opsStateRef.current[kind] || projectDocumentTemplate(kind, project?.name ?? "Project");
    void reviewProjectDocumentWrites(`Create ${projectDocumentName(kind)}`, [{
      kind,
      content,
      expectedRevision: document.revision,
    }]);
  };

  const normalizeKanban = () => {
    const document = projectDocumentsRef.current?.documents.kanban;
    if (!document) return;
    const importing = document.exists && document.format === "importable";
    void reviewProjectDocumentWrites(importing ? "Import KANBAN.md into Plan" : "Export Plan snapshot to KANBAN.md", [{
      kind: "kanban",
      content: importing ? document.content : renderKanban(opsStateRef.current),
      expectedRevision: document.revision,
    }]);
  };

  const migrateLegacyOps = () => {
    const documents = projectDocumentsRef.current;
    if (!documents) return;
    const writes: ProjectDocumentWrite[] = [];
    if (!documents.documents.kanban.exists && opsStateRef.current.cards.length) {
      writes.push({
        kind: "kanban",
        content: renderKanban(opsStateRef.current),
        expectedRevision: documents.documents.kanban.revision,
      });
    }
    for (const kind of ["prd", "tdd"] as const) {
      if (!documents.documents[kind].exists && opsStateRef.current[kind]) {
        writes.push({
          kind,
          content: opsStateRef.current[kind],
          expectedRevision: documents.documents[kind].revision,
        });
      }
    }
    if (!writes.length) {
      setError("There is no legacy Ops content to migrate.");
      return;
    }
    void reviewProjectDocumentWrites("Migrate legacy Ops files", writes);
  };

  const reloadProjectDocuments = () => {
    if (!documentConflict) return;
    window.clearTimeout(opsTimerRef.current);
    projectDocumentsRef.current = documentConflict;
    setProjectDocuments(documentConflict);
    const merged = mergeProjectSpecificationDocuments(opsStateRef.current, documentConflict);
    setOpsState(merged);
    setDocumentConflict(undefined);
    setDocumentSaveStatus("saved");
  };

  const overwriteProjectDocuments = () => {
    if (!documentConflict) return;
    window.clearTimeout(opsTimerRef.current);
    const writes = projectSpecificationDocumentWrites(opsStateRef.current, documentConflict, true);
    if (!writes.length) return;
    void reviewProjectDocumentWrites("Overwrite changed project files", writes);
  };

  const generateOpsDocument = (kind: "prd" | "tdd") => {
    const document = projectDocumentsRef.current?.documents[kind];
    if (!document?.exists) return;
    void reviewProjectDocumentWrites(`Replace ${projectDocumentName(kind)} with a template`, [{
      kind,
      content: projectDocumentTemplate(kind, project?.name ?? "Project"),
      expectedRevision: document.revision,
    }]);
  };

  const generateProjectDocumentWithAgent = async (kind: ProjectDocumentKind | "bundle") => {
    const documents = projectDocumentsRef.current;
    const runtime = Object.values(runtimes).find((candidate) => candidate.structured && candidate.sessionId);
    if (!project || !documents) return;
    if (!runtime && kind !== "bundle") {
      setError("Start a structured agent before generating a project document.");
      return;
    }
    if (!runtime && !selectedAdapterReady) {
      setError("Verify a coding agent in Settings before bootstrapping this project.");
      return;
    }
    const prior = agentDocumentRequestRef.current;
    if (prior) window.clearTimeout(prior.timeout);
    const requestId = crypto.randomUUID();
    const allKinds: ProjectDocumentKind[] = ["kanban", "prd", "tdd"];
    const missingKinds = allKinds.filter((candidate) => !documents.documents[candidate].exists);
    const doneColumnIds = new Set(opsStateRef.current.columns.filter((column) => column.role === "done").map((column) => column.id));
    const incompleteContractCards = opsStateRef.current.cards.filter((card) =>
      !doneColumnIds.has(card.columnId) && opsVerificationContractIssues(card).length > 0);
    const bundleKinds = missingKinds.length
      ? allKinds.filter((candidate) => missingKinds.includes(candidate) || (candidate === "kanban" && incompleteContractCards.length > 0))
      : allKinds;
    const kinds = kind === "bundle" ? bundleKinds : [kind];
    const timeout = window.setTimeout(() => {
      const request = agentDocumentRequestRef.current;
      if (request?.requestId !== requestId) return;
      agentDocumentRequestRef.current = undefined;
      const documents = projectDocumentsRef.current;
      const completedKinds = request.kinds.filter((documentKind) => typeof request.contents[documentKind] === "string");
      if (documents && completedKinds.length) {
        void reviewProjectDocumentWrites(
          request.kind === "bundle" ? "Review partial agent project plan" : `Review agent ${projectDocumentName(request.kind)}`,
          completedKinds.map((documentKind) => ({
            kind: documentKind,
            content: request.contents[documentKind]!,
            expectedRevision: documents.documents[documentKind].revision,
          })),
          request.kind === "kanban" || completedKinds.includes("kanban"),
        );
        setError(`The agent returned ${completedKinds.length} of ${request.kinds.length} requested project documents within ten minutes. The completed proposals are ready for review.`);
        return;
      }
      setError(`The agent did not return ${kind === "bundle" ? "the project plan" : projectDocumentName(kind)} within ten minutes.`);
    }, 600_000);
    agentDocumentRequestRef.current = { requestId, kind, kinds, contents: {}, timeout };
    const prompt = kind === "bundle"
      ? [
          `Analyze the current repository state for ${project.name}, then draft one coherent project plan.`,
          "Inspect the README, documentation, source, tests, build files, and Git status. Ground claims in repository evidence and mark unknowns explicitly.",
          "PRD.md must describe the current product reality, intended outcome, workflows, constraints, and acceptance criteria. TDD.md must describe the current architecture, contracts, risks, and validation.",
          "KANBAN.md must contain only remaining work and identified gaps, not reconstructed completed work. Use wheeljack v1 markdown with `wheeljack-kanban: 1` frontmatter and `<!-- wheeljack:column {\"id\":\"...\",\"role\":\"queued|active|review|done\"} -->` beneath every column heading. Keep the Done column empty.",
          "For each Kanban card, use a concise action title on the `- [ ]` line (roughly 3-7 words) and put the full objective and context in indented description lines below it. Never put the description in the title.",
          "Every non-Done Kanban card must have one `wheeljack:task` metadata comment with a stable id, priority, assignee, non-empty observable definitionOfDone, optional constraints, repository-valid non-empty verificationCommand, and reviewPolicy (`human`, `agent`, or `either`). Default to agent review. Example: `<!-- wheeljack:task {\"id\":\"stable-task-id\",\"priority\":\"normal\",\"assignee\":\"Unassigned\",\"definitionOfDone\":\"Observable acceptance criteria\",\"constraints\":\"\",\"verificationCommand\":\"bun run test\",\"reviewPolicy\":\"agent\"} -->`.",
          "Preserve the IDs and existing non-empty contract fields of current cards. Fill every missing definitionOfDone or verificationCommand using repository evidence; never use placeholder text or a command that is not valid for this repository.",
          "Keep each document under 12,000 characters and the combined markdown under 36,000 characters. Prefer concise verified decisions, contracts, and remaining work over repository narration.",
          incompleteContractCards.length ? `Cards requiring contract backfill:\n${JSON.stringify(incompleteContractCards.map((card) => ({ id: card.id, title: card.title, detail: card.detail, definitionOfDone: card.definitionOfDone ?? "", verificationCommand: card.verificationCommand ?? "" })), null, 2)}` : "No existing cards require contract backfill.",
          `Do not edit files. Return exactly ${kinds.length} final control ${kinds.length === 1 ? "line" : "lines"}, one for each requested document, with no prose or code fences. Emit each line as soon as that document is complete:`,
          ...kinds.map((documentKind) => `wheeljack.project_document ${JSON.stringify({ requestId, kind: documentKind, content: `<complete ${projectDocumentName(documentKind)} markdown>` })}`),
          "Replace every placeholder with that complete document as a JSON string. Preserve useful facts from existing project-plan documents.",
        ].join("\n\n")
      : [
          `Draft the complete ${projectDocumentName(kind)} for ${project.name}.`,
          kind === "kanban" ? "Every non-Done card must include non-empty definitionOfDone and verificationCommand fields in its wheeljack:task metadata. Derive both from repository evidence; never use placeholders or an invalid command." : "",
          "Do not edit files. Return exactly one final line and no prose before or after it:",
          `wheeljack.project_document ${JSON.stringify({ requestId, kind, content: "<complete markdown>" })}`,
          "Replace <complete markdown> with the full document as a JSON string.",
          (kind === "kanban" ? renderKanban(opsStateRef.current) : opsStateRef.current[kind])
            ? `Current document:\n${kind === "kanban" ? renderKanban(opsStateRef.current) : opsStateRef.current[kind]}`
            : "There is no current document.",
        ].filter(Boolean).join("\n\n");
    const displayPrompt = kind === "bundle"
      ? missingKinds.length
        ? `Bootstrap this project's missing plan documents${incompleteContractCards.length ? ` and backfill ${incompleteContractCards.length} task ${incompleteContractCards.length === 1 ? "contract" : "contracts"}` : ""} from its current repository state.`
        : `Re-analyze this project and propose reviewed updates to its PRD, TDD, and Kanban documents${incompleteContractCards.length ? `, including ${incompleteContractCards.length} missing task ${incompleteContractCards.length === 1 ? "contract" : "contracts"}` : ""}.`
      : `Draft ${projectDocumentName(kind)} from the current project state.`;
    const started = runtime
      ? await sendAgentPrompt(runtime, prompt, displayPrompt)
      : await spawnAgent(prompt, { displayPrompt });
    if (!started && agentDocumentRequestRef.current?.requestId === requestId) {
      window.clearTimeout(timeout);
      agentDocumentRequestRef.current = undefined;
    }
  };

  documentProposalHandlerRef.current = (proposal) => {
    const request = agentDocumentRequestRef.current;
    if (!request) return;
    const contents = mergeAgentProjectDocumentProposal(
      request.requestId,
      request.kinds,
      request.contents,
      proposal,
    );
    if (!contents) return;
    request.contents = contents;
    if (!request.kinds.every((kind) => typeof contents[kind] === "string")) return;
    window.clearTimeout(request.timeout);
    agentDocumentRequestRef.current = undefined;
    const documents = projectDocumentsRef.current;
    if (!documents) return;
    const writes = request.kinds.map((kind) => ({
      kind,
      content: contents[kind]!,
      expectedRevision: documents.documents[kind].revision,
    }));
    void reviewProjectDocumentWrites(
      request.kind === "bundle" ? "Review agent project plan" : `Review agent ${projectDocumentName(request.kind)}`,
      writes,
      request.kind === "bundle" || request.kind === "kanban",
    );
  };

  const createDocumentTasks = (kind: "prd" | "tdd") => {
    changeOps((current) => addDocumentStarterTasks(current, kind));
    setOpsPage("board");
  };

  const bootstrapProjectPlan = () => {
    showSurface("ops");
    void generateProjectDocumentWithAgent("bundle");
  };

  return {
    pendingDocumentWrite, setPendingDocumentWrite, refreshProjectDocuments, updateOpsDocument,
    commitPendingDocumentWrite, createProjectDocument, normalizeKanban, migrateLegacyOps,
    reloadProjectDocuments, overwriteProjectDocuments, generateOpsDocument, generateProjectDocumentWithAgent,
    createDocumentTasks, bootstrapProjectPlan,
  };
}
