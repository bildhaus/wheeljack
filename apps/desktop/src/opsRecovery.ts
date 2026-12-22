import { recordVerificationHistory } from "./opsCoordination";
import type { OpsCard, PaneRuntime } from "./types";

export function recoveryBlocker(card: OpsCard, runtime: PaneRuntime | undefined) {
  const saved = card.workerCheckpoint;
  if (!saved?.sessionId || !runtime?.structured || runtime.capabilities?.resume === false || runtime.nodeId !== saved.nodeId
    || runtime.adapterId !== saved.adapterId || (runtime.sessionId || runtime.historySessionId) !== saved.sessionId
    || !["failed", "disconnected"].includes(runtime.status)) return "The original agent session is unavailable for recovery.";
}

export function checkpointPrompt(card: OpsCard, contract: string) {
  const checks = recordVerificationHistory(card).events?.filter((event) => event.id.startsWith("verification:")).slice(-3);
  return [
    `Resume wheeljack task ${card.id} from the last checkpoint. Inspect existing edits before continuing. Preserve uncommitted work.`,
    contract,
    card.lastNote && `Last handoff: ${card.lastNote}`,
    card.runProgress?.steps.map((step) => `[${step.state}] ${step.label}`).join("\n"),
    checks?.length && `Prior local checks (historical only):\n${checks.map((event) => event.message).join("\n")}`,
    "Report fresh evidence and blockers before finishing.",
  ].filter(Boolean).join("\n\n");
}
