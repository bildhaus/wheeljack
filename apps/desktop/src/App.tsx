import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Toast } from "radix-ui";
import { open } from "@tauri-apps/plugin-dialog";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./components/ui/alert-dialog";
import { Button } from "./components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuShortcut, ContextMenuTrigger } from "./components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "./components/ui/dropdown-menu";
import { Input } from "./components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "./components/ui/popover";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { applyDownloadedUpdate, callCore, closeAfterFlush, completeUiSmoke, completeUpdateHealth, connectCore, legacyWindowsUiPreferences, uiSmokeAutoClose, uiSmokeEnabled, uiSmokeUpdateMode } from "./core";
import { loadHistoryTranscript } from "./historyTranscript";
import { isAdapterReady } from "./adapterReadiness";
import { resolveAgentLabel } from "./agentIdentity";
import {
  nodeDataWithAgentComposition,
  type AgentCompositionState,
} from "./agentComposition";
import {
  agentExitStatus,
  agentParseStatus,
  agentRuntimeCapabilities,
  hydratedRuntimeStatus,
  isActiveSessionStatus,
  isSuccessfulOnboardingTurn,
  isTerminalSessionStatus,
  reconcileParsedAgentMessages,
} from "./agentRuntime";
import { currentRuntimes, setRuntimes, useRuntimes } from "./state/runtimesStore";
import { sendPaneCommand } from "./state/paneCommands";
import { clearTerminalFrames, publishTerminalFrame } from "./state/terminalFrames";
import {
  canvasRef,
  canvasesRef,
  focusedPaneIdRef,
  layoutModeRef,
  layoutRef,
  nodesRef,
  projectRef,
  setCanvas,
  setCanvases,
  setFocusedPaneId,
  setLayout,
  setLayoutMode,
  setNodes,
  setProject,
  setProjects,
  useWorkspace,
} from "./state/workspaceStore";
import {
  opsStateRef,
  setOpsState,
  useOpsState,
} from "./state/opsStore";
import {
  columnIdForRole,
  focusedPaneElement,
  hasMeaningfulPlanState,
  hasProjectPlanDocuments,
  mergeProjectDocuments,
  parseOpsState,
  recoverOpsVerificationRuns,
  workspacePathsEqual,
} from "./opsOrchestration";
import { PaneAgentMenuItems, type TerminalAgentContext } from "./PaneAgentMenuItems";
import { deriveAttention, type AttentionItem } from "./attention";
import { AgentAvatar } from "./AgentAvatar";
import { effectivePaneAgentProfile, botSnapshot, botSnapshotFromNode, matchingSavedBot, specialistSnapshot } from "./bots";
import { RunStateBadge } from "./RunStateBadge";
import { visibleRunStateDetail } from "./runState";
import { CommandPalette, type CommandPaletteItem } from "./CommandPalette";
import { ProviderMark } from "./ProviderMark";
import { DotMatrixLoader } from "./DotMatrixLoader";
import { createDiagnosticsReport } from "./diagnostics";
import { ErrorBoundary, SurfaceErrorFallback } from "./ErrorBoundary";
import type { UsageSessionRow } from "./usage";
import {
  opsActiveFileConflicts,
  opsAutomaticFileConflictInstructions,
  opsCanCompleteWithOverride,
  opsCurrentCardForAgent,
  opsFileConflictDirectiveIsCurrent,
  opsStatusAttentionReason,
} from "./opsPresence";
import { buildOpsActionPrompt } from "./opsPrompts";
import { useEventCallback } from "./useEventCallback";
import { rerunBlocker, sessionLive } from "./opsRunHistory";
import type { OpsRunSession } from "./generated/core";
import { checkpointPrompt } from "./opsRecovery";
import { createStickerLensScene, shouldReloadStickerLens, StickerLensBackground, type StickerLensScene } from "./StickerLensBackground";
import {
  defaultUiPreferences,
  beginHorizontalResize,
  FLOOR_RAIL_DEFAULT_WIDTH,
  HomeSurface,
  normalizeFloorRailWidth,
  ProjectEmptyState,
  ProjectSidebar,
  TitleBar,
  type OpsPage,
  type SettingsPage,
  type ShellSurface,
} from "./ParitySurfaces";
import {
  buildSmartLayout,
  insertPane,
  leaves,
  movePane,
  reconcileLayout,
  resizePane,
  setSplitRatio,
  type LayoutViewport,
  type PanePlacement,
} from "./splitTree";
import { Activity, Bell, Briefcase, CheckIcon, ChevronRight, ChevronsLeft, ChevronsRight, FileCode2, Folder, GitBranch, History, Home, LayoutDashboard, MonitorCog, MoreHorizontal, Plus, RefreshCw, Square, Terminal, Trash2, X } from "./SargamIcon";
import { themeCss } from "./theme";
import { useUpdater, type UpdateDownload, type UpdateProgress } from "./updater";
import {
  defaultShortcutBindings,
  defaultShortcutBindingsForPlatform,
  formatShortcut,
  shortcutActionForEvent,
  shortcutBindingsFromSettings,
  type ShortcutAction,
  type ShortcutBindings,
} from "./shortcuts";
import type {
  Adapter,
  ActivityEvent,
  AgentAccessMode,
  AgentSessionIntent,
  AgentAutonomyPolicy,
  AgentControlRequest,
  AgentMessage,
  AgentParseResult,
  AgentProfile,
  Canvas,
  CanvasNode,
  BotProfile,
  BotSnapshot,
  CoreConnection,
  CoreEventEnvelope,
  CoreStatus,
  GitDiff,
  GitStatus,
  JsonObject,
  LayoutMode,
  OpsCard,
  OpsOrchestrationAction,
  OpsSteeringDirective,
  PaneRuntime,
  PromptDelivery,
  Project,
  ProjectDocuments,
  RouteAssignment,
  RoutePreview,
  Session,
  TerminalFrame,
  UiPreferences,
  UtilityPanelTab,
} from "./types";

import {
  AGENT_AUTONOMY_MUTATING_ACTIONS,
  agentAutonomyNeedsReview,
  agentAutonomyPolicyFromSettings,
  agentLaunchArgs,
  agentProfilesFromSettings,
  agentReadinessArgs,
  defaultAgentAutonomyPolicy,
  defaultAgentProfiles,
  normalizeAgentAutonomyPolicy,
  staleAdapterAfterProfileChange,
  validAgentProfilePatch,
} from "./agentSettings";
import {
  parseAgentControlRequests,
  parseAgentTaskCardProposals,
  parseOpsDecompositionProposal,
  parseProjectDocumentProposals,
  type AgentProjectDocumentProposal,
  type AgentTaskCardProposal,
} from "./agentProposals";
import {
  normalizeLegacyWindowsPreferences,
  normalizeUiScale,
  preferencesFromSettings,
  resolvedTheme,
  utilityPanelSelection,
} from "./uiPreferences";
import {
  appendOpsTaskEvent,
  applyOpsOrchestration,
  applyOpsPauseRequest,
  normalizeOpsAgentIdentities,
  opsAgentAliases,
  type OpsAgentRole,
} from "./opsCoordination";
import { useTerminalMetrics } from "./useTerminalMetrics";
import { message, numberValue, stringValue } from "./values";
import { AGENT_ADAPTER_STORAGE_KEY, adapterRepairCommand, preferredCodingAdapterId, probeAdapters, selectedAgentAdapterIdFromSettings } from "./shell/adapters";
import type { AgentDecompositionRequest, ErrorToast } from "./shell/types";
import { DESKTOP_ONBOARDING_VERSION, desktopOnboardingStep, resolveDesktopOnboardingVersion } from "./shell/onboarding";
import { agentMessages, dedupeActivity, deliveryImageAttachment, listSessions, nodeHistorySessionId, nodeTranscript } from "./shell/transcripts";
import { createShell, neighborPane, readLayoutViewport, stressCommand, terminalFrameRuntimeStatus } from "./shell/panes";
import { useConfirmation } from "./shell/useConfirmation";
import { usePlanPersistence } from "./shell/usePlanPersistence";
import { useCanvases } from "./shell/useCanvases";
import { useAgentSession } from "./shell/useAgentSession";
import { useAgentLauncher } from "./shell/useAgentLauncher";
import { useTaskReview } from "./shell/useTaskReview";
import { useWorktreeCleanup } from "./shell/useWorktreeCleanup";
import { useSpecialists } from "./shell/useSpecialists";
import { useProjectDocuments } from "./shell/useProjectDocuments";
import { useTaskPlanning } from "./shell/useTaskPlanning";
import { useAdapterMaintenance } from "./shell/useAdapterMaintenance";
import { useHistory } from "./shell/useHistory";
import { useLegacyRecovery } from "./shell/useLegacyRecovery";
import { useAgentControl } from "./shell/useAgentControl";


function DevToolsContextItem() {
  if (!import.meta.env.DEV) return null;
  return <><ContextMenuSeparator /><ContextMenuItem onSelect={() => void invoke("open_devtools").catch((cause) => console.error("Could not open DevTools.", cause))}><MonitorCog />Open DevTools</ContextMenuItem></>;
}

const hydratedTerminalFrames = new WeakMap<Record<string, PaneRuntime>, Map<string, TerminalFrame>>();
const SplitView = lazy(async () => ({
  default: (await import("./WorkspaceRuntimeSurface")).SplitView,
}));
const OpsSurface = lazy(async () => ({ default: (await import("./OpsSurface")).OpsSurface }));
const SettingsSurface = lazy(async () => ({ default: (await import("./SettingsSurface")).SettingsSurface }));
const UsageSurface = lazy(async () => ({
  default: (await import("./UsageSurface")).UsageSurface,
}));
const BotsSurface = lazy(async () => ({
  default: (await import("./BotsSurface")).BotsSurface,
}));
const SpecialistProposalDialog = lazy(async () => ({
  default: (await import("./BotsSurface")).SpecialistProposalDialog,
}));
const AgentCreatorForm = lazy(async () => ({ default: (await import("./AgentCreatorForm")).AgentCreatorForm }));
const loadShellPanels = () => import("./ShellPanels");
const OnboardingSurface = lazy(async () => ({ default: (await loadShellPanels()).OnboardingSurface }));
const ProjectIdentitySheet = lazy(async () => ({ default: (await loadShellPanels()).ProjectIdentitySheet }));
const ReviewDrawerSurface = lazy(async () => ({ default: (await loadShellPanels()).ReviewDrawerSurface }));
const TranscriptDrawerSurface = lazy(async () => ({ default: (await loadShellPanels()).TranscriptDrawerSurface }));
const UtilityPanelSurface = lazy(async () => ({ default: (await loadShellPanels()).UtilityPanelSurface }));
// Both render Markdown; loading them on demand keeps its parser out of startup.
const ProjectDocumentReviewDialog = lazy(async () => ({
  default: (await import("./ProjectDocumentReviewDialog")).ProjectDocumentReviewDialog,
}));
const UpdateReleaseNotesSheet = lazy(async () => ({
  default: (await import("./UpdaterPresentation")).UpdateReleaseNotesSheet,
}));

export function App() {
  const [connection, setConnection] = useState<CoreConnection>();

  const {
    confirmation, requestConfirmation, completeConfirmation,
  } = useConfirmation();
  const [coreStatus, setCoreStatus] = useState<CoreStatus>();
  const {
    projects,
    project,
    canvases,
    canvas,
    nodes,
    layout,
    layoutMode,
    focusedPaneId,
  } = useWorkspace();
  const runtimes = useRuntimes();
  const [zoomedPaneId, setZoomedPaneId] = useState<string | null>(null);
  useEffect(() => {
    if (!canvas) return;
    setCanvases((current) => current.map((candidate) =>
      candidate.id === canvas.id ? { ...candidate, nodes } : candidate));
  }, [canvas, nodes]);
  const [agentPlacement, setAgentPlacement] = useState<PanePlacement>("auto");
  const [adapters, setAdapters] = useState<Adapter[]>([]);
  const [agentProfiles, setAgentProfiles] = useState<AgentProfile[]>(defaultAgentProfiles);
  const [selectedAdapterId, setSelectedAdapterId] = useState("");
  const selectedAdapterIdRef = useRef("");
  const [agentPrompt, setAgentPrompt] = useState("");
  const [agentIntent, setAgentIntent] = useState<AgentSessionIntent>("code");
  const [agentTask, setAgentTask] = useState<OpsCard>();
  const [agentTaskRole, setAgentTaskRole] = useState<OpsAgentRole>("worker");
  const [agentCreatorOpen, setAgentCreatorOpen] = useState(false);
  const [bots, setBots] = useState<BotProfile[]>([]);
  const focusCreatedAgentRef = useRef(false);
  const [teamRailCollapsed, setTeamRailCollapsed] = useState(true);
  const [teamRailWidth, setTeamRailWidth] = useState(238);
  const [chatViews, setChatViews] = useState<Set<string>>(new Set());
  const [surface, setSurface] = useState<ShellSurface>("home");
  const [usageRefreshVersion, setUsageRefreshVersion] = useState(0);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [planActive, setPlanActive] = useState(false);
  const [autonomousPickup, setAutonomousPickup] = useState(false);
  const [autonomousConcurrency, setAutonomousConcurrency] = useState(4);
  const [agentAutonomyPolicy, setAgentAutonomyPolicy] = useState<AgentAutonomyPolicy>(defaultAgentAutonomyPolicy());
  const stickerLensSceneRef = useRef<StickerLensScene>(createStickerLensScene());
  const stickerLensReloadPendingRef = useRef(true);
  const [terminalStickerLensHost, setTerminalStickerLensHost] = useState<HTMLElement | null>(null);
  const [opsStickerLensHost, setOpsStickerLensHost] = useState<HTMLElement | null>(null);
  const [utilityPanelOpen, setUtilityPanelOpen] = useState(false);
  const [settingsPage, setSettingsPage] = useState<SettingsPage>("appearance");
  const [systemUsesLight, setSystemUsesLight] = useState(false);
  const [opsPage, setOpsPage] = useState<OpsPage>("floor");
  const [inspectedOpsCardId, setInspectedOpsCardId] = useState<string>();
  const [git, setGit] = useState<GitStatus>();
  const [gitDiff, setGitDiff] = useState<GitDiff>();
  const opsState = useOpsState();
  const [projectDocuments, setProjectDocuments] = useState<ProjectDocuments>();
  const [documentConflict, setDocumentConflict] = useState<ProjectDocuments>();
  const [documentSaveStatus, setDocumentSaveStatus] = useState<"idle" | "saving" | "saved" | "conflict" | "error">("idle");
  const [preferences, setPreferences] = useState<UiPreferences>(defaultUiPreferences);
  const [shortcuts, setShortcuts] = useState<ShortcutBindings>({ ...defaultShortcutBindings });
  const [compactWindow, setCompactWindow] = useState(false);
  const [smokeDiagnostics, setSmokeDiagnostics] = useState(false);
  const {
    summary: metricSummary,
    recordEvent: recordMetricEvent,
    recordProtocolUpdate,
    recordCoreFrameBuild,
    recordInputSent,
    recordPaint,
    recordResizePaint,
    refresh: refreshMetrics,
    reset: resetMetrics,
  } = useTerminalMetrics(import.meta.env.DEV || smokeDiagnostics);
  const [updateSmokeMode, setUpdateSmokeMode] = useState<"healthy" | "rollback" | null>(null);
  const [removeProject, setRemoveProject] = useState<Project>();
  const [customizeProject, setCustomizeProject] = useState<Project>();
  const [busy, setBusy] = useState(false);
  const [activatingProjectId, setActivatingProjectId] = useState<string>();
  const [startupReady, setStartupReady] = useState(false);
  const [safeStartupActive, setSafeStartupActive] = useState(false);
  const [recoveryNoticeOpen, setRecoveryNoticeOpen] = useState(false);
  const [autonomyReviewPending, setAutonomyReviewPending] = useState(false);
  const autonomyReviewPendingRef = useRef(false);
  const [onboardingVersion, setOnboardingVersion] = useState<number>();
  const [resettingPreferences, setResettingPreferences] = useState(false);
  const [preferencesStatus, setPreferencesStatus] = useState("");
  const [error, setCurrentError] = useState("");
  const [errorToasts, setErrorToasts] = useState<ErrorToast[]>([]);
  const nextErrorToastId = useRef(0);
  const setError = useCallback((nextError: string) => {
    setCurrentError(nextError);
    setErrorToasts((current) => nextError
      ? [{ id: nextErrorToastId.current++, message: nextError, open: true }, ...current.filter((toast) => toast.open && toast.message !== nextError)].slice(0, 3)
      : current.map((toast) => ({ ...toast, open: false })));
  }, []);
  const closeErrorToast = useCallback((toast: ErrorToast) => {
    setErrorToasts((current) => current.map((item) => item.id === toast.id ? { ...item, open: false } : item));
    setCurrentError((current) => current === toast.message ? "" : current);
  }, []);
  const parseTimersRef = useRef<Record<string, number>>({});
  const pendingParsesRef = useRef<Record<string, { runtime: PaneRuntime; lines: string[] }>>({});
  const parseVersionsRef = useRef<Record<string, number>>({});
  const settingsTimerRef = useRef<number | undefined>(undefined);
  const opsNodeRef = useRef<CanvasNode | undefined>(undefined);
  const projectDocumentsRef = useRef<ProjectDocuments | undefined>(undefined);
  const documentWritePendingRef = useRef(false);
  const documentWriteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const documentProposalHandlerRef = useRef<((proposal: AgentProjectDocumentProposal) => void) | undefined>(undefined);
  const taskCardProposalHandlerRef = useRef<((proposal: AgentTaskCardProposal) => Promise<void>) | undefined>(undefined);
  const agentDecompositionRequestRef = useRef<AgentDecompositionRequest | undefined>(undefined);
  const agentControlHandlerRef = useRef<((runtime: PaneRuntime, request: AgentControlRequest) => Promise<void>) | undefined>(undefined);
  const handledAgentControlIdsRef = useRef(new Set<string>());
  const layoutViewportRef = useRef<LayoutViewport>({ width: 0, height: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const preferencesRef = useRef<UiPreferences>(defaultUiPreferences);
  const agentAutonomyPolicyRef = useRef<AgentAutonomyPolicy>(defaultAgentAutonomyPolicy());
  const shortcutsRef = useRef<ShortcutBindings>({ ...defaultShortcutBindings });
  const agentProfilesRef = useRef<AgentProfile[]>(defaultAgentProfiles());
  const closingRef = useRef(false);
  const opsEventsRef = useRef<{
    planChanged: () => void;
    agentStarted: (payload: JsonObject) => void;
    agentClosed: (payload: JsonObject) => void;
  } | undefined>(undefined);
  const steeringDeliveryIdsRef = useRef(new Set<string>());
  const agentCompositionTimersRef = useRef<Record<string, number>>({});
  const pendingAgentCompositionsRef = useRef<Record<string, {
    canvasId: string;
    node: CanvasNode;
    composition: AgentCompositionState;
  }>>({});
  const agentCompositionQueueRef = useRef<Promise<void>>(Promise.resolve());
  const persistedAgentStatesRef = useRef<Record<string, string>>({});
  const navigationVersionRef = useRef(0);
  const activatingProjectIdRef = useRef<string | undefined>(undefined);
  const desktopOnboardingVersionRef = useRef<number | undefined>(undefined);
  const planActiveCanvasIdsRef = useRef(new Set<string>());
  const previousSurfaceRef = useRef<ShellSurface>("home");
  const updateSmokeBusyRef = useRef(false);
  const flushPendingSavesRef = useRef<() => Promise<void>>(async () => undefined);
  const applyUpdate = useCallback(async (updatePath: string) => {
    await flushPendingSavesRef.current();
    await applyDownloadedUpdate(updatePath);
    await closeAfterFlush();
  }, []);
  const updater = useUpdater(connection?.version, applyUpdate);

  const activatePlan = useCallback((canvasId = canvasRef.current?.id) => {
    if (!canvasId) return;
    planActiveCanvasIdsRef.current.add(canvasId);
    if (canvasRef.current?.id === canvasId) setPlanActive(true);
  }, []);

  const {
    opsTimerRef, opsRevisionByProjectRef, opsBaseByProjectRef, opsPersistQueueRef, opsProjectionQueueRef,
    queueOpsProjection, adoptOpsState, persistOpsQueued, changeOps, persistOpsImmediately, ensureOpsTaskLane,
  } = usePlanPersistence({
    documentWriteQueueRef, projectDocumentsRef, documentConflict, setDocumentSaveStatus,
    documentWritePendingRef, setProjectDocuments, setDocumentConflict, planActiveCanvasIdsRef, setError,
    project, runtimes, activatePlan,
  });
  useEffect(() => {
    projectDocumentsRef.current = projectDocuments;
  }, [projectDocuments]);
  preferencesRef.current = preferences;
  shortcutsRef.current = shortcuts;
  agentProfilesRef.current = agentProfiles;
  selectedAdapterIdRef.current = selectedAdapterId;
  desktopOnboardingVersionRef.current = onboardingVersion;
  useEffect(() => {
    if (project?.id) setOpsPage("floor");
  }, [project?.id]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const sync = () => setSystemUsesLight(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 980px)");
    const sync = () => setCompactWindow(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const closeForSmoke = () => {
      void getCurrentWindow().close();
    };
    window.addEventListener("wheeljack:smoke-close", closeForSmoke);
    return () => window.removeEventListener("wheeljack:smoke-close", closeForSmoke);
  }, []);
  useEffect(() => {
    if (!connection) return;
    void uiSmokeUpdateMode().then(setUpdateSmokeMode).catch(() => setUpdateSmokeMode(null));
    void uiSmokeEnabled().then(setSmokeDiagnostics).catch(() => setSmokeDiagnostics(false));
    void uiSmokeAutoClose().then(async (autoClose) => {
      if (!autoClose) return;
      const waitForUi = async (predicate: () => boolean, timeoutMilliseconds = 15_000) => {
        const deadline = performance.now() + timeoutMilliseconds;
        while (performance.now() < deadline) {
          if (predicate()) return true;
          await new Promise<void>((resolve) => window.setTimeout(resolve, 50));
        }
        return false;
      };
      const shellReady = await waitForUi(() => Boolean(
        document.querySelector(".wj-titlebar") &&
        document.querySelector('img[alt="wheeljack"]') &&
        document.querySelector("div.wj-app-shell") &&
        document.body.textContent?.includes("Smoke recovery"),
      ));
      setSurface("terminal");
      const recoveryReady = await waitForUi(() => Boolean(
        document.querySelector("[data-pane-id]") &&
        document.body.textContent?.includes("Smoke recovery"),
      ));
      const projectReady = await waitForUi(() => Boolean(
        document.querySelector('button.wj-nav-item[aria-label="Smoke recovery"]:not(:disabled)'),
      ));
      const smokeProjects = await callCore("project_list", {}).catch(() => []);
      const smokeCanvases = (await Promise.all(smokeProjects.map((item) =>
        callCore("canvas_list_project", { projectId: item.id }).catch(() => []),
      ))).flat();
      const recoveryStored = smokeCanvases.some((item) =>
        item.nodes.some((node) => nodeTranscript(node.data).includes("wheeljack smoke restart recovery")),
      );
      window.dispatchEvent(new KeyboardEvent("keydown", {
        key: "d",
        code: "KeyD",
        altKey: true,
        shiftKey: true,
        bubbles: true,
      }));
      const terminalReady = await waitForUi(() => Boolean(
        [...document.querySelectorAll("[data-pane-id]")].some((node) =>
          node.getAttribute("data-runtime-status") === "running" &&
          node.querySelector('textarea[aria-label="Terminal input"]')),
      ));
      const terminalInput = [...document.querySelectorAll("[data-pane-id]")]
        .find((node) => node.getAttribute("data-runtime-status") === "running")
        ?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Terminal input"]');
      if (terminalInput) {
        terminalInput.focus();
        terminalInput.value = "echo WHEELJACK_NATIVE_UI_SMOKE";
        terminalInput.dispatchEvent(new InputEvent("input", {
          bubbles: true,
          inputType: "insertText",
          data: terminalInput.value,
        }));
        terminalInput.dispatchEvent(new KeyboardEvent("keydown", {
          key: "Enter",
          code: "Enter",
          bubbles: true,
        }));
      }
      const terminalEcho = await waitForUi(() =>
        [...document.querySelectorAll('[aria-label="Terminal output"]')].some((node) =>
          node.textContent?.includes("WHEELJACK_NATIVE_UI_SMOKE")),
      );
      const recoveredSessions = await listSessions(10).catch(() => []);
      const recoveredCount = recoveredSessions.filter((session) => session.status === "disconnected").length;
      setSurface("settings");
      const settingsReady = await waitForUi(() =>
        [...document.querySelectorAll("h1")].some((node) => node.textContent?.trim() === "Appearance"),
      );
      setSettingsPage("agents");
      const autonomyReady = await waitForUi(() => Boolean(
        document.querySelector('[aria-label="Agent autonomy"]')
        && document.querySelector('[aria-label="Spawn agents"]')
        && document.querySelector('[aria-label="Maximum spawn depth"]')
        && document.body.textContent?.includes("Autonomy history"),
      ));
      const ready = shellReady && recoveryReady && projectReady && recoveryStored && terminalReady && terminalEcho && settingsReady && autonomyReady && recoveredCount > 0;
      const smokeMessage = ready
        ? `Native Tauri shell, recovery pane, live terminal, agent autonomy settings, and wheeljack-core passed (${recoveredCount} recovered session).`
        : `Native UI smoke failed: shell=${shellReady}, recovery=${recoveryReady}/${projectReady}, stored=${recoveryStored}, terminal=${terminalReady}/${terminalEcho}, settings=${settingsReady}/${autonomyReady}, recovered=${recoveredCount}, projects=${smokeProjects.length}, canvases=${smokeCanvases.length}, nodes=${smokeCanvases.reduce((sum, item) => sum + item.nodes.length, 0)}.`;
      await completeUiSmoke(ready, smokeMessage);
      await getCurrentWindow().close();
    }).catch(async (cause) => {
      const detail = `UI smoke failed: ${message(cause)}`;
      setError(detail);
      await completeUiSmoke(false, detail).catch(() => undefined);
      await getCurrentWindow().close();
    });
  }, [connection, setError]);
  useEffect(() => {
    if (!updateSmokeMode || updateSmokeBusyRef.current) return;
    updateSmokeBusyRef.current = true;
    void updater.checkNow()
      .then(async () => {
        if (await updater.installNow()) return true;
        const downloaded = await updater.downloadNow();
        if (!downloaded) return false;
        return updater.installNow(downloaded.updatePath);
      })
      .then((installed) => {
        if (!installed) setError(`The ${updateSmokeMode} updater smoke could not install its staged update.`);
      });
  }, [setError, updateSmokeMode, updater]);
  useEffect(() => {
    const root = document.documentElement;
    const theme = resolvedTheme(preferences, systemUsesLight);
    root.dataset.theme = theme.variant === "light" ? "paper" : "graphite";
    root.style.colorScheme = theme.variant;
    for (const [key, value] of Object.entries(themeCss(theme))) root.style.setProperty(key, value);
    root.style.setProperty("--wj-heading-font", preferences.headingFontFamily);
    root.style.setProperty("--wj-ui-font", preferences.uiFontFamily);
    root.style.setProperty("--wj-code-font", preferences.codeFontFamily);
    root.style.setProperty("--wj-ui-size", `${preferences.uiFontSize}px`);
    root.style.setProperty("--wj-terminal-size", `${preferences.terminalFontSize}px`);
  }, [preferences, systemUsesLight]);
  useEffect(() => {
    if (isTauri()) void getCurrentWebview().setZoom(preferences.uiScale).catch((cause) => setError(`Could not apply UI scale: ${message(cause)}`));
  }, [preferences.uiScale, setError]);
  const saveDesktopOnboardingVersion = useCallback(async (version: number) => {
    await callCore("settings_import", { settings: { desktopOnboardingVersion: version } });
    desktopOnboardingVersionRef.current = version;
    setOnboardingVersion(version);
  }, []);
  const flushAgentComposition = useCallback((nodeId: string): Promise<void> => {
    window.clearTimeout(agentCompositionTimersRef.current[nodeId]);
    delete agentCompositionTimersRef.current[nodeId];
    const pending = pendingAgentCompositionsRef.current[nodeId];
    if (!pending) return Promise.resolve();
    const onScreen = canvasRef.current?.id === pending.canvasId;
    const currentNode = onScreen ? nodesRef.current.find((item) => item.id === nodeId) : undefined;
    if (currentNode && stringValue(currentNode.data, "sessionId")?.startsWith("pending:")) {
      // Its agent may yet fail to start. Saving now would leave the pane behind.
      agentCompositionTimersRef.current[nodeId] = window.setTimeout(() => void flushAgentComposition(nodeId), 320);
      return Promise.resolve();
    }
    delete pendingAgentCompositionsRef.current[nodeId];
    if (onScreen && !currentNode) return Promise.resolve();
    const source = currentNode ?? pending.node;
    const updated = {
      ...source,
      data: nodeDataWithAgentComposition(source.data, pending.composition),
      updatedAt: new Date().toISOString(),
    };
    const write = agentCompositionQueueRef.current
      .catch(() => undefined)
      .then(() => callCore("canvas_upsert_node", { canvasId: pending.canvasId, node: updated }))
      .then(() => undefined);
    agentCompositionQueueRef.current = write.catch((cause) => {
      setError(`Could not persist ${source.title} draft: ${message(cause)}`);
    });
    return agentCompositionQueueRef.current;
  }, [setError]);
  const flushAgentCompositions = useCallback(async () => {
    await Promise.all(Object.keys(pendingAgentCompositionsRef.current).map(flushAgentComposition));
    await agentCompositionQueueRef.current;
  }, [flushAgentComposition]);
  const saveAgentComposition = useCallback((node: CanvasNode, composition: AgentCompositionState) => {
    const activeCanvas = canvasRef.current;
    const currentNode = nodesRef.current.find((item) => item.id === node.id);
    if (!activeCanvas || activeCanvas.id !== node.canvasId || !currentNode) return;
    const updated = {
      ...currentNode,
      data: nodeDataWithAgentComposition(currentNode.data, composition),
      updatedAt: new Date().toISOString(),
    };
    setNodes((current) => current.map((item) => item.id === node.id ? updated : item));
    pendingAgentCompositionsRef.current[node.id] = {
      canvasId: activeCanvas.id,
      node: updated,
      composition,
    };
    window.clearTimeout(agentCompositionTimersRef.current[node.id]);
    agentCompositionTimersRef.current[node.id] = window.setTimeout(() => {
      void flushAgentComposition(node.id);
    }, 320);
  }, [flushAgentComposition]);
  const persistAgentNodeState = useCallback(
    (nodeId: string, messages: AgentMessage[], status?: string, dataPatch: JsonObject = {}) => {
      const node = nodesRef.current.find((item) => item.id === nodeId);
      const activeCanvas = canvasRef.current;
      if (!node || !activeCanvas) return;
      const preview = [...messages].reverse().find((message) =>
        message.text.trim() && ["user", "assistant"].includes(message.role),
      )?.text.trim().slice(0, 320);
      const { chatMessages: _legacyChatMessages, ...nodeData } = node.data;
      const nextStatus = status || nodeData.status;
      const nextPreview = preview || nodeData.chatPreview;
      if (
        Object.keys(dataPatch).length === 0
        &&
        !("chatMessages" in node.data)
        && nextStatus === nodeData.status
        && nextPreview === nodeData.chatPreview
      ) return;
      const updated = {
        ...node,
        data: {
          ...nodeData,
          ...dataPatch,
          ...(nextStatus ? { status: nextStatus } : {}),
          ...(nextPreview ? { chatPreview: nextPreview } : {}),
        },
        updatedAt: new Date().toISOString(),
      };
      setNodes((current) => current.map((item) => item.id === updated.id ? updated : item));
      void callCore("canvas_upsert_node", { canvasId: activeCanvas.id, node: updated })
        .catch((cause) => setError(`Could not persist ${node.title}: ${message(cause)}`));
    },
    [setError],
  );
  const applyStructuredParse = useCallback(async (runtime: PaneRuntime, parsed: AgentParseResult) => {
    const controlSessionId = runtime.sessionId || runtime.historySessionId || runtime.nodeId;
    for (const text of parsed.controls ?? []) {
      for (const proposal of parseProjectDocumentProposals(text)) {
        documentProposalHandlerRef.current?.(proposal);
      }
      for (const proposal of parseAgentTaskCardProposals(text)) {
        void taskCardProposalHandlerRef.current?.(proposal);
      }
      const decomposition = parseOpsDecompositionProposal(text);
      const request = agentDecompositionRequestRef.current;
      if (decomposition && request?.requestId === decomposition.requestId && request.parentId === decomposition.parentId) {
        window.clearTimeout(request.timeout);
        agentDecompositionRequestRef.current = undefined;
        request.resolve(decomposition);
      }
      for (const control of parseAgentControlRequests(text)) {
        const key = `${controlSessionId}:${control.id}`;
        if (handledAgentControlIdsRef.current.has(key)) continue;
        handledAgentControlIdsRef.current.add(key);
        void agentControlHandlerRef.current?.(runtime, control).catch((cause) => {
          setError(`Agent control failed: ${message(cause)}`);
        });
      }
    }
    const failure = [...parsed.events].reverse().find((event) => event.type === "error");
    const messages = parsed.messages.map((item) => ({
      ...item,
      tool: item.kind === "tool" ? item.title ?? "Tool" : undefined,
      status: ["status", "approval", "question", "error"].includes(item.kind) ? item.kind : undefined,
    }));
    const latestVisibleAgentText = [...messages].reverse().find((item) =>
      item.role === "assistant" && item.text.trim())?.text.trim().slice(0, 500);
    const liveRuntime = currentRuntimes()[runtime.nodeId] ?? runtime;
    const runtimeMessages = reconcileParsedAgentMessages(liveRuntime.messages, messages, runtime.nodeId);
    const status = agentParseStatus(parsed, runtimeMessages, liveRuntime.status, liveRuntime.turnStartLine);
    setRuntimes((current) => ({
      ...current,
      [runtime.nodeId]: {
        ...current[runtime.nodeId],
        messages: reconcileParsedAgentMessages(current[runtime.nodeId]?.messages ?? [], messages, runtime.nodeId),
        protocolSequence: Math.max(current[runtime.nodeId]?.protocolSequence ?? 0, runtime.protocolSequence ?? 0),
        status,
        endedAt: isTerminalSessionStatus(status) ? current[runtime.nodeId]?.endedAt ?? new Date().toISOString() : undefined,
        statusSummary: status === "failed"
          ? failure?.text ?? "Agent turn failed."
          : status === "canceled" ? "Turn canceled."
          : status === "completed" ? "Turn completed."
          : status === "running" ? undefined
          : current[runtime.nodeId]?.statusSummary,
      },
    }));
    persistAgentNodeState(runtime.nodeId, runtimeMessages, status);
    const eventSessionId = runtime.sessionId || runtime.historySessionId;
    if (eventSessionId && status !== "canceling" && persistedAgentStatesRef.current[runtime.nodeId] !== status) {
      persistedAgentStatesRef.current[runtime.nodeId] = status;
      await callCore("session_event_append", { req: {
        sessionId: eventSessionId,
        kind: "agent_protocol",
        status,
        message: failure?.text ?? latestVisibleAgentText
          ?? (status === "completed"
            ? "Agent turn completed."
            : status === "canceled" ? "Agent turn canceled." : `Agent is ${status}.`),
        payload: { nodeId: runtime.nodeId, adapterId: runtime.adapterId },
      } });
    }
    if (desktopOnboardingVersionRef.current === 0 && isSuccessfulOnboardingTurn(parsed, status)) {
      try {
        await saveDesktopOnboardingVersion(DESKTOP_ONBOARDING_VERSION);
      } catch (cause) {
        setError(`The first agent finished, but onboarding could not be saved: ${message(cause)}`);
      }
    }
  }, [persistAgentNodeState, saveDesktopOnboardingVersion, setError]);
  const scheduleStructuredParse = useCallback(
    (runtime: PaneRuntime, lines: string[]) => {
      const sessionId = runtime.sessionId;
      pendingParsesRef.current[sessionId] = { runtime, lines };
      if (parseTimersRef.current[sessionId] !== undefined) return;
      parseTimersRef.current[sessionId] = window.setTimeout(async () => {
        delete parseTimersRef.current[sessionId];
        const pending = pendingParsesRef.current[sessionId];
        delete pendingParsesRef.current[sessionId];
        if (!pending) return;
        const { runtime, lines } = pending;
        const version = (parseVersionsRef.current[sessionId] ?? 0) + 1;
        parseVersionsRef.current[sessionId] = version;
        try {
          const parsed = await callCore("agent_protocol_parse", { req: {
            adapterId: runtime.adapterId,
            protocol: runtime.protocol,
            nodeId: runtime.nodeId,
            lines,
          } });
          if (parseVersionsRef.current[sessionId] !== version) return;
          if ((currentRuntimes()[runtime.nodeId]?.protocolSequence ?? 0) > (runtime.protocolSequence ?? 0)) return;
          await applyStructuredParse(runtime, parsed);
        } catch (cause) {
          if (parseVersionsRef.current[sessionId] === version) setError(message(cause));
        }
      }, 50);
    },
    [applyStructuredParse, setError],
  );

  const handleCoreEvent = useEventCallback(
    (envelope: CoreEventEnvelope) => {
      recordMetricEvent(envelope.sequence);
      if (envelope.event === "updater:progress") {
        updater.onProgress(envelope.payload as unknown as UpdateProgress);
      } else if (envelope.event === "usage:updated") {
        setUsageRefreshVersion((version) => version + 1);
      } else if (envelope.event === "usage:error") {
        setError(`Usage accounting failed: ${stringValue(envelope.payload, "message") ?? "unknown error"}`);
      } else if (envelope.event === "agent:prompt-delivery-error" || envelope.event === "history:persistence-error") {
        const detail = stringValue(envelope.payload, "message") ?? "Local session history could not be saved.";
        const sessionId = stringValue(envelope.payload, "sessionId");
        setError(detail);
        setRuntimes((current) => Object.fromEntries(Object.entries(current).map(([id, runtime]) => [
          id, runtime.sessionId === sessionId ? { ...runtime, statusSummary: detail } : runtime,
        ])));
      } else if (envelope.event === "agent:prompt-delivery") {
        const delivery = envelope.payload as unknown as PromptDelivery;
        if (!delivery.sessionId || !delivery.id) return;
        setRuntimes((current) => {
          const runtime = Object.values(current).find((candidate) => (candidate.sessionId || candidate.historySessionId) === delivery.sessionId);
          if (!runtime) return current;
          const deliveries = (runtime.promptDeliveries ?? []).filter((item) => item.id !== delivery.id);
          if (!["delivered", "canceled"].includes(delivery.state)) deliveries.push(delivery);
          deliveries.sort((left, right) => left.seq - right.seq);
          const messages = runtime.messages.map((item) => item.deliveryId === delivery.id
            ? {
                ...item,
                text: delivery.payload?.historyText ?? item.text,
                deliveryState: delivery.state,
              }
            : item);
          return {
            ...current,
            [runtime.nodeId]: { ...runtime, promptDeliveries: deliveries, messages },
          };
        });
      } else if (envelope.event === "terminal:frame") {
        const frame = envelope.payload as unknown as TerminalFrame;
        if (frame.metrics) recordCoreFrameBuild(frame.metrics.frameBuildMs);
        const runtime = Object.values(currentRuntimes()).find(
          (candidate) => (candidate.terminalSessionId ?? candidate.sessionId) === frame.sessionId,
        );
        if (!runtime) return;
        // Frames go straight to the pane's screen store. Only a real status change
        // touches the runtime map, so terminal output never re-renders the shell.
        publishTerminalFrame(runtime.nodeId, frame);
        const status = terminalFrameRuntimeStatus(runtime);
        if (status !== runtime.status) {
          setRuntimes((current) => {
            const live = current[runtime.nodeId];
            if (!live || live.status === status) return current;
            return { ...current, [runtime.nodeId]: { ...live, status } };
          });
        }
      } else if (envelope.event === "agent:protocol-update") {
        recordProtocolUpdate();
        const sessionId = stringValue(envelope.payload, "sessionId");
        const runtimeInstanceId = stringValue(envelope.payload, "runtimeInstanceId");
        const seq = numberValue(envelope.payload, "seq");
        if (!sessionId || !runtimeInstanceId || seq === undefined) return;
        if (parseTimersRef.current[sessionId] !== undefined) {
          window.clearTimeout(parseTimersRef.current[sessionId]);
          delete parseTimersRef.current[sessionId];
        }
        delete pendingParsesRef.current[sessionId];
        parseVersionsRef.current[sessionId] = (parseVersionsRef.current[sessionId] ?? 0) + 1;
        const runtime = Object.values(currentRuntimes()).find((candidate) =>
          candidate.sessionId === sessionId &&
          (candidate.runtimeInstanceId ?? candidate.sessionId) === runtimeInstanceId);
        if (!runtime || seq <= (runtime.protocolSequence ?? 0)) return;
        const parsed: AgentParseResult = {
          events: Array.isArray(envelope.payload.events) ? envelope.payload.events as AgentParseResult["events"] : [],
          messages: Array.isArray(envelope.payload.messages) ? envelope.payload.messages as AgentMessage[] : [],
          controls: Array.isArray(envelope.payload.controls) ? envelope.payload.controls.filter((value): value is string => typeof value === "string") : [],
          active: envelope.payload.active === true,
        };
        void applyStructuredParse({ ...runtime, protocolSequence: seq }, parsed)
          .catch((cause) => setError(message(cause)));
      } else if (envelope.event === "terminal:title") {
        const sessionId = stringValue(envelope.payload, "sessionId");
        const title = stringValue(envelope.payload, "title");
        if (sessionId && title) {
          setNodes((current) => current.map((node) =>
            stringValue(node.data, "sessionId") === sessionId ? { ...node, title } : node,
          ));
        }
      } else if (envelope.event === "pty:data") {
        const sessionId = stringValue(envelope.payload, "sessionId");
        if (sessionId && historyTranscriptRef.current?.sessionId === sessionId && !historyTranscriptRef.current.match) {
          window.clearTimeout(verificationOutputTimerRef.current);
          verificationOutputTimerRef.current = window.setTimeout(() => {
            void callCore("session_transcript_page", { sessionId, visible: true, limit: 500 }).then((transcript) => {
              setHistoryTranscript((current) => current?.sessionId === sessionId && !current.match
                ? {
                    ...current,
                    text: transcript.text,
                    chunkCount: transcript.chunkCount,
                    totalChunkCount: transcript.totalChunkCount,
                    beforeSeq: transcript.startSeq ?? undefined,
                    hasMore: transcript.hasMore,
                  }
                : current);
            }).catch(() => undefined);
          }, 250);
        }
      } else if (envelope.event === "ops:plan-changed") {
        if (stringValue(envelope.payload, "projectId") === projectRef.current?.id) opsEventsRef.current?.planChanged();
      } else if (envelope.event === "ops:agent-started") {
        opsEventsRef.current?.agentStarted(envelope.payload);
      } else if (envelope.event === "ops:agent-closed") {
        opsEventsRef.current?.agentClosed(envelope.payload);
      } else if (envelope.event === "ops:scheduler-error") {
        setError(`Autonomous work hit a problem and will keep retrying: ${stringValue(envelope.payload, "message") ?? "unknown native error"}`);
      } else if (envelope.event === "activity:event") {
        const live = envelope.payload as unknown as ActivityEvent;
        setActivity((current) => dedupeActivity([live, ...current]));
        setRuntimes((current) => {
          const runtime = Object.values(current).find((candidate) => candidate.sessionId === live.sessionId);
          if (!runtime) return current;
          if (runtime.structured && live.status === "running" && ["needs_input", "canceling", "failed", "completed", "canceled"].includes(runtime.status)) {
            return current;
          }
          return {
            ...current,
            [runtime.nodeId]: {
              ...runtime,
              status: live.status,
              endedAt: isTerminalSessionStatus(live.status) ? runtime.endedAt ?? new Date().toISOString() : undefined,
              statusSummary: visibleRunStateDetail(live.status, live.message),
            },
          };
        });
      } else if (
        envelope.event === "pty:exit" ||
        envelope.event === "agent:structured-exit"
      ) {
        const sessionId = stringValue(envelope.payload, "sessionId");
        const exitCode = numberValue(envelope.payload, "exitCode");
        const incompleteTurn = envelope.payload.incompleteTurn === true;
        const terminationReason = stringValue(envelope.payload, "terminationReason");
        const attachedTerminalExit = envelope.event === "pty:exit" && envelope.payload.transient === true;
        const attachedRuntime = envelope.event === "pty:exit"
          ? Object.values(currentRuntimes()).find((candidate) => candidate.terminalSessionId === sessionId)
          : undefined;
        if (attachedTerminalExit) {
          if (attachedRuntime) {
            setChatViews((current) => new Set(current).add(attachedRuntime.nodeId));
            setRuntimes((current) => ({
              ...current,
              [attachedRuntime.nodeId]: {
                ...current[attachedRuntime.nodeId],
                terminalSessionId: undefined,
              },
            }));
            clearTerminalFrames(attachedRuntime.nodeId);
          }
        } else {
          const endedAt = new Date().toISOString();
          setSessions((current) =>
            current.map((session) =>
              session.id === sessionId
                ? { ...session, status: agentExitStatus(undefined, exitCode, incompleteTurn, terminationReason), endedAt }
                : session,
            ),
          );
          setHistoryTranscript((current) => {
            if (!current || current.sessionId !== sessionId) return current;
            return { ...current, status: agentExitStatus(undefined, exitCode, incompleteTurn, terminationReason) };
          });
          setRuntimes((current) => {
            const runtime = Object.values(current).find(
              (candidate) => candidate.sessionId === sessionId,
            );
            if (!runtime) return current;
            const exitStatus = agentExitStatus(runtime.status, exitCode, incompleteTurn, terminationReason);
            const exitMessage = terminationReason === "completed"
              ? "Agent closed after completing its task."
              : terminationReason === "canceled"
              ? "Agent session canceled."
              : terminationReason === "shutdown"
              ? "Agent disconnected when wheeljack closed."
              : incompleteTurn
              ? "Agent process exited before the turn completed."
              : exitCode === undefined
              ? "Connection ended without an exit code."
              : `Exit code ${exitCode}`;
            return {
              ...current,
              [runtime.nodeId]: {
                ...runtime,
                status: exitStatus,
                endedAt,
                statusSummary: exitMessage,
                messages: exitStatus === "failed" && runtime.messages.at(-1)?.kind !== "error"
                  ? [...runtime.messages, {
                      id: crypto.randomUUID(),
                      role: "system",
                      kind: "error",
                      text: `Agent process failed: ${exitMessage}`,
                    }]
                  : runtime.messages,
              },
            };
          });
        }
      }
    },
  );

  useEffect(() => {
    let cancelled = false;
    const parseTimers = parseTimersRef.current;
    const startupNavigation = navigationVersionRef.current;
    void connectCore(handleCoreEvent)
      .then(async (connected) => {
        if (cancelled) return;
        const updateHealthy = await completeUpdateHealth();
        if (cancelled) return;
        if (updateHealthy) updater.acknowledgeInstalledUpdate(connected.version);
        setConnection(connected);
        const [status, existingProjects, detectedAdapters, existingSessions, existingActivity, savedSettings, legacyWindowsPreferences] = await Promise.all([
          callCore("core_status", {}),
          callCore("project_list", {}),
          callCore("adapter_detect", {}),
          listSessions(100),
          callCore("activity_list", { limit: 100 }),
          callCore("settings_export", {}),
          legacyWindowsUiPreferences(),
        ]);
        if (cancelled) return;
        let effectiveSettings = savedSettings;
        const legacyDesktopPreferences = !savedSettings.desktopUiPreferences && legacyWindowsPreferences
          ? normalizeLegacyWindowsPreferences(legacyWindowsPreferences)
          : undefined;
        if (legacyDesktopPreferences) {
          await callCore("settings_import", { settings: { desktopUiPreferences: legacyDesktopPreferences } });
          effectiveSettings = await callCore("settings_export", {});
        }
        const onboardingVersion = resolveDesktopOnboardingVersion(effectiveSettings, {
          migrated: status.migrated,
          projects: existingProjects,
          sessions: existingSessions,
          activity: existingActivity,
        });
        if (!Object.prototype.hasOwnProperty.call(effectiveSettings, "desktopOnboardingVersion")) {
          await callCore("settings_import", { settings: { desktopOnboardingVersion: onboardingVersion } });
        }
        desktopOnboardingVersionRef.current = onboardingVersion;
        setOnboardingVersion(onboardingVersion);
        const savedProfiles = agentProfilesFromSettings(effectiveSettings);
        const savedAgentAutonomyPolicy = agentAutonomyPolicyFromSettings(effectiveSettings);
        const savedPreferences = preferencesFromSettings(effectiveSettings);
        const savedShortcuts = shortcutBindingsFromSettings(effectiveSettings, status.platform);
        setCoreStatus(status);
        setProjects(existingProjects);
        setSessions(existingSessions);
        setActivity(dedupeActivity(existingActivity));
        setPreferences(savedPreferences);
        preferencesRef.current = savedPreferences;
        setShortcuts(savedShortcuts);
        shortcutsRef.current = savedShortcuts;
        setAgentProfiles(savedProfiles);
        agentProfilesRef.current = savedProfiles;
        setAgentAutonomyPolicy(savedAgentAutonomyPolicy);
        agentAutonomyPolicyRef.current = savedAgentAutonomyPolicy;
        autonomyReviewPendingRef.current = agentAutonomyNeedsReview(savedAgentAutonomyPolicy, effectiveSettings);
        setAutonomyReviewPending(autonomyReviewPendingRef.current);
        const safeStartup = Boolean(status.startupRecovery?.safeMode);
        setSafeStartupActive(safeStartup);
        setRecoveryNoticeOpen(status.startupRecovery?.previousUncleanShutdown === true);
        setAdapters(detectedAdapters.map((adapter) =>
          !safeStartup && adapter.supportsStructured ? { ...adapter, status: "" } : adapter));
        const savedAdapterId = selectedAgentAdapterIdFromSettings(effectiveSettings)
          || localStorage.getItem(AGENT_ADAPTER_STORAGE_KEY)
          || "";
        const preferredAdapterId = preferredCodingAdapterId(detectedAdapters, savedProfiles, savedAdapterId);
        selectedAdapterIdRef.current = preferredAdapterId;
        setSelectedAdapterId(preferredAdapterId);
        if (!selectedAgentAdapterIdFromSettings(effectiveSettings) && preferredAdapterId) {
          await callCore("settings_import", { settings: { selectedAgentAdapterId: preferredAdapterId } });
        }
        const startupProject = existingProjects.find((candidate) => candidate.pathExists !== false);
        if (cancelled) return;
        setStartupReady(true);
        if (startupProject && !safeStartup && navigationVersionRef.current === startupNavigation) {
          if (onboardingVersion) setSurface("terminal");
          activateProject(startupProject);
        }
        if (!safeStartup) {
          probeAdapters(detectedAdapters, savedProfiles, startupProject?.agentAccess).then(setAdapters);
        }
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(message(cause));
        setStartupReady(true);
      });
    return () => {
      cancelled = true;
      for (const timer of Object.values(parseTimers)) window.clearTimeout(timer);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      window.clearTimeout(layoutTimerRef.current);
      // eslint-disable-next-line react-hooks/exhaustive-deps
      window.clearTimeout(opsTimerRef.current);
      window.clearTimeout(settingsTimerRef.current);
      window.clearTimeout(verificationOutputTimerRef.current);
    };
    // The core channel is connected exactly once for this webview lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activateProject = async (nextProject: Project, targetNodeId?: string) => {
    if (nextProject.pathExists === false) {
      setError(`${nextProject.name} is no longer available at ${nextProject.path}. Relink the project folder to continue.`);
      return false;
    }
    if (activatingProjectIdRef.current) return false;
    const previousProject = projectRef.current;
    const previousCanvases = canvasesRef.current;
    activatingProjectIdRef.current = nextProject.id;
    setActivatingProjectId(nextProject.id);
    setBusy(true);
    setError("");
    taskWorkspaceSweepCompletedRef.current.delete(nextProject.id);
    taskWorkspaceSweepAttemptsRef.current.delete(nextProject.id);
    try {
      if (projectRef.current && projectRef.current.id !== nextProject.id) {
        await flushPendingSavesRef.current();
      }
      let projectCanvases = await callCore("canvas_list_project", {
        projectId: nextProject.id,
      });
      if (!projectCanvases.length) {
        const created = await callCore("canvas_create_project", {
          projectId: nextProject.id,
          name: "Canvas 1",
        });
        projectCanvases = [created];
      }
      const targetCanvasSummary = projectCanvases.find((candidate) => candidate.nodes.some((node) => node.id === targetNodeId))
        ?? projectCanvases.find((candidate) => candidate.id === preferencesRef.current.lastCanvasByProject[nextProject.id])
        ?? projectCanvases[0];
      if (!targetCanvasSummary) throw new Error("The project has no canvas to open.");
      const targetCanvas = await callCore("canvas_get", { canvasId: targetCanvasSummary.id });
      setProject(nextProject);
      setCanvases(projectCanvases);
      await activateCanvas(targetCanvas, true);
      projectDocumentsRef.current = undefined;
      setProjectDocuments(undefined);
      setDocumentConflict(undefined);
      setDocumentSaveStatus("idle");
      await Promise.all([refreshProjectData(nextProject), refreshProjectDocuments(nextProject, true)]);
      setTaskWorkspaceSweepVersion((current) => current + 1);
      return true;
    } catch (cause) {
      if (canvasRef.current?.projectId !== nextProject.id) {
        setProject(previousProject);
        setCanvases(previousCanvases);
      }
      setError(message(cause));
      return false;
    } finally {
      activatingProjectIdRef.current = undefined;
      setActivatingProjectId(undefined);
      setBusy(false);
    }
  };

  const activateCanvas = async (canvasSummary: Canvas, authoritative = false) => {
    const nextCanvas = authoritative
      ? canvasSummary
      : await callCore("canvas_get", { canvasId: canvasSummary.id });
    if (canvasRef.current && canvasRef.current.id !== canvasSummary.id) {
      await flushPendingSavesRef.current();
    }
    await flushAgentCompositions();
    const degraded: string[] = [];
    const visibleNodes = nextCanvas.nodes.filter((node) => node.kind !== "ops_state");
    const projectAgentNodes = canvasesRef.current
      .flatMap((candidate) => candidate.id === nextCanvas.id ? nextCanvas.nodes : candidate.nodes)
      .filter((node) => node.kind === "agent_terminal");
    const opsNode = nextCanvas.nodes.find((node) => node.kind === "ops_state");
    const [canonicalOps, schedulerConfig] = await Promise.all([
      callCore("ops_project_state_get", { projectId: nextCanvas.projectId }),
      callCore("ops_scheduler_status", { projectId: nextCanvas.projectId }),
    ]);
    const storedOps = parseOpsState(canonicalOps ? canonicalOps.state as unknown as JsonObject : opsNode?.data);
    const documents = projectDocumentsRef.current;
    const mergedOps = !canonicalOps && documents && documents.projectPath === projectRef.current?.path
      ? mergeProjectDocuments(storedOps, documents)
      : storedOps;
    const nextPlanActive = planActiveCanvasIdsRef.current.has(nextCanvas.id)
      || hasMeaningfulPlanState(mergedOps)
      || (documents?.projectPath === projectRef.current?.path && hasProjectPlanDocuments(documents));
    const normalizedOps = normalizeOpsAgentIdentities(
      mergedOps,
      opsAgentAliases(projectAgentNodes),
    );
    const [savedLayout, sessions] = await Promise.all([
      callCore("canvas_layout_get", {
        canvasId: nextCanvas.id,
      }).catch((cause) => {
        degraded.push(`layout: ${message(cause)}`);
        return null;
      }),
      listSessions(100).catch((cause) => {
        degraded.push(`recent sessions: ${message(cause)}`);
        return [];
      }),
    ]);
    const runtimeNodes = [...new Map(
      [...visibleNodes, ...projectAgentNodes].map((node) => [node.id, node]),
    ).values()];
    const hydrated = await hydrateRuntimes(runtimeNodes, sessions);
    const reconciledRoot = reconcileLayout(savedLayout?.root, visibleNodes.map((node) => node.id));
    const nextLayoutMode: LayoutMode = savedLayout ? savedLayout.mode === "auto" ? "auto" : "manual" : "auto";
    const nextViewport = readLayoutViewport(stageRef.current, layoutViewportRef.current);
    const root = nextLayoutMode === "auto"
      ? buildSmartLayout(leaves(reconciledRoot), nextViewport)
      : reconciledRoot;
    const nextOps = recoverOpsVerificationRuns(
      normalizedOps,
      new Set(),
      // Report-backed runs consult session_statuses below, even outside the recent sessions list.
      new Set(normalizedOps.cards.flatMap((card) =>
        card.report && card.verificationRun?.status === "running" ? [card.verificationRun.sessionId] : [])),
    );
    const recoveredVerification = nextOps.cards.some((card, index) => card !== normalizedOps.cards[index]);
    const importedInitialPlan = !canonicalOps && hasMeaningfulPlanState(nextOps);
    if (recoveredVerification || importedInitialPlan) {
      const activeProject = projectRef.current;
      if (!activeProject || activeProject.id !== nextCanvas.projectId) {
        throw new Error("Could not persist interrupted verification for an inactive project.");
      }
      await persistOpsQueued(nextOps, nextCanvas, activeProject, hydrated, visibleNodes);
    }
    const activeSchedulerConfig = schedulerConfig?.enabled && schedulerConfig.canvasId !== nextCanvas.id
      ? await callCore("ops_scheduler_configure", {
          projectId: nextCanvas.projectId,
          canvasId: nextCanvas.id,
          enabled: true,
          paused: schedulerConfig.paused,
          concurrencyLimit: schedulerConfig.concurrencyLimit,
          adapterId: schedulerConfig.adapterId,
        }).catch((cause) => {
          degraded.push(`scheduler: ${message(cause)}`);
          return schedulerConfig;
        })
      : schedulerConfig;
    await Promise.all(Object.values(currentRuntimes()).flatMap((runtime) =>
      runtime.terminalSessionId
        ? [callCore("pty_kill", { sessionId: runtime.terminalSessionId }).catch(() => undefined)]
        : [],
    ));
    setCanvases((current) => current.map((item) => item.id === nextCanvas.id ? nextCanvas : item));
    opsRevisionByProjectRef.current.set(nextCanvas.projectId, canonicalOps?.revision ?? 0);
    opsBaseByProjectRef.current.set(nextCanvas.projectId, normalizedOps);
    if (nextPlanActive) planActiveCanvasIdsRef.current.add(nextCanvas.id);
    setPlanActive(nextPlanActive);
    setAutonomousPickup(Boolean(activeSchedulerConfig?.enabled && !activeSchedulerConfig.paused));
    setAutonomousConcurrency(activeSchedulerConfig?.concurrencyLimit ?? 4);
    setCanvas(nextCanvas);
    if (preferencesRef.current.lastCanvasByProject[nextCanvas.projectId] !== nextCanvas.id) {
      updatePreferences({
        lastCanvasByProject: {
          ...preferencesRef.current.lastCanvasByProject,
          [nextCanvas.projectId]: nextCanvas.id,
        },
      });
    }
    opsNodeRef.current = canonicalOps ? undefined : opsNode;
    setOpsState(nextOps);
    setSessions(sessions);
    setNodes(visibleNodes);
    setRuntimes(hydrated);
    // Restored screens are published only once their runtimes are live, so the
    // screen store never holds a pane the runtime map does not know about.
    for (const [nodeId, frame] of hydratedTerminalFrames.get(hydrated) ?? []) {
      publishTerminalFrame(nodeId, frame);
    }
    layoutViewportRef.current = nextViewport;
    const initialFocus = leaves(root)[0] ?? null;
    setLayout(root);
    setLayoutMode(nextLayoutMode);
    setFocusedPaneId(initialFocus);
    setChatViews(
      new Set(
        visibleNodes
          .filter((node) => node.kind === "agent_terminal")
          .map((node) => node.id),
      ),
    );
    if (canonicalOps && nextPlanActive && projectRef.current?.id === nextCanvas.projectId) {
      void queueOpsProjection(nextOps, projectRef.current, hydrated, visibleNodes)
        .catch((cause) => setError(`Could not refresh task projections: ${message(cause)}`));
    }
    if (degraded.length > 0) {
      setError(`Canvas opened with degraded state (${degraded.join("; ")}). Retry the canvas to restore it.`);
    }
  };

  const {
    canvasMenuId, setCanvasMenuId, canvasNameDraft, setCanvasNameDraft, layoutTimerRef, persistLayout,
    applyLayout, rollbackOptimisticPane, enableSmartLayout, createCanvas, openCanvasMenu, renameCanvas,
    deleteCanvas,
  } = useCanvases({
    setError, setChatViews, setZoomedPaneId, stageRef, layoutViewportRef, surface, canvas, project, setBusy,
    canvases, activateCanvas, requestConfirmation, opsTimerRef,
  });

  const refreshProjectData = async (nextProject = project) => {
    const [nextActivity, nextSessions] = await Promise.all([
      callCore("activity_list", { limit: 100 }),
      listSessions(100),
    ]);
    setActivity(nextActivity);
    setSessions(nextSessions);
    if (!nextProject) return;
    const [nextGit, nextDiff] = await Promise.all([
      callCore("git_status", { path: nextProject.path, includeWorktrees: false }),
      callCore("git_diff", { path: nextProject.path }),
    ]);
    setGit(nextGit);
    setGitDiff(nextDiff);
  };

  const refreshProjectWorktrees = async (nextProject = projectRef.current) => {
    if (!nextProject) return;
    const [nextGit, nextDiff] = await Promise.all([
      callCore("git_status", { path: nextProject.path, includeWorktrees: true }),
      callCore("git_diff", { path: nextProject.path }),
    ]);
    if (projectRef.current?.id !== nextProject.id) return;
    setGit(nextGit);
    setGitDiff(nextDiff);
  };

  const hydrateRuntimes = async (
    visibleNodes: CanvasNode[],
    sessions: Session[],
  ): Promise<Record<string, PaneRuntime>> => {
    const sessionsById = new Map(sessions.map((session) => [session.id, session]));
    const referencedSessionIds = [...new Set(visibleNodes.flatMap((node) => {
      const sessionId = stringValue(node.data, "sessionId");
      const historySessionId = nodeHistorySessionId(node.data);
      return [sessionId, historySessionId].filter((id): id is string => Boolean(id));
    }))];
    const sessionStatuses = referencedSessionIds.length
      ? await callCore("session_statuses", { sessionIds: referencedSessionIds })
      : {};
    const restoredFrames = new Map<string, TerminalFrame>();
    const pairs = await Promise.all(
      visibleNodes
        .filter((node) => node.kind === "shell_terminal" || node.kind === "agent_terminal")
        .map(async (node): Promise<[string, PaneRuntime]> => {
          const sessionId = stringValue(node.data, "sessionId") ?? "";
          const historySessionId = nodeHistorySessionId(node.data);
          const structured =
            node.kind === "agent_terminal" &&
            stringValue(node.data, "transport") === "structured";
          let transcript = "";
          let frame: TerminalFrame | undefined;
          const protocol = stringValue(node.data, "protocol");
          const session = sessionsById.get(sessionId) ?? sessionsById.get(historySessionId);
          const authoritativeSession = sessionStatuses[sessionId] ?? sessionStatuses[historySessionId];
          const savedIntent = stringValue(node.data, "intent") ?? session?.intent;
          const intent: AgentSessionIntent = savedIntent === "ask" ? "ask" : "code";
          const promptDeliveries = structured && historySessionId
            ? await callCore("session_prompt_list", { sessionId: historySessionId })
            : [];
          let messages = agentMessages(node.data);
          for (const delivery of promptDeliveries) {
            const existing = messages.find((item) => item.deliveryId === delivery.id);
            if (existing) {
              existing.deliveryState = delivery.state;
              continue;
            }
            messages.push({
              id: `delivery:${delivery.id}`,
              role: "user",
              kind: "message",
              text: delivery.payload?.historyText ?? "",
              images: delivery.payload?.imagePaths.map(deliveryImageAttachment),
              deliveryId: delivery.id,
              deliveryState: delivery.state,
            });
          }
          let parsedStatus: string | undefined;
          let structuredLines: string[] = [];
          let historyBeforeSeq: number | undefined;
          let historyEndSeq: number | undefined;
          let historyHasMore = false;
          const persistedTranscript = nodeTranscript(node.data);
          if (historySessionId) {
            const loaded = await callCore("session_transcript_page", {
              sessionId: historySessionId,
              visible: !structured,
              limit: 500,
            }).catch(() => undefined);
            transcript = loaded?.text || persistedTranscript;
            historyBeforeSeq = loaded?.startSeq ?? undefined;
            historyEndSeq = loaded?.endSeq ?? undefined;
            historyHasMore = loaded?.hasMore ?? false;
            if (!structured) {
              frame = await callCore("terminal_viewport", {
                sessionId: historySessionId,
                displayOffset: 0,
              }).catch(() => undefined);
              if (frame) restoredFrames.set(node.id, frame);
            } else if (transcript) {
              structuredLines = transcript.split(/\r?\n/).filter(Boolean);
              const parsed = await callCore("agent_protocol_parse", { req: {
                adapterId:
                  stringValue(node.data, "adapterId") ?? "unknown",
                protocol,
                nodeId: node.id,
                lines: structuredLines,
              } }).catch(() => undefined);
              if (parsed) {
                messages = reconcileParsedAgentMessages(messages, parsed.messages, node.id);
                parsedStatus = agentParseStatus(parsed, messages, stringValue(node.data, "status"));
              }
            }
          } else transcript = persistedTranscript;
          return [
            node.id,
            {
              nodeId: node.id,
              sessionId,
              historySessionId,
              adapterId:
                stringValue(node.data, "adapterId") ??
                (structured ? "unknown" : "generic-shell"),
              structured,
              protocol,
              capabilities: agentRuntimeCapabilities(node.data.runtimeCapabilities),
              runtimeInstanceId: stringValue(node.data, "runtimeInstanceId") ?? sessionId,
              startedAt: authoritativeSession?.startedAt ?? session?.startedAt ?? undefined,
              endedAt: authoritativeSession?.endedAt ?? session?.endedAt ?? undefined,
              protocolSequence: historyEndSeq ?? structuredLines.length,
              status: hydratedRuntimeStatus(
                structured,
                messages.length > 0,
                authoritativeSession?.status ?? sessionsById.get(historySessionId)?.status,
                parsedStatus ?? stringValue(node.data, "status"),
              ),
              intent,
              promptDeliveries,
              transcript,
              structuredLines,
              messages,
              historyBeforeSeq,
              historyHasMore,
            },
          ];
        }),
    );
    const hydrated: Record<string, PaneRuntime> = Object.fromEntries(pairs);
    hydratedTerminalFrames.set(hydrated, restoredFrames);
    return hydrated;
  };

  const pickProject = async () => {
    const selected = await open({ directory: true, multiple: false, title: "Open wheeljack project" });
    if (typeof selected === "string") await openProjectPath(selected);
  };

  const relinkProject = async (missingProject: Project) => {
    const selected = await open({ directory: true, multiple: false, title: `Relink ${missingProject.name}` });
    if (typeof selected !== "string") return;
    setBusy(true);
    setError("");
    try {
      navigationVersionRef.current++;
      const relinked = await callCore("project_relink", {
        projectId: missingProject.id,
        path: selected,
      });
      setProjects((current) => current.map((candidate) => candidate.id === relinked.id ? relinked : candidate));
      await activateProject(relinked);
      setSurface((desktopOnboardingVersionRef.current ?? 0) > 0 ? "terminal" : "home");
    } catch (cause) {
      setError(`Could not relink ${missingProject.name}: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  const openProjectPath = async (value: string) => {
    const path = value.trim();
    if (!path) return;
    setBusy(true);
    setError("");
    try {
      navigationVersionRef.current++;
      const opened = await callCore("project_open", { path });
      setProjects((current) => [
        opened,
        ...current.filter((candidate) => candidate.id !== opened.id),
      ]);
      await activateProject(opened);
      setSurface((desktopOnboardingVersionRef.current ?? 0) > 0 ? "terminal" : "home");
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  const persistProject = async (nextProject: Project) => {
    const updated = await callCore("project_update", { project: nextProject });
    setProjects((current) => current.map((item) => item.id === updated.id ? updated : item));
    setProject((current) => current?.id === updated.id ? updated : current);
  };

  const saveProjectIdentity = async (icon: string, iconColor: string, agentAccess: AgentAccessMode) => {
    if (!customizeProject) return;
    setError("");
    try {
      await persistProject({ ...customizeProject, icon, iconColor, agentAccess });
    } catch (cause) {
      setError(message(cause));
      throw cause;
    }
  };

  const saveProjectAgentAccess = async (agentAccess: AgentAccessMode) => {
    if (!project || project.agentAccess === agentAccess) return;
    setError("");
    try {
      await persistProject({ ...project, agentAccess });
    } catch (cause) {
      setError(`Could not update project agent access: ${message(cause)}`);
    }
  };

  const savePaneData = async (node: CanvasNode, data: JsonObject) => {
    if (!canvas) return false;
    try {
      const updated = await callCore("canvas_upsert_node", {
        canvasId: canvas.id,
        node: { ...node, data, updatedAt: new Date().toISOString() },
      });
      setNodes((current) => current.map((item) => item.id === updated.id ? updated : item));
      return true;
    } catch (cause) {
      setError(`Could not save ${node.title}: ${message(cause)}`);
      return false;
    }
  };

  useEffect(() => {
    const handleShortcut = (event: globalThis.KeyboardEvent) => {
      const inOverlay = event.composedPath().some((target) =>
        target instanceof HTMLElement &&
        ["alert-dialog-content", "command-palette-content", "popover-content", "select-content", "dropdown-menu-content", "dropdown-menu-sub-content", "context-menu-content", "sheet-content"]
          .includes(target.dataset.slot ?? ""));
      if (event.key === "Escape" && inOverlay) return;
      if (event.key === "Escape" && utilityPanelOpen) {
        setUtilityPanelOpen(false);
        event.preventDefault();
        return;
      }
      if (event.key === "Escape" && surface === "settings") {
        setSurface(previousSurfaceRef.current);
        event.preventDefault();
        return;
      }
      if ((event.target as Element | null)?.closest?.("[data-shortcut-recorder]")) return;

      const action = shortcutActionForEvent(shortcutsRef.current, event);
      if (!action) return;
      if (action === "app.commandPalette") {
        if (!commandPaletteOpen && document.querySelector('[role="alertdialog"]')) return;
        setCommandPaletteOpen((current) => !current);
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (inOverlay) return;

      let handled = true;
      const direction = (value: ShortcutAction) => value.match(/(Left|Right|Up|Down)$/)![1].toLowerCase() as "left" | "right" | "up" | "down";
      switch (action) {
        case "app.home": showSurface("home"); break;
        case "app.work": showSurface("terminal"); break;
        case "app.plan": showSurface("ops"); break;
        case "app.settings": showSurface("settings"); break;
        case "app.sidebar": updatePreferences({ sidebarCollapsed: !preferencesRef.current.sidebarCollapsed }); break;
        case "app.inbox": selectUtilityPanel("inbox", true); break;
        case "app.git": selectUtilityPanel("git", true); break;
        case "app.history": selectUtilityPanel("history", true); break;
        case "project.open": void pickProject(); break;
        case "canvas.new":
          if (!project || busy) handled = false;
          else { showSurface("terminal"); void createCanvas(); }
          break;
        case "canvas.previous":
        case "canvas.next": {
          if (canvases.length < 2 || !canvas) { handled = false; break; }
          const index = canvases.findIndex((item) => item.id === canvas.id);
          const offset = action === "canvas.next" ? 1 : -1;
          void activateCanvas(canvases[(index + offset + canvases.length) % canvases.length]);
          break;
        }
        case "pane.shell":
          if (!canvas || busy) handled = false;
          else { showSurface("terminal"); void spawnShell(); }
          break;
        case "pane.agent":
          if (!canvas || busy) handled = false;
          else {
            showSurface("terminal");
            if (isAdapterReady(adapters.find((adapter) => adapter.id === selectedAdapterId), agentLaunchArgs(agentProfiles.find((profile) => profile.adapterId === selectedAdapterId)))) void spawnAgent("");
            else setAgentCreatorOpen(true);
          }
          break;
        case "pane.note":
        case "pane.checklist":
        case "pane.browser":
          if (!canvas || busy) handled = false;
          else {
            showSurface("terminal");
            void spawnDataPane(action === "pane.note" ? "markdown_note" : action === "pane.checklist" ? "task_checklist" : "browser_preview");
          }
          break;
        case "pane.splitRight":
        case "pane.splitDown":
          if (!canvas || busy) handled = false;
          else void spawnShell(action === "pane.splitRight" ? "columns" : "rows");
          break;
        case "pane.focusLeft":
        case "pane.focusRight":
        case "pane.focusUp":
        case "pane.focusDown":
          if (!focusedPaneId) handled = false;
          else setFocusedPaneId(neighborPane(focusedPaneId, direction(action)));
          break;
        case "pane.resizeLeft":
        case "pane.resizeRight":
        case "pane.resizeUp":
        case "pane.resizeDown":
          if (!layout || !focusedPaneId) handled = false;
          else applyLayout(resizePane(layout, focusedPaneId, direction(action)), focusedPaneId, "manual");
          break;
        case "pane.zoom":
          if (!focusedPaneId) handled = false;
          else setZoomedPaneId((current) => current ? null : focusedPaneId);
          break;
        case "pane.equalize":
          if (!layout) handled = false;
          else enableSmartLayout();
          break;
        case "pane.close":
          if (!focusedPaneId) handled = false;
          else void closePane(focusedPaneId);
          break;
        case "terminal.find":
          if (!focusedPaneId || !sendPaneCommand(focusedPaneId, "terminal.find")) handled = false;
          break;
        case "agent.focusComposer": {
          const runtime = focusedPaneId ? currentRuntimes()[focusedPaneId] : undefined;
          if (!focusedPaneId || !runtime?.structured) { handled = false; break; }
          setChatViews((current) => new Set(current).add(focusedPaneId));
          window.setTimeout(() => focusedPaneElement(focusedPaneId)?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Agent prompt"], textarea[aria-label="Answer the agent question"]')?.focus());
          break;
        }
        case "agent.stop": {
          const runtime = focusedPaneId ? currentRuntimes()[focusedPaneId] : undefined;
          if (!runtime?.structured || !["running", "starting", "needs_input"].includes(runtime.status)) handled = false;
          else void cancelAgentTurn(runtime);
          break;
        }
        case "view.zoomIn": updatePreferences({ uiScale: normalizeUiScale(preferencesRef.current.uiScale + .1) }); break;
        case "view.zoomOut": updatePreferences({ uiScale: normalizeUiScale(preferencesRef.current.uiScale - .1) }); break;
        case "view.zoomReset": updatePreferences({ uiScale: 1 }); break;
        default: handled = false;
      }
      if (!handled) return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", handleShortcut, true);
    return () => window.removeEventListener("keydown", handleShortcut, true);
  });

  const runSixSessionGate = async () => {
    if (!canvas || !project) return;
    setBusy(true);
    setError("");
    resetMetrics();
    let nextRoot = layoutRef.current;
    let nextMode = layoutModeRef.current;
    let nextFocus = focusedPaneIdRef.current;
    const createdNodes: CanvasNode[] = [];
    const createdRuntimes: Record<string, PaneRuntime> = {};
    try {
      for (let index = 1; index <= 6; index++) {
        const created = await createShell(canvas, project, nodes.length + index);
        createdNodes.push(created.node);
        createdRuntimes[created.node.id] = created.runtime;
        const nextLayout = insertPane(
          nextRoot,
          nextFocus,
          created.node.id,
          nextMode,
          "auto",
          readLayoutViewport(stageRef.current, layoutViewportRef.current),
        );
        nextRoot = nextLayout.root;
        nextMode = nextLayout.mode;
        nextFocus = created.node.id;
      }
      setNodes((current) => [...current, ...createdNodes]);
      setRuntimes((current) => ({ ...current, ...createdRuntimes }));
      applyLayout(nextRoot, nextFocus, nextMode);
      for (const runtime of Object.values(createdRuntimes)) {
        terminalWrite(runtime, stressCommand(coreStatus?.platform ?? "windows"));
      }
      refreshMetrics();
    } catch (cause) {
      setError(`Six-session gate stopped after ${createdNodes.length} sessions: ${message(cause)}`);
      if (createdNodes.length) {
        setNodes((current) => [...current, ...createdNodes]);
        setRuntimes((current) => ({ ...current, ...createdRuntimes }));
        applyLayout(nextRoot, nextFocus, nextMode);
      }
    } finally {
      setBusy(false);
    }
  };

  const navigateProject = async (nextProject: Project, nextSurface: ShellSurface, targetNodeId?: string) => {
    if (!startupReady || activatingProjectIdRef.current) return;
    if (nextProject.pathExists === false) {
      await relinkProject(nextProject);
      return;
    }
    const previousSurface = surface;
    navigationVersionRef.current++;
    const navigationVersion = navigationVersionRef.current;
    setSurface(nextSurface);
    let activated = true;
    if (project?.id !== nextProject.id) {
      activated = await activateProject(nextProject, targetNodeId);
    } else if (targetNodeId) {
      let targetCanvas = canvases.find((candidate) => candidate.nodes.some((node) => node.id === targetNodeId));
      if (!targetCanvas) {
        const refreshed = await callCore("canvas_list_project", { projectId: nextProject.id });
        setCanvases(refreshed);
        targetCanvas = refreshed.find((candidate) => candidate.nodes.some((node) => node.id === targetNodeId));
      }
      if (targetCanvas && targetCanvas.id !== canvas?.id) await activateCanvas(targetCanvas);
    }
    if (!activated) {
      if (navigationVersionRef.current === navigationVersion) setSurface(previousSurface);
      return;
    }
    if (safeStartupActive) {
      const probedAdapters = await probeAdapters(adapters, agentProfiles, nextProject.agentAccess);
      setAdapters(probedAdapters);
      selectAgentAdapter(preferredCodingAdapterId(probedAdapters, agentProfiles, selectedAdapterId));
      await callCore("ops_orchestration_resume", {});
      setSafeStartupActive(false);
      setRecoveryNoticeOpen(false);
    }
    if (nextSurface === "ops") activatePlan();
  };

  const resumeSafeStartup = async () => {
    const startupProject = projects.find((candidate) => candidate.pathExists !== false);
    if (startupProject) {
      await navigateProject(startupProject, "terminal");
      return;
    }
    const probedAdapters = await probeAdapters(adapters, agentProfiles);
    setAdapters(probedAdapters);
    selectAgentAdapter(preferredCodingAdapterId(probedAdapters, agentProfiles, selectedAdapterId));
    await callCore("ops_orchestration_resume", {});
    setSafeStartupActive(false);
    setRecoveryNoticeOpen(false);
  };

  const showSurface = (nextSurface: ShellSurface) => {
    if ((nextSurface === "terminal" || nextSurface === "ops") && !project) return;
    navigationVersionRef.current++;
    if (nextSurface === "settings") previousSurfaceRef.current = surface;
    if (nextSurface === "ops") activatePlan();
    setSurface(nextSurface);
  };

  const projectForSession = (item: Pick<Session, "nodeId" | "cwd">) => {
    const direct = projects.find((candidate) => workspacePathsEqual(candidate.path, item.cwd));
    if (direct) return direct;
    const owningCanvas = canvases.find((candidate) =>
      (candidate.id === canvas?.id ? nodes : candidate.nodes).some((node) => node.id === item.nodeId));
    if (owningCanvas) return projects.find((candidate) => candidate.id === owningCanvas.projectId);
    return project && opsStateRef.current.cards.some((card) =>
      card.taskLane && workspacePathsEqual(card.taskLane.cwd, item.cwd))
      ? project
      : undefined;
  };

  const {
    setHistoryPage, historyPage, setSessions, sessions, sessionSearchResults, sessionSearchBusy,
    setHistoryTranscript, historyTranscript, setActivity, activity, historyTranscriptRef, searchSessionHistory,
    openHistorySession, loadHistoryPage, openActivity, acknowledgeActivity, acknowledgeAllActivity,
    clearActivityHistory, clearSessionTranscripts,
  } = useHistory({
    setError, projectForSession, navigateProject, setSurface, compactWindow, setUtilityPanelOpen,
  });

  const openSession = async (session: Session) => {
    const owner = projectForSession(session);
    if (owner) await navigateProject(owner, "terminal", session.nodeId);
    setFocusedPaneId(session.nodeId);
  };

  const openRuntime = async (runtime: PaneRuntime) => {
    const ownerCanvas = canvasesRef.current.find((candidate) =>
      candidate.nodes.some((node) => node.id === runtime.nodeId));
    if (ownerCanvas && ownerCanvas.id !== canvasRef.current?.id) {
      await activateCanvas(ownerCanvas);
    }
    setSurface("terminal");
    setFocusedPaneId(runtime.nodeId);
    if (compactWindow) setUtilityPanelOpen(false);
    window.requestAnimationFrame(() => {
      document.querySelector<HTMLTextAreaElement>(`[data-pane-id="${runtime.nodeId}"] textarea[aria-label="Agent prompt"]`)?.focus();
    });
  };

  const openAttention = async (item: AttentionItem) => {
    const target = item.target;
    if (target.kind === "pane") {
      const session = sessions.find((candidate) =>
        candidate.id === target.sessionId || (!target.sessionId && candidate.nodeId === target.nodeId));
      const owner = session ? projectForSession(session) : undefined;
      if (owner) await navigateProject(owner, "terminal", target.nodeId);
      else setSurface("terminal");
      setFocusedPaneId(target.nodeId);
      if (item.sources.includes("queue")) {
        setZoomedPaneId((current) => current ? target.nodeId : null);
        setChatViews((current) => new Set(current).add(target.nodeId));
        window.requestAnimationFrame(() => focusedPaneElement(target.nodeId)?.querySelector<HTMLElement>(".chat-prompt-queue")?.focus());
      }
    } else {
      const card = opsStateRef.current.cards.find((candidate) => candidate.id === target.cardId);
      if (!card) return;
      setOpsPage("floor");
      showSurface("ops");
      if (target.kind === "review") inspectOpsTask(card);
      else setInspectedOpsCardId(card.id);
    }
    if (compactWindow) setUtilityPanelOpen(false);
  };

  const selectUtilityPanel = (nextTab: UtilityPanelTab, toggle = false) => {
    const next = toggle
      ? utilityPanelSelection(utilityPanelOpen, preferences.utilityPanelTab, nextTab)
      : { open: true, tab: nextTab };
    if (next.tab !== preferences.utilityPanelTab) updatePreferences({ utilityPanelTab: next.tab });
    setUtilityPanelOpen(next.open);
    if (next.open && (!utilityPanelOpen || preferences.utilityPanelTab !== nextTab) && (nextTab === "git" || nextTab === "history")) {
      const refresh = nextTab === "git" ? refreshProjectWorktrees() : refreshProjectData();
      void refresh.catch((cause) => setError(message(cause)));
    }
  };

  const persistSettings = useCallback((nextPreferences: UiPreferences, nextProfiles: AgentProfile[], nextShortcuts: ShortcutBindings) =>
    callCore("settings_import", {
      settings: {
        desktopUiPreferences: nextPreferences,
        agentProfiles: nextProfiles,
        selectedAgentAdapterId: selectedAdapterIdRef.current,
        agentAutonomyPolicy: agentAutonomyPolicyRef.current,
        shortcuts: nextShortcuts,
        theme: nextPreferences.theme === "paper" ? "mono-light" : "mono-dark",
        appFontFamily: nextPreferences.uiFontFamily,
        monoFontFamily: nextPreferences.codeFontFamily,
        fontScale: nextPreferences.uiFontSize / 13,
      },
    }), []);

  const queueSettingsSave = (nextPreferences: UiPreferences, nextProfiles: AgentProfile[], nextShortcuts: ShortcutBindings) => {
    window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = window.setTimeout(() => {
      void persistSettings(nextPreferences, nextProfiles, nextShortcuts).catch((cause) => setError(message(cause)));
    }, 180);
  };

  const selectAgentAdapter = (adapterId: string) => {
    selectedAdapterIdRef.current = adapterId;
    setSelectedAdapterId(adapterId);
    queueSettingsSave(preferencesRef.current, agentProfilesRef.current, shortcutsRef.current);
  };

  const updatePreferences = (patch: Partial<UiPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...patch };
      preferencesRef.current = next;
      queueSettingsSave(next, agentProfilesRef.current, shortcutsRef.current);
      return next;
    });
  };

  const updateAgentProfile = (adapterId: string, patch: Partial<AgentProfile>) => {
    setAgentProfiles((current) => {
      const before = current.find((profile) => profile.adapterId === adapterId);
      const next = current.map((profile) => profile.adapterId === adapterId ? validAgentProfilePatch(profile, patch) : profile);
      const after = next.find((profile) => profile.adapterId === adapterId);
      agentProfilesRef.current = next;
      selectedAdapterIdRef.current = adapterId;
      setSelectedAdapterId(adapterId);
      setAdapters((currentAdapters) => currentAdapters.map((adapter) =>
        staleAdapterAfterProfileChange(adapter, before, after)));
      queueSettingsSave(preferencesRef.current, next, shortcutsRef.current);
      return next;
    });
  };

  const updateShortcuts = (next: ShortcutBindings) => {
    shortcutsRef.current = next;
    setShortcuts(next);
    queueSettingsSave(preferencesRef.current, agentProfilesRef.current, next);
  };

  const resetAllPreferences = async () => {
    if (!await requestConfirmation(
      "Reset all preferences?",
      "This restores appearance, workspace, keyboard shortcuts, coding-agent profiles, and autonomy policies to their defaults and removes every custom theme.",
    )) return;
    const nextPreferences: UiPreferences = {
      ...defaultUiPreferences,
      customThemes: [],
    };
    const nextProfiles = defaultAgentProfiles();
    const nextAgentAutonomyPolicy = defaultAgentAutonomyPolicy();
    const previousAgentAutonomyPolicy = agentAutonomyPolicyRef.current;
    const nextShortcuts = defaultShortcutBindingsForPlatform(coreStatus?.platform);
    window.clearTimeout(settingsTimerRef.current);
    settingsTimerRef.current = undefined;
    setResettingPreferences(true);
    setPreferencesStatus("Resetting preferences…");
    setError("");
    try {
      const nextSelectedAdapterId = preferredCodingAdapterId(adapters, nextProfiles);
      agentAutonomyPolicyRef.current = nextAgentAutonomyPolicy;
      selectedAdapterIdRef.current = nextSelectedAdapterId;
      await persistSettings(nextPreferences, nextProfiles, nextShortcuts);
      const nextAdapters = adapters.map((adapter) =>
        staleAdapterAfterProfileChange(
          adapter,
          agentProfiles.find((profile) => profile.adapterId === adapter.id),
          nextProfiles.find((profile) => profile.adapterId === adapter.id),
        ));
      setPreferences(nextPreferences);
      preferencesRef.current = nextPreferences;
      setAgentProfiles(nextProfiles);
      agentProfilesRef.current = nextProfiles;
      setAgentAutonomyPolicy(nextAgentAutonomyPolicy);
      autonomyReviewPendingRef.current = false;
      setAutonomyReviewPending(false);
      setShortcuts(nextShortcuts);
      shortcutsRef.current = nextShortcuts;
      setAdapters(nextAdapters);
      setSelectedAdapterId(nextSelectedAdapterId);
      setPreferencesStatus("Preferences reset.");
    } catch (cause) {
      agentAutonomyPolicyRef.current = previousAgentAutonomyPolicy;
      setPreferencesStatus("Reset failed.");
      setError(`Could not reset preferences: ${message(cause)}`);
    } finally {
      setResettingPreferences(false);
    }
  };

  const flushPendingSaves = useCallback(async () => {
    window.clearTimeout(layoutTimerRef.current);
    window.clearTimeout(settingsTimerRef.current);
    window.clearTimeout(opsTimerRef.current);
    const activeCanvas = canvasRef.current;
    const activeProject = projectRef.current;
    await Promise.all([
      flushAgentCompositions(),
      activeCanvas ? persistLayout(layoutRef.current, activeCanvas, layoutModeRef.current) : Promise.resolve(),
      persistSettings(preferencesRef.current, agentProfilesRef.current, shortcutsRef.current),
      activeCanvas && activeProject && planActiveCanvasIdsRef.current.has(activeCanvas.id)
        ? persistOpsQueued(opsStateRef.current, activeCanvas, activeProject, currentRuntimes(), nodesRef.current)
        : Promise.resolve(),
    ]);
    await opsProjectionQueueRef.current;
  }, [flushAgentCompositions, persistLayout, persistOpsQueued, persistSettings, layoutTimerRef, opsProjectionQueueRef, opsTimerRef]);
  flushPendingSavesRef.current = flushPendingSaves;

  useEffect(() => {
    const listener = getCurrentWindow().onCloseRequested(async (event) => {
      event.preventDefault();
      if (closingRef.current) return;
      closingRef.current = true;
      try {
        await flushPendingSaves();
        await closeAfterFlush();
      } catch (cause) {
        closingRef.current = false;
        setError(`Could not close because local state was not saved: ${message(cause)}`);
      }
    });
    return () => {
      void listener.then((unlisten) => unlisten());
    };
  }, [flushPendingSaves, setError]);

  const refreshPlan = useCallback(async () => {
    const projectId = projectRef.current?.id;
    if (!projectId) return;
    // Behind queued saves, so an edit made just now is merged instead of overwritten.
    const pending = opsPersistQueueRef.current.catch(() => undefined).then(async () => {
      const record = await callCore("ops_project_state_get", { projectId });
      if (!record || projectRef.current?.id !== projectId || canvasRef.current?.projectId !== projectId) return;
      if (record.revision <= (opsRevisionByProjectRef.current.get(projectId) ?? 0)) return;
      adoptOpsState(record, opsStateRef.current);
    });
    opsPersistQueueRef.current = pending;
    await pending.catch((cause) => setError(`Could not refresh the Plan: ${message(cause)}`));
  }, [adoptOpsState, setError, opsPersistQueueRef, opsRevisionByProjectRef]);

  useEffect(() => {
    if (!project?.path || !planActive) return;
    void refreshProjectDocuments();
    const timer = window.setInterval(() => {
        void refreshProjectDocuments();
    }, 1500);
    return () => window.clearInterval(timer);
    // Documents are read through refs; restart polling when the active Plan changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project?.path, planActive]);

  useEffect(() => {
    const card = opsState.cards.find((candidate) => {
      const directive = candidate.steeringDirective;
      if (!directive || !["queued", "delivering"].includes(directive.status)) return false;
      if (steeringDeliveryIdsRef.current.has(directive.id)) return false;
      const runtime = candidate.assigneeIds
        .map((id) => runtimes[id])
        .find((item) => item?.structured && item.status === "completed");
      return Boolean(runtime);
    });
    const directive = card?.steeringDirective;
    if (!card || !directive) return;
    const runtime = card.assigneeIds
      .map((id) => runtimes[id])
      .find((item) => item?.structured && item.status === "completed");
    if (!runtime) return;
    steeringDeliveryIdsRef.current.add(directive.id);
    void (async () => {
      const deliveryStartedAt = new Date().toISOString();
      await persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((candidate) => candidate.id === card.id && candidate.steeringDirective?.id === directive.id
          ? appendOpsTaskEvent({
              ...candidate,
              steeringDirective: { ...directive, status: "delivering", error: undefined },
            }, {
              id: `steering:delivering:${directive.id}`,
              kind: "update",
              timestamp: deliveryStartedAt,
              message: "Delivering queued direction for the next turn",
              targetId: runtime.nodeId,
            })
          : candidate),
      }));
      const delivered = await sendAgentPrompt(runtime, directive.text, directive.text);
      const completedAt = new Date().toISOString();
      await persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((candidate) => candidate.id === card.id && candidate.steeringDirective?.id === directive.id
          ? appendOpsTaskEvent({
              ...candidate,
              steeringDirective: delivered
                ? { ...directive, status: "delivered", deliveredAt: completedAt, error: undefined }
                : { ...directive, status: "failed", error: "The agent did not accept the queued direction." },
            }, {
              id: `steering:${delivered ? "delivered" : "failed"}:${directive.id}`,
              kind: delivered ? "handoff" : "blocker",
              timestamp: completedAt,
              message: delivered ? "Delivered queued direction for the next turn" : "Queued direction delivery failed",
              targetId: runtime.nodeId,
            })
          : candidate),
      }));
    })().catch((cause) => {
      const detail = message(cause);
      void persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((candidate) => candidate.id === card.id && candidate.steeringDirective?.id === directive.id
          ? { ...candidate, steeringDirective: { ...directive, status: "failed", error: detail } }
          : candidate),
      })).catch(() => undefined);
      setError(`Could not deliver queued direction: ${detail}`);
    }).finally(() => steeringDeliveryIdsRef.current.delete(directive.id));
    // Delivery is gated on persisted directives and a completed structured turn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opsState, runtimes]);

  const loadStartedAgent = async (canvasId: string, nodeId: string) => {
    const [updated, sessions] = await Promise.all([callCore("canvas_get", { canvasId }), listSessions(100)]);
    const node = updated.nodes.find((candidate) => candidate.id === nodeId);
    if (!node) return;
    setSessions(sessions);
    const hydrated = await hydrateRuntimes([node], sessions);
    if (projectRef.current?.id !== updated.projectId) return;
    setCanvases((current) => current.map((item) => item.id === canvasId
      ? { ...item, nodes: [...item.nodes.filter((candidate) => candidate.id !== nodeId), node] } : item));
    setRuntimes((current) => ({ ...current, ...hydrated }));
    if (canvasRef.current?.id !== canvasId) return;
    const known = nodesRef.current.some((candidate) => candidate.id === nodeId);
    setNodes((current) => known ? current.map((candidate) => candidate.id === nodeId ? node : candidate) : [...current, node]);
    if (known) return;
    setChatViews((current) => new Set(current).add(nodeId));
    const focused = focusedPaneIdRef.current;
    const placed = insertPane(
      layoutRef.current, focused, nodeId, layoutModeRef.current, "auto",
      readLayoutViewport(stageRef.current, layoutViewportRef.current),
    );
    // Nobody asked for this pane just now, so leave the keyboard where it is.
    applyLayout(placed.root, focused ?? nodeId, placed.mode);
  };

  opsEventsRef.current = {
    planChanged: () => void refreshPlan(),
    agentStarted: (payload) => {
      const canvasId = stringValue(payload, "canvasId");
      const nodeId = stringValue(payload, "nodeId");
      if (stringValue(payload, "projectId") !== project?.id || !canvasId || !nodeId) return;
      void loadStartedAgent(canvasId, nodeId)
        .catch((cause) => setError(`An agent started, but its pane could not be loaded: ${message(cause)}`));
    },
    agentClosed: (payload) => {
      const canvasId = stringValue(payload, "canvasId");
      const nodeId = stringValue(payload, "nodeId");
      if (stringValue(payload, "projectId") !== project?.id || !nodeId) return;
      setCanvases((current) => current.map((item) => item.id === canvasId
        ? { ...item, nodes: item.nodes.filter((candidate) => candidate.id !== nodeId) } : item));
      if (nodesRef.current.some((candidate) => candidate.id === nodeId)) dropPane(nodeId);
    },
  };

  const queueOpsSteering = (
    card: OpsCard,
    text: string,
    metadata?: Pick<OpsSteeringDirective, "kind" | "conflictFiles">,
  ) => {
    const value = text.trim();
    if (!value) return;
    const currentDirective = opsStateRef.current.cards.find((candidate) => candidate.id === card.id)?.steeringDirective;
    if (currentDirective?.status === "delivering") return;
    const timestamp = new Date().toISOString();
    const directive: OpsSteeringDirective = currentDirective && ["queued", "failed"].includes(currentDirective.status) ? {
      ...currentDirective,
      text: value.slice(0, 4_000),
      status: "queued",
      kind: metadata?.kind ?? currentDirective.kind,
      conflictFiles: metadata?.conflictFiles ?? currentDirective.conflictFiles,
      error: undefined,
      deliveredAt: undefined,
    } : {
      id: crypto.randomUUID(),
      text: value.slice(0, 4_000),
      createdAt: timestamp,
      status: "queued",
      kind: metadata?.kind,
      conflictFiles: metadata?.conflictFiles,
    };
    const action = currentDirective?.status === "failed" ? "Retried" : currentDirective?.status === "queued" ? "Updated" : "Queued";
    changeOps((current) => ({
      ...current,
      cards: current.cards.map((candidate) => candidate.id === card.id
        ? appendOpsTaskEvent({ ...candidate, steeringDirective: directive }, {
            id: `steering:${action.toLowerCase()}:${directive.id}:${timestamp}`,
            kind: "update",
            timestamp,
            message: `${action} direction for the next agent turn`,
          })
        : candidate),
    }));
  };

  useEffect(() => {
    const instructions = opsAutomaticFileConflictInstructions(opsState);
    const instructionByCardId = new Map(instructions.map((instruction) => [instruction.cardId, instruction]));
    for (const card of opsState.cards) {
      const directive = card.steeringDirective;
      if (
        directive?.kind === "file_conflict"
        && ["queued", "failed"].includes(directive.status)
        && !instructionByCardId.has(card.id)
      ) cancelOpsSteering(card);
    }
    for (const instruction of instructions) {
      const card = opsState.cards.find((candidate) => candidate.id === instruction.cardId);
      if (!card) continue;
      const conflictFiles = instruction.claims.map((claim) => claim.file).sort();
      const directive = card.steeringDirective;
      const sameAutomaticDirective = opsFileConflictDirectiveIsCurrent(directive, conflictFiles);
      if (sameAutomaticDirective) continue;
      if (directive?.status === "delivering") continue;
      if (directive?.kind !== "file_conflict" && directive && ["queued", "failed"].includes(directive.status)) continue;
      const ownership = instruction.claims.map((claim) => {
        const owner = opsState.cards.find((candidate) => candidate.id === claim.ownerCardId);
        return `- ${claim.file}: ${owner?.title ?? claim.ownerCardId} (${claim.ownerCardId})`;
      }).join("\n");
      queueOpsSteering(card, [
        "wheeljack automatically resolved overlapping file ownership. Yield the claims below:",
        ownership,
        "Stop editing those files and coordinate with their elected owner tasks. Keep every other existing file claim.",
        `Then emit wheeljack.control with action resolve_file_conflict, taskId ${card.id}, and your complete remaining files list. The conflict is resolved only after wheeljack accepts that control request.`,
      ].join("\n"), { kind: "file_conflict", conflictFiles });
    }
    // Conflict claims and persisted directives fully determine the automatic arbitration queue.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opsState]);

  const cancelOpsSteering = (card: OpsCard) => {
    const directive = card.steeringDirective;
    if (!directive || !["queued", "failed"].includes(directive.status)) return;
    const timestamp = new Date().toISOString();
    changeOps((current) => ({
      ...current,
      cards: current.cards.map((candidate) => candidate.id === card.id && candidate.steeringDirective?.id === directive.id
        ? appendOpsTaskEvent({
            ...candidate,
            steeringDirective: { ...directive, status: "canceled", error: undefined },
          }, {
            id: `steering:canceled:${directive.id}`,
            kind: "update",
            timestamp,
            message: "Canceled queued direction",
          })
        : candidate),
    }));
  };

  const updateOpsTask = (
    card: OpsCard,
    change: Partial<Pick<OpsCard, "title" | "detail" | "definitionOfDone" | "constraints" | "verificationCommand" | "reviewPolicy" | "workerAdapterId">>,
  ) => {
    const invalidatesVerification = (
      ("definitionOfDone" in change && change.definitionOfDone !== card.definitionOfDone)
      || ("constraints" in change && change.constraints !== card.constraints)
      || ("verificationCommand" in change && change.verificationCommand !== card.verificationCommand)
    );
    const invalidatesApproval = invalidatesVerification
      || ("reviewPolicy" in change && change.reviewPolicy !== card.reviewPolicy);
    const update = (item: OpsCard) => item.id === card.id
      ? {
          ...item,
          ...change,
          verificationRun: invalidatesVerification ? undefined : item.verificationRun,
          approvalAttempt: invalidatesApproval ? undefined : item.approvalAttempt,
        }
      : item;
    changeOps((current) => ({ ...current, cards: current.cards.map(update) }));
    setReviewCard((current) => current?.id === card.id ? update(current) : current);
  };

  const markAgentAutonomyReviewed = () => {
    if (!autonomyReviewPendingRef.current) return;
    autonomyReviewPendingRef.current = false;
    setAutonomyReviewPending(false);
    void callCore("settings_import", { settings: { agentAutonomyReviewed: true } })
      .catch((cause) => setError(`Could not save the autonomy review: ${message(cause)}`));
  };

  const updateAgentAutonomyPolicy = (patch: Partial<AgentAutonomyPolicy>) => {
    // Choosing any action mode is the review the migrated profile was waiting for.
    if (AGENT_AUTONOMY_MUTATING_ACTIONS.some((action) => action in patch) || patch.enabled === false) {
      markAgentAutonomyReviewed();
    }
    setAgentAutonomyPolicy((current) => {
      const next = normalizeAgentAutonomyPolicy({ ...current, ...patch });
      agentAutonomyPolicyRef.current = next;
      queueSettingsSave(preferencesRef.current, agentProfilesRef.current, shortcutsRef.current);
      return next;
    });
  };

  const resolveAgentAutonomyReview = (choice: "ask" | "keep") => {
    if (choice === "ask") {
      updateAgentAutonomyPolicy(Object.fromEntries(
        AGENT_AUTONOMY_MUTATING_ACTIONS.map((action) => [action, "ask"]),
      ) as Partial<AgentAutonomyPolicy>);
    }
    markAgentAutonomyReviewed();
  };

  const addOpsCardOnce = (input: Omit<OpsCard, "id" | "assigneeIds" | "agentStatuses" | "expectedFiles" | "lastNote">) => {
    changeOps((current) => current.cards.some((card) => card.title.toLowerCase() === input.title.toLowerCase())
      ? current
      : {
          ...current,
          cards: [...current.cards, {
            ...input,
            id: crypto.randomUUID().replaceAll("-", ""),
            assigneeIds: [],
            agentStatuses: {},
            expectedFiles: [],
            lastNote: "",
            reviewPolicy: input.reviewPolicy ?? "agent",
          }],
        });
  };

  const launchResearch = async () => {
    if (!project) return;
    if (!selectedAdapterReady) {
      setError("Verify a coding agent in Settings before using workspace quick starts.");
      return;
    }
    addOpsCardOnce({
      columnId: columnIdForRole(opsStateRef.current, "queued"),
      title: `Research ${project.name} next steps`,
      detail: "Inspect the project, identify unknowns, and return a scoped set of board tasks.",
      assignee: "Unassigned",
      priority: "high",
    });
    addOpsCardOnce({
      columnId: columnIdForRole(opsStateRef.current, "queued"),
      title: "Synthesize research findings",
      detail: "Convert evidence into decisions, risks, and implementation-ready tasks.",
      assignee: "Unassigned",
      priority: "normal",
    });
    showSurface("ops");
    await spawnAgent(`Research ${project.name}: inspect the project, identify unknowns, and return scoped implementation-ready tasks.`);
  };

  const opsActionPrompt = (card: OpsCard, action: OpsOrchestrationAction) =>
    buildOpsActionPrompt(opsStateRef.current, card, action);

  const {
    resumingNodeIds, writeQueuesRef, terminalWrite, terminalResize, terminalViewport, toggleAgentView,
    sendAgentPrompt, prepareAgentHandoff, respondToAgent, cancelAgentTurn, reviewTranscript,
    loadOlderAgentHistory, queryAgentStatus, resumeAgent, editAgentPromptDelivery, retryAgentPromptDelivery,
    cancelAgentPromptDelivery,
  } = useAgentSession({
    recordInputSent, setError, setChatViews, project, canvas, agentProfiles, persistAgentNodeState, nodes,
    adapters, setBusy, opsActionPrompt, ensureOpsTaskLane, setSessions, persistOpsImmediately,
  });

  const previewAssignments = async (assignments: RouteAssignment[]) => {
    if (!canvas) throw new Error("Open a workspace before routing work.");
    return callCore("route_preview", { req: {
      workspaceId: canvas.id,
      assignments,
    } });
  };

  const assertTaskLaneTarget = (card: OpsCard, target: string) => {
    if (!card.taskLane || card.taskLane.closedAt) return;
    const node = nodesRef.current.find((candidate) => candidate.id === target);
    const cwd = typeof node?.data.cwd === "string" ? node.data.cwd : "";
    if (!workspacePathsEqual(cwd, card.taskLane.cwd)) {
      throw new Error(`Choose an agent already running in task worktree ${card.taskLane.branch}. Shared-checkout agents cannot own this task.`);
    }
  };

  const previewOpsAction = async (card: OpsCard, action: OpsOrchestrationAction, agentId?: string) => {
    if (action === "complete" || (action === "pause" && !card.assigneeIds.length) || (action === "review" && !agentId)) return undefined;
    const target = agentId ?? card.assigneeIds[0];
    if (!target) throw new Error(`Choose an agent before you ${action} this task.`);
    assertTaskLaneTarget(card, target);
    return previewAssignments([{ target, task: opsActionPrompt(card, action), taskId: card.id }]);
  };

  const executeOpsAction = async (card: OpsCard, action: OpsOrchestrationAction, agentId: string | undefined, preview?: RoutePreview) => {
    if (action === "complete") {
      const currentCard = opsStateRef.current.cards.find((candidate) => candidate.id === card.id);
      if (!currentCard || !opsCanCompleteWithOverride(currentCard)) {
        throw new Error("Run the required verification from task review before completing this task.");
      }
      changeOps((current) => applyOpsOrchestration(current, currentCard.id, action));
      return;
    }
    if (action === "pause" && !card.assigneeIds.length) {
      changeOps((current) => applyOpsPauseRequest(current, card.id));
      return;
    }
    if (action === "review" && !agentId) {
      changeOps((current) => applyOpsOrchestration(current, card.id, action));
      return;
    }
    const target = agentId ?? card.assigneeIds[0];
    if (!target || !preview) throw new Error("Review this route before confirming it.");
    assertTaskLaneTarget(card, target);
    const assignment = { target, task: opsActionPrompt(card, action), taskId: card.id };
    const result = await callCore("route_execute", { req: {
      workspaceId: canvas?.id ?? "",
      assignments: [assignment],
      confirmationToken: preview.confirmationToken,
    } });
    if (!result.targets.some((item) => item.taskId === card.id && item.delivered)) {
      throw new Error(result.targets[0]?.reason ?? result.message);
    }
    changeOps((current) => action === "pause"
      ? applyOpsPauseRequest(current, card.id, target)
      : applyOpsOrchestration(current, card.id, action, target, agentName(target)));
    await refreshPlan();
  };

  const startAgentForOpsTask = async (
    card: OpsCard,
    prompt = opsActionPrompt(card, "assign"),
    role: OpsAgentRole = "worker",
    preserveTaskState = false,
  ): Promise<boolean> => {
    const pinned = role === "worker" ? card.workerAdapterId : undefined;
    const suggestion = role === "reviewer" ? card.reviewerSpecialist : pinned && card.workerSpecialist
      ? { ...card.workerSpecialist, adapterId: pinned } : card.workerSpecialist;
    const launchAdapterId = pinned ?? suggestion?.adapterId ?? selectedAdapterId;
    const suggestedProfile = agentProfiles.find((candidate) => candidate.adapterId === launchAdapterId)
      ?? defaultAgentProfiles().find((candidate) => candidate.adapterId === launchAdapterId);
    const suggestedSnapshot = suggestion && suggestedProfile
      ? specialistSnapshot(suggestion, suggestedProfile, `${project?.id ?? "project"}:${card.id}:${role}`)
      : undefined;
    const savedSpecialist = suggestedSnapshot ? matchingSavedBot(bots, suggestedSnapshot) : undefined;

    if (!preserveTaskState && savedSpecialist) {
      return spawnAgent(prompt, {
        task: card,
        role,
        adapterId: savedSpecialist.launch.adapterId,
        bot: { snapshot: botSnapshot(savedSpecialist), profile: savedSpecialist },
      });
    }

    if (!preserveTaskState && suggestion && suggestedSnapshot) {
      return new Promise<boolean>((resolve) => {
        setSpecialistDialog({
          key: `${card.id}:${role}:${suggestedSnapshot.avatarSeed}`,
          intent: "proposal",
          initial: {
            scope: "project",
            projectId: project?.id,
            name: suggestedSnapshot.name,
            roleDescription: suggestedSnapshot.roleDescription,
            avatarSeed: suggestedSnapshot.avatarSeed,
            launch: { ...suggestedSnapshot.launch },
          },
          rationale: suggestion.rationale,
          targetTask: card.title,
          allowLaunch: true,
          launch: { initialPrompt: prompt, displayPrompt: prompt, opsTask: card, opsRole: role, placement: "auto" },
          resolve,
        });
      });
    }

    const launchAdapter = adapters.find((adapter) => adapter.id === launchAdapterId);
    const launchAdapterReady = isAdapterReady(
      launchAdapter,
      agentLaunchArgs(agentProfiles.find((profile) => profile.adapterId === launchAdapterId)),
    );
    if (launchAdapterReady) return spawnAgent(prompt, { task: card, role, adapterId: launchAdapterId, preserveTaskState });
    setError(`${launchAdapter?.displayName ?? launchAdapterId} is not ready. Open Settings, rescan, and complete any sign-in or verification step.`);
    return false;
  };

  const {
    setTaskWorkspaceSweepVersion, taskWorkspaceSweepCompletedRef, taskWorkspaceSweepAttemptsRef,
    queueOpsTaskLaneCleanup, deleteOpsTask, archiveDoneOpsTasks, restoreArchivedOpsTasks, removeOpsTaskLane,
  } = useWorktreeCleanup({
    persistOpsImmediately, setError, requestConfirmation, setGit, startupReady, safeStartupActive, canvas,
    opsRevisionByProjectRef, opsState, runtimes, queueOpsSteering, autonomousConcurrency, startAgentForOpsTask,
  });

  const updateOpsDependencies = (card: OpsCard, dependencyIds: string[], hardDependencyIds: string[]) => {
    const timestamp = new Date().toISOString();
    changeOps((current) => ({
      ...current,
      cards: current.cards.map((item) => item.id === card.id
        ? appendOpsTaskEvent({
            ...item,
            dependencyIds,
            dependencyKinds: Object.fromEntries(dependencyIds.map((dependencyId) => [dependencyId, hardDependencyIds.includes(dependencyId) ? "hard" : "soft"])),
          }, {
            id: `manual:dependencies:${timestamp}`,
            kind: "update",
            timestamp,
            message: dependencyIds.length
              ? `Task relationships updated: ${dependencyIds.length} upstream ${dependencyIds.length === 1 ? "task" : "tasks"}`
              : "Task relationships cleared",
          })
        : item),
    }));
  };

  const adapterArgsById = useMemo(() => Object.fromEntries(
    agentProfiles.map((profile) => [
      profile.adapterId,
      agentReadinessArgs(profile, project?.agentAccess),
    ]),
  ), [agentProfiles, project?.agentAccess]);
  const selectedAdapter = adapters.find((adapter) => adapter.id === selectedAdapterId);
  const selectedAdapterReady = isAdapterReady(
    selectedAdapter,
    adapterArgsById[selectedAdapterId] ?? [],
  );
  const selectedIntentReady = isAdapterReady(
    selectedAdapter,
    agentReadinessArgs(
      agentProfiles.find((profile) => profile.adapterId === selectedAdapterId),
      project?.agentAccess,
      agentIntent,
    ),
  );

  const opsCardHasFileConflict = (card: OpsCard, state = opsStateRef.current) => {
    return opsActiveFileConflicts(state).some((conflict) => conflict.cardIds.includes(card.id));
  };

  const {
    setReviewCard, reviewCard, reviewEvidenceReady, reviewEvidenceMessage, reviewEvidence, setReviewEvidence,
    verificationOutputTimerRef, runVerification, stopVerification, inspectOpsTask, reviewOpsTask,
    requestReviewChanges,
  } = useTaskReview({
    opsState, persistOpsImmediately, refreshPlan, project, ensureOpsTaskLane, opsCardHasFileConflict,
    changeOps, startAgentForOpsTask,
  });

  const removeSelectedProject = async () => {
    if (!removeProject) return;
    try {
      await callCore("project_remove", { projectId: removeProject.id, deleteFromDisk: false });
      const remaining = projects.filter((candidate) => candidate.id !== removeProject.id);
      setProjects(remaining);
      if (project?.id === removeProject.id) {
        setProject(undefined);
        setCanvas(undefined);
        setNodes([]);
        setRuntimes({});
        setLayout(null);
        setLayoutMode("auto");
        setSurface("home");
      }
      setRemoveProject(undefined);
    } catch (cause) {
      setError(message(cause));
    }
  };

  const nodeById = useMemo(
    () => Object.fromEntries([
      ...canvases.flatMap((candidate) => candidate.nodes),
      ...nodes,
    ].map((node) => [node.id, node])),
    [canvases, nodes],
  );

  const {
    spawnShell, spawnDataPane, spawnAgent, dropPane, closePane,
  } = useAgentLauncher({
    setBusy, setError, zoomedPaneId, stageRef, layoutViewportRef, applyLayout, setZoomedPaneId, setSessions,
    terminalWrite, rollbackOptimisticPane, canvas, nodes, agentPrompt, selectedAdapterId, project, adapters,
    agentProfiles, canvases, setChatViews, setAgentPrompt, changeOps, persistOpsImmediately, ensureOpsTaskLane,
    setBots, scheduleStructuredParse, runtimes, nodeById, requestConfirmation, flushAgentComposition,
    writeQueuesRef,
  });

  const {
    botsLoading, setSpecialistDialog, specialistDialog, saveBot, specialistReadiness, verifySpecialist,
    dismissSpecialistDialog, handleSpecialistAction, openCreateBot, openSaveOneOff, startSavedBot,
    deleteSavedBot,
  } = useSpecialists({
    connection, setBots, project, setError, adapters, agentProfilesRef, agentProfiles, selectedAdapterId,
    spawnAgent, canvas, setSurface, requestConfirmation,
  });

  const {
    pendingDocumentWrite, setPendingDocumentWrite, refreshProjectDocuments, updateOpsDocument,
    commitPendingDocumentWrite, createProjectDocument, normalizeKanban, migrateLegacyOps,
    reloadProjectDocuments, overwriteProjectDocuments, generateOpsDocument, generateProjectDocumentWithAgent,
    createDocumentTasks, bootstrapProjectPlan,
  } = useProjectDocuments({
    project, documentWritePendingRef, activatePlan, projectDocumentsRef, setDocumentConflict,
    setDocumentSaveStatus, setProjectDocuments, changeOps, setError, opsTimerRef, persistOpsQueued,
    documentConflict, runtimes, selectedAdapterReady, sendAgentPrompt, spawnAgent, documentProposalHandlerRef,
    setOpsPage, showSurface,
  });

  const {
    adapterUpdateStatus, rescanAdapters, verifyAdapter, verifyAllAdapters, updateAllAdapters, repairAdapter,
  } = useAdapterMaintenance({
    agentProfiles, project, setAdapters, selectAgentAdapter, selectedAdapterId, setBusy, setError, adapters,
    requestConfirmation, spawnShell, setSurface,
  });

  useLegacyRecovery({
    canvas, safeStartupActive, opsState, persistOpsImmediately, selectedAdapterReady, spawnAgent,
    selectedAdapterId, setError, runtimes,
  });
  const agentName = (id: string) => resolveAgentLabel(nodeById[id]?.title, opsState.agentLabels?.[id]);

  const {
    agentControlAudit, refreshAgentControlAudit,
  } = useAgentControl({
    agentControlHandlerRef, sendAgentPrompt, requestConfirmation, spawnAgent, project, refreshPlan,
    assertTaskLaneTarget, opsActionPrompt, previewAssignments, changeOps, agentName,
  });
  const botRuntimes = useMemo(() => Object.values(runtimes).map((runtime) => ({
    ...runtime,
    botProfileId: botSnapshotFromNode(nodeById[runtime.nodeId]?.data ?? {})?.profileId,
  })), [nodeById, runtimes]);
  const recentOneOffs = useMemo(() => {
    const savedSeeds = new Set(bots.map((bot) => bot.avatarSeed));
    const unique = new Map<string, BotSnapshot>();
    for (const node of nodes) {
      const snapshot = botSnapshotFromNode(node.data);
      if (snapshot?.source === "one-off" && !savedSeeds.has(snapshot.avatarSeed)) unique.set(snapshot.avatarSeed, snapshot);
    }
    return [...unique.values()].slice(0, 8);
  }, [bots, nodes]);
  const botActiveCount = botRuntimes.filter((runtime) => runtime.botProfileId && isActiveSessionStatus(runtime.status)).length;
  const attentionItems = useMemo(() => deriveAttention({
    runtimes: Object.values(runtimes),
    activity,
    opsState,
    nodes: nodeById,
  }), [activity, nodeById, opsState, runtimes]);
  const readyCodingAdapters = adapters.filter((adapter) =>
    adapter.id !== "generic-shell" && isAdapterReady(adapter, adapterArgsById[adapter.id] ?? []));

  const {
    generateAgentTaskCards, requestOpsDecomposition, previewOpsDecomposition, commitOpsDecomposition,
  } = useTaskPlanning({
    project, selectedAdapterId, selectedAdapterReady, readyCodingAdapters, sendAgentPrompt, spawnAgent,
    taskCardProposalHandlerRef, persistOpsImmediately, agentDecompositionRequestRef, agentName,
    previewAssignments, changeOps, canvas, refreshPlan,
  });
  const rerunFailedTask = async (previous: OpsRunSession, adapterId: string) => {
    if (!project || !canvas || !readyCodingAdapters.some((adapter) => adapter.id === adapterId)) {
      throw new Error("Choose a ready coding agent.");
    }
    if (resumingNodeIds.current.has(previous.nodeId)) throw new Error("The worker is already reconnecting.");
    resumingNodeIds.current.add(previous.nodeId);
    try {
      const [history, pending, scheduler] = await Promise.all([
        callCore("ops_run_history", { projectId: project.id }),
        callCore("session_prompt_list", { sessionId: previous.sessionId }),
        callCore("ops_scheduler_status", { projectId: project.id }),
      ]);
      const attempts = history.filter((item) => item.taskId === previous.taskId);
      const latest = attempts.at(-1);
      const state = opsStateRef.current;
      const card = state.cards.find((item) => item.id === previous.taskId);
      if (projectRef.current?.id !== project.id || canvasRef.current?.id !== canvas.id || !card
        || latest?.sessionId !== previous.sessionId || attempts.some(sessionLive)
        || card.columnId === columnIdForRole(state, "done") || !workspacePathsEqual(card.taskLane?.cwd ?? project.path, latest.cwd)) {
        throw new Error("The task, session or workspace changed. Refresh run history.");
      }
      if (pending.length) throw new Error("Resolve the pending prompt queue before rerunning.");
      const blocker = rerunBlocker(card, latest, Object.values(currentRuntimes()),
        autonomousPickup || Boolean(scheduler?.enabled && !scheduler.paused));
      if (blocker) throw new Error(blocker);
      const prompt = checkpointPrompt(card, opsActionPrompt(card, "assign"));
      if (!await spawnAgent(prompt, { task: card, adapterId })) {
        throw new Error("The rerun could not start. Check the agent and task worktree.");
      }
      if (projectRef.current?.id !== project.id) return;
      const timestamp = new Date().toISOString();
      await persistOpsImmediately((current) => ({
        ...current,
        cards: current.cards.map((item) => item.id === card.id ? appendOpsTaskEvent(item, {
          id: `manual:rerun:${previous.sessionId}`, timestamp, kind: "handoff", targetId: previous.nodeId,
          message: `Rerun with ${adapterId} after ${previous.agentName}`,
        }) : item),
      }));
    } finally {
      resumingNodeIds.current.delete(previous.nodeId);
    }
  };
  const saveSchedulerConfig = async (enabled: boolean, paused: boolean, concurrencyLimit: number) => {
    const activeProject = projectRef.current;
    const activeCanvas = canvasRef.current;
    if (!activeProject || !activeCanvas) return;
    if (enabled && !paused && opsBaseByProjectRef.current.get(activeProject.id) !== opsStateRef.current) {
      // Commit preview edits before the scheduler can claim against an older board.
      await persistOpsImmediately((current) => current);
      if (canvasRef.current?.id !== activeCanvas.id) return;
    }
    const config = await callCore("ops_scheduler_configure", {
      projectId: activeProject.id,
      canvasId: activeCanvas.id,
      enabled,
      paused,
      concurrencyLimit,
      adapterId: selectedAdapterId,
    });
    setAutonomousPickup(config.enabled && !config.paused);
    setAutonomousConcurrency(config.concurrencyLimit);
  };
  const updateAutonomousPickup = (enabled: boolean) => {
    const previous = autonomousPickup;
    setAutonomousPickup(enabled);
    void saveSchedulerConfig(true, !enabled, autonomousConcurrency)
      .catch((cause) => {
        setAutonomousPickup(previous);
        setError(`Could not ${enabled ? "resume" : "pause"} autonomous pickup: ${message(cause)}`);
      });
  };
  const updateAutonomousConcurrency = (concurrencyLimit: number) => {
    const previous = autonomousConcurrency;
    setAutonomousConcurrency(concurrencyLimit);
    void saveSchedulerConfig(true, !autonomousPickup, concurrencyLimit)
      .catch((cause) => {
        setAutonomousConcurrency(previous);
        setError(`Could not update autonomous concurrency: ${message(cause)}`);
      });
  };
  const onboardingActive = onboardingVersion === 0;
  const onboardingVisible = surface === "home" && startupReady && onboardingActive;
  const onboardingStep = desktopOnboardingStep(project, selectedAdapterReady);
  const skipDesktopOnboarding = async () => {
    setBusy(true);
    setError("");
    try {
      await saveDesktopOnboardingVersion(DESKTOP_ONBOARDING_VERSION);
    } catch (cause) {
      setError(`Could not save onboarding: ${message(cause)}`);
    } finally {
      setBusy(false);
    }
  };
  const startOnboardingAgent = async (prompt: string) => {
    setSurface("terminal");
    const started = await spawnAgent(prompt);
    if (!started) setSurface("home");
    return started;
  };
  const startOnboardingShell = async () => {
    setSurface("terminal");
    const started = await spawnShell();
    if (!started) {
      setSurface("home");
      return false;
    }
    try {
      await saveDesktopOnboardingVersion(DESKTOP_ONBOARDING_VERSION);
      return true;
    } catch (cause) {
      setError(`The shell was created, but onboarding could not be saved: ${message(cause)}`);
      return false;
    }
  };
  const activatingProject = projects.find((candidate) => candidate.id === activatingProjectId);
  const terminalAgents = Object.values(runtimes).filter((runtime) => runtime.structured);
  const terminalAgentContexts: Record<string, TerminalAgentContext> = Object.fromEntries(terminalAgents.map((runtime) => [
    runtime.nodeId,
    (() => {
      const snapshot = botSnapshotFromNode(nodeById[runtime.nodeId]?.data ?? {});
      return {
        label: snapshot?.name ?? agentName(runtime.nodeId),
        avatarSeed: snapshot?.avatarSeed,
        botSnapshot: snapshot?.source === "one-off" && !bots.some((bot) => bot.avatarSeed === snapshot.avatarSeed) ? snapshot : undefined,
        card: opsCurrentCardForAgent(opsState, runtime.nodeId),
        attentionReason: opsStatusAttentionReason(runtime.status),
      };
    })(),
  ]));
  const terminalAttentionAgents = terminalAgents.filter((runtime) => terminalAgentContexts[runtime.nodeId]?.attentionReason);
  const terminalRailAgents = [
    ...terminalAttentionAgents,
    ...terminalAgents.filter((runtime) => !terminalAgentContexts[runtime.nodeId]?.attentionReason),
  ];
  const focusAgentPane = (paneId: string) => {
    setFocusedPaneId(paneId);
    if (zoomedPaneId) setZoomedPaneId(paneId);
  };
  const openOpsCard = (card: OpsCard) => {
    setInspectedOpsCardId(card.id);
    setOpsPage("floor");
    showSurface("ops");
  };
  const renderTerminalAgentMenu = (runtime: PaneRuntime) => {
    const context = terminalAgentContexts[runtime.nodeId];
    return <>
      <ContextMenuItem onSelect={() => focusAgentPane(runtime.nodeId)}><MonitorCog />Focus agent</ContextMenuItem>
      <PaneAgentMenuItems
        context
        runtime={runtime}
        agentContext={context}
        chatView={chatViews.has(runtime.nodeId)}
        onToggleView={() => void toggleAgentView(runtime)}
        onOpenOpsCard={openOpsCard}
        onResume={() => void resumeAgent(runtime)}
        onPrepareHandoff={() => prepareAgentHandoff(runtime)}
        onSaveBot={openSaveOneOff}
        onReviewTranscript={() => void reviewTranscript(runtime)}
        onQueryStatus={() => void queryAgentStatus(runtime)}
      />
      <DevToolsContextItem />
    </>;
  };
  const removeProjectHasActiveSessions = Boolean(
    removeProject &&
    sessions.some((session) =>
      session.status === "running" &&
      projectForSession(session)?.id === removeProject.id),
  );

  useEffect(() => {
    if (surface !== "settings" || settingsPage !== "agents") return;
    void refreshAgentControlAudit().catch((cause) => setError(`Could not load agent autonomy history: ${message(cause)}`));
  }, [canvas?.id, settingsPage, surface, setError, refreshAgentControlAudit]);

  const installReadyUpdate = async (downloaded?: UpdateDownload) => {
    if (
      (downloaded?.signatureStatus ?? updater.signatureStatus) === "unsigned"
      && !await requestConfirmation(
        "Install unsigned wheeljack update?",
        "This update passed its SHA-256 check but is not signed by a trusted Windows publisher. Continue only if you trust this release.",
      )
    ) {
      return;
    }
    await updater.installNow(downloaded?.updatePath);
  };

  const startTitleBarUpdate = async () => {
    if (updater.status === "ready") {
      await installReadyUpdate();
      return;
    }
    if (
      updater.status !== "available"
      || !await requestConfirmation(
        `Update wheeljack to ${updater.update?.version ?? "the latest version"}?`,
        "wheeljack will download and verify the update, close, replace itself, and reopen.",
        "Update now",
      )
    ) {
      return;
    }
    const downloaded = await updater.downloadNow();
    if (downloaded) await installReadyUpdate(downloaded);
  };

  const commandPaletteItems: CommandPaletteItem[] = [
    ...(surface !== "home" ? [{
      id: "home",
      group: "Navigate",
      label: "Go to Home",
      keywords: ["workspace"],
      icon: <Home />,
      onSelect: () => showSurface("home"),
    }] : []),
    ...(project && surface !== "terminal" ? [{
      id: "work",
      group: "Navigate",
      label: "Open Work",
      keywords: ["terminal", "shell", project.name],
      icon: <Terminal />,
      onSelect: () => showSurface("terminal"),
    }] : []),
    ...(project && surface !== "ops" ? [{
      id: "plan",
      group: "Navigate",
      label: "Open Plan",
      keywords: ["board", "tasks", "prd", "tdd", project.name],
      icon: <LayoutDashboard />,
      onSelect: () => showSurface("ops"),
    }] : []),
    ...(surface !== "settings" ? [{
      id: "settings",
      group: "Navigate",
      label: "Open Settings",
      keywords: ["appearance", "workspace", "agents", "application"],
      icon: <MonitorCog />,
      onSelect: () => showSurface("settings"),
    }] : []),
    ...(!busy ? [{
      id: "open-folder",
      group: "Navigate",
      label: "Open folder…",
      keywords: ["project", "workspace"],
      icon: <Folder />,
      onSelect: () => void pickProject(),
    }] : []),
    ...(!busy ? projects
      .filter((item) => item.id !== project?.id && item.pathExists !== false)
      .map((item): CommandPaletteItem => ({
        id: `project-${item.id}`,
        group: "Projects",
        label: `Switch to ${item.name}`,
        keywords: [item.path, item.branch, "work"],
        icon: <Folder />,
        onSelect: () => void navigateProject(item, "terminal"),
      })) : []),
    ...(!busy && canvas && project ? [
      {
        id: "new-agent",
        group: "Create",
        label: "New agent…",
        keywords: ["ai", "assistant", "pane"],
        icon: <MonitorCog />,
        onSelect: () => {
          showSurface("terminal");
          setAgentCreatorOpen(true);
        },
      },
      {
        id: "shell-smart",
        group: "Create",
        label: "New shell",
        keywords: ["terminal", "pane", "smart", "auto", "bento"],
        icon: <Terminal />,
        onSelect: () => {
          showSurface("terminal");
          void spawnShell();
        },
      },
      {
        id: "shell-right",
        group: "Create",
        label: "Shell split right",
        keywords: ["terminal", "pane", "columns"],
        icon: <Terminal />,
        onSelect: () => {
          showSurface("terminal");
          void spawnShell("columns");
        },
      },
      {
        id: "shell-down",
        group: "Create",
        label: "Shell split down",
        keywords: ["terminal", "pane", "rows"],
        icon: <Terminal />,
        onSelect: () => {
          showSurface("terminal");
          void spawnShell("rows");
        },
      },
      {
        id: "note",
        group: "Create",
        label: "New Note",
        keywords: ["markdown", "pane"],
        icon: <FileCode2 />,
        onSelect: () => {
          showSurface("terminal");
          void spawnDataPane("markdown_note");
        },
      },
      {
        id: "checklist",
        group: "Create",
        label: "New Checklist",
        keywords: ["tasks", "pane"],
        icon: <CheckIcon />,
        onSelect: () => {
          showSurface("terminal");
          void spawnDataPane("task_checklist");
        },
      },
      {
        id: "browser-preview",
        group: "Create",
        label: "New Browser Preview",
        keywords: ["web", "url", "pane"],
        icon: <Square />,
        onSelect: () => {
          showSurface("terminal");
          void spawnDataPane("browser_preview");
        },
      },
    ] : []),
    ...(!busy && project ? [{
      id: "new-canvas",
      group: "Create",
      label: "New canvas",
      keywords: ["workspace", "tabs"],
      icon: <Plus />,
      onSelect: () => {
        showSurface("terminal");
        void createCanvas();
      },
    }] : []),
    {
      id: "bots",
      group: "Utilities",
      label: "Open Bots",
      keywords: ["specialists", "agents", "profiles", "roster"],
      icon: <Briefcase />,
      onSelect: () => showSurface("bots"),
    },
    {
      id: "usage",
      group: "Utilities",
      label: "Open API Usage",
      keywords: ["cost", "tokens", "spend", "metering"],
      icon: <Activity />,
      onSelect: () => showSurface("usage"),
    },
    {
      id: "inbox",
      group: "Utilities",
      label: "Open Inbox",
      keywords: ["attention", "approvals", "questions"],
      icon: <Bell />,
      onSelect: () => selectUtilityPanel("inbox"),
    },
    {
      id: "git",
      group: "Utilities",
      label: "Open Git",
      keywords: ["changes", "diff", "branch"],
      icon: <GitBranch />,
      onSelect: () => selectUtilityPanel("git"),
    },
    {
      id: "history",
      group: "Utilities",
      label: "Open History",
      keywords: ["sessions", "transcripts", "activity"],
      icon: <History />,
      onSelect: () => selectUtilityPanel("history"),
    },
  ];

  const sidebarIsCollapsed = preferences.sidebarCollapsed || compactWindow;
  if (surface === "home") stickerLensReloadPendingRef.current = true;
  else if (shouldReloadStickerLens(surface, Boolean(project), stickerLensReloadPendingRef.current)) {
    stickerLensSceneRef.current = createStickerLensScene();
    stickerLensReloadPendingRef.current = false;
  }
  const stickerLensHost = surface === "terminal" ? terminalStickerLensHost : surface === "ops" ? opsStickerLensHost : null;
  return (
    <>
    <Toast.Provider duration={8000} swipeDirection="up">
    <div
      className="wj-app-shell"
      data-core-connected={startupReady}
      data-sidebar-collapsed={sidebarIsCollapsed}
      style={{ "--wj-sidebar-width": `${sidebarIsCollapsed ? 48 : preferences.sidebarWidth}px` } as CSSProperties}
    >
      <TitleBar
        onboarding={onboardingVisible}
        surface={surface}
        project={project}
        settingsPage={settingsPage}
        inboxCount={attentionItems.length}
        utilityPanelOpen={utilityPanelOpen}
        utilityPanelTab={preferences.utilityPanelTab}
        opsPage={opsPage}
        onSurface={showSurface}
        onOpsPage={setOpsPage}
        onUtilityPanel={(tab) => selectUtilityPanel(tab, true)}
        updater={updater}
        onUpdate={() => void startTitleBarUpdate()}
      />
      <ContextMenu>
      <ContextMenuTrigger asChild>
      <div className="wj-shell-body" onContextMenuCapture={(event) => {
        if ((event.target as Element).closest("input, textarea, [contenteditable=true]")) event.stopPropagation();
      }}>
        {!onboardingVisible && (
          <ProjectSidebar
            collapsed={sidebarIsCollapsed}
            width={preferences.sidebarWidth}
            projects={projects}
            project={project}
            surface={surface}
            sessions={sessions}
            loading={!startupReady || Boolean(activatingProjectId)}
            loadingProjectId={activatingProjectId}
            onCollapsed={compactWindow ? undefined : (sidebarCollapsed) => updatePreferences({ sidebarCollapsed })}
            onWidth={(sidebarWidth) => updatePreferences({ sidebarWidth })}
            onSurface={showSurface}
            onProject={(item, nextSurface) => void navigateProject(item, nextSurface)}
            onOpen={() => void pickProject()}
            onCustomize={setCustomizeProject}
            onRelink={(item) => void relinkProject(item)}
            onRemove={setRemoveProject}
          />
        )}
        <section className="wj-workspace">
          {preferences.showStickerLensBackground && <StickerLensBackground host={stickerLensHost} scene={stickerLensSceneRef.current} />}
          {!onboardingVisible && recoveryNoticeOpen && coreStatus?.startupRecovery?.previousUncleanShutdown && (
            <aside className="wj-startup-recovery" role="status" aria-label="Unexpected shutdown recovery">
              <span className="wj-startup-recovery-icon"><RefreshCw /></span>
              <div>
                <strong>wheeljack recovered from an unexpected shutdown</strong>
                <p>{safeStartupActive
                  ? "Automatic workspace restore and autonomous pickup are paused for this launch. Your saved tasks and transcripts are intact."
                  : "Your saved tasks and transcripts were recovered."}</p>
                {coreStatus.recoveredSessions > 0 && <small>{coreStatus.recoveredSessions} interrupted {coreStatus.recoveredSessions === 1 ? "session was" : "sessions were"} preserved in History.</small>}
              </div>
              <div className="wj-startup-recovery-actions">
                {coreStatus.startupRecovery.crashReportPath && <Button variant="ghost" size="xs" onClick={() => void navigator.clipboard.writeText(coreStatus.startupRecovery.crashReportPath ?? "")}>Copy report path</Button>}
                <Button variant="ghost" size="xs" onClick={() => setRecoveryNoticeOpen(false)}>Stay on Home</Button>
                {safeStartupActive && <Button size="xs" disabled={busy} onClick={() => void resumeSafeStartup().catch((cause) => setError(`Could not resume normal startup: ${message(cause)}`))}>Resume workspace</Button>}
              </div>
            </aside>
          )}
          {!onboardingVisible && autonomyReviewPending && !(surface === "settings" && settingsPage === "agents") && (
            <aside className="wj-startup-recovery" role="status" aria-label="Agent autonomy review">
              <span className="wj-startup-recovery-icon"><RefreshCw /></span>
              <div>
                <strong>Review what agents may do on their own</strong>
                <p>This profile was carried over from an earlier version and lets agents message peers, start child agents, hand off tasks, and request review without asking.</p>
              </div>
              <div className="wj-startup-recovery-actions">
                <Button variant="ghost" size="xs" onClick={() => { setSettingsPage("agents"); showSurface("settings"); }}>Review settings</Button>
                <Button variant="ghost" size="xs" onClick={() => resolveAgentAutonomyReview("keep")}>Keep allowing</Button>
                <Button size="xs" onClick={() => resolveAgentAutonomyReview("ask")}>Ask every time</Button>
              </div>
            </aside>
          )}
          {!onboardingVisible && errorToasts.map((toast) => (
            <Toast.Root
              className="wj-error-toast"
              key={toast.id}
              open={toast.open}
              onOpenChange={(open) => !open && closeErrorToast(toast)}
              onAnimationEnd={(event) => {
                if (event.target === event.currentTarget && event.currentTarget.dataset.state === "closed") {
                  setErrorToasts((current) => current.filter((item) => item.id !== toast.id));
                }
              }}
            >
              <span className="wj-error-toast-icon"><Bell /></span>
              <Toast.Description className="wj-error-toast-message">{toast.message}</Toast.Description>
              <Toast.Close asChild><Button variant="ghost" size="icon-xs" aria-label="Dismiss error"><X /></Button></Toast.Close>
            </Toast.Root>
          ))}
          <Toast.Viewport className="wj-toast-viewport" label="Notifications ({hotkey})" />
          <ErrorBoundary key={surface} source={`surface:${surface}`} fallback={(cause, retry) => <SurfaceErrorFallback error={cause} onRetry={retry} />}>
          {onboardingVisible && (
            <Suspense fallback={null}><OnboardingSurface
              step={onboardingStep}
              project={project}
              adapters={adapters}
              adapterArgsById={adapterArgsById}
              selectedAdapterId={selectedAdapterId}
              busy={busy}
              error={error}
              repairCommand={adapterRepairCommand(
                adapters.find((adapter) => adapter.id === selectedAdapterId),
                agentProfiles.find((profile) => profile.adapterId === selectedAdapterId),
              )}
              onOpen={() => void pickProject()}
              onSkip={() => void skipDesktopOnboarding()}
              onAdapter={(id) => {
                setError("");
                selectAgentAdapter(id);
              }}
              onRescan={() => void rescanAdapters()}
              onVerify={() => void verifyAdapter()}
              onRepair={() => void repairAdapter()}
              onAgentSettings={() => {
                setSettingsPage("agents");
                setSurface("settings");
              }}
              onStartAgent={startOnboardingAgent}
              onStartShell={startOnboardingShell}
            /></Suspense>
          )}
          {surface === "home" && !onboardingVisible && (
            <HomeSurface
              currentProject={project}
              projects={projects}
              sessions={sessions}
              activity={activity}
              attention={attentionItems}
              git={git}
              loading={busy || !connection || !startupReady}
              loadingProjectId={activatingProjectId}
              onOpen={() => void pickProject()}
              onProject={(item, nextSurface) => void navigateProject(item, nextSurface)}
              onCustomize={setCustomizeProject}
              onRelink={(item) => void relinkProject(item)}
              onSession={(session) => void openSession(session)}
              onRemove={setRemoveProject}
              onActivity={(item) => void openActivity(item)}
              onAttention={(item) => void openAttention(item)}
              onResearch={() => void launchResearch()}
              onBootstrapPlan={bootstrapProjectPlan}
              onTerminal={() => setSurface("terminal")}
              onInbox={() => selectUtilityPanel("inbox")}
              onGit={() => selectUtilityPanel("git")}
              showRecentActivity={preferences.showRecentActivity}
              showAgentRail={preferences.showAgentRail}
              showProjectPaths={preferences.showProjectPaths}
              agentReady={selectedAdapterReady}
              bots={bots}
              botActiveCount={botActiveCount}
              onBots={() => setSurface("bots")}
              onAgentSettings={() => {
                setSettingsPage("agents");
                setSurface("settings");
              }}
            />
          )}
          {surface === "bots" && (
            <Suspense fallback={<div className="wj-usage-loading" role="status">Loading bots…</div>}>
              <BotsSurface
                bots={bots}
                oneOffs={recentOneOffs}
                adapters={adapters}
                project={project}
                runtimes={botRuntimes}
                loading={botsLoading}
                onCreate={() => openCreateBot()}
                onSave={saveBot}
                onDelete={(profile) => void deleteSavedBot(profile).catch((cause) => setError(message(cause)))}
                onStart={(profile) => void startSavedBot(profile)}
                onSaveOneOff={openSaveOneOff}
              />
            </Suspense>
          )}
          {surface === "usage" && (
            <Suspense fallback={<div className="wj-usage-loading" role="status">Loading usage…</div>}>
              <UsageSurface
                refreshKey={usageRefreshVersion}
                onOpenSession={(item: UsageSessionRow) => void openHistorySession({
                  id: item.sessionId,
                  nodeId: item.nodeId,
                  nodeTitle: item.nodeTitle,
                  adapterId: item.adapterId,
                  cwd: item.cwd,
                  status: item.status,
                  startedAt: item.startedAt,
                })}
              />
            </Suspense>
          )}
          {surface === "terminal" && (
            <main className="wj-terminal-page" aria-labelledby="terminal-surface-heading">
              <h1 className="sr-only" id="terminal-surface-heading">Work</h1>
              <div className="wj-surface-toolbar wj-work-toolbar">
                <div className="wj-project-actions">
                <div className="wj-toolbar-group">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button className="wj-toolbar-action" aria-label="New pane" title={`New pane (${formatShortcut(shortcuts["pane.shell"])} opens a shell)`} variant="secondary" size="sm" disabled={busy || !canvas}><Plus /><span>New pane</span></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent className="min-w-56" align="end">
                      <DropdownMenuItem onSelect={() => void spawnShell()}><Terminal />New shell<DropdownMenuShortcut>{formatShortcut(shortcuts["pane.shell"])}</DropdownMenuShortcut></DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void spawnShell("columns")}><Terminal />Shell split right<DropdownMenuShortcut>{formatShortcut(shortcuts["pane.splitRight"])}</DropdownMenuShortcut></DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void spawnShell("rows")}><Terminal />Shell split down<DropdownMenuShortcut>{formatShortcut(shortcuts["pane.splitDown"])}</DropdownMenuShortcut></DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => void spawnDataPane("markdown_note")}>Note</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void spawnDataPane("task_checklist")}>Checklist</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void spawnDataPane("browser_preview")}>Browser Preview</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={enableSmartLayout}>{layoutMode === "auto" ? <CheckIcon /> : <LayoutDashboard />}Smart arrange<DropdownMenuShortcut>{formatShortcut(shortcuts["pane.equalize"])}</DropdownMenuShortcut></DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="wj-toolbar-actions">
                  <div className="wj-agent-launcher">
                    <Button
                      className="wj-toolbar-action wj-agent-launch-primary"
                      aria-label={`Quick start ${selectedAdapter?.displayName ?? "agent"}`}
                      title={selectedAdapterReady ? `Quick start ${selectedAdapter?.displayName ?? "agent"} · smart placement` : "Verify an agent before quick start"}
                      size="sm"
                      disabled={busy || !canvas || !selectedAdapterReady}
                      onClick={() => void spawnAgent("")}
                    ><ProviderMark adapterId={selectedAdapterId} /><span>Agent</span></Button>
                    <Popover open={agentCreatorOpen} onOpenChange={(open) => {
                      setAgentCreatorOpen(open);
                      if (open) setAgentPlacement("auto");
                      if (!open) {
                        setAgentTask(undefined);
                        setAgentTaskRole("worker");
                      }
                    }}>
                      <PopoverTrigger asChild><Button className="wj-agent-launch-options" aria-label="Configure new agent" title="Agent options" size="icon-sm" disabled={busy || !canvas}><ChevronRight className="rotate-90" /></Button></PopoverTrigger>
                      <PopoverContent className="wj-agent-creator" align="end" onOpenAutoFocus={(event) => { event.preventDefault(); }} onCloseAutoFocus={(event) => {
                        if (!focusCreatedAgentRef.current) return;
                        focusCreatedAgentRef.current = false;
                        event.preventDefault();
                        document.querySelector<HTMLTextAreaElement>('.pane.focused textarea[aria-label="Agent prompt"]')?.focus();
                      }}>
                      <Suspense fallback={null}><AgentCreatorForm
                        adapters={adapters}
                        adapterArgsById={adapterArgsById}
                        adapterId={selectedAdapterId}
                        onAdapter={selectAgentAdapter}
                        intent={agentIntent}
                        onIntent={setAgentIntent}
                        placement={agentPlacement}
                        onPlacement={setAgentPlacement}
                        prompt={agentPrompt}
                        onPrompt={setAgentPrompt}
                        taskRole={agentTask ? agentTaskRole : undefined}
                        ready={selectedIntentReady}
                        busy={busy}
                        onSubmit={() => {
                          if (!selectedIntentReady) return;
                          const task = agentTask;
                          const taskRole = agentTaskRole;
                          const draftPrompt = agentPrompt;
                          const draftIntent = agentIntent;
                          const focusComposer = !agentPrompt.trim();
                          focusCreatedAgentRef.current = focusComposer;
                          setAgentCreatorOpen(false);
                          setAgentTask(undefined);
                          setAgentTaskRole("worker");
                          void spawnAgent(draftPrompt, { task, role: taskRole, placement: agentPlacement, intent: draftIntent }).then((started) => {
                            if (started) return;
                            focusCreatedAgentRef.current = false;
                            setAgentPrompt(draftPrompt);
                            setAgentTask(task);
                            setAgentTaskRole(taskRole);
                            setAgentIntent(draftIntent);
                            setAgentCreatorOpen(true);
                          });
                        }}
                        onSaveAsBot={() => {
                          const launch = { initialPrompt: agentPrompt, displayPrompt: agentPrompt, opsTask: agentTask, opsRole: agentTaskRole, placement: agentPlacement };
                          setAgentCreatorOpen(false);
                          openCreateBot(launch);
                        }}
                      /></Suspense>
                      </PopoverContent>
                    </Popover>
                  </div>
                </div>
                </div>
              <div className="wj-canvas-bar">
                <Tabs className="wj-canvas-tabs" value={canvas?.id ?? ""} onValueChange={(id) => {
                  const nextCanvas = canvases.find((candidate) => candidate.id === id);
                  if (nextCanvas && nextCanvas.id !== canvas?.id) void activateCanvas(nextCanvas);
                }}>
                  <TabsList aria-label="Canvases">
                    {canvases.map((item) => (
                      <ContextMenu key={item.id}>
                      <ContextMenuTrigger asChild>
                      <span className={`wj-canvas-tab${item.id === canvas?.id ? " active" : ""}`}>
                        <TabsTrigger aria-label={`Open canvas ${item.name}`} value={item.id}><span>{item.name}</span></TabsTrigger>
                        <Popover open={canvasMenuId === item.id} onOpenChange={(open) => {
                          if (!open) {
                            setCanvasMenuId((current) => current === item.id ? undefined : current);
                            return;
                          }
                          void openCanvasMenu(item);
                        }}>
                          <PopoverTrigger asChild><Button className="wj-canvas-tab-actions" variant="ghost" size="icon-xs" aria-label={`Canvas actions for ${item.name}`} disabled={busy}><MoreHorizontal /></Button></PopoverTrigger>
                          <PopoverContent className="wj-canvas-manager" align="start">
                            <div><strong>{canvas?.name ?? "Canvas"}</strong><p>Rename or remove the current canvas.</p></div>
                            <form onSubmit={(event) => { event.preventDefault(); void renameCanvas(); }}>
                              <Input aria-label="Canvas name" value={canvasNameDraft} onChange={(event) => setCanvasNameDraft(event.target.value)} />
                              <Button type="submit" size="sm" variant="outline" disabled={!canvasNameDraft.trim() || canvasNameDraft.trim() === canvas?.name}>Rename</Button>
                            </form>
                            <Button variant="destructive" size="sm" disabled={canvases.length <= 1 || nodes.some((node) => Boolean(runtimes[node.id]))} onClick={() => void deleteCanvas()}><Trash2 />Delete canvas</Button>
                            {canvases.length <= 1 && <small role="status">Keep at least one canvas.</small>}
                            {canvases.length > 1 && nodes.some((node) => Boolean(runtimes[node.id])) && <small role="status">Close runtime panes before deleting this canvas.</small>}
                          </PopoverContent>
                        </Popover>
                      </span>
                      </ContextMenuTrigger>
                      <ContextMenuContent className="min-w-48">
                        <ContextMenuItem disabled={busy || item.id === canvas?.id} onSelect={() => void activateCanvas(item)}>Switch to canvas</ContextMenuItem>
                        <ContextMenuItem disabled={busy} onSelect={() => void openCanvasMenu(item)}>Rename…</ContextMenuItem>
                        <ContextMenuItem disabled={busy || !project} onSelect={() => void createCanvas()}><Plus />New canvas</ContextMenuItem>
                        <ContextMenuSeparator />
                        <ContextMenuItem variant="destructive" disabled={busy || canvases.length <= 1} onSelect={() => void (async () => {
                          if (item.id !== canvasRef.current?.id) await activateCanvas(item);
                          await deleteCanvas();
                        })()}><Trash2 />Delete canvas…</ContextMenuItem>
                        <DevToolsContextItem />
                      </ContextMenuContent>
                      </ContextMenu>
                    ))}
                  </TabsList>
                </Tabs>
                <Button className="wj-canvas-add" variant="ghost" size="icon-xs" aria-label="New canvas" title="New canvas" disabled={busy || !project} onClick={() => void createCanvas()}><Plus /></Button>
              </div>
              </div>
              <div className="wj-terminal-content">
                <div className="wj-stage" ref={stageRef} aria-busy={busy}>
                  {activatingProjectId ? (
                    <div className="wj-empty-stage">
                      <ProjectEmptyState
                        icon={<DotMatrixLoader variant="boot" size={30} />}
                        title={`Opening ${activatingProject?.name ?? "project"}`}
                        description="Loading canvases, sessions, and project state…"
                      />
                    </div>
                  ) : layout ? (
                    <Suspense fallback={<div className="wj-empty-stage" role="status"><DotMatrixLoader size={22} />Loading workspace…</div>}>
                      <SplitView
                      node={zoomedPaneId ? { type: "leaf", paneId: zoomedPaneId } : layout}
                      path=""
                      nodes={nodeById}
                      runtimes={runtimes}
                      agentContexts={terminalAgentContexts}
                      agentProfiles={agentProfiles}
                      projectId={project?.id}
                      projectRoot={project?.path}
                      agentAccess={project?.agentAccess}
                      focusedPaneId={focusedPaneId}
                      zoomedPaneId={zoomedPaneId}
                      chatViews={chatViews}
                      showPaneActions={preferences.showPaneActions}
                      shortcuts={shortcuts}
                      onFocus={setFocusedPaneId}
                      onOpenOpsCard={openOpsCard}
                      onClose={(id) => void closePane(id)}
                      onSplit={(id, axis) => {
                        setFocusedPaneId(id);
                        void spawnShell(axis, id);
                      }}
                      onZoom={(id) => setZoomedPaneId((current) => current ? null : id)}
                      onMove={(source, target, axis, before) => {
                        if (!layout) return;
                        const next = movePane(layout, source, target, axis, before);
                        applyLayout(next, source, "manual");
                      }}
                      onSaveData={(node, data) => void savePaneData(node, data)}
                      onAgentComposition={saveAgentComposition}
                      onToggleView={(runtime) => void toggleAgentView(runtime)}
                      onRatio={(path, ratio) => {
                        const next = setSplitRatio(layout, path, ratio);
                        applyLayout(next, focusedPaneIdRef.current, "manual");
                      }}
                      onWrite={terminalWrite}
                      onResize={terminalResize}
                      onViewport={(runtime, offset) => void terminalViewport(runtime, offset)}
                      onPaint={recordPaint}
                      onResizePaint={recordResizePaint}
                      onPrompt={(runtime, prompt, images) => sendAgentPrompt(runtime, prompt, prompt, images)}
                      onPromptEdit={editAgentPromptDelivery}
                      onPromptRetry={retryAgentPromptDelivery}
                      onPromptCancel={cancelAgentPromptDelivery}
                      onRespond={respondToAgent}
                      onCancel={cancelAgentTurn}
                      onAgentAccess={saveProjectAgentAccess}
                      onAgentProfile={async (nodeId, patch) => {
                        const node = nodesRef.current.find((item) => item.id === nodeId);
                        if (!node) return;
                        const base = agentProfilesRef.current.find((item) => item.adapterId === stringValue(node.data, "adapterId"));
                        const effective = effectivePaneAgentProfile(base, node.data);
                        if (!effective || !await savePaneData(node, { ...node.data, agentProfile: validAgentProfilePatch(effective, patch) as unknown as JsonObject })) {
                          throw new Error("The model selection could not be saved. Try again.");
                        }
                      }}
                      onRepair={(runtime) => repairAdapter(runtime.adapterId)}
                      onResume={(runtime) => void resumeAgent(runtime)}
                      onPrepareHandoff={prepareAgentHandoff}
                      onSaveBot={openSaveOneOff}
                      onReviewTranscript={(runtime) => void reviewTranscript(runtime)}
                      onQueryStatus={(runtime) => void queryAgentStatus(runtime)}
                      onLoadOlderHistory={loadOlderAgentHistory}
                      />
                    </Suspense>
                  ) : (
                    <div className="wj-empty-stage" ref={setTerminalStickerLensHost}>
                      <ProjectEmptyState
                        icon={<Terminal />}
                        title={project ? "Start with an agent" : "Open a project folder"}
                        description={project ? "Give an agent a focused task, or open a shell for direct work." : "Open a folder to create your first wheeljack workspace."}
                      >
                        {project
                          ? <><Button onClick={() => setAgentCreatorOpen(true)}><Plus />Start agent</Button><Button variant="secondary" onClick={() => void spawnShell()}><Terminal />Create shell</Button></>
                          : <Button onClick={() => void pickProject()}><Folder />Open folder</Button>}
                      </ProjectEmptyState>
                    </div>
                  )}
                </div>
                {preferences.showAgentRail && <aside className={`wj-agent-rail wj-terminal-agent-rail ${teamRailCollapsed ? "collapsed" : ""}`} aria-label="Terminal agent team" style={{ "--wj-agent-rail-width": `${teamRailWidth}px` } as CSSProperties}>
                  {!teamRailCollapsed && <div className="wj-agent-rail-resizer" role="separator" tabIndex={0} aria-label="Resize terminal agent rail" aria-orientation="vertical" aria-valuemin={190} aria-valuemax={380} aria-valuenow={teamRailWidth} onPointerDown={(event) => beginHorizontalResize(event, teamRailWidth, 190, 380, -1, setTeamRailWidth, setTeamRailCollapsed)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); if (event.key === "ArrowRight" && teamRailWidth <= 190) setTeamRailCollapsed(true); else setTeamRailWidth((current) => Math.min(380, Math.max(190, current + (event.key === "ArrowLeft" ? 8 : -8)))); } }} />}
                  <div className="wj-agent-rail-header"><div><div className="wj-section-label">Team</div>{!teamRailCollapsed && <span>{terminalAgents.length} sessions</span>}</div>{terminalAttentionAgents.length > 0 && <strong className="wj-agent-attention-count" aria-hidden="true">{terminalAttentionAgents.length}</strong>}<Button aria-label={`${teamRailCollapsed ? "Expand" : "Collapse"} terminal agent rail${terminalAttentionAgents.length ? `, ${terminalAttentionAgents.length} need attention` : ""}`} variant="ghost" size="icon-xs" onClick={() => setTeamRailCollapsed((value) => !value)}>{teamRailCollapsed ? <ChevronsLeft /> : <ChevronsRight />}</Button></div>
                  {teamRailCollapsed
                    ? <div className="wj-agent-rail-stack">{terminalRailAgents.slice(0, 6).map((runtime) => {
                      const context = terminalAgentContexts[runtime.nodeId];
                      return <ContextMenu key={runtime.nodeId}><ContextMenuTrigger asChild><button type="button" className="wj-terminal-agent-target" aria-label={`Focus ${context.label}`} onClick={() => focusAgentPane(runtime.nodeId)}><AgentAvatar id={context.avatarSeed ?? runtime.nodeId} label={context.label} status={runtime.status} /></button></ContextMenuTrigger><ContextMenuContent className="min-w-52">{renderTerminalAgentMenu(runtime)}</ContextMenuContent></ContextMenu>;
                    })}</div>
                    : <div className="wj-agent-list">{terminalRailAgents.map((runtime) => {
                      const context = terminalAgentContexts[runtime.nodeId];
                      const runtimeDetail = visibleRunStateDetail(runtime.status, runtime.statusSummary);
                      return <ContextMenu key={runtime.nodeId}><ContextMenuTrigger asChild><article className="wj-agent-status" data-status={runtime.status} data-attention={context.attentionReason ? "true" : undefined}>
                        <button type="button" className="wj-terminal-agent-target" aria-label={`Focus ${context.label}`} onClick={() => focusAgentPane(runtime.nodeId)}><AgentAvatar id={context.avatarSeed ?? runtime.nodeId} label={context.label} status={runtime.status} /></button>
                        <div className="min-w-0"><div><button type="button" className="wj-terminal-agent-name" onClick={() => focusAgentPane(runtime.nodeId)}>{context.label}</button><RunStateBadge status={runtime.status} variant="compact" /></div>
                          {context.card ? <button type="button" className="wj-terminal-agent-task" onClick={() => context.card && openOpsCard(context.card)}>{context.card.title}</button> : <small>Available</small>}
                          {(runtimeDetail ?? context.attentionReason) && <p className={context.attentionReason ? "waiting" : ""}>{runtimeDetail ?? context.attentionReason}</p>}
                        </div>
                      </article></ContextMenuTrigger><ContextMenuContent className="min-w-52">{renderTerminalAgentMenu(runtime)}</ContextMenuContent></ContextMenu>;
                    })}</div>}
                </aside>}
              </div>
              {(import.meta.env.DEV || smokeDiagnostics) && <footer className="wj-metrics-footer" aria-label="Terminal utilities" data-metrics-started-at={metricSummary.startedAt} data-protocol-updates={metricSummary.protocolUpdates} data-input-samples={metricSummary.inputSamples} data-resize-samples={metricSummary.resizeSamples} data-frame-samples={metricSummary.frameSamples} data-input-p95={metricSummary.inputPaintP95} data-resize-p95={metricSummary.resizePaintP95} data-frame-p95={metricSummary.framePaintP95}>
                <details className="wj-diagnostics">
                  <summary>Diagnostics</summary>
                  <div>
                    <span>events <strong>{metricSummary.events}</strong></span>
                    <span>agent snapshots <strong>{metricSummary.protocolUpdates}</strong></span>
                    <span className={metricSummary.gaps ? "metric-fail" : ""}>gaps <strong>{metricSummary.gaps}</strong></span>
                    <span>input p95 <strong>{formatMs(metricSummary.inputPaintP95)}</strong></span>
                    <span>resize p95 <strong>{formatMs(metricSummary.resizePaintP95)}</strong></span>
                    <span>paint p95 <strong>{formatMs(metricSummary.framePaintP95)}</strong></span>
                    <Button variant="ghost" size="xs" onClick={() => void runSixSessionGate()} disabled={busy}>Stress six sessions</Button>
                    <Button variant="ghost" size="xs" onClick={resetMetrics}>Reset metrics</Button>
                    <Button variant="ghost" size="xs" onClick={() => void navigator.clipboard.writeText(JSON.stringify({ platform: coreStatus?.platform, sessions: Object.keys(runtimes).length, ...metricSummary }, null, 2))}>Copy metrics</Button>
                  </div>
                </details>
              </footer>}
            </main>
          )}
          {surface === "ops" && (activatingProjectId ? (
            <main className="wj-page" aria-busy="true" aria-label={`Opening ${activatingProject?.name ?? "project"}`}>
              <div className="wj-empty-stage">
                <ProjectEmptyState
                  icon={<DotMatrixLoader variant="boot" size={30} />}
                  title={`Opening ${activatingProject?.name ?? "project"}`}
                  description="Loading the project plan and verification state…"
                />
              </div>
            </main>
          ) : (
            <Suspense fallback={<div role="status">Loading Plan…</div>}><OpsSurface
              page={opsPage}
              state={opsState}
              activity={activity}
              attentionItems={attentionItems}
              agentAutonomyPolicy={agentAutonomyPolicy}
              inspectedCardId={inspectedOpsCardId}
              onInspectedCardIdChange={setInspectedOpsCardId}
              runtimes={Object.values(runtimes)}
              nodes={nodeById}
              onPage={setOpsPage}
              onGenerateTasks={generateAgentTaskCards}
              taskAgentAvailable={selectedAdapterReady || Object.values(runtimes).some((runtime) => runtime.structured && runtime.adapterId === selectedAdapterId && Boolean(runtime.sessionId) && ["ready", "completed"].includes(runtime.status))}
              taskAgentName={selectedAdapter?.displayName ?? "default agent"}
              runActions={{
                usageVersion: usageRefreshVersion,
                onSession: (item) => void openHistorySession({
                  id: item.sessionId, nodeId: item.nodeId, nodeTitle: item.agentName, adapterId: item.adapterId,
                  cwd: item.cwd, status: item.status, startedAt: item.startedAt,
                }),
                onRerun: rerunFailedTask,
              }}
              previewContext={project && {
                projectId: project.id,
                adapterId: selectedAdapterId,
                adapters: Object.fromEntries(adapters.map((adapter) => [adapter.id, {
                  name: adapter.displayName, ready: isAdapterReady(adapter, adapterArgsById[adapter.id] ?? []),
                }])),
              }}
              onUpdate={updateOpsTask}
              onDelete={deleteOpsTask}
              onArchiveDone={archiveDoneOpsTasks}
              onRestoreArchived={restoreArchivedOpsTasks}
              onStartAgent={startAgentForOpsTask}
              onSaveBot={openSaveOneOff}
              savedBotAvatarSeeds={bots.map((bot) => bot.avatarSeed)}
              autonomousPickup={autonomousPickup}
              autonomousConcurrency={autonomousConcurrency}
              onAutonomousPickupChange={updateAutonomousPickup}
              onAutonomousConcurrencyChange={updateAutonomousConcurrency}
              onRemoveTaskLane={(card) => void removeOpsTaskLane(card)}
              projectIsRepo={git?.isRepo}
              onReturnToReady={(card) => changeOps((current) => applyOpsOrchestration(current, card.id, "release"))}
              onBulkReturnToReady={(cards) => changeOps((current) => cards.reduce((next, card) => applyOpsOrchestration(next, card.id, "release"), current))}
              onPreviewAction={previewOpsAction}
              onExecuteAction={executeOpsAction}
              onRequestDecomposition={requestOpsDecomposition}
              onPreviewDecomposition={previewOpsDecomposition}
              onCommitDecomposition={commitOpsDecomposition}
              onDependencies={updateOpsDependencies}
              onReview={inspectOpsTask}
              onDocument={updateOpsDocument}
              onGenerate={generateOpsDocument}
              onCreateTasks={createDocumentTasks}
              onCreateDocument={createProjectDocument}
              onNormalizeKanban={normalizeKanban}
              onMigrateLegacy={migrateLegacyOps}
              onGenerateWithAgent={(kind) => void generateProjectDocumentWithAgent(kind)}
              onBootstrapPlan={bootstrapProjectPlan}
              onReloadDocuments={reloadProjectDocuments}
              onOverwriteDocuments={overwriteProjectDocuments}
              documents={projectDocuments}
              documentConflict={Boolean(documentConflict)}
              documentSaveStatus={documentSaveStatus}
              onOpenRuntime={openRuntime}
              onQueryRuntime={(runtime) => void queryAgentStatus(runtime)}
              onResumeRuntime={(runtime) => void resumeAgent(runtime)}
              onRespondRuntime={respondToAgent}
              onCancelRuntime={cancelAgentTurn}
              onQueueSteering={queueOpsSteering}
              onCancelSteering={cancelOpsSteering}
              onOpenActivity={(event) => void openActivity(event)}
              onOpenHistory={() => { setHistoryPage("activity"); selectUtilityPanel("history"); }}
              onAcknowledgeActivity={(event) => void acknowledgeActivity(event)}
              onOpenAgentSettings={() => { setSettingsPage("agents"); setSurface("settings"); }}
              showAgentRail={preferences.showAgentRail}
              agentRailCollapsed={teamRailCollapsed}
              onAgentRailCollapsed={setTeamRailCollapsed}
              agentRailWidth={teamRailWidth}
              onAgentRailWidth={setTeamRailWidth}
              floorRailWidth={project ? preferences.floorRailWidthByProject[project.id] ?? FLOOR_RAIL_DEFAULT_WIDTH : FLOOR_RAIL_DEFAULT_WIDTH}
              onFloorRailWidth={(floorRailWidth) => {
                if (!project) return;
                updatePreferences({
                  floorRailWidthByProject: {
                    ...preferencesRef.current.floorRailWidthByProject,
                    [project.id]: normalizeFloorRailWidth(floorRailWidth),
                  },
                });
              }}
              onStickerLensHost={setOpsStickerLensHost}
            /></Suspense>
          ))}
          {surface === "settings" && (
            <Suspense fallback={<div role="status">Loading settings…</div>}><SettingsSurface
              page={settingsPage}
              preferences={preferences}
              shortcuts={shortcuts}
              adapters={adapters}
              agentProfiles={agentProfiles}
              agentAutonomyPolicy={agentAutonomyPolicy}
              agentControlAudit={agentControlAudit}
              adapterArgsById={adapterArgsById}
              selectedAdapterId={selectedAdapterId}
              busy={busy}
              coreVersion={coreStatus?.version ?? connection?.version}
              platform={coreStatus?.platform}
              appDataDir={connection?.appDataDir}
              adapterEnvironment={connection?.adapterEnvironment}
              adapterUpdateStatus={adapterUpdateStatus}
              diagnosticsReport={(recentErrors) => createDiagnosticsReport({
                recentErrors,
                version: coreStatus?.version ?? connection?.version,
                platform: coreStatus?.platform,
                appDataDir: connection?.appDataDir,
                adapters,
                runtimes: Object.values(runtimes),
                startupRecovery: coreStatus?.startupRecovery,
                adapterEnvironment: connection?.adapterEnvironment,
              })}
              systemUsesLight={systemUsesLight}
              onBack={() => setSurface(previousSurfaceRef.current)}
              onPage={setSettingsPage}
              onPreferences={updatePreferences}
              onShortcuts={updateShortcuts}
              onResetAll={resetAllPreferences}
              resettingPreferences={resettingPreferences}
              preferencesStatus={preferencesStatus}
              onAdapter={selectAgentAdapter}
              onAgentProfile={updateAgentProfile}
              onAgentAutonomyPolicy={updateAgentAutonomyPolicy}
              autonomyReviewPending={autonomyReviewPending}
              onAgentAutonomyReview={resolveAgentAutonomyReview}
              onRefreshAgentControlAudit={() => void refreshAgentControlAudit()}
              onRescan={() => void rescanAdapters()}
              onVerify={() => void verifyAdapter()}
              onVerifyAll={() => void verifyAllAdapters()}
              onUpdateAll={() => void updateAllAdapters()}
              onExportBackup={(path) => callCore("state_backup_export", { path }).then(() => undefined)}
              repairCommand={adapterRepairCommand(
                adapters.find((adapter) => adapter.id === selectedAdapterId),
                agentProfiles.find((profile) => profile.adapterId === selectedAdapterId),
              )}
              onRepair={() => repairAdapter()}
              updater={updater}
              onInstallUpdate={() => void installReadyUpdate()}
            /></Suspense>
          )}
          </ErrorBoundary>
        </section>
        <Suspense fallback={null}><UtilityPanelSurface
          open={utilityPanelOpen}
          compact={compactWindow}
          tab={preferences.utilityPanelTab}
          historyPage={historyPage}
          width={preferences.utilityPanelWidth}
          runtimes={Object.values(runtimes)}
          attention={attentionItems}
          activity={activity}
          sessions={sessions}
          sessionSearchResults={sessionSearchResults}
          sessionSearchBusy={sessionSearchBusy}
          git={git}
          diff={gitDiff}
          opsState={opsState}
          onOpenChange={setUtilityPanelOpen}
          onTab={(tab) => selectUtilityPanel(tab)}
          onHistoryPage={setHistoryPage}
          onWidth={(utilityPanelWidth) => updatePreferences({ utilityPanelWidth })}
          onOpenAttention={(item) => void openAttention(item)}
          onOpenActivity={(item) => void openActivity(item)}
          onOpenSession={(item) => void openHistorySession(item)}
          onSearchSessions={(query) => void searchSessionHistory(query)}
          onQueryRuntime={(runtime) => void queryAgentStatus(runtime)}
          onResumeRuntime={(runtime) => void resumeAgent(runtime)}
          onReviewTranscript={(runtime) => void reviewTranscript(runtime)}
          onRespondRuntime={respondToAgent}
          onAcknowledgeAttention={(item) => {
            void Promise.all(item.activityIds.flatMap((eventId) => {
              const event = activity.find((candidate) => candidate.id === eventId);
              return event ? [acknowledgeActivity(event)] : [];
            }));
          }}
          onAcknowledgeAll={() => void acknowledgeAllActivity().catch((cause) => setError(message(cause)))}
          onRefreshGit={() => void refreshProjectWorktrees().catch((cause) => setError(message(cause)))}
          onOpenTaskLane={openOpsCard}
          onResolveTaskLane={(card) => void queueOpsTaskLaneCleanup(card, card.taskLane?.cleanup?.action ?? "remove").catch((cause) => setError(`Could not queue cleanup: ${message(cause)}`))}
          onClearActivity={() => void clearActivityHistory().catch((cause) => setError(message(cause)))}
          onClearTranscripts={() => void clearSessionTranscripts().catch((cause) => setError(message(cause)))}
        /></Suspense>
      </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="min-w-56">
        {surface === "home" && <>
          <ContextMenuItem onSelect={() => void pickProject()}><Folder />Open folder…</ContextMenuItem>
          <ContextMenuItem onSelect={() => showSurface("settings")}><MonitorCog />Settings</ContextMenuItem>
        </>}
        {surface === "terminal" && <>
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => setAgentCreatorOpen(true)}><MonitorCog />New agent…</ContextMenuItem>
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => void spawnShell()}><Terminal />New shell<ContextMenuShortcut>{formatShortcut(shortcuts["pane.shell"])}</ContextMenuShortcut></ContextMenuItem>
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => void spawnShell("columns")}><Terminal />Shell split right<ContextMenuShortcut>{formatShortcut(shortcuts["pane.splitRight"])}</ContextMenuShortcut></ContextMenuItem>
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => void spawnShell("rows")}><Terminal />Shell split down<ContextMenuShortcut>{formatShortcut(shortcuts["pane.splitDown"])}</ContextMenuShortcut></ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => void spawnDataPane("markdown_note")}>Note</ContextMenuItem>
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => void spawnDataPane("task_checklist")}>Checklist</ContextMenuItem>
          <ContextMenuItem disabled={busy || !canvas} onSelect={() => void spawnDataPane("browser_preview")}>Browser Preview</ContextMenuItem>
          <ContextMenuItem disabled={busy || !layout} onSelect={enableSmartLayout}>{layoutMode === "auto" ? <CheckIcon /> : <LayoutDashboard />}Smart arrange<ContextMenuShortcut>{formatShortcut(shortcuts["pane.equalize"])}</ContextMenuShortcut></ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem disabled={busy || !project} onSelect={() => void createCanvas()}><Plus />New canvas</ContextMenuItem>
        </>}
        {surface === "ops" && <>
          <ContextMenuItem onSelect={() => showSurface("terminal")}><Terminal />Open Work</ContextMenuItem>
          <ContextMenuItem onSelect={() => showSurface("home")}><LayoutDashboard />Home</ContextMenuItem>
          <ContextMenuItem onSelect={() => showSurface("settings")}><MonitorCog />Settings</ContextMenuItem>
        </>}
        {surface === "settings" && <>
          <ContextMenuItem onSelect={() => showSurface(previousSurfaceRef.current)}><ChevronRight className="rotate-180" />Back to workspace</ContextMenuItem>
          <ContextMenuItem onSelect={() => showSurface("home")}><LayoutDashboard />Home</ContextMenuItem>
        </>}
        <DevToolsContextItem />
      </ContextMenuContent>
      </ContextMenu>
      <CommandPalette
        open={commandPaletteOpen}
        items={commandPaletteItems}
        shortcut={formatShortcut(shortcuts["app.commandPalette"], coreStatus?.platform === "macos" ? "MacIntel" : "Win32")}
        onOpenChange={setCommandPaletteOpen}
      />
      <Suspense fallback={null}><TranscriptDrawerSurface
        transcript={historyTranscript}
        onLoadPage={(direction) => void loadHistoryPage(direction)}
        onClose={() => setHistoryTranscript(undefined)}
      /></Suspense>
      <Suspense fallback={null}><ReviewDrawerSurface
        key={reviewCard?.id}
        reviewCard={reviewCard}
        reviewEvidenceReady={reviewEvidenceReady}
        reviewEvidenceMessage={reviewEvidenceMessage}
        evidence={reviewEvidence}
        onClose={() => {
          setReviewCard(undefined);
          setReviewEvidence(undefined);
        }}
        projectPath={project?.path}
        onRunVerification={runVerification}
        onCancelVerification={stopVerification}
        onViewVerificationOutput={async (card) => {
          const run = card.verificationRun;
          if (!run) return;
          const transcript = await loadHistoryTranscript({
            id: run.sessionId, nodeId: `ops-verification-${card.id}`, nodeTitle: `Verify · ${card.title}`,
            cwd: run.cwd, adapterId: "generic-shell", startedAt: run.startedAt, status: run.status,
          });
          setHistoryTranscript(transcript);
        }}
        onReviewAction={reviewOpsTask}
        onRequestChanges={requestReviewChanges}
      /></Suspense>
      {specialistDialog && <Suspense fallback={null}>
        <SpecialistProposalDialog
          request={specialistDialog}
          project={project}
          adapters={adapters}
          onDismiss={dismissSpecialistDialog}
          onReadiness={specialistReadiness}
          onVerify={verifySpecialist}
          onAction={handleSpecialistAction}
        />
      </Suspense>}
      <AlertDialog open={Boolean(pendingDocumentWrite)} onOpenChange={(open) => !open && setPendingDocumentWrite(undefined)}>
        {pendingDocumentWrite && <Suspense fallback={null}><ProjectDocumentReviewDialog
          key={pendingDocumentWrite.preview.previewId}
          pending={pendingDocumentWrite}
          onApprove={() => void commitPendingDocumentWrite()}
        /></Suspense>}
      </AlertDialog>
      <AlertDialog open={Boolean(confirmation)} onOpenChange={(open) => !open && completeConfirmation(false)}>
        <AlertDialogContent className="wj-dialog">
          <AlertDialogHeader><AlertDialogTitle>{confirmation?.title}</AlertDialogTitle><AlertDialogDescription className="whitespace-pre-line">{confirmation?.message}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel onClick={() => completeConfirmation(false)}>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => completeConfirmation(true)}>{confirmation?.confirmLabel ?? "Confirm"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {customizeProject && <Suspense fallback={null}><ProjectIdentitySheet project={customizeProject} onOpenChange={(open) => !open && setCustomizeProject(undefined)} onSave={saveProjectIdentity} /></Suspense>}
      <AlertDialog open={Boolean(removeProject)} onOpenChange={(open) => !open && setRemoveProject(undefined)}>
        <AlertDialogContent className="wj-dialog wj-dialog-medium">
          <AlertDialogHeader><AlertDialogTitle>Remove {removeProject?.name} from wheeljack?</AlertDialogTitle><AlertDialogDescription>{removeProjectHasActiveSessions
            ? `${removeProject?.path ?? "This project"} has active sessions. Stop them before removing this project from wheeljack.`
            : "Remove it from wheeljack while keeping the project folder and its saved state on disk."}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={removeProjectHasActiveSessions} onClick={() => void removeSelectedProject()}>Remove from wheeljack</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    {updater.pendingRelease && (
      <Suspense fallback={null}>
        <UpdateReleaseNotesSheet
          open={startupReady && !onboardingVisible}
          release={updater.pendingRelease}
          onDismiss={updater.dismissInstalledRelease}
        />
      </Suspense>
    )}
    </Toast.Provider>
    </>
  );
}

function formatMs(value: number | undefined): ReactNode {
  return value === undefined ? "—" : `${value.toFixed(1)}ms`;
}
