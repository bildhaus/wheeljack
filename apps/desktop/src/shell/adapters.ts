// Chooses and probes coding-agent adapters.
import { isAdapterReady } from "../adapterReadiness";
import { agentLaunchArgs, agentLaunchConfig } from "../agentSettings";
import { callCore } from "../core";
import type { Adapter, AgentAccessMode, AgentProfile, JsonObject } from "../types";

export const AGENT_ADAPTER_STORAGE_KEY = "wheeljack.agentAdapter";

export function preferredCodingAdapterId(
  adapters: Adapter[],
  profiles: AgentProfile[],
  currentId = "",
): string {
  const coding = adapters.filter((adapter) =>
    adapter.id !== "generic-shell" && adapter.supportsStructured);
  const ready = (adapter: Adapter) => isAdapterReady(
    adapter,
    agentLaunchArgs(profiles.find((profile) => profile.adapterId === adapter.id)),
  );
  const installed = (adapter: Adapter) =>
    adapter.enabled && adapter.status.toLowerCase() === "installed";
  return coding.find((adapter) => adapter.id === currentId)?.id
    ?? coding.find(ready)?.id
    ?? coding.find((adapter) => installed(adapter) && adapter.probe?.authStatus === "authenticated")?.id
    ?? coding.find(installed)?.id
    ?? coding[0]?.id
    ?? "";
}

export function selectedAgentAdapterIdFromSettings(settings: JsonObject): string {
  return typeof settings.selectedAgentAdapterId === "string"
    ? settings.selectedAgentAdapterId
    : "";
}

export function adapterRepairCommand(
  adapter?: Pick<Adapter, "id" | "probe">,
  profile?: Pick<AgentProfile, "provider">,
): string | undefined {
  return adapter?.probe?.repairCommand
    ?? (adapter?.id === "pi-coding-agent" && profile?.provider === "openai-codex"
      ? "pi"
      : undefined);
}

export async function probeAdapters(adapters: Adapter[], profiles: AgentProfile[], agentAccess?: AgentAccessMode): Promise<Adapter[]> {
  return Promise.all(adapters.map(async (adapter) => {
    if (!adapter.enabled || adapter.id === "generic-shell" || !adapter.supportsStructured) {
      return adapter;
    }
    try {
      const profile = profiles.find((candidate) => candidate.adapterId === adapter.id);
      const probe = await callCore("adapter_probe", {
        adapterId: adapter.id,
        ...agentLaunchConfig(profile, agentAccess),
      });
      return { ...adapter, probe };
    } catch {
      return adapter;
    }
  }));
}
