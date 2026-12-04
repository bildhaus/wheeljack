// Agent profile, launch, and autonomy settings: pure functions over saved settings.
import type {
  Adapter,
  AgentAccessMode,
  AgentAutonomyPolicy,
  AgentProfile,
  AgentSessionIntent,
  JsonObject,
} from "./types";
import { safeAgentToken } from "./agentModels";
import { agentEffortOptions } from "./types";

export function defaultAgentProfiles(): AgentProfile[] {
  return [
    { adapterId: "codex-cli", provider: "openai", model: "gpt-5.4-mini", thinking: "low", approvalPolicy: "on-request" },
    { adapterId: "claude-code", provider: "anthropic", model: "haiku", thinking: "low", approvalPolicy: "manual" },
    { adapterId: "opencode", provider: "openai", model: "openai/gpt-5.6-luna", thinking: "minimal", approvalPolicy: "ask" },
    { adapterId: "pi-coding-agent", provider: "openai-codex", model: "gpt-5.4-mini", thinking: "minimal", approvalPolicy: "" },
  ];
}

export function agentProfilesFromSettings(settings: JsonObject): AgentProfile[] {
  const saved = Array.isArray(settings.agentProfiles) ? settings.agentProfiles : [];
  const byId = new Map(saved.flatMap((value) => {
    if (!value || typeof value !== "object") return [];
    const profile = value as Record<string, unknown>;
    return typeof profile.adapterId === "string" ? [[profile.adapterId, profile] as const] : [];
  }));
  return defaultAgentProfiles().map((fallback) => {
    const savedProfile = byId.get(fallback.adapterId);
    if (!savedProfile) return fallback;
    return validAgentProfilePatch(fallback, {
      provider: typeof savedProfile.provider === "string" ? savedProfile.provider : fallback.provider,
      model: typeof savedProfile.model === "string" ? savedProfile.model : fallback.model,
      thinking: typeof savedProfile.thinking === "string" ? savedProfile.thinking as AgentProfile["thinking"] : fallback.thinking,
      approvalPolicy: typeof savedProfile.approvalPolicy === "string" ? savedProfile.approvalPolicy : fallback.approvalPolicy,
    });
  });
}

export function validAgentProfilePatch(profile: AgentProfile, patch: Partial<AgentProfile>): AgentProfile {
  const thinking = patch.thinking && agentEffortOptions(profile.adapterId).includes(patch.thinking)
    ? patch.thinking
    : profile.thinking;
  return {
    ...profile,
    provider: patch.provider && safeAgentToken(patch.provider, 64) ? patch.provider.trim() : profile.provider,
    model: patch.model && safeAgentToken(patch.model, 128) ? patch.model.trim() : profile.model,
    thinking,
    approvalPolicy: patch.approvalPolicy === "" || (patch.approvalPolicy && safeAgentToken(patch.approvalPolicy, 32))
      ? patch.approvalPolicy.trim()
      : profile.approvalPolicy,
  };
}

export function agentLaunchArgs(profile?: AgentProfile): string[] {
  if (!profile) return [];
  switch (profile.adapterId) {
    case "codex-cli":
      return ["-c", `model="${profile.model}"`, "-c", `model_reasoning_effort="${profile.thinking}"`, "-c", `approval_policy="${profile.approvalPolicy}"`];
    case "claude-code": {
      const args = ["--model", profile.model];
      if (["low", "medium", "high", "xhigh", "max"].includes(profile.thinking)) args.push("--effort", profile.thinking);
      if (profile.approvalPolicy) args.push("--permission-mode", profile.approvalPolicy);
      return args;
    }
    case "opencode":
      return [];
    case "pi-coding-agent":
      return ["--provider", profile.provider, "--model", profile.model, "--thinking", profile.thinking];
    default:
      return [];
  }
}

export function agentProjectAccessConfig(profile: AgentProfile | undefined, agentAccess: AgentAccessMode, intent: AgentSessionIntent = "code"): { approvalPolicy?: string; sandbox?: string } {
  if (!profile) return {};
  if (intent === "ask") {
    if (profile.adapterId === "codex-cli") return { approvalPolicy: "never", sandbox: "read-only" };
    if (profile.adapterId === "claude-code") return { approvalPolicy: "plan" };
    return {};
  }
  const approvalPolicy = agentAccess === "full"
    ? profile.adapterId === "codex-cli" ? "never"
      : profile.adapterId === "claude-code" ? "bypassPermissions"
        : profile.adapterId === "opencode" ? "allow"
          : profile.approvalPolicy
    : profile.approvalPolicy;
  return {
    ...(approvalPolicy ? { approvalPolicy } : {}),
    ...(profile.adapterId === "codex-cli"
      ? { sandbox: agentAccess === "full" ? "danger-full-access" : "workspace-write" }
      : {}),
  };
}

export function supportsAskIntent(adapterId: string): boolean {
  return adapterId === "codex-cli" || adapterId === "claude-code";
}

export function defaultAgentAutonomyPolicy(): AgentAutonomyPolicy {
  return {
    enabled: true,
    listAgents: "allow",
    sendMessage: "ask",
    spawnAgent: "ask",
    handoffTask: "ask",
    requestReview: "ask",
    resolveFileConflict: "ask",
    maxDepth: 2,
    maxChildrenPerAgent: 3,
    maxConcurrentAgents: 8,
    maxActionsPerMinute: 20,
  };
}

/** Autonomy actions that can change work or create provider usage. */
export const AGENT_AUTONOMY_MUTATING_ACTIONS = [
  "sendMessage",
  "spawnAgent",
  "handoffTask",
  "requestReview",
  "resolveFileConflict",
] as const;

/**
 * Profiles saved before per-action autonomy existed were migrated to allow every
 * action automatically. That was never an explicit choice, so it is surfaced once
 * for review. New profiles default to "ask" and never trigger this.
 */
export function agentAutonomyNeedsReview(policy: AgentAutonomyPolicy, settings: JsonObject): boolean {
  return settings.agentAutonomyReviewed !== true
    && policy.enabled
    && AGENT_AUTONOMY_MUTATING_ACTIONS.every((action) => policy[action] === "allow");
}

export function normalizeAgentAutonomyPolicy(policy: AgentAutonomyPolicy): AgentAutonomyPolicy {
  const mode = (value: unknown) => ["allow", "ask", "deny"].includes(String(value))
    ? value as AgentAutonomyPolicy["listAgents"]
    : "deny";
  const bounded = (value: unknown, fallback: number, max: number) => Math.min(max, Math.max(1,
    typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback));
  return {
    enabled: policy.enabled !== false,
    listAgents: mode(policy.listAgents),
    sendMessage: mode(policy.sendMessage),
    spawnAgent: mode(policy.spawnAgent),
    handoffTask: mode(policy.handoffTask),
    requestReview: mode(policy.requestReview),
    resolveFileConflict: mode(policy.resolveFileConflict),
    maxDepth: bounded(policy.maxDepth, 2, 4),
    maxChildrenPerAgent: bounded(policy.maxChildrenPerAgent, 3, 8),
    maxConcurrentAgents: bounded(policy.maxConcurrentAgents, 8, 16),
    maxActionsPerMinute: bounded(policy.maxActionsPerMinute, 20, 60),
  };
}

export function agentAutonomyPolicyFromSettings(settings: JsonObject): AgentAutonomyPolicy {
  const source = settings.agentAutonomyPolicy;
  if (!source || typeof source !== "object" || Array.isArray(source)) return defaultAgentAutonomyPolicy();
  return normalizeAgentAutonomyPolicy({
    ...defaultAgentAutonomyPolicy(),
    ...source as Partial<AgentAutonomyPolicy>,
  });
}

export function agentLaunchConfig(profile?: AgentProfile, agentAccess?: AgentAccessMode, intent: AgentSessionIntent = "code") {
  const access = agentAccess ? agentProjectAccessConfig(profile, agentAccess, intent) : {};
  const launchProfile = profile && typeof access.approvalPolicy === "string"
    ? { ...profile, approvalPolicy: access.approvalPolicy }
    : profile;
  const args = agentLaunchArgs(launchProfile);
  if (profile?.adapterId === "pi-coding-agent" && agentAccess) {
    args.push(agentAccess === "full" ? "--approve" : "--no-approve");
  }
  return {
    args,
    ...(profile ? { provider: profile.provider, model: profile.model, thinking: profile.thinking } : {}),
    ...(profile?.approvalPolicy ? { approvalPolicy: profile.approvalPolicy } : {}),
    ...access,
  };
}

export function agentReadinessArgs(profile?: AgentProfile, agentAccess?: AgentAccessMode, intent: AgentSessionIntent = "code"): string[] {
  return intent === "ask"
    ? agentLaunchArgs(profile)
    : agentLaunchConfig(profile, agentAccess, intent).args;
}

export function agentVerificationConfig(profile?: AgentProfile, agentAccess?: AgentAccessMode) {
  return profile?.adapterId === "opencode"
    ? agentLaunchConfig(profile, agentAccess)
    : { args: agentReadinessArgs(profile, agentAccess) };
}

export function staleAdapterAfterProfileChange(
  adapter: Adapter,
  previousProfile?: AgentProfile,
  nextProfile?: AgentProfile,
): Adapter {
  if (
    adapter.id !== previousProfile?.adapterId ||
    adapter.id !== nextProfile?.adapterId ||
    adapter.probe?.verificationStatus !== "verified" ||
    JSON.stringify(agentVerificationConfig(previousProfile)) ===
      JSON.stringify(agentVerificationConfig(nextProfile))
  ) {
    return adapter;
  }
  return {
    ...adapter,
    probe: {
      ...adapter.probe,
      verificationStatus: "stale",
      message: "Agent launch configuration changed since verification. Verify again.",
    },
  };
}
