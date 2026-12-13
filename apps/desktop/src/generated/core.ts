// Generated from the Rust wire types by crates/wheeljack-core/src/tests/bindings.rs.
// Do not edit. Regenerate with:
//   WHEELJACK_UPDATE_BINDINGS=1 cargo test -p wheeljack-core typescript_bindings

/** Core commands with a typed request and response (`typed_commands.rs`). */
export type CoreCommands = {
  canvas_create_project: { request: CanvasCreateRequest, response: CanvasDto },
  canvas_delete: { request: CanvasIdRequest, response: boolean },
  canvas_get: { request: CanvasIdRequest, response: CanvasDto },
  canvas_layout_get: { request: CanvasIdRequest, response: CanvasLayoutDto | null },
  canvas_layout_save: { request: CanvasLayoutSaveRequest, response: CanvasLayoutDto },
  canvas_list_project: { request: CanvasListProjectRequest, response: Array<CanvasDto> },
  canvas_rename: { request: CanvasRenameRequest, response: CanvasDto },
  canvas_reset_project: { request: ProjectIdRequest, response: CanvasDto },
  canvas_set_theme: { request: CanvasSetThemeRequest, response: null },
  canvas_upsert_node: { request: CanvasUpsertNodeRequest, response: CanvasNodeDto },
  git_diff: { request: GitPathRequest, response: GitDiffDto },
  git_status: { request: GitStatusRequest, response: GitStatusDto },
  ops_run_history: { request: ProjectIdRequest, response: Array<OpsRunSession> },
  ops_scheduler_claim: { request: OpsSchedulerClaimRequest, response: OpsTaskLease | null },
  ops_scheduler_configure: { request: OpsSchedulerConfigureRequest, response: OpsSchedulerConfig },
  ops_scheduler_finish: { request: OpsSchedulerFinishRequest, response: null },
  ops_scheduler_heartbeat: { request: OpsSchedulerHeartbeatRequest, response: OpsTaskLease },
  ops_scheduler_preview: { request: OpsSchedulerPreviewRequest, response: OpsSchedulerPreview },
  ops_scheduler_recover: { request: OpsSchedulerRecoverRequest, response: OpsTaskLease },
  ops_scheduler_status: { request: OpsSchedulerProjectRequest, response: OpsSchedulerConfig | null },
  project_get: { request: ProjectIdRequest, response: ProjectDto },
  project_list: { request: NoRequest, response: Array<ProjectDto> },
  project_open: { request: ProjectOpenRequest, response: ProjectDto },
  project_relink: { request: ProjectRelinkRequest, response: ProjectDto },
  project_remove: { request: ProjectRemoveRequest, response: ProjectRemoveDto },
  project_update: { request: ProjectUpdateRequest, response: ProjectDto },
  session_list: { request: SessionListRequest, response: Array<SessionHistoryItemDto> },
  session_search: { request: SessionSearchRequest, response: Array<SessionSearchResultDto> },
  session_transcript_page: { request: SessionTranscriptPageRequest, response: SessionTranscriptPageDto },
  terminal_search: { request: TerminalSearchRequest, response: TerminalSearchResult },
  terminal_viewport: { request: TerminalViewportRequest, response: TerminalFrame },
};

/** Core commands whose payload and response are not typed yet. */
export type UntypedCoreCommand =
  | "activity_clear"
  | "activity_list"
  | "activity_mark_read"
  | "adapter_detect"
  | "adapter_list"
  | "adapter_probe"
  | "adapter_save"
  | "adapter_set_enabled"
  | "adapter_update_execute"
  | "adapter_update_preview"
  | "adapter_verify"
  | "agent_control_audit"
  | "agent_control_authorize"
  | "agent_control_result"
  | "agent_models_list"
  | "agent_protocol_parse"
  | "agent_structured_cancel"
  | "agent_structured_kill"
  | "agent_structured_prompt"
  | "agent_structured_respond"
  | "agent_structured_spawn"
  | "agent_structured_terminal_attach"
  | "attachment_gc"
  | "attachment_storage_status"
  | "bento_layout"
  | "bot_delete"
  | "bot_list"
  | "bot_upsert"
  | "browser_detect_local_preview_urls"
  | "callsign_panel_input_resolve"
  | "callsign_panel_input_route"
  | "canvas_apply_patch"
  | "canvas_arrange_grid"
  | "canvas_delete_node"
  | "canvas_delete_selected"
  | "canvas_duplicate_node"
  | "canvas_reorder_project"
  | "canvas_select_node"
  | "canvas_swap_nodes"
  | "coordination_board_ensure"
  | "coordination_board_events"
  | "coordination_board_sync"
  | "coordination_checklist_plan"
  | "coordination_prompt_prepare"
  | "core_handshake"
  | "core_status"
  | "git_task_workspaces_cleanup"
  | "git_worktree_create"
  | "git_worktree_integrate"
  | "git_worktree_remove"
  | "git_worktree_review"
  | "intent_execute"
  | "intent_parse"
  | "ops_project_state_get"
  | "ops_project_state_save"
  | "ops_state_get"
  | "ops_state_save"
  | "orchestrator_harness_prompt"
  | "orchestrator_route"
  | "orchestrator_tool_plan_intent"
  | "orchestrator_tool_plan_parse"
  | "project_documents_commit_write"
  | "project_documents_preview_write"
  | "project_documents_read"
  | "project_files_list"
  | "project_lifecycle_current"
  | "project_lifecycle_inspect"
  | "project_lifecycle_logs"
  | "project_lifecycle_runs"
  | "project_lifecycle_start"
  | "project_lifecycle_stop"
  | "project_lifecycle_trust"
  | "prompt_input_writes"
  | "pty_input_blocked_reason"
  | "pty_kill"
  | "pty_resize"
  | "pty_spawn"
  | "pty_write"
  | "route_execute"
  | "route_preview"
  | "session_clear_transcripts"
  | "session_event_append"
  | "session_kill"
  | "session_prompt_cancel"
  | "session_prompt_edit"
  | "session_prompt_list"
  | "session_prompt_retry"
  | "session_prompt_send"
  | "session_prompt_submit"
  | "session_statuses"
  | "session_transcript"
  | "settings_export"
  | "settings_import"
  | "smoke_recover_interrupted_session"
  | "smoke_slow"
  | "state_backup_export"
  | "state_bundle_export"
  | "state_bundle_preview"
  | "state_bundle_restore"
  | "state_bundle_status"
  | "system_diagnostics_run"
  | "terminal_pending_prompt_clear"
  | "terminal_session_index"
  | "terminal_session_mark_exited"
  | "terminal_transcript_append"
  | "terminal_transcripts_clear"
  | "terminal_worktree_assign"
  | "updater_check"
  | "updater_download"
  | "updater_platform"
  | "updater_recovery_error"
  | "updater_status"
  | "usage_billing_override_set"
  | "usage_clear"
  | "usage_dashboard";

export type AdapterDto = { id: string, displayName: string, icon: string, executables: Array<string>, supportedPlatforms: Array<string>, supportedApprovalPolicies: Array<string>, launchCommand: string, promptInjection: string, presentation?: JsonValue, streaming?: JsonValue, status: string, setupHint: string, enabled: boolean, supportsStructured: boolean, };

export type AdapterLaunchConfig = { model: string | null, thinking: string | null, approvalPolicy: string | null, };

export type AdapterProbeDto = { adapterId: string, executablePath: string | null, version: string | null, authStatus: string, protocol: string | null, verificationStatus: string, docsUrl: string | null, repairCommand: string | null, message: string, checkedAt: string, verifiedArgs: Array<string>, verificationFingerprint?: string, };

export type AdapterUpdateCatalog = { updates: Array<AdapterUpdatePlan>, skipped: Array<AdapterUpdateSkip>, };

export type AdapterUpdatePlan = { adapterId: string, displayName: string, executablePath: string, manager: string, packageName: string, command: string, };

export type AdapterUpdateResult = { adapterId: string, displayName: string, manager: string, command: string, success: boolean, message: string, };

export type AdapterUpdateSkip = { adapterId: string, displayName: string, reason: string, };

export type AgentAutonomyPolicyDto = { enabled: boolean, listAgents: string, sendMessage: string, spawnAgent: string, handoffTask: string, requestReview: string, resolveFileConflict: string, maxDepth: number, maxChildrenPerAgent: number, maxConcurrentAgents: number, maxActionsPerMinute: number, };

export type AgentChatImageDto = { path: string, fileName: string, mimeType: string, };

export type AgentChatMessageDto = { id: string, role: string, kind: string, text: string, rawIndexStart: number, rawIndexEnd: number, title?: string, streaming?: boolean, interactionId?: string, interactionState?: string, choices?: Array<AgentInteractionChoiceDto>, images?: Array<AgentChatImageDto>, };

export type AgentControlAuditDto = { id: number, requestId: string, action: string, status: string, message: string, sourceSessionId: string, sourceNodeId: string, sourceTitle: string, targetNodeId: string | null, childNodeId: string | null, createdAt: string, };

export type AgentControlAuthorizationDto = { requestId: string, action: string, decision: string, reason: string, sourceDepth: number, nextDepth: number, targetNodeId: string | null, };

export type AgentControlRequestDto = { requestId: string, sourceSessionId: string, sourceNodeId: string, canvasId: string, action: string, target: string | null, message: string | null, taskId: string | null, adapterId: string | null, files: Array<string> | null, };

export type AgentControlResultRequest = { requestId: string, sourceSessionId: string, success: boolean, message: string, targetNodeId: string | null, childNodeId: string | null, };

export type AgentInteractionChoiceDto = { id: string, label: string, description?: string, };

export type AgentProtocolEventDto = { type: string, adapterId: string, sequence: number, text?: string, title?: string, toolCallId?: string, messageId?: string, partId?: string, messageRole?: string, interactionId?: string, interactionState?: string, choices?: Array<AgentInteractionChoiceDto>, images?: Array<AgentChatImageDto>, raw?: JsonValue, };

export type AgentProtocolParseRequest = { adapterId: string, protocol: string | null, nodeId: string | null, outputRole: string | null, limit: number | null, line: string | null, lines: Array<string>, transcript: JsonValue | null, chunks: JsonValue | null, userPrompt: string | null, };

export type AgentResumeCursor = { version: number, driver: string, value: string, };

export type AttachmentStorageStatus = { fileCount: number, totalBytes: number, referencedCount: number, unreferencedCount: number, removedCount: number, removedBytes: number, };

export type BackupPreview = { fingerprint: string, createdAt: string, projectCount: number, sessionCount: number, attachmentCount: number, totalBytes: number, };

export type BentoLayoutNode = { id: string, zIndex: number, colSpan: number | null, rowSpan: number | null, };

export type BentoLayoutRequest = { nodes: Array<BentoLayoutNode>, viewport: BentoViewport, };

export type BentoLayoutResponse = { nodes: Array<string>, placements: { [key in string]: BentoPlacementDto }, columns: number, rows: number, };

export type BentoPlacementDto = { column: number, row: number, columnSpan: number, rowSpan: number, };

export type BentoViewport = { width: number, height: number, };

export type BotLaunchDto = { adapterId: string, provider?: string, model?: string, thinking?: string, };

export type BotProfileDto = { id: string, scope: string, projectId?: string, name: string, roleDescription: string, avatarSeed: string, launch: BotLaunchDto, launchCount: number, lastUsedAt?: string, createdAt: string, updatedAt: string, };

export type BotProfileInput = { id?: string, scope: string, projectId?: string, name: string, roleDescription: string, avatarSeed?: string, launch: BotLaunchDto, };

export type BotUpsertRequest = { bot: BotProfileInput, recordLaunch: boolean, };

export type CameraDto = { x: number, y: number, scale: number, };

export type CanvasCameraStore = { x: number, y: number, scale: number, gridX?: number, gridY?: number, selectedNodeIds?: Array<string>, focusedNodeId?: string, };

export type CanvasCreateRequest = { projectId: string, 
/**
 * Defaults to the next free "Canvas N" name.
 */
name?: string | null, 
/**
 * Defaults to `mono-dark`.
 */
themeId?: string | null, camera?: CameraDto | null, 
/**
 * Defaults to the end of the project's canvas row.
 */
gridX?: number | null, gridY?: number | null, };

export type CanvasDto = { id: string, projectId: string, name: string, themeId: string, camera: CameraDto, gridX?: number, gridY?: number, selectedNodeIds: Array<string>, focusedNodeId: string | null, nodes: Array<CanvasNodeDto>, edges: Array<CanvasEdgeDto>, };

export type CanvasEdgeDto = { id: string, sourceNodeId: string, targetNodeId: string, kind: string, label: string | null, };

export type CanvasIdRequest = { canvasId: string, };

export type CanvasLayoutDocumentDto = { version: number, mode: CanvasLayoutModeDto, root: CanvasSplitNodeDto | null, };

export type CanvasLayoutDto = { canvasId: string, surface: string, version: number, mode: CanvasLayoutModeDto, root: CanvasSplitNodeDto | null, updatedAt: string, };

export type CanvasLayoutModeDto = "auto" | "manual";

export type CanvasLayoutSaveRequest = { canvasId: string, layout: CanvasLayoutDocumentDto, };

/**
 * Lists a project's canvases, found by `projectId` or by one of its canvases.
 */
export type CanvasListProjectRequest = { projectId?: string | null, canvasId?: string | null, };

export type CanvasNodeDto = { id: string, canvasId: string, kind: string, title: string, x: number, y: number, width: number, height: number, zIndex: number, colSpan?: number, rowSpan?: number, singlePaneWidth?: number, singlePaneHeight?: number, 
/**
 * Pane state the shell owns; always a JSON object.
 */
data: Record<string, unknown>, createdAt: string, updatedAt: string, };

export type CanvasPatchDto = { project: ProjectDto | null, themeId: string | null, camera: CameraDto | null, selectedNodeIds: Array<string> | null, focusedNodeId: JsonValue | null, nodes: Array<CanvasNodeDto> | null, edges: Array<CanvasEdgeDto> | null, };

export type CanvasRenameRequest = { canvasId: string, name: string, };

export type CanvasSetThemeRequest = { canvasId: string, themeId: string, };

export type CanvasSplitAxisDto = "columns" | "rows";

export type CanvasSplitNodeDto = { "type": "leaf", paneId: string, } | { "type": "split", axis: CanvasSplitAxisDto, ratio: number, first: CanvasSplitNodeDto, second: CanvasSplitNodeDto, };

export type CanvasUpsertNodeRequest = { canvasId: string, node: CanvasNodeDto, };

export type CoordinationAgentEventDto = { callsign: string, task: string, runId: string | null, taskId: string | null, status: string | null, expectedFiles: Array<string>, note: string | null, handoff: string | null, };

export type CoordinationBoardEnsureRequest = { cwd: string, boardId: string, callsigns: Array<string>, agentEvent: CoordinationAgentEventDto | null, };

export type CoordinationBoardEventDto = { id: string, callsign: string, task: string, taskId: string | null, status: string, expectedFiles: Array<string>, note: string | null, handoff: string | null, runId: string | null, progress: CoordinationRunProgressDto | null, timestamp: string, };

export type CoordinationBoardEventsRequest = { cwd: string, cursors: { [key in string]: number }, };

export type CoordinationBoardEventsResponse = { events: Array<CoordinationBoardEventDto>, cursors: { [key in string]: number }, warnings: Array<string>, };

export type CoordinationBoardFilesDto = { boardId: string, cwd: string, boardPath: string, tasksPath: string, agentsPath: string, };

export type CoordinationBoardSyncRequest = { cwd: string, callsigns: Array<string>, tasks: Array<CoordinationTaskDto>, };

export type CoordinationChecklistPlanRequest = { nodes: Array<CanvasNodeDto>, canvasId: string, workspacePath: string, };

export type CoordinationChecklistPlanResponse = { nodes: Array<CanvasNodeDto>, createdCount: number, };

export type CoordinationRunProgressDto = { runId: string, updatedAt: string, currentStepId: string | null, steps: Array<CoordinationRunStepDto>, };

export type CoordinationRunStepDto = { id: string, label: string, state: string, };

export type CoordinationTaskDto = { id: string, title: string, detail: string, status: string, assignees: Array<string>, priority: string, };

export type CoreRequest = { protocolVersion: number | null, id: string, command: string, payload: JsonValue, };

export type CoreResponse = { protocolVersion?: number, requestId?: string, sequence?: number, id: string, ok: boolean, payload?: JsonValue, error?: ResponseError, };

export type GitDiffDto = { isRepo: boolean, text: string, truncated: boolean, };

export type GitPathRequest = { path: string, };

export type GitStatusDto = { isRepo: boolean, pathExists: boolean, branch: string, dirty: boolean, githubRemote: boolean, changedFiles: Array<string>, worktrees: Array<GitWorktreeDto>, };

export type GitStatusRequest = { path: string, includeWorktrees?: boolean, includeUntracked?: boolean, };

export type GitTaskWorkspacePreservedDto = { path: string, reason: string, retryable: boolean, };

export type GitTaskWorkspacesCleanupRequest = { projectPath: string, protectedPaths: Array<string>, };

export type GitTaskWorkspacesCleanupResult = { removedWorktrees: Array<string>, removedResidualDirectories: Array<string>, preserved: Array<GitTaskWorkspacePreservedDto>, status: GitStatusDto, };

export type GitWorktreeCreateRequest = { projectPath: string, branchName: string | null, taskId: string | null, worktreePath: string | null, };

export type GitWorktreeCreateResult = { worktree: GitWorktreeDto, status: GitStatusDto, cwd: string, baseCommit: string, };

export type GitWorktreeDto = { path: string, branch: string, head: string, detached: boolean, bare: boolean, dirty: boolean, };

export type GitWorktreeIntegrateRequest = { expectedSnapshotId: string, projectPath: string, worktreePath: string, expectedBranch: string, baseCommit: string, };

export type GitWorktreeIntegrateResult = { status: string, branch: string, baseCommit: string, sourceHead: string, targetHead: string, previousTargetHead: string, commits: Array<string>, message: string, };

export type GitWorktreeRemoveRequest = { projectPath: string, worktreePath: string, expectedBranch: string | null, };

export type GitWorktreeRemoveResult = { removedPath: string, status: GitStatusDto, };

export type GitWorktreeReviewRequest = { projectPath: string, worktreePath: string, expectedBranch: string, baseCommit: string, };

export type GitWorktreeReviewResult = { branch: string, baseCommit: string, headCommit: string, snapshotId: string, changedFiles: Array<string>, text: string, truncated: boolean, };

export type GithubRelease = { tag_name: string | null, name: string | null, body: string | null, published_at: string | null, assets: Array<GithubReleaseAsset>, };

export type GithubReleaseAsset = { name: string, browser_download_url: string, size: number | null, };

export type IntentExecuteRequest = { intent: ParsedIntentDto, approved: boolean, };

export type IntentParseRequest = { transcript: string, source: string, };

export type IntentResultDto = { ok: boolean, message: string, };

export type JsonValue = number | string | boolean | Array<JsonValue> | { [key in string]: JsonValue } | null;

export type KanbanBoardDto = { version: number, columns: Array<KanbanColumnDto>, cards: Array<KanbanCardDto>, };

export type KanbanCardDto = { id: string, columnId: string, title: string, detail: string, assignee: string, priority: string, definitionOfDone: string, constraints: string, verificationCommand: string, reviewPolicy: string, };

export type KanbanColumnDto = { id: string, title: string, role: string, };

export type LifecycleManifest = { version: number, setup: LifecycleTask | null, preview: LifecycleTask | null, };

export type LifecycleManifestDto = { path: string, hash: string, trusted: boolean, version: number, setup: LifecycleTask | null, preview: LifecycleTask | null, };

export type LifecycleRunDto = { id: string, projectId: string, kind: string, state: string, command: Array<string>, url: string | null, pid: number | null, exitCode: number | null, errorMessage: string | null, startedAt: string, updatedAt: string, endedAt: string | null, };

export type LifecycleTask = { command: Array<string> | null, windows: Array<string> | null, macos: Array<string> | null, linux: Array<string> | null, cwd: string | null, env: { [key in string]: string }, url: string | null, timeoutSeconds: number | null, };

/**
 * The payload of a command that takes no arguments.
 */
export type NoRequest = Record<symbol, never>;

export type OpsPreviewStart = { taskId: string, adapterId: string, };

export type OpsRunSession = { sessionId: string, nodeId: string, agentName: string, taskId: string, taskTitle?: string, adapterId: string, cwd: string, startedAt: string, endedAt?: string, status: string, exitCode?: number, inputTokens?: number, outputTokens?: number, resumedFromSessionId?: string, };

export type OpsSchedulerClaimRequest = { projectId: string, 
/**
 * Identifies the WebView instance that will run the task.
 */
ownerId: string, };

export type OpsSchedulerConfig = { projectId: string, canvasId: string, enabled: boolean, paused: boolean, concurrencyLimit: number, adapterId: string | null, updatedAt: string, };

export type OpsSchedulerConfigureRequest = { projectId: string, canvasId: string, 
/**
 * Defaults to true.
 */
enabled?: boolean, paused?: boolean, 
/**
 * Defaults to 1; clamped to 1..=8.
 */
concurrencyLimit?: number | null, 
/**
 * The adapter scheduled agents launch with. Empty means the pane default.
 */
adapterId?: string | null, };

export type OpsSchedulerFinishRequest = { leaseId: string, ownerId: string, 
/**
 * `completed`, `released`, or `failed`.
 */
state: string, };

export type OpsSchedulerHeartbeatRequest = { leaseId: string, ownerId: string, };

export type OpsSchedulerPreview = { concurrencyLimit: number, claimedTaskIds: Array<string>, starts: Array<OpsPreviewStart>, waitingTaskIds: Array<string>, };

export type OpsSchedulerPreviewRequest = { projectId: string, concurrencyLimit: number, adapterId: string, state: Record<string, unknown>, };

export type OpsSchedulerProjectRequest = { projectId: string, };

/**
 * Finishes a lease whose owner is gone, e.g. one claimed before a WebView reload.
 */
export type OpsSchedulerRecoverRequest = { leaseId: string, state: string, };

export type OpsStateRecord = { canvasId: string, projectId: string, revision: number, state: JsonValue, updatedAt: string, };

export type OpsTaskLease = { id: string, projectId: string, canvasId: string, taskId: string, state: string, ownerId: string | null, adapterId: string | null, leasedAt: string, expiresAt: string, };

export type OrchestratorAssignmentDto = { target: string, task: string, taskId?: string, };

export type OrchestratorRouteDto = { target: string, task: string, taskId: string | null, nodeId: string | null, nodeTitle: string | null, sessionId: string | null, adapterId: string | null, status: string, prompt: string, recentContext: string, delivered: boolean, reason: string | null, };

export type OrchestratorRouteRequest = { transcript: string, assignments: Array<OrchestratorAssignmentDto>, canvasId: string | null, taskId: string | null, approved: boolean, dryRun: boolean, };

export type OrchestratorRouteResultDto = { ok: boolean, requiresConfirmation: boolean, message: string, routes: Array<OrchestratorRouteDto>, };

export type ParsedIntentDto = { id: string, source: string, transcript: string, confidence: number, risk: string, requiresConfirmation: boolean, explanation: string, actions: Array<JsonValue>, };

export type ProjectDocumentDto = { kind: string, path: string, exists: boolean, content: string, revision: string, format: string, warnings: Array<string>, board?: KanbanBoardDto, };

export type ProjectDocumentWriteDto = { kind: string, content: string, expectedRevision: string, };

export type ProjectDocumentsDto = { projectPath: string, documents: { [key in string]: ProjectDocumentDto }, };

export type ProjectDocumentsWritePreviewDto = { previewId: string, confirmationToken: string, diff: string, writes: Array<ProjectDocumentWriteDto>, requiresConfirmation: boolean, };

export type ProjectDocumentsWriteRequest = { projectPath: string, writes: Array<ProjectDocumentWriteDto>, confirmationToken: string | null, };

export type ProjectDto = { id: string, name: string, path: string, icon: string, iconColor: string, 
/**
 * `default` or `full`.
 */
agentAccess: "default" | "full", branch: string, dirty: boolean, githubRemote: boolean, pathExists: boolean, };

export type ProjectFileCatalogDto = { files: Array<string>, wheeljackDocuments: Array<string>, truncated: boolean, };

export type ProjectIdRequest = { projectId: string, };

export type ProjectOpenRequest = { 
/**
 * A folder on disk. Opening a folder twice returns the same project.
 */
path: string, };

export type ProjectOpsStateRecord = { projectId: string, revision: number, state: JsonValue, updatedAt: string, };

export type ProjectRelinkRequest = { projectId: string, path: string, };

export type ProjectRemoveDto = { projectId: string, archived: boolean, deletedFromDisk: boolean, };

export type ProjectRemoveRequest = { projectId: string, 
/**
 * Always refused: wheeljack never deletes a project folder.
 */
deleteFromDisk?: boolean, };

export type ProjectUpdateRequest = { project: ProjectDto, };

export type PromptDeliveryDto = { id: string, sessionId: string, seq: number, mode: string, state: string, payload: PromptDeliveryPayload | null, revision: number, attempts: number, errorCode: string | null, errorMessage: string | null, createdAt: string, updatedAt: string, deliveredAt: string | null, };

export type PromptDeliveryPayload = { prompt: string, historyText: string, standingRoleApplied: boolean, imagePaths: Array<string>, provider: string | null, model: string | null, thinking: string | null, approvalPolicy: string | null, sandbox: string | null, };

export type ResponseError = { message: string, code: string, };

export type RouteExecuteDto = { ok: boolean, message: string, deliveredCount: number, targets: Array<RouteTargetResultDto>, };

export type RoutePreviewDto = { previewId: string, confirmationToken: string, message: string, risk: string, recipients: Array<string>, writes: Array<string>, targets: Array<RouteTargetPreviewDto>, requiresConfirmation: boolean, };

export type RouteRequest = { workspaceId: string, recipientIds: Array<string>, message: string, assignments: Array<OrchestratorAssignmentDto>, taskId: string | null, confirmationToken: string | null, };

export type RouteTargetPreviewDto = { taskId: string | null, task: string, nodeId: string, title: string, adapterId: string, sessionId: string | null, ready: boolean, writes: Array<string>, reason: string | null, };

export type RouteTargetResultDto = { taskId: string | null, task: string, nodeId: string, title: string, delivered: boolean, reason: string | null, };

export type SessionDto = { id: string, nodeId: string, nodeTitle?: string, adapterId: string, cwd: string, status: string, intent: string, startedAt: string, protocol?: string, driver?: string, capabilities?: StructuredDriverCapabilities, runtimeInstanceId?: string, };

export type SessionEventAppendRequest = { sessionId: string, kind: string, status: string, message: string, payload: JsonValue, };

export type SessionHistoryItemDto = { id: string, projectId: string | null, nodeId: string, nodeTitle: string, adapterId: string, cwd: string, status: string, intent: string, startedAt: string | null, endedAt: string | null, chunkCount: number, transcriptPreview: string, };

export type SessionListRequest = { 
/**
 * Defaults to 30; clamped to 1..=100.
 */
limit?: number | null, };

export type SessionSearchRequest = { query: string, };

export type SessionSearchResultDto = { sessionId: string, nodeId: string, nodeTitle: string, adapterId: string, cwd: string, status: string, startedAt: string | null, snippet: string, matchSeq: number, matchOffset: number, matchText: string, };

export type SessionTranscriptDto = { sessionId: string, text: string, chunkCount: number, };

export type SessionTranscriptPageDto = { sessionId: string, text: string, chunkCount: number, totalChunkCount: number, startSeq: number | null, endSeq: number | null, hasMore: boolean, };

export type SessionTranscriptPageRequest = { sessionId: string, 
/**
 * Return chunks older than this sequence number.
 */
beforeSeq?: number | null, 
/**
 * Defaults to 250; clamped to 1..=500.
 */
limit?: number | null, 
/**
 * Decode to the text a terminal would show rather than the raw stream.
 */
visible?: boolean, fromSeq?: number | null, };

export type SpawnSessionRequest = { nodeId: string | null, nodeTitle: string | null, adapterId: string | null, command: string | null, shellCommand: string | null, args: Array<string>, cwd: string | null, rows: number | null, cols: number | null, };

export type StartupRecoveryState = { previousUncleanShutdown: boolean, safeMode: boolean, consecutiveUncleanStarts: number, crashReportPath: string | null, previousRunStartedAt: string | null, previousRunVersion: string | null, };

export type StructuredAgentExitEvent = { sessionId: string, nodeId: string, adapterId: string, exitCode: number | null, signal: string | null, runtimeInstanceId: string, incompleteTurn: boolean, terminationReason?: StructuredTerminationReason, };

export type StructuredAgentLineEvent = { sessionId: string, nodeId: string, adapterId: string, seq: number, stream: string, lineBase64: string, runtimeInstanceId: string, };

export type StructuredAgentProtocolUpdateEvent = { sessionId: string, runtimeInstanceId: string, nodeId: string, adapterId: string, seq: number, events: Array<AgentProtocolEventDto>, messages: Array<AgentChatMessageDto>, controls: Array<string>, active: boolean, };

export type StructuredAgentSpawnRequest = { nodeId: string, nodeTitle: string | null, adapterId: string, intent: string, canvasId: string | null, taskId: string | null, taskTitle?: string, parentSessionId: string | null, autonomyDepth: number, launchCommand: string | null, args: Array<string>, cwd: string, prompt: string, imagePaths: Array<string>, promptDelivery: string | null, protocol: string | null, provider: string | null, model: string | null, thinking: string | null, approvalPolicy: string | null, sandbox: string | null, resumeSessionId: string | null, };

export type StructuredDriverCapabilities = { cancel: boolean, interact: boolean, resume: boolean, attachedTerminal: boolean, imageInput: boolean, steer: boolean, };

export type StructuredTerminationReason = "completed" | "canceled" | "shutdown";

export type SubmitPromptDeliveryRequest = { clientPromptId: string, sessionId: string, mode: string, payload: PromptDeliveryPayload, };

export type TerminalCursor = { row: number, col: number, visible: boolean, shape: string, blinking: boolean, };

export type TerminalFrame = { sessionId: string, rows: number, cols: number, cursor: TerminalCursor, altScreen: boolean, mouseReporting: boolean, sgrMouse: boolean, mouseDrag: boolean, mouseMotion: boolean, alternateScroll: boolean, applicationCursor: boolean, applicationKeypad: boolean, bracketedPaste: boolean, focusEvents: boolean, insertMode: boolean, lineWrap: boolean, originMode: boolean, kittyKeyboard: boolean, viewportOffset: number, scrollbackLineCount: number, scrollbackLimit: number, gridRows?: Array<TerminalRow>, dirtyRows?: Array<TerminalRow>, metrics?: TerminalFrameMetrics, };

export type TerminalFrameMetrics = { frameBuildMs: number, };

export type TerminalRow = { index: number, runs: Array<TerminalRun>, };

export type TerminalRun = { column: number, cellWidth: number, text: string, fg: string, bg: string, flags: number, bold: boolean, italic: boolean, underline: boolean, inverse: boolean, dim: boolean, };

export type TerminalSearchMatch = { 
/**
 * Absolute line; 0 is the oldest retained scrollback line.
 */
line: number, startCol: number, 
/**
 * Inclusive.
 */
endCol: number, };

export type TerminalSearchRequest = { sessionId: string, query: string, caseSensitive?: boolean, };

export type TerminalSearchResult = { sessionId: string, matches: Array<TerminalSearchMatch>, 
/**
 * True when the scrollback held more matches than are returned.
 */
truncated: boolean, scrollbackLineCount: number, rows: number, };

export type TerminalStyle = { fg: string, bg: string, flags: number, bold: boolean, italic: boolean, underline: boolean, inverse: boolean, dim: boolean, };

export type TerminalViewportRequest = { sessionId: string, 
/**
 * Lines scrolled back from the live screen; 0 is the bottom.
 */
displayOffset: number, };

export type UpdateInfoDto = { version: string, notes: string | null, publishedAt: string | null, platform: string, assetName: string, downloadUrl: string, sha256: string, size: number | null, };

export type UpdaterDownloadDto = { version: string, assetName: string, updatePath: string, signatureStatus: string, message: string, };

export type UpdaterPlatformDto = { key: string, os: string, arch: string, assetName: string, };

export type UpdaterStatusDto = { currentVersion: string, platform: UpdaterPlatformDto, checkedAt: string, update: UpdateInfoDto | null, message: string, };

export type UsageAmounts = { costNanoUsd: number, inputTokens: number, outputTokens: number, reasoningTokens: number, cacheReadTokens: number, cacheWriteTokens: number, pricedRecords: number, unpricedRecords: number, };

export type UsageBreakdown = { key: string, label: string, totals: UsageAmounts, };

export type UsageCoverage = { unpricedRecords: number, excludedSubscriptionRecords: number, unknownRecords: number, unsupportedSessions: number, supportedSessionsWithoutUsage: number, pendingProfiles: Array<UsagePendingProfile>, };

export type UsageDailyPoint = { day: string, totals: UsageAmounts, };

export type UsageDashboard = { totals: UsageAmounts, daily: Array<UsageDailyPoint>, providers: Array<UsageBreakdown>, models: Array<UsageBreakdown>, projects: Array<UsageBreakdown>, sessions: Array<UsageSessionRow>, nextCursor: string | null, coverage: UsageCoverage, options: UsageFilterOptions, };

export type UsageDashboardRequest = { from: string | null, to: string | null, projectId: string | null, adapterId: string | null, providerId: string | null, modelId: string | null, sessionCursor: string | null, sessionLimit: number | null, };

export type UsageFilterOption = { key: string, label: string, };

export type UsageFilterOptions = { adapters: Array<UsageFilterOption>, providers: Array<UsageFilterOption>, models: Array<UsageFilterOption>, projects: Array<UsageFilterOption>, };

export type UsagePendingProfile = { adapterId: string, providerId: string, recordCount: number, };

export type UsageSessionRow = { sessionId: string, nodeId: string, nodeTitle: string, adapterId: string, providerId: string, modelId: string | null, projectId: string | null, projectName: string | null, cwd: string, status: string, startedAt: string, lastOccurredAt: string, totals: UsageAmounts, };
