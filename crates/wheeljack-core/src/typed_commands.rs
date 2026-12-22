//! Core commands with a typed request and response.
//!
//! One declaration in [`typed_commands!`] yields both the dispatch arm and the
//! TypeScript signature the WebView's `callCore` is checked against, so the two
//! cannot drift. To add a command, give its handler a request type and a response
//! type and add a line below. An error from a handler is reported as
//! `command_failed` unless the line ends with another code.

use std::collections::BTreeMap;

use anyhow::Result;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::attachment_storage::AttachmentStorageStatus;
use crate::command_dto::*;
use crate::dto::*;
use crate::ops_runtime::{
    OpsRunSession, OpsSchedulerConfig, OpsSchedulerPreview, OpsStateRecord, OpsTaskLease,
    ProjectOpsStateRecord,
};
use crate::project_lifecycle::{LifecycleManifestDto, LifecycleRunDto};
use crate::prompt_delivery::PromptDeliveryDto;
use crate::protocol::CommandError;
use crate::state_backup::BackupPreview;
use crate::terminal_nodes::{CallsignPanelInputTarget, DeleteSelectedNodesResult};
use crate::terminal_runtime::*;
use crate::usage::{UsageDashboard, UsageDashboardRequest};
use crate::Core;

fn typed_call<Request: DeserializeOwned, Response: Serialize>(
    command: &str,
    payload: Value,
    failure_code: &str,
    handler: impl FnOnce(Request) -> Result<Response>,
) -> std::result::Result<Value, CommandError> {
    // A caller with nothing to say may send no payload at all.
    let payload = if payload.is_null() {
        Value::Object(serde_json::Map::new())
    } else {
        payload
    };
    let request = serde_json::from_value::<Request>(payload).map_err(|error| {
        CommandError::new("invalid_request", format!("{command} request: {error}"))
    })?;
    let response =
        handler(request).map_err(|error| CommandError::new(failure_code, error.to_string()))?;
    serde_json::to_value(response).map_err(|error| CommandError::failed(error.into()))
}

macro_rules! typed_commands {
    ($( $name:literal => $handler:ident($request:ty) -> $response:ty $(, $code:literal)?; )*) => {
        impl Core {
            /// Runs `command`, or returns `None` when there is no such command.
            pub(crate) fn dispatch_typed(
                &self,
                command: &str,
                payload: Value,
            ) -> Option<std::result::Result<Value, CommandError>> {
                match command {
                    $( $name => Some(typed_call(
                        command,
                        payload,
                        [$($code,)? "command_failed"][0],
                        |request: $request| -> Result<$response> { self.$handler(request) },
                    )), )*
                    _ => None,
                }
            }
        }

        /// Name, request type and response type of each typed command, as TypeScript.
        #[cfg(test)]
        pub(crate) fn typed_command_signatures(
            config: &ts_rs::Config,
            visitor: &mut impl ts_rs::TypeVisitor,
        ) -> Vec<(&'static str, String, String)> {
            use ts_rs::TS;
            vec![$({
                visitor.visit::<$request>();
                <$request as TS>::visit_generics(visitor);
                visitor.visit::<$response>();
                <$response as TS>::visit_generics(visitor);
                ($name, <$request as TS>::name(config), <$response as TS>::name(config))
            },)*]
        }
    };
}

typed_commands! {
    "activity_clear" => activity_clear(NoRequest) -> DeletedCountDto;
    "activity_list" => activity_list(ActivityListRequest) -> Vec<ActivityEventDto>;
    "activity_mark_read" => activity_mark_read(ActivityMarkReadRequest) -> UpdatedCountDto;
    "adapter_detect" => adapter_detect(NoRequest) -> Vec<AdapterDto>;
    "adapter_list" => adapter_list(NoRequest) -> Vec<AdapterDto>;
    "adapter_probe" => adapter_probe(AdapterProbeRequest) -> AdapterProbeDto;
    "adapter_save" => adapter_save(AdapterSaveRequest) -> AdapterDto;
    "adapter_set_enabled" => adapter_set_enabled(AdapterSetEnabledRequest) -> AdapterDto;
    "adapter_update_execute" => adapter_update_execute(AdapterUpdateExecuteRequest) -> AdapterUpdateExecutionDto;
    "adapter_update_preview" => adapter_update_preview(NoRequest) -> AdapterUpdatePreviewDto;
    "adapter_verify" => adapter_verify(AdapterVerifyRequest) -> AdapterProbeDto;
    "agent_control_audit" => agent_control_audit(AgentControlAuditRequest) -> Vec<AgentControlAuditDto>;
    "agent_control_authorize" => agent_control_authorize(Req<AgentControlRequestDto>) -> AgentControlAuthorizationDto;
    "agent_control_result" => agent_control_result(Req<AgentControlResultRequest>) -> AgentControlResultDto;
    "agent_models_list" => agent_models_list(AgentModelsRequest) -> AgentModelCatalogDto;
    "agent_protocol_parse" => agent_protocol_parse(Req<AgentProtocolParseRequest>) -> AgentProtocolParseDto;
    "agent_structured_cancel" => agent_structured_cancel(AgentCancelRequest) -> AgentCancelDto;
    "agent_structured_kill" => agent_structured_kill(SessionKillRequest) -> ();
    "agent_structured_prompt" => agent_structured_prompt(SessionPromptSendRequest) -> ();
    "agent_structured_respond" => agent_structured_respond(AgentRespondRequest) -> ();
    "agent_structured_spawn" => agent_structured_spawn(Req<StructuredAgentSpawnRequest>) -> SessionDto;
    "agent_structured_terminal_attach" => agent_structured_terminal_attach(TerminalAttachRequest) -> SessionDto;
    "attachment_gc" => attachment_gc(NoRequest) -> AttachmentStorageStatus;
    "attachment_storage_status" => attachment_storage_status(NoRequest) -> AttachmentStorageStatus;
    "bento_layout" => bento_layout(Req<BentoLayoutRequest>) -> BentoLayoutResponse;
    "bot_delete" => bot_delete(BotDeleteRequest) -> BotDeleteDto;
    "bot_list" => bot_list(BotListRequest) -> Vec<BotProfileDto>;
    "bot_upsert" => bot_upsert(BotUpsertRequest) -> BotProfileDto;
    "browser_detect_local_preview_urls" => browser_detect_local_preview_urls(PreviewUrlsRequest) -> Vec<String>;
    "callsign_panel_input_resolve" => callsign_panel_input_resolve(CallsignPanelInputRequest) -> Option<CallsignPanelInputTarget>;
    "callsign_panel_input_route" => callsign_panel_input_route(CallsignPanelInputRequest) -> Option<CallsignPanelInputRouteDto>;
    "canvas_apply_patch" => canvas_apply_patch(CanvasApplyPatchRequest) -> CanvasDto;
    "canvas_arrange_grid" => canvas_arrange_grid(NodesRequest) -> NodesDto;
    "canvas_create_project" => canvas_create_project(CanvasCreateRequest) -> CanvasDto;
    "canvas_delete" => canvas_delete(CanvasIdRequest) -> bool;
    "canvas_delete_node" => canvas_delete_node(CanvasDeleteNodeRequest) -> CanvasDeleteNodeDto;
    "canvas_delete_selected" => canvas_delete_selected(CanvasDeleteSelectedRequest) -> DeleteSelectedNodesResult;
    "canvas_duplicate_node" => canvas_duplicate_node(CanvasDuplicateNodeRequest) -> CanvasDuplicateNodeDto;
    "canvas_get" => canvas_get(CanvasIdRequest) -> CanvasDto;
    "canvas_layout_get" => canvas_layout_get(CanvasIdRequest) -> Option<CanvasLayoutDto>;
    "canvas_layout_save" => canvas_layout_save(CanvasLayoutSaveRequest) -> CanvasLayoutDto;
    "canvas_list_project" => canvas_list_project(CanvasListProjectRequest) -> Vec<CanvasDto>;
    "canvas_rename" => canvas_rename(CanvasRenameRequest) -> CanvasDto;
    "canvas_reorder_project" => canvas_reorder_project(CanvasReorderRequest) -> CanvasReorderDto;
    "canvas_reset_project" => canvas_reset_project(ProjectIdRequest) -> CanvasDto;
    "canvas_select_node" => canvas_select_node(CanvasSelectNodeRequest) -> CanvasSelectionDto;
    "canvas_set_theme" => canvas_set_theme(CanvasSetThemeRequest) -> ();
    "canvas_swap_nodes" => canvas_swap_nodes(CanvasSwapNodesRequest) -> CanvasSwapNodesDto;
    "canvas_upsert_node" => canvas_upsert_node(CanvasUpsertNodeRequest) -> CanvasNodeDto;
    "coordination_board_ensure" => coordination_board_ensure(Req<CoordinationBoardEnsureRequest>) -> CoordinationBoardFilesDto;
    "coordination_board_events" => coordination_board_events(Req<CoordinationBoardEventsRequest>) -> CoordinationBoardEventsResponse;
    "coordination_board_sync" => coordination_board_sync(Req<CoordinationBoardSyncRequest>) -> CoordinationBoardFilesDto;
    "coordination_checklist_plan" => coordination_checklist_plan(Req<CoordinationChecklistPlanRequest>) -> CoordinationChecklistPlanResponse;
    "coordination_prompt_prepare" => coordination_prompt_prepare(CoordinationPromptRequest) -> CoordinationPromptDto;
    "core_handshake" => core_handshake(CoreHandshakeRequest) -> CoreHandshakeDto, "invalid_request";
    "core_status" => core_status(NoRequest) -> CoreStatusDto;
    "diagnostics_log_tail" => diagnostics_log_tail(NoRequest) -> Vec<String>;
    "diagnostics_log_write" => diagnostics_log_write(DiagnosticsLogWriteRequest) -> ();
    "git_diff" => git_diff(GitPathRequest) -> GitDiffDto;
    "git_status" => git_status(GitStatusRequest) -> GitStatusDto;
    "git_task_workspaces_cleanup" => git_task_workspaces_cleanup(Req<GitTaskWorkspacesCleanupRequest>) -> GitTaskWorkspacesCleanupResult;
    "git_worktree_create" => git_worktree_create(Req<GitWorktreeCreateRequest>) -> GitWorktreeCreateResult;
    "git_worktree_integrate" => git_worktree_integrate(Req<GitWorktreeIntegrateRequest>) -> GitWorktreeIntegrateResult;
    "git_worktree_remove" => git_worktree_remove(Req<GitWorktreeRemoveRequest>) -> GitWorktreeRemoveResult;
    "git_worktree_review" => git_worktree_review(Req<GitWorktreeReviewRequest>) -> GitWorktreeReviewResult;
    "intent_execute" => intent_execute(Req<IntentExecuteRequest>) -> IntentResultDto;
    "intent_parse" => intent_parse(Req<IntentParseRequest>) -> ParsedIntentDto;
    "ops_orchestration_resume" => ops_orchestration_resume(NoRequest) -> ();
    "ops_project_state_get" => ops_project_state_get(ProjectIdRequest) -> Option<ProjectOpsStateRecord>;
    "ops_project_state_save" => ops_project_state_save(ProjectOpsStateSaveRequest) -> ProjectOpsStateRecord;
    "ops_run_history" => ops_run_history(ProjectIdRequest) -> Vec<OpsRunSession>;
    "ops_scheduler_configure" => ops_scheduler_configure(OpsSchedulerConfigureRequest) -> OpsSchedulerConfig;
    "ops_scheduler_preview" => ops_scheduler_preview(OpsSchedulerPreviewRequest) -> OpsSchedulerPreview;
    "ops_scheduler_recover" => ops_scheduler_recover(OpsSchedulerRecoverRequest) -> OpsTaskLease;
    "ops_scheduler_status" => ops_scheduler_status(OpsSchedulerProjectRequest) -> Option<OpsSchedulerConfig>;
    "ops_state_get" => ops_state_get(CanvasIdRequest) -> Option<OpsStateRecord>;
    "ops_state_save" => ops_state_save(OpsStateSaveRequest) -> OpsStateRecord;
    "ops_verification_start" => ops_verification_start(OpsVerificationStartRequest) -> ();
    "ops_verification_stop" => ops_verification_stop(OpsVerificationStopRequest) -> ();
    "orchestrator_harness_prompt" => orchestrator_harness_prompt(OrchestratorHarnessRequest) -> String;
    "orchestrator_route" => orchestrator_route(Req<OrchestratorRouteRequest>) -> OrchestratorRouteResultDto;
    "orchestrator_tool_plan_intent" => orchestrator_tool_plan_intent(ToolPlanIntentRequest) -> Option<ParsedIntentDto>;
    "orchestrator_tool_plan_parse" => orchestrator_tool_plan_parse(ToolPlanParseRequest) -> Vec<Value>;
    "project_documents_commit_write" => project_documents_commit_write(Req<ProjectDocumentsWriteRequest>) -> ProjectDocumentsDto, "safety_denied";
    "project_documents_preview_write" => project_documents_preview_write(Req<ProjectDocumentsWriteRequest>) -> ProjectDocumentsWritePreviewDto, "invalid_request";
    "project_documents_read" => project_documents_read(ProjectPathRequest) -> ProjectDocumentsDto;
    "project_files_list" => project_files_list(ProjectPathRequest) -> ProjectFileCatalogDto;
    "project_get" => project_get(ProjectIdRequest) -> ProjectDto;
    "project_lifecycle_current" => project_lifecycle_current(ProjectLifecycleCurrentRequest) -> Option<LifecycleRunDto>;
    "project_lifecycle_inspect" => project_lifecycle_inspect(ProjectLifecycleRequest) -> LifecycleManifestDto;
    "project_lifecycle_logs" => project_lifecycle_logs(LifecycleRunIdRequest) -> ProjectLifecycleLogsDto;
    "project_lifecycle_runs" => project_lifecycle_runs(ProjectLifecycleRunsRequest) -> Vec<LifecycleRunDto>;
    "project_lifecycle_start" => project_lifecycle_start(ProjectLifecycleStartRequest) -> LifecycleRunDto;
    "project_lifecycle_stop" => project_lifecycle_stop(LifecycleRunIdRequest) -> ProjectLifecycleStopDto;
    "project_lifecycle_trust" => project_lifecycle_trust(ProjectLifecycleTrustRequest) -> ProjectLifecycleTrustDto;
    "project_list" => project_list(NoRequest) -> Vec<ProjectDto>;
    "project_open" => project_open(ProjectOpenRequest) -> ProjectDto;
    "project_relink" => project_relink(ProjectRelinkRequest) -> ProjectDto;
    "project_remove" => project_remove(ProjectRemoveRequest) -> ProjectRemoveDto;
    "project_update" => project_update(ProjectUpdateRequest) -> ProjectDto;
    "prompt_input_writes" => prompt_input_writes(PromptInputWritesRequest) -> PromptInputWritesDto;
    "pty_input_blocked_reason" => pty_input_blocked_reason(PtyInputBlockedRequest) -> PtyInputBlockedDto;
    "pty_kill" => pty_kill(SessionIdRequest) -> ();
    "pty_resize" => pty_resize(PtyResizeRequest) -> ();
    "pty_spawn" => pty_spawn(Req<SpawnSessionRequest>) -> SessionDto;
    "pty_write" => pty_write(PtyWriteRequest) -> ();
    "route_execute" => route_execute(Req<RouteRequest>) -> RouteExecuteDto, "safety_denied";
    "route_preview" => route_preview(Req<RouteRequest>) -> RoutePreviewDto, "invalid_request";
    "session_clear_transcripts" => session_clear_transcripts(NoRequest) -> usize;
    "session_event_append" => session_event_append(Req<SessionEventAppendRequest>) -> ActivityEventDto;
    "session_kill" => session_kill(SessionKillRequest) -> ();
    "session_list" => session_list(SessionListRequest) -> Vec<SessionHistoryItemDto>;
    "session_prompt_cancel" => session_prompt_cancel(PromptDeliveryIdRequest) -> PromptDeliveryDto;
    "session_prompt_edit" => session_prompt_edit(SessionPromptEditRequest) -> PromptDeliveryDto;
    "session_prompt_list" => session_prompt_list(SessionIdRequest) -> Vec<PromptDeliveryDto>;
    "session_prompt_retry" => session_prompt_retry(PromptDeliveryIdRequest) -> PromptDeliveryDto;
    "session_prompt_send" => session_prompt_send(SessionPromptSendRequest) -> SessionPromptSendDto;
    "session_prompt_submit" => session_prompt_submit(SessionPromptSubmitRequest) -> PromptDeliveryDto;
    "session_search" => session_search(SessionSearchRequest) -> Vec<SessionSearchResultDto>;
    "session_statuses" => session_statuses(SessionStatusesRequest) -> BTreeMap<String, SessionStatusDto>;
    "session_transcript" => session_transcript(SessionTranscriptRequest) -> SessionTranscriptDto;
    "session_transcript_page" => session_transcript_page(SessionTranscriptPageRequest) -> SessionTranscriptPageDto;
    "settings_export" => settings_export(NoRequest) -> SettingsDocument;
    "settings_import" => settings_import(SettingsDocument) -> ();
    "smoke_recover_interrupted_session" => smoke_recover_interrupted_session(NoRequest) -> SmokeRecoveryDto;
    "smoke_slow" => smoke_slow(SmokeSlowRequest) -> SmokeSlowDto;
    "state_backup_export" => state_backup_export(PathRequest) -> StateBackupDto;
    "state_bundle_export" => state_bundle_export(PathRequest) -> BackupPreview;
    "state_bundle_preview" => state_bundle_preview(PathRequest) -> BackupPreview;
    "state_bundle_restore" => state_bundle_restore(StateBundleRestoreRequest) -> BackupPreview;
    "state_bundle_status" => state_bundle_status(NoRequest) -> RestoreStatusDto;
    "system_diagnostics_run" => system_diagnostics_run(NoRequest) -> SystemDiagnosticsDto;
    "terminal_pending_prompt_clear" => terminal_pending_prompt_clear(TerminalPendingPromptRequest) -> TerminalPendingPromptDto;
    "terminal_search" => terminal_search(TerminalSearchRequest) -> TerminalSearchResult;
    "terminal_session_index" => terminal_session_index(TerminalSessionIndexRequest) -> TerminalSessionIndexDto;
    "terminal_session_mark_exited" => terminal_session_mark_exited(TerminalSessionExitedRequest) -> TerminalSessionExitedDto;
    "terminal_transcript_append" => terminal_transcript_append(TerminalTranscriptAppendRequest) -> TerminalTranscriptAppendDto;
    "terminal_transcripts_clear" => terminal_transcripts_clear(NodesRequest) -> TerminalTranscriptsClearDto;
    "terminal_viewport" => terminal_viewport(TerminalViewportRequest) -> TerminalFrame;
    "terminal_worktree_assign" => terminal_worktree_assign(TerminalWorktreeAssignRequest) -> TerminalWorktreeAssignDto;
    "updater_check" => updater_check(NoRequest) -> UpdaterStatusDto;
    "updater_download" => updater_download(NoRequest) -> UpdaterDownloadDto;
    "updater_platform" => updater_platform(NoRequest) -> UpdaterPlatformDto;
    "updater_recovery_error" => updater_recovery_error(NoRequest) -> Option<String>;
    "updater_status" => updater_status(NoRequest) -> UpdaterStatusDto;
    "usage_billing_override_set" => usage_billing_override_set(UsageBillingOverrideRequest) -> UsageBillingOverrideDto;
    "usage_clear" => usage_clear(NoRequest) -> UsageClearDto;
    "usage_dashboard" => usage_dashboard(UsageDashboardRequest) -> UsageDashboard;
}
