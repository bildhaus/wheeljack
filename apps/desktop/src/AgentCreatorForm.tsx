// The "New agent" form. It is loaded when the panel first opens, so it focuses its own
// prompt field: the panel may already be open by the time the form arrives.
import { useEffect, useRef } from "react";
import { adapterReadinessLabel, isAdapterReady } from "./adapterReadiness";
import { supportsAskIntent } from "./agentSettings";
import { Button } from "./components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Textarea } from "./components/ui/textarea";
import { DotMatrixLoader } from "./DotMatrixLoader";
import { ProviderMark } from "./ProviderMark";
import { Columns2, LayoutDashboard } from "./SargamIcon";
import type { PanePlacement } from "./splitTree";
import type { Adapter, AgentSessionIntent } from "./types";

export function AgentCreatorForm({
  adapters, adapterArgsById, adapterId, onAdapter, intent, onIntent, placement, onPlacement,
  prompt, onPrompt, taskRole, ready, busy, onSubmit, onSaveAsBot,
}: {
  adapters: Adapter[];
  adapterArgsById: Record<string, string[]>;
  adapterId: string;
  onAdapter: (adapterId: string) => void;
  intent: AgentSessionIntent;
  onIntent: (intent: AgentSessionIntent) => void;
  placement: PanePlacement;
  onPlacement: (placement: PanePlacement) => void;
  prompt: string;
  onPrompt: (prompt: string) => void;
  /** Set when the agent is being created for a task. */
  taskRole?: string;
  ready: boolean;
  busy: boolean;
  onSubmit: () => void;
  onSaveAsBot: () => void;
}) {
  const promptRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => promptRef.current?.focus(), []);
  const selected = adapters.find((adapter) => adapter.id === adapterId);
  const checking = selected?.probe?.verificationStatus === "verifying";
  return (
    <form className="wj-agent-creator-form" aria-busy={busy} onSubmit={(event) => {
      event.preventDefault();
      onSubmit();
    }}>
      <div><strong>{taskRole ? `New task ${taskRole}` : "New agent"}</strong><p>{taskRole ? "Choose a ready agent. wheeljack will open it in this task’s workspace." : "Choose how it should open, then optionally give it a first task."}</p></div>
      <div className="wj-agent-creator-options">
        <div className="wj-agent-creator-target">
          <div className="wj-agent-creator-field">
            <span>Agent</span>
            <Select value={adapterId} onValueChange={onAdapter}>
              <SelectTrigger aria-label="Structured agent adapter"><SelectValue placeholder="Choose an adapter" /></SelectTrigger>
              <SelectContent>{adapters.filter((adapter) => adapter.id !== "generic-shell").map((adapter) => <SelectItem disabled={!isAdapterReady(adapter, adapterArgsById[adapter.id] ?? [])} key={adapter.id} value={adapter.id}><span className="wj-provider-label"><ProviderMark adapterId={adapter.id} /><span>{adapter.displayName} · {adapterReadinessLabel(adapter, adapterArgsById[adapter.id] ?? [])}</span></span></SelectItem>)}</SelectContent>
            </Select>
          </div>
        </div>
        <div className="wj-agent-creator-behavior">
          <div className="wj-agent-creator-field">
            <span>Access</span>
            <Select value={intent} onValueChange={(value) => onIntent(value as AgentSessionIntent)}>
              <SelectTrigger aria-label="Agent session intent"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="code">Code · may change files</SelectItem>
                <SelectItem value="ask" disabled={!supportsAskIntent(adapterId)}>Ask · read-only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="wj-agent-creator-field">
            <span>Placement</span>
            <div className="wj-agent-placement" role="group" aria-label="Agent placement">
              <Button type="button" variant={placement === "auto" ? "secondary" : "ghost"} size="icon-xs" aria-label="Arrange agent automatically" title="Smart layout" aria-pressed={placement === "auto"} onClick={() => onPlacement("auto")}><LayoutDashboard /></Button>
              <Button type="button" variant={placement === "columns" ? "secondary" : "ghost"} size="icon-xs" aria-label="Split agent right" title="Split right" aria-pressed={placement === "columns"} onClick={() => onPlacement("columns")}><Columns2 /></Button>
              <Button type="button" variant={placement === "rows" ? "secondary" : "ghost"} size="icon-xs" aria-label="Split agent down" title="Split down" aria-pressed={placement === "rows"} onClick={() => onPlacement("rows")}><Columns2 className="rotate-90" /></Button>
            </div>
          </div>
        </div>
        {intent === "ask" && !supportsAskIntent(adapterId) && <p className="text-sm text-muted-foreground" role="status">Ask mode requires Codex or Claude Code.</p>}
      </div>
      {!ready && <div className="wj-agent-creator-status">
        <span role="status">{checking && <DotMatrixLoader size={14} />}{checking ? `Checking ${selected?.displayName ?? "coding agent"}…` : `${selected?.displayName ?? "Coding agent"} is not ready. Verify it in Settings.`}</span>
      </div>}
      <Textarea ref={promptRef} className="min-h-24 resize-none" aria-label="Initial agent prompt" value={prompt} onChange={(event) => onPrompt(event.target.value)} onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.key !== "Enter" || event.shiftKey) return;
        event.preventDefault();
        event.currentTarget.form?.requestSubmit();
      }} placeholder="What should this agent work on?" />
      <div className="flex items-center justify-between">
        <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onSaveAsBot}>Save as bot</Button>
        <Button type="submit" aria-label="Create agent" size="sm" disabled={!ready || (intent === "ask" && !supportsAskIntent(adapterId))}>{prompt.trim() ? "Start agent" : "Open agent"}</Button>
      </div>
    </form>
  );
}
