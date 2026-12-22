// Panels the shell shows on demand. App loads this module after its first render,
// so none of it delays startup.
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Bell, CheckIcon, CircleDot, FileCode2, Files, Folder, GitBranch, History, MonitorCog, Play, RefreshCw, Search, Settings, Terminal, Trash2, X } from "./SargamIcon";
import { Badge } from "./components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./components/ui/alert-dialog";
import { Button } from "./components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "./components/ui/card";
import { Checkbox } from "./components/ui/checkbox";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "./components/ui/context-menu";
import { Input } from "./components/ui/input";
import { Label } from "./components/ui/label";
import { ScrollArea } from "./components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "./components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./components/ui/tabs";
import { Textarea } from "./components/ui/textarea";
import { ColorPickerPopover } from "./ColorPickerPopover";
import { ActionCard, type ActionCardAction } from "./ActionCard";
import type { HistoryTranscript } from "./historyTranscript";
import { resolveAgentLabel } from "./agentIdentity";
import { resolveRunState } from "./runState";
import { DotMatrixLoader } from "./DotMatrixLoader";
import { opsVerificationPassed, opsVerificationStaleReason, needsHumanAcceptance } from "./opsPresence";
import { adapterReadinessLabel, canVerifyAdapter } from "./adapterReadiness";
import { pendingAgentInteraction, type AttentionItem } from "./attention";
import { ActivityRow, beginHorizontalResize, DevToolsContextItem, Empty, formatTime, ProjectGlyph, projectIconOptions, WorkerReportedChecks } from "./ParitySurfaces";
import type { ActivityEvent, Adapter, AgentAccessMode, AgentMessage, GitDiff, GitStatus, OpsCard, OpsReviewEvidence, OpsState, PaneRuntime, Project, Session, SessionSearchResult, UtilityPanelTab } from "./types";

const TaskWorktreeList = lazy(() => import("./TaskWorktreeList"));

type OpsTaskEditablePatch = Partial<Pick<OpsCard, "title" | "detail" | "definitionOfDone" | "constraints" | "verificationCommand" | "reviewPolicy">>;
export function ProjectIdentitySheet({ project, onOpenChange, onSave }: { project: Project; onOpenChange: (open: boolean) => void; onSave: (icon: string, iconColor: string, agentAccess: AgentAccessMode) => Promise<void> }) {
  const [icon, setIcon] = useState(project.icon);
  const [iconColor, setIconColor] = useState(project.iconColor);
  const [agentAccess, setAgentAccess] = useState(project.agentAccess);
  const [saving, setSaving] = useState(false);
  const saveIdentity = async () => {
    setSaving(true);
    try {
      await onSave(icon, iconColor, agentAccess);
      onOpenChange(false);
    } catch {
      // The app-level error banner reports persistence failures.
    } finally {
      setSaving(false);
    }
  };
  return (
    <Sheet open onOpenChange={(open) => !saving && onOpenChange(open)}>
      <SheetContent className="wj-project-identity-sheet" side="right">
        <SheetHeader>
          <SheetTitle>{project.name} settings</SheetTitle>
          <SheetDescription>Configure this project's appearance and agent access.</SheetDescription>
        </SheetHeader>
        <div className="wj-project-identity-body">
          <div className="wj-project-identity-preview"><ProjectGlyph icon={icon} color={iconColor} /><strong>{project.name}</strong></div>
          <div>
            <Label>Icon</Label>
            <div className="wj-project-icon-picker" role="radiogroup" aria-label="Project icon">
              {projectIconOptions.map(({ value, label, Icon }) => <button key={value} type="button" role="radio" aria-checked={icon === value} aria-label={label} title={label} onClick={() => setIcon(value)}><Icon style={{ color: iconColor }} /></button>)}
            </div>
          </div>
          <ColorPickerPopover label="Project icon" value={iconColor} onChange={setIconColor} />
          <div>
            <Label htmlFor="project-agent-access">Agent access</Label>
            <Select value={agentAccess} onValueChange={(value) => setAgentAccess(value as AgentAccessMode)}>
              <SelectTrigger id="project-agent-access"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Agent default</SelectItem>
                <SelectItem value="full">Full access</SelectItem>
              </SelectContent>
            </Select>
            <small className="wj-project-setting-help">Full access lets new agent sessions use the internet and any local file without approval.</small>
          </div>
        </div>
        <SheetFooter className="flex-row justify-end">
          <Button variant="ghost" disabled={saving} onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={saving} onClick={() => void saveIdentity()}>{saving ? "Saving…" : "Save"}</Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

export function OnboardingSurface({
  step,
  project,
  adapters,
  adapterArgsById,
  selectedAdapterId,
  busy: externalBusy,
  error,
  repairCommand,
  onOpen,
  onSkip,
  onAdapter,
  onRescan,
  onVerify,
  onRepair,
  onAgentSettings,
  onStartAgent,
  onStartShell,
}: {
  step: 1 | 2 | 3;
  project?: Project;
  adapters: Adapter[];
  adapterArgsById: Record<string, string[]>;
  selectedAdapterId: string;
  busy: boolean;
  error?: string;
  repairCommand?: string;
  onOpen: () => void;
  onSkip: () => void;
  onAdapter: (id: string) => void;
  onRescan: () => void;
  onVerify: () => void;
  onRepair: () => void;
  onAgentSettings: () => void;
  onStartAgent: (prompt: string) => Promise<boolean>;
  onStartShell: () => Promise<boolean>;
}) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [prompt, setPrompt] = useState("Review this repository and tell me what it does, how to run it, and one useful next task. Don’t change files.");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionStatus, setActionStatus] = useState("");
  const [actionError, setActionError] = useState("");
  const busy = externalBusy || actionBusy;
  const codingAdapters = adapters.filter((adapter) => adapter.id !== "generic-shell");
  const selectedAdapter = codingAdapters.find((adapter) => adapter.id === selectedAdapterId);
  const selectedArgs = adapterArgsById[selectedAdapterId] ?? [];
  const readiness = selectedAdapter ? adapterReadinessLabel(selectedAdapter, selectedArgs) : "Not selected";
  const adapterMessage = selectedAdapter?.probe?.message ?? selectedAdapter?.setupHint ?? "Choose an installed coding agent.";
  const failed = readiness === "Failed";

  useEffect(() => {
    setActionStatus("");
    setActionError("");
    headingRef.current?.focus();
  }, [step]);

  const startShell = async () => {
    setActionBusy(true);
    setActionError("");
    setActionStatus("Creating a shell...");
    try {
      if (await onStartShell()) setActionStatus("Shell created. Opening Work...");
      else {
        setActionStatus("");
        setActionError("Couldn't create a shell. Try again.");
      }
    } catch (cause) {
      setActionStatus("");
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setActionBusy(false);
    }
  };

  const startAgent = async (event: React.FormEvent) => {
    event.preventDefault();
    const nextPrompt = prompt.trim();
    if (!nextPrompt) return;
    setActionBusy(true);
    setActionError("");
    setActionStatus("Creating your first agent...");
    try {
      if (await onStartAgent(nextPrompt)) setActionStatus("Agent started in Work.");
      else {
        setActionStatus("");
        setActionError("Couldn't create the agent. Your prompt is still here so you can retry.");
      }
    } catch (cause) {
      setActionStatus("");
      setActionError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <main className="wj-page wj-onboarding" data-onboarding-step={step} aria-busy={busy} aria-labelledby="onboarding-heading">
      <div className="wj-onboarding-frame">
        <div className="wj-onboarding-topbar">
          <span>Welcome to wheeljack</span>
          <Button variant="ghost" size="sm" disabled={busy} onClick={onSkip}>Skip guide</Button>
        </div>
        <ol className="wj-onboarding-steps" aria-label="Onboarding progress">
          {(["Project", "Agent", "First run"] as const).map((label, index) => {
            const number = index + 1;
            const state = number < step ? "complete" : number === step ? "current" : "upcoming";
            return (
              <li key={label} data-state={state} aria-current={number === step ? "step" : undefined}>
                <span className="wj-onboarding-step-number" aria-hidden>{number < step ? <CheckIcon /> : number}</span>
                <span>{label}</span>
              </li>
            );
          })}
        </ol>
        <Card className="wj-onboarding-card">
          <CardHeader className="wj-onboarding-card-header">
            <span className="wj-onboarding-kicker">Step {step} of 3</span>
            <h1 id="onboarding-heading" ref={headingRef} tabIndex={-1}>
              {step === 1 ? "Start with a project" : step === 2 ? "Connect a coding agent" : "Run your first agent"}
            </h1>
            <CardDescription>
              {step === 1
                ? "Choose any local folder. Git is optional."
                : step === 2
                  ? "Use a coding-agent CLI that is already installed on this computer."
                  : `Start with a safe repository review${project ? ` in ${project.name}` : ""}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="wj-onboarding-card-content">
            {step === 1 && (
              <>
                <div className="wj-onboarding-trust">
                  <MonitorCog aria-hidden />
                  <div>
                    <strong>wheeljack's workspace state stays local.</strong>
                    <p>Chats, terminals, worktree lanes, reviews, and Plan state stay on this device. Agent credentials and provider connections stay with their respective CLIs.</p>
                  </div>
                </div>
                {project && <div className="wj-onboarding-project"><Folder aria-hidden /><div><strong>{project.name}</strong><code>{project.path}</code></div></div>}
                <div className="wj-onboarding-actions">
                  <Button disabled={busy} onClick={onOpen}><Folder />Open project folder</Button>
                </div>
              </>
            )}
            {step === 2 && (
              <>
                <div className="wj-onboarding-field">
                  <Label htmlFor="onboarding-agent">Coding agent</Label>
                  <Select value={selectedAdapter?.id ?? ""} disabled={busy || codingAdapters.length === 0} onValueChange={(id) => {
                    setActionError("");
                    onAdapter(id);
                  }}>
                    <SelectTrigger id="onboarding-agent" className="wj-onboarding-select" aria-label="Coding agent">
                      <SelectValue placeholder="Choose a coding agent" />
                    </SelectTrigger>
                    <SelectContent>
                      {codingAdapters.map((adapter) => <SelectItem key={adapter.id} value={adapter.id}>{adapter.displayName}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className={`wj-onboarding-adapter${failed ? " failed" : ""}`}>
                  <div><strong>{selectedAdapter?.displayName ?? "No coding agent detected"}</strong><Badge variant={failed ? "destructive" : readiness === "Ready" ? "secondary" : "outline"}>{readiness}</Badge></div>
                  <p role={failed ? "alert" : undefined}>{adapterMessage}</p>
                </div>
                <p className="wj-onboarding-note">wheeljack runs one real, non-mutating test turn.</p>
                <div className="wj-onboarding-actions">
                  {readiness === "Sign in" && repairCommand
                    ? <Button disabled={busy} title={repairCommand} onClick={onRepair}><Terminal />Sign in</Button>
                    : failed
                      ? <Button disabled={busy || !canVerifyAdapter(selectedAdapter)} onClick={onVerify}><RefreshCw />Retry</Button>
                      : ["Verify", "Reverify"].includes(readiness)
                        ? <Button disabled={busy || !canVerifyAdapter(selectedAdapter)} onClick={onVerify}><CheckIcon />Verify</Button>
                        : <Button disabled={busy} onClick={onRescan}><RefreshCw />Scan all</Button>}
                  <Button variant="outline" disabled={busy} onClick={onAgentSettings}><Settings />Agent Settings</Button>
                </div>
                {readiness === "Sign in" && repairCommand && <p className="wj-onboarding-note">Sign-in opens in Work. Return Home and scan again when it finishes.</p>}
                <OnboardingShellAction working={busy} onStartShell={startShell} />
              </>
            )}
            {step === 3 && (
              <>
                <div className="wj-onboarding-trust">
                  <MonitorCog aria-hidden />
                  <div>
                    <strong>Agent coordination stays under your control.</strong>
                    <p>wheeljack lets agents discover peers automatically, but asks before messaging, spawning children, handing off work, requesting review, or resolving conflicts. Approved actions can create additional provider usage; limits and policies are available in Settings → Agents.</p>
                  </div>
                </div>
                <form className="wj-onboarding-agent-form" onSubmit={startAgent}>
                  <Label htmlFor="onboarding-prompt">First prompt</Label>
                  <Textarea id="onboarding-prompt" rows={5} disabled={busy} value={prompt} onChange={(event) => setPrompt(event.target.value)} />
                  <p>The agent will inspect the project without changing files. Onboarding finishes after wheeljack receives its completed response.</p>
                  <div className="wj-onboarding-actions">
                    <Button type="submit" disabled={busy || !prompt.trim()}><Play />Start first agent</Button>
                  </div>
                </form>
                <OnboardingShellAction working={busy} onStartShell={startShell} />
              </>
            )}
            {(busy || actionStatus || error || actionError) && (
              <div className="wj-onboarding-feedback">
                <p className="wj-inline-status" role="status" aria-live="polite" aria-atomic="true">{busy && <DotMatrixLoader variant="boot" size={14} />}{busy && !actionStatus ? "Working..." : actionStatus}</p>
                {(error || actionError) && <p role="alert">{error || actionError}</p>}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

function OnboardingShellAction({ working, onStartShell }: { working: boolean; onStartShell: () => void }) {
  return (
    <div className="wj-onboarding-shell">
      <div><strong>Prefer a plain terminal?</strong><p>You can finish setup without connecting an agent.</p></div>
      <Button variant="ghost" disabled={working} onClick={onStartShell}><Terminal />Use wheeljack as a terminal</Button>
    </div>
  );
}

function InboxDecision({ item, interaction, metadata, onRespond }: {
  item: AttentionItem;
  interaction: AgentMessage;
  metadata: string;
  onRespond: (approved: boolean, response?: string) => void;
}) {
  const [draft, setDraft] = useState("");
  const question = interaction.kind === "question";
  return <ActionCard
    variant="decision"
    decisionType={question ? "question" : "approval"}
    interactionState={interaction.interactionState}
    title={item.title}
    summary={interaction.text || item.detail}
    metadata={metadata}
    draft={draft}
    onDraftChange={setDraft}
    choices={interaction.choices}
    onChoice={(id) => onRespond(true, id)}
    actions={[
      { id: "decline", label: question ? "Cancel" : "Deny", intent: "secondary", onInvoke: () => onRespond(false) },
      { id: "accept", label: question ? "Send answer" : "Approve", intent: "primary", disabled: question && !draft.trim(),
        pending: interaction.interactionState === "submitting", onInvoke: () => onRespond(true, question ? draft.trim() : undefined) },
    ]}
  />;
}

export function UtilityPanelSurface({
  open,
  compact,
  tab,
  historyPage,
  width,
  runtimes,
  attention,
  activity,
  sessions,
  sessionSearchResults,
  sessionSearchBusy,
  git,
  diff,
  opsState,
  onOpenChange,
  onTab,
  onHistoryPage,
  onWidth,
  onOpenAttention,
  onOpenActivity,
  onOpenSession,
  onSearchSessions,
  onQueryRuntime,
  onResumeRuntime,
  onReviewTranscript,
  onRespondRuntime,
  onAcknowledgeAttention,
  onAcknowledgeAll,
  onRefreshGit,
  onOpenTaskLane,
  onResolveTaskLane,
  onClearActivity,
  onClearTranscripts,
}: {
  open: boolean;
  compact: boolean;
  tab: UtilityPanelTab;
  historyPage: "activity" | "sessions";
  width: number;
  runtimes: PaneRuntime[];
  attention: AttentionItem[];
  activity: ActivityEvent[];
  sessions: Session[];
  sessionSearchResults: SessionSearchResult[];
  sessionSearchBusy: boolean;
  git?: GitStatus;
  diff?: GitDiff;
  opsState: OpsState;
  onOpenChange: (open: boolean) => void;
  onTab: (tab: UtilityPanelTab) => void;
  onHistoryPage: (page: "activity" | "sessions") => void;
  onWidth: (width: number) => void;
  onOpenAttention: (item: AttentionItem) => void;
  onOpenActivity: (event: ActivityEvent) => void;
  onOpenSession: (session: Session | SessionSearchResult) => void;
  onSearchSessions: (query: string) => void;
  onQueryRuntime: (runtime: PaneRuntime) => void;
  onResumeRuntime: (runtime: PaneRuntime) => void;
  onReviewTranscript: (runtime: PaneRuntime) => void;
  onRespondRuntime: (runtime: PaneRuntime, approved: boolean, response?: string) => void;
  onAcknowledgeAttention: (item: AttentionItem) => void;
  onAcknowledgeAll: () => void;
  onRefreshGit: () => void;
  onOpenTaskLane: (card: OpsCard) => void;
  onResolveTaskLane: (card: OpsCard) => void;
  onClearActivity: () => void;
  onClearTranscripts: () => void;
}) {
  const [sessionQuery, setSessionQuery] = useState("");
  const [submittedSessionQuery, setSubmittedSessionQuery] = useState("");
  const [clearActivityOpen, setClearActivityOpen] = useState(false);
  const [clearTranscriptsOpen, setClearTranscriptsOpen] = useState(false);
  const runtimeById = new Map(runtimes.map((runtime) => [runtime.nodeId, runtime]));
  const inboxCount = attention.length;
  const unreadInboxCount = new Set(attention.flatMap((item) => item.activityIds)).size;
  const hasAdditionalWorktrees = Boolean(git && (git.worktrees.length > 1 || opsState.cards.some((card) => card.taskLane && !card.taskLane.closedAt)));
  const gitEmpty = !git || !git.isRepo || (git.changedFiles.length === 0 && !diff?.text && !hasAdditionalWorktrees);
  const searchingSessions = Boolean(submittedSessionQuery);
  const sessionRows = searchingSessions ? sessionSearchResults : sessions;
  const content = (
    <>
      <Tabs className="wj-utility-tabs" value={tab} onValueChange={(value) => onTab(value as UtilityPanelTab)}>
      <div className="wj-utility-header">
        <TabsList variant="line">
          <TabsTrigger value="inbox"><Bell />Inbox{inboxCount > 0 && <Badge>{inboxCount}</Badge>}</TabsTrigger>
          <TabsTrigger value="git"><GitBranch />Git</TabsTrigger>
          <TabsTrigger value="history"><History />History</TabsTrigger>
        </TabsList>
        <Button aria-label="Close utility panel" variant="ghost" size="icon-sm" onClick={() => onOpenChange(false)}><X /></Button>
      </div>
      <TabsContent value="inbox">
        <ScrollArea className={`wj-drawer-body wj-inbox-body${inboxCount === 0 ? " wj-drawer-body-empty" : ""}`}>
          <div className={`wj-drawer-list wj-inbox-list${inboxCount === 0 ? " wj-drawer-empty" : ""}`}>
            <div className="wj-inbox-toolbar"><div><h3>Needs attention</h3><span aria-live="polite" aria-label={`${inboxCount} ${inboxCount === 1 ? "item" : "items"}`}>{inboxCount}</span></div>{unreadInboxCount > 0 && <Button size="xs" variant="ghost" onClick={onAcknowledgeAll}><CheckIcon />Mark all read</Button>}</div>
            {attention.map((item) => {
              const runtime = item.runtimeNodeId ? runtimeById.get(item.runtimeNodeId) : undefined;
              const queue = item.sources.includes("queue");
              const recover = runtime && ["failed", "disconnected"].includes(runtime.status);
              const interaction = runtime && !queue && !recover ? pendingAgentInteraction(runtime.messages) : undefined;
              const submitting = interaction?.interactionState === "submitting";
              const metadata = item.waitingTasks?.length ? `Waiting on this task · ${item.waitingTasks.join(", ")}` : item.sources.join(" · ");
              const actions: ActionCardAction[] = queue ? [
                { id: "queue", label: "Review queue", intent: "primary", onInvoke: () => onOpenAttention(item) },
              ] : recover ? [
                { id: "open", label: "Open", intent: "secondary", onInvoke: () => onOpenAttention(item) },
                { id: "resume", label: "Resume", intent: "primary", onInvoke: () => onResumeRuntime(runtime) },
              ] : [{ id: "open", label: "Open", intent: "primary", onInvoke: () => onOpenAttention(item) }];
              const inboxCard = interaction && runtime
                ? <InboxDecision key={`${runtime.sessionId}:${interaction.interactionId ?? interaction.id}`} item={item} interaction={interaction} metadata={metadata} onRespond={(approved, response) => onRespondRuntime(runtime, approved, response)} />
                : queue || recover
                  ? <ActionCard compact={!queue} variant="recovery" status={queue ? item.status : runtime?.status} title={item.title} error={item.detail} metadata={metadata} actions={actions} />
                  : <ActionCard compact variant="recommendation" status={item.status} title={item.title} recommendation="Inspect this intervention" rationale={item.detail} metadata={metadata} actions={actions} />;
              return <ContextMenu key={item.id}>
                <ContextMenuTrigger asChild><div className="wj-inbox-item">{inboxCard}</div></ContextMenuTrigger>
                <ContextMenuContent className="min-w-48">
                  <ContextMenuItem onSelect={() => onOpenAttention(item)}>{queue ? "Review queue" : "Open"}</ContextMenuItem>
                  {interaction?.kind === "approval" && <><ContextMenuItem disabled={submitting} onSelect={() => onRespondRuntime(runtime!, false)}><X />Deny</ContextMenuItem><ContextMenuItem disabled={submitting} onSelect={() => onRespondRuntime(runtime!, true)}><CheckIcon />Approve</ContextMenuItem></>}
                  {runtime && <><ContextMenuSeparator /><ContextMenuItem onSelect={() => onQueryRuntime(runtime)}><RefreshCw />Refresh status</ContextMenuItem><ContextMenuItem onSelect={() => onReviewTranscript(runtime)}><Terminal />Review transcript</ContextMenuItem>{["failed", "disconnected"].includes(runtime.status) && <ContextMenuItem onSelect={() => onResumeRuntime(runtime)}><Play />Resume agent</ContextMenuItem>}</>}
                  {item.activityIds.length > 0 && <ContextMenuItem onSelect={() => onAcknowledgeAttention(item)}><CheckIcon />Acknowledge</ContextMenuItem>}
                  <DevToolsContextItem />
                </ContextMenuContent>
              </ContextMenu>;
            })}
            {inboxCount === 0 && <Empty icon={<CheckIcon />} title="Inbox clear" detail="Nothing needs you right now. Approvals, questions, and failures will appear here." />}
          </div>
        </ScrollArea>
      </TabsContent>
      <TabsContent value="git">
        <ScrollArea className={`wj-drawer-body${gitEmpty ? " wj-drawer-body-empty" : ""}`}>
          <div className={`wj-drawer-sections${gitEmpty ? " wj-drawer-empty" : ""}`}>
            <div className="wj-drawer-toolbar"><span>{git?.changedFiles.length ?? 0} changed files</span><Button size="xs" variant="ghost" onClick={onRefreshGit}><RefreshCw />Refresh</Button></div>
            {!git
              ? <Empty icon={<DotMatrixLoader variant="compile" size={18} />} title="Checking repository" detail="Loading the latest working-tree status." />
              : !git.isRepo
                ? <Empty icon={<GitBranch />} title="Not a Git repository" detail="Git changes will appear here after this project is initialized as a repository." />
                : <>
                    {hasAdditionalWorktrees && <Suspense fallback={<div className="wj-drawer-group"><DotMatrixLoader size={16} />Loading worktrees…</div>}><TaskWorktreeList git={git} cards={opsState.cards} onOpenTask={onOpenTaskLane} onResolveTask={onResolveTaskLane} /></Suspense>}
                    {git.changedFiles.length
                      ? <section className="wj-drawer-group"><div className="wj-drawer-group-heading"><h3>Working tree</h3><span>{git.changedFiles.length}</span></div><div>{git.changedFiles.map((file) => <ContextMenu key={file}><ContextMenuTrigger asChild><div className="wj-file-row"><FileCode2 /><span>{file}</span></div></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => void navigator.clipboard.writeText(file)}><Files />Copy relative path</ContextMenuItem><ContextMenuItem onSelect={onRefreshGit}><RefreshCw />Refresh Git</ContextMenuItem><DevToolsContextItem /></ContextMenuContent></ContextMenu>)}</div></section>
                      : !hasAdditionalWorktrees && <Empty icon={<CheckIcon />} title="Working tree clean" detail={`No uncommitted changes on ${git.branch || "the current branch"}.`} />}
                  </>}
            {diff?.text && <section className="wj-drawer-group"><div className="wj-drawer-group-heading"><h3>Diff</h3></div><pre className="wj-diff">{diff.text}</pre></section>}
          </div>
        </ScrollArea>
      </TabsContent>
      <TabsContent value="history">
        <div className="wj-history-surface">
          <Tabs value={historyPage} onValueChange={(value) => onHistoryPage(value as "activity" | "sessions")}>
            <TabsList variant="line" aria-label="History sections">
              <TabsTrigger value="activity">Activity</TabsTrigger>
              <TabsTrigger value="sessions">Sessions</TabsTrigger>
            </TabsList>
          {historyPage === "activity" ? (
            <TabsContent value="activity" asChild><ScrollArea className={`wj-drawer-body${activity.length === 0 ? " wj-drawer-body-empty" : ""}`}>
              <div className={`wj-drawer-sections${activity.length === 0 ? " wj-drawer-empty" : ""}`}>
                <div className="wj-drawer-toolbar"><span>{activity.length} recent events</span><Button size="xs" variant="ghost" disabled={!activity.length} onClick={() => setClearActivityOpen(true)}><Trash2 />Clear activity</Button></div>
                {activity.length ? <div className="wj-history-list">{activity.map((item) => <ContextMenu key={item.id}><ContextMenuTrigger asChild><div className="contents"><ActivityRow item={item} onOpen={() => onOpenActivity(item)} /></div></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => onOpenActivity(item)}><History />Open activity</ContextMenuItem><DevToolsContextItem /></ContextMenuContent></ContextMenu>)}</div> : <Empty icon={<History />} title="No activity yet" detail="Project, agent, routing, and recovery events will collect here as you work." />}
              </div>
            </ScrollArea></TabsContent>
          ) : (
            <TabsContent value="sessions" asChild><ScrollArea className={`wj-drawer-body${sessionRows.length === 0 ? " wj-drawer-body-empty" : ""}`}>
              <div className={`wj-drawer-sections${sessionRows.length === 0 ? " wj-drawer-empty" : ""}`}>
                <form className="wj-session-search" onSubmit={(event) => {
                  event.preventDefault();
                  const query = sessionQuery.trim();
                  setSubmittedSessionQuery(query);
                  onSearchSessions(query);
                }}>
                  <Input
                    aria-label="Search session transcripts"
                    value={sessionQuery}
                    onChange={(event) => {
                      const query = event.target.value;
                      setSessionQuery(query);
                      if (query.trim() !== submittedSessionQuery) {
                        setSubmittedSessionQuery("");
                        onSearchSessions("");
                      }
                    }}
                    placeholder="Search transcripts"
                  />
                  <Button type="submit" size="sm" variant="secondary" disabled={!sessionQuery.trim() || sessionSearchBusy}><Search />Search</Button>
                </form>
                <div className="wj-drawer-toolbar">
                  <span className="wj-inline-status" aria-live="polite">{sessionSearchBusy && <DotMatrixLoader size={16} />}{sessionSearchBusy ? "Searching sessions…" : `${sessionRows.length} ${searchingSessions ? "matches" : "sessions"}`}</span>
                  <Button size="xs" variant="ghost" disabled={!sessions.some((session) => Boolean(session.chunkCount))} onClick={() => setClearTranscriptsOpen(true)}><Trash2 />Clear transcripts</Button>
                </div>
                {!searchingSessions && sessions.length >= 100 && <p className="wj-session-history-boundary">Showing the latest 100 sessions. Transcript search includes older sessions.</p>}
                {sessionRows.length ? <div className="wj-session-history-list">{sessionRows.map((item) => {
                  const sessionId = "sessionId" in item ? item.sessionId : item.id;
                  const preview = "snippet" in item ? item.snippet : item.transcriptPreview;
                  return <ContextMenu key={sessionId}><ContextMenuTrigger asChild><button className="wj-session-history-row" type="button" data-session-id={sessionId} onClick={() => onOpenSession(item)}>
                    <span><strong>{resolveAgentLabel(item.nodeTitle)}</strong><time>{formatTime(item.startedAt)}</time></span>
                    <small>{item.adapterId} · {resolveRunState(item.status).label}</small>
                    {preview && <p>{preview}</p>}
                  </button></ContextMenuTrigger><ContextMenuContent><ContextMenuItem onSelect={() => onOpenSession(item)}><Terminal />{"matchSeq" in item ? "Show match" : "Open session"}</ContextMenuItem><DevToolsContextItem /></ContextMenuContent></ContextMenu>;
                })}</div> : <Empty icon={<Terminal />} title={searchingSessions ? "No matching sessions" : "No sessions yet"} detail={searchingSessions ? "Try a different transcript search." : "Shell and agent sessions will appear here with their saved transcripts."} />}
              </div>
            </ScrollArea></TabsContent>
          )}
          </Tabs>
        </div>
      </TabsContent>
      </Tabs>
      <AlertDialog open={clearActivityOpen} onOpenChange={setClearActivityOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all activity?</AlertDialogTitle>
            <AlertDialogDescription>This permanently removes the recorded project, terminal, agent, routing, and recovery events.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onClearActivity}>Clear activity</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={clearTranscriptsOpen} onOpenChange={setClearTranscriptsOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all saved transcripts?</AlertDialogTitle>
            <AlertDialogDescription>This permanently removes transcript content from session history. Activity events and session metadata remain.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={onClearTranscripts}>Clear transcripts</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
  if (compact) {
    return (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent id="utility-panel" className="wj-drawer wj-utility-sheet" side="right" showCloseButton={false} style={{ "--wj-drawer-width": `${width}px` } as React.CSSProperties}>
          <SheetTitle className="sr-only">Utilities</SheetTitle>
          <SheetDescription className="sr-only">Inbox, Git, and project history.</SheetDescription>
          {content}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <aside id="utility-panel" className="wj-utility-panel" data-open={open} aria-label="Utility panel" aria-hidden={!open} inert={!open} style={{ "--wj-utility-panel-width": `${width}px` } as React.CSSProperties}>
      {open && <div className="wj-drawer-resizer" role="separator" tabIndex={0} aria-label="Resize utility panel" aria-orientation="vertical" aria-valuemin={320} aria-valuemax={560} aria-valuenow={width} onPointerDown={(event) => beginHorizontalResize(event, width, 320, 560, -1, onWidth)} onKeyDown={(event) => { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); onWidth(Math.min(560, Math.max(320, width + (event.key === "ArrowLeft" ? 8 : -8)))); } }} />}
      <div className="wj-utility-panel-inner">{open && content}</div>
    </aside>
  );
}

export function TranscriptDrawerSurface({
  transcript,
  onLoadPage,
  onClose,
}: {
  transcript?: HistoryTranscript;
  onLoadPage: (direction: "earlier" | "later") => void;
  onClose: () => void;
}) {
  const hit = useRef<HTMLElement>(null);
  const match = transcript?.match;
  return (
    <Sheet open={Boolean(transcript)} onOpenChange={(open) => !open && onClose()}>
      <SheetContent className="wj-drawer wj-transcript-drawer" side="right" onOpenAutoFocus={(event) => {
        if (!hit.current) return;
        event.preventDefault();
        hit.current.focus({ preventScroll: true });
        hit.current.scrollIntoView({ block: "center" });
      }}>
        <SheetHeader>
          <SheetTitle>{transcript?.title ?? "Session transcript"}</SheetTitle>
          <SheetDescription>{transcript ? `${transcript.adapterId} · ${resolveRunState(transcript.status).label} · ${transcript.chunkCount} of ${transcript.totalChunkCount} chunks` : "Saved session transcript"}</SheetDescription>
        </SheetHeader>
        {transcript && <ScrollArea className="wj-drawer-body">
          <div className="wj-transcript-meta"><code>{transcript.cwd}</code><code>{transcript.sessionId}</code></div>
          {transcript.hasMore && <Button type="button" variant="outline" size="sm" disabled={Boolean(transcript.loading)} onClick={() => onLoadPage("earlier")}>{transcript.loading === "earlier" ? "Loading earlier output…" : "Load earlier output"}</Button>}
          <pre className="wj-transcript-content" tabIndex={0} aria-label={`${transcript.title} transcript`}>{match
            ? <>{transcript.text.slice(0, match.start)}<mark ref={hit} tabIndex={-1}>{transcript.text.slice(match.start, match.end)}</mark>{transcript.text.slice(match.end)}</>
            : transcript.text || "No transcript content was saved."}</pre>
          {transcript.nextSeq !== undefined && <Button type="button" variant="outline" size="sm" disabled={Boolean(transcript.loading)} onClick={() => onLoadPage("later")}>{transcript.loading === "later" ? "Loading later output…" : "Load later output"}</Button>}
        </ScrollArea>}
      </SheetContent>
    </Sheet>
  );
}

function VerificationControls({ command, cwd, disabled, onRun }: {
  command: string;
  cwd?: string;
  disabled: boolean;
  onRun: (remember: boolean) => void;
}) {
  const [remember, setRemember] = useState(false);
  return <div className="space-y-3">
    <code className="block whitespace-pre-wrap wrap-anywhere text-foreground">{command}</code>
    {cwd && <code className="block wrap-anywhere">{cwd}</code>}
    <Label className="items-start text-xs leading-4">
      <Checkbox checked={remember} disabled={disabled} onCheckedChange={(checked) => setRemember(checked === true)} />
      Auto-run this command for this project until restart
    </Label>
    <p>Runs in your local shell. Future tasks can change the code this command executes.</p>
    <Button size="sm" disabled={disabled} onClick={() => onRun(remember)}>Run verification</Button>
  </div>;
}

export function ReviewDrawerSurface({
  reviewCard,
  projectPath,
  reviewEvidenceReady,
  reviewEvidenceMessage,
  evidence,
  verificationBusy,
  onRunVerification,
  onCancelVerification,
  onViewVerificationOutput,
  onClose,
  onReviewAction,
  onRequestChanges,
}: {
  reviewCard?: OpsCard;
  projectPath?: string;
  reviewEvidenceReady: boolean;
  reviewEvidenceMessage: string;
  evidence?: OpsReviewEvidence;
  hasFileConflict?: boolean;
  verificationBusy?: boolean;
  onClose: () => void;
  onReviewAction: (approved: boolean) => Promise<void>;
  onStartReviewer?: (card: OpsCard) => Promise<boolean>;
  onRunVerification?: (card: OpsCard, remember: boolean) => Promise<void>;
  onCancelVerification?: (card: OpsCard) => Promise<void>;
  onViewVerificationOutput?: (card: OpsCard) => Promise<void>;
  onRequestChanges: (card: OpsCard, feedback: string) => Promise<boolean>;
  onUpdateContract?: (card: OpsCard, change: OpsTaskEditablePatch) => void;
}) {
  const [drawerWidth, setDrawerWidth] = useState(480);
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const integrated = reviewCard?.reconciliation?.status === "integrated";
  const humanAcceptance = reviewCard && !integrated && needsHumanAcceptance(reviewCard);
  const run = reviewCard?.verificationRun;
  const command = reviewCard?.verificationCommand;
  const cwd = reviewCard?.taskLane?.cwd ?? projectPath;
  const snapshotId = reviewEvidenceReady ? evidence?.snapshotId : undefined;
  const passed = reviewCard && opsVerificationPassed(reviewCard, snapshotId);
  const awaitingSnapshot = !integrated && run?.status === "passed" && reviewCard?.taskLane && !reviewCard.taskLane.closedAt && !snapshotId;
  const stale = !integrated && run?.status === "passed" && !passed && !awaitingSnapshot;
  const verifying = verificationBusy || run?.status === "running";
  const pending = reviewCard?.reconciliation?.status === "needs_human" || humanAcceptance;
  const needsVerification = reviewCard?.report && (pending || verifying) && !reviewCard.taskLane?.closedAt;
  const missingCommand = needsVerification && !command?.trim();
  const manualShared = missingCommand && !reviewCard?.taskLane;
  const retryableReconciliation = reviewCard?.reconciliation?.status === "needs_human"
    && ["target_dirty", "error"].includes(reviewCard.reconciliation.reason ?? "");
  const submit = (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    void action().catch((cause) => setError(cause instanceof Error ? cause.message : String(cause))).finally(() => setBusy(false));
  };
  const requestChanges = () => {
    if (!reviewCard || !feedback.trim()) return;
    submit(async () => {
      if (await onRequestChanges(reviewCard, feedback)) setFeedback("");
    });
  };
  return <Sheet open={Boolean(reviewCard)} onOpenChange={(open) => { if (!open) onClose(); }}>
    <SheetContent className="wj-drawer" side="right" style={{ "--wj-drawer-width": `${drawerWidth}px` } as React.CSSProperties}>
      <div className="wj-drawer-resizer" role="separator" tabIndex={0} aria-label="Resize task evidence" aria-orientation="vertical" aria-valuemin={320} aria-valuemax={760} aria-valuenow={drawerWidth} onPointerDown={(event) => beginHorizontalResize(event, drawerWidth, 320, 760, -1, setDrawerWidth)} />
      <SheetHeader><SheetTitle>Task evidence</SheetTitle><SheetDescription>Worker results and automatic reconciliation state.</SheetDescription></SheetHeader>
      {reviewCard && <ScrollArea className="wj-drawer-body"><div className="wj-drawer-review">
        <ActionCard variant="evidence" title={reviewCard.title} summary={reviewCard.report?.summary || reviewCard.lastNote || reviewCard.detail} source={reviewCard.report ? "worker report" : "legacy handoff"} status="recorded">
          {reviewCard.report?.evidence && <p className="mt-3 text-sm text-muted-foreground">{reviewCard.report.evidence}</p>}
          <WorkerReportedChecks card={reviewCard} />
          {reviewCard.report && reviewCard.report.risks.length > 0 && <div className="wj-inspector-warning mt-4"><CircleDot />{reviewCard.report.risks.join(" · ")}</div>}
        </ActionCard>
        {(run || (needsVerification && (!retryableReconciliation || manualShared))) && <ActionCard variant="evidence" title={integrated ? "Last local run" : "Local verification"} source="wheeljack"
          status={verifying ? "verifying" : awaitingSnapshot ? "pending" : stale ? "stale" : run?.status ?? "pending"}
          summary={awaitingSnapshot ? "Waiting for the current task snapshot." : stale ? opsVerificationStaleReason(reviewCard, snapshotId) ?? "Run verification again." : run?.message}>
          {missingCommand && <p>{manualShared ? "No verification command. Accepting this shared task skips local verification." : "Use Edit contract in Plan to add a verification command."}</p>}
          {!missingCommand && (needsVerification && command && onRunVerification
            ? <VerificationControls key={JSON.stringify([reviewCard.id, cwd, command])} command={command} cwd={cwd} disabled={busy || verifying} onRun={(remember) => submit(() => onRunVerification(reviewCard, remember))} />
            : <code className="wrap-anywhere">{run?.command ?? command}</code>)}
          {run && onViewVerificationOutput && <Button className="mt-2" variant="outline" size="sm" disabled={busy} onClick={() => submit(() => onViewVerificationOutput(reviewCard))}>View output</Button>}
          {run?.status === "running" && onCancelVerification && <Button className="mt-2" variant="outline" size="sm" disabled={busy} onClick={() => submit(() => onCancelVerification(reviewCard))}>Stop verification</Button>}
          {!pending && error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        </ActionCard>}
        <ActionCard variant="evidence" title="Reconciliation" summary={reviewCard.reconciliation?.message || "Queued for automatic reconciliation."} source="wheeljack core" status={reviewCard.reconciliation?.status === "integrated" ? "completed" : reviewCard.reconciliation?.status === "needs_human" ? "review" : "verifying"}>
          {reviewCard.taskLane && <div className="wj-transcript-meta"><code>{reviewCard.taskLane.branch}</code><code>{reviewCard.taskLane.baseCommit.slice(0, 10)}</code><code>{reviewCard.taskLane.worktreePath}</code></div>}
        </ActionCard>
        <ActionCard variant="evidence" title="Repository evidence" summary={reviewEvidenceMessage} source={reviewCard.taskLane ? "task worktree" : "shared checkout"} status={reviewEvidenceReady ? "completed" : "pending"} detailLabel={evidence?.changedFiles.length ? `Show ${evidence.changedFiles.length} changed ${evidence.changedFiles.length === 1 ? "file" : "files"}` : "Show repository evidence"} details={<>{evidence?.changedFiles.map((file) => <div className="wj-file-row" key={file}><Files />{file}</div>)}{evidence?.text && <pre className="wj-diff mt-3">{evidence.text}</pre>}</>} />
      </div></ScrollArea>}
      {reviewCard && pending && <div className="wj-drawer-footer flex-col">
        {!retryableReconciliation && <Textarea aria-label="Task feedback" value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="Describe what the worker should repair…" />}
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {!retryableReconciliation && <Button variant="outline" disabled={busy || verifying || !feedback.trim()} onClick={requestChanges}>Send repair task</Button>}
          {(humanAcceptance || manualShared || retryableReconciliation) && <Button disabled={busy || verifying || (humanAcceptance && !manualShared && !passed)} onClick={() => submit(() => onReviewAction(true))}>
            {manualShared ? "Accept without verification" : humanAcceptance ? "Accept and reconcile" : "Retry reconciliation"}
          </Button>}
        </div>
      </div>}
    </SheetContent>
  </Sheet>;
}
