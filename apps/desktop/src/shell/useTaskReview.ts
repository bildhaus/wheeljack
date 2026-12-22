import { useEffect, useRef, useState } from "react";
import { callCore } from "../core";
import { type OpsAgentRole, appendOpsTaskEvent, applyOpsOrchestration } from "../opsCoordination";
import { workspacePathsEqual } from "../opsOrchestration";
import { opsVerificationApproval, opsVerificationPassed } from "../opsPresence";
import { opsStateRef } from "../state/opsStore";
import { projectRef } from "../state/workspaceStore";
import type { GitWorktreeReview, OpsCard, OpsReviewEvidence, OpsState, Project } from "../types";
import { useEventCallback } from "../useEventCallback";
import { message } from "../values";

interface TaskReviewDeps {
  opsState: OpsState;
  persistOpsImmediately: (change: (current: OpsState) => OpsState, waitForProjection?: boolean) => Promise<OpsState>;
  refreshPlan: () => Promise<void>;
  project: Project | undefined;
  ensureOpsTaskLane: (card: OpsCard) => Promise<{ cwd: string; worktreePath?: string; sharedNonGit: boolean; }>;
  opsCardHasFileConflict: (card: OpsCard, state?: OpsState) => boolean;
  changeOps: (change: (current: OpsState) => OpsState) => void;
  startAgentForOpsTask: (card: OpsCard, prompt?: string, role?: OpsAgentRole, preserveTaskState?: boolean) => Promise<boolean>;
}

/** The review drawer: loads a task's evidence, runs its check, and approves or returns the work. */
export function useTaskReview({
  opsState, persistOpsImmediately, refreshPlan, project, ensureOpsTaskLane, opsCardHasFileConflict, changeOps,
  startAgentForOpsTask,
}: TaskReviewDeps) {
  const [reviewCard, setReviewCard] = useState<OpsCard>();
  const [reviewEvidenceReady, setReviewEvidenceReady] = useState(false);
  const [reviewEvidenceMessage, setReviewEvidenceMessage] = useState("");
  const [reviewEvidence, setReviewEvidence] = useState<OpsReviewEvidence>();
  const reviewCardRef = useRef<OpsCard | undefined>(undefined);
  const verificationOutputTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    setReviewCard((current) => current
      ? opsState.cards.find((card) => card.id === current.id)
      : current);
  }, [opsState]);
  reviewCardRef.current = reviewCard;

  const runVerification = async (card: OpsCard, remember: boolean) => {
    const active = projectRef.current;
    const command = card.verificationCommand;
    if (!active || !card.report || !command?.trim() || card.verificationRun?.status === "running") return;
    // The core checks the approval against the saved Plan, so save pending edits first.
    await persistOpsImmediately((current) => current);
    await callCore("ops_verification_start", {
      projectId: active.id, taskId: card.id, command, reportedAt: card.report.reportedAt, remember,
    });
    await refreshPlan();
  };

  const stopVerification = async (card: OpsCard) => {
    const active = projectRef.current;
    const run = card.verificationRun;
    if (!active || run?.status !== "running") return;
    await callCore("ops_verification_stop", { projectId: active.id, taskId: card.id, sessionId: run.sessionId });
    await refreshPlan();
  };

  const reviewedRun = opsState.cards.find((card) => card.id === reviewCard?.id)?.verificationRun;
  const reviewedRunKey = reviewedRun && `${reviewedRun.sessionId}:${reviewedRun.status}`;
  const reviewedRunRef = useRef<string | undefined>(undefined);
  const reloadReviewEvidence = useEventCallback(() => {
    const card = opsStateRef.current.cards.find((item) => item.id === reviewCard?.id);
    if (card) inspectOpsTask(card);
  });
  useEffect(() => {
    // A check that finishes while its task is under review changes what there is to review.
    if (reviewedRunRef.current?.endsWith(":running") && reviewedRunKey && !reviewedRunKey.endsWith(":running")) reloadReviewEvidence();
    reviewedRunRef.current = reviewedRunKey;
  }, [reviewedRunKey, reloadReviewEvidence]);

  const fetchOpsTaskReview = (card: OpsCard) => {
    const activeProject = projectRef.current;
    if (!activeProject || !card.taskLane || card.taskLane.closedAt) {
      throw new Error("Verification requires a registered, open task worktree.");
    }
    return callCore("git_worktree_review", {
      req: {
        projectPath: activeProject.path,
        worktreePath: card.taskLane.worktreePath,
        expectedBranch: card.taskLane.branch,
        baseCommit: card.taskLane.baseCommit,
      },
    });
  };

  const showTaskReviewEvidence = (card: OpsCard, result: GitWorktreeReview) => {
    setReviewEvidence({
      scope: "task",
      isRepo: true,
      branch: result.branch,
      changedFiles: result.changedFiles,
      text: result.text,
      truncated: result.truncated,
      worktreePath: card.taskLane!.worktreePath,
      baseCommit: result.baseCommit,
      snapshotId: result.snapshotId,
    });
    setReviewEvidenceMessage(
      result.truncated
        ? "Task diff capped at 200 KB. Inspect the worktree directly for the remainder."
        : result.changedFiles.length
          ? `${result.changedFiles.length} task file(s) changed from ${result.baseCommit.slice(0, 10)}.`
          : "Task worktree has no changes from its captured base.",
    );
    setReviewEvidenceReady(true);
  };

  const inspectOpsTask = (card: OpsCard) => {
    const currentCard = opsStateRef.current.cards.find((candidate) => candidate.id === card.id) ?? card;
    reviewCardRef.current = currentCard;
    setReviewCard(currentCard);
    setReviewEvidenceReady(false);
    setReviewEvidence(undefined);
    setReviewEvidenceMessage("Loading repository evidence...");
    if (!project) {
      setReviewEvidenceMessage("No project is open.");
      return;
    }
    if (currentCard.taskLane?.closedAt) {
      setReviewEvidenceMessage(`Task worktree was removed on ${currentCard.taskLane.closedAt}. Branch ${currentCard.taskLane.branch} was preserved.`);
      return;
    }
    void (currentCard.taskLane
      ? fetchOpsTaskReview(currentCard).then((result) => showTaskReviewEvidence(currentCard, result))
      : Promise.all([
          callCore("git_status", { path: project.path, includeWorktrees: false }),
          callCore("git_diff", { path: project.path }),
        ]).then(([status, diff]) => {
          setReviewEvidence({
            scope: "shared",
            isRepo: diff.isRepo,
            branch: status.branch,
            changedFiles: status.changedFiles,
            text: diff.text,
            truncated: diff.truncated,
          });
          setReviewEvidenceMessage(
            !diff.isRepo
              ? "Shared checkout (non-Git project). Review the agent handoff before approving."
              : diff.truncated
                ? "Shared-checkout diff capped at 200 KB and may include unrelated work."
                : status.changedFiles.length === 0
                  ? "Shared checkout has no tracked changes; unrelated work may still exist."
                  : `${status.changedFiles.length} shared-checkout file(s) on ${status.branch}; evidence may include unrelated work.`,
          );
          setReviewEvidenceReady(true);
        }))
      .catch((cause) => {
        setReviewEvidenceMessage(`Could not load review evidence: ${message(cause)}`);
        setReviewEvidenceReady(false);
      });
  };

  const reviewOpsTask = async (approved: boolean) => {
    if (!reviewCard) return;
    if (!approved) return;
    const currentCard = opsStateRef.current.cards.find((candidate) => candidate.id === reviewCard.id);
    if (currentCard?.report) {
      if (currentCard.verificationRun?.status === "running") return;
      if (currentCard.report.reportedAt !== reviewCard.report?.reportedAt
        || currentCard.verificationCommand !== reviewCard.verificationCommand
        || currentCard.verificationRun?.sessionId !== reviewCard.verificationRun?.sessionId) {
        inspectOpsTask(currentCard);
        return;
      }
      if (!currentCard.taskLane && !currentCard.verificationCommand?.trim()) {
        await persistOpsImmediately((current) => {
          const accepted = applyOpsOrchestration(current, currentCard.id, "complete");
          return { ...accepted, cards: accepted.cards.map((item) => item.id === currentCard.id
            ? { ...item, reconciliation: undefined } : item) };
        });
        setReviewCard(undefined);
        return;
      }
      if (currentCard.reviewPolicy === "human" && !opsVerificationPassed(currentCard, reviewEvidence?.snapshotId)) {
        setReviewEvidenceMessage("Run verification on the current task before accepting it.");
        return;
      }
      const timestamp = new Date().toISOString();
      const acceptedHumanPolicy = currentCard.reviewPolicy === "human";
      await persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((card) => card.id === currentCard.id
          ? appendOpsTaskEvent({
              ...card,
              verificationRun: acceptedHumanPolicy && card.verificationRun
                ? { ...card.verificationRun, humanAcceptedAt: timestamp } : card.verificationRun,
              reconciliation: {
                status: "queued",
                attempts: card.reconciliation?.attempts ?? 0,
                message: acceptedHumanPolicy ? "Human acceptance recorded; automatic reconciliation resumed." : "Reconciliation retry requested after the intervention was resolved.",
                updatedAt: timestamp,
              },
            }, {
              id: `manual:accept:${timestamp}`,
              kind: "review",
              timestamp,
              message: acceptedHumanPolicy ? "Human acceptance recorded" : "Reconciliation retry requested",
            })
          : card),
      }));
      setReviewCard(undefined);
      return;
    }
    if (!currentCard?.taskLane || currentCard.taskLane.closedAt) return;
    setReviewEvidenceReady(false);
    setReviewEvidenceMessage("Revalidating task snapshot before approval...");
    try {
      const workspace = await ensureOpsTaskLane(currentCard);
      if (workspace.sharedNonGit || !workspace.worktreePath) {
        throw new Error("Approval requires the registered task worktree.");
      }
      const validatedCard = {
        ...currentCard,
        taskLane: {
          ...currentCard.taskLane,
          worktreePath: workspace.worktreePath,
          cwd: workspace.cwd,
        },
      };
      const result = await fetchOpsTaskReview(validatedCard);
      showTaskReviewEvidence(validatedCard, result);
      const latest = opsStateRef.current.cards.find((candidate) => candidate.id === currentCard.id) ?? currentCard;
      const laneUnchanged = Boolean(
        latest.taskLane &&
        currentCard.taskLane &&
        latest.taskLane.branch === currentCard.taskLane.branch &&
        latest.taskLane.baseCommit === currentCard.taskLane.baseCommit &&
        workspacePathsEqual(latest.taskLane.worktreePath, currentCard.taskLane.worktreePath) &&
        workspacePathsEqual(latest.taskLane.cwd, currentCard.taskLane.cwd),
      );
      const approvalCard = laneUnchanged && latest.taskLane
        ? {
            ...latest,
            taskLane: {
              ...latest.taskLane,
              worktreePath: workspace.worktreePath,
              cwd: workspace.cwd,
            },
          }
        : latest;
      const approval = opsVerificationApproval(approvalCard, opsCardHasFileConflict(approvalCard), result.snapshotId);
      if (!approval.ready) {
        setReviewCard(approvalCard);
        setReviewEvidenceMessage(approvalCard.verificationRun?.status === "passed"
          ? `Verification stale: ${approval.reason}. Run verification again.`
          : `Approval blocked: ${approval.reason}.`);
        return;
      }
      changeOps((current) => applyOpsOrchestration(current, approvalCard.id, "approve"));
      setReviewCard(undefined);
    } catch (cause) {
      setReviewEvidenceMessage(`Could not revalidate verification: ${message(cause)}`);
      setReviewEvidenceReady(false);
    }
  };

  const requestReviewChanges = async (card: OpsCard, feedback: string) => {
    const started = await startAgentForOpsTask(
      card,
      `Address requested changes for Ops task: ${card.title}\n\n${card.detail}\n\nReview feedback:\n${feedback.trim()}`,
    );
    if (started) setReviewCard(undefined);
    return started;
  };

  return {
    setReviewCard, reviewCard, reviewEvidenceReady, reviewEvidenceMessage, reviewEvidence, setReviewEvidence,
    verificationOutputTimerRef, runVerification, stopVerification, inspectOpsTask, reviewOpsTask,
    requestReviewChanges,
  };
}
