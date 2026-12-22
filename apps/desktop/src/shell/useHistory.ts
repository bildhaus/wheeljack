import { useRef, useState, type Dispatch, type SetStateAction } from "react";
import { isLiveSessionStatus } from "../agentRuntime";
import { callCore } from "../core";
import { type HistoryTranscript, loadHistoryTranscript, mergeHistoryPage } from "../historyTranscript";
import type { ShellSurface } from "../ParitySurfaces";
import { setFocusedPaneId } from "../state/workspaceStore";
import type { ActivityEvent, Project, Session, SessionSearchResult } from "../types";
import { message } from "../values";
import { listSessions } from "./transcripts";

interface HistoryDeps {
  setError: (nextError: string) => void;
  projectForSession: (item: Pick<Session, "nodeId" | "cwd">) => Project | undefined;
  navigateProject: (nextProject: Project, nextSurface: ShellSurface, targetNodeId?: string) => Promise<void>;
  setSurface: Dispatch<SetStateAction<ShellSurface>>;
  compactWindow: boolean;
  setUtilityPanelOpen: Dispatch<SetStateAction<boolean>>;
}

/** Past sessions, their transcripts and the activity feed. */
export function useHistory({
  setError, projectForSession, navigateProject, setSurface, compactWindow, setUtilityPanelOpen,
}: HistoryDeps) {
  const [historyPage, setHistoryPage] = useState<"activity" | "sessions">("activity");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [sessionSearchResults, setSessionSearchResults] = useState<SessionSearchResult[]>([]);
  const [sessionSearchBusy, setSessionSearchBusy] = useState(false);
  const [historyTranscript, setHistoryTranscript] = useState<HistoryTranscript>();
  const [activity, setActivity] = useState<ActivityEvent[]>([]);
  const sessionSearchVersionRef = useRef(0);
  const historyTranscriptRef = useRef<HistoryTranscript | undefined>(undefined);
  historyTranscriptRef.current = historyTranscript;

  const searchSessionHistory = async (query: string) => {
    const version = ++sessionSearchVersionRef.current;
    if (!query.trim()) {
      setSessionSearchResults([]);
      setSessionSearchBusy(false);
      return;
    }
    setSessionSearchBusy(true);
    try {
      const results = await callCore("session_search", { query: query.trim() });
      if (sessionSearchVersionRef.current === version) setSessionSearchResults(results);
    } catch (cause) {
      if (sessionSearchVersionRef.current === version) setError(`Could not search sessions: ${message(cause)}`);
    } finally {
      if (sessionSearchVersionRef.current === version) setSessionSearchBusy(false);
    }
  };

  const openHistorySession = async (item: Session | SessionSearchResult) => {
    if ("id" in item && isLiveSessionStatus(item.status)) {
      const owner = projectForSession(item);
      if (owner) await navigateProject(owner, "terminal", item.nodeId);
      else setSurface("terminal");
      setFocusedPaneId(item.nodeId);
      if (compactWindow) setUtilityPanelOpen(false);
      return;
    }
    try {
      const transcript = await loadHistoryTranscript(item);
      setUtilityPanelOpen(false);
      setHistoryTranscript(transcript);
    } catch (cause) {
      setError(`Transcript unavailable: ${message(cause)}`);
    }
  };

  const loadHistoryPage = async (direction: "earlier" | "later") => {
    const current = historyTranscriptRef.current;
    if (!current || current.loading) return;
    const earlier = direction === "earlier";
    if (earlier ? !current.hasMore || current.beforeSeq === undefined : current.nextSeq === undefined) return;
    setHistoryTranscript({ ...current, loading: direction });
    try {
      const page = await callCore("session_transcript_page", {
        sessionId: current.sessionId,
        ...(earlier ? { beforeSeq: current.beforeSeq } : { fromSeq: current.nextSeq }),
        visible: current.visible,
        limit: 500,
      });
      setHistoryTranscript((value) => value?.sessionId === current.sessionId && value.loading === direction
        ? mergeHistoryPage(value, page)
        : value);
    } catch (cause) {
      setHistoryTranscript((value) => value?.sessionId === current.sessionId
        ? { ...value, loading: undefined }
        : value);
      setError(`Transcript unavailable: ${message(cause)}`);
    }
  };

  const openActivity = async (item: ActivityEvent) => {
    const session = sessions.find((candidate) => candidate.id === item.sessionId);
    const owner = session ? projectForSession(session) : undefined;
    if (owner) await navigateProject(owner, "terminal", item.nodeId);
    else setSurface("terminal");
    if (item.nodeId) setFocusedPaneId(item.nodeId);
    if (compactWindow) setUtilityPanelOpen(false);
  };

  const acknowledgeActivity = async (item: ActivityEvent) => {
    const previous = activity;
    setActivity((current) => current.map((event) => event.id === item.id ? { ...event, isRead: true } : event));
    try {
      await callCore("activity_mark_read", { eventId: item.id });
    } catch (cause) {
      setActivity(previous);
      setError(`Could not mark activity as read: ${message(cause)}`);
    }
  };

  const acknowledgeAllActivity = async () => {
    const previous = activity;
    setActivity((current) => current.map((event) => event.isRead ? event : { ...event, isRead: true }));
    try {
      await callCore("activity_mark_read", { all: true });
    } catch (cause) {
      setActivity(previous);
      setError(`Could not mark activity as read: ${message(cause)}`);
    }
  };

  const clearActivityHistory = async () => {
    const previous = activity;
    setActivity([]);
    try {
      await callCore("activity_clear", {});
    } catch (cause) {
      setActivity(previous);
      setError(`Could not clear activity: ${message(cause)}`);
    }
  };

  const clearSessionTranscripts = async () => {
    await callCore("session_clear_transcripts", {});
    const nextSessions = await listSessions(100);
    setSessions(nextSessions);
    setSessionSearchResults([]);
    setHistoryTranscript(undefined);
  };

  return {
    setHistoryPage, historyPage, setSessions, sessions, sessionSearchResults, sessionSearchBusy,
    setHistoryTranscript, historyTranscript, setActivity, activity, historyTranscriptRef, searchSessionHistory,
    openHistorySession, loadHistoryPage, openActivity, acknowledgeActivity, acknowledgeAllActivity,
    clearActivityHistory, clearSessionTranscripts,
  };
}
