// Reads saved messages, transcripts and history from pane data.
import { callCore } from "../core";
import type { ActivityEvent, AgentImageAttachment, AgentMessage, JsonObject, SessionHistoryItem } from "../types";
import { stringValue } from "../values";

/** Session history rows. The core stores intent as text; the shell knows its two values. */
export function listSessions(limit: number): Promise<SessionHistoryItem[]> {
  return callCore("session_list", { limit });
}

export function agentMessages(data: JsonObject): AgentMessage[] {
  if (!Array.isArray(data.chatMessages)) return [];
  return data.chatMessages.flatMap((value, index) => {
    if (!value || typeof value !== "object") return [];
    const item = value as Record<string, unknown>;
    return [{
      id: typeof item.id === "string" ? item.id : `persisted-${index}`,
      role: typeof item.role === "string" ? item.role : "assistant",
      kind: typeof item.kind === "string"
        ? item.kind
        : typeof item.tool === "string" ? "tool" : typeof item.status === "string" ? item.status : "message",
      text: typeof item.content === "string" ? item.content : "",
      title: typeof item.label === "string" ? item.label : undefined,
      code: typeof item.code === "string" ? item.code : undefined,
      imagePath: typeof item.imagePath === "string" ? item.imagePath : undefined,
      label: typeof item.label === "string" ? item.label : undefined,
      imageWidth: typeof item.imageWidth === "number" ? item.imageWidth : undefined,
      imageHeight: typeof item.imageHeight === "number" ? item.imageHeight : undefined,
      imageMimeType: typeof item.imageMimeType === "string" ? item.imageMimeType : undefined,
      images: Array.isArray(item.images) ? item.images.flatMap((value) => {
        if (!value || typeof value !== "object") return [];
        const image = value as Record<string, unknown>;
        return typeof image.path === "string" && typeof image.fileName === "string" && typeof image.mimeType === "string"
          ? [{ path: image.path, fileName: image.fileName, mimeType: image.mimeType }]
          : [];
      }) : undefined,
      deliveryId: typeof item.deliveryId === "string" ? item.deliveryId : undefined,
      deliveryState: typeof item.deliveryState === "string"
        && ["queued", "dispatching", "delivered", "failed", "indeterminate", "blocked", "canceled"].includes(item.deliveryState)
        ? item.deliveryState as AgentMessage["deliveryState"]
        : undefined,
      tool: typeof item.tool === "string" ? item.tool : undefined,
      status: typeof item.status === "string" ? item.status : undefined,
      interactionId: typeof item.interactionId === "string" ? item.interactionId : undefined,
      interactionState: typeof item.interactionState === "string"
        && ["pending", "submitting", "approved", "denied", "answered", "canceled"].includes(item.interactionState)
        ? item.interactionState as AgentMessage["interactionState"]
        : undefined,
    }];
  });
}

export function deliveryImageAttachment(path: string): AgentImageAttachment {
  return {
    path,
    fileName: path.split(/[\\/]/).at(-1) ?? "image",
    mimeType: /\.png$/i.test(path) ? "image/png"
      : /\.gif$/i.test(path) ? "image/gif"
      : /\.webp$/i.test(path) ? "image/webp"
      : /\.bmp$/i.test(path) ? "image/bmp"
      : "image/jpeg",
  };
}

export function nodeTranscript(data: JsonObject): string {
  if (typeof data.transcript === "string") return data.transcript;
  if (!Array.isArray(data.transcript)) return "";
  return data.transcript
    .filter((item): item is string => typeof item === "string")
    .join("\n");
}

export function nodeHistorySessionId(data: JsonObject): string {
  return stringValue(data, "sessionId") || stringValue(data, "lastSessionId") || "";
}

export function dedupeActivity(items: ActivityEvent[]): ActivityEvent[] {
  const seen = new Set<number>();
  return items
    .filter((item) => {
      if (seen.has(item.id)) return false;
      seen.add(item.id);
      return true;
    })
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id - left.id)
    .slice(0, 50);
}
