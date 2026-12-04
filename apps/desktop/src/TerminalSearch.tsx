import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { callCore } from "./core";
import { Button } from "./components/ui/button";
import { Input } from "./components/ui/input";
import { Search, X } from "./SargamIcon";
import { subscribeTerminalFrames } from "./state/terminalFrames";
import type { TerminalSearchMatch, TerminalSearchResult } from "./types";

/**
 * The scrollback offset that brings `line` into view. Matches already on the live
 * screen need no scrolling; older ones are centred.
 */
export function searchViewportOffset(
  line: number,
  scrollbackLineCount: number,
  rows: number,
): number {
  if (line >= scrollbackLineCount) return 0;
  return Math.max(0, Math.min(scrollbackLineCount, scrollbackLineCount - line + Math.floor(rows / 2)));
}

/** Steps through matches, wrapping at both ends. */
export function nextSearchIndex(current: number, total: number, direction: 1 | -1): number {
  if (total <= 0) return -1;
  return (current + direction + total) % total;
}

/** How long to let output settle before re-running an open search. */
const refreshIntervalMs = 400;

export function TerminalSearch({
  frameKey,
  sessionId,
  onMatches,
  onViewport,
  onClose,
}: {
  /** The pane whose terminal frames signal that results may be stale. */
  frameKey: string;
  sessionId: string;
  onMatches: (matches: TerminalSearchMatch[], active: number) => void;
  onViewport: (displayOffset: number) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<TerminalSearchResult>();
  const [active, setActive] = useState(-1);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const requestRef = useRef(0);
  const [refresh, setRefresh] = useState(0);
  const searchedRef = useRef("");
  const activeRef = useRef(active);
  activeRef.current = active;
  const publishRef = useRef(onMatches);
  const viewportRef = useRef(onViewport);
  publishRef.current = onMatches;
  viewportRef.current = onViewport;

  useEffect(() => {
    inputRef.current?.focus();
    return () => publishRef.current([], -1);
  }, []);

  // New output moves and adds matches, and a full scrollback renumbers its lines.
  // Re-run the open search once output settles instead of marking stale cells.
  useEffect(() => {
    let timer: number | undefined;
    const unsubscribe = subscribeTerminalFrames(frameKey, () => {
      if (timer !== undefined || !searchedRef.current) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        setRefresh((count) => count + 1);
      }, refreshIntervalMs);
    });
    return () => {
      unsubscribe();
      window.clearTimeout(timer);
    };
  }, [frameKey]);

  useEffect(() => {
    const request = ++requestRef.current;
    const searchKey = `${sessionId}\n${query}`;
    if (!query.trim()) {
      searchedRef.current = "";
      setResult(undefined);
      setActive(-1);
      setError("");
      publishRef.current([], -1);
      return;
    }
    // A refresh of the same query keeps the reader's place; it must not yank the viewport.
    const refreshing = searchedRef.current === searchKey;
    // Debounced: every keystroke would otherwise scan the whole scrollback.
    const timer = window.setTimeout(() => {
      void callCore<TerminalSearchResult>("terminal_search", { sessionId, query })
        .then((next) => {
          if (requestRef.current !== request) return;
          searchedRef.current = searchKey;
          // Start at the newest match, like a shell's reverse search.
          const newest = next.matches.length - 1;
          const start = refreshing && activeRef.current >= 0 ? Math.min(activeRef.current, newest) : newest;
          setResult(next);
          setActive(start);
          setError("");
          publishRef.current(next.matches, start);
          const match = next.matches[start];
          if (match && !refreshing) viewportRef.current(searchViewportOffset(match.line, next.scrollbackLineCount, next.rows));
        })
        .catch(() => {
          if (requestRef.current !== request) return;
          searchedRef.current = "";
          setResult(undefined);
          setActive(-1);
          setError("This session's scrollback is no longer available.");
          publishRef.current([], -1);
        });
    }, refreshing ? 0 : 150);
    return () => window.clearTimeout(timer);
  }, [query, refresh, sessionId]);

  const step = (direction: 1 | -1) => {
    if (!result?.matches.length) return;
    const next = nextSearchIndex(active, result.matches.length, direction);
    setActive(next);
    publishRef.current(result.matches, next);
    const match = result.matches[next];
    viewportRef.current(searchViewportOffset(match.line, result.scrollbackLineCount, result.rows));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    } else if (event.key === "Enter") {
      event.preventDefault();
      // Enter walks back through history; Shift+Enter returns toward the prompt.
      step(event.shiftKey ? 1 : -1);
    }
  };

  const total = result?.matches.length ?? 0;
  const status = error
    ? error
    // No result yet means the search is still pending, not that nothing matched.
    : !query.trim() || !result
      ? ""
      : total === 0
        ? "No matches"
        : `${active + 1} of ${total}${result?.truncated ? "+" : ""}`;

  return (
    <div className="terminal-search" role="search" aria-label="Find in terminal" onPointerDown={(event) => event.stopPropagation()}>
      <Search aria-hidden="true" />
      <Input
        ref={inputRef}
        aria-label="Find in terminal"
        placeholder="Find"
        value={query}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <small role="status" aria-live="polite">{status}</small>
      <Button type="button" size="xs" variant="ghost" aria-label="Previous match" title="Previous match (Enter)" disabled={total === 0} onClick={() => step(-1)}>↑</Button>
      <Button type="button" size="xs" variant="ghost" aria-label="Next match" title="Next match (Shift+Enter)" disabled={total === 0} onClick={() => step(1)}>↓</Button>
      <Button type="button" size="xs" variant="ghost" aria-label="Close find" title="Close (Esc)" onClick={onClose}><X /></Button>
    </div>
  );
}
