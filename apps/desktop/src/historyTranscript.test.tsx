import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { callCore } from "./core";
import { loadHistoryTranscript, mergeHistoryPage } from "./historyTranscript";
import { TranscriptDrawerSurface } from "./ParitySurfaces";
import type { SessionSearchResult } from "./types";

vi.mock("./core", () => ({ callCore: vi.fn() }));

const hit: SessionSearchResult = {
  sessionId: "live", nodeId: "shell", adapterId: "generic-shell", nodeTitle: "Shell",
  cwd: ".", status: "running", startedAt: null, snippet: "👋 decafé Café!",
  matchSeq: 521, matchOffset: 10, matchText: "Café",
};
const before = {
  sessionId: "live", text: "before\n", chunkCount: 1, totalChunkCount: 1000,
  startSeq: 520, endSeq: 520, hasMore: true,
};
const from = {
  ...before, text: "👋 decafé Café!\nafter", startSeq: 521, endSeq: 522, chunkCount: 2,
};

test("opens a live search hit in context, focuses the exact span and offers both page directions", async () => {
  const scroll = vi.spyOn(Element.prototype, "scrollIntoView");
  const load = vi.fn();
  vi.mocked(callCore).mockResolvedValueOnce(before).mockResolvedValueOnce(from);
  const transcript = await loadHistoryTranscript(hit);
  expect(callCore).toHaveBeenCalledWith("session_transcript_page", { sessionId: "live", beforeSeq: 521, visible: true, limit: 250 });
  expect(callCore).toHaveBeenCalledWith("session_transcript_page", { sessionId: "live", fromSeq: 521, visible: true, limit: 250 });
  expect(transcript.nextSeq).toBe(523);
  expect(transcript.chunkCount).toBe(3);
  render(<TranscriptDrawerSurface transcript={transcript} onLoadPage={load} onClose={vi.fn()} />);
  const mark = screen.getByText("Café");
  expect(mark.tagName).toBe("MARK");
  expect(mark.parentElement?.textContent).toBe("before\n👋 decafé Café!\nafter");
  await waitFor(() => expect(document.activeElement).toBe(mark));
  expect(scroll).toHaveBeenCalledWith({ block: "center" });
  scroll.mockRestore();
  fireEvent.click(screen.getByRole("button", { name: "Load earlier output" }));
  fireEvent.click(screen.getByRole("button", { name: "Load later output" }));
  expect(load.mock.calls).toEqual([["earlier"], ["later"]]);
});

test("keeps the selection on the same occurrence after extending either end of the transcript", async () => {
  vi.mocked(callCore).mockResolvedValueOnce(before).mockResolvedValueOnce(from);
  const original = await loadHistoryTranscript(hit);
  const earlier = mergeHistoryPage({ ...original, loading: "earlier" }, {
    ...before, text: "older\n", startSeq: 519, endSeq: 519, hasMore: false,
  });
  const both = mergeHistoryPage({ ...earlier, loading: "later" }, {
    ...before, text: "\nlater", startSeq: 523, endSeq: 523, hasMore: false,
  });
  expect(both.text).toBe("older\nbefore\n👋 decafé Café!\nafter\nlater");
  expect(both.text.slice(both.match?.start, both.match?.end)).toBe("Café");
  expect(both.hasMore).toBe(false);
  expect(both.nextSeq).toBeUndefined();
});

test("does not jump to unrelated output if the matching chunk was pruned", async () => {
  vi.mocked(callCore).mockResolvedValueOnce(before).mockResolvedValueOnce({ ...from, startSeq: 522 });
  await expect(loadHistoryTranscript(hit)).rejects.toThrow("no longer in the saved transcript");
});

test("opening an ordinary archived session still fetches the latest page", async () => {
  vi.mocked(callCore).mockResolvedValueOnce(before);
  const transcript = await loadHistoryTranscript({
    id: "archived", nodeId: "agent", nodeTitle: "Bot", adapterId: "codex", status: "completed", cwd: ".", startedAt: null,
  });
  expect(callCore).toHaveBeenLastCalledWith("session_transcript_page", { sessionId: "archived", visible: false, limit: 500 });
  expect(transcript.match).toBeUndefined();
  expect(transcript.text).toBe("before\n");
});
