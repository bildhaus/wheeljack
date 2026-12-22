---
title: Architecture
description: How wheeljack separates durable Rust core state, the Tauri host, and transient React presentation.
editUrl: https://github.com/bildhaus/wheeljack/edit/main/docs/reference/architecture.md
---

wheeljack is a Tauri 2 desktop app split into two halves with a deliberately narrow
boundary between them.

| Half | Crate / package | Owns |
| --- | --- | --- |
| Core | `crates/wheeljack-core` | SQLite state, PTY and structured agent sessions, routing, Git, updates. The durable authority. |
| Shell | `apps/desktop/src` | Presentation and transient interaction only. |
| Host | `apps/desktop/src-tauri` | Tauri process: window lifecycle, the `core_*` commands, and a small set of direct commands. |

The rule that keeps the split honest: **anything that must survive a restart lives in
the core.** The WebView may hold a value while the user is looking at it, but the core
decides what is true.

## The core boundary

The WebView never calls core functions directly. It goes through exactly two Tauri
commands, both defined in `apps/desktop/src-tauri/src/lib.rs` and wrapped in
`apps/desktop/src/core.ts`.

### `core_connect` — open the session

```ts
const connection = await invoke<CoreConnection>("core_connect", { events });
await callCore("core_handshake", { supportedVersions: [2, 1] });
```

`events` is a Tauri `Channel<CoreEventEnvelope>`. One channel carries every push
notification for the lifetime of the WebView. The host writes each envelope to the
channel as already-serialized JSON, so an event is encoded once on its way out. `core_connect` returns:

```ts
interface CoreConnection {
  appDataDir: string;
  version: string;
  reused: boolean;   // true when reconnecting to an already-running core
}
```

`reused` matters: a WebView reload reconnects to a live core with live PTYs rather than
starting a new one, which is what makes restart recovery work.

### `core_call` — request/response

Every other core interaction is a JSON string in, JSON string out:

```ts
const responseJson = await invoke<string>("core_call", { requestJson });
```

Request shape (`crates/wheeljack-core/src/protocol.rs`, `CoreRequest`):

```jsonc
{
  "protocolVersion": 2,
  "id": "web-1699999999999-42",  // also accepted as "requestId"
  "command": "canvas_upsert_node",
  "payload": { }
}
```

Response shape (`CoreResponse`):

```jsonc
{
  "protocolVersion": 2,
  "requestId": "web-1699999999999-42",
  "sequence": 1234,
  "id": "web-1699999999999-42",
  "ok": true,
  "payload": { },
  "error": { "code": "command_failed", "message": "..." }  // only when ok is false
}
```

The host runs each call on Tauri's blocking pool. Core commands do synchronous SQLite,
Git, and process work, and must not occupy the async runtime that also services the
event channel.

`callCore` throws `CoreCommandError` carrying `code` and `message` when `ok` is false, so
callers get a typed failure rather than a sentinel. Serialization failure in the core
still returns well-formed JSON with `ok: false` — the transport never emits garbage.

Every command is one line in `crates/wheeljack-core/src/typed_commands.rs`, grouped by
prefix:

| Prefix | Concern |
| --- | --- |
| `adapter_*` | agent adapter registry, probe, verify, repair |
| `agent_structured_*`, `agent_protocol_parse`, `agent_models_list` | structured agent sessions |
| `agent_control_*` | autonomy requests, authorization, audit trail |
| `canvas_*` | canvases, nodes, layout |
| `coordination_*`, `ops_*` | Plan board, task lanes, autonomous work, local checks |
| `session_*`, `terminal_*` | PTY sessions, transcripts, viewport |
| `project_lifecycle_*` | trusted repo setup and preview processes |
| `system_diagnostics_run` | native database, directory, and runtime checks |
| `git_*` | status, diff, worktrees |
| `settings_*`, `state_backup_export` | preferences and durable state |
| `updater_*` | check, download, recovery |

### Generated types and typed commands

The WebView does not hand-write the shapes that cross this boundary. The Rust wire
types derive `ts_rs::TS` under `cfg(test)`, and
`crates/wheeljack-core/src/tests/bindings.rs` renders them into the checked-in
`apps/desktop/src/generated/core.ts`. That test fails when the file is stale;
regenerate it with:

```sh
WHEELJACK_UPDATE_BINDINGS=1 cargo test -p wheeljack-core typescript_bindings
```

`types.ts` aliases the generated types. Field names and optionality always come from
Rust; the shell only narrows a field where it knows more than the wire type says, such
as a `String` the core restricts to a few values. A field the core sends as `null` is
typed `T | null`, not `T | undefined`: convert at the boundary rather than widening
shell-owned state.

`callCore` is typed from the same file. `CoreCommands` maps every command to its request
and response types, so an unknown command, a misspelt field, or a wrong response type does
not compile. One line in `typed_commands.rs` produces both the dispatch arm and the
TypeScript signature:

```rust
"terminal_search" => terminal_search(TerminalSearchRequest) -> TerminalSearchResult;
```

To add a command, give its handler a request struct and a typed return value, then add its
line. Requests and responses used by only one command live in `command_dto.rs`. A request
that does not match its type fails with `invalid_request`; an error from the handler is
`command_failed` unless the line names another code. Where the shell knows a response more
narrowly than its wire type, say so once in `NarrowedResponses` in `src/core.ts`.

### Events — core to WebView

The core pushes over the `Channel` opened by `core_connect`:

```ts
interface CoreEventEnvelope {
  event: string;
  payload: JsonObject;
  protocolVersion: number;
  eventId: string;
  sequence: number;   // monotonic; use it to discard out-of-order work
}
```

Event names currently emitted:

| Event | Meaning |
| --- | --- |
| `core:ready` | core finished startup, including any database migration |
| `pty:data` | a session produced output; carries `sessionId` and `seq` only, never the bytes |
| `terminal:frame` | a `TerminalFrame` for a session: full rows, or only the rows that changed |
| `pty:exit` | a session ended; `payload.transient` distinguishes an attached-terminal detach from a process exit |
| `agent:control` | an agent requested an autonomous action needing policy evaluation |
| `ops:plan-changed` | the core saved a project's Plan; carries `projectId` and `revision` |
| `ops:agent-started`, `ops:agent-closed` | the core opened or closed a task agent's pane; carries `projectId`, `canvasId`, `nodeId` |
| `ops:scheduler-error` | autonomous work hit a problem; each distinct problem is reported once |
| `updater:progress` | download progress |

`terminal:frame` is the hot path, at up to one frame per session every 17 ms. The core
serializes the frame once and hands the JSON to `EventSink::emit_json`, which the host
splices into the envelope without parsing it again. `pty:data` is only a "there is new
output" signal for history views; raw PTY bytes stay in the core, which feeds the
emulator first and writes the transcript on a separate writer thread.

`sequence` is load-bearing. Structured agent parsing is debounced and asynchronous, so
the shell compares `protocolSequence` before applying a parse result and drops anything
that arrives after newer runtime state.

### Direct Tauri commands

A few operations bypass the core because they are host concerns, not durable state:

- Attachments — `read_image_attachment`, `import_image_attachment`, `save_image_attachment`
- Themes — `read_theme_document`, `write_theme_document`, `discover_vscode_themes`
- Fonts — `system_font_families`
- Lifecycle — `close_after_flush`, `apply_downloaded_update`, `complete_update_health`
- Migration — `legacy_windows_ui_preferences`
- Smoke harness — `ui_smoke_enabled`, `ui_smoke_auto_close`, `ui_smoke_update_mode`, `complete_ui_smoke`
- `open_devtools` (development context menus only)

## WebView state

Shell ownership is split along runtime boundaries rather than concentrated entirely in
`apps/desktop/src/App.tsx`:

| Owner | State / responsibility |
| --- | --- |
| `state/workspaceStore.ts` | projects, canvases, nodes, layout, and focused pane |
| `state/runtimesStore.ts` | live terminal and structured-agent runtimes |
| `state/terminalFrames.ts` | each pane's accumulated terminal screen, outside React |
| `state/paneCommands.ts` | one-shot shell-to-pane commands such as "open find" |
| `state/opsStore.ts` | current Plan/Ops document state |
| `state/coreEvents.ts` | lets a surface follow core events without `App` relaying them |
| `WorkspaceRuntimeSurface.tsx` | split layout, panes, and terminal/chat presentation; lazy-loaded by `App.tsx` |
| `SettingsSurface.tsx`, `OpsSurface.tsx` | lazy-loaded settings and Plan/Run surfaces |
| `ShellPanels.tsx`, `AgentCreatorForm.tsx` | lazy-loaded panels: onboarding, the utility panel, transcript and review drawers, project customization, and the New agent form |
| `opsOrchestration.ts` | pure Plan/Ops transitions, concurrent-save merging, persistence projections, and conflict checks |
| `shell/use*.ts` | one job of the shell each, with its own state: canvases, launching and driving agents, saving the Plan, starting and reviewing tasks, worktree cleanup, project documents, specialists, adapters, history, agent-to-agent control |
| `shell/*.ts` (the rest) | pure helpers those hooks share |
| `App.tsx` | startup, project navigation, core events, and composition of the hooks and surfaces |

Each `shell/` hook takes a typed `…Deps` object, so what it needs from the rest of the
shell is written down in one place. Put new behaviour in the hook that owns the job rather
than in `App.tsx`.

Load anything not needed for the first screen with `lazy`. `bun run build` fails when
startup JavaScript passes the ceilings in `scripts/desktop-performance-targets.json`.
Markdown rendering is the easiest thing to pull in by accident: importing
`react-markdown` from a module `App.tsx` imports directly adds over 100 KB to startup.

**Terminal frames stay out of React.** A frame is applied to the pane's screen in
`state/terminalFrames.ts` and delivered straight to the mounted `TerminalSurface`, which
paints it. Frames never write to `runtimesStore`: doing so re-rendered the whole shell per
frame, and because frames are row deltas, any update React batched away left stale rows
on screen. A frame touches the runtime store only when it changes a pane's status.

**Agent chat boundary.** Agent transcript rendering and composer-local state live in
`src/AgentChat.tsx`; model discovery and caching live in `src/agentModels.ts`. `Pane`
passes stable event callbacks into the memoized chat, so runtime updates for one pane do
not invalidate every other chat. Terminal cursor animation is likewise limited to the
focused, visible pane. Draft text, image attachments, and scroll/follow position are
normalized by `agentComposition.ts`, stored in the canvas node's `chatComposition` data,
and persisted through `canvas_upsert_node`. They therefore survive canvas switching and
application restarts instead of belonging only to a mounted `AgentChat` instance.

**Synchronous reads.** Many async flows need the current value of state they just wrote.
That used to be solved by mirroring state into a `useRef` shadow copy, which had to be
written alongside every setter. Workspace, Ops, and pane runtimes now live in zustand
stores, where synchronous getters and render subscriptions observe the same object by
construction:

```ts
setRuntimes((current) => ({ ...current, [nodeId]: runtime }));
currentRuntimes()[nodeId]; // already the value just written
```

Names such as `opsStateRef`, `nodesRef`, `canvasRef`, and `projectRef` are read-only
compatibility accessors backed by those stores. They are not independently synchronized
shadow copies and must not become writable mirrors.

**Two sync disciplines.** Refs synced in a `useEffect` update after paint and are stale
inside synchronous handlers; refs assigned during render are fresh but make the render
impure. Prefer a store over adding either.

### Autonomous work

The core runs autonomous work; the WebView only shows it. `ops_orchestrator.rs` keeps one
background thread that makes a pass over every project whose scheduler is on, plus every
project opened since the app started. In each pass it:

1. reads what agents reported and closes the panes of agents that have finished;
2. settles local checks that have ended;
3. completes objectives whose child tasks are done;
4. integrates approved results, or sends a repair agent after a Git conflict; and
5. starts queued tasks while the project has free slots, including due retries.

A pass wakes when an agent's turn or process ends and at least every 1.5 seconds. All of
its progress is in the Plan and the database, so the next pass, even after a restart,
continues from what was saved. It does not run in safe mode.

The rules themselves are pure functions in `ops_plan.rs` and `ops_launch.rs`. A few also
exist in the shell, for actions a person takes on the open project.
`src/tests/fixtures/ops_plan.json` holds cases that both languages must pass; regenerate it
from `apps/desktop` with:

```sh
WHEELJACK_UPDATE_FIXTURES=1 bunx vitest run --globals src/opsPlanParity.test.ts
```

**Two writers.** The core and the WebView both save the Plan, with optimistic revisions.
When the WebView's save conflicts it merges field by field (`mergeConcurrentOpsState`) and
tries again. If both sides assigned a task, the assignment already saved wins, so two
agents never own one task.

The WebView still delivers steering messages, sends file-conflict directions, runs legacy
recovery and cleans up worktrees, for the open project only.

### Failures

- An error boundary around the app, and one around each pane, contain a rendering error
  and offer a reload (`ErrorBoundary.tsx`).
- `event_log.rs` records failed core commands, background errors, WebView errors and panics
  in `logs/wheeljack.log` in the app-data directory. The file rotates at 1 MB and one
  previous file is kept. Lines are redacted before they are written, and an error that
  repeats within 30 seconds is written once.

## Pure logic modules

These are dependency-free, individually tested, and should be reused rather than
reimplemented inside a component:

| Module | Concern |
| --- | --- |
| `agentRuntime.ts` | agent status transitions, message reconciliation, capabilities |
| `agentComposition.ts` | durable per-agent drafts, attachments, and scroll state |
| `opsOrchestration.ts` | Plan/Ops scheduling, persistence, and conflict decisions |
| `opsCoordination.ts` | Plan transitions a person makes: pause and orchestration actions, agent identities |
| `opsPrompts.ts` | prompts the shell sends to task agents, and the coordination-board request |
| `opsPresence.ts`, `opsFloor.ts`, `opsRunGraph.ts`, `opsTimeline.ts` | Plan board derivation |
| `attention.ts` | inbox / pending-interaction derivation |
| `splitTree.ts` | recursive pane split tree |
| `agentFileMentions.ts` | `@`-mention parsing in the composer |
| `terminalFrame.ts` | terminal cell buffer, frame application, palette, word and URL lookup |
| `agentSettings.ts` | agent profiles, launch arguments, and autonomy policy from saved settings |
| `agentProposals.ts` | parsers for the structured proposals agents emit in replies |
| `uiPreferences.ts` | preference normalisation and theme resolution |
| `useTerminalMetrics.ts` | diagnostics-footer samples, kept in refs and summarised on a throttle |
| `shortcuts.ts`, `theme.ts`, `themeImport.ts` | bindings and theming |

## Terminal rendering

`TerminalSurface.tsx` is a canvas renderer, not xterm.js. The core runs
`alacritty_terminal` and pushes `TerminalFrame` snapshots; the WebView paints cells and
owns selection, IME composition, and key encoding. The canvas is `aria-hidden` with a
focusable textarea mirror alongside it, and the host element carries
`role="application"` with `aria-label="Terminal session"`.

Painting is imperative. The surface subscribes to its pane's screen, repaints only the
rows a delta frame names, and coalesces bursts to one paint per animation frame. Theme
colours are resolved once per theme change rather than per cell. The screen-reader text
mirror and the `data-*` attributes the smoke harness reads are updated on a 120 ms
throttle, not per frame.

Selections and find marks are addressed by absolute scrollback line (0 is the oldest
retained line), so they stay attached to their text while the viewport scrolls.
Scrollback search runs in the core (`terminal_search`) against the emulator grid, one grid
row at a time; text that soft-wraps across two rows is not matched as one string.

Child processes are told what they are running in: `TERM=xterm-256color` (not on
Windows), `COLORTERM=truecolor`, `TERM_PROGRAM=wheeljack`, and `TERM_PROGRAM_VERSION`.
An adapter's own environment overrides these.

## Testing

| Suite | What it covers |
| --- | --- |
| `src/*.test.ts` | pure logic modules |
| `src/*.test.tsx` | rendered behaviour via `@testing-library/react` under jsdom |
| `src/App.flows.test.tsx` | the whole app against an in-memory core (`fakeCore.ts`, `appHarness.tsx`): what the person sees and what the core is told, in order |
| `src/shell/hooks.test.ts` | shell hooks on their own, for timing and failures that are awkward to reach through the app |
| `src/sourceContract.test.ts` | invariants with no runtime surface, asserted against raw source text |
| `src/coreCommands.test.ts` | compile-time expectations for `callCore`: unknown commands and wrong payloads must not type-check |
| `crates/wheeljack-core/src/tests/bindings.rs` | the generated TypeScript wire types match the Rust types |

`sourceContract.test.ts` is a lint, not a behaviour suite. It pins file layout as well as
behaviour, so a rename or an extraction fails it while behaviour is unchanged. Do not add
to it unless the invariant is genuinely unobservable at runtime; as surfaces move out of
`App.tsx`, its checks should become render tests and move with them.

`bun run lint` runs oxlint with `react-hooks/rules-of-hooks` as an error and
`react-hooks/exhaustive-deps` as a warning. oxlint honours `// eslint-disable-next-line`
comments. (eslint itself is not usable here: `typescript-eslint` hard-blocks on the
TypeScript 7 pinned by this package.)

## Performance targets

Performance has both a regression ceiling and a smaller explicit target in
`scripts/desktop-performance-targets.json`. `bun run build` checks the generated Vite
assets with `scripts/check-desktop-bundle.mjs`:

| Bundle metric | Current ceiling | Improvement target |
| --- | ---: | ---: |
| Initial JavaScript | 1,100,000 bytes | 900,000 bytes |
| Largest JavaScript chunk | 670,000 bytes | 500,000 bytes |
| Total JavaScript | 1,435,000 bytes | 1,250,000 bytes |

The ceilings sit about 10% above the current build, which does not yet meet the targets. Decorative sticker
SVGs are bundled separately and fetched from the app's own origin only when needed.
Structured output uses a bounded writer that flushes while input is idle, and empty
prompt drainers retire instead of polling SQLite continuously. Global transcript
retention runs every minute. Delivered and canceled prompt bodies expire after seven
days; minimal delivery fingerprints remain for idempotency. Clear-history removes
completed bodies immediately and preserves unresolved deliveries.

The packaged six-session smoke keeps its baseline regression check and separately reports
progress toward 540 MiB working set, 75 ms input p95, and 16.7 ms frame p95. The target
report is intentional: passing the baseline ceiling means a change did not regress; it
does not mean the improvement target has been reached.
