import { useEffect, useState } from "react";
import { ProviderMark } from "./ProviderMark";
import { Columns2, RefreshCw } from "./SargamIcon";
import { Button } from "./components/ui/button";
import { ScrollArea } from "./components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "./components/ui/sheet";
import { callCore } from "./core";
import type { OpsSchedulerPreview } from "./generated/core";
import { opsFileConflicts, opsWouldCreateDependencyCycle } from "./opsPresence";
import type { OpsCard, OpsState } from "./types";

export interface PreviewContext {
  projectId: string;
  adapterId: string;
  adapters: Record<string, { name: string; ready: boolean }>;
}

function previewRows(state: OpsState, preview: OpsSchedulerPreview) {
  const roles = new Map(state.columns.map((column) => [column.id, column.role]));
  const byId = new Map(state.cards.map((card) => [card.id, card]));
  const title = (id: string) => byId.get(id)?.title || id;
  const starting = new Set(preview.starts.map((start) => start.taskId));
  const claimed = new Set(preview.claimedTaskIds);
  const waiting = new Set(preview.waitingTaskIds);
  const parents = new Set(state.cards.map((card) => card.parentId));
  const archived = new Set(state.archivedCards?.map((card) => card.id));
  const concurrent = state.cards.filter((card) =>
    starting.has(card.id) || claimed.has(card.id) || roles.get(card.columnId) === "active");
  const overlaps = opsFileConflicts(concurrent, new Set(concurrent.map((card) => card.columnId)))
    .filter((claim) => claim.cardIds.some((id) => starting.has(id)));
  const unknown = concurrent.filter((card) => !card.expectedFiles.some((file) => file.trim()));
  const held = state.cards.filter((card) => roles.get(card.columnId) === "queued"
    && card.kind !== "objective" && !parents.has(card.id) && !claimed.has(card.id)
    && !starting.has(card.id) && !waiting.has(card.id));
  const reason = (card: OpsCard) => {
    if (card.paused) return "Paused";
    if (card.assigneeIds.length) return "Already assigned";
    if (card.taskLane?.closedAt) return "Worktree closed";
    const dependencies = (card.dependencyIds ?? []).filter((id) => card.dependencyKinds?.[id] !== "soft"
      && !archived.has(id) && roles.get(byId.get(id)?.columnId ?? "") !== "done");
    if (dependencies.length) return `Waiting for ${dependencies.map(title).join(", ")}`;
    return card.retryAt ? `Retry after ${new Date(card.retryAt).toLocaleTimeString()}` : "Unavailable";
  };
  return { byId, title, overlaps, unknown, held, reason };
}

export function ExecutionPreview({ state, context, limit, enabled, edits }: {
  state: OpsState;
  context: PreviewContext;
  limit: number;
  enabled: boolean;
  edits?: {
    maxLimit: number;
    onLimitChange: (limit: number) => void;
    onUpdate: (card: OpsCard, change: Pick<OpsCard, "workerAdapterId">) => void;
    onDependencies: (card: OpsCard, dependencies: string[], hard: string[]) => void;
  };
}) {
  const [open, setOpen] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [preview, setPreview] = useState<OpsSchedulerPreview>();
  const [error, setError] = useState("");
  const { projectId, adapterId, adapters } = context;
  useEffect(() => {
    if (!open) return;
    let current = true;
    setError("");
    setPreview(undefined);
    void callCore("ops_scheduler_preview", {
      projectId, adapterId, concurrencyLimit: limit,
      state: {
        columns: state.columns,
        cards: state.cards.map(({ id, kind, columnId, paused, assigneeIds, parentId, retryAt, taskLane, dependencyIds, dependencyKinds }) =>
          ({ id, kind, columnId, paused, assigneeIds, parentId, retryAt, taskLane, dependencyIds, dependencyKinds })),
        archivedCards: state.archivedCards?.map(({ id }) => ({ id })),
      },
    }).then((result) => {
      if (current) setPreview(result);
    }).catch((cause) => {
      if (current) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => { current = false; };
  }, [open, projectId, adapterId, limit, enabled, state, refresh]);

  const rows = preview && previewRows(state, preview);
  const adapterName = (id: string) => adapters[id]?.name || id || "No adapter selected";
  const edit = enabled ? undefined : edits;
  const chooseAgent = (card: OpsCard) => card.workerCheckpoint
    ? <p className="text-xs text-muted-foreground">Resume original session · {adapterName(card.workerCheckpoint.adapterId)}</p>
    : edit && <Select value={card.workerAdapterId || "auto"}
    onValueChange={(id) => edit.onUpdate(card, { workerAdapterId: id === "auto" ? undefined : id })}>
    <SelectTrigger className="mt-2" size="sm" aria-label={`Agent for ${card.title}`}><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value="auto">Automatic</SelectItem>
      {Object.entries(adapters).filter(([id]) => id !== "generic-shell").map(([id, adapter]) =>
        <SelectItem key={id} value={id} disabled={!adapter.ready}>{adapter.name}{!adapter.ready && " · Not ready"}</SelectItem>)}
    </SelectContent>
  </Select>;
  return <Sheet open={open} onOpenChange={setOpen}>
    <SheetTrigger asChild><Button size="sm" variant="outline"><Columns2 />Preview run</Button></SheetTrigger>
    <SheetContent className="wj-drawer">
      <SheetHeader>
        <SheetTitle>Execution preview</SheetTitle>
        <SheetDescription>{enabled ? "Autonomous pickup is on. Pause pickup to edit the queue." : "Changes save immediately. New tasks wait until you enable pickup."}</SheetDescription>
      </SheetHeader>
      <ScrollArea className="wj-drawer-body">
        {edit && <div className="mb-3 flex items-center justify-between text-sm">
          <span>New starts</span>
          <Select value={String(limit)} onValueChange={(value) => edit.onLimitChange(Number(value))}>
            <SelectTrigger size="sm" aria-label="Concurrency limit"><SelectValue /></SelectTrigger>
            <SelectContent>{Array.from({ length: Math.max(1, Math.min(8, edit.maxLimit)) }, (_, i) =>
              <SelectItem key={i} value={String(i + 1)}>{i + 1} at a time</SelectItem>)}</SelectContent>
          </Select>
        </div>}
        <div className="mb-4 flex items-center justify-between gap-3 text-xs text-muted-foreground">
          <span role="status">{preview ? `${preview.claimedTaskIds.length} of ${preview.concurrencyLimit} slots in use` : error ? "Preview unavailable" : "Checking the queue…"}</span>
          <Button size="xs" variant="ghost" onClick={() => setRefresh((n) => n + 1)}><RefreshCw />Refresh</Button>
        </div>
        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
        {preview && rows && <div className="space-y-5 wrap-anywhere text-sm">
          <section>
            <h3 className="wj-section-label">Next starts · {preview.starts.length}</h3>
            {!preview.starts.length && <p className="mt-2 text-muted-foreground">{preview.waitingTaskIds.length ? "All scheduler slots are occupied." : "No eligible tasks."}</p>}
            <ol className="divide-y">{preview.starts.map((start) => {
              const card = rows.byId.get(start.taskId);
              if (!card) return null;
              const specialist = card.workerSpecialist;
              const preferred = card.workerCheckpoint?.adapterId ?? card.workerAdapterId ?? specialist?.adapterId ?? start.adapterId;
              return <li key={card.id} className="py-2.5">
                <strong className="font-medium">{card.title}</strong>
                <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                  <ProviderMark adapterId={preferred} />
                  <span>{specialist && `${specialist.name} · `}{adapterName(preferred)}
                    {!adapters[preferred]?.ready && " · Not ready"}
                    {!card.workerCheckpoint && !card.workerAdapterId && specialist && preferred !== start.adapterId && ` · Fallback: ${adapterName(start.adapterId)}${adapters[start.adapterId]?.ready ? "" : " (not ready)"}`}
                  </span>
                </div>
                {chooseAgent(card)}
              </li>;
            })}</ol>
            {!!preview.starts.length && <p className="text-xs text-muted-foreground">{preview.starts.length > 1 && "These tasks can start together. "}wheeljack checks adapter readiness at launch.</p>}
          </section>
          {!!preview.starts.length && <section>
            <h3 className="wj-section-label">File overlap · {rows.overlaps.length}</h3>
            {rows.overlaps.map(({ file, cardIds }) => <div className="mt-2 border-l-2 border-amber-500 pl-3" key={file}>
              <code className="text-xs">{file}</code>
              <p className="text-xs text-muted-foreground">{cardIds.map(rows.title).join(" · ")}</p>
              {edit && preview.starts.filter(({ taskId }) => cardIds.includes(taskId)).map(({ taskId }) => {
                const card = rows.byId.get(taskId)!;
                const others = cardIds.filter((id) => id !== taskId);
                if (others.some((id) => opsWouldCreateDependencyCycle(state.cards, taskId, id))) return null;
                return <Button key={taskId} size="xs" variant="outline" className="mt-2 mr-1 h-auto whitespace-normal" onClick={() => {
                  const ids = [...new Set([...(card.dependencyIds ?? []), ...others])];
                  edit.onDependencies(card, ids, ids.filter((id) => others.includes(id) || card.dependencyKinds?.[id] !== "soft"));
                }}>Run {card.title} after {others.map(rows.title).join(", ")}</Button>;
              })}
            </div>)}
            <p className="mt-2 text-xs text-muted-foreground">{rows.overlaps.length ? "Overlaps do not block pickup. Add a hard dependency to serialize the work." : "No overlap in declared files."}</p>
            {!!rows.unknown.length && <p className="mt-1 text-xs text-muted-foreground">Files unknown for {rows.unknown.map((card) => card.title).join(", ")}.</p>}
          </section>}
          {!!preview.waitingTaskIds.length && <section>
            <h3 className="wj-section-label">Waiting for a slot · {preview.waitingTaskIds.length}</h3>
            <ol className="mt-2 space-y-2">{preview.waitingTaskIds.map((id) => <li key={id}>{rows.title(id)}{rows.byId.has(id) && chooseAgent(rows.byId.get(id)!)}</li>)}</ol>
          </section>}
          {!!rows.held.length && <section>
            <h3 className="wj-section-label">On hold · {rows.held.length}</h3>
            <ul className="mt-2 space-y-2">{rows.held.map((card) => <li key={card.id}>{card.title}<p className="text-xs text-muted-foreground">{rows.reason(card)}</p></li>)}</ul>
          </section>}
        </div>}
      </ScrollArea>
    </SheetContent>
  </Sheet>;
}
