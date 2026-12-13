import { resolveAgentLabel } from "./agentIdentity";
import { callCore } from "./core";
import type { Session, SessionSearchResult, SessionTranscriptPage } from "./types";

export interface HistoryTranscript {
  title: string;
  sessionId: string;
  adapterId: string;
  cwd: string;
  status: string;
  text: string;
  chunkCount: number;
  totalChunkCount: number;
  beforeSeq?: number;
  nextSeq?: number;
  hasMore: boolean;
  loading?: "earlier" | "later";
  visible: boolean;
  match?: { start: number; end: number };
}

export async function loadHistoryTranscript(item: Session | SessionSearchResult): Promise<HistoryTranscript> {
  const hit = "matchSeq" in item ? item : undefined;
  const sessionId = "sessionId" in item ? item.sessionId : item.id;
  const visible = item.adapterId === "generic-shell";
  const [before, from] = await Promise.all([
    callCore("session_transcript_page", { sessionId, visible, beforeSeq: hit?.matchSeq, limit: hit ? 250 : 500 }),
    hit && callCore("session_transcript_page", { sessionId, visible, fromSeq: hit.matchSeq, limit: 250 }),
  ]);
  let match;
  if (hit && from) {
    if (from.startSeq !== hit.matchSeq || !from.text.startsWith(hit.matchText, hit.matchOffset)) {
      throw new Error("This match is no longer in the saved transcript. Search again.");
    }
    const start = before.text.length + hit.matchOffset;
    match = { start, end: start + hit.matchText.length };
  }
  return {
    title: resolveAgentLabel(item.nodeTitle),
    sessionId,
    adapterId: item.adapterId,
    cwd: item.cwd,
    status: item.status,
    text: before.text + (from?.text ?? ""),
    chunkCount: before.chunkCount + (from?.chunkCount ?? 0),
    totalChunkCount: from?.totalChunkCount ?? before.totalChunkCount,
    beforeSeq: before.startSeq ?? undefined,
    nextSeq: nextSequence(from),
    hasMore: before.hasMore,
    visible,
    match,
  };
}

function nextSequence(page?: SessionTranscriptPage) {
  return page?.hasMore && page.endSeq !== null ? page.endSeq + 1 : undefined;
}

export function mergeHistoryPage(current: HistoryTranscript, page: SessionTranscriptPage): HistoryTranscript {
  const updated = {
    ...current,
    chunkCount: current.chunkCount + page.chunkCount,
    totalChunkCount: page.totalChunkCount,
    loading: undefined,
  };
  if (current.loading === "later") {
    return { ...updated, text: current.text + page.text, nextSeq: nextSequence(page) };
  }
  return {
    ...updated,
    text: page.text + current.text,
    beforeSeq: page.startSeq ?? undefined,
    hasMore: page.hasMore,
    match: current.match && {
      start: current.match.start + page.text.length,
      end: current.match.end + page.text.length,
    },
  };
}
