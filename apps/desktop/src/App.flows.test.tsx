import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, test, vi } from "vitest";
import { openApp, startApp } from "./appHarness";
import { agentNode, canvas, FakeCore, project, task } from "./fakeCore";
import { opsStateRef } from "./state/opsStore";
import { projectRef } from "./state/workspaceStore";

const holder = vi.hoisted(() => ({ core: undefined as unknown as FakeCore }));
vi.mock("./core", async (original) => ({
  ...await original<typeof import("./core")>(),
  ...(await import("./fakeCore")).coreMock(() => holder.core),
}));
vi.mock("@tauri-apps/api/window", async () => (await import("./fakeCore")).windowMock());

let core: FakeCore;
beforeEach(() => { core = holder.core = new FakeCore(); });

const pane = (id: string) => document.querySelector(`[data-pane-id="${id}"]`);
const panes = () => document.querySelectorAll("[data-pane-id]");


/** A promise the test releases, to look at the screen while the core is still busy. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((resolve) => { open = resolve; });
  return { open, opened };
}
const started = ({ req }: Record<string, any>) => ({
  id: `session-${req.nodeId}`, nodeId: req.nodeId, nodeTitle: req.nodeTitle, adapterId: req.adapterId, cwd: req.cwd, status: "running", intent: "code", startedAt: null,
});
async function clickWhenReady(role: string, name: string | RegExp) {
  const control = await screen.findByRole(role, { name });
  await waitFor(() => expect((control as HTMLButtonElement).disabled).toBe(false));
  await userEvent.click(control);
}
async function openWithAgent(data: Record<string, unknown> = {}, status: Record<string, unknown> = { status: "completed" }) {
  core.canvases = [canvas({ nodes: [agentNode({ data })] })];
  core.statuses["session-agent"] = status;
  await openApp();
  await waitFor(() => expect(pane("agent")).toBeTruthy());
}

test("opens the first project whose folder exists, before it has probed any agent", async () => {
  core.projects = [project({ id: "gone", pathExists: false }), project()];
  const probe = gate();
  const answer = core.on.adapter_probe;
  core.on.adapter_probe = async (payload) => { await probe.opened; return answer?.(payload); };
  await openApp();
  expect(core.sent("canvas_list_project")).toEqual([{ projectId: "project" }]);
  probe.open();
});

test("restores the canvas last used in the project", async () => {
  core.canvases = [canvas(), canvas({ id: "second", name: "Second" })];
  core.settings.desktopUiPreferences = { lastCanvasByProject: { project: "second" } };
  await openApp();
  await waitFor(() => expect(screen.getByRole("tab", { name: "Open canvas Second" }).getAttribute("aria-selected")).toBe("true"));
});

test("an agent's pane appears at once, and is saved when the agent has started", async () => {
  const start = gate();
  core.on.agent_structured_spawn = async (payload) => { await start.opened; return started(payload); };
  await openApp();
  await clickWhenReady("button", "Quick start Claude Code");
  await waitFor(() => expect(panes()).toHaveLength(1));
  expect(core.sent("canvas_upsert_node")).toEqual([]);
  start.open();
  await waitFor(() => expect(core.sent("canvas_upsert_node")).toHaveLength(1));
  expect(core.sent("agent_structured_spawn")[0].req).toMatchObject({ adapterId: "claude-code", cwd: "/repo", intent: "code", prompt: "" });
  expect(panes()).toHaveLength(1);
});

test("an agent that fails to start leaves no pane and says why", async () => {
  core.on.agent_structured_spawn = () => { throw new Error("claude is not signed in"); };
  await openApp();
  await clickWhenReady("button", "Quick start Claude Code");
  await screen.findByText(/claude is not signed in/);
  expect(panes()).toHaveLength(0);
  expect(core.sent("canvas_upsert_node")).toEqual([]);
});

test("a draft typed while an agent starts does not bring its pane back when the start fails", async () => {
  const start = gate();
  core.on.agent_structured_spawn = async () => { await start.opened; throw new Error("claude is not signed in"); };
  await openApp();
  await clickWhenReady("button", "Quick start Claude Code");
  fireEvent.change(await screen.findByLabelText("Agent prompt"), { target: { value: "First, read the docs" } });
  // Drafts are saved after a short pause.
  await new Promise((resolve) => setTimeout(resolve, 450));
  start.open();
  await screen.findByText(/claude is not signed in/);
  await new Promise((resolve) => setTimeout(resolve, 450));
  expect(core.sent("canvas_upsert_node")).toEqual([]);
});

test("the New agent form takes the first task, and gives it back if the agent cannot start", async () => {
  core.on.agent_structured_spawn = () => { throw new Error("claude is not signed in"); };
  await openApp();
  await clickWhenReady("button", "Configure new agent");
  const prompt = await screen.findByLabelText("Initial agent prompt");
  await waitFor(() => expect(document.activeElement).toBe(prompt));
  fireEvent.change(prompt, { target: { value: "Fix the login page" } });
  await userEvent.type(prompt, "{Enter}");
  await waitFor(() => expect(core.sent("agent_structured_spawn")).toHaveLength(1));
  expect(core.sent("agent_structured_spawn")[0].req).toMatchObject({ intent: "code", prompt: expect.stringContaining("Fix the login page") });
  await screen.findByText(/claude is not signed in/);
  expect(await screen.findByLabelText<HTMLTextAreaElement>("Initial agent prompt")).toHaveProperty("value", "Fix the login page");
});

test("two agents started in one project get different callsigns", async () => {
  await openApp();
  await clickWhenReady("button", "Quick start Claude Code");
  await waitFor(() => expect(core.sent("canvas_upsert_node")).not.toEqual([]));
  await clickWhenReady("button", "Quick start Claude Code");
  await waitFor(() => expect(core.sent("agent_structured_spawn")).toHaveLength(2));
  const [first, second] = core.sent("agent_structured_spawn").map(({ req }) => req.nodeTitle);
  expect(first).toBeTruthy();
  expect(second).not.toBe(first);
});

test("a shell's pane appears at once and is taken away if the shell cannot start", async () => {
  const start = gate();
  core.on.pty_spawn = async () => { await start.opened; throw new Error("no shell found"); };
  await openApp();
  await clickWhenReady("button", "New pane");
  await userEvent.click(await screen.findByRole("menuitem", { name: /New shell/ }));
  await waitFor(() => expect(panes()).toHaveLength(1));
  start.open();
  await screen.findByText(/no shell found/);
  expect(panes()).toHaveLength(0);
});

test.each([["Note", "markdown_note"], ["Checklist", "task_checklist"], ["Browser Preview", "browser_preview"]])("New pane can add a %s", async (name, kind) => {
  await openApp();
  await clickWhenReady("button", "New pane");
  await userEvent.click(await screen.findByRole("menuitem", { name }));
  await waitFor(() => expect(core.sent("canvas_upsert_node").map(({ node }) => node.kind)).toContain(kind));
  expect(panes()).toHaveLength(1);
});

test("choosing a split makes the layout manual, and Smart arrange makes it automatic again", async () => {
  await openWithAgent();
  await clickWhenReady("button", "New pane");
  await userEvent.click(await screen.findByRole("menuitem", { name: /Shell split down/ }));
  await waitFor(() => expect(core.sent("canvas_layout_save").at(-1)?.layout).toMatchObject({ mode: "manual", root: { axis: "rows" } }));
  await clickWhenReady("button", "New pane");
  await userEvent.click(await screen.findByRole("menuitem", { name: /Smart arrange/ }));
  await waitFor(() => expect(core.sent("canvas_layout_save").at(-1)?.layout).toMatchObject({ mode: "auto" }));
});

test("closing a pane ends its session before the pane is deleted", async () => {
  await openWithAgent();
  await clickWhenReady("button", "Close pane Atlas");
  await waitFor(() => expect(pane("agent")).toBeNull());
  expect(core.sent("session_kill")).toEqual([{ sessionId: "session-agent", terminationReason: "completed" }]);
  const [kill, remove] = core.order("session_kill", "canvas_delete_node");
  expect(kill).toBeGreaterThan(-1);
  expect(kill).toBeLessThan(remove);
});

test("a pane stays when its session cannot be ended", async () => {
  core.on.session_kill = () => { throw new Error("process is stuck"); };
  await openWithAgent();
  await clickWhenReady("button", "Close pane Atlas");
  await screen.findByText(/process is stuck/);
  expect(pane("agent")).toBeTruthy();
  expect(core.sent("canvas_delete_node")).toEqual([]);
});

test("closing a working agent asks first", async () => {
  await openWithAgent({ status: "running", chatMessages: [{ id: "m", role: "user", kind: "message", text: "Go" }] }, { status: "running" });
  await clickWhenReady("button", "Close pane Atlas");
  await userEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  expect(core.sent("session_kill")).toEqual([]);
  expect(pane("agent")).toBeTruthy();
});

test("a message to a disconnected agent resumes its session and sends the message", async () => {
  await openWithAgent({ sessionId: "", lastSessionId: "session-agent", status: "disconnected" }, { status: "disconnected" });
  await userEvent.type(await screen.findByLabelText("Agent prompt"), "Carry on{Enter}");
  await waitFor(() => expect(core.sent("agent_structured_spawn")).toHaveLength(1));
  expect(core.sent("agent_structured_spawn")[0].req).toMatchObject({ nodeId: "agent", resumeSessionId: "session-agent", prompt: "Carry on", cwd: "/repo" });
  expect(core.sent("session_prompt_submit")).toEqual([]);
  // The transcript lives in the database. The canvas keeps only a short preview.
  await waitFor(() => expect(core.node("agent")?.data).toMatchObject({ chatPreview: "Carry on", sessionId: "session-agent" }));
  expect(core.node("agent")?.data.chatMessages).toBeUndefined();
});

test("shell text before an agent's first message is not parsed as agent output", async () => {
  let reads = 0;
  core.on.session_transcript_page = ({ sessionId }) => {
    const text = ++reads < 3 ? "Welcome to zsh" : 'Welcome to zsh\n{"type":"system"}';
    return { sessionId, text, chunkCount: 1, totalChunkCount: 1, startSeq: 1, endSeq: 1, hasMore: false };
  };
  await openApp();
  await clickWhenReady("button", "Quick start Claude Code");
  await waitFor(() => expect(core.sent("agent_protocol_parse")).not.toEqual([]));
  expect(reads).toBeGreaterThanOrEqual(3);
  for (const parse of core.sent("agent_protocol_parse")) expect(JSON.stringify(parse)).toContain("system");
});

test("canvases can be added and renamed", async () => {
  await openApp();
  await clickWhenReady("button", "New canvas");
  await screen.findByRole("tab", { name: "Open canvas Canvas 2" });
  await clickWhenReady("button", "Canvas actions for Canvas 2");
  const name = await screen.findByRole("textbox", { name: "Canvas name" });
  await userEvent.clear(name);
  await userEvent.type(name, "Release{Enter}");
  await screen.findByRole("tab", { name: "Open canvas Release" });
  expect(core.sent("canvas_rename")).toEqual([{ canvasId: "canvas-2", name: "Release" }]);
});

test("a canvas is deleted only after confirmation, and never the last one", async () => {
  core.canvases = [canvas(), canvas({ id: "second", name: "Second" })];
  await openApp();
  await clickWhenReady("button", "Canvas actions for Canvas 1");
  await userEvent.click(await screen.findByRole("button", { name: "Delete canvas" }));
  const dialog = await screen.findByRole("alertdialog");
  expect(core.sent("canvas_delete")).toEqual([]);
  await userEvent.click(within(dialog).getAllByRole("button").at(-1)!);
  await waitFor(() => expect(core.sent("canvas_delete")).toEqual([{ canvasId: "canvas" }]));
  await waitFor(() => expect(screen.queryByRole("tab", { name: "Open canvas Canvas 1" })).toBeNull());
  await clickWhenReady("button", "Canvas actions for Second");
  expect((await screen.findByRole("button", { name: "Delete canvas" }) as HTMLButtonElement).disabled).toBe(true);
});

test("an agent the core starts gets a pane, without taking the keyboard, and loses it when the core closes it", async () => {
  core.setPlan([task()]);
  await openWithAgent();
  core.canvases[0].nodes.push(agentNode({ id: "worker", title: "Vega", data: { sessionId: "session-worker" } }));
  core.emit("ops:agent-started", { projectId: "project", canvasId: "canvas", nodeId: "worker", sessionId: "session-worker" });
  await waitFor(() => expect(pane("worker")).toBeTruthy());
  expect(pane("agent")!.classList.contains("focused")).toBe(true);
  core.emit("ops:agent-closed", { projectId: "project", canvasId: "canvas", nodeId: "worker" });
  await waitFor(() => expect(pane("worker")).toBeNull());
  expect(pane("agent")).toBeTruthy();
  // The core did both; the shell must not repeat either.
  expect(core.sent("agent_structured_spawn")).toEqual([]);
  expect(core.sent("session_kill")).toEqual([]);
});

test("an agent started in another project does not open a pane here", async () => {
  await openWithAgent();
  const reads = core.sent("canvas_get").length;
  core.emit("ops:agent-started", { projectId: "other", canvasId: "elsewhere", nodeId: "worker", sessionId: "s" });
  expect(core.sent("canvas_get")).toHaveLength(reads);
  expect(panes()).toHaveLength(1);
});

test("a Plan the core saved is shown at once, and a blocked agent keeps its task", async () => {
  core.setPlan([task()]);
  await openApp();
  const blocked = { columnId: "review", lastNote: "Which database?", assignee: "Vega", assigneeIds: ["worker"], agentStatuses: { worker: "blocked" } };
  core.setPlan([task(blocked)]);
  core.emit("ops:plan-changed", { projectId: "project", revision: 2 });
  await waitFor(() => expect(opsStateRef.current.cards[0]).toMatchObject(blocked));
  expect(opsStateRef.current.cards[0].report).toBeUndefined();
});

const inTitleBar = () => within(screen.getByRole("group", { name: "Project mode" }));
/** Starts the first ready task. Plan opens on Run, which lists them. */
async function startTask() {
  await userEvent.click(inTitleBar().getByRole("button", { name: "Plan" }));
  await userEvent.click((await screen.findAllByRole("button", { name: "Start" }))[0]);
}
const worktree = { worktree: { path: "/repo-task", branch: "wheeljack/task" }, cwd: "/repo-task", baseCommit: "base" };

test("a task's agent starts in its own worktree, which is recorded first", async () => {
  core.setPlan([task()]);
  core.on.git_worktree_create = () => worktree;
  await openApp();
  await startTask();
  await waitFor(() => expect(core.sent("agent_structured_spawn")).toHaveLength(1));
  const { req } = core.sent("agent_structured_spawn")[0];
  expect(req).toMatchObject({ cwd: "/repo-task", taskId: "task" });
  expect(req.prompt).toContain("Build it");
  // By the time the agent runs, the saved Plan already says who works where.
  const before = core.calls.slice(0, core.order("agent_structured_spawn")[0]);
  const saved = before.filter(({ command }) => command === "ops_project_state_save").at(-1)!.payload.state.cards[0];
  expect(saved).toMatchObject({ assigneeIds: [req.nodeId], taskLane: { cwd: "/repo-task", branch: "wheeljack/task" } });
  await waitFor(() => expect(core.node(req.nodeId)?.data).toMatchObject({ taskId: "task", autoCloseTaskAgent: true }));
});

test("if the core started the task first, a manual start backs off", async () => {
  core.setPlan([task()]);
  await openApp();
  core.setPlan([task({ columnId: "active", assignee: "Vega", assigneeIds: ["theirs"], agentStatuses: { theirs: "running" } })]);
  await startTask();
  await screen.findByText(/Another agent has already started this task/);
  expect(core.sent("git_worktree_create")).toEqual([]);
  expect(core.sent("agent_structured_spawn")).toEqual([]);
  await waitFor(() => expect(core.plan!.state.cards[0].assigneeIds).toEqual(["theirs"]));
  expect(opsStateRef.current.cards[0].assigneeIds).toEqual(["theirs"]);
});

test("a task whose worktree was moved to another branch does not start an agent", async () => {
  core.setPlan([task({ taskLane: { kind: "git-worktree", worktreePath: "/repo-task", cwd: "/repo-task", branch: "wheeljack/task", baseCommit: "base" } })]);
  await openApp();
  await startTask();
  await screen.findByText(/is missing or points at a different worktree/);
  expect(core.sent("agent_structured_spawn")).toEqual([]);
});

test("a failed Plan save is reported and the edit stays on screen", async () => {
  core.setPlan([task()]);
  core.on.ops_project_state_save = () => { throw new Error("disk is full"); };
  await openApp();
  await startTask();
  await screen.findAllByText(/Could not save task state: disk is full/);
  expect(core.sent("agent_structured_spawn")).toEqual([]);
});

test("a hand edit and a change by the core are both kept", async () => {
  core.setPlan([task(), task({ id: "other", title: "Other" })]);
  core.on.git_worktree_create = () => worktree;
  await openApp();
  core.setPlan([task(), task({ id: "other", title: "Other", columnId: "active", assignee: "Vega", assigneeIds: ["theirs"], agentStatuses: { theirs: "running" } })]);
  await startTask();
  await waitFor(() => expect(core.sent("agent_structured_spawn")).toHaveLength(1));
  const [mine, theirs] = core.plan!.state.cards;
  expect(mine.assigneeIds).toEqual([core.sent("agent_structured_spawn")[0].req.nodeId]);
  expect(theirs).toMatchObject({ columnId: "active", assigneeIds: ["theirs"] });
});

test("leftover task worktrees are cleaned up once, sparing those still in use", async () => {
  const lane = { kind: "git-worktree", worktreePath: "/in-use", cwd: "/in-use", branch: "wheeljack/task", baseCommit: "base" };
  core.setPlan([task({ taskLane: lane }), task({ id: "closed", taskLane: { ...lane, worktreePath: "/closed", closedAt: "2026-01-01T00:00:00Z" } })]);
  await openApp();
  await waitFor(() => expect(core.sent("git_task_workspaces_cleanup")).toEqual([{ req: { projectPath: "/repo", protectedPaths: ["/in-use"] } }]));
  expect(core.sent("agent_structured_spawn")).toEqual([]);
});

test("a project without a plan has none written for it", async () => {
  await openApp();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(core.sent("ops_project_state_save")).toEqual([]);
  expect(core.sent("coordination_board_sync")).toEqual([]);
});

test("switching to a project that cannot be opened returns to where you were", async () => {
  core.projects = [project(), project({ id: "broken", name: "Broken", path: "/broken" })];
  await openWithAgent();
  const list = core.on.canvas_list_project;
  core.on.canvas_list_project = ({ projectId }) => {
    if (projectId === "broken") throw new Error("database is locked");
    return list ? list({ projectId }) : core.canvases;
  };
  await userEvent.click(await screen.findByRole("button", { name: /Broken/ }));
  await screen.findByText(/database is locked/);
  await waitFor(() => expect(pane("agent")).toBeTruthy());
  expect(projectRef.current?.id).toBe("project");
});

test("the first agent of the guide opens in Work, and Home returns if it cannot start", async () => {
  core.settings.desktopOnboardingVersion = 0;
  const start = gate();
  core.on.agent_structured_spawn = async () => { await start.opened; throw new Error("claude is not signed in"); };
  startApp();
  await clickWhenReady("button", /Start/);
  await screen.findByRole("tab", { name: "Open canvas Canvas 1" });
  start.open();
  await screen.findByText(/claude is not signed in/);
  await waitFor(() => expect(screen.queryByRole("tab", { name: "Open canvas Canvas 1" })).toBeNull());
  expect(core.settings.desktopOnboardingVersion).toBe(0);
});

test("turning pickup on shows at once, and goes back if the core refuses", async () => {
  core.setPlan([task()]);
  let refuse!: (cause: Error) => void;
  core.on.ops_scheduler_configure = () => new Promise((_resolve, reject) => { refuse = reject; });
  await openApp();
  await userEvent.click(inTitleBar().getByRole("button", { name: "Plan" }));
  const pickup = await screen.findByRole("switch", { name: "Autonomous pickup" });
  expect(pickup.getAttribute("aria-checked")).toBe("false");
  await userEvent.click(pickup);
  expect(pickup.getAttribute("aria-checked")).toBe("true");
  await waitFor(() => expect(core.sent("ops_scheduler_configure")).toHaveLength(1));
  refuse(new Error("database is locked"));
  await screen.findByText(/Could not resume autonomous pickup: database is locked/);
  expect(pickup.getAttribute("aria-checked")).toBe("false");
});

test("one agent recovers every approved task from before automatic reconciliation", async () => {
  const approved = (id: string) => task({
    id, title: id, columnId: "review",
    verificationRun: { sessionId: "check", command: "bun test", worktreePath: "/w", cwd: "/w", baseCommit: "base", status: "passed", startedAt: "2026-01-01T00:00:00Z", exitCode: 0, snapshotId: "snap" },
    events: [{ id: `verdict-${id}`, kind: "review", timestamp: "2026-01-01T00:00:00Z", message: "REVIEW VERDICT: APPROVED" }],
  });
  core.setPlan([approved("first"), approved("second")]);
  await openApp();
  await waitFor(() => expect(core.sent("agent_structured_spawn")).toHaveLength(1));
  const { prompt } = core.sent("agent_structured_spawn")[0].req;
  expect(prompt).toContain('"id": "first"');
  expect(prompt).toContain('"id": "second"');
  expect(prompt).toContain("Never reset, discard, or overwrite work.");
  await waitFor(() => expect(core.plan!.state.cards.every((card: { reconciliation: { message: string } }) => card.reconciliation.message.startsWith("Project recovery is running"))).toBe(true));
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(core.sent("agent_structured_spawn")).toHaveLength(1);
});
