// Generated from the Rust wire types by crates/wheeljack-core/src/tests/bindings.rs.
// Do not edit. Regenerate with:
//   WHEELJACK_UPDATE_BINDINGS=1 cargo test -p wheeljack-core typescript_bindings

/** Every core command with its request and response (`typed_commands.rs`). */
export type CoreCommands = {
  activity_clear: { request: NoRequest, response: DeletedCountDto },
  activity_list: { request: ActivityListRequest, response: Array<ActivityEventDto> },
  activity_mark_read: { request: ActivityMarkReadRequest, response: UpdatedCountDto },
  adapter_detect: { request: NoRequest, response: Array<AdapterDto> },
  adapter_list: { request: NoRequest, response: Array<AdapterDto> },
  adapter_probe: { request: AdapterProbeRequest, response: AdapterProbeDto },
  adapter_save: { request: AdapterSaveRequest, response: AdapterDto },
  adapter_set_enabled: { request: AdapterSetEnabledRequest, response: AdapterDto },
  adapter_update_execute: { request: AdapterUpdateExecuteRequest, response: AdapterUpdateExecutionDto },
  adapter_update_preview: { request: NoRequest, response: AdapterUpdatePreviewDto },
  adapter_verify: { request: AdapterVerifyRequest, response: AdapterProbeDto },
  agent_control_audit: { request: AgentControlAuditRequest, response: Array<AgentControlAuditDto> },
  agent_control_authorize: { request: Req<AgentControlRequestDto>, response: AgentControlAuthorizationDto },
  agent_control_result: { request: Req<AgentControlResultRequest>, response: AgentControlResultDto },
  agent_models_list: { request: AgentModelsRequest, response: AgentModelCatalogDto },
  agent_protocol_parse: { request: Req<AgentProtocolParseRequest>, response: AgentProtocolParseDto },
  agent_structured_cancel: { request: AgentCancelRequest, response: AgentCancelDto },
  agent_structured_kill: { request: SessionKillRequest, response: null },
  agent_structured_prompt: { request: SessionPromptSendRequest, response: null },
  agent_structured_respond: { request: AgentRespondRequest, response: null },
  agent_structured_spawn: { request: Req<StructuredAgentSpawnRequest>, response: SessionDto },
  agent_structured_terminal_attach: { request: TerminalAttachRequest, response: SessionDto },
  attachment_gc: { request: NoRequest, response: AttachmentStorageStatus },
  attachment_storage_status: { request: NoRequest, response: AttachmentStorageStatus },
  bento_layout: { request: Req<BentoLayoutRequest>, response: BentoLayoutResponse },
  bot_delete: { request: BotDeleteRequest, response: BotDeleteDto },
  bot_list: { request: BotListRequest, response: Array<BotProfileDto> },
  bot_upsert: { request: BotUpsertRequest, response: BotProfileDto },
  browser_detect_local_preview_urls: { request: PreviewUrlsRequest, response: Array<string> },
  callsign_panel_input_resolve: { request: CallsignPanelInputRequest, response: CallsignPanelInputTarget | null },
  callsign_panel_input_route: { request: CallsignPanelInputRequest, response: CallsignPanelInputRouteDto | null },
  canvas_apply_patch: { request: CanvasApplyPatchRequest, response: CanvasDto },
  canvas_arrange_grid: { request: NodesRequest, response: NodesDto },
  canvas_create_project: { request: CanvasCreateRequest, response: CanvasDto },
  canvas_delete: { request: CanvasIdRequest, response: boolean },
  canvas_delete_node: { request: CanvasDeleteNodeRequest, response: CanvasDeleteNodeDto },
  canvas_delete_selected: { request: CanvasDeleteSelectedRequest, response: DeleteSelectedNodesResult },
  canvas_duplicate_node: { request: CanvasDuplicateNodeRequest, response: CanvasDuplicateNodeDto },
  canvas_get: { request: CanvasIdRequest, response: CanvasDto },
  canvas_layout_get: { request: CanvasIdRequest, response: CanvasLayoutDto | null },
  canvas_layout_save: { request: CanvasLayoutSaveRequest, response: CanvasLayoutDto },
  canvas_list_project: { request: CanvasListProjectRequest, response: Array<CanvasDto> },
  canvas_rename: { request: CanvasRenameRequest, response: CanvasDto },
  canvas_reorder_project: { request: CanvasReorderRequest, response: CanvasReorderDto },
  canvas_reset_project: { request: ProjectIdRequest, response: CanvasDto },
  canvas_select_node: { request: CanvasSelectNodeRequest, response: CanvasSelectionDto },
  canvas_set_theme: { request: CanvasSetThemeRequest, response: null },
  canvas_swap_nodes: { request: CanvasSwapNodesRequest, response: CanvasSwapNodesDto },
  canvas_upsert_node: { request: CanvasUpsertNodeRequest, response: CanvasNodeDto },
  coordination_board_ensure: { request: Req<CoordinationBoardEnsureRequest>, response: CoordinationBoardFilesDto },
  coordination_board_events: { request: Req<CoordinationBoardEventsRequest>, response: CoordinationBoardEventsResponse },
  coordination_board_sync: { request: Req<CoordinationBoardSyncRequest>, response: CoordinationBoardFilesDto },
  coordination_checklist_plan: { request: Req<CoordinationChecklistPlanRequest>, response: CoordinationChecklistPlanResponse },
  coordination_prompt_prepare: { request: CoordinationPromptRequest, response: CoordinationPromptDto },
  core_handshake: { request: CoreHandshakeRequest, response: CoreHandshakeDto },
  core_status: { request: NoRequest, response: CoreStatusDto },
  diagnostics_log_tail: { request: NoRequest, response: Array<string> },
  diagnostics_log_write: { request: DiagnosticsLogWriteRequest, response: null },
  git_diff: { request: GitPathRequest, response: GitDiffDto },
  git_status: { request: GitStatusRequest, response: GitStatusDto },
  git_task_workspaces_cleanup: { request: Req<GitTaskWorkspacesCleanupRequest>, response: GitTaskWorkspacesCleanupResult },
  git_worktree_create: { request: Req<GitWorktreeCreateRequest>, response: GitWorktreeCreateResult },
  git_worktree_integrate: { request: Req<GitWorktreeIntegrateRequest>, response: GitWorktreeIntegrateResult },
  git_worktree_remove: { request: Req<GitWorktreeRemoveRequest>, response: GitWorktreeRemoveResult },
  git_worktree_review: { request: Req<GitWorktreeReviewRequest>, response: GitWorktreeReviewResult },
  intent_execute: { request: Req<IntentExecuteRequest>, response: IntentResultDto },
  intent_parse: { request: Req<IntentParseRequest>, response: ParsedIntentDto },
  ops_orchestration_resume: { request: NoRequest, response: null },
  ops_project_state_get: { request: ProjectIdRequest, response: ProjectOpsStateRecord | null },
  ops_project_state_save: { request: ProjectOpsStateSaveRequest, response: ProjectOpsStateRecord },
  ops_run_history: { request: ProjectIdRequest, response: Array<OpsRunSession> },
  ops_scheduler_configure: { request: OpsSchedulerConfigureRequest, response: OpsSchedulerConfig },
  ops_scheduler_preview: { request: OpsSchedulerPreviewRequest, response: OpsSchedulerPreview },
  ops_scheduler_recover: { request: OpsSchedulerRecoverRequest, response: OpsTaskLease },
  ops_scheduler_status: { request: OpsSchedulerProjectRequest, response: OpsSchedulerConfig | null },
  ops_state_get: { request: CanvasIdRequest, response: OpsStateRecord | null },
  ops_state_save: { request: OpsStateSaveRequest, response: OpsStateRecord },
  ops_verification_start: { request: OpsVerificationStartRequest, response: null },
  ops_verification_stop: { request: OpsVerificationStopRequest, response: null },
  orchestrator_harness_prompt: { request: OrchestratorHarnessRequest, response: string },
  orchestrator_route: { request: Req<OrchestratorRouteRequest>, response: OrchestratorRouteResultDto },
  orchestrator_tool_plan_intent: { request: ToolPlanIntentRequest, response: ParsedIntentDto | null },
  orchestrator_tool_plan_parse: { request: ToolPlanParseRequest, response: Array<JsonValue> },
  project_documents_commit_write: { request: Req<ProjectDocumentsWriteRequest>, response: ProjectDocumentsDto },
  project_documents_preview_write: { request: Req<ProjectDocumentsWriteRequest>, response: ProjectDocumentsWritePreviewDto },
  project_documents_read: { request: ProjectPathRequest, response: ProjectDocumentsDto },
  project_files_list: { request: ProjectPathRequest, response: ProjectFileCatalogDto },
  project_get: { request: ProjectIdRequest, response: ProjectDto },
  project_lifecycle_current: { request: ProjectLifecycleCurrentRequest, response: LifecycleRunDto | null },
  project_lifecycle_inspect: { request: ProjectLifecycleRequest, response: LifecycleManifestDto },
  project_lifecycle_logs: { request: LifecycleRunIdRequest, response: ProjectLifecycleLogsDto },
  project_lifecycle_runs: { request: ProjectLifecycleRunsRequest, response: Array<LifecycleRunDto> },
  project_lifecycle_start: { request: ProjectLifecycleStartRequest, response: LifecycleRunDto },
  project_lifecycle_stop: { request: LifecycleRunIdRequest, response: ProjectLifecycleStopDto },
  project_lifecycle_trust: { request: ProjectLifecycleTrustRequest, response: ProjectLifecycleTrustDto },
  project_list: { request: NoRequest, response: Array<ProjectDto> },
  project_open: { request: ProjectOpenRequest, response: ProjectDto },
  project_relink: { request: ProjectRelinkRequest, response: ProjectDto },
  project_remove: { request: ProjectRemoveRequest, response: ProjectRemoveDto },
  project_update: { request: ProjectUpdateRequest, response: ProjectDto },
  prompt_input_writes: { request: PromptInputWritesRequest, response: PromptInputWritesDto },
  pty_input_blocked_reason: { request: PtyInputBlockedRequest, response: PtyInputBlockedDto },
  pty_kill: { request: SessionIdRequest, response: null },
  pty_resize: { request: PtyResizeRequest, response: null },
  pty_spawn: { request: Req<SpawnSessionRequest>, response: SessionDto },
  pty_write: { request: PtyWriteRequest, response: null },
  route_execute: { request: Req<RouteRequest>, response: RouteExecuteDto },
  route_preview: { request: Req<RouteRequest>, response: RoutePreviewDto },
  session_clear_transcripts: { request: NoRequest, response: number },
  session_event_append: { request: Req<SessionEventAppendRequest>, response: ActivityEventDto },
  session_kill: { request: SessionKillRequest, response: null },
  session_list: { request: SessionListRequest, response: Array<SessionHistoryItemDto> },
  session_prompt_cancel: { request: PromptDeliveryIdRequest, response: PromptDeliveryDto },
  session_prompt_edit: { request: SessionPromptEditRequest, response: PromptDeliveryDto },
  session_prompt_list: { request: SessionIdRequest, response: Array<PromptDeliveryDto> },
  session_prompt_retry: { request: PromptDeliveryIdRequest, response: PromptDeliveryDto },
  session_prompt_send: { request: SessionPromptSendRequest, response: SessionPromptSendDto },
  session_prompt_submit: { request: SessionPromptSubmitRequest, response: PromptDeliveryDto },
  session_search: { request: SessionSearchRequest, response: Array<SessionSearchResultDto> },
  session_statuses: { request: SessionStatusesRequest, response: { [key in string]: SessionStatusDto } },
  session_transcript: { request: SessionTranscriptRequest, response: SessionTranscriptDto },
  session_transcript_page: { request: SessionTranscriptPageRequest, response: SessionTranscriptPageDto },
  settings_export: { request: NoRequest, response: SettingsDocument },
  settings_import: { request: SettingsDocument, response: null },
  smoke_recover_interrupted_session: { request: NoRequest, response: SmokeRecoveryDto },
  smoke_slow: { request: SmokeSlowRequest, response: SmokeSlowDto },
  state_backup_export: { request: PathRequest, response: StateBackupDto },
  state_bundle_export: { request: PathRequest, response: BackupPreview },
  state_bundle_preview: { request: PathRequest, response: BackupPreview },
  state_bundle_restore: { request: StateBundleRestoreRequest, response: BackupPreview },
  state_bundle_status: { request: NoRequest, response: RestoreStatusDto },
  system_diagnostics_run: { request: NoRequest, response: SystemDiagnosticsDto },
  terminal_pending_prompt_clear: { request: TerminalPendingPromptRequest, response: TerminalPendingPromptDto },
  terminal_search: { request: TerminalSearchRequest, response: TerminalSearchResult },
  terminal_session_index: { request: TerminalSessionIndexRequest, response: TerminalSessionIndexDto },
  terminal_session_mark_exited: { request: TerminalSessionExitedRequest, response: TerminalSessionExitedDto },
  terminal_transcript_append: { request: TerminalTranscriptAppendRequest, response: TerminalTranscriptAppendDto },
  terminal_transcripts_clear: { request: NodesRequest, response: TerminalTranscriptsClearDto },
  terminal_viewport: { request: TerminalViewportRequest, response: TerminalFrame },
  terminal_worktree_assign: { request: TerminalWorktreeAssignRequest, response: TerminalWorktreeAssignDto },
  updater_check: { request: NoRequest, response: UpdaterStatusDto },
  updater_download: { request: NoRequest, response: UpdaterDownloadDto },
  updater_platform: { request: NoRequest, response: UpdaterPlatformDto },
  updater_recovery_error: { request: NoRequest, response: string | null },
  updater_status: { request: NoRequest, response: UpdaterStatusDto },
  usage_billing_override_set: { request: UsageBillingOverrideRequest, response: UsageBillingOverrideDto },
  usage_clear: { request: NoRequest, response: UsageClearDto },
  usage_dashboard: { request: UsageDashboardRequest, response: UsageDashboard },
};

export type ActivityEventDto = { id: number, sessionId: string, seq: number, kind: string, status: string, message: string, payload: Record<string, unknown>, isRead: boolean, createdAt: string, nodeId: string, nodeTitle: string, adapterId: string, };

export type ActivityListRequest = { limit?: number | null, unreadOnly?: boolean | null, };

/**
 * One event, or `all` of them.
 */
export type ActivityMarkReadRequest = { eventId?: number | null, all?: boolean | null, };

export type AdapterDto = { id: string, displayName: string, icon: string, executables: Array<string>, supportedPlatforms: Array<string>, supportedApprovalPolicies: Array<string>, launchCommand: string, promptInjection: string, presentation?: JsonValue, streaming?: { preferred?: { protocol?: string } }, status: string, setupHint: string, enabled: boolean, supportsStructured: boolean, };

export type AdapterLaunchConfig = { model?: string | null, thinking?: string | null, approvalPolicy?: string | null, };

export type AdapterProbeDto = { adapterId: string, executablePath: string | null, version: string | null, authStatus: string, protocol: string | null, verificationStatus: string, docsUrl: string | null, repairCommand: string | null, message: string, checkedAt: string, verifiedArgs: Array<string>, verificationFingerprint?: string, };

export type AdapterProbeRequest = { adapterId: string, args?: Array<string> | null, model?: string | null, thinking?: string | null, approvalPolicy?: string | null, };

/**
 * Sent as `{ "manifest": ... }`. The bare manifest is accepted too.
 */
export type AdapterSaveRequest = { manifest: AdapterDto, };

export type AdapterSetEnabledRequest = { adapterId: string, enabled: boolean, };

export type AdapterUpdateCatalog = { updates: Array<AdapterUpdatePlan>, skipped: Array<AdapterUpdateSkip>, };

export type AdapterUpdateExecuteRequest = { confirmationToken: string, };

export type AdapterUpdateExecutionDto = { results: Array<AdapterUpdateResult>, };

export type AdapterUpdatePlan = { adapterId: string, displayName: string, executablePath: string, manager: string, packageName: string, command: string, };

export type AdapterUpdatePreviewDto = { confirmationToken: string | null, requiresConfirmation: boolean, updates: Array<AdapterUpdatePlan>, skipped: Array<AdapterUpdateSkip>, };

export type AdapterUpdateResult = { adapterId: string, displayName: string, manager: string, command: string, success: boolean, message: string, };

export type AdapterUpdateSkip = { adapterId: string, displayName: string, reason: string, };

export type AdapterVerifyRequest = { adapterId: string, cwd?: string | null, args?: Array<string> | null, model?: string | null, thinking?: string | null, approvalPolicy?: string | null, };

export type AgentAutonomyPolicyDto = { enabled: boolean, listAgents: string, sendMessage: string, spawnAgent: string, handoffTask: string, requestReview: string, resolveFileConflict: string, maxDepth: number, maxChildrenPerAgent: number, maxConcurrentAgents: number, maxActionsPerMinute: number, };

export type AgentCancelDto = { accepted: boolean, };

export type AgentCancelRequest = { sessionId: string, 
/**
 * A question or approval the cancellation also closes.
 */
interactionId?: string | null, };

export type AgentChatImageDto = { path: string, fileName: string, mimeType: string, };

export type AgentChatMessageDto = { id: string, role: string, kind: string, text: string, rawIndexStart: number, rawIndexEnd: number, title?: string, streaming?: boolean, interactionId?: string, interactionState?: string, choices?: Array<AgentInteractionChoiceDto>, images?: Array<AgentChatImageDto>, };

export type AgentControlAuditDto = { id: number, requestId: string, action: string, status: string, message: string, sourceSessionId: string, sourceNodeId: string, sourceTitle: string, targetNodeId: string | null, childNodeId: string | null, createdAt: string, };

export type AgentControlAuditRequest = { canvasId: string, limit?: number | null, };

export type AgentControlAuthorizationDto = { requestId: string, action: string, decision: string, reason: string, sourceDepth: number, nextDepth: number, targetNodeId: string | null, };

export type AgentControlRequestDto = { requestId: string, sourceSessionId: string, sourceNodeId: string, canvasId: string, action: string, target?: string | null, message?: string | null, taskId?: string | null, adapterId?: string | null, files?: Array<string> | null, };

export type AgentControlResultDto = { requestId: string, success: boolean, message: string, targetNodeId: string | null, childNodeId: string | null, };

export type AgentControlResultRequest = { requestId: string, sourceSessionId: string, success: boolean, message: string, targetNodeId?: string | null, childNodeId?: string | null, };

export type AgentInteractionChoiceDto = { id: string, label: string, description?: string, };

export type AgentModelCatalogDto = { models: Array<AgentModelDto>, };

export type AgentModelDto = { id: string, label: string, description?: string, provider?: string, efforts: Array<string>, defaultEffort?: string, isDefault: boolean, };

export type AgentModelsRequest = { adapterId: string, cwd?: string | null, };

export type AgentProtocolEventDto = { type: string, adapterId: string, sequence: number, text?: string, title?: string, toolCallId?: string, messageId?: string, partId?: string, messageRole?: string, interactionId?: string, interactionState?: string, choices?: Array<AgentInteractionChoiceDto>, images?: Array<AgentChatImageDto>, raw?: JsonValue, };

export type AgentProtocolParseDto = { events: Array<AgentProtocolEventDto>, messages: Array<AgentChatMessageDto>, controls: Array<string>, active: boolean, };

export type AgentProtocolParseRequest = { adapterId: string, protocol?: string | null, nodeId?: string | null, outputRole?: string | null, limit?: number | null, line?: string | null, lines?: Array<string>, transcript?: JsonValue | null, chunks?: JsonValue | null, userPrompt?: string | null, };

export type AgentRespondRequest = { sessionId: string, response?: string | null, approved?: boolean | null, interactionState?: string | null, interactionId?: string | null, };

export type AgentResumeCursor = { version: number, driver: string, value: string, };

export type AttachmentStorageStatus = { fileCount: number, totalBytes: number, referencedCount: number, unreferencedCount: number, removedCount: number, removedBytes: number, };

export type BackupPreview = { fingerprint: string, createdAt: string, projectCount: number, sessionCount: number, attachmentCount: number, totalBytes: number, };

export type BentoLayoutNode = { id: string, zIndex: number, colSpan: number | null, rowSpan: number | null, };

export type BentoLayoutRequest = { nodes: Array<BentoLayoutNode>, viewport: BentoViewport, };

export type BentoLayoutResponse = { nodes: Array<string>, placements: { [key in string]: BentoPlacementDto }, columns: number, rows: number, };

export type BentoPlacementDto = { column: number, row: number, columnSpan: number, rowSpan: number, };

export type BentoViewport = { width: number, height: number, };

export type BotDeleteDto = { deleted: boolean, };

export type BotDeleteRequest = { botId: string, };

export type BotLaunchDto = { adapterId: string, provider?: string, model?: string, thinking?: string, };

export type BotListRequest = { projectId?: string | null, };

export type BotProfileDto = { id: string, scope: string, projectId?: string, name: string, roleDescription: string, avatarSeed: string, launch: BotLaunchDto, launchCount: number, lastUsedAt?: string, createdAt: string, updatedAt: string, };

export type BotProfileInput = { id?: string, scope: string, projectId?: string, name: string, roleDescription: string, avatarSeed?: string, launch: BotLaunchDto, };

export type BotUpsertRequest = { bot: BotProfileInput, recordLaunch?: boolean, };

export type CallsignPanelInputHandoffDto = { id: string, fromNodeId: string | null, toNodeId: string, toNodeTitle: string, input: string, createdAt: string, };

export type CallsignPanelInputRequest = { transcript: string, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, workspaces?: Array<CanvasDto> | null, };

export type CallsignPanelInputRouteDto = { target: CallsignPanelInputTarget, pendingPromptId: string, routedNode: CanvasNodeDto | null, nodes: Array<CanvasNodeDto> | null, workspaces: Array<CanvasDto> | null, focusedNodeId: string | null, selectedNodeIds: Array<string>, callsignPanelInputHandoff: CallsignPanelInputHandoffDto | null, status: string, };

export type CallsignPanelInputTarget = { callsign: string, input: string, workspaceId: string, nodeId: string, nodeTitle: string, isActiveWorkspace: boolean, };

export type CameraDto = { x: number, y: number, scale: number, };

export type CanvasApplyPatchRequest = { canvasId: string, patch: CanvasPatchDto, };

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

export type CanvasDeleteNodeDto = { removedNode: CanvasNodeDto | null, nodes: Array<CanvasNodeDto>, edges: Array<CanvasEdgeDto>, selectedNodeIds: Array<string>, focusedNodeId: string | null, };

export type CanvasDeleteNodeRequest = { nodeId: string, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, edges?: Array<CanvasEdgeDto> | null, selectedNodeIds?: Array<string> | null, focusedNodeId?: string | null, };

export type CanvasDeleteSelectedRequest = { canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, edges?: Array<CanvasEdgeDto> | null, selectedNodeIds?: Array<string> | null, focusedNodeId?: string | null, };

export type CanvasDto = { id: string, projectId: string, name: string, themeId: string, camera: CameraDto, gridX?: number, gridY?: number, selectedNodeIds: Array<string>, focusedNodeId: string | null, nodes: Array<CanvasNodeDto>, edges: Array<CanvasEdgeDto>, };

export type CanvasDuplicateNodeDto = { nodes: Array<CanvasNodeDto>, duplicate: CanvasNodeDto | null, focusedNodeId: string | null, selectedNodeIds: Array<string>, };

export type CanvasDuplicateNodeRequest = { nodeId: string, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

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

export type CanvasPatchDto = { project?: ProjectDto | null, themeId?: string | null, camera?: CameraDto | null, selectedNodeIds?: Array<string> | null, focusedNodeId?: JsonValue | null, nodes?: Array<CanvasNodeDto> | null, edges?: Array<CanvasEdgeDto> | null, };

export type CanvasRenameRequest = { canvasId: string, name: string, };

export type CanvasReorderDto = { moved: boolean, canvasId: string, gridX: number, gridY: number, swappedCanvasId: string | null, canvases: Array<CanvasDto>, };

export type CanvasReorderRequest = { canvasId: string, direction: number, };

export type CanvasSelectNodeRequest = { nodeId?: string | null, additive?: boolean | null, canvasId?: string | null, selectedNodeIds?: Array<string> | null, focusedNodeId?: string | null, };

export type CanvasSelectionDto = { changed: boolean, selectedNodeIds: Array<string>, focusedNodeId: string | null, };

export type CanvasSetThemeRequest = { canvasId: string, themeId: string, };

export type CanvasSplitAxisDto = "columns" | "rows";

export type CanvasSplitNodeDto = { "type": "leaf", paneId: string, } | { "type": "split", axis: CanvasSplitAxisDto, ratio: number, first: CanvasSplitNodeDto, second: CanvasSplitNodeDto, };

export type CanvasSwapNodesDto = { nodes: Array<CanvasNodeDto>, swapped: boolean, };

export type CanvasSwapNodesRequest = { sourceNodeId: string, targetNodeId: string, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

export type CanvasUpsertNodeRequest = { canvasId: string, node: CanvasNodeDto, };

export type CoordinationAgentEventDto = { callsign: string, task: string, runId?: string | null, taskId?: string | null, status?: string | null, expectedFiles: Array<string>, note?: string | null, handoff?: string | null, };

export type CoordinationBoardEnsureRequest = { cwd: string, boardId: string, callsigns?: Array<string>, agentEvent?: CoordinationAgentEventDto | null, };

export type CoordinationBoardEventDto = { id: string, callsign: string, task: string, taskId: string | null, status: string, expectedFiles: Array<string>, note: string | null, handoff: string | null, runId: string | null, progress: CoordinationRunProgressDto | null, timestamp: string, };

export type CoordinationBoardEventsRequest = { cwd: string, cursors?: { [key in string]: number }, };

export type CoordinationBoardEventsResponse = { events: Array<CoordinationBoardEventDto>, cursors: { [key in string]: number }, warnings: Array<string>, };

export type CoordinationBoardFilesDto = { boardId: string, cwd: string, boardPath: string, tasksPath: string, agentsPath: string, };

export type CoordinationBoardSyncRequest = { cwd: string, callsigns?: Array<string>, tasks?: Array<CoordinationTaskDto>, };

export type CoordinationChecklistPlanRequest = { nodes: Array<CanvasNodeDto>, canvasId: string, workspacePath: string, };

export type CoordinationChecklistPlanResponse = { nodes: Array<CanvasNodeDto>, createdCount: number, };

export type CoordinationPromptDto = { prompt: string, wrapped: boolean, board: JsonValue, ensureRequest?: CoordinationBoardEnsureRequest, };

export type CoordinationPromptRequest = { canvasId: string, nodeId: string, prompt: string, workspacePath?: string | null, handoff?: string | null, taskId?: string | null, };

export type CoordinationRunProgressDto = { runId: string, updatedAt: string, currentStepId: string | null, steps: Array<CoordinationRunStepDto>, };

export type CoordinationRunStepDto = { id: string, label: string, state: string, };

export type CoordinationTaskDto = { id: string, title: string, detail?: string, status: string, assignees?: Array<string>, priority?: string, };

export type CoreHandshakeDto = { protocolVersion: number, capabilities: Array<string>, };

/**
 * Defaults to version 1, which predates negotiation.
 */
export type CoreHandshakeRequest = { supportedVersions?: Array<number> | null, };

export type CoreRequest = { protocolVersion: number | null, id: string, command: string, payload: JsonValue, };

export type CoreResponse = { protocolVersion?: number, requestId?: string, sequence?: number, id: string, ok: boolean, payload?: JsonValue, error?: ResponseError, };

export type CoreStatusDto = { platform: string, version: string, appDataDir: string, cacheDir: string, updateDir: string, testMode: boolean, migrated: boolean, recoveredSessions: number, startupRecovery: StartupRecoveryState, };

export type DeleteSelectedNodesResult = { deletedCount: number, deletedNodeIds: Array<string>, nodes: Array<CanvasNodeDto>, edges: Array<CanvasEdgeDto>, selectedNodeIds: Array<string>, focusedNodeId: string | null, };

export type DeletedCountDto = { deleted: number, };

/**
 * An error the WebView caught, for the local failure log.
 */
export type DiagnosticsLogWriteRequest = { source: string, message: string, };

export type GitDiffDto = { isRepo: boolean, text: string, truncated: boolean, };

export type GitPathRequest = { path: string, };

export type GitStatusDto = { isRepo: boolean, pathExists: boolean, branch: string, dirty: boolean, githubRemote: boolean, changedFiles: Array<string>, worktrees: Array<GitWorktreeDto>, };

export type GitStatusRequest = { path: string, includeWorktrees?: boolean, includeUntracked?: boolean, };

export type GitTaskWorkspacePreservedDto = { path: string, reason: string, retryable: boolean, };

export type GitTaskWorkspacesCleanupRequest = { projectPath: string, protectedPaths?: Array<string>, };

export type GitTaskWorkspacesCleanupResult = { removedWorktrees: Array<string>, removedResidualDirectories: Array<string>, preserved: Array<GitTaskWorkspacePreservedDto>, status: GitStatusDto, };

export type GitWorktreeCreateRequest = { projectPath: string, branchName?: string | null, taskId?: string | null, worktreePath?: string | null, };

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

export type LifecycleRunIdRequest = { runId: string, };

export type LifecycleTask = { command: Array<string> | null, windows: Array<string> | null, macos: Array<string> | null, linux: Array<string> | null, cwd: string | null, env: { [key in string]: string }, url: string | null, timeoutSeconds: number | null, };

/**
 * The payload of a command that takes no arguments.
 */
export type NoRequest = Record<symbol, never>;

export type NodesDto = { nodes: Array<CanvasNodeDto>, };

/**
 * A saved canvas, or loose nodes when there is no `canvasId`.
 */
export type NodesRequest = { canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

export type OpsPreviewStart = { taskId: string, adapterId: string, };

export type OpsRunSession = { sessionId: string, nodeId: string, agentName: string, taskId: string, taskTitle?: string, adapterId: string, cwd: string, startedAt: string, endedAt?: string, status: string, exitCode?: number, inputTokens?: number, outputTokens?: number, resumedFromSessionId?: string, };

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

export type OpsSchedulerPreview = { concurrencyLimit: number, claimedTaskIds: Array<string>, starts: Array<OpsPreviewStart>, waitingTaskIds: Array<string>, };

export type OpsSchedulerPreviewRequest = { projectId: string, concurrencyLimit: number, adapterId: string, state: Record<string, unknown>, };

export type OpsSchedulerProjectRequest = { projectId: string, };

/**
 * Finishes a lease whose owner is gone, e.g. one claimed before a WebView reload.
 */
export type OpsSchedulerRecoverRequest = { leaseId: string, state: string, };

export type OpsStateRecord = { canvasId: string, projectId: string, revision: number, state: unknown, updatedAt: string, };

export type OpsStateSaveRequest = { canvasId: string, projectId: string, state: object, expectedRevision?: number | null, };

export type OpsTaskLease = { id: string, projectId: string, canvasId: string, taskId: string, state: string, ownerId: string | null, adapterId: string | null, leasedAt: string, expiresAt: string, };

/**
 * Runs a task's verification command after a person approved it.
 */
export type OpsVerificationStartRequest = { projectId: string, taskId: string, 
/**
 * The command and report that were on screen. The run is refused if either changed.
 */
command: string, reportedAt: string, 
/**
 * Reuse this command without asking again until the app restarts.
 */
remember: boolean, };

export type OpsVerificationStopRequest = { projectId: string, taskId: string, sessionId: string, };

export type OrchestratorAssignmentDto = { target: string, task: string, taskId?: string, };

export type OrchestratorHarnessRequest = { requestId?: string | null, userRequest?: string | null, workspaceName?: string | null, workspacePath?: string | null, nodes?: Array<JsonValue> | null, };

export type OrchestratorRouteDto = { target: string, task: string, taskId: string | null, nodeId: string | null, nodeTitle: string | null, sessionId: string | null, adapterId: string | null, status: string, prompt: string, recentContext: string, delivered: boolean, reason: string | null, };

export type OrchestratorRouteRequest = { transcript: string, assignments?: Array<OrchestratorAssignmentDto>, canvasId?: string | null, taskId?: string | null, approved: boolean, dryRun: boolean, };

export type OrchestratorRouteResultDto = { ok: boolean, requiresConfirmation: boolean, message: string, routes: Array<OrchestratorRouteDto>, };

export type ParsedIntentDto = { id: string, source: string, transcript: string, confidence: number, risk: string, requiresConfirmation: boolean, explanation: string, actions: Array<JsonValue>, };

/**
 * A file the person chose in a save or open dialog.
 */
export type PathRequest = { path: string, };

export type PreviewUrlsRequest = { text?: string | null, chunks?: Array<string> | null, };

export type ProjectDocumentDto = { kind: string, path: string, exists: boolean, content: string, revision: string, format: string, warnings: Array<string>, board?: KanbanBoardDto, };

export type ProjectDocumentWriteDto = { kind: string, content: string, expectedRevision: string, };

export type ProjectDocumentsDto = { projectPath: string, documents: { [key in string]: ProjectDocumentDto }, };

export type ProjectDocumentsWritePreviewDto = { previewId: string, confirmationToken: string, diff: string, writes: Array<ProjectDocumentWriteDto>, requiresConfirmation: boolean, };

export type ProjectDocumentsWriteRequest = { projectPath: string, writes: Array<ProjectDocumentWriteDto>, confirmationToken?: string | null, };

export type ProjectDto = { id: string, name: string, path: string, icon: string, iconColor: string, 
/**
 * `default` or `full`.
 */
agentAccess: "default" | "full", branch: string, dirty: boolean, githubRemote: boolean, pathExists: boolean, };

export type ProjectFileCatalogDto = { files: Array<string>, wheeljackDocuments: Array<string>, truncated: boolean, };

export type ProjectIdRequest = { projectId: string, };

export type ProjectLifecycleCurrentRequest = { projectId: string, runId?: string | null, kind?: string | null, };

export type ProjectLifecycleLogsDto = { runId: string, text: string, };

export type ProjectLifecycleRequest = { projectId: string, projectPath: string, };

export type ProjectLifecycleRunsRequest = { projectId: string, limit?: number | null, };

export type ProjectLifecycleStartRequest = { projectId: string, projectPath: string, kind: string, taskId?: string | null, };

export type ProjectLifecycleStopDto = { stopping: boolean, };

export type ProjectLifecycleTrustDto = { trusted: boolean, hash: string, };

export type ProjectLifecycleTrustRequest = { projectId: string, projectPath: string, hash: string, };

export type ProjectOpenRequest = { 
/**
 * A folder on disk. Opening a folder twice returns the same project.
 */
path: string, };

export type ProjectOpsStateRecord = { projectId: string, revision: number, state: unknown, updatedAt: string, };

export type ProjectOpsStateSaveRequest = { projectId: string, state: object, expectedRevision?: number | null, };

export type ProjectPathRequest = { projectPath: string, };

export type ProjectRelinkRequest = { projectId: string, path: string, };

export type ProjectRemoveDto = { projectId: string, archived: boolean, deletedFromDisk: boolean, };

export type ProjectRemoveRequest = { projectId: string, 
/**
 * Always refused: wheeljack never deletes a project folder.
 */
deleteFromDisk?: boolean, };

export type ProjectUpdateRequest = { project: ProjectDto, };

export type PromptDeliveryDto = { id: string, sessionId: string, seq: number, mode: string, state: string, payload: PromptDeliveryPayload | null, revision: number, attempts: number, errorCode: string | null, errorMessage: string | null, createdAt: string, updatedAt: string, deliveredAt: string | null, };

export type PromptDeliveryIdRequest = { deliveryId: string, };

export type PromptDeliveryPayload = { prompt: string, historyText: string, standingRoleApplied: boolean, imagePaths: Array<string>, provider: string | null, model: string | null, thinking: string | null, approvalPolicy: string | null, sandbox: string | null, };

export type PromptInputWriteDto = { data: string, delayBeforeMs: number, };

export type PromptInputWritesDto = { strategy: string, writes: Array<PromptInputWriteDto>, };

/**
 * Written for the adapter of a canvas node, or for `adapterId` itself.
 */
export type PromptInputWritesRequest = { prompt: string, canvasId?: string | null, nodeId?: string | null, adapterId?: string | null, };

export type PtyInputBlockedDto = { blocked: boolean, reason: string | null, };

/**
 * The adapter of a canvas node, or `adapterId` itself.
 */
export type PtyInputBlockedRequest = { canvasId?: string | null, nodeId?: string | null, adapterId?: string | null, terminalText?: string | null, };

export type PtyResizeRequest = { sessionId: string, cols: number, rows: number, };

/**
 * Text, or raw bytes, for a terminal's input.
 */
export type PtyWriteData = string | Array<number>;

export type PtyWriteRequest = { sessionId: string, data?: PtyWriteData | null, dataBase64?: string | null, };

/**
 * A request sent as `{ "req": ... }`. The bare request is accepted too.
 */
export type Req<T> = { req: T, };

export type ResponseError = { message: string, code: string, };

export type RestoreStatusDto = { pending: boolean, error: string | null, };

export type RouteExecuteDto = { ok: boolean, message: string, deliveredCount: number, targets: Array<RouteTargetResultDto>, };

export type RoutePreviewDto = { previewId: string, confirmationToken: string, message: string, risk: string, recipients: Array<string>, writes: Array<string>, targets: Array<RouteTargetPreviewDto>, requiresConfirmation: boolean, };

export type RouteRequest = { workspaceId: string, recipientIds?: Array<string>, message?: string, assignments?: Array<OrchestratorAssignmentDto>, taskId?: string | null, confirmationToken?: string | null, };

export type RouteTargetPreviewDto = { taskId: string | null, task: string, nodeId: string, title: string, adapterId: string, sessionId: string | null, ready: boolean, writes: Array<string>, reason: string | null, };

export type RouteTargetResultDto = { taskId: string | null, task: string, nodeId: string, title: string, delivered: boolean, reason: string | null, };

export type SessionDto = { id: string, nodeId: string, nodeTitle?: string, adapterId: string, cwd: string, status: string, intent: string, startedAt: string, protocol?: string, driver?: string, capabilities?: StructuredDriverCapabilities, runtimeInstanceId?: string, };

export type SessionEventAppendRequest = { sessionId: string, kind: string, status: string, message?: string, payload?: JsonValue, };

export type SessionHistoryItemDto = { id: string, projectId: string | null, nodeId: string, nodeTitle: string, adapterId: string, cwd: string, status: string, intent: string, startedAt: string | null, endedAt: string | null, chunkCount: number, transcriptPreview: string, };

export type SessionIdRequest = { sessionId: string, };

export type SessionKillRequest = { sessionId: string, terminationReason?: StructuredTerminationReason | null, };

export type SessionListRequest = { 
/**
 * Defaults to 30; clamped to 1..=100.
 */
limit?: number | null, };

/**
 * Either a whole `payload`, or the fields to rebuild one for `sessionId`.
 */
export type SessionPromptEditRequest = { deliveryId: string, payload?: PromptDeliveryPayload | null, sessionId?: string | null, prompt?: string | null, historyText?: string | null, imagePaths?: Array<string> | null, canvasId?: string | null, nodeId?: string | null, workspacePath?: string | null, taskId?: string | null, standingRoleApplied?: boolean | null, provider?: string | null, model?: string | null, thinking?: string | null, approvalPolicy?: string | null, sandbox?: string | null, };

export type SessionPromptSendDto = { transport: string, strategy: string, };

export type SessionPromptSendRequest = { sessionId: string, prompt?: string | null, historyText?: string | null, imagePaths?: Array<string> | null, canvasId?: string | null, nodeId?: string | null, workspacePath?: string | null, taskId?: string | null, adapterId?: string | null, terminalText?: string | null, provider?: string | null, model?: string | null, thinking?: string | null, approvalPolicy?: string | null, sandbox?: string | null, };

export type SessionPromptSubmitRequest = { sessionId: string, clientPromptId: string, mode?: string | null, prompt?: string | null, historyText?: string | null, imagePaths?: Array<string> | null, canvasId?: string | null, nodeId?: string | null, workspacePath?: string | null, taskId?: string | null, standingRoleApplied?: boolean | null, provider?: string | null, model?: string | null, thinking?: string | null, approvalPolicy?: string | null, sandbox?: string | null, };

export type SessionSearchRequest = { query: string, };

export type SessionSearchResultDto = { sessionId: string, nodeId: string, nodeTitle: string, adapterId: string, cwd: string, status: string, startedAt: string | null, snippet: string, matchSeq: number, matchOffset: number, matchText: string, };

export type SessionStatusDto = { status: string, exitCode: number | null, startedAt: string | null, endedAt: string | null, };

export type SessionStatusesRequest = { sessionIds: Array<string>, };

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

export type SessionTranscriptRequest = { sessionId: string, visible?: boolean | null, };

/**
 * Every setting by key, as exported and imported. `settings.rs` checks each value.
 */
export type SettingsDocument = Record<string, unknown>;

export type SmokeRecoveryDto = { recoveredSessions: number, sessionId: string, nodeId: string, sessionStatus: string, nodeStatus: string, transcriptText: string, };

export type SmokeSlowDto = { delayMs: number, };

export type SmokeSlowRequest = { delayMs?: number | null, };

export type SpawnSessionRequest = { nodeId?: string | null, nodeTitle?: string | null, adapterId?: string | null, command?: string | null, shellCommand?: string | null, args?: Array<string>, cwd?: string | null, rows?: number | null, cols?: number | null, };

export type StartupRecoveryState = { previousUncleanShutdown: boolean, safeMode: boolean, consecutiveUncleanStarts: number, crashReportPath: string | null, previousRunStartedAt: string | null, previousRunVersion: string | null, };

export type StateBackupDto = { path: string, };

export type StateBundleRestoreRequest = { path: string, fingerprint: string, };

export type StructuredAgentExitEvent = { sessionId: string, nodeId: string, adapterId: string, exitCode: number | null, signal: string | null, runtimeInstanceId: string, incompleteTurn: boolean, terminationReason?: StructuredTerminationReason, };

export type StructuredAgentLineEvent = { sessionId: string, nodeId: string, adapterId: string, seq: number, stream: string, lineBase64: string, runtimeInstanceId: string, };

export type StructuredAgentProtocolUpdateEvent = { sessionId: string, runtimeInstanceId: string, nodeId: string, adapterId: string, seq: number, events: Array<AgentProtocolEventDto>, messages: Array<AgentChatMessageDto>, controls: Array<string>, active: boolean, };

export type StructuredAgentSpawnRequest = { nodeId: string, nodeTitle?: string | null, adapterId: string, intent?: string, canvasId?: string | null, taskId?: string | null, taskTitle?: string, parentSessionId?: string | null, autonomyDepth?: number, launchCommand?: string | null, args?: Array<string>, cwd: string, prompt?: string, imagePaths?: Array<string>, promptDelivery?: string | null, protocol?: string | null, provider?: string | null, model?: string | null, thinking?: string | null, approvalPolicy?: string | null, sandbox?: string | null, resumeSessionId?: string | null, };

export type StructuredDriverCapabilities = { cancel: boolean, interact: boolean, resume: boolean, attachedTerminal: boolean, imageInput: boolean, steer: boolean, };

export type StructuredTerminationReason = "completed" | "canceled" | "shutdown";

export type SubmitPromptDeliveryRequest = { clientPromptId: string, sessionId: string, mode: string, payload: PromptDeliveryPayload, };

export type SystemDiagnosticsCoreDto = { version: string, platform: string, };

export type SystemDiagnosticsDatabaseDto = { ok: boolean, quickCheck: string, schemaVersion: number, };

export type SystemDiagnosticsDirectoryDto = { name: string, ok: boolean, path: string, };

export type SystemDiagnosticsDto = { ok: boolean, checkedAt: string, core: SystemDiagnosticsCoreDto, database: SystemDiagnosticsDatabaseDto, directories: Array<SystemDiagnosticsDirectoryDto>, runtime: SystemDiagnosticsRuntimeDto, };

export type SystemDiagnosticsRuntimeDto = { runningSessions: number, unresolvedPromptDeliveries: number, activeLifecycleRuns: number, structuredProcesses: number, ptyProcesses: number, };

export type TerminalAttachRequest = { sessionId: string, rows?: number | null, cols?: number | null, };

export type TerminalCursor = { row: number, col: number, visible: boolean, shape: string, blinking: boolean, };

export type TerminalFrame = { sessionId: string, rows: number, cols: number, cursor: TerminalCursor, altScreen: boolean, mouseReporting: boolean, sgrMouse: boolean, mouseDrag: boolean, mouseMotion: boolean, alternateScroll: boolean, applicationCursor: boolean, applicationKeypad: boolean, bracketedPaste: boolean, focusEvents: boolean, insertMode: boolean, lineWrap: boolean, originMode: boolean, kittyKeyboard: boolean, viewportOffset: number, scrollbackLineCount: number, scrollbackLimit: number, gridRows?: Array<TerminalRow>, dirtyRows?: Array<TerminalRow>, metrics?: TerminalFrameMetrics, };

export type TerminalFrameMetrics = { frameBuildMs: number, };

export type TerminalIndexMatchDto = { sessionId: string, nodeId: string, nodeTitle: string, adapterId: string | null, cwd: string | null, status: string | null, startedAt: string, snippet: string, };

export type TerminalIndexSessionDto = { id: string, nodeId: string, nodeTitle: string, adapterId: string | null, cwd: string | null, status: string | null, startedAt: string, endedAt: string | null, chunkCount: number, transcriptPreview: string, };

export type TerminalPendingPromptDto = { nodes: Array<CanvasNodeDto>, clearedNode: CanvasNodeDto | null, };

export type TerminalPendingPromptRequest = { nodeId: string, pendingPromptId?: string | null, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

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

export type TerminalSessionExitedDto = { nodes: Array<CanvasNodeDto>, matchedNode: CanvasNodeDto | null, };

export type TerminalSessionExitedRequest = { sessionId: string, marker?: string | null, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

export type TerminalSessionIndexDto = { sessions: Array<TerminalIndexSessionDto>, transcriptById: { [key in string]: string }, searchTextById: { [key in string]: string }, searchText: Array<string>, searchResults: Array<TerminalIndexMatchDto>, matches: Array<TerminalIndexMatchDto>, };

export type TerminalSessionIndexRequest = { canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, query?: string | null, includeTranscripts?: boolean | null, };

export type TerminalStyle = { fg: string, bg: string, flags: number, bold: boolean, italic: boolean, underline: boolean, inverse: boolean, dim: boolean, };

export type TerminalTranscriptAppendDto = { nodes: Array<CanvasNodeDto>, updatedNode: CanvasNodeDto | null, };

export type TerminalTranscriptAppendRequest = { nodeId: string, marker: string, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

export type TerminalTranscriptsClearDto = { nodes: Array<CanvasNodeDto>, terminalIds: Array<string>, clearedChunks: number, };

export type TerminalViewportRequest = { sessionId: string, 
/**
 * Lines scrolled back from the live screen; 0 is the bottom.
 */
displayOffset: number, };

export type TerminalWorktreeAssignDto = { nodes: Array<CanvasNodeDto>, assignedIds: Array<string>, };

export type TerminalWorktreeAssignRequest = { cwd: string, nodeIds?: Array<string> | null, canvasId?: string | null, nodes?: Array<CanvasNodeDto> | null, };

export type ToolPlanIntentRequest = { plan?: JsonValue | null, transcript?: string | null, source?: string | null, };

export type ToolPlanParseRequest = { text?: string | null, requestId?: string | null, };

export type UpdateInfoDto = { version: string, notes: string | null, publishedAt: string | null, platform: string, assetName: string, downloadUrl: string, sha256: string, size: number | null, };

export type UpdatedCountDto = { updated: number, };

export type UpdaterDownloadDto = { version: string, assetName: string, updatePath: string, signatureStatus: string, message: string, };

export type UpdaterPlatformDto = { key: string, os: string, arch: string, assetName: string, };

export type UpdaterStatusDto = { currentVersion: string, platform: UpdaterPlatformDto, checkedAt: string, update: UpdateInfoDto | null, message: string, };

export type UsageAmounts = { costNanoUsd: number, inputTokens: number, outputTokens: number, reasoningTokens: number, cacheReadTokens: number, cacheWriteTokens: number, pricedRecords: number, unpricedRecords: number, };

export type UsageBillingOverrideDto = { adapterId: string, providerId: string, billingKind: string, };

export type UsageBillingOverrideRequest = { adapterId: string, providerId: string, billingKind: string, };

export type UsageBreakdown = { key: string, label: string, totals: UsageAmounts, };

export type UsageClearDto = { deletedRecords: number, };

export type UsageCoverage = { unpricedRecords: number, excludedSubscriptionRecords: number, unknownRecords: number, unsupportedSessions: number, supportedSessionsWithoutUsage: number, pendingProfiles: Array<UsagePendingProfile>, };

export type UsageDailyPoint = { day: string, totals: UsageAmounts, };

export type UsageDashboard = { totals: UsageAmounts, daily: Array<UsageDailyPoint>, providers: Array<UsageBreakdown>, models: Array<UsageBreakdown>, projects: Array<UsageBreakdown>, sessions: Array<UsageSessionRow>, nextCursor: string | null, coverage: UsageCoverage, options: UsageFilterOptions, };

export type UsageDashboardRequest = { from?: string | null, to?: string | null, projectId?: string | null, adapterId?: string | null, providerId?: string | null, modelId?: string | null, sessionCursor?: string | null, sessionLimit?: number | null, };

export type UsageFilterOption = { key: string, label: string, };

export type UsageFilterOptions = { adapters: Array<UsageFilterOption>, providers: Array<UsageFilterOption>, models: Array<UsageFilterOption>, projects: Array<UsageFilterOption>, };

export type UsagePendingProfile = { adapterId: string, providerId: string, recordCount: number, };

export type UsageSessionRow = { sessionId: string, nodeId: string, nodeTitle: string, adapterId: string, providerId: string, modelId: string | null, projectId: string | null, projectName: string | null, cwd: string, status: string, startedAt: string, lastOccurredAt: string, totals: UsageAmounts, };
