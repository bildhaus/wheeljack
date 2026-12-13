import type * as Wire from "./generated/core";
import type { ThemeDefinition } from "./theme";

export type JsonObject = Record<string, unknown>;

/**
 * Types that cross the core boundary are generated from the Rust wire types into
 * `generated/core.ts` and aliased here. Field names and optionality always come
 * from Rust; the shell only narrows a field where it knows more than the wire
 * type says, such as a string the core restricts to a few values.
 */
type Narrow<W, N extends { [K in keyof N]: K extends keyof W ? unknown : never }> = Omit<W, keyof N> & N;

export interface CoreEventEnvelope {
  event: string;
  payload: JsonObject;
  protocolVersion: number;
  eventId: string;
  sequence: number;
}

export interface CoreConnection {
  appDataDir: string;
  version: string;
  reused: boolean;
  adapterEnvironment?: AdapterEnvironment;
  protocolVersion?: number;
  capabilities?: string[];
}

export interface AdapterEnvironment {
  source: "process" | "login-shell" | "fallbacks";
  shell?: string;
  pathEntryCount: number;
  warning?: string;
}

export interface CoreStatus {
  platform: string;
  version: string;
  appDataDir: string;
  updateDir: string;
  testMode: boolean;
  recoveredSessions: number;
  migrated: boolean;
  startupRecovery: StartupRecoveryState;
}

export type StartupRecoveryState = Wire.StartupRecoveryState;

export type Project = Wire.ProjectDto;

export type CanvasNode = Wire.CanvasNodeDto;

export type Canvas = Pick<Wire.CanvasDto, "id" | "projectId" | "name" | "themeId"> & { nodes: CanvasNode[] };

/**
 * A session as the shell tracks it: either live (`SessionDto`, from a spawn) or a
 * history row (`session_list`). History rows may lack a start time and carry the
 * extra history fields.
 */
export type Session = Narrow<Wire.SessionDto, {
  // Optional here: the shell also builds session references from usage rows.
  intent?: AgentSessionIntent;
  startedAt: string | null;
}>
  & Partial<Pick<Wire.SessionHistoryItemDto, "projectId" | "endedAt" | "chunkCount" | "transcriptPreview">>;

export type ProjectFileCatalog = Wire.ProjectFileCatalogDto;

export type AgentAccessMode = "default" | "full";
export type AgentSessionIntent = "ask" | "code";

export type AgentEffort = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";

export function agentEffortOptions(adapterId: string): AgentEffort[] {
  if (adapterId === "codex-cli") return ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"];
  if (adapterId === "claude-code") return ["low", "medium", "high", "xhigh", "max"];
  return ["off", "minimal", "low", "medium", "high", "xhigh", "max"];
}

export type AgentRuntimeCapabilities = Wire.StructuredDriverCapabilities;

export type PromptDeliveryState = "queued" | "dispatching" | "delivered" | "failed" | "indeterminate" | "blocked" | "canceled";

export type PromptDelivery = Narrow<Wire.PromptDeliveryDto, { mode: "auto" | "next" | "steer"; state: PromptDeliveryState }>;

export type LifecycleTask = Wire.LifecycleTask;

export type LifecycleManifest = Wire.LifecycleManifestDto;

export type LifecycleRun = Narrow<Wire.LifecycleRunDto, { kind: "setup" | "preview" }>;

export type SessionTranscript = Wire.SessionTranscriptDto;

export type SessionHistoryItem = Narrow<Wire.SessionHistoryItemDto, { intent: AgentSessionIntent }>;

export type SessionSearchResult = Wire.SessionSearchResultDto;

export type Adapter = Pick<Wire.AdapterDto, "id" | "displayName" | "status" | "setupHint" | "enabled" | "supportsStructured" | "supportedApprovalPolicies">
  & Partial<Pick<Wire.AdapterDto, "icon">>
  & {
    streaming?: { preferred?: { protocol?: string } };
    /** Attached by the shell after probing; not part of the adapter record. */
    probe?: AdapterProbe;
  };

export type AdapterProbe = Wire.AdapterProbeDto;

export type AdapterUpdatePlan = Wire.AdapterUpdatePlan;

export type AdapterUpdateSkip = Wire.AdapterUpdateSkip;

export type AdapterUpdatePreview = Wire.AdapterUpdateCatalog & { confirmationToken?: string; requiresConfirmation: boolean };

export type AdapterUpdateResult = Wire.AdapterUpdateResult;

export interface AdapterUpdateExecution {
  results: AdapterUpdateResult[];
}

export interface AgentProfile {
  adapterId: string;
  provider: string;
  model: string;
  thinking: AgentEffort;
  approvalPolicy: string;
}

export type BotScope = "global" | "project";

export type BotLaunch = Narrow<Wire.BotLaunchDto, { thinking?: AgentEffort }>;

export type BotProfile = Narrow<Wire.BotProfileDto, { scope: BotScope; launch: BotLaunch }>;

export type BotProfileInput = Narrow<Wire.BotProfileInput, { scope: BotScope; launch: BotLaunch }>;

export interface AgentSpecialistSuggestion {
  name: string;
  roleDescription: string;
  rationale: string;
  adapterId?: string;
}

export interface BotSnapshot {
  profileId?: string;
  scope?: BotScope;
  source: "saved" | "one-off";
  name: string;
  roleDescription: string;
  avatarSeed: string;
  launch: BotLaunch;
}

export type SessionTranscriptPage = Wire.SessionTranscriptPageDto;

export interface AgentModelOption {
  id: string;
  label: string;
  description?: string;
  provider?: string;
  efforts: AgentEffort[];
  defaultEffort?: AgentEffort;
  isDefault?: boolean;
}

export interface AgentModelCatalog {
  models: AgentModelOption[];
}

export interface ActivityEvent {
  id: number;
  sessionId: string;
  seq: number;
  kind: string;
  status: string;
  message: string;
  payload: JsonObject;
  isRead: boolean;
  createdAt: string;
  nodeId?: string;
  nodeTitle?: string;
  adapterId?: string;
}

export type GitStatus = Wire.GitStatusDto;

export type GitDiff = Wire.GitDiffDto;

export type GitWorktree = Wire.GitWorktreeDto;

export type GitWorktreeCreateResult = Wire.GitWorktreeCreateResult;

export type GitTaskWorkspacePreserved = Wire.GitTaskWorkspacePreservedDto;

export type GitTaskWorkspacesCleanupResult = Wire.GitTaskWorkspacesCleanupResult;

export type GitWorktreeReview = Wire.GitWorktreeReviewResult;

export type GitWorktreeIntegrate = Narrow<Wire.GitWorktreeIntegrateResult, { status: "integrated" | "empty" | "source_dirty" | "target_dirty" | "conflict" | "orphaned_source" | "verification_stale" }>;

export interface OpsReviewEvidence {
  scope: "task" | "shared";
  isRepo: boolean;
  branch: string;
  changedFiles: string[];
  text: string;
  truncated: boolean;
  worktreePath?: string;
  baseCommit?: string;
  snapshotId?: string;
}

export type RouteTargetPreview = Wire.RouteTargetPreviewDto;

export type RoutePreview = Wire.RoutePreviewDto;

export interface RouteAssignment {
  target: string;
  task: string;
  taskId?: string;
}

export type RouteExecuteResult = Wire.RouteExecuteDto;

export interface OpsCard {
  id: string;
  kind?: "task" | "objective";
  columnId: string;
  title: string;
  detail: string;
  assignee: string;
  priority: string;
  assigneeIds: string[];
  agentStatuses: Record<string, string>;
  expectedFiles: string[];
  lastNote: string;
  agentFiles?: Record<string, string[]>;
  dependencyIds?: string[];
  dependencyKinds?: Record<string, "hard" | "soft">;
  parentId?: string;
  events?: OpsTaskEvent[];
  startedAt?: string;
  completedAt?: string;
  pausedAt?: string;
  paused?: boolean;
  reviewerId?: string;
  definitionOfDone?: string;
  constraints?: string;
  verificationCommand?: string;
  verificationRun?: OpsVerificationRun;
  approvalAttempt?: OpsApprovalAttempt;
  report?: OpsTaskReport;
  reconciliation?: OpsTaskReconciliation;
  attemptCount?: number;
  retryAt?: string;
  reviewPolicy?: "human" | "agent" | "either";
  taskLane?: OpsTaskLane;
  runProgress?: OpsRunProgress;
  steeringDirective?: OpsSteeringDirective;
  workerCheckpoint?: { nodeId: string; sessionId: string; adapterId: string };
  workerAdapterId?: string;
  workerSpecialist?: AgentSpecialistSuggestion;
  reviewerSpecialist?: AgentSpecialistSuggestion;
}

export interface OpsTaskReport {
  status: "reported";
  summary: string;
  evidence: string;
  checks: string[];
  risks: string[];
  reportedAt: string;
  agentId?: string;
}

export interface OpsTaskReconciliation {
  status: "queued" | "running" | "awaiting_repair" | "retrying" | "integrated" | "needs_human";
  attempts: number;
  message: string;
  updatedAt: string;
  reason?: "source_dirty" | "target_dirty" | "conflict" | "closed_before_integration" | "verification" | "legacy_recovery" | "error";
  sourceHead?: string;
  targetHead?: string;
}

export type OpsRunStepState = "pending" | "running" | "blocked" | "done" | "failed";

// Run progress is stored in the shell-owned Plan document after `parseOpsRunProgress`
// validates it, so it is declared here rather than aliased to the wire type.
export interface OpsRunStep {
  id: string;
  label: string;
  state: OpsRunStepState;
}

export interface OpsRunProgress {
  runId: string;
  updatedAt: string;
  currentStepId?: string;
  steps: OpsRunStep[];
}

export interface OpsSteeringDirective {
  id: string;
  text: string;
  createdAt: string;
  status: "queued" | "delivering" | "delivered" | "canceled" | "failed";
  kind?: "file_conflict";
  conflictFiles?: string[];
  deliveredAt?: string;
  error?: string;
}

export interface OpsApprovalAttempt {
  status: "blocked" | "retrying";
  message: string;
  attemptedAt: string;
}

export interface OpsVerificationRun {
  humanAcceptedAt?: string;
  sessionId: string;
  command: string;
  worktreePath: string;
  cwd: string;
  baseCommit: string;
  status: "running" | "passed" | "failed" | "canceled" | "interrupted";
  startedAt: string;
  endedAt?: string;
  exitCode?: number;
  snapshotId?: string;
  message?: string;
}

export interface OpsTaskLane {
  kind: "git-worktree";
  worktreePath: string;
  cwd: string;
  branch: string;
  baseCommit: string;
  closedAt?: string;
  cleanup?: {
    action: "remove" | "delete" | "archive";
    status: "queued" | "resolving" | "blocked";
    requestedAt: string;
    message?: string;
    attempts?: number;
    retryAt?: string;
    requiresIntegration?: boolean;
    agentId?: string;
  };
}

export interface OpsDecompositionTaskDraft {
  key: string;
  title: string;
  detail: string;
  definitionOfDone: string;
  constraints: string;
  verificationCommand: string;
  expectedFiles: string[];
  dependencyKeys: string[];
  agentId?: string;
  workerSpecialist?: AgentSpecialistSuggestion;
  reviewerSpecialist?: AgentSpecialistSuggestion;
}

export interface OpsDecompositionProposal {
  requestId: string;
  parentId: string;
  tasks: OpsDecompositionTaskDraft[];
}

export interface OpsTaskContractDraft {
  definitionOfDone: string;
  constraints: string;
  verificationCommand: string;
  reviewPolicy: "human" | "agent" | "either";
  dependencyIds: string[];
}

export type OpsTaskEventKind =
  | "assignment"
  | "handoff"
  | "blocker"
  | "review"
  | "completion"
  | "pause"
  | "update";

export interface OpsTaskEvent {
  id: string;
  kind: OpsTaskEventKind;
  timestamp: string;
  message: string;
  callsign?: string;
  targetId?: string;
  files?: string[];
  status?: string;
  runId?: string;
  botSnapshot?: BotSnapshot;
}

export type OpsOrchestrationAction = "assign" | "transfer" | "resume" | "review" | "pause" | "release" | "approve" | "complete";

export type KanbanColumn = Narrow<Wire.KanbanColumnDto, { role: "queued" | "active" | "review" | "done" }>;

export interface OpsState {
  version: 2;
  columns: KanbanColumn[];
  cards: OpsCard[];
  archivedCards?: OpsCard[];
  prd: string;
  tdd: string;
  eventCursors: Record<string, number>;
  agentLabels?: Record<string, string>;
}

export type ProjectDocumentKind = "kanban" | "prd" | "tdd";

export type ProjectDocument = Narrow<Wire.ProjectDocumentDto, {
  kind: ProjectDocumentKind;
  format: "missing" | "markdown" | "importable" | "wheeljack-v1";
  board?: {
    version: 1;
    columns: KanbanColumn[];
    cards: Array<Pick<OpsCard, "id" | "columnId" | "title" | "detail" | "assignee" | "priority" | "definitionOfDone" | "constraints" | "verificationCommand" | "reviewPolicy">>;
  };
}>;

export type ProjectDocuments = Narrow<Wire.ProjectDocumentsDto, { documents: Record<ProjectDocumentKind, ProjectDocument> }>;

export type ProjectDocumentWrite = Narrow<Wire.ProjectDocumentWriteDto, { kind: ProjectDocumentKind }>;

export type ProjectDocumentWritePreview = Narrow<Wire.ProjectDocumentsWritePreviewDto, { writes: ProjectDocumentWrite[] }>;

export type CoordinationEvent = Wire.CoordinationBoardEventDto;

export type CoordinationEvents = Narrow<Wire.CoordinationBoardEventsResponse, { events: CoordinationEvent[] }>;

export type UtilityPanelTab = "inbox" | "git" | "history";

export interface UiPreferences {
  theme: "graphite" | "paper";
  appearanceMode: "fixed" | "system";
  fixedThemeId: string;
  systemLightThemeId: string;
  systemDarkThemeId: string;
  customThemes: ThemeDefinition[];
  showStickerLensBackground: boolean;
  headingFontFamily: string;
  uiFontFamily: string;
  codeFontFamily: string;
  uiScale: number;
  uiFontSize: number;
  terminalFontSize: number;
  sidebarCollapsed: boolean;
  expandedProjectIds: string[];
  lastCanvasByProject: Record<string, string>;
  floorRailWidthByProject: Record<string, number>;
  sidebarWidth: number;
  utilityPanelWidth: number;
  utilityPanelTab: UtilityPanelTab;
  showPaneActions: boolean;
  showProjectPaths: boolean;
  showRecentActivity: boolean;
  showAgentRail: boolean;
}

export type AgentImageAttachment = Wire.AgentChatImageDto;

export type AgentAutonomyMode = "allow" | "ask" | "deny";

export type AgentAutonomyPolicy = Narrow<Wire.AgentAutonomyPolicyDto, {
  listAgents: AgentAutonomyMode;
  sendMessage: AgentAutonomyMode;
  spawnAgent: AgentAutonomyMode;
  handoffTask: AgentAutonomyMode;
  requestReview: AgentAutonomyMode;
  resolveFileConflict: AgentAutonomyMode;
}>;

export interface AgentControlRequest {
  id: string;
  action: "list_agents" | "send_message" | "spawn_agent" | "handoff_task" | "request_review" | "resolve_file_conflict";
  target?: string;
  message?: string;
  taskId?: string;
  adapterId?: string;
  files?: string[];
}

export type AgentControlAuthorization = Narrow<Wire.AgentControlAuthorizationDto, { action: AgentControlRequest["action"]; decision: AgentAutonomyMode }>;

export type AgentControlAudit = Narrow<Wire.AgentControlAuditDto, { action: AgentControlRequest["action"] }>;

export type OpsStateRecord = Narrow<Wire.OpsStateRecord, { state: OpsState }>;

export type ProjectOpsStateRecord = Narrow<Wire.ProjectOpsStateRecord, { state: OpsState }>;

export type OpsSchedulerConfig = Wire.OpsSchedulerConfig;

export type OpsTaskLease = Wire.OpsTaskLease;

export type AgentInteractionChoice = Wire.AgentInteractionChoiceDto;

export interface AgentMessage {
  id: string;
  role: string;
  kind: string;
  text: string;
  title?: string;
  streaming?: boolean;
  code?: string;
  imagePath?: string;
  label?: string;
  imageWidth?: number;
  imageHeight?: number;
  imageMimeType?: string;
  images?: AgentImageAttachment[];
  deliveryId?: string;
  deliveryState?: PromptDeliveryState;
  tool?: string;
  status?: string;
  interactionId?: string;
  interactionState?: "pending" | "submitting" | "approved" | "denied" | "answered" | "canceled";
  choices?: AgentInteractionChoice[];
}

export interface AgentParseResult {
  events: Array<{ type: string; sequence?: number; text?: string; title?: string; interactionId?: string }>;
  messages: AgentMessage[];
  controls?: string[];
  active: boolean;
}

export type TerminalCursor = Wire.TerminalCursor;

export type TerminalRun = Wire.TerminalRun;

export type TerminalRow = Wire.TerminalRow;

export type TerminalFrame = Wire.TerminalFrame;

export interface PaneRuntime {
  nodeId: string;
  botProfileId?: string;
  sessionId: string;
  terminalSessionId?: string;
  historySessionId: string;
  adapterId: string;
  structured: boolean;
  protocol?: string;
  capabilities?: AgentRuntimeCapabilities;
  runtimeInstanceId?: string;
  protocolSequence?: number;
  startedAt?: string;
  endedAt?: string;
  status: string;
  intent?: AgentSessionIntent;
  promptDeliveries?: PromptDelivery[];
  transcript: string;
  structuredLines: string[];
  messages: AgentMessage[];
  statusSummary?: string;
  turnStartLine?: number;
  historyBeforeSeq?: number;
  historyHasMore?: boolean;
  historyLoading?: boolean;
}

export type TerminalSearchMatch = Wire.TerminalSearchMatch;

export type TerminalSearchResult = Wire.TerminalSearchResult;

export type SplitAxis = Wire.CanvasSplitAxisDto;

export type LayoutMode = Wire.CanvasLayoutModeDto;

export type SplitNode = Wire.CanvasSplitNodeDto;
