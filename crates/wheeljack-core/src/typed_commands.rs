//! Core commands with a typed request and response.
//!
//! One declaration in [`typed_commands!`] yields both the dispatch arm and the
//! TypeScript signature the WebView's `callCore` is checked against, so the two
//! cannot drift. Commands not declared here still go through the untyped `match`
//! in `Core::dispatch`; move them over one group at a time by giving the handler
//! a request type and a response type and adding a line below.

use anyhow::Result;
use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::Value;

use crate::dto::*;
use crate::ops_runtime::{OpsRunSession, OpsSchedulerConfig, OpsSchedulerPreview, OpsTaskLease};
use crate::protocol::CommandError;
use crate::terminal_runtime::{TerminalFrame, TerminalSearchResult};
use crate::Core;

fn typed_call<Request: DeserializeOwned, Response: Serialize>(
    command: &str,
    payload: Value,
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
    let response = handler(request).map_err(CommandError::failed)?;
    serde_json::to_value(response).map_err(|error| CommandError::failed(error.into()))
}

macro_rules! typed_commands {
    ($( $name:literal => $handler:ident($request:ty) -> $response:ty; )*) => {
        impl Core {
            /// Runs `command` when it is a typed command; otherwise hands the
            /// payload back for the untyped dispatcher.
            pub(crate) fn dispatch_typed(
                &self,
                command: &str,
                payload: Value,
            ) -> std::result::Result<std::result::Result<Value, CommandError>, Value> {
                match command {
                    $( $name => Ok(typed_call(command, payload, |request: $request| -> Result<$response> {
                        self.$handler(request)
                    })), )*
                    _ => Err(payload),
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
    "canvas_create_project" => canvas_create_project(CanvasCreateRequest) -> CanvasDto;
    "canvas_delete" => canvas_delete(CanvasIdRequest) -> bool;
    "canvas_get" => canvas_get(CanvasIdRequest) -> CanvasDto;
    "canvas_layout_get" => canvas_layout_get(CanvasIdRequest) -> Option<CanvasLayoutDto>;
    "canvas_layout_save" => canvas_layout_save(CanvasLayoutSaveRequest) -> CanvasLayoutDto;
    "canvas_list_project" => canvas_list_project(CanvasListProjectRequest) -> Vec<CanvasDto>;
    "canvas_rename" => canvas_rename(CanvasRenameRequest) -> CanvasDto;
    "canvas_reset_project" => canvas_reset_project(ProjectIdRequest) -> CanvasDto;
    "canvas_set_theme" => canvas_set_theme(CanvasSetThemeRequest) -> ();
    "canvas_upsert_node" => canvas_upsert_node(CanvasUpsertNodeRequest) -> CanvasNodeDto;
    "git_diff" => git_diff(GitPathRequest) -> GitDiffDto;
    "git_status" => git_status(GitStatusRequest) -> GitStatusDto;
    "ops_run_history" => ops_run_history(ProjectIdRequest) -> Vec<OpsRunSession>;
    "ops_scheduler_claim" => ops_scheduler_claim(OpsSchedulerClaimRequest) -> Option<OpsTaskLease>;
    "ops_scheduler_configure" => ops_scheduler_configure(OpsSchedulerConfigureRequest) -> OpsSchedulerConfig;
    "ops_scheduler_finish" => ops_scheduler_finish(OpsSchedulerFinishRequest) -> ();
    "ops_scheduler_heartbeat" => ops_scheduler_heartbeat(OpsSchedulerHeartbeatRequest) -> OpsTaskLease;
    "ops_scheduler_preview" => ops_scheduler_preview(OpsSchedulerPreviewRequest) -> OpsSchedulerPreview;
    "ops_scheduler_recover" => ops_scheduler_recover(OpsSchedulerRecoverRequest) -> OpsTaskLease;
    "ops_scheduler_status" => ops_scheduler_status(OpsSchedulerProjectRequest) -> Option<OpsSchedulerConfig>;
    "project_get" => project_get(ProjectIdRequest) -> ProjectDto;
    "project_list" => project_list(NoRequest) -> Vec<ProjectDto>;
    "project_open" => project_open(ProjectOpenRequest) -> ProjectDto;
    "project_relink" => project_relink(ProjectRelinkRequest) -> ProjectDto;
    "project_remove" => project_remove(ProjectRemoveRequest) -> ProjectRemoveDto;
    "project_update" => project_update(ProjectUpdateRequest) -> ProjectDto;
    "session_list" => session_list(SessionListRequest) -> Vec<SessionHistoryItemDto>;
    "session_search" => session_search(SessionSearchRequest) -> Vec<SessionSearchResultDto>;
    "session_transcript_page" => session_transcript_page(SessionTranscriptPageRequest) -> SessionTranscriptPageDto;
    "terminal_search" => terminal_search(TerminalSearchRequest) -> TerminalSearchResult;
    "terminal_viewport" => terminal_viewport(TerminalViewportRequest) -> TerminalFrame;
}
