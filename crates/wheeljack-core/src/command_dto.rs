//! Requests and responses that exist only as the payload of one core command.
//! Types with a life of their own stay in `dto.rs` or next to the code that owns
//! them. `typed_commands.rs` says which command uses which.

use std::collections::BTreeMap;
use std::path::PathBuf;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::adapter_updates::{AdapterUpdatePlan, AdapterUpdateResult, AdapterUpdateSkip};
use crate::dto::*;
use crate::prompt_delivery::PromptDeliveryPayload;
use crate::startup_recovery::StartupRecoveryState;
use crate::terminal_nodes::CallsignPanelInputTarget;
use crate::terminal_runtime::{
    AgentChatMessageDto, AgentProtocolEventDto, StructuredTerminationReason,
};

/// A request sent as `{ "req": ... }`. The bare request is accepted too.
#[derive(Debug)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub(crate) struct Req<T> {
    pub(crate) req: T,
}

impl<'de, T: DeserializeOwned> Deserialize<'de> for Req<T> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        unwrapped(deserializer, "req").map(|req| Req { req })
    }
}

/// The value under `key`, or the whole payload when it has no such key.
fn unwrapped<'de, T: DeserializeOwned, D: Deserializer<'de>>(
    deserializer: D,
    key: &str,
) -> Result<T, D::Error> {
    let mut payload = Value::deserialize(deserializer)?;
    let value = match payload.get_mut(key) {
        Some(value) => value.take(),
        None => payload,
    };
    serde_json::from_value(value).map_err(serde::de::Error::custom)
}

/// Every setting by key, as exported and imported. `settings.rs` checks each value.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(transparent)]
pub(crate) struct SettingsDocument(
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))] pub(crate) Value,
);

/// Text, or raw bytes, for a terminal's input.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(untagged)]
pub(crate) enum PtyWriteData {
    Text(String),
    Bytes(Vec<u8>),
}

/// Defaults to version 1, which predates negotiation.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CoreHandshakeRequest {
    pub(crate) supported_versions: Option<Vec<u64>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CoreHandshakeDto {
    pub(crate) protocol_version: u64,
    pub(crate) capabilities: Vec<&'static str>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SystemDiagnosticsDto {
    pub(crate) ok: bool,
    pub(crate) checked_at: String,
    pub(crate) core: SystemDiagnosticsCoreDto,
    pub(crate) database: SystemDiagnosticsDatabaseDto,
    pub(crate) directories: Vec<SystemDiagnosticsDirectoryDto>,
    pub(crate) runtime: SystemDiagnosticsRuntimeDto,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SystemDiagnosticsCoreDto {
    pub(crate) version: String,
    pub(crate) platform: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SystemDiagnosticsDatabaseDto {
    pub(crate) ok: bool,
    pub(crate) quick_check: String,
    pub(crate) schema_version: i64,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SystemDiagnosticsDirectoryDto {
    pub(crate) name: &'static str,
    pub(crate) ok: bool,
    pub(crate) path: PathBuf,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SystemDiagnosticsRuntimeDto {
    pub(crate) running_sessions: i64,
    pub(crate) unresolved_prompt_deliveries: i64,
    pub(crate) active_lifecycle_runs: i64,
    pub(crate) structured_processes: usize,
    pub(crate) pty_processes: usize,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CoreStatusDto {
    pub(crate) platform: String,
    pub(crate) version: String,
    pub(crate) app_data_dir: PathBuf,
    pub(crate) cache_dir: PathBuf,
    pub(crate) update_dir: PathBuf,
    pub(crate) test_mode: bool,
    pub(crate) migrated: bool,
    pub(crate) recovered_sessions: usize,
    pub(crate) startup_recovery: StartupRecoveryState,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct AdapterProbeRequest {
    pub(crate) adapter_id: String,
    pub(crate) args: Option<Vec<String>>,
    #[serde(flatten)]
    pub(crate) launch: AdapterLaunchConfig,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct AdapterVerifyRequest {
    pub(crate) adapter_id: String,
    pub(crate) cwd: Option<String>,
    pub(crate) args: Option<Vec<String>>,
    #[serde(flatten)]
    pub(crate) launch: AdapterLaunchConfig,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AdapterUpdatePreviewDto {
    pub(crate) confirmation_token: Option<String>,
    pub(crate) requires_confirmation: bool,
    pub(crate) updates: Vec<AdapterUpdatePlan>,
    pub(crate) skipped: Vec<AdapterUpdateSkip>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AdapterUpdateExecuteRequest {
    pub(crate) confirmation_token: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AdapterUpdateExecutionDto {
    pub(crate) results: Vec<AdapterUpdateResult>,
}

/// Sent as `{ "manifest": ... }`. The bare manifest is accepted too.
#[derive(Debug, Clone)]
#[cfg_attr(test, derive(ts_rs::TS))]
pub(crate) struct AdapterSaveRequest {
    pub(crate) manifest: AdapterDto,
}

impl<'de> Deserialize<'de> for AdapterSaveRequest {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        unwrapped(deserializer, "manifest").map(|manifest| AdapterSaveRequest { manifest })
    }
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AdapterSetEnabledRequest {
    pub(crate) adapter_id: String,
    pub(crate) enabled: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasApplyPatchRequest {
    pub(crate) canvas_id: String,
    pub(crate) patch: CanvasPatchDto,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasReorderRequest {
    pub(crate) canvas_id: String,
    pub(crate) direction: i64,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasReorderDto {
    pub(crate) moved: bool,
    pub(crate) canvas_id: String,
    pub(crate) grid_x: i64,
    pub(crate) grid_y: i64,
    pub(crate) swapped_canvas_id: Option<String>,
    pub(crate) canvases: Vec<CanvasDto>,
}

/// A saved canvas, or loose nodes when there is no `canvasId`.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct NodesRequest {
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct NodesDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CanvasDeleteNodeRequest {
    pub(crate) node_id: String,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
    pub(crate) edges: Option<Vec<CanvasEdgeDto>>,
    pub(crate) selected_node_ids: Option<Vec<String>>,
    pub(crate) focused_node_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasDeleteNodeDto {
    pub(crate) removed_node: Option<CanvasNodeDto>,
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) edges: Vec<CanvasEdgeDto>,
    pub(crate) selected_node_ids: Vec<String>,
    pub(crate) focused_node_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CanvasDeleteSelectedRequest {
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
    pub(crate) edges: Option<Vec<CanvasEdgeDto>>,
    pub(crate) selected_node_ids: Option<Vec<String>>,
    pub(crate) focused_node_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CanvasSelectNodeRequest {
    pub(crate) node_id: Option<String>,
    pub(crate) additive: Option<bool>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) selected_node_ids: Option<Vec<String>>,
    pub(crate) focused_node_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasSelectionDto {
    pub(crate) changed: bool,
    pub(crate) selected_node_ids: Vec<String>,
    pub(crate) focused_node_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CanvasSwapNodesRequest {
    pub(crate) source_node_id: String,
    pub(crate) target_node_id: String,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasSwapNodesDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) swapped: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CanvasDuplicateNodeRequest {
    pub(crate) node_id: String,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CanvasDuplicateNodeDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) duplicate: Option<CanvasNodeDto>,
    pub(crate) focused_node_id: Option<String>,
    pub(crate) selected_node_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CallsignPanelInputRequest {
    pub(crate) transcript: String,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
    pub(crate) workspaces: Option<Vec<CanvasDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CallsignPanelInputRouteDto {
    pub(crate) target: CallsignPanelInputTarget,
    pub(crate) pending_prompt_id: String,
    pub(crate) routed_node: Option<CanvasNodeDto>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
    pub(crate) workspaces: Option<Vec<CanvasDto>>,
    pub(crate) focused_node_id: Option<String>,
    pub(crate) selected_node_ids: Vec<String>,
    pub(crate) callsign_panel_input_handoff: Option<CallsignPanelInputHandoffDto>,
    pub(crate) status: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CallsignPanelInputHandoffDto {
    pub(crate) id: String,
    pub(crate) from_node_id: Option<String>,
    pub(crate) to_node_id: String,
    pub(crate) to_node_title: String,
    pub(crate) input: String,
    pub(crate) created_at: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct BotListRequest {
    pub(crate) project_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct BotDeleteRequest {
    pub(crate) bot_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct BotDeleteDto {
    pub(crate) deleted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectPathRequest {
    pub(crate) project_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct OpsStateSaveRequest {
    pub(crate) canvas_id: String,
    pub(crate) project_id: String,
    #[cfg_attr(test, ts(type = "object"))]
    pub(crate) state: Value,
    pub(crate) expected_revision: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ProjectOpsStateSaveRequest {
    pub(crate) project_id: String,
    #[cfg_attr(test, ts(type = "object"))]
    pub(crate) state: Value,
    pub(crate) expected_revision: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct CoordinationPromptRequest {
    pub(crate) canvas_id: String,
    pub(crate) node_id: String,
    pub(crate) prompt: String,
    pub(crate) workspace_path: Option<String>,
    pub(crate) handoff: Option<String>,
    pub(crate) task_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct CoordinationPromptDto {
    pub(crate) prompt: String,
    pub(crate) wrapped: bool,
    pub(crate) board: Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) ensure_request: Option<CoordinationBoardEnsureRequest>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentControlResultDto {
    pub(crate) request_id: String,
    pub(crate) success: bool,
    pub(crate) message: String,
    pub(crate) target_node_id: Option<String>,
    pub(crate) child_node_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct AgentControlAuditRequest {
    pub(crate) canvas_id: String,
    pub(crate) limit: Option<usize>,
}

/// Written for the adapter of a canvas node, or for `adapterId` itself.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct PromptInputWritesRequest {
    pub(crate) prompt: String,
    pub(crate) canvas_id: Option<String>,
    pub(crate) node_id: Option<String>,
    pub(crate) adapter_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PromptInputWritesDto {
    pub(crate) strategy: &'static str,
    pub(crate) writes: Vec<PromptInputWriteDto>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PromptInputWriteDto {
    pub(crate) data: String,
    pub(crate) delay_before_ms: u64,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct SessionPromptSendRequest {
    pub(crate) session_id: String,
    pub(crate) prompt: Option<String>,
    pub(crate) history_text: Option<String>,
    pub(crate) image_paths: Option<Vec<String>>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) node_id: Option<String>,
    pub(crate) workspace_path: Option<String>,
    pub(crate) task_id: Option<String>,
    pub(crate) adapter_id: Option<String>,
    pub(crate) terminal_text: Option<String>,
    pub(crate) provider: Option<String>,
    pub(crate) model: Option<String>,
    pub(crate) thinking: Option<String>,
    pub(crate) approval_policy: Option<String>,
    pub(crate) sandbox: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionPromptSendDto {
    pub(crate) transport: &'static str,
    pub(crate) strategy: String,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct SessionPromptSubmitRequest {
    pub(crate) session_id: String,
    pub(crate) client_prompt_id: String,
    pub(crate) mode: Option<String>,
    pub(crate) prompt: Option<String>,
    pub(crate) history_text: Option<String>,
    pub(crate) image_paths: Option<Vec<String>>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) node_id: Option<String>,
    pub(crate) workspace_path: Option<String>,
    pub(crate) task_id: Option<String>,
    pub(crate) standing_role_applied: Option<bool>,
    pub(crate) provider: Option<String>,
    pub(crate) model: Option<String>,
    pub(crate) thinking: Option<String>,
    pub(crate) approval_policy: Option<String>,
    pub(crate) sandbox: Option<String>,
}

/// Either a whole `payload`, or the fields to rebuild one for `sessionId`.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct SessionPromptEditRequest {
    pub(crate) delivery_id: String,
    pub(crate) payload: Option<PromptDeliveryPayload>,
    pub(crate) session_id: Option<String>,
    pub(crate) prompt: Option<String>,
    pub(crate) history_text: Option<String>,
    pub(crate) image_paths: Option<Vec<String>>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) node_id: Option<String>,
    pub(crate) workspace_path: Option<String>,
    pub(crate) task_id: Option<String>,
    pub(crate) standing_role_applied: Option<bool>,
    pub(crate) provider: Option<String>,
    pub(crate) model: Option<String>,
    pub(crate) thinking: Option<String>,
    pub(crate) approval_policy: Option<String>,
    pub(crate) sandbox: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PromptDeliveryIdRequest {
    pub(crate) delivery_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionIdRequest {
    pub(crate) session_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectLifecycleRequest {
    pub(crate) project_id: String,
    pub(crate) project_path: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectLifecycleTrustRequest {
    pub(crate) project_id: String,
    pub(crate) project_path: String,
    pub(crate) hash: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectLifecycleTrustDto {
    pub(crate) trusted: bool,
    pub(crate) hash: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ProjectLifecycleStartRequest {
    pub(crate) project_id: String,
    pub(crate) project_path: String,
    pub(crate) kind: String,
    pub(crate) task_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct LifecycleRunIdRequest {
    pub(crate) run_id: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectLifecycleStopDto {
    pub(crate) stopping: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ProjectLifecycleRunsRequest {
    pub(crate) project_id: String,
    pub(crate) limit: Option<usize>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ProjectLifecycleCurrentRequest {
    pub(crate) project_id: String,
    pub(crate) run_id: Option<String>,
    pub(crate) kind: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ProjectLifecycleLogsDto {
    pub(crate) run_id: String,
    pub(crate) text: String,
}

/// The adapter of a canvas node, or `adapterId` itself.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct PtyInputBlockedRequest {
    pub(crate) canvas_id: Option<String>,
    pub(crate) node_id: Option<String>,
    pub(crate) adapter_id: Option<String>,
    pub(crate) terminal_text: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PtyInputBlockedDto {
    pub(crate) blocked: bool,
    pub(crate) reason: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct AgentModelsRequest {
    pub(crate) adapter_id: String,
    pub(crate) cwd: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentModelCatalogDto {
    pub(crate) models: Vec<AgentModelDto>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentModelDto {
    pub(crate) id: String,
    pub(crate) label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) provider: Option<String>,
    pub(crate) efforts: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(crate) default_effort: Option<String>,
    pub(crate) is_default: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct AgentRespondRequest {
    pub(crate) session_id: String,
    pub(crate) response: Option<String>,
    pub(crate) approved: Option<bool>,
    pub(crate) interaction_state: Option<String>,
    pub(crate) interaction_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct AgentCancelRequest {
    pub(crate) session_id: String,
    /// A question or approval the cancellation also closes.
    pub(crate) interaction_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentCancelDto {
    pub(crate) accepted: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct SessionKillRequest {
    pub(crate) session_id: String,
    pub(crate) termination_reason: Option<StructuredTerminationReason>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct TerminalAttachRequest {
    pub(crate) session_id: String,
    pub(crate) rows: Option<u16>,
    pub(crate) cols: Option<u16>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct AgentProtocolParseDto {
    pub(crate) events: Vec<AgentProtocolEventDto>,
    pub(crate) messages: Vec<AgentChatMessageDto>,
    pub(crate) controls: Vec<String>,
    pub(crate) active: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct PreviewUrlsRequest {
    pub(crate) text: Option<String>,
    pub(crate) chunks: Option<Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct OrchestratorHarnessRequest {
    pub(crate) request_id: Option<String>,
    pub(crate) user_request: Option<String>,
    pub(crate) workspace_name: Option<String>,
    pub(crate) workspace_path: Option<String>,
    pub(crate) nodes: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ToolPlanParseRequest {
    pub(crate) text: Option<String>,
    pub(crate) request_id: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ToolPlanIntentRequest {
    pub(crate) plan: Option<Value>,
    pub(crate) transcript: Option<String>,
    pub(crate) source: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct PtyWriteRequest {
    pub(crate) session_id: String,
    pub(crate) data: Option<PtyWriteData>,
    pub(crate) data_base64: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PtyResizeRequest {
    pub(crate) session_id: String,
    pub(crate) cols: u16,
    pub(crate) rows: u16,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionStatusesRequest {
    pub(crate) session_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SessionStatusDto {
    pub(crate) status: String,
    pub(crate) exit_code: Option<i32>,
    pub(crate) started_at: Option<String>,
    pub(crate) ended_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct SessionTranscriptRequest {
    pub(crate) session_id: String,
    pub(crate) visible: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct ActivityEventDto {
    pub(crate) id: i64,
    pub(crate) session_id: String,
    pub(crate) seq: i64,
    pub(crate) kind: String,
    pub(crate) status: String,
    pub(crate) message: String,
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))]
    pub(crate) payload: Value,
    pub(crate) is_read: bool,
    pub(crate) created_at: String,
    pub(crate) node_id: String,
    pub(crate) node_title: String,
    pub(crate) adapter_id: String,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ActivityListRequest {
    pub(crate) limit: Option<u64>,
    pub(crate) unread_only: Option<bool>,
}

/// One event, or `all` of them.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct ActivityMarkReadRequest {
    pub(crate) event_id: Option<i64>,
    pub(crate) all: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct UpdatedCountDto {
    pub(crate) updated: usize,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct DeletedCountDto {
    pub(crate) deleted: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct TerminalSessionIndexRequest {
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
    pub(crate) query: Option<String>,
    pub(crate) include_transcripts: Option<bool>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalSessionIndexDto {
    pub(crate) sessions: Vec<TerminalIndexSessionDto>,
    pub(crate) transcript_by_id: BTreeMap<String, String>,
    pub(crate) search_text_by_id: BTreeMap<String, String>,
    pub(crate) search_text: Vec<String>,
    pub(crate) search_results: Vec<TerminalIndexMatchDto>,
    pub(crate) matches: Vec<TerminalIndexMatchDto>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalIndexSessionDto {
    pub(crate) id: String,
    pub(crate) node_id: String,
    pub(crate) node_title: String,
    pub(crate) adapter_id: Option<String>,
    pub(crate) cwd: Option<String>,
    pub(crate) status: Option<String>,
    pub(crate) started_at: String,
    pub(crate) ended_at: Option<String>,
    pub(crate) chunk_count: i64,
    pub(crate) transcript_preview: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalIndexMatchDto {
    pub(crate) session_id: String,
    pub(crate) node_id: String,
    pub(crate) node_title: String,
    pub(crate) adapter_id: Option<String>,
    pub(crate) cwd: Option<String>,
    pub(crate) status: Option<String>,
    pub(crate) started_at: String,
    pub(crate) snippet: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalTranscriptsClearDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) terminal_ids: Vec<String>,
    pub(crate) cleared_chunks: usize,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct TerminalSessionExitedRequest {
    pub(crate) session_id: String,
    pub(crate) marker: Option<String>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalSessionExitedDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) matched_node: Option<CanvasNodeDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct TerminalPendingPromptRequest {
    pub(crate) node_id: String,
    pub(crate) pending_prompt_id: Option<String>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalPendingPromptDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) cleared_node: Option<CanvasNodeDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct TerminalTranscriptAppendRequest {
    pub(crate) node_id: String,
    pub(crate) marker: String,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalTranscriptAppendDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) updated_node: Option<CanvasNodeDto>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct TerminalWorktreeAssignRequest {
    pub(crate) cwd: String,
    pub(crate) node_ids: Option<Vec<String>>,
    pub(crate) canvas_id: Option<String>,
    pub(crate) nodes: Option<Vec<CanvasNodeDto>>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct TerminalWorktreeAssignDto {
    pub(crate) nodes: Vec<CanvasNodeDto>,
    pub(crate) assigned_ids: Vec<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageBillingOverrideRequest {
    pub(crate) adapter_id: String,
    pub(crate) provider_id: String,
    pub(crate) billing_kind: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageBillingOverrideDto {
    pub(crate) adapter_id: String,
    pub(crate) provider_id: String,
    pub(crate) billing_kind: &'static str,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct UsageClearDto {
    pub(crate) deleted_records: usize,
}

/// A file the person chose in a save or open dialog.
#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct PathRequest {
    pub(crate) path: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct StateBackupDto {
    pub(crate) path: PathBuf,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct StateBundleRestoreRequest {
    pub(crate) path: String,
    pub(crate) fingerprint: String,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct RestoreStatusDto {
    pub(crate) pending: bool,
    pub(crate) error: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, ts(optional_fields = nullable))]
pub(crate) struct SmokeSlowRequest {
    pub(crate) delay_ms: Option<u64>,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SmokeSlowDto {
    pub(crate) delay_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS))]
#[serde(rename_all = "camelCase")]
pub(crate) struct SmokeRecoveryDto {
    pub(crate) recovered_sessions: usize,
    pub(crate) session_id: String,
    pub(crate) node_id: String,
    pub(crate) session_status: String,
    pub(crate) node_status: String,
    pub(crate) transcript_text: String,
}
