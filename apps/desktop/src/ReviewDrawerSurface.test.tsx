import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ReviewDrawerSurface } from "./ParitySurfaces";
import type { OpsCard } from "./types";

test("shows worker evidence and exposes a repair action only for an intervention", () => {
  const evidence = "Tests passed and the implementation was committed.";
  const reviewCard: OpsCard = {
    id: "review-long-feedback",
    columnId: "review",
    title: "Long review feedback",
    detail: "Keep the review action reachable.",
    assignee: "Reviewer",
    priority: "normal",
    assigneeIds: [],
    agentStatuses: {},
    expectedFiles: [],
    lastNote: "",
    report: { status: "reported", summary: "Implementation complete", evidence, checks: ["bun run test — failed", "lint — passed"], risks: [], reportedAt: "2026-08-23T10:00:00Z" },
    reconciliation: { status: "needs_human", attempts: 3, message: "Integration conflict needs intervention.", updatedAt: "2026-08-23T10:01:00Z" },
  };

  render(<ReviewDrawerSurface
    reviewCard={reviewCard}
    reviewEvidenceReady={false}
    reviewEvidenceMessage="Review evidence is incomplete."
    hasFileConflict={false}
    verificationBusy={false}
    onClose={() => undefined}
    onReviewAction={async () => undefined}
    onStartReviewer={async () => true}
    onRunVerification={async () => undefined}
    onCancelVerification={async () => undefined}
    onViewVerificationOutput={async () => undefined}
    onRequestChanges={async () => true}
    onUpdateContract={() => undefined}
  />);

  expect(screen.getByText(evidence)).toBeTruthy();
  const report = screen.getByRole("article", { name: reviewCard.title });
  expect(screen.getByText("Worker-reported checks")).toBeTruthy();
  expect(screen.getByText("bun run test — failed")).toBeTruthy();
  expect(screen.getByText("lint — passed")).toBeTruthy();
  expect(report.querySelector('[data-passed], [data-tone="success"]')).toBeNull();
  expect(screen.getByText("Integration conflict needs intervention.")).toBeTruthy();
  expect(screen.getByRole("textbox", { name: "Task feedback" })).toBeTruthy();
  expect((screen.getByRole("button", { name: "Send repair task" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByRole("button", { name: "Accept and reconcile" })).toBeNull();
});

test.each([
  ["passed", 0, "current", "Passed"],
  ["passed", 0, "previous", "Stale"],
  ["failed", 1, "current", "Failed"],
] as const)("shows a %s run with exit code %s on the %s snapshot as %s", (status, exitCode, snapshotId, label) => {
  const lane = { worktreePath: "/repo-task", cwd: "/repo-task", baseCommit: "base" };
  const reviewCard: OpsCard = {
    id: "verified", columnId: "review", title: "Review test", detail: "", assignee: "Worker",
    priority: "normal", assigneeIds: [], agentStatuses: {}, expectedFiles: [], lastNote: "",
    verificationCommand: "bun test", reviewPolicy: "human",
    report: { status: "reported", summary: "Ready", evidence: "Committed.", checks: [], risks: [], reportedAt: "2026-08-23T10:00:00Z" },
    taskLane: { ...lane, kind: "git-worktree", branch: "task" },
    verificationRun: { ...lane, status, exitCode, snapshotId, command: "bun test", sessionId: "run", startedAt: "2026-08-23T10:00:00Z", message: exitCode ? "Test failed on line 23." : undefined },
  };
  render(<ReviewDrawerSurface
    reviewCard={reviewCard}
    reviewEvidenceReady
    reviewEvidenceMessage="No changes."
    evidence={{ ...lane, scope: "task", isRepo: true, branch: "task", changedFiles: [], text: "", truncated: false, snapshotId: "current" }}
    onClose={() => undefined}
    onReviewAction={async () => undefined}
    onRequestChanges={async () => true}
  />);

  expect(screen.getByText("bun test")).toBeTruthy();
  expect(screen.getByText(label)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Accept and reconcile" }) as HTMLButtonElement).disabled).toBe(label !== "Passed");
  if (label === "Stale") expect(screen.getByText("Task snapshot changed")).toBeTruthy();
  if (label === "Failed") expect(screen.getByText("Test failed on line 23.")).toBeTruthy();
  if (label !== "Passed") expect(screen.queryByText("Passed")).toBeNull();
});

test("keeps the last successful run visible after integration removes the worktree", () => {
  const now = "2026-08-23T10:00:00Z";
  const lane = { worktreePath: "/repo-task", cwd: "/repo-task", baseCommit: "base" };
  const reviewCard: OpsCard = {
    id: "integrated", columnId: "done", title: "Finished", detail: "", assignee: "Worker",
    priority: "normal", assigneeIds: [], agentStatuses: {}, expectedFiles: [], lastNote: "",
    verificationCommand: "bun test", reviewPolicy: "human",
    taskLane: { ...lane, kind: "git-worktree", branch: "task", closedAt: now },
    verificationRun: { ...lane, status: "passed", exitCode: 0, snapshotId: "merged", command: "bun test", sessionId: "run", startedAt: now },
    report: { status: "reported", summary: "Ready", evidence: "Committed.", checks: [], risks: [], reportedAt: now },
    reconciliation: { status: "integrated", attempts: 1, message: "Merged.", updatedAt: now },
  };
  render(<ReviewDrawerSurface reviewCard={reviewCard} reviewEvidenceReady={false} reviewEvidenceMessage="Closed"
    onClose={() => undefined} onReviewAction={async () => undefined} onRequestChanges={async () => true} />);
  expect(screen.getByText("Passed")).toBeTruthy();
  expect(screen.queryByText("Stale")).toBeNull();
  expect(screen.queryByRole("button", { name: "Accept and reconcile" })).toBeNull();
});

test("runs the displayed command once by default and scopes opt-in to that command", async () => {
  const user = userEvent.setup();
  const onRunVerification = vi.fn(async () => undefined);
  const card: OpsCard = {
    id: "pending", columnId: "review", title: "Pending task", detail: "", assignee: "Worker",
    priority: "normal", assigneeIds: [], agentStatuses: {}, expectedFiles: [], lastNote: "",
    verificationCommand: "bun test",
    report: { status: "reported", summary: "Ready", evidence: "Committed.", checks: [], risks: [], reportedAt: "2026-08-23T10:00:00Z" },
    reconciliation: { status: "needs_human", reason: "verification", attempts: 0, message: "Run checks.", updatedAt: "2026-08-23T10:01:00Z" },
  };
  const onReviewAction = vi.fn(async () => undefined);
  const onViewVerificationOutput = vi.fn(async () => undefined);
  const onCancelVerification = vi.fn(async () => { throw new Error("Could not stop the check."); });
  const drawer = (reviewCard: OpsCard) => <ReviewDrawerSurface
    reviewCard={reviewCard}
    projectPath="/repo"
    reviewEvidenceReady
    reviewEvidenceMessage="Shared checkout."
    onClose={() => undefined}
    onReviewAction={onReviewAction}
    onRequestChanges={async () => true}
    onRunVerification={onRunVerification}
    onViewVerificationOutput={onViewVerificationOutput}
    onCancelVerification={onCancelVerification}
  />;
  const { rerender } = render(drawer(card));
  expect(screen.getByText("bun test")).toBeTruthy();
  expect(screen.getByText("/repo")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Retry reconciliation" })).toBeNull();
  expect(screen.getByRole("button", { name: "Send repair task" })).toBeTruthy();
  const run = screen.getByRole("button", { name: "Run verification" });
  await user.click(run);
  expect(onRunVerification).toHaveBeenCalledWith(card, false);
  await user.click(screen.getByRole("checkbox", { name: /Auto-run this command/ }));
  await user.click(run);
  expect(onRunVerification).toHaveBeenCalledWith(card, true);
  rerender(drawer({ ...card, verificationCommand: "bun run build" }));
  expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("false");

  const running: OpsCard = { ...card, reconciliation: { ...card.reconciliation!, status: "queued" }, verificationRun: {
    status: "running", command: "bun test", sessionId: "run", cwd: "/repo", worktreePath: "", baseCommit: "", startedAt: "2026-08-23T10:00:00Z",
  } };
  rerender(drawer(running));
  expect((screen.getByRole("button", { name: "Run verification" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  await user.click(screen.getByRole("button", { name: "View output" }));
  expect(onViewVerificationOutput).toHaveBeenCalledWith(running);
  await user.click(screen.getByRole("button", { name: "Stop verification" }));
  expect(onCancelVerification).toHaveBeenCalledWith(running);
  expect((await screen.findByRole("alert")).textContent).toBe("Could not stop the check.");

  rerender(drawer({ ...card, verificationCommand: undefined, taskLane: {
    kind: "git-worktree", worktreePath: "/repo-task", cwd: "/repo-task", branch: "task", baseCommit: "base",
  } }));
  expect(screen.getByText(/Edit contract in Plan/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Accept without verification" })).toBeNull();
  rerender(drawer({ ...card, verificationCommand: undefined }));
  await user.click(screen.getByRole("button", { name: "Accept without verification" }));
  expect(onReviewAction).toHaveBeenCalledWith(true);
});

test("offers a direct reconciliation retry when only the target checkout was dirty", () => {
  const reviewCard: OpsCard = {
    id: "target-dirty",
    columnId: "review",
    title: "Target dirty",
    detail: "Retry after the opened checkout is clean.",
    taskLane: { kind: "git-worktree", worktreePath: "/repo-task", cwd: "/repo-task", branch: "task", baseCommit: "base" },
    assignee: "Worker",
    priority: "normal",
    assigneeIds: [],
    agentStatuses: {},
    expectedFiles: [],
    lastNote: "",
    report: { status: "reported", summary: "Complete", evidence: "Committed.", checks: [], risks: [], reportedAt: "2026-08-23T10:00:00Z" },
    reconciliation: {
      status: "needs_human",
      attempts: 1,
      message: "The opened checkout has local changes.",
      reason: "target_dirty",
      updatedAt: "2026-08-23T10:01:00Z",
    },
  };

  render(<ReviewDrawerSurface
    reviewCard={reviewCard}
    reviewEvidenceReady={false}
    reviewEvidenceMessage="Review evidence is incomplete."
    hasFileConflict={false}
    verificationBusy={false}
    onClose={() => undefined}
    onReviewAction={async () => undefined}
    onStartReviewer={async () => true}
    onRunVerification={async () => undefined}
    onCancelVerification={async () => undefined}
    onViewVerificationOutput={async () => undefined}
    onRequestChanges={async () => true}
    onUpdateContract={() => undefined}
  />);

  expect(screen.getByRole("button", { name: "Retry reconciliation" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Send repair task" })).toBeNull();
});
