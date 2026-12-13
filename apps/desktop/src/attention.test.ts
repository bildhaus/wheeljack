import { deriveAttention, needsAttention, pendingAgentInteraction } from "./attention";
import { promptDelivery } from "./testFixtures";
import type { ActivityEvent, OpsState, PaneRuntime } from "./types";

const runtime = (nodeId: string, status: string): PaneRuntime => ({
  nodeId,
  sessionId: `session-${nodeId}`,
  historySessionId: `session-${nodeId}`,
  adapterId: "codex-cli",
  structured: true,
  status,
  transcript: "",
  structuredLines: [],
  messages: [],
});

const opsState: OpsState = {
  version: 2,
  columns: [
    { id: "queued", title: "Ready", role: "queued" },
    { id: "active", title: "Running", role: "active" },
    { id: "review", title: "Verifying", role: "review" },
    { id: "done", title: "Done", role: "done" },
  ],
  cards: [
    {
      id: "task-runtime",
      columnId: "active",
      title: "Fix streaming",
      detail: "",
      assignee: "Codex",
      priority: "normal",
      assigneeIds: ["node-1"],
      agentStatuses: { "node-1": "needs_input" },
      expectedFiles: [],
      lastNote: "",
    },
    {
      id: "task-review",
      columnId: "review",
      title: "Review release",
      detail: "",
      assignee: "Codex",
      priority: "normal",
      assigneeIds: ["node-2"],
      agentStatuses: { "node-2": "completed" },
      expectedFiles: [],
      lastNote: "",
    },
  ],
  prd: "",
  tdd: "",
  eventCursors: {},
};

test("deduplicates runtime and activity attention by its exact destination", () => {
  const runtimes = [runtime("node-1", "needs_input"), runtime("node-2", "completed")];
  runtimes[0].statusSummary = "Answer required";
  const activity: ActivityEvent[] = [{
    id: 1,
    sessionId: "session-node-1",
    seq: 1,
    kind: "agent",
    status: "needs_input",
    message: "Agent asked a question",
    payload: { nodeId: "node-1", taskId: "task-runtime" },
    isRead: false,
    createdAt: "2026-07-29T10:00:00Z",
    nodeId: "node-1",
  }];

  const items = deriveAttention({ runtimes, activity, opsState });

  expect(items).toHaveLength(2);
  expect(items.find((item) => item.title === "Fix streaming")).toMatchObject({
    id: "ops:task-runtime",
    sources: expect.arrayContaining(["ops", "runtime", "activity"]),
    runtimeNodeId: "node-1",
    activityIds: [1],
    target: { kind: "ops", cardId: "task-runtime" },
  });
  expect(items.find((item) => item.title === "Review release")).toMatchObject({
    id: "review:task-review",
    sources: expect.arrayContaining(["ops", "review"]),
    target: { kind: "review", cardId: "task-review" },
  });
});

test("keeps live file-conflict coordination out of the attention inbox", () => {
  const coordinatingState: OpsState = {
    ...opsState,
    cards: [
      { ...opsState.cards[0], id: "task-one", assigneeIds: ["node-1"], expectedFiles: ["src/App.tsx"] },
      { ...opsState.cards[0], id: "task-two", assigneeIds: ["node-2"], expectedFiles: ["src/App.tsx"] },
    ],
  };

  expect(deriveAttention({
    runtimes: [runtime("node-1", "running"), runtime("node-2", "running")],
    activity: [],
    opsState: coordinatingState,
  })).toEqual([]);

  expect(deriveAttention({
    runtimes: [runtime("node-1", "needs_input"), runtime("node-2", "running")],
    activity: [],
    opsState: coordinatingState,
  }).map((item) => item.title)).toEqual(["Fix streaming"]);
});

test("recognizes every actionable status used by the shell", () => {
  expect(["needs_input", "failed", "disconnected", "blocked", "review"].every(needsAttention)).toBe(true);
  expect(needsAttention("completed")).toBe(false);
});

test("finds only the unresolved interaction in the current turn", () => {
  const previous = { id: "old", role: "system", kind: "approval", text: "old" } as const;
  const current = { id: "new", role: "system", kind: "question", text: "new" } as const;
  expect(pendingAgentInteraction([
    previous,
    { id: "answer", role: "user", kind: "message", text: "done" },
    current,
  ])).toEqual(current);
  expect(pendingAgentInteraction([
    previous,
    { id: "answer", role: "user", kind: "message", text: "done" },
    { ...current, interactionState: "answered" },
  ])).toBeUndefined();
});

test("keeps concurrent interactions visible across recorded responses", () => {
  const previous = { id: "first", role: "system", kind: "approval", text: "first" } as const;
  expect(pendingAgentInteraction([
    previous,
    { id: "second", role: "system", kind: "approval", text: "second", interactionState: "approved" },
    { id: "response", role: "user", kind: "interaction_response", text: "Approved" },
  ])).toEqual(previous);
});

test("a queued follow-up does not hide the current question before delivery", () => {
  const question = { id: "first", role: "system", kind: "question", text: "Branch?" };
  const followUp = { id: "next", role: "user", kind: "message", text: "Test the build" };
  expect(pendingAgentInteraction([question, { ...followUp, deliveryState: "queued" }])).toBe(question);
  expect(pendingAgentInteraction([question, { ...followUp, deliveryState: "delivered" }])).toBeUndefined();
});

test("keeps the owning session on historical pane attention", () => {
  const items = deriveAttention({
    runtimes: [],
    opsState: { ...opsState, cards: [] },
    activity: [{
      id: 2,
      sessionId: "session-other-project",
      seq: 1,
      kind: "agent",
      status: "needs_input",
      message: "Answer required",
      payload: { nodeId: "node-other-project" },
      isRead: false,
      createdAt: "2026-07-29T11:00:00Z",
      nodeId: "node-other-project",
    }],
  });

  expect(items[0]?.target).toEqual({
    kind: "pane",
    nodeId: "node-other-project",
    sessionId: "session-other-project",
  });
});

test("uses a durable label for unassigned runtime attention", () => {
  const items = deriveAttention({
    runtimes: [runtime("node-internal", "needs_input")],
    activity: [],
    opsState: { ...opsState, cards: [] },
    nodes: { "node-internal": { title: "Atlas" } },
  });

  expect(items[0]?.title).toBe("Atlas");
  expect(items[0]?.title).not.toContain("node-internal");
});

test.each(["failed", "blocked", "indeterminate"] as const)("surfaces a %s prompt until resolved, separately from the task", (state) => {
  const agent = runtime("node-1", "running");
  const first = promptDelivery({
    id: "one", sessionId: agent.sessionId, seq: 1, mode: "next", state,
    revision: 1, attempts: 1, createdAt: "", updatedAt: "2026-08-28T00:00:01Z",
  });
  const next = { ...first, id: "two", seq: 2, state: "queued" as const };
  agent.promptDeliveries = [first, next];
  const derive = () => deriveAttention({ runtimes: [agent], activity: [], opsState: { ...opsState, cards: [opsState.cards[0]] } });
  expect(derive()).toMatchObject([{
    title: "Fix streaming",
    detail: expect.stringContaining("1 waiting"),
    sources: ["queue"],
    target: { kind: "pane", nodeId: agent.nodeId, sessionId: agent.sessionId },
  }]);
  agent.promptDeliveries = [next];
  expect(derive()).toEqual([]);
});

test("shows only unfinished tasks waiting on hard dependencies", () => {
  const task = opsState.cards[0];
  const waiting = { ...task, id: "waiting", title: "Publish", columnId: "queued", assigneeIds: [], dependencyIds: [task.id] };
  const cards = [{ ...task, id: "previous", title: "Previous task", columnId: "done" }, task, waiting,
    { ...waiting, id: "done", title: "Finished", columnId: "done" },
    { ...waiting, id: "soft", title: "Optional", dependencyKinds: { [task.id]: "soft" as const } },
  ];
  const items = deriveAttention({ runtimes: [runtime("node-1", "needs_input")], activity: [], opsState: { ...opsState, cards } });
  expect(items).toHaveLength(1);
  expect(items[0].waitingTasks).toEqual(["Publish"]);
});

test("restored queues keep separate destinations after live session IDs are cleared", () => {
  const agents = ["one", "two"].map((id) => {
    const agent = runtime(id, "disconnected");
    const first = promptDelivery({
      id, sessionId: agent.sessionId, seq: 1, mode: "next", state: "indeterminate",
      revision: 1, attempts: 1, createdAt: "", updatedAt: "",
    });
    agent.sessionId = "";
    agent.promptDeliveries = [first, { ...first, id: id + "-next", seq: 2, state: "blocked" }];
    return agent;
  });
  const queues = deriveAttention({ runtimes: agents, activity: [], opsState })
    .filter((item) => item.sources.includes("queue"));
  expect(queues).toHaveLength(2);
  for (const agent of agents) {
    expect(queues.find((item) => item.runtimeNodeId === agent.nodeId)).toMatchObject({
      target: { kind: "pane", nodeId: agent.nodeId, sessionId: agent.historySessionId },
      detail: expect.stringContaining("1 waiting"),
    });
  }
});
