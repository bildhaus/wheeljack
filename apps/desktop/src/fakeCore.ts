// An in-memory core for tests that render the real `App`. It imports nothing that
// imports "./core": a mock factory loads this file while "./core" is still loading.
import { act } from "@testing-library/react";
import { vi } from "vitest";
import type { CoreEventEnvelope, JsonObject } from "./types";

type Payload = Record<string, any>;
type Handler = (payload: Payload) => unknown;

const at = "2026-01-02T03:04:05.000Z";
const columns = [["queued", "Ready"], ["active", "Active"], ["review", "Review"], ["done", "Done"]].map(([id, title]) => ({ id, title, role: id }));

export const project = (patch: Payload = {}): Payload => ({
  id: "project", name: "Repo", path: "/repo", icon: "folder", iconColor: "", agentAccess: "default", pathExists: true, ...patch,
});

export const canvas = (patch: Payload = {}): Payload => ({
  id: "canvas", projectId: "project", name: "Canvas 1", themeId: "", camera: { x: 0, y: 0, scale: 1 }, selectedNodeIds: [], focusedNodeId: null, nodes: [], edges: [], ...patch,
});

export const agentNode = (patch: Payload = {}): Payload => ({
  id: "agent", canvasId: "canvas", kind: "agent_terminal", title: "Atlas", x: 0, y: 0, width: 600, height: 360, zIndex: 1, createdAt: at, updatedAt: at,
  ...patch,
  data: { adapterId: "claude-code", adapterName: "Claude Code", transport: "structured", protocol: "claude-stream-json", sessionId: "session-agent", status: "ready", ...patch.data },
});

export const task = (patch: Payload = {}): Payload => ({
  id: "task", columnId: "queued", title: "Build it", detail: "", assignee: "Unassigned", priority: "normal", assigneeIds: [], agentStatuses: {}, expectedFiles: [], lastNote: "",
  definitionOfDone: "It works", verificationCommand: "bun test", ...patch,
});

/** The database and processes the shell would find behind the real core. */
export class FakeCore {
  calls: Array<{ command: string; payload: Payload }> = [];
  projects = [project()];
  canvases = [canvas()];
  settings: Payload = { desktopOnboardingVersion: 1, selectedAgentAdapterId: "claude-code" };
  statuses: Record<string, Payload> = {};
  activity: Payload[] = [];
  plan: { projectId: string; revision: number; state: Payload; updatedAt: string } | null = null;
  /** Per-command overrides. Throw to fail a command; return a pending promise to stall it. */
  on: Record<string, Handler> = {};
  emit: (event: string, payload: Payload) => void = () => { throw new Error("The shell has not connected."); };
  private sequence = 0;

  connect = async (onEvent: (envelope: CoreEventEnvelope) => void) => {
    this.emit = (event, payload) => act(() => onEvent({
      event, payload: payload as JsonObject, protocolVersion: 2, eventId: `event-${++this.sequence}`, sequence: this.sequence,
    }));
    return { appDataDir: "/data", version: "0.0.0", reused: false };
  };

  call = async (command: string, payload: Payload) => {
    this.calls.push({ command, payload: structuredClone(payload) });
    const handler = this.on[command] ?? this.defaults[command];
    return handler ? handler(payload) : null;
  };

  /** Payloads of every call to one command, oldest first. */
  sent = (command: string) => this.calls.filter((call) => call.command === command).map((call) => call.payload);
  /** Positions of the first call to each command, to assert order. */
  order = (...commands: string[]) => commands.map((command) => this.calls.findIndex((call) => call.command === command));

  setPlan(cards: Payload[], patch: Payload = {}) {
    this.plan = { projectId: "project", revision: (this.plan?.revision ?? 0) + 1, updatedAt: at, state: { version: 2, columns, cards, ...patch } };
  }

  node = (id: string) => this.canvases.flatMap((item) => item.nodes as Payload[]).find((item) => item.id === id);

  private defaults: Record<string, Handler> = {
    core_status: () => ({
      platform: "macos", version: "0.0.0", appDataDir: "/data", updateDir: "/data/updates", testMode: true, recoveredSessions: 0, migrated: false,
      startupRecovery: { previousUncleanShutdown: false, safeMode: false, consecutiveUncleanStarts: 0, crashReportPath: null, previousRunStartedAt: null, previousRunVersion: null },
    }),
    project_list: () => this.projects,
    adapter_detect: () => [{
      id: "claude-code", displayName: "Claude Code", status: "installed", setupHint: "", enabled: true, supportsStructured: true, supportedApprovalPolicies: ["on-request"],
      streaming: { preferred: { protocol: "claude-stream-json" } },
    }],
    adapter_probe: ({ adapterId, args }) => ({
      adapterId, executablePath: "/bin/claude", version: "1", authStatus: "authenticated", protocol: "claude-stream-json", verificationStatus: "verified",
      docsUrl: null, repairCommand: null, message: "", checkedAt: at, verifiedArgs: args ?? [],
    }),
    adapter_verify: (payload) => this.defaults.adapter_probe(payload),
    session_list: () => [],
    session_statuses: ({ sessionIds }) => Object.fromEntries((sessionIds as string[]).map((id) => [id, this.statuses[id] ?? { status: "running" }])),
    session_prompt_list: () => [],
    session_transcript_page: ({ sessionId }) => ({ sessionId, text: "", chunkCount: 0, totalChunkCount: 0, startSeq: null, endSeq: null, hasMore: false }),
    activity_list: () => this.activity,
    bot_list: () => [],
    settings_export: () => this.settings,
    settings_import: ({ settings }) => { this.settings = { ...this.settings, ...settings }; return this.settings; },
    canvas_list_project: ({ projectId }) => this.canvases.filter((item) => item.projectId === projectId),
    canvas_get: ({ canvasId }) => structuredClone(this.canvases.find((item) => item.id === canvasId)),
    canvas_create_project: ({ projectId, name }) => {
      const created = canvas({ id: `canvas-${this.canvases.length + 1}`, projectId, name });
      this.canvases = [...this.canvases, created];
      return created;
    },
    canvas_rename: ({ canvasId, name }) => {
      this.canvases = this.canvases.map((item) => item.id === canvasId ? { ...item, name } : item);
      return this.canvases.find((item) => item.id === canvasId);
    },
    canvas_delete: ({ canvasId }) => { this.canvases = this.canvases.filter((item) => item.id !== canvasId); return null; },
    canvas_layout_get: () => null,
    canvas_upsert_node: ({ canvasId, node }) => {
      const saved = { ...node, canvasId, createdAt: at, updatedAt: at };
      this.canvases = this.canvases.map((item) => item.id === canvasId
        ? { ...item, nodes: [...item.nodes.filter((existing: Payload) => existing.id !== node.id), saved] } : item);
      return saved;
    },
    canvas_delete_node: ({ canvasId, nodeId }) => {
      this.canvases = this.canvases.map((item) => item.id === canvasId ? { ...item, nodes: item.nodes.filter((node: Payload) => node.id !== nodeId) } : item);
      return null;
    },
    git_status: ({ path }) => ({ isRepo: true, pathExists: true, branch: "main", dirty: false, githubRemote: false, changedFiles: [], worktrees: [{ path, branch: "main", dirty: false }] }),
    git_diff: () => ({ files: [], patch: "", truncated: false }),
    git_task_workspaces_cleanup: () => ({
      removedWorktrees: [], removedResidualDirectories: [], preserved: [],
      status: { isRepo: true, pathExists: true, branch: "main", dirty: false, githubRemote: false, changedFiles: [], worktrees: [] },
    }),
    ops_project_state_get: () => structuredClone(this.plan),
    ops_project_state_save: ({ projectId, state, expectedRevision }) => {
      if (expectedRevision !== (this.plan?.revision ?? 0)) throw new Error("Ops state revision conflict");
      this.plan = { projectId, revision: expectedRevision + 1, state: structuredClone(state), updatedAt: at };
      return structuredClone(this.plan);
    },
    project_documents_read: ({ projectPath }) => ({
      projectPath,
      documents: Object.fromEntries(["kanban", "prd", "tdd"].map((kind) => [kind, { kind, path: "", exists: false, content: "", revision: "missing", format: "missing", warnings: [] }])),
    }),
    coordination_board_sync: () => ({ boardId: "board", tasksPath: "/repo/.wheeljack/TASKS.md", agentsPath: "/repo/.wheeljack/agents" }),
    agent_structured_spawn: ({ req }) => ({
      id: `session-${req.nodeId}`, nodeId: req.nodeId, nodeTitle: req.nodeTitle, adapterId: req.adapterId, cwd: req.cwd, status: "running", intent: req.intent, startedAt: at, protocol: "claude-stream-json",
    }),
    pty_spawn: ({ req }) => ({ id: `session-${req.nodeId}`, nodeId: req.nodeId, adapterId: req.adapterId, cwd: req.cwd, status: "running", intent: "code", startedAt: at }),
    agent_protocol_parse: () => ({ events: [], messages: [], active: false }),
    agent_models_list: () => [],
  };
}

/** The replacement for "./core". */
export const coreMock = (core: () => FakeCore) => ({
  callCore: vi.fn((command: string, payload: Payload) => core().call(command, payload)),
  connectCore: vi.fn((onEvent: (envelope: CoreEventEnvelope) => void) => core().connect(onEvent)),
  completeUpdateHealth: async () => false,
  legacyWindowsUiPreferences: async () => null,
  uiSmokeEnabled: async () => false,
  uiSmokeUpdateMode: async () => null,
  uiSmokeAutoClose: async () => false,
});

/** The replacement for "@tauri-apps/api/window": a window that never closes. */
export const windowMock = () => ({
  getCurrentWindow: () => ({
    onCloseRequested: async () => () => undefined, onResized: async () => () => undefined, isMaximized: async () => false,
    minimize: async () => undefined, toggleMaximize: async () => undefined, close: async () => undefined, startDragging: async () => undefined,
  }),
});
