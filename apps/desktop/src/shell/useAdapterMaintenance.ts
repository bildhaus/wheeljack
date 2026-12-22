import { useState, type Dispatch, type SetStateAction } from "react";
import { canVerifyAdapter } from "../adapterReadiness";
import { agentLaunchConfig } from "../agentSettings";
import { callCore } from "../core";
import type { ShellSurface } from "../ParitySurfaces";
import type { PanePlacement } from "../splitTree";
import { focusedPaneIdRef } from "../state/workspaceStore";
import type { Adapter, AdapterProbe, AgentProfile, Project } from "../types";
import { message } from "../values";
import { adapterRepairCommand, preferredCodingAdapterId, probeAdapters } from "./adapters";

interface AdapterMaintenanceDeps {
  agentProfiles: AgentProfile[];
  project: Project | undefined;
  setAdapters: Dispatch<SetStateAction<Adapter[]>>;
  selectAgentAdapter: (adapterId: string) => void;
  selectedAdapterId: string;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: (nextError: string) => void;
  adapters: Adapter[];
  requestConfirmation: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
  spawnShell: (placement?: PanePlacement, targetPaneId?: string | null, initialCommand?: string) => Promise<boolean>;
  setSurface: Dispatch<SetStateAction<ShellSurface>>;
}

/** Rescans, verifies, updates and repairs coding-agent adapters. */
export function useAdapterMaintenance({
  agentProfiles, project, setAdapters, selectAgentAdapter, selectedAdapterId, setBusy, setError, adapters,
  requestConfirmation, spawnShell, setSurface,
}: AdapterMaintenanceDeps) {
  const [adapterUpdateStatus, setAdapterUpdateStatus] = useState("");

  const scanAdapters = async () => {
    const detected = await callCore("adapter_detect", {});
    const probed = await probeAdapters(detected, agentProfiles, project?.agentAccess);
    setAdapters(probed);
    selectAgentAdapter(preferredCodingAdapterId(probed, agentProfiles, selectedAdapterId));
    return probed;
  };

  const rescanAdapters = async () => {
    setBusy(true);
    setError("");
    try {
      await scanAdapters();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  const runAdapterVerification = async (targets: Adapter[]) => {
    const targetIds = new Set(targets.map((adapter) => adapter.id));
    setAdapters((current) => current.map((adapter) => {
      if (!targetIds.has(adapter.id)) return adapter;
      return {
        ...adapter,
        probe: {
          ...adapter.probe!,
          verificationStatus: "verifying",
          message: "Verifying…",
          checkedAt: new Date().toISOString(),
        },
      };
    }));
    for (let index = 0; index < targets.length; index += 2) {
      const batch = targets.slice(index, index + 2);
      const results = await Promise.all(batch.map(async (adapter) => {
        const profile = agentProfiles.find((candidate) => candidate.adapterId === adapter.id);
        try {
          const probe = await callCore("adapter_verify", {
            adapterId: adapter.id,
            cwd: project?.path,
            ...agentLaunchConfig(profile, project?.agentAccess),
          });
          return { adapter, probe };
        } catch (cause) {
          return {
            adapter,
            probe: {
              ...adapter.probe!,
              verificationStatus: "failed",
              verifiedArgs: [],
              message: `Verification failed: ${message(cause)}`,
              checkedAt: new Date().toISOString(),
            } satisfies AdapterProbe,
          };
        }
      }));
      setAdapters((current) => current.map((adapter) => {
        const result = results.find((candidate) => candidate.adapter.id === adapter.id);
        return result ? { ...adapter, probe: result.probe } : adapter;
      }));
    }
  };

  const verifyAdapter = async () => {
    const target = adapters.find((adapter) => adapter.id === selectedAdapterId);
    if (!target || !canVerifyAdapter(target)) return;
    setBusy(true);
    setError("");
    await runAdapterVerification([target]);
    setBusy(false);
  };

  const verifyAllAdapters = async () => {
    const targets = adapters.filter((adapter) =>
      adapter.id !== "generic-shell" && canVerifyAdapter(adapter));
    if (!targets.length) return;
    setBusy(true);
    setError("");
    await runAdapterVerification(targets);
    setBusy(false);
  };

  const updateAllAdapters = async () => {
    setBusy(true);
    setError("");
    setAdapterUpdateStatus("Inspecting installer ownership…");
    try {
      const { previewAndRunAdapterUpdates } = await import("../adapterUpdates");
      const outcome = await previewAndRunAdapterUpdates(requestConfirmation);
      setAdapterUpdateStatus(outcome.summary);
      if (!outcome.execution) return;
      const failed = outcome.execution.results.filter((result) => !result.success);
      if (failed.length) {
        setError(failed.map((result) => `${result.displayName}: ${result.message}`).join("\n"));
      }
      const scanned = await scanAdapters();
      const updatedIds = new Set(outcome.execution.results
        .filter((result) => result.success)
        .map((result) => result.adapterId));
      const verificationTargets = scanned.filter((adapter) =>
        updatedIds.has(adapter.id) && canVerifyAdapter(adapter));
      if (verificationTargets.length) await runAdapterVerification(verificationTargets);
    } catch (cause) {
      setAdapterUpdateStatus("Adapter update failed.");
      setError(`Could not update coding agents: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const repairAdapter = async (adapterId = selectedAdapterId): Promise<boolean> => {
    const adapter = adapters.find((candidate) => candidate.id === adapterId);
    const profile = agentProfiles.find((candidate) => candidate.adapterId === adapterId);
    const command = adapterRepairCommand(adapter, profile);
    if (!command) {
      setError(`${adapter?.displayName ?? adapterId} has no interactive repair command.`);
      return false;
    }
    selectAgentAdapter(adapterId);
    const started = await spawnShell("auto", focusedPaneIdRef.current, command);
    if (started) setSurface("terminal");
    return started;
  };

  return {
    adapterUpdateStatus, rescanAdapters, verifyAdapter, verifyAllAdapters, updateAllAdapters, repairAdapter,
  };
}
