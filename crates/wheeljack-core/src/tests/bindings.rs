//! Generates the WebView's TypeScript wire types from the Rust types that cross
//! the core boundary, and fails when the checked-in file is stale.
//!
//! The shell used to mirror these by hand in `types.ts`, so a renamed field
//! compiled on both sides and failed at runtime. Regenerate with:
//!
//! ```sh
//! WHEELJACK_UPDATE_BINDINGS=1 cargo test -p wheeljack-core typescript_bindings
//! ```

use std::collections::BTreeMap;
use std::path::PathBuf;

use ts_rs::{Config, TypeVisitor, TS};

const UPDATE_ENV: &str = "WHEELJACK_UPDATE_BINDINGS";

struct Collector {
    config: Config,
    /// TypeScript name -> declaration. Sorted, so output is stable.
    declarations: BTreeMap<String, String>,
}

impl TypeVisitor for Collector {
    fn visit<T: TS + 'static + ?Sized>(&mut self) {
        // Primitives and containers have no declaration of their own.
        if T::output_path().is_none() {
            return;
        }
        let name = T::ident(&self.config);
        let docs = T::docs().unwrap_or_default();
        let declaration = format!("{docs}export {}", T::decl(&self.config));
        if let Some(existing) = self.declarations.get(&name) {
            // serde_json's `Value` and ts-rs's stand-in for it share one declaration.
            assert!(
                *existing == declaration,
                "two Rust types would both be exported to TypeScript as `{name}`"
            );
            return;
        }
        self.declarations.insert(name, declaration);
        T::visit_dependencies(self);
    }
}

macro_rules! collect {
    ($collector:expr, [$($ty:ty,)*]) => {
        $($collector.visit::<$ty>();)*
    };
}

fn bindings_config() -> Config {
    // JSON numbers are doubles; the shell reads 64-bit counters as `number`.
    Config::new().with_large_int("number")
}

fn render() -> String {
    let mut collector = Collector {
        config: bindings_config(),
        declarations: BTreeMap::new(),
    };
    collect!(
        collector,
        [
            crate::dto::ProjectDto,
            crate::dto::BotLaunchDto,
            crate::dto::BotProfileDto,
            crate::dto::BotProfileInput,
            crate::dto::BotUpsertRequest,
            crate::dto::ProjectFileCatalogDto,
            crate::dto::KanbanColumnDto,
            crate::dto::KanbanCardDto,
            crate::dto::KanbanBoardDto,
            crate::dto::ProjectDocumentDto,
            crate::dto::ProjectDocumentsDto,
            crate::dto::ProjectDocumentWriteDto,
            crate::dto::ProjectDocumentsWriteRequest,
            crate::dto::ProjectDocumentsWritePreviewDto,
            crate::dto::CameraDto,
            crate::dto::CanvasCameraStore,
            crate::dto::CanvasNodeDto,
            crate::dto::CanvasEdgeDto,
            crate::dto::CanvasDto,
            crate::dto::CanvasPatchDto,
            crate::dto::CanvasSplitAxisDto,
            crate::dto::CanvasLayoutModeDto,
            crate::dto::CanvasSplitNodeDto,
            crate::dto::CanvasLayoutDocumentDto,
            crate::dto::CanvasLayoutDto,
            crate::dto::CoordinationChecklistPlanRequest,
            crate::dto::CoordinationChecklistPlanResponse,
            crate::dto::IntentParseRequest,
            crate::dto::ParsedIntentDto,
            crate::dto::IntentExecuteRequest,
            crate::dto::IntentResultDto,
            crate::dto::OrchestratorAssignmentDto,
            crate::dto::OrchestratorRouteRequest,
            crate::dto::OrchestratorRouteDto,
            crate::dto::OrchestratorRouteResultDto,
            crate::dto::RouteRequest,
            crate::dto::RouteTargetPreviewDto,
            crate::dto::RouteTargetResultDto,
            crate::dto::RoutePreviewDto,
            crate::dto::RouteExecuteDto,
            crate::dto::SessionEventAppendRequest,
            crate::dto::AdapterDto,
            crate::dto::AdapterLaunchConfig,
            crate::dto::AdapterProbeDto,
            crate::dto::SessionHistoryItemDto,
            crate::dto::SessionTranscriptDto,
            crate::dto::SessionTranscriptPageDto,
            crate::dto::SessionSearchResultDto,
            crate::dto::GitStatusDto,
            crate::dto::GitDiffDto,
            crate::dto::GitWorktreeDto,
            crate::dto::UpdaterPlatformDto,
            crate::dto::UpdateInfoDto,
            crate::dto::UpdaterStatusDto,
            crate::dto::UpdaterDownloadDto,
            crate::dto::GithubRelease,
            crate::dto::GithubReleaseAsset,
            crate::dto::GitWorktreeCreateRequest,
            crate::dto::GitWorktreeCreateResult,
            crate::dto::GitWorktreeReviewRequest,
            crate::dto::GitWorktreeReviewResult,
            crate::dto::GitWorktreeIntegrateRequest,
            crate::dto::GitWorktreeIntegrateResult,
            crate::dto::GitWorktreeRemoveRequest,
            crate::dto::GitWorktreeRemoveResult,
            crate::dto::GitTaskWorkspacesCleanupRequest,
            crate::dto::GitTaskWorkspacePreservedDto,
            crate::dto::GitTaskWorkspacesCleanupResult,
            crate::dto::CoordinationBoardEnsureRequest,
            crate::dto::CoordinationAgentEventDto,
            crate::dto::CoordinationBoardFilesDto,
            crate::dto::CoordinationTaskDto,
            crate::dto::CoordinationBoardSyncRequest,
            crate::dto::CoordinationBoardEventsRequest,
            crate::dto::CoordinationRunStepDto,
            crate::dto::CoordinationRunProgressDto,
            crate::dto::CoordinationBoardEventDto,
            crate::dto::CoordinationBoardEventsResponse,
            crate::dto::AgentAutonomyPolicyDto,
            crate::dto::AgentControlRequestDto,
            crate::dto::AgentControlAuthorizationDto,
            crate::dto::AgentControlResultRequest,
            crate::dto::AgentControlAuditDto,
            crate::protocol::CoreRequest,
            crate::terminal_runtime::StructuredTerminationReason,
            crate::terminal_runtime::StructuredDriverCapabilities,
            crate::terminal_runtime::AgentResumeCursor,
            crate::terminal_runtime::SpawnSessionRequest,
            crate::terminal_runtime::SessionDto,
            crate::terminal_runtime::StructuredAgentSpawnRequest,
            crate::terminal_runtime::StructuredAgentLineEvent,
            crate::terminal_runtime::StructuredAgentExitEvent,
            crate::terminal_runtime::StructuredAgentProtocolUpdateEvent,
            crate::terminal_runtime::AgentProtocolParseRequest,
            crate::terminal_runtime::AgentProtocolEventDto,
            crate::terminal_runtime::AgentChatMessageDto,
            crate::terminal_runtime::AgentInteractionChoiceDto,
            crate::terminal_runtime::AgentChatImageDto,
            crate::terminal_runtime::BentoLayoutRequest,
            crate::terminal_runtime::BentoLayoutNode,
            crate::terminal_runtime::BentoViewport,
            crate::terminal_runtime::BentoLayoutResponse,
            crate::terminal_runtime::BentoPlacementDto,
            crate::terminal_runtime::TerminalFrame,
            crate::terminal_runtime::TerminalSearchMatch,
            crate::terminal_runtime::TerminalSearchResult,
            crate::terminal_runtime::TerminalFrameMetrics,
            crate::terminal_runtime::TerminalCursor,
            crate::terminal_runtime::TerminalRow,
            crate::terminal_runtime::TerminalRun,
            crate::terminal_runtime::TerminalStyle,
            crate::adapter_updates::AdapterUpdatePlan,
            crate::adapter_updates::AdapterUpdateSkip,
            crate::adapter_updates::AdapterUpdateCatalog,
            crate::adapter_updates::AdapterUpdateResult,
            crate::project_lifecycle::LifecycleManifest,
            crate::project_lifecycle::LifecycleTask,
            crate::project_lifecycle::LifecycleManifestDto,
            crate::project_lifecycle::LifecycleRunDto,
            crate::prompt_delivery::PromptDeliveryPayload,
            crate::prompt_delivery::PromptDeliveryDto,
            crate::prompt_delivery::SubmitPromptDeliveryRequest,
            crate::startup_recovery::StartupRecoveryState,
            crate::usage::UsageAmounts,
            crate::usage::UsageBreakdown,
            crate::usage::UsageDailyPoint,
            crate::usage::UsageSessionRow,
            crate::usage::UsagePendingProfile,
            crate::usage::UsageCoverage,
            crate::usage::UsageFilterOption,
            crate::usage::UsageFilterOptions,
            crate::usage::UsageDashboard,
            crate::ops_runtime::OpsStateRecord,
            crate::ops_runtime::ProjectOpsStateRecord,
            crate::ops_runtime::OpsSchedulerConfig,
            crate::ops_runtime::OpsTaskLease,
            crate::state_backup::BackupPreview,
            crate::attachment_storage::AttachmentStorageStatus,
            crate::protocol::CoreResponse,
            crate::protocol::ResponseError,
            crate::usage::UsageDashboardRequest,
        ]
    );
    let typed = crate::typed_commands::typed_command_signatures(&bindings_config(), &mut collector);

    let mut output = String::from(
        "// Generated from the Rust wire types by crates/wheeljack-core/src/tests/bindings.rs.\n\
         // Do not edit. Regenerate with:\n\
         //   WHEELJACK_UPDATE_BINDINGS=1 cargo test -p wheeljack-core typescript_bindings\n",
    );
    output.push_str(
        "\n/** Every core command with its request and response (`typed_commands.rs`). */\n\
         export type CoreCommands = {\n",
    );
    for (name, request, response) in &typed {
        output.push_str(&format!(
            "  {name}: {{ request: {request}, response: {response} }},\n"
        ));
    }
    output.push_str("};\n");
    for declaration in collector.declarations.values() {
        output.push('\n');
        output.push_str(declaration.trim_end());
        output.push('\n');
    }
    output
}

fn bindings_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../apps/desktop/src/generated/core.ts")
}

#[test]
fn typescript_bindings_match_the_rust_wire_types() {
    let generated = render().replace("\r\n", "\n");
    let path = bindings_path();
    if std::env::var_os(UPDATE_ENV).is_some() {
        std::fs::create_dir_all(path.parent().expect("bindings directory"))
            .expect("create bindings directory");
        std::fs::write(&path, &generated).expect("write bindings");
        return;
    }
    // A Windows checkout may hand the file back with CRLF line endings.
    let committed = std::fs::read_to_string(&path)
        .unwrap_or_default()
        .replace("\r\n", "\n");
    assert!(
        committed == generated,
        "apps/desktop/src/generated/core.ts is out of date with the Rust wire types.\n\
         Regenerate it with: {UPDATE_ENV}=1 cargo test -p wheeljack-core typescript_bindings"
    );
}
