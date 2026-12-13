import { recordVerificationHistory } from "./opsCoordination";
import { opsVerificationCompletion, opsVerificationPassed } from "./opsPresence";
import type { OpsCard, OpsVerificationRun } from "./types";

export function verificationKey(project: { id: string; path: string }, command: string) {
  return JSON.stringify([project.id, project.path, command]);
}

export function verificationIntervention(card: OpsCard, message: string): OpsCard {
  return {
    ...card,
    verificationRun: card.verificationRun && { ...card.verificationRun, humanAcceptedAt: undefined },
    reconciliation: {
      status: "needs_human", reason: "verification", message,
      attempts: card.reconciliation?.attempts ?? 0, updatedAt: new Date().toISOString(),
    },
  };
}

export function finishVerification(
  card: OpsCard,
  sessionId: string,
  exitCode: number | undefined,
  snapshotId?: string,
  failure?: string,
): OpsCard {
  const run = card.verificationRun;
  if (!card.report || run?.sessionId !== sessionId || run.status !== "running") return card;
  const endedAt = new Date().toISOString();
  const result: OpsVerificationRun = {
    ...run,
    ...opsVerificationCompletion(false, exitCode, snapshotId, endedAt),
  };
  if (!card.taskLane && !run.worktreePath && exitCode === 0) {
    result.status = "passed";
    result.message = "Verification passed in the shared checkout.";
  }
  if (failure || (card.taskLane && exitCode === 0 && run.snapshotId !== snapshotId)) {
    result.status = "failed";
    result.message = failure ?? "The task changed during verification. Run the command again.";
    result.snapshotId = undefined;
  }
  const checked = recordVerificationHistory({ ...card, verificationRun: result });
  if (!opsVerificationPassed(checked, snapshotId)) {
    return verificationIntervention(checked, result.status === "passed" ? "Verification is stale." : result.message!);
  }
  const human = card.reviewPolicy === "human";
  return {
    ...checked,
    reconciliation: {
      status: human ? "needs_human" : "queued",
      attempts: card.reconciliation?.attempts ?? 0,
      message: human ? "Verification passed. Human acceptance required." : "Verification passed. Ready to reconcile.",
      updatedAt: endedAt,
    },
  };
}
