import { act, renderHook, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import { beforeEach, expect, test, vi } from "vitest";
import { defaultAgentProfiles } from "../agentSettings";
import { canvas, FakeCore, project as projectFixture } from "../fakeCore";
import { setOpsState, defaultOpsState } from "../state/opsStore";
import { setCanvas, setProject } from "../state/workspaceStore";
import type { ActivityEvent, Adapter, Canvas, Project, ProjectDocuments } from "../types";
import { useAdapterMaintenance } from "./useAdapterMaintenance";
import { useConfirmation } from "./useConfirmation";
import { useHistory } from "./useHistory";
import { useProjectDocuments } from "./useProjectDocuments";

const holder = vi.hoisted(() => ({ core: undefined as unknown as FakeCore }));
vi.mock("../core", async (original) => ({
  ...await original<typeof import("../core")>(),
  ...(await import("../fakeCore")).coreMock(() => holder.core),
}));

let core: FakeCore;
const setError = vi.fn();
const project = projectFixture() as Project;
beforeEach(() => {
  core = holder.core = new FakeCore();
  setError.mockReset();
  setProject(project);
  setCanvas(canvas() as Canvas);
  setOpsState(defaultOpsState());
});

test("only one confirmation is open at a time, and a second request is refused", async () => {
  const { result } = renderHook(() => useConfirmation());
  let first!: Promise<boolean>;
  act(() => { first = result.current.requestConfirmation("Stop?", "It is running."); });
  expect(result.current.confirmation?.title).toBe("Stop?");
  await expect(result.current.requestConfirmation("Another?", "")).resolves.toBe(false);
  act(() => result.current.completeConfirmation(true));
  await expect(first).resolves.toBe(true);
  expect(result.current.confirmation).toBeUndefined();
});

const activity = (id: number, isRead = false) => ({ id, isRead }) as unknown as ActivityEvent;
const history = () => renderHook(() => useHistory({
  setError, projectForSession: () => undefined, navigateProject: vi.fn(), setSurface: vi.fn(), compactWindow: false, setUtilityPanelOpen: vi.fn(),
}));

test.each([
  ["one item", "activity_mark_read", { eventId: 1 }, (current: ReturnType<typeof useHistory>) => current.acknowledgeActivity(activity(1)), [activity(1, true), activity(2)]],
  ["everything", "activity_mark_read", { all: true }, (current: ReturnType<typeof useHistory>) => current.acknowledgeAllActivity(), [activity(1, true), activity(2, true)]],
  ["a cleared feed", "activity_clear", {}, (current: ReturnType<typeof useHistory>) => current.clearActivityHistory(), []],
] as const)("the activity feed updates at once for %s, and goes back if the core refuses", async (_name, command, payload, run, expected) => {
  let refuse!: (cause: Error) => void;
  core.on[command] = () => new Promise((_resolve, reject) => { refuse = reject; });
  const { result } = history();
  const before = [activity(1), activity(2)];
  act(() => result.current.setActivity(before));
  let done!: Promise<void>;
  act(() => { done = run(result.current); });
  expect(result.current.activity).toEqual(expected);
  await waitFor(() => expect(core.sent(command)).toEqual([payload]));
  await act(async () => { refuse(new Error("database is locked")); await done; });
  expect(result.current.activity).toEqual(before);
  expect(setError).toHaveBeenCalledWith(expect.stringContaining("database is locked"));
});

test("a slow session search never replaces the results of a newer one", async () => {
  const answers: Record<string, (rows: unknown) => void> = {};
  core.on.session_search = ({ query }) => new Promise((resolve) => { answers[query] = resolve; });
  const { result } = history();
  act(() => { void result.current.searchSessionHistory("old"); });
  act(() => { void result.current.searchSessionHistory("new"); });
  await act(async () => { answers.new([{ sessionId: "new" }]); });
  await act(async () => { answers.old([{ sessionId: "old" }]); });
  expect(result.current.sessionSearchResults).toEqual([{ sessionId: "new" }]);
  expect(result.current.sessionSearchBusy).toBe(false);
});

test("Verify all checks two agents at a time, with each one's own launch settings", async () => {
  const profiles = defaultAgentProfiles();
  const ids = profiles.slice(0, 3).map((profile) => profile.adapterId);
  const adapters = ids.map((id) => ({
    id, displayName: id, enabled: true, supportsStructured: true, status: "installed", probe: { authStatus: "authenticated", verificationStatus: "unverified" },
  })) as unknown as Adapter[];
  let running = 0;
  let most = 0;
  core.on.adapter_verify = async ({ adapterId }) => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    if (adapterId === ids[1]) throw new Error("not signed in");
    return { adapterId, authStatus: "authenticated", verificationStatus: "verified", verifiedArgs: [] };
  };
  const { result } = renderHook(() => {
    const [current, setAdapters] = useState(adapters);
    return { current, ...useAdapterMaintenance({
      agentProfiles: profiles, project, setAdapters, selectAgentAdapter: vi.fn(), selectedAdapterId: ids[0], setBusy: vi.fn(), setError, adapters: current,
      requestConfirmation: vi.fn(), spawnShell: vi.fn(), setSurface: vi.fn(),
    }) };
  });
  await act(() => result.current.verifyAllAdapters());
  expect(most).toBe(2);
  expect(core.sent("adapter_verify").map(({ adapterId, cwd }) => [adapterId, cwd])).toEqual(ids.map((id) => [id, "/repo"]));
  expect(core.sent("adapter_verify").every(({ args }) => Array.isArray(args))).toBe(true);
  // One failure is shown on that agent and does not stop the rest.
  expect(result.current.current.map((adapter) => adapter.probe?.verificationStatus)).toEqual(["verified", "failed", "verified"]);
});

const documentSet = (revision = "missing", exists = false) => ({
  projectPath: "/repo",
  documents: Object.fromEntries(["kanban", "prd", "tdd"].map((kind) => [kind, { kind, path: "", exists, content: "", revision, format: "missing", warnings: [] }])),
}) as unknown as ProjectDocuments;

function documentsHook(spawnAgent = vi.fn(async (_prompt?: string) => true)) {
  const steps: string[] = [];
  const view = renderHook(() => {
    const projectDocumentsRef = useRef<ProjectDocuments | undefined>(documentSet());
    const documentProposalHandlerRef = useRef<any>(undefined);
    return { documentProposalHandlerRef, ...useProjectDocuments({
      project, documentWritePendingRef: useRef(false), activatePlan: vi.fn(), projectDocumentsRef, setDocumentConflict: vi.fn(), setDocumentSaveStatus: vi.fn(),
      setProjectDocuments: vi.fn(), changeOps: vi.fn(), setError, opsTimerRef: useRef(undefined),
      persistOpsQueued: async () => { steps.push("plan saved"); }, documentConflict: undefined, runtimes: {}, selectedAdapterReady: true,
      sendAgentPrompt: vi.fn(), spawnAgent, documentProposalHandlerRef, setOpsPage: vi.fn(), showSurface: vi.fn(),
    }) };
  });
  return { view, steps, spawnAgent };
}
const kanban = (contract: boolean) => [
  "---", "wheeljack-kanban: 1", "---", "# Kanban", "", "## Ready", '<!-- wheeljack:column {"id":"queued","role":"queued"} -->', "", "- [ ] Add search",
  `  <!-- wheeljack:task ${JSON.stringify({ id: "search", ...(contract ? { definitionOfDone: "Search works", verificationCommand: "bun test" } : {}) })} -->`, "",
].join("\n");

async function propose(contract: boolean) {
  const hook = documentsHook();
  core.on.project_documents_preview_write = ({ req }) => ({ writes: req.writes, confirmationToken: "token" });
  await act(() => hook.view.result.current.generateProjectDocumentWithAgent("bundle"));
  const prompt = String(hook.spawnAgent.mock.calls[0][0]);
  const requestId = /"requestId":"([^"]+)"/.exec(prompt)![1];
  const answer = (kind: string, content: string) => act(async () => hook.view.result.current.documentProposalHandlerRef.current({ requestId, kind, content }));
  await answer("prd", "# Product");
  await answer("tdd", "# Design");
  expect(hook.view.result.current.pendingDocumentWrite).toBeUndefined();
  await answer("kanban", kanban(contract));
  return { ...hook, prompt };
}

test("an agent's project plan is reviewed once every document has arrived, and saved after the Plan", async () => {
  const { view, steps, prompt } = await propose(true);
  expect(prompt.match(/^wheeljack\.project_document /gm)).toHaveLength(3);
  await waitFor(() => expect(view.result.current.pendingDocumentWrite?.writes.map((write) => write.kind)).toEqual(["kanban", "prd", "tdd"]));
  expect(core.sent("project_documents_commit_write")).toEqual([]);
  core.on.project_documents_commit_write = () => { steps.push("files written"); return documentSet("one", true); };
  await act(() => view.result.current.commitPendingDocumentWrite());
  expect(steps.slice(0, 2)).toEqual(["plan saved", "files written"]);
  expect(core.sent("project_documents_commit_write")[0].req.confirmationToken).toBe("token");
});

test("an agent's project plan with an incomplete task is refused", async () => {
  const { view } = await propose(false);
  await waitFor(() => expect(setError).toHaveBeenCalledWith(expect.stringContaining("incomplete task contracts for: Add search")));
  expect(view.result.current.pendingDocumentWrite).toBeUndefined();
});

test("after ten minutes, the documents that did arrive are offered for review", async () => {
  vi.useFakeTimers();
  try {
    const { view, spawnAgent } = documentsHook();
    core.on.project_documents_preview_write = ({ req }) => ({ writes: req.writes, confirmationToken: "token" });
    await act(() => view.result.current.generateProjectDocumentWithAgent("bundle"));
    const requestId = /"requestId":"([^"]+)"/.exec(String(spawnAgent.mock.calls[0][0]))![1];
    await act(async () => view.result.current.documentProposalHandlerRef.current({ requestId, kind: "prd", content: "# Product" }));
    await act(() => vi.advanceTimersByTimeAsync(600_000));
    expect(view.result.current.pendingDocumentWrite?.writes.map((write) => write.kind)).toEqual(["prd"]);
    expect(setError).toHaveBeenCalledWith(expect.stringContaining("1 of 3"));
  } finally {
    vi.useRealTimers();
  }
});
