import { useCallback, useEffect, useState, type Dispatch, type SetStateAction, type RefObject } from "react";
import { adapterReadinessLabel } from "../adapterReadiness";
import { agentLaunchConfig, defaultAgentProfiles } from "../agentSettings";
import { botInput, botProfileForLaunch, botSnapshot, botSnapshotFromDraft } from "../bots";
import { callCore } from "../core";
import type { ShellSurface } from "../ParitySurfaces";
import type { SpecialistDialogAction, SpecialistReadiness } from "../SpecialistProposalDialog";
import { projectRef } from "../state/workspaceStore";
import type {
  Adapter,
  AgentProfile,
  BotProfile,
  BotProfileInput,
  BotSnapshot,
  Canvas,
  CoreConnection,
  Project,
} from "../types";
import { message } from "../values";
import type { SpawnAgentOptions, SpecialistDialogState } from "./types";

interface SpecialistsDeps {
  connection: CoreConnection | undefined;
  setBots: Dispatch<SetStateAction<BotProfile[]>>;
  project: Project | undefined;
  setError: (nextError: string) => void;
  adapters: Adapter[];
  agentProfilesRef: RefObject<AgentProfile[]>;
  agentProfiles: AgentProfile[];
  selectedAdapterId: string;
  spawnAgent: (initialPrompt?: string, options?: SpawnAgentOptions) => Promise<boolean>;
  canvas: Canvas | undefined;
  setSurface: Dispatch<SetStateAction<ShellSurface>>;
  requestConfirmation: (title: string, message: string, confirmLabel?: string) => Promise<boolean>;
}

/** Saved specialists and the dialog that proposes, verifies and starts them. */
export function useSpecialists({
  connection, setBots, project, setError, adapters, agentProfilesRef, agentProfiles, selectedAdapterId,
  spawnAgent, canvas, setSurface, requestConfirmation,
}: SpecialistsDeps) {
  const [botsLoading, setBotsLoading] = useState(false);
  const [specialistDialog, setSpecialistDialog] = useState<SpecialistDialogState>();

  const refreshBots = useCallback(async () => {
    if (!connection) return;
    setBotsLoading(true);
    try {
      setBots(await callCore("bot_list", project?.id ? { projectId: project.id } : {}));
    } catch (cause) {
      setError(`Could not load bots: ${message(cause)}`);
    } finally {
      setBotsLoading(false);
    }
  }, [connection, project?.id, setError, setBots]);

  useEffect(() => {
    void refreshBots();
  }, [refreshBots]);

  const saveBot = async (input: BotProfileInput): Promise<BotProfile> => {
    const saved = await callCore("bot_upsert", {
      bot: input,
      recordLaunch: false,
    });
    setBots((current) => [saved, ...current.filter((item) => item.id !== saved.id)]);
    return saved;
  };

  const specialistReadiness = useCallback(async (draft: BotProfileInput): Promise<SpecialistReadiness> => {
    const activeProject = projectRef.current;
    const adapter = adapters.find((candidate) => candidate.id === draft.launch.adapterId);
    if (!adapter || !activeProject) return { label: "Unavailable", message: "Open a project and choose an installed coding agent." };
    const baseProfile = agentProfilesRef.current.find((candidate) => candidate.adapterId === draft.launch.adapterId)
      ?? defaultAgentProfiles().find((candidate) => candidate.adapterId === draft.launch.adapterId);
    const profile = botProfileForLaunch(baseProfile, botSnapshotFromDraft(draft, draft.id ? "saved" : "one-off"));
    const launchConfig = agentLaunchConfig(profile, activeProject.agentAccess);
    const probe = await callCore("adapter_probe", {
      adapterId: draft.launch.adapterId,
      ...launchConfig,
    });
    const label = adapterReadinessLabel({ ...adapter, probe }, launchConfig.args);
    return {
      label: label === "Ready" ? "Ready" : ["Verify", "Reverify"].includes(label) ? "Verify" : "Unavailable",
      message: probe.message,
    };
  }, [adapters, agentProfilesRef]);

  const verifySpecialist = useCallback(async (draft: BotProfileInput): Promise<SpecialistReadiness> => {
    const activeProject = projectRef.current;
    const adapter = adapters.find((candidate) => candidate.id === draft.launch.adapterId);
    if (!adapter || !activeProject) return { label: "Unavailable", message: "Open a project and choose an installed coding agent." };
    const baseProfile = agentProfilesRef.current.find((candidate) => candidate.adapterId === draft.launch.adapterId)
      ?? defaultAgentProfiles().find((candidate) => candidate.adapterId === draft.launch.adapterId);
    const profile = botProfileForLaunch(baseProfile, botSnapshotFromDraft(draft, draft.id ? "saved" : "one-off"));
    const launchConfig = agentLaunchConfig(profile, activeProject.agentAccess);
    const probe = await callCore("adapter_verify", {
      adapterId: draft.launch.adapterId,
      cwd: activeProject.path,
      ...launchConfig,
    });
    const label = adapterReadinessLabel({ ...adapter, probe }, launchConfig.args);
    return {
      label: label === "Ready" ? "Ready" : ["Verify", "Reverify"].includes(label) ? "Verify" : "Unavailable",
      message: probe.message,
    };
  }, [adapters, agentProfilesRef]);

  const defaultBotDraft = (scope: BotProfileInput["scope"] = project ? "project" : "global"): BotProfileInput => {
    const profile = agentProfiles.find((candidate) => candidate.adapterId === selectedAdapterId)
      ?? defaultAgentProfiles().find((candidate) => candidate.adapterId === selectedAdapterId)
      ?? defaultAgentProfiles()[0];
    return {
      scope,
      projectId: scope === "project" ? project?.id : undefined,
      name: "",
      roleDescription: "",
      avatarSeed: `bot_${crypto.randomUUID().replaceAll("-", "")}`,
      launch: {
        adapterId: profile.adapterId,
        provider: profile.provider || undefined,
        model: profile.model || undefined,
        thinking: profile.thinking,
      },
    };
  };

  const dismissSpecialistDialog = () => {
    specialistDialog?.resolve?.(false);
    setSpecialistDialog(undefined);
  };

  const handleSpecialistAction = async (action: SpecialistDialogAction, draft: BotProfileInput) => {
    const request = specialistDialog;
    if (!request) return;
    let saved: BotProfile | undefined;
    if (action === "save" || action === "save-and-launch") {
      saved = await saveBot(draft);
      if (action === "save-and-launch") {
        setSpecialistDialog((current) => current === request ? {
          ...current,
          key: crypto.randomUUID(),
          initial: botInput(saved!),
        } : current);
      }
    }
    if (action === "launch-once" || action === "save-and-launch") {
      if (!request.launch) throw new Error("This specialist has no launch target.");
      const snapshot = saved ? botSnapshot(saved) : botSnapshotFromDraft(draft, "one-off");
      const started = await spawnAgent(
        request.launch.initialPrompt,
        {
          task: request.launch.opsTask,
          displayPrompt: request.launch.displayPrompt,
          role: request.launch.opsRole,
          adapterId: snapshot.launch.adapterId,
          placement: request.launch.placement,
          bot: { snapshot, profile: saved },
        },
      );
      if (!started) throw new Error(saved ? `${saved.name} was saved, but the agent could not start. Fix the launch profile and retry.` : "The specialist could not start. Fix the launch profile and retry.");
    }
    request.resolve?.(true);
    setSpecialistDialog(undefined);
  };

  const openCreateBot = (launch?: SpecialistDialogState["launch"]) => {
    setSpecialistDialog({
      key: crypto.randomUUID(),
      intent: "create",
      initial: defaultBotDraft(),
      allowLaunch: Boolean(launch),
      launch,
    });
  };

  const openSaveOneOff = (snapshot: BotSnapshot) => {
    setSpecialistDialog({
      key: crypto.randomUUID(),
      intent: "save-one-off",
      initial: {
        scope: project ? "project" : "global",
        projectId: project?.id,
        name: snapshot.name,
        roleDescription: snapshot.roleDescription,
        avatarSeed: snapshot.avatarSeed,
        launch: { ...snapshot.launch },
      },
      allowLaunch: false,
    });
  };

  const startSavedBot = async (profile: BotProfile) => {
    if (!project || !canvas) {
      setError("Open a project before starting a bot.");
      return;
    }
    setSurface("terminal");
    await spawnAgent("", {
      adapterId: profile.launch.adapterId,
      bot: { snapshot: botSnapshot(profile), profile },
    });
  };

  const deleteSavedBot = async (profile: BotProfile) => {
    if (!await requestConfirmation(`Delete ${profile.name}?`, "Running and historical sessions keep their saved bot snapshot. This removes the reusable profile from your roster.")) return;
    const result = await callCore("bot_delete", { botId: profile.id });
    if (result.deleted) setBots((current) => current.filter((item) => item.id !== profile.id));
  };

  return {
    botsLoading, setSpecialistDialog, specialistDialog, saveBot, specialistReadiness, verifySpecialist,
    dismissSpecialistDialog, handleSpecialistAction, openCreateBot, openSaveOneOff, startSavedBot,
    deleteSavedBot,
  };
}
