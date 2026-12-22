import { Activity, AI, Article, Bell, Book, Briefcase, Building, Checklist, ChevronRight, CircleDot, Cloud, FileCode2, Flag, Folder, GitBranch, GitHub, Globe, History, Home, Inbox, Inventory, Key, Layers, LayoutDashboard, LibraryBooks, Lightning, Link, Map as MapIcon, Maximize2, Memory, Minus, MonitorCog, Monitor, MoreHorizontal, PanelLeftClose, PanelLeftOpen, Pin, Plus, RefreshCw, Search, Server, Spark, Settings, Star, Swatch, Target, Terminal, Trash2, X } from "./SargamIcon";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { invoke } from "@tauri-apps/api/core";
import { Badge } from "./components/ui/badge";
import { Button } from "./components/ui/button";
import { Card, CardContent } from "./components/ui/card";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "./components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "./components/ui/dropdown-menu";
import { ScrollArea } from "./components/ui/scroll-area";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "./components/ui/tooltip";
import { AgentAvatar } from "./AgentAvatar";
import { RunStateBadge } from "./RunStateBadge";
import { sessionBelongsToProject } from "./projectSessions";
import { resolveAgentLabel } from "./agentIdentity";
import { DotMatrixLoader } from "./DotMatrixLoader";
import { opsCardParticipantIds } from "./opsPresence";
import { isLiveSessionStatus, isTerminalSessionStatus } from "./agentRuntime";
import { type AttentionItem } from "./attention";

import type { UpdateController } from "./updater";
import type { ActivityEvent, BotProfile, GitStatus, OpsCard, OpsOrchestrationAction, PaneRuntime, Project, RoutePreview, Session, UiPreferences, UtilityPanelTab } from "./types";

export type ShellSurface = "home" | "bots" | "usage" | "terminal" | "ops" | "settings";
type ProjectSurface = Extract<ShellSurface, "terminal" | "ops">;
export type OpsPage = "floor" | "board" | "spec";
export type SettingsPage = "appearance" | "workspace" | "shortcuts" | "agents" | "application";

export function DevToolsContextItem() {
  if (!import.meta.env.DEV) return null;
  return <><ContextMenuSeparator /><ContextMenuItem onSelect={() => void invoke("open_devtools").catch((cause) => console.error("Could not open DevTools.", cause))}><MonitorCog />Open DevTools</ContextMenuItem></>;
}

export const settingsPageDetails: Record<SettingsPage, { title: string; description: string }> = {
  appearance: { title: "Appearance", description: "Choose themes, typography, and terminal colors." },
  workspace: { title: "Workspace", description: "Control visible workspace elements and layout density." },
  shortcuts: { title: "Shortcuts", description: "Customize app commands without stealing ordinary terminal input." },
  agents: { title: "Agents", description: "Configure installed coding agents and their launch defaults." },
  application: { title: "Application", description: "Inspect this build, local storage, and preference recovery." },
};

export const reviewPolicyLabels = {
  agent: "Automatic reconciliation",
  human: "Require human acceptance",
  either: "Automatic or human",
} as const;

export interface PendingOpsAction {
  card: OpsCard;
  action: OpsOrchestrationAction;
  targetColumnId?: string;
  agentId?: string;
  preview?: RoutePreview;
  busy?: boolean;
  error?: string;
}

export function formatOpsElapsed(startedAt: string | undefined, stoppedAt: string | undefined, now: number): string | undefined {
  if (!startedAt) return undefined;
  const start = Date.parse(startedAt);
  const end = stoppedAt ? Date.parse(stoppedAt) : now;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  const seconds = Math.floor((end - start) / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ${minutes % 60}m` : `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

export function formatOpsRelative(value: string | undefined, now: number): string | undefined {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return undefined;
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

export function humanizeFloorAttentionDetail(value: string): string {
  const detail = value.trim();
  if (!detail.startsWith("[")) return detail;
  try {
    const paths = JSON.parse(detail);
    if (!Array.isArray(paths) || !paths.length || paths.some((path) => typeof path !== "string")) return detail;
    const compact = paths.slice(0, 2).map((path) => {
      const parts = path.split(/[\\/]/).filter(Boolean);
      const suffix = parts.slice(-2).join("\\");
      return parts.length > 2 ? `…\\${suffix}` : path;
    });
    return `Access to ${paths.length} ${paths.length === 1 ? "path" : "paths"} · ${compact.join(", ")}${paths.length > compact.length ? ` +${paths.length - compact.length}` : ""}`;
  } catch {
    return detail;
  }
}

export function opsCanReturnDirectlyToReady(card: OpsCard, runtimes: PaneRuntime[]): boolean {
  return !opsCardParticipantIds(card, runtimes).some((id) => {
    const runtime = runtimes.find((candidate) => candidate.nodeId === id);
    return Boolean(runtime && !isTerminalSessionStatus(runtime.status));
  });
}

export function opsActionTitle(action: OpsOrchestrationAction, _card: OpsCard): string {
  if (action === "assign") return "Start task agent";
  if (action === "transfer") return "Transfer ownership";
  if (action === "resume") return "Resume work";
  if (action === "review") return "Inspect evidence";
  if (action === "pause") return "Request pause";
  if (action === "release") return "Return to Ready";
  if (action === "approve") return "Approve verification";
  return "Complete with override";
}

export function taskWorkspaceLabel(card: OpsCard, projectIsRepo?: boolean): string {
  if (card.taskLane?.closedAt) return "Lane removed";
  if (card.taskLane) return "Task worktree";
  if (!card.assigneeIds.length) return "No workspace yet";
  return projectIsRepo === false ? "Shared checkout (non-Git project)" : "Shared checkout";
}

const windowIconButton = "h-9 w-11 rounded-none text-muted-foreground hover:bg-muted hover:text-foreground";

export const projectIconOptions = [
  { value: "folder", label: "Folder", Icon: Folder },
  { value: "code", label: "Code", Icon: FileCode2 },
  { value: "terminal", label: "Terminal", Icon: Terminal },
  { value: "book", label: "Book", Icon: Book },
  { value: "briefcase", label: "Briefcase", Icon: Briefcase },
  { value: "cloud", label: "Cloud", Icon: Cloud },
  { value: "server", label: "Server", Icon: Server },
  { value: "grid", label: "Grid", Icon: LayoutDashboard },
  { value: "ai", label: "AI", Icon: AI },
  { value: "building", label: "Building", Icon: Building },
  { value: "globe", label: "Globe", Icon: Globe },
  { value: "layers", label: "Layers", Icon: Layers },
  { value: "library", label: "Library", Icon: LibraryBooks },
  { value: "map", label: "Map", Icon: MapIcon },
  { value: "memory", label: "Memory", Icon: Memory },
  { value: "monitor", label: "Monitor", Icon: Monitor },
  { value: "flag", label: "Flag", Icon: Flag },
  { value: "inventory", label: "Inventory", Icon: Inventory },
  { value: "spark", label: "Spark", Icon: Spark },
  { value: "star", label: "Star", Icon: Star },
  { value: "activity", label: "Activity", Icon: Activity },
  { value: "article", label: "Article", Icon: Article },
  { value: "checklist", label: "Checklist", Icon: Checklist },
  { value: "key", label: "Key", Icon: Key },
  { value: "lightning", label: "Lightning", Icon: Lightning },
  { value: "link", label: "Link", Icon: Link },
  { value: "pin", label: "Pin", Icon: Pin },
  { value: "target", label: "Target", Icon: Target },
] as const;

export function ProjectGlyph({ icon, color, className = "" }: { icon: string; color: string; className?: string }) {
  const Glyph = projectIconOptions.find((option) => option.value === icon)?.Icon ?? Folder;
  return <Glyph className={className} style={{ color }} />;
}

export function opsCardDisplayStatus(lane: string, runtimeStatuses: string[], verificationStatus?: string, paused?: boolean): string {
  if (paused) return "paused";
  const attention = runtimeStatuses.find((status) => ["needs_input", "review", "blocked", "failed", "disconnected"].includes(status));
  if (attention) return attention;
  const active = runtimeStatuses.find((status) => ["starting", "running", "in_progress", "canceling"].includes(status));
  if (active) return active;
  if (lane === "attention") return "attention";
  if (lane === "verifying" || verificationStatus === "running") return "verifying";
  if (lane === "done") return "completed";
  if (lane === "running") return "in_progress";
  return "ready";
}

const projectEmptyExitEvent = "wheeljack:project-empty-exit";
const projectEmptyExitDuration = 90;

export function projectEmptyTypewriterDelays(title: string): number[] {
  let elapsed = 14;
  return Array.from(title, (character) => {
    const delay = elapsed;
    elapsed += character === " " ? 16 : 9;
    return delay;
  });
}

export function ProjectEmptyState({ icon, title, description, children }: { icon: React.ReactNode; title: string; description: string; children?: React.ReactNode }) {
  const characters = useMemo(() => Array.from(title), [title]);
  const instantEntry = useRef(window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.documentElement.dataset.projectEmptyInstant === "true").current;
  const [typedCharacterCount, setTypedCharacterCount] = useState(0);
  const typedCharacterCountRef = useRef(0);
  const typewriterTimersRef = useRef<number[]>([]);
  const typewriterDelays = useMemo(() => projectEmptyTypewriterDelays(title), [title]);
  const titleFinish = (typewriterDelays.at(-1) ?? 0) + 16;
  const detailDelay = typewriterDelays[Math.max(0, Math.ceil(characters.length * .85) - 1)] ?? 0;
  useLayoutEffect(() => {
    if (instantEntry || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      typedCharacterCountRef.current = characters.length;
      setTypedCharacterCount(characters.length);
      return;
    }
    typedCharacterCountRef.current = 0;
    setTypedCharacterCount(0);
    typewriterTimersRef.current = typewriterDelays.map((delay, index) => window.setTimeout(() => {
      typedCharacterCountRef.current = index + 1;
      setTypedCharacterCount(index + 1);
    }, delay));
    return () => typewriterTimersRef.current.forEach(window.clearTimeout);
  }, [characters.length, instantEntry, title, typewriterDelays]);
  useEffect(() => {
    const exit = () => {
      typewriterTimersRef.current.forEach(window.clearTimeout);
      const characterCount = typedCharacterCountRef.current;
      typewriterTimersRef.current = Array.from({ length: characterCount }, (_, index) => window.setTimeout(() => {
        const nextCount = characterCount - index - 1;
        typedCharacterCountRef.current = nextCount;
        setTypedCharacterCount(nextCount);
      }, (index + 1) * 75 / characterCount));
    };
    window.addEventListener(projectEmptyExitEvent, exit);
    return () => {
      window.removeEventListener(projectEmptyExitEvent, exit);
      typewriterTimersRef.current.forEach(window.clearTimeout);
    };
  }, []);
  return (
    <div className="wj-project-empty" data-instant={instantEntry || undefined} style={{ "--wj-empty-title-finish": `${titleFinish}ms`, "--wj-empty-detail-delay": `${detailDelay}ms`, "--wj-empty-actions-delay": `${titleFinish + 30}ms` } as React.CSSProperties}>
      <span className="wj-project-empty-icon">{icon}</span>
      <h2 aria-label={title}><span aria-hidden="true" className="wj-empty-type-reserve">{title}</span><span aria-hidden="true" className="wj-empty-type-text">{characters.slice(0, typedCharacterCount).join("")}<span className="wj-empty-type-caret" /></span></h2>
      <p>{description}</p>
      {children && <div className="wj-empty-actions">{children}</div>}
    </div>
  );
}

export function ProjectModeSwitch({ surface, onSurface, page, onPage }: { surface: ProjectSurface; onSurface: (surface: ProjectSurface) => void; page?: OpsPage; onPage?: (page: OpsPage) => void }) {
  const navigationTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => {
    if (navigationTimerRef.current) window.clearTimeout(navigationTimerRef.current);
    delete document.documentElement.dataset.projectEmptyExiting;
    delete document.documentElement.dataset.projectEmptyInstant;
  }, []);
  const navigate = (nextSurface: ProjectSurface, animate: boolean) => {
    if (nextSurface === surface || navigationTimerRef.current) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (animate && nextSurface === "terminal" && surface === "ops" && !reducedMotion) {
      document.documentElement.dataset.planCollapsing = "true";
      window.setTimeout(() => delete document.documentElement.dataset.planCollapsing, 180);
    }
    if (!animate || reducedMotion) {
      if (!animate) document.documentElement.dataset.projectEmptyInstant = "true";
      onSurface(nextSurface);
      if (!animate) window.requestAnimationFrame(() => delete document.documentElement.dataset.projectEmptyInstant);
      return;
    }
    if (!document.querySelector(".wj-project-empty")) {
      onSurface(nextSurface);
      return;
    }
    document.documentElement.dataset.projectEmptyExiting = "true";
    window.dispatchEvent(new Event(projectEmptyExitEvent));
    navigationTimerRef.current = window.setTimeout(() => {
      navigationTimerRef.current = undefined;
      delete document.documentElement.dataset.projectEmptyExiting;
      onSurface(nextSurface);
    }, projectEmptyExitDuration);
  };
  return (
    <div className="wj-project-mode-dock">
      <div className="wj-project-mode" role="group" aria-label="Project mode">
        <Button className="wj-mode-trigger" variant="ghost" size="sm" data-active={surface === "terminal" || undefined} aria-pressed={surface === "terminal"} onClick={(event) => navigate("terminal", event.detail > 0)}><Terminal /><span className="wj-mode-label">Work</span></Button>
        <div className="wj-project-plan-slot" data-expanded={surface === "ops" || undefined}>
          {surface === "ops" && page && onPage
            ? <Tabs className="wj-project-plan-sections" value={page} onValueChange={(value) => onPage(value as OpsPage)}><TabsList aria-label="Project views" data-page={page}><TabsTrigger value="floor"><span className="wj-mode-label">Run</span></TabsTrigger><TabsTrigger value="board"><span className="wj-mode-label">Plan</span></TabsTrigger><TabsTrigger value="spec"><span className="wj-mode-label">Spec</span></TabsTrigger></TabsList></Tabs>
            : <Button className="wj-mode-trigger wj-plan-mode-trigger" variant="ghost" size="sm" aria-pressed={false} onClick={(event) => navigate("ops", event.detail > 0)}><LayoutDashboard /><span className="wj-mode-label">Plan</span></Button>}
        </div>
      </div>
    </div>
  );
}

export function TitleBar({
  onboarding,
  surface,
  project,
  settingsPage,
  inboxCount,
  utilityPanelOpen,
  utilityPanelTab,
  opsPage,
  onSurface,
  onOpsPage,
  onUtilityPanel,
  updater,
  onUpdate,
}: {
  onboarding: boolean;
  surface: ShellSurface;
  project?: Project;
  settingsPage: SettingsPage;
  inboxCount: number;
  utilityPanelOpen: boolean;
  utilityPanelTab: UtilityPanelTab;
  opsPage: OpsPage;
  onSurface: (surface: ProjectSurface) => void;
  onOpsPage: (page: OpsPage) => void;
  onUtilityPanel: (tab: UtilityPanelTab) => void;
  updater: UpdateController;
  onUpdate: () => void;
}) {
  const title =
    surface === "home"
      ? "Home"
      : surface === "bots"
        ? "Bots"
      : surface === "usage"
        ? "API Usage"
      : surface === "settings"
        ? `Settings  /  ${settingsPageDetails[settingsPage].title}`
        : project?.name ?? "wheeljack";
  const updateActionVisible = ["available", "downloading", "ready", "installing"].includes(updater.status);
  const updateLabel = updater.status === "ready"
    ? `Restart to install wheeljack ${updater.update?.version ?? "update"}`
    : updater.status === "available"
      ? `wheeljack ${updater.update?.version ?? "update"} is available`
      : updater.status === "installing"
        ? "Installing wheeljack update"
        : "Downloading wheeljack update";
  const projectSurface = surface === "terminal" || surface === "ops" ? surface : undefined;
  return (
    <header className="wj-titlebar" data-onboarding={onboarding || undefined}>
      <div className="wj-title-brand" data-tauri-drag-region>
        <img className="wj-brand-lockup" src="/wheeljack-lockup.svg" alt="wheeljack" draggable={false} />
        <img className="wj-brand-icon" src="/favicon.svg" alt="" draggable={false} />
      </div>
      <div className="wj-title-workspace">
        <div className="wj-title-context" data-tauri-drag-region>
          {!onboarding && project && projectSurface && <ProjectGlyph className="wj-title-project-icon" icon={project.icon} color={project.iconColor} />}
          {!onboarding && <span className="wj-title-name">{title}</span>}
          {!onboarding && project && projectSurface && project.branch !== "none" && <span className="wj-title-branch" aria-label={`Git branch ${project.branch}`} title={`Git branch: ${project.branch}`}>{project.githubRemote ? <GitHub /> : <GitBranch />}{project.branch}</span>}
        </div>
        {!onboarding && project && projectSurface && <nav className="wj-title-navigation" aria-label="Project navigation"><ProjectModeSwitch surface={projectSurface} onSurface={onSurface} page={opsPage} onPage={onOpsPage} /></nav>}
      </div>
      <div className="wj-title-actions">
        <div className="wj-title-utilities">
          {updateActionVisible && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  aria-label={updateLabel}
                  data-updater-status={updater.status}
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 rounded-none border-0 text-primary"
                  disabled={updater.status === "downloading" || updater.status === "installing"}
                  onClick={onUpdate}
                >
                  {updater.status === "downloading" || updater.status === "installing"
                    ? <DotMatrixLoader size={18} />
                    : updater.status === "available"
                      ? <Cloud />
                      : <RefreshCw />}
                </Button>
              </TooltipTrigger>
              <TooltipContent>{updateLabel}</TooltipContent>
            </Tooltip>
          )}
          {!onboarding && <><TitleAction label="Inbox" ariaLabel={`Inbox, ${inboxCount} ${inboxCount === 1 ? "item" : "items"} need attention`} pressed={utilityPanelOpen && utilityPanelTab === "inbox"} onClick={() => onUtilityPanel("inbox")}>
            <span className="relative inline-flex items-center justify-center">
              <Bell />
              {inboxCount > 0 && <Badge className="wj-count-badge">{inboxCount}</Badge>}
            </span>
          </TitleAction>
          <TitleAction label="Git" pressed={utilityPanelOpen && utilityPanelTab === "git"} onClick={() => onUtilityPanel("git")}><GitBranch /></TitleAction>
          <TitleAction label="History" pressed={utilityPanelOpen && utilityPanelTab === "history"} onClick={() => onUtilityPanel("history")}><History /></TitleAction></>}
        </div>
        <div className="wj-window-actions">
          <Button aria-label="Minimize window" variant="ghost" className={windowIconButton} onClick={() => void getCurrentWindow().minimize()}><Minus /></Button>
          <Button aria-label="Maximize or restore window" variant="ghost" className={windowIconButton} onClick={() => void getCurrentWindow().toggleMaximize()}><Maximize2 className="size-3" /></Button>
          <Button aria-label="Close window" variant="ghost" className={`${windowIconButton} hover:bg-destructive hover:text-white`} onClick={() => void getCurrentWindow().close()}><X /></Button>
        </div>
      </div>
    </header>
  );
}

function TitleAction({ label, ariaLabel = label, pressed, onClick, children }: { label: string; ariaLabel?: string; pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button aria-label={ariaLabel} aria-pressed={pressed} aria-controls="utility-panel" variant="ghost" size="icon" className="h-9 w-9 rounded-none border-0 bg-clip-border text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground" onClick={onClick}>{children}</Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function ProjectMenuItems({
  context,
  project,
  disabled,
  onProject,
  onCustomize,
  onRelink,
  onRemove,
}: {
  context?: boolean;
  project: Project;
  disabled?: boolean;
  onProject: (project: Project, surface: ShellSurface) => void;
  onCustomize: (project: Project) => void;
  onRelink: (project: Project) => void;
  onRemove: (project: Project) => void;
}) {
  const Item = context ? ContextMenuItem : DropdownMenuItem;
  const Separator = context ? ContextMenuSeparator : DropdownMenuSeparator;
  return (
    <>
      {project.pathExists === false
        ? <Item disabled={disabled} onSelect={() => onRelink(project)}><Folder />Relink folder…</Item>
        : <>
          <Item disabled={disabled} onSelect={() => onProject(project, "terminal")}><Terminal />Open Work</Item>
          <Item disabled={disabled} onSelect={() => onProject(project, "ops")}><LayoutDashboard />Open Plan</Item>
        </>}
      <Item disabled={disabled} onSelect={() => onCustomize(project)}><Swatch />Project settings…</Item>
      <Separator />
      <Item disabled={disabled} variant="destructive" onSelect={() => onRemove(project)}><Trash2 />Remove from wheeljack…</Item>
      {context && <DevToolsContextItem />}
    </>
  );
}

export function ProjectSidebar({
  collapsed,
  width,
  projects,
  project,
  surface,
  sessions,
  loading,
  loadingProjectId,
  onCollapsed,
  onWidth,
  onSurface,
  onProject,
  onOpen,
  onCustomize,
  onRelink,
  onRemove,
}: {
  collapsed: boolean;
  width: number;
  projects: Project[];
  project?: Project;
  surface: ShellSurface;
  sessions: Session[];
  loading: boolean;
  loadingProjectId?: string;
  onCollapsed?: (collapsed: boolean) => void;
  onWidth: (width: number) => void;
  onSurface: (surface: ShellSurface) => void;
  onProject: (project: Project, surface: ShellSurface) => void;
  onOpen: () => void;
  onCustomize: (project: Project) => void;
  onRelink: (project: Project) => void;
  onRemove: (project: Project) => void;
}) {
  return (
    <aside className="wj-sidebar">
      <ScrollArea className="min-h-0 flex-1">
        <nav aria-label="Project navigation" className="wj-sidebar-nav">
          <SidebarButton collapsed={collapsed} active={surface === "home"} label="Home" icon={<Home />} onClick={() => onSurface("home")} />
          <SidebarButton collapsed={collapsed} active={surface === "bots"} label="Bots" icon={<Briefcase />} onClick={() => onSurface("bots")} />
          <SidebarButton collapsed={collapsed} active={surface === "usage"} label="Usage" icon={<Activity />} onClick={() => onSurface("usage")} />
          {collapsed
            ? <SidebarButton collapsed label={loading ? "Loading projects" : "Open folder"} icon={loading ? <DotMatrixLoader variant="boot" size={16} /> : <Plus />} disabled={loading} loading={loading} onClick={onOpen} />
            : (
              <div className="wj-section-label wj-sidebar-label">
                <span>Projects</span>
                {loading && !loadingProjectId
                  ? <DotMatrixLoader variant="boot" size={16} label="Loading projects" />
                  : <Tooltip>
                    <TooltipTrigger asChild><Button aria-label="Open folder" variant="ghost" size="icon-xs" disabled={loading} onClick={onOpen}><Plus /></Button></TooltipTrigger>
                    <TooltipContent>Open folder</TooltipContent>
                  </Tooltip>}
              </div>
            )}
          {projects.map((item) => {
            const live = sessions.filter((session) => sessionBelongsToProject(session, item) && isLiveSessionStatus(session.status)).length;
            const selected = item.id === project?.id;
            const active = selected && (surface === "terminal" || surface === "ops");
            const itemLoading = item.id === loadingProjectId;
            return (
              <ContextMenu key={item.id}>
                <ContextMenuTrigger asChild>
                  <div className={`wj-sidebar-project${active ? " selected" : ""}`} data-disabled={loading || undefined} data-loading={itemLoading || undefined}>
                    <SidebarButton
                      collapsed={collapsed}
                      active={active}
                      label={item.name}
                      icon={itemLoading ? <DotMatrixLoader size={14} /> : <ProjectGlyph icon={item.icon} color={item.iconColor} />}
                      badge={item.pathExists === false ? undefined : live || undefined}
                      detail={itemLoading ? "Loading…" : item.pathExists === false ? "Folder missing" : selected && item.branch !== "none" ? item.branch : undefined}
                      disabled={loading}
                      loading={itemLoading}
                      onClick={() => item.pathExists === false ? onRelink(item) : onProject(item, "terminal")}
                    />
                  </div>
                </ContextMenuTrigger>
                <ContextMenuContent><ProjectMenuItems context project={item} disabled={loading} onProject={onProject} onCustomize={onCustomize} onRelink={onRelink} onRemove={onRemove} /></ContextMenuContent>
              </ContextMenu>
            );
          })}
        </nav>
      </ScrollArea>
      <div className="wj-sidebar-footer">
        <div className="wj-sidebar-utilities">
          <SidebarButton collapsed={collapsed} active={surface === "settings"} label="Settings" icon={<Settings />} onClick={() => onSurface("settings")} />
          {onCollapsed && <SidebarButton collapsed={collapsed} label={collapsed ? "Expand" : "Collapse"} icon={collapsed ? <PanelLeftOpen /> : <PanelLeftClose />} onClick={() => onCollapsed(!collapsed)} />}
        </div>
      </div>
      {!collapsed && <div className="wj-sidebar-resizer" role="separator" tabIndex={0} aria-label="Resize sidebar" aria-orientation="vertical" aria-valuemin={176} aria-valuemax={320} aria-valuenow={width} onPointerDown={(event) => beginHorizontalResize(event, width, 176, 320, 1, onWidth, onCollapsed)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); if (event.key === "ArrowLeft" && width <= 176 && onCollapsed) onCollapsed(true); else onWidth(Math.min(320, Math.max(176, width + (event.key === "ArrowRight" ? 8 : -8)))); } }} />}
    </aside>
  );
}

function SidebarButton({
  collapsed,
  active,
  compact,
  label,
  detail,
  icon,
  badge,
  disabled,
  loading,
  onClick,
}: {
  collapsed: boolean;
  active?: boolean;
  compact?: boolean;
  label: string;
  detail?: string;
  icon: React.ReactNode;
  badge?: number;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  const button = (
    <button aria-label={label} aria-busy={loading || undefined} className={`wj-nav-item ${active ? "active" : ""} ${compact ? "compact" : ""}`} disabled={disabled} onClick={onClick} aria-current={active ? "page" : undefined}>
      <span className="wj-nav-icon">{icon}</span>
      {!collapsed && (
        <>
          <span className="min-w-0 flex-1 text-left">
            <strong>{label}</strong>
            {detail && <small>{detail}</small>}
          </span>
          {badge !== undefined && <Badge variant="secondary">{badge}</Badge>}
        </>
      )}
    </button>
  );
  if (!collapsed) return button;
  return <Tooltip><TooltipTrigger asChild>{button}</TooltipTrigger><TooltipContent side="right">{label}</TooltipContent></Tooltip>;
}

export function HomeSurface({
  projects,
  currentProject,
  sessions,
  activity,
  attention,
  loading,
  loadingProjectId,
  onOpen,
  onProject,
  onCustomize,
  onRelink,
  onSession,
  onRemove,
  onActivity,
  onAttention,
  onResearch,
  onBootstrapPlan,
  onTerminal,
  onInbox,
  showRecentActivity,
  showAgentRail,
  showProjectPaths,
  agentReady,
  onAgentSettings,
  bots,
  botActiveCount,
  onBots,
}: {
  projects: Project[];
  currentProject?: Project;
  sessions: Session[];
  activity: ActivityEvent[];
  attention: AttentionItem[];
  git?: GitStatus;
  loading: boolean;
  loadingProjectId?: string;
  onOpen: () => void;
  onProject: (project: Project, surface: ShellSurface) => void;
  onCustomize: (project: Project) => void;
  onRelink: (project: Project) => void;
  onSession: (session: Session) => void;
  onRemove: (project: Project) => void;
  onActivity: (item: ActivityEvent) => void;
  onAttention: (item: AttentionItem) => void;
  onResearch: () => void;
  onBootstrapPlan: () => void;
  onTerminal: () => void;
  onInbox: () => void;
  onGit: () => void;
  showRecentActivity: boolean;
  showAgentRail: boolean;
  showProjectPaths: boolean;
  agentReady: boolean;
  onAgentSettings: () => void;
  bots: BotProfile[];
  botActiveCount: number;
  onBots: () => void;
}) {
  const live = sessions.filter((session) => isLiveSessionStatus(session.status));
  if (!loading && projects.length === 0) {
    return (
      <main className="wj-page wj-home-page" aria-labelledby="home-first-run-heading">
        <h1 className="sr-only" id="home-first-run-heading">Open your first workspace</h1>
        <div className="wj-home-first-run">
          <Empty icon={<Folder />} title="Open your first workspace" detail="Choose a project folder. wheeljack will keep its Work sessions, agents, and Plan board together." action={<Button onClick={onOpen}><Folder />Open folder</Button>} />
        </div>
      </main>
    );
  }
  return (
    <main className="wj-page wj-home-page" aria-busy={loading} aria-labelledby="home-surface-heading">
      <div className="wj-home-overview">
        <section className="wj-page-heading">
          <div><h1 id="home-surface-heading">Workspace</h1><p>Projects, live agents, and the work waiting for your attention.</p></div>
          <Button variant="outline" onClick={onOpen}><Folder />Open folder</Button>
        </section>
        <section className="wj-metrics" aria-label="Workspace metrics">
          <Metric value={projects.length} label="Projects" />
          <Metric value={live.length} label="Live sessions" />
          <Metric value={attention.length} label="Inbox" accent onClick={onInbox} />
          <Metric value={projects.filter((item) => item.dirty).length} label="Dirty projects" />
        </section>
        {projects.length > 0 && !agentReady && (
          <Card className="mb-2" size="sm">
            <CardContent className="flex items-center justify-between gap-4 py-3">
              <div><strong className="text-sm">Agent setup needed</strong><p className="text-xs text-muted-foreground">Verify a coding agent before using workspace quick starts.</p></div>
              <Button size="sm" variant="outline" onClick={onAgentSettings}>Open agent settings</Button>
            </CardContent>
          </Card>
        )}
        <button type="button" className="wj-home-bots" onClick={onBots}>
          <span className="wj-home-bots-avatars">
            {bots.slice(0, 5).map((bot) => <AgentAvatar key={bot.id} id={bot.avatarSeed} label={bot.name} status="idle" />)}
            {bots.length === 0 && <span className="wj-home-bots-empty"><Briefcase /></span>}
          </span>
          <span><strong>Bots</strong><small>{bots.length ? `${bots.length} saved · ${botActiveCount} active` : "Create reusable specialist profiles"}</small></span>
          <ChevronRight />
        </button>
        {projects.length > 0 && <section className="wj-command-row" aria-label={currentProject ? `Quick starts for ${currentProject.name}` : "Open a project to use quick starts"}>
          <button className="wj-quick-launch" disabled={!agentReady || !currentProject || loading} onClick={onResearch}><Search /><span><strong>Research{currentProject ? ` ${currentProject.name}` : " a project"}</strong><small>Spawn a research lane and turn findings into scoped tasks.</small></span></button>
          <button className="wj-quick-launch" disabled={!agentReady || !currentProject || loading} onClick={onBootstrapPlan}><LayoutDashboard /><span><strong>Bootstrap plan{currentProject ? ` for ${currentProject.name}` : " for a project"}</strong><small>Analyze this project and propose PRD, TDD, and Kanban files together.</small></span></button>
        </section>}
      </div>
      <div className={`wj-home-grid ${showRecentActivity ? "" : "single"}`}>
        <section className="wj-home-panel">
          <SectionHeading title="Active projects" />
          <ScrollArea className="wj-home-scroll">
            <div className="wj-project-list">
              {projects.map((item) => {
                const projectLive = live.filter((session) => sessionBelongsToProject(session, item)).length;
                const itemLoading = item.id === loadingProjectId;
                return (
                  <ContextMenu key={item.id}>
                    <ContextMenuTrigger asChild>
                      <article className="wj-project-row" aria-busy={itemLoading || undefined} data-disabled={loading || undefined} data-loading={itemLoading || undefined}>
                    <span className="wj-project-row-icon">{itemLoading ? <DotMatrixLoader size={16} label={`Loading ${item.name}`} /> : <ProjectGlyph icon={item.icon} color={item.iconColor} />}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2"><strong>{item.name}</strong>{item.pathExists === false ? <Badge variant="destructive">Folder missing</Badge> : item.dirty && <Badge variant="outline">Attention</Badge>}</div>
                      {showProjectPaths && <small className="block truncate">{item.path}</small>}
                      <div className="wj-project-meta">{itemLoading ? <span className="wj-project-loading-label">Loading workspace…</span> : <><code>{item.branch}</code><span>{projectLive} running</span></>}</div>
                    </div>
                    {item.pathExists === false
                      ? <Button size="sm" variant="outline" disabled={loading} onClick={() => onRelink(item)}><Folder />Relink</Button>
                      : <>
                        <Button size="sm" variant="ghost" disabled={loading} onClick={() => onProject(item, "terminal")}>Work</Button>
                        <Button size="sm" variant="ghost" disabled={loading} onClick={() => onProject(item, "ops")}>Plan</Button>
                      </>}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button aria-label={`More actions for ${item.name}`} size="icon-sm" variant="ghost" disabled={loading}><MoreHorizontal /></Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <ProjectMenuItems project={item} disabled={loading} onProject={onProject} onCustomize={onCustomize} onRelink={onRelink} onRemove={onRemove} />
                      </DropdownMenuContent>
                    </DropdownMenu>
                      </article>
                    </ContextMenuTrigger>
                    <ContextMenuContent><ProjectMenuItems context project={item} disabled={loading} onProject={onProject} onCustomize={onCustomize} onRelink={onRelink} onRemove={onRemove} /></ContextMenuContent>
                  </ContextMenu>
                );
              })}
              {loading && projects.length === 0 && <div className="wj-loading-state"><DotMatrixLoader variant="boot" size={42} label="Loading projects" /></div>}
            </div>
            {showAgentRail && <><SectionHeading title="Live sessions" className="mt-6" />
              <div className="wj-session-list">
                {live.map((session) => <ContextMenu key={session.id}><ContextMenuTrigger asChild><button onClick={() => onSession(session)}><CircleDot /><span>{resolveAgentLabel(session.nodeTitle)}</span><small>{session.adapterId}</small><RunStateBadge status={session.status} variant="compact" /></button></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => onSession(session)}><Terminal />Open session</ContextMenuItem><DevToolsContextItem /></ContextMenuContent></ContextMenu>)}
                {!loading && live.length === 0 && <Empty compact icon={<Terminal />} title="No live sessions" detail={projects.length ? "Open Work to start a shell or launch an agent in this workspace." : "Open a project first, then start a shell or agent session."} action={<Button variant="outline" size="sm" onClick={projects.length ? onTerminal : onOpen}>{projects.length ? "Open Work" : "Open folder"}</Button>} />}
              </div></>}
          </ScrollArea>
        </section>
        {showRecentActivity && <section className="wj-home-panel">
          <SectionHeading title="Needs attention" action={attention.length > 0 ? <Button variant="ghost" size="xs" onClick={onInbox}>Open inbox</Button> : undefined} />
          <ScrollArea className="wj-home-scroll">
            <div className="wj-timeline">
              {attention.slice(0, 10).map((item) => <ContextMenu key={item.id}><ContextMenuTrigger asChild><button className="wj-activity-row text-left" onClick={() => onAttention(item)}><RunStateBadge status={item.status} variant="compact" /><div><div className="flex items-center justify-between gap-4"><strong>{item.title}</strong></div><p>{item.detail}</p></div></button></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => onAttention(item)}><Bell />Open inbox item</ContextMenuItem><DevToolsContextItem /></ContextMenuContent></ContextMenu>)}
              {!loading && attention.length === 0 && <Empty compact icon={<Bell />} title="All clear" detail="Approvals, questions, and failures will appear here when they need you." />}
            </div>
            <SectionHeading title="Recent activity" className="mt-6" /><div className="wj-timeline">{activity.slice(0, 8).map((item) => <ContextMenu key={item.id}><ContextMenuTrigger asChild><div className="contents"><ActivityRow item={item} onOpen={() => onActivity(item)} /></div></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => onActivity(item)}><History />Open activity</ContextMenuItem><DevToolsContextItem /></ContextMenuContent></ContextMenu>)}{!loading && activity.length === 0 && <Empty compact icon={<History />} title="No activity yet" detail="Project, terminal, and agent events will collect here as you work." />}</div>
          </ScrollArea>
        </section>}
      </div>
    </main>
  );
}

function Metric({ value, label, accent, onClick }: { value: number; label: string; accent?: boolean; onClick?: () => void }) {
  const content = <><strong className={accent ? "text-primary" : ""}>{value}</strong><span>{label}</span></>;
  return onClick ? <button aria-label={`${label}: ${value}. Open ${label.toLowerCase()}`} onClick={onClick}>{content}</button> : <div aria-label={`${label}: ${value}`}>{content}</div>;
}

export function SectionHeading({ title, action, className = "" }: { title: string; action?: React.ReactNode; className?: string }) {
  return <div className={`wj-section-heading ${className}`}><h2>{title}</h2>{action}</div>;
}

export function ActivityRow({ item, onOpen }: { item: ActivityEvent; onOpen?: () => void }) {
  const content = <>
    <RunStateBadge status={item.status} variant="compact" />
    <div><div className="flex items-center justify-between gap-4"><strong>{item.nodeTitle || item.kind || "Activity"}</strong><time>{formatTime(item.createdAt)}</time></div><p>{item.message}</p></div>
  </>;
  if (onOpen) return <button className="wj-activity-row text-left" onClick={onOpen}>{content}</button>;
  return (
    <article className="wj-activity-row">
      {content}
    </article>
  );
}

export function WorkerReportedChecks({ card }: { card: OpsCard }) {
  if (!card.report?.checks.length) return null;
  return <div className="mt-3 text-xs text-muted-foreground">
    <strong>Worker-reported checks</strong>
    <ul className="mt-1 space-y-1 wrap-anywhere">{card.report.checks.map((check, index) => <li key={index}>{check}</li>)}</ul>
  </div>;
}

export function Empty({ title, detail, action, icon = <Inbox />, compact = false }: { title: string; detail: string; action?: React.ReactNode; icon?: React.ReactNode; compact?: boolean }) {
  return <div className={`wj-empty${compact ? " compact" : ""}`}><span className="wj-empty-icon" aria-hidden>{icon}</span><strong>{title}</strong><p>{detail}</p>{action}</div>;
}

export function formatTime(value?: string | null): string {
  if (!value) return "Unknown time";
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function beginHorizontalResize(
  event: React.PointerEvent<HTMLElement>,
  value: number,
  min: number,
  max: number,
  direction: 1 | -1,
  onValue: (value: number) => void,
  onCollapsed?: (collapsed: boolean) => void,
) {
  event.preventDefault();
  const pointerId = event.pointerId;
  const startX = event.clientX;
  let next = value;
  let collapsed = false;
  let frame = 0;
  document.documentElement.dataset.resizing = "columns";
  document.documentElement.dataset.resizingWidth = "";
  const move = (pointer: globalThis.PointerEvent) => {
    if (pointer.pointerId !== pointerId) return;
    const result = panelResizeResult(value + (pointer.clientX - startX) * direction, min, max, Boolean(onCollapsed));
    next = result.value;
    if (result.collapse !== collapsed && onCollapsed) {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      collapsed = result.collapse;
      delete document.documentElement.dataset.resizingWidth;
      onCollapsed(collapsed);
      return;
    }
    if (collapsed) return;
    document.documentElement.dataset.resizingWidth = "";
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      onValue(Math.round(next));
    });
  };
  const stop = (pointer: globalThis.PointerEvent) => {
    if (pointer.pointerId !== pointerId) return;
    if (frame) cancelAnimationFrame(frame);
    if (!collapsed) onValue(Math.round(next));
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", stop);
    window.removeEventListener("pointercancel", stop);
    delete document.documentElement.dataset.resizingWidth;
    delete document.documentElement.dataset.resizing;
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", stop);
  window.addEventListener("pointercancel", stop);
}

export function panelResizeResult(raw: number, min: number, max: number, collapsible: boolean) {
  return {
    value: Math.min(max, Math.max(min, raw)),
    collapse: collapsible && raw < min - 12,
  };
}

export const FLOOR_RAIL_MIN_WIDTH = 340;
export const FLOOR_RAIL_MAX_WIDTH = 680;
export const FLOOR_RAIL_DEFAULT_WIDTH = 420;

export function normalizeFloorRailWidth(value: unknown) {
  return Math.min(FLOOR_RAIL_MAX_WIDTH, Math.max(FLOOR_RAIL_MIN_WIDTH, typeof value === "number" && Number.isFinite(value) ? value : FLOOR_RAIL_DEFAULT_WIDTH));
}

export const defaultUiPreferences: UiPreferences = {
  theme: "graphite",
  appearanceMode: "fixed",
  fixedThemeId: "mono-dark",
  systemLightThemeId: "mono-light",
  systemDarkThemeId: "mono-dark",
  customThemes: [],
  showStickerLensBackground: true,
  headingFontFamily: "Geist Pixel",
  uiFontFamily: "Geist Variable",
  codeFontFamily: "JetBrains Mono Variable",
  uiScale: 1,
  uiFontSize: 13,
  terminalFontSize: 13,
  sidebarCollapsed: false,
  expandedProjectIds: [],
  lastCanvasByProject: {},
  floorRailWidthByProject: {},
  sidebarWidth: 240,
  utilityPanelWidth: 400,
  utilityPanelTab: "inbox",
  showPaneActions: true,
  showProjectPaths: true,
  showRecentActivity: true,
  showAgentRail: true,
};

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
