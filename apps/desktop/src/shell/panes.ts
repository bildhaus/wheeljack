// Creates, saves and locates panes.
import { callCore } from "../core";
import type { OpsAgentRole } from "../opsCoordination";
import type { LayoutViewport } from "../splitTree";
import type { AgentMessage, BotSnapshot, Canvas, CanvasNode, JsonObject, PaneRuntime, Project, Session } from "../types";

export function readLayoutViewport(
  stage: HTMLElement | null,
  previous: LayoutViewport,
): LayoutViewport {
  const rect = stage?.getBoundingClientRect();
  const width = rect?.width && rect.width > 0 ? rect.width : previous.width || window.innerWidth;
  const height = rect?.height && rect.height > 0 ? rect.height : previous.height || window.innerHeight;
  return { width, height };
}

export async function createShell(
  canvas: Canvas,
  project: Project,
  index: number,
  nodeId = `node_${crypto.randomUUID().replaceAll("-", "")}`,
): Promise<{ node: CanvasNode; runtime: PaneRuntime; session: Session }> {
  let session: Session | undefined;
  try {
    session = await callCore("pty_spawn", {
      req: {
        nodeId,
        nodeTitle: `Shell ${index}`,
        adapterId: "generic-shell",
        args: [],
        cwd: project.path,
        rows: 24,
        cols: 100,
      },
    });
    const node = await persistNode(canvas, {
      nodeId,
      title: `Shell ${index}`,
      kind: "shell_terminal",
      adapterId: "generic-shell",
      adapterName: "Shell",
      session,
      transport: "pty",
      zIndex: index,
    });
    return {
      node,
      session,
      runtime: {
        nodeId,
        sessionId: session.id,
        historySessionId: session.id,
        adapterId: "generic-shell",
        structured: false,
        startedAt: session.startedAt ?? undefined,
        endedAt: session.endedAt ?? undefined,
        status: "running",
        transcript: "",
        structuredLines: [],
        messages: [],
      },
    };
  } catch (cause) {
    if (session) {
      void callCore("session_kill", { sessionId: session.id }).catch(() => undefined);
    }
    throw cause;
  }
}

export async function persistNode(
  canvas: Canvas,
  input: {
    nodeId: string;
    title: string;
    kind: "shell_terminal" | "agent_terminal";
    adapterId: string;
    adapterName: string;
    session: Session;
    transport: "pty" | "structured";
    protocol?: string;
    messages?: AgentMessage[];
    taskId?: string;
    taskRole?: OpsAgentRole;
    autoCloseTaskAgent?: boolean;
    preserveTaskState?: boolean;
    parentAgentId?: string;
    parentSessionId?: string;
    autonomyDepth?: number;
    botSnapshot?: BotSnapshot;
    specialistRolePending?: boolean;
    zIndex: number;
  },
): Promise<CanvasNode> {
  const timestamp = new Date().toISOString();
  const node: CanvasNode = {
    id: input.nodeId,
    canvasId: canvas.id,
    kind: input.kind,
    title: input.title,
    x: 0,
    y: 0,
    width: 600,
    height: 360,
    zIndex: input.zIndex,
    data: {
      adapterId: input.adapterId,
      adapterName: input.adapterName,
      sessionId: input.session.id,
      status: input.transport === "structured" && !input.messages?.length ? "ready" : "running",
      cwd: input.session.cwd,
      transport: input.transport,
      protocol: input.protocol,
      runtimeCapabilities: input.session.capabilities,
      runtimeInstanceId: input.session.runtimeInstanceId ?? input.session.id,
      intent: input.session.intent ?? "code",
      taskId: input.taskId,
      taskRole: input.taskRole,
      autoCloseTaskAgent: input.autoCloseTaskAgent,
      preserveTaskState: input.preserveTaskState,
      parentAgentId: input.parentAgentId,
      parentSessionId: input.parentSessionId,
      autonomyDepth: input.autonomyDepth ?? 0,
      botSnapshot: input.botSnapshot as unknown as JsonObject | undefined,
      specialistRolePending: input.specialistRolePending,
      transcript: [],
      chatPreview: [...(input.messages ?? [])].reverse().find((message) => message.text.trim())?.text.trim().slice(0, 320),
    },
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  return callCore("canvas_upsert_node", {
    canvasId: canvas.id,
    node,
  });
}

export function nextZIndex(nodes: CanvasNode[]): number {
  return nodes.length ? Math.max(...nodes.map((node) => node.zIndex)) + 1 : 0;
}

export function nextCanvasName(canvases: Array<Pick<Canvas, "name">>): string {
  const names = new Set(canvases.map((item) => item.name));
  let index = 1;
  while (names.has(`Canvas ${index}`)) index++;
  return `Canvas ${index}`;
}

export function stressCommand(platform: string): string {
  return platform === "windows"
    ? `powershell -NoProfile -Command "$e=[char]27; 1..240 | ForEach-Object { Write-Output \\"$e[3$($_%8)mwheeljack frame $_ ✓$e[0m\\" }"\r`
    : `i=1; while [ $i -le 240 ]; do printf '\\033[3%smwheeljack frame %s ✓\\033[0m\\n' $((i%8)) "$i"; i=$((i+1)); done\r`;
}

export function encodeBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function terminalFrameRuntimeStatus(runtime: Pick<PaneRuntime, "structured" | "status">): string {
  return runtime.structured ? runtime.status : "running";
}

export function supportsAttachedTerminal(runtime: Pick<PaneRuntime, "structured" | "protocol" | "capabilities">): boolean {
  return runtime.structured && (runtime.capabilities?.attachedTerminal ?? runtime.protocol === "opencode-sse");
}

export function neighborPane(
  currentId: string,
  direction: "left" | "right" | "up" | "down",
): string {
  const panes = [...document.querySelectorAll<HTMLElement>("[data-pane-id]")];
  const current = panes.find((pane) => pane.dataset.paneId === currentId);
  if (!current) return currentId;
  const source = current.getBoundingClientRect();
  const sourceX = source.left + source.width / 2;
  const sourceY = source.top + source.height / 2;
  const horizontal = direction === "left" || direction === "right";
  const sign = direction === "left" || direction === "up" ? -1 : 1;
  const candidates = panes.flatMap((pane) => {
    if (pane === current) return [];
    const rect = pane.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const primary = (horizontal ? x - sourceX : y - sourceY) * sign;
    if (primary <= 0) return [];
    const secondary = Math.abs(horizontal ? y - sourceY : x - sourceX);
    return [{ id: pane.dataset.paneId!, score: primary * 1000 + secondary }];
  });
  return candidates.sort((left, right) => left.score - right.score)[0]?.id ?? currentId;
}
