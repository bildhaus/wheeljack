// Builders for wire objects in tests. The core always sends every non-optional
// field, with `null` where a value is absent; these fill those in so a test only
// states what it is about.
import type { AdapterProbe, CoordinationEvent, LifecycleRun, PromptDelivery } from "./types";

type Absent<T, K extends keyof T> = Omit<T, K> & Partial<Pick<T, K>>;
type PromptPayload = NonNullable<PromptDelivery["payload"]>;

export function adapterProbe(
  probe: Absent<AdapterProbe, "executablePath" | "version" | "protocol" | "docsUrl" | "repairCommand">,
): AdapterProbe {
  return { executablePath: null, version: null, protocol: null, docsUrl: null, repairCommand: null, ...probe };
}

export function coordinationEvent(
  event: Absent<CoordinationEvent, "taskId" | "note" | "handoff" | "runId" | "progress">,
): CoordinationEvent {
  return { taskId: null, note: null, handoff: null, runId: null, progress: null, ...event };
}

export function promptPayload(
  payload: Absent<PromptPayload, "standingRoleApplied" | "provider" | "model" | "thinking" | "approvalPolicy" | "sandbox">,
): PromptPayload {
  return { standingRoleApplied: false, provider: null, model: null, thinking: null, approvalPolicy: null, sandbox: null, ...payload };
}

export function promptDelivery(
  delivery: Absent<PromptDelivery, "payload" | "errorCode" | "errorMessage" | "deliveredAt">,
): PromptDelivery {
  return { payload: null, errorCode: null, errorMessage: null, deliveredAt: null, ...delivery };
}

export function lifecycleRun(
  run: Absent<LifecycleRun, "url" | "pid" | "exitCode" | "errorMessage" | "endedAt">,
): LifecycleRun {
  return { url: null, pid: null, exitCode: null, errorMessage: null, endedAt: null, ...run };
}
