import { Channel, invoke } from "@tauri-apps/api/core";
import type { AgentChatMessageDto, AgentProtocolParseDto, CoreCommands, ProjectDocumentsDto, SessionDto } from "./generated/core";
import { publishCoreEvent } from "./state/coreEvents";
import type {
  AgentControlAudit,
  AgentControlAuthorization,
  AgentImageAttachment,
  AgentModelCatalog,
  AgentMessage,
  BotProfile,
  CoreConnection,
  CoreEventEnvelope,
  JsonObject,
  LifecycleRun,
  ProjectDocuments,
  ProjectDocumentWritePreview,
  ProjectOpsStateRecord,
  PromptDelivery,
  Session,
  SessionHistoryItem,
} from "./types";

interface CoreResponse<T> {
  ok: boolean;
  payload?: T;
  error?: { code: string; message: string };
}

export class CoreCommandError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

let requestSequence = 0;

export async function connectCore(
  onEvent: (event: CoreEventEnvelope) => void,
): Promise<CoreConnection> {
  const events = new Channel<CoreEventEnvelope>();
  events.onmessage = (event) => {
    publishCoreEvent(event);
    onEvent(event);
  };
  const connection = await invoke<CoreConnection>("core_connect", { events });
  const handshake = await callCore("core_handshake", { supportedVersions: [2, 1] });
  return { ...connection, ...handshake };
}

/** Rejects a narrowed response that the wire response could not be. */
type Refines<N extends { [K in keyof N]: K extends keyof CoreCommands ? CoreCommands[K]["response"] : never }> = N;

/**
 * Responses the shell reads more narrowly than the core declares them, such as a
 * string the core restricts to a few values. The core remains the authority: every
 * type here must be one its wire type allows.
 */
type NarrowedResponses = Refines<{
  agent_control_audit: AgentControlAudit[];
  agent_control_authorize: AgentControlAuthorization;
  agent_models_list: AgentModelCatalog;
  agent_protocol_parse: Omit<AgentProtocolParseDto, "messages"> & { messages: Array<AgentMessage & AgentChatMessageDto> };
  agent_structured_spawn: Session & SessionDto;
  agent_structured_terminal_attach: Session & SessionDto;
  bot_list: BotProfile[];
  bot_upsert: BotProfile;
  ops_project_state_get: ProjectOpsStateRecord | null;
  ops_project_state_save: ProjectOpsStateRecord;
  project_documents_commit_write: ProjectDocumentsDto & ProjectDocuments;
  project_documents_preview_write: ProjectDocumentWritePreview;
  project_documents_read: ProjectDocumentsDto & ProjectDocuments;
  project_lifecycle_current: LifecycleRun | null;
  project_lifecycle_runs: LifecycleRun[];
  project_lifecycle_start: LifecycleRun;
  pty_spawn: Session & SessionDto;
  session_list: SessionHistoryItem[];
  session_prompt_cancel: PromptDelivery;
  session_prompt_edit: PromptDelivery;
  session_prompt_list: PromptDelivery[];
  session_prompt_retry: PromptDelivery;
  session_prompt_submit: PromptDelivery;
}>;

export type CoreResponseOf<K extends keyof CoreCommands> = K extends keyof NarrowedResponses
  ? NarrowedResponses[K]
  : CoreCommands[K]["response"];

/**
 * Calls a core command. The name, payload and response are checked against the
 * `CoreCommands` map generated from the core's `typed_commands.rs`.
 */
export async function callCore<K extends keyof CoreCommands>(
  command: K,
  payload: CoreCommands[K]["request"],
): Promise<CoreResponseOf<K>> {
  const requestJson = JSON.stringify({
    id: `web-${Date.now()}-${++requestSequence}`,
    command,
    payload,
    protocolVersion: 2,
  });
  const responseJson = await invoke<string>("core_call", { requestJson });
  const response = JSON.parse(responseJson) as CoreResponse<CoreResponseOf<K>>;
  if (!response.ok) {
    throw new CoreCommandError(
      response.error?.code ?? "core_error",
      response.error?.message ?? "wheeljack core returned an error.",
    );
  }
  return response.payload as CoreResponseOf<K>;
}

export function readImageAttachment(path: string, projectRoot: string): Promise<{ dataUrl: string; fileName: string }> {
  return invoke("read_image_attachment", { path, projectRoot });
}

export function importImageAttachment(path: string): Promise<AgentImageAttachment> {
  return invoke("import_image_attachment", { path });
}

export function saveImageAttachment(data: number[], fileName: string): Promise<AgentImageAttachment> {
  return invoke("save_image_attachment", { data, fileName });
}

export function readThemeDocument(path: string): Promise<string> {
  return invoke("read_theme_document", { path });
}

export interface VsCodeThemeSource {
  label: string;
  extension: string;
  path: string;
}

export interface VsCodeThemeCatalog {
  themes: VsCodeThemeSource[];
  settingsPath?: string;
}

export function discoverVsCodeThemes(): Promise<VsCodeThemeCatalog> {
  return invoke("discover_vscode_themes");
}

export function writeThemeDocument(path: string, content: string): Promise<void> {
  return invoke("write_theme_document", { path, content });
}

export function uiSmokeAutoClose(): Promise<boolean> {
  return invoke("ui_smoke_auto_close");
}

export function uiSmokeEnabled(): Promise<boolean> {
  return invoke("ui_smoke_enabled");
}

export function uiSmokeUpdateMode(): Promise<"healthy" | "rollback" | null> {
  return invoke("ui_smoke_update_mode");
}

export function completeUiSmoke(ok: boolean, message: string): Promise<void> {
  return invoke("complete_ui_smoke", { ok, message });
}

export function completeUpdateHealth(): Promise<boolean> {
  return invoke("complete_update_health");
}

export function closeAfterFlush(): Promise<void> {
  return invoke("close_after_flush");
}

export function applyDownloadedUpdate(updatePath: string): Promise<string> {
  return invoke("apply_downloaded_update", { updatePath });
}

export function legacyWindowsUiPreferences(): Promise<JsonObject | null> {
  return invoke("legacy_windows_ui_preferences");
}
