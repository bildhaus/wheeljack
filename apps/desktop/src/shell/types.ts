// Shapes shared by the shell hooks and `App`.
import type { OpsAgentRole } from "../opsCoordination";
import type { SpecialistDialogRequest } from "../SpecialistProposalDialog";
import type { PanePlacement } from "../splitTree";
import type {
  AgentSessionIntent,
  BotProfile,
  BotSnapshot,
  CanvasNode,
  OpsCard,
  OpsDecompositionProposal,
  ProjectDocumentKind,
  Session,
} from "../types";

export interface ConfirmationRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  resolve: (confirmed: boolean) => void;
}

export interface AgentDocumentRequest {
  requestId: string;
  kind: ProjectDocumentKind | "bundle";
  kinds: ProjectDocumentKind[];
  contents: Partial<Record<ProjectDocumentKind, string>>;
  timeout: number;
}

export interface AgentTaskCardRequest {
  requestId: string;
  timeout: number;
  resolve: (count: number) => void;
  reject: (cause: Error) => void;
}

export interface AgentDecompositionRequest {
  requestId: string;
  parentId: string;
  timeout: number;
  resolve: (proposal: OpsDecompositionProposal) => void;
  reject: (cause: Error) => void;
}

export interface AgentSpawnOrigin {
  parentNodeId?: string;
  parentSessionId?: string;
  autonomyDepth: number;
  onSpawned?: (node: CanvasNode, session: Session) => void;
}

export interface BotSpawnContext {
  snapshot: BotSnapshot;
  profile?: BotProfile;
}

export interface SpecialistDialogState extends SpecialistDialogRequest {
  launch?: {
    initialPrompt: string;
    displayPrompt: string;
    opsTask?: OpsCard;
    opsRole: OpsAgentRole;
    placement: PanePlacement;
  };
  resolve?: (started: boolean) => void;
}

export interface SpawnAgentOptions {
  /** The task this agent works on or reviews. */
  task?: OpsCard;
  /** What the chat shows as the first message, when it differs from the prompt. */
  displayPrompt?: string;
  role?: OpsAgentRole;
  adapterId?: string;
  origin?: AgentSpawnOrigin;
  placement?: PanePlacement;
  bot?: BotSpawnContext;
  /** Leave the task's status and owner alone: the agent only tidies up after it. */
  preserveTaskState?: boolean;
  intent?: AgentSessionIntent;
}

export interface ErrorToast {
  id: number;
  message: string;
  open: boolean;
}
