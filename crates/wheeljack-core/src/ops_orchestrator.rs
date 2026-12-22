//! Runs a project's autonomous work without the shell: starts queued tasks, reads
//! what agents report, retries and resumes failed workers, checks results and
//! integrates them.
//!
//! One background thread makes a pass over every project whose scheduler is on, plus
//! every project opened since the app started, whether or not it is on screen. All
//! progress lives in the Plan and the database, so a pass can stop anywhere and the
//! next one, even after a restart, continues from what was saved.

use super::*;
use crate::ops_launch::*;
use crate::ops_plan::*;
use crate::ops_runtime::*;
use std::sync::{OnceLock, Weak};

/// How long the thread sleeps when nothing wakes it. Agents report by appending to
/// files, which raises no event, so this bounds how stale the board can be.
const PASS_INTERVAL: Duration = Duration::from_millis(1_500);
const INTERRUPTED: &str = "Verification was interrupted. Run the command again.";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum TurnOutcome {
    Completed,
    Failed,
    Canceled,
}

/// Follows each agent's current turn from the events its readers emit. A persistent
/// agent keeps its process, and its `running` session row, after the turn is over,
/// so the database cannot say whether it is still working.
#[derive(Default)]
pub(crate) struct TurnTracker {
    turns: Mutex<HashMap<String, (bool, Option<TurnOutcome>)>>,
    pending: Mutex<bool>,
    changed: Condvar,
}

impl TurnTracker {
    pub(crate) fn observe(&self, event: &str, payload: &Value) {
        match event {
            "agent:protocol-update" => {
                let active = is_true(payload, "active");
                let mut turns = self.turns.lock().unwrap_or_else(|error| error.into_inner());
                let turn = turns
                    .entry(text(payload, "sessionId").to_string())
                    .or_default();
                if active && !turn.0 {
                    turn.1 = None;
                }
                for event in payload["events"].as_array().into_iter().flatten() {
                    match text(event, "type") {
                        "turn_started" => turn.1 = None,
                        "error" => turn.1 = Some(TurnOutcome::Failed),
                        "turn_canceled" => turn.1 = Some(TurnOutcome::Canceled),
                        "turn_done" | "session_done" => {
                            turn.1.get_or_insert(TurnOutcome::Completed);
                        }
                        _ => {}
                    }
                }
                turn.0 = active;
                let finished = !active && turn.1.is_some();
                drop(turns);
                if finished {
                    self.wake();
                }
            }
            "agent:structured-exit" => {
                self.turns
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .remove(text(payload, "sessionId"));
                self.wake();
            }
            "pty:exit" => self.wake(),
            _ => {}
        }
    }

    /// The result of the last turn, once it is over.
    fn finished(&self, session_id: &str) -> Option<TurnOutcome> {
        self.turns
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .get(session_id)
            .and_then(|(active, outcome)| outcome.filter(|_| !active))
    }

    fn forget(&self, session_id: &str) {
        self.turns
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .remove(session_id);
    }

    pub(crate) fn wake(&self) {
        *self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner()) = true;
        self.changed.notify_all();
    }

    fn wait(&self, timeout: Duration) {
        let pending = self
            .pending
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let (mut pending, _) = self
            .changed
            .wait_timeout_while(pending, timeout, |pending| !*pending)
            .unwrap_or_else(|error| error.into_inner());
        *pending = false;
    }
}

/// What the orchestrator remembers between passes. Nothing here is needed to
/// recover: losing it on restart only withdraws consent and repeats an error.
#[derive(Default)]
pub(crate) struct OrchestratorState {
    core: OnceLock<Weak<Core>>,
    started: AtomicBool,
    pass: Mutex<()>,
    opened_projects: Mutex<HashSet<String>>,
    /// Checks a person agreed to rerun without asking, until the app restarts.
    approved_checks: Mutex<HashSet<(String, String, String)>>,
    /// Panes closed here, which a save already in flight must not bring back.
    closed_nodes: Mutex<HashSet<String>>,
    reported: Mutex<HashMap<(String, &'static str), String>>,
}

impl OrchestratorState {
    pub(crate) fn open_project(&self, project_id: &str) {
        self.opened_projects
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .insert(project_id.to_string());
    }

    pub(crate) fn closed_node(&self, node_id: &str) -> bool {
        self.closed_nodes
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .contains(node_id)
    }
}

struct Project {
    id: String,
    path: String,
    full_access: bool,
    adapter_id: Option<String>,
    autonomous: bool,
}

struct TaskLane {
    cwd: String,
    branch: Option<String>,
}

/// An agent pane bound to a task, with the state its last turn ended in.
struct FinishedAgent {
    node: CanvasNodeDto,
    session_id: String,
    outcome: TurnOutcome,
}

struct SessionRow {
    status: String,
    exit_code: Option<i64>,
}

fn at() -> String {
    plan_timestamp(OffsetDateTime::now_utc())
}

fn session_row(db: &Connection, session_id: &str) -> Result<Option<SessionRow>> {
    Ok(db
        .query_row(
            "SELECT status, exit_code FROM sessions WHERE id = ?1",
            params![session_id],
            |row| {
                Ok(SessionRow {
                    status: row.get(0)?,
                    exit_code: row.get(1)?,
                })
            },
        )
        .optional()?)
}

/// The session a pane shows. Once its process exits, the core files it as the last one.
fn node_session(data: &Value) -> &str {
    filled(data, "sessionId")
        .or_else(|| filled(data, "lastSessionId"))
        .unwrap_or_default()
}

fn lane(card: &Value) -> Option<&Value> {
    card.get("taskLane").filter(|lane| lane.is_object())
}

fn checkpoint_node(card: &Value) -> &str {
    card.pointer("/workerCheckpoint/nodeId")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

fn run_session(card: &Value) -> &str {
    card.pointer("/verificationRun/sessionId")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

fn reported_at(card: &Value) -> &str {
    card.pointer("/report/reportedAt")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

/// Whether a card is due for reconciliation, honouring the backoff of a retry.
fn reconciliation_due(state: &Value, card: &Value, now: OffsetDateTime) -> bool {
    if column_role(state, card) != "review"
        || verification_status(card) == "running"
        || needs_human_acceptance(card)
        || !card.get("report").is_some_and(Value::is_object)
    {
        return false;
    }
    match reconciliation_status(card) {
        "queued" => true,
        "retrying" => {
            let attempts = card["reconciliation"]["attempts"].as_u64().unwrap_or(0);
            let due_since = plan_timestamp(now - retry_delay(attempts));
            text(&card["reconciliation"], "updatedAt") <= due_since.as_str()
        }
        _ => false,
    }
}

impl Core {
    /// Starts autonomous work. Safe startup leaves it off until the person resumes.
    pub fn start_orchestration(self: &Arc<Self>) {
        let _ = self.ops.core.set(Arc::downgrade(self));
        if !self.startup_recovery.safe_mode {
            self.spawn_orchestrator();
        }
    }

    fn spawn_orchestrator(self: &Arc<Self>) {
        if self.test_mode || self.ops.started.swap(true, Ordering::SeqCst) {
            return;
        }
        let weak: Weak<Self> = Arc::downgrade(self);
        let turns = self.event_gate.turns.clone();
        // The handle is not registered as a worker: this thread can own the last
        // `Arc`, and dropping that would make it join itself.
        let spawned = thread::Builder::new()
            .name("ops-orchestrator".to_string())
            .spawn(move || {
                while let Some(core) = weak.upgrade() {
                    // Counts as a call, so shutdown waits for the pass to finish.
                    let Some(call) = core.lifecycle.enter() else {
                        return;
                    };
                    core.run_ops_pass();
                    drop(call);
                    drop(core);
                    turns.wait(PASS_INTERVAL);
                }
            });
        if let Err(error) = spawned {
            self.ops.started.store(false, Ordering::SeqCst);
            self.report_problem("", "start", Some(&error.to_string()));
        }
    }

    /// Lets autonomous work begin after a safe startup.
    pub(crate) fn ops_orchestration_resume(&self, _request: NoRequest) -> Result<()> {
        if let Some(core) = self.ops.core.get().and_then(Weak::upgrade) {
            core.spawn_orchestrator();
        }
        Ok(())
    }

    /// Tells the shell about a problem once, not on every pass that meets it.
    fn report_problem(&self, project_id: &str, scope: &'static str, problem: Option<&str>) {
        let mut reported = self
            .ops
            .reported
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let key = (project_id.to_string(), scope);
        let Some(problem) = problem else {
            reported.remove(&key);
            return;
        };
        if reported.get(&key).is_some_and(|last| last == problem) {
            return;
        }
        reported.insert(key, problem.to_string());
        drop(reported);
        self.events.emit(
            "ops:scheduler-error",
            &json!({ "projectId": project_id, "message": problem }),
        );
    }

    pub(crate) fn run_ops_pass(&self) {
        let _pass = self
            .ops
            .pass
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        let projects = match self.ops_projects() {
            Ok(projects) => {
                self.report_problem("", "projects", None);
                projects
            }
            Err(error) => {
                self.report_problem("", "projects", Some(&format!("{error:#}")));
                return;
            }
        };
        for project in projects {
            if !Path::new(&project.path).is_dir() {
                continue;
            }
            let before = self.plan_revision(&project.id);
            type Step = fn(&Core, &Project) -> Result<()>;
            let steps: [(&'static str, Step); 5] = [
                ("agents", Core::settle_agents),
                ("checks", Core::settle_checks),
                ("objectives", Core::advance_objectives),
                ("reconcile", Core::reconcile_reports),
                ("start", Core::start_queued_tasks),
            ];
            for (scope, step) in steps {
                if !self.lifecycle.is_running() {
                    return;
                }
                // One failing step must not stop the rest of the project's work.
                let problem = step(self, &project).err().map(|error| format!("{error:#}"));
                self.report_problem(&project.id, scope, problem.as_deref());
            }
            if self.plan_revision(&project.id) != before {
                // Agents read their tasks from files. Keep those in step.
                let problem = self.publish_board(&project).err();
                let problem = problem.map(|error| format!("{error:#}"));
                self.report_problem(&project.id, "publish", problem.as_deref());
            }
        }
    }

    fn plan_revision(&self, project_id: &str) -> Option<u64> {
        let db = self.lock_db().ok()?;
        let record = load_project_ops_state(&db, project_id).ok()??;
        Some(record.revision)
    }

    fn publish_board(&self, project: &Project) -> Result<()> {
        sync_coordination_board(CoordinationBoardSyncRequest {
            cwd: project.path.clone(),
            callsigns: unique_callsigns(&self.agent_nodes(&project.id)?, None),
            tasks: board_tasks(&self.plan(&project.id)?),
        })?;
        Ok(())
    }

    fn ops_projects(&self) -> Result<Vec<Project>> {
        let opened = self
            .ops
            .opened_projects
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .clone();
        let db = self.lock_db()?;
        let mut statement = db.prepare_cached(
            "SELECT p.id, p.path, p.agent_access, c.adapter_id,
                    COALESCE(c.enabled = 1 AND c.paused = 0, 0)
             FROM projects p
             JOIN ops_project_states s ON s.project_id = p.id
             LEFT JOIN ops_scheduler_configs c ON c.project_id = p.id
             ORDER BY p.id",
        )?;
        let projects = statement
            .query_map([], |row| {
                Ok(Project {
                    id: row.get(0)?,
                    path: row.get(1)?,
                    full_access: row.get::<_, String>(2)? == "full",
                    adapter_id: row.get(3)?,
                    autonomous: row.get(4)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(projects
            .into_iter()
            .filter(|project| project.autonomous || opened.contains(&project.id))
            .collect())
    }

    fn plan(&self, project_id: &str) -> Result<Value> {
        let db = self.lock_db()?;
        Ok(load_project_ops_state(&db, project_id)?
            .map(|record| record.state)
            .unwrap_or_else(|| json!({ "columns": [], "cards": [] })))
    }

    /// Applies `change` to the saved Plan and tells the shell. `change` returns
    /// whether it did anything; it sees the latest Plan, so it must recheck
    /// whatever its caller decided on. The database lock spans the read and the
    /// write, and every writer in the app goes through it.
    fn update_plan(
        &self,
        project_id: &str,
        change: impl FnOnce(&mut Value) -> bool,
    ) -> Result<bool> {
        let revision = {
            let db = self.lock_db()?;
            let Some(record) = load_project_ops_state(&db, project_id)? else {
                return Ok(false);
            };
            let mut state = record.state;
            if !change(&mut state) {
                return Ok(false);
            }
            save_project_ops_state(&db, project_id, &state, Some(record.revision))?.revision
        };
        self.events.emit(
            "ops:plan-changed",
            &json!({ "projectId": project_id, "revision": revision }),
        );
        Ok(true)
    }

    fn update_card(
        &self,
        project_id: &str,
        card_id: &str,
        change: impl FnOnce(&mut Value) -> bool,
    ) -> Result<bool> {
        self.update_plan(project_id, |state| {
            card_mut(state, card_id).is_some_and(change)
        })
    }

    fn agent_nodes(&self, project_id: &str) -> Result<Vec<CanvasNodeDto>> {
        let db = self.lock_db()?;
        let mut statement = db.prepare_cached("SELECT id FROM canvases WHERE project_id = ?1")?;
        let canvases = statement
            .query_map(params![project_id], |row| row.get::<_, String>(0))?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let mut nodes = Vec::new();
        for canvas_id in canvases {
            nodes.extend(
                load_nodes(&db, &canvas_id)?
                    .into_iter()
                    .filter(|node| node.kind == "agent_terminal"),
            );
        }
        Ok(nodes)
    }

    // --- Agents that stopped working ---------------------------------------

    fn finished_agent(&self, node: &CanvasNodeDto) -> Result<Option<FinishedAgent>> {
        let session_id = node_session(&node.data);
        if filled(&node.data, "taskId").is_none() || session_id.is_empty() {
            return Ok(None);
        }
        let live = self
            .lock_structured_sessions()?
            .get(session_id)
            .map(|session| session.rpc_state.clone());
        let outcome = if let Some(rpc_state) = live {
            let busy = rpc_state.is_some_and(|state| {
                state
                    .lock()
                    .unwrap_or_else(|error| error.into_inner())
                    .turn_active
            });
            if busy || has_dispatchable_prompt(&*self.lock_db()?, session_id)? {
                return Ok(None);
            }
            self.event_gate.turns.finished(session_id)
        } else {
            let db = self.lock_db()?;
            session_row(&db, session_id)?.and_then(|session| match session.status.as_str() {
                "completed" | "exited" => Some(TurnOutcome::Completed),
                "failed" | "disconnected" => Some(TurnOutcome::Failed),
                "canceled" => Some(TurnOutcome::Canceled),
                _ => None,
            })
        };
        Ok(outcome.map(|outcome| FinishedAgent {
            node: node.clone(),
            session_id: session_id.to_string(),
            outcome,
        }))
    }

    fn settle_agents(&self, project: &Project) -> Result<()> {
        let nodes = self.agent_nodes(&project.id)?;
        // Look for finished turns before reading the board. An agent reports first
        // and then stops, so any turn seen as finished has its report in the board.
        let mut finished = Vec::new();
        for node in &nodes {
            finished.extend(self.finished_agent(node)?);
        }
        self.read_board(project, &nodes)?;
        for agent in finished {
            if agent.outcome != TurnOutcome::Completed {
                self.recover_worker(project, &agent)?;
            }
        }
        for node in &nodes {
            self.close_finished_agent(project, node)?;
        }
        Ok(())
    }

    fn read_board(&self, project: &Project, nodes: &[CanvasNodeDto]) -> Result<()> {
        let plan = self.plan(&project.id)?;
        let cursors: BTreeMap<String, usize> = plan
            .get("eventCursors")
            .cloned()
            .and_then(|cursors| serde_json::from_value(cursors).ok())
            .unwrap_or_default();
        let mut response = read_coordination_board_events(CoordinationBoardEventsRequest {
            cwd: project.path.clone(),
            cursors: cursors.clone(),
        })?;
        let warnings = response.warnings.join("\n");
        self.report_problem(
            &project.id,
            "board",
            Some(warnings.as_str()).filter(|warnings| !warnings.is_empty()),
        );
        if response.events.is_empty() && response.cursors == cursors {
            return Ok(());
        }
        // Agents need not date their entries, but a report is identified by its date.
        for event in &mut response.events {
            if event.timestamp.trim().is_empty() {
                event.timestamp = at();
            }
        }
        let aliases = agent_aliases(
            nodes
                .iter()
                .map(|node| (node.id.as_str(), node.title.as_str())),
        );
        self.update_plan(&project.id, |state| {
            apply_board_events(state, &response, &aliases);
            true
        })?;
        Ok(())
    }

    fn release_lease(&self, node: &CanvasNodeDto, state: &str) -> Result<()> {
        let Some(lease_id) = filled(&node.data, "schedulerLeaseId") else {
            return Ok(());
        };
        let db = self.lock_db()?;
        close_ops_lease(&db, lease_id, state)
    }

    fn recover_worker(&self, project: &Project, agent: &FinishedAgent) -> Result<()> {
        if filled(&agent.node.data, "schedulerLeaseId").is_none() {
            return Ok(());
        }
        self.release_lease(&agent.node, "failed")?;
        // Stopping an agent is a decision; only failures are retried.
        if agent.outcome != TurnOutcome::Failed {
            return Ok(());
        }
        let task_id = text(&agent.node.data, "taskId");
        let hold = format!("scheduler:hold:{}", agent.session_id);
        let detail = format!("{} failed.", agent.node.title);
        self.update_plan(&project.id, |state| {
            if card(state, task_id)
                .is_none_or(|card| has_event(card, |event| text(event, "id") == hold))
            {
                return false;
            }
            let worker = WorkerCheckpoint {
                node_id: &agent.node.id,
                session_id: &agent.session_id,
                adapter_id: text(&agent.node.data, "adapterId"),
            };
            queue_worker_recovery(state, task_id, &worker, &detail, OffsetDateTime::now_utc())
        })?;
        Ok(())
    }

    /// Closes a task agent's pane once its turn, and everything waiting on it, is over.
    fn close_finished_agent(&self, project: &Project, node: &CanvasNodeDto) -> Result<()> {
        let data = &node.data;
        let task_id = text(data, "taskId");
        if !is_true(data, "autoCloseTaskAgent") || task_id.is_empty() {
            return Ok(());
        }
        let completed = self
            .finished_agent(node)?
            .is_some_and(|agent| agent.outcome == TurnOutcome::Completed);
        let ready = |state: &Value| {
            card(state, task_id).is_some_and(|card| {
                let reconciling = card.get("report").is_some_and(Value::is_object)
                    && !needs_human_acceptance(card)
                    && !matches!(reconciliation_status(card), "integrated" | "needs_human");
                let steering = card
                    .pointer("/steeringDirective/status")
                    .and_then(Value::as_str)
                    .is_some_and(|status| matches!(status, "queued" | "delivering" | "failed"));
                !reconciling && !steering && (completed || column_role(state, card) == "done")
            })
        };
        let mut closing = false;
        self.update_plan(&project.id, |state| {
            if !ready(state) {
                return false;
            }
            closing = true;
            let before = state.clone();
            let role = card(state, task_id)
                .map(|card| column_role(state, card).to_string())
                .unwrap_or_default();
            if !is_true(data, "preserveTaskState")
                && text(data, "taskRole") == "worker"
                && !matches!(role.as_str(), "review" | "done")
            {
                orchestrate(state, task_id, PlanAction::Review, None, &at());
            }
            if let Some(card) = card_mut(state, task_id) {
                if !card["agentStatuses"].is_object() {
                    card["agentStatuses"] = json!({});
                }
                card["agentStatuses"][&node.id] = json!("completed");
            }
            if !state["agentLabels"].is_object() {
                state["agentLabels"] = json!({});
            }
            state["agentLabels"][&node.id] = json!(node.title);
            *state != before
        })?;
        if !closing {
            return Ok(());
        }
        self.release_lease(node, "completed")?;
        let session_id = node_session(data);
        self.agent_structured_kill(SessionKillRequest {
            session_id: session_id.to_string(),
            termination_reason: Some(StructuredTerminationReason::Completed),
        })?;
        self.event_gate.turns.forget(session_id);
        self.ops
            .closed_nodes
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .insert(node.id.clone());
        self.canvas_delete_node(CanvasDeleteNodeRequest {
            node_id: node.id.clone(),
            canvas_id: Some(node.canvas_id.clone()),
            nodes: None,
            edges: None,
            selected_node_ids: None,
            focused_node_id: None,
        })?;
        self.events.emit(
            "ops:agent-closed",
            &json!({
                "projectId": project.id, "canvasId": node.canvas_id, "nodeId": node.id,
            }),
        );
        let _ = self.attachment_gc(NoRequest {});
        Ok(())
    }

    // --- Verification -------------------------------------------------------

    fn review_lane(&self, project: &Project, lane: &Value) -> Result<GitWorktreeReviewResult> {
        self.git_worktree_review(Req {
            req: GitWorktreeReviewRequest {
                project_path: project.path.clone(),
                worktree_path: text(lane, "worktreePath").to_string(),
                expected_branch: text(lane, "branch").to_string(),
                base_commit: text(lane, "baseCommit").to_string(),
            },
        })
    }

    fn settle_checks(&self, project: &Project) -> Result<()> {
        let plan = self.plan(&project.id)?;
        for card in cards(&plan) {
            if verification_status(card) != "running" || !card["report"].is_object() {
                continue;
            }
            let session_id = run_session(card);
            let session = session_row(&*self.lock_db()?, session_id)?;
            let (snapshot, exit_code, failure) = match session {
                Some(session) if session.status == "running" => continue,
                Some(session) if session.status == "completed" && session.exit_code == Some(0) => {
                    match lane(card).map(|lane| self.review_lane(project, lane)) {
                        Some(Ok(review)) => (Some(review.snapshot_id), Some(0), None),
                        Some(Err(error)) => (None, Some(0), Some(format!("{error:#}"))),
                        None => (None, Some(0), None),
                    }
                }
                Some(session)
                    if session.status == "completed"
                        || (session.status == "failed" && session.exit_code != Some(0)) =>
                {
                    (None, session.exit_code, None)
                }
                other => (
                    None,
                    other.and_then(|session| session.exit_code),
                    Some(INTERRUPTED.to_string()),
                ),
            };
            self.update_card(&project.id, text(card, "id"), |card| {
                let before = card.clone();
                finish_verification(
                    card,
                    session_id,
                    exit_code,
                    snapshot.as_deref(),
                    failure.as_deref(),
                    &at(),
                );
                *card != before
            })?;
        }
        Ok(())
    }

    fn start_check(&self, project: &Project, card: &Value) -> Result<()> {
        let card_id = text(card, "id");
        let command = text(card, "verificationCommand");
        let cwd = match lane(card) {
            Some(lane) => self.open_lane(project, lane)?.cwd,
            None => project.path.clone(),
        };
        let before = lane(card)
            .map(|lane| self.review_lane(project, lane))
            .transpose()?;
        let session = self.pty_spawn(Req {
            req: SpawnSessionRequest {
                node_id: Some(format!("ops-verification-{card_id}")),
                node_title: Some(format!("Verify · {}", text(card, "title"))),
                adapter_id: Some("generic-shell".to_string()),
                command: None,
                shell_command: Some(command.to_string()),
                args: vec![],
                cwd: Some(cwd.clone()),
                rows: Some(24),
                cols: Some(100),
            },
        })?;
        let session_id = session.id.as_str();
        let saved = self.update_card(&project.id, card_id, |latest| {
            // The person approved this command for this report, and nothing else.
            if reported_at(latest) != reported_at(card)
                || text(latest, "verificationCommand") != command
                || run_session(latest) != run_session(card)
                || latest.get("taskLane") != card.get("taskLane")
            {
                return false;
            }
            let at = at();
            let field = |key: &str| lane(card).map(|lane| text(lane, key)).unwrap_or_default();
            let mut run = json!({
                "status": "running",
                "command": command,
                "sessionId": session_id,
                "startedAt": session.started_at,
                "worktreePath": field("worktreePath"),
                "baseCommit": field("baseCommit"),
                "cwd": cwd,
            });
            if let Some(before) = &before {
                run["snapshotId"] = json!(before.snapshot_id);
            }
            latest["verificationRun"] = run;
            let attempts = latest["reconciliation"]["attempts"].as_u64().unwrap_or(0);
            set_reconciliation(
                latest,
                "queued",
                attempts,
                None,
                "Running local verification…",
                &at,
            );
            true
        });
        if !matches!(saved, Ok(true)) {
            let _ = self.session_kill(SessionKillRequest {
                session_id: session_id.to_string(),
                termination_reason: None,
            });
            saved?;
            bail!("Task changed. Review the latest command before running it.");
        }
        Ok(())
    }

    fn check_key(project: &Project, card: &Value) -> (String, String, String) {
        (
            project.id.clone(),
            project.path.clone(),
            text(card, "verificationCommand").to_string(),
        )
    }

    fn ops_project(&self, project_id: &str) -> Result<Project> {
        let db = self.lock_db()?;
        let project = load_project_dto(&db, project_id)?;
        let config = load_ops_scheduler_config(&db, project_id)?;
        Ok(Project {
            id: project.id,
            path: project.path,
            full_access: project.agent_access == "full",
            autonomous: config
                .as_ref()
                .is_some_and(|config| config.enabled && !config.paused),
            adapter_id: config.and_then(|config| config.adapter_id),
        })
    }

    pub(crate) fn ops_verification_start(
        &self,
        request: OpsVerificationStartRequest,
    ) -> Result<()> {
        let project = self.ops_project(required_field(&request.project_id, "projectId")?)?;
        let plan = self.plan(&project.id)?;
        let task = card(&plan, required_field(&request.task_id, "taskId")?)
            .ok_or_else(|| anyhow!("This task no longer exists."))?;
        if verification_status(task) == "running" {
            return Ok(());
        }
        if request.command.trim().is_empty()
            || text(task, "verificationCommand") != request.command
            || reported_at(task) != request.reported_at
            || request.reported_at.is_empty()
        {
            bail!("Task changed. Review the latest command before running it.");
        }
        self.start_check(&project, task)?;
        if request.remember {
            self.ops
                .approved_checks
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .insert(Self::check_key(&project, task));
        }
        Ok(())
    }

    pub(crate) fn ops_verification_stop(&self, request: OpsVerificationStopRequest) -> Result<()> {
        let project_id = required_field(&request.project_id, "projectId")?;
        let task_id = required_field(&request.task_id, "taskId")?;
        let session_id = required_field(&request.session_id, "sessionId")?;
        // Record the cancellation before killing the command, so that its exit
        // cannot be read as a result.
        let stopped = self.update_card(project_id, task_id, |card| {
            if verification_status(card) != "running" || run_session(card) != session_id {
                return false;
            }
            let at = at();
            card["verificationRun"]["status"] = json!("canceled");
            card["verificationRun"]["endedAt"] = json!(at);
            card["verificationRun"]["message"] = json!("Verification canceled.");
            record_verification_history(card);
            verification_intervention(card, "Verification canceled. Run the command again.", &at);
            true
        })?;
        if stopped {
            self.session_kill(SessionKillRequest {
                session_id: session_id.to_string(),
                termination_reason: None,
            })?;
        }
        Ok(())
    }

    // --- Reconciliation -----------------------------------------------------

    fn advance_objectives(&self, project: &Project) -> Result<()> {
        while self.update_plan(&project.id, |state| advance_objective(state, &at()))? {}
        Ok(())
    }

    fn reconcile_reports(&self, project: &Project) -> Result<()> {
        let mut attempted = HashSet::new();
        loop {
            // Reread every time: integrating one task changes what the next sees.
            let plan = self.plan(&project.id)?;
            let now = OffsetDateTime::now_utc();
            let Some(task) = cards(&plan).iter().find(|card| {
                reconciliation_due(&plan, card, now) && !attempted.contains(text(card, "id"))
            }) else {
                return Ok(());
            };
            let task_id = text(task, "id").to_string();
            if let Err(error) = self.reconcile_report(project, task) {
                let attempts = task["reconciliation"]["attempts"].as_u64().unwrap_or(0) + 1;
                let detail = format!("{error:#}");
                self.update_card(&project.id, &task_id, |card| {
                    set_reconciliation(card, "retrying", attempts, Some("error"), &detail, &at());
                    true
                })?;
                self.log.write(&format!("reconcile:{task_id}"), &detail);
            }
            attempted.insert(task_id);
            if !self.lifecycle.is_running() {
                return Ok(());
            }
        }
    }

    fn hold_report(&self, project: &Project, card: &Value, detail: &str) -> Result<()> {
        self.update_card(&project.id, text(card, "id"), |latest| {
            if reported_at(latest) != reported_at(card) {
                return false;
            }
            verification_intervention(latest, detail, &at());
            true
        })?;
        Ok(())
    }

    fn reconcile_report(&self, project: &Project, task: &Value) -> Result<()> {
        let task_id = text(task, "id");
        let run = task.get("verificationRun").filter(|run| run.is_object());
        let snapshot = run.and_then(|run| filled(run, "snapshotId"));
        // Only the event that finishes a legacy recovery may vouch for work that
        // was already integrated before checks were recorded.
        let recovered_legacy = lane(task).is_some()
            && task["events"]
                .as_array()
                .and_then(|events| events.last())
                .is_some_and(|event| {
                    text(event, "id").starts_with("automatic:legacy-recovery-complete:")
                });
        let elsewhere = lane(task).is_none()
            && run.is_some_and(|run| !same_path(text(run, "cwd"), &project.path));
        if !recovered_legacy && (!verification_passed(task, snapshot) || elsewhere) {
            if filled(task, "verificationCommand").is_none() {
                return self.hold_report(
                    project,
                    task,
                    "No verification command. Review the task contract.",
                );
            }
            if run.is_some() {
                return self.hold_report(
                    project,
                    task,
                    "Verification is missing, stale or unsuccessful. Run it again.",
                );
            }
            let approved = self
                .ops
                .approved_checks
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .contains(&Self::check_key(project, task));
            if !approved {
                return self.hold_report(
                    project,
                    task,
                    "Review and run the verification command before integration.",
                );
            }
            return self.start_check(project, task).or_else(|error| {
                self.hold_report(
                    project,
                    task,
                    &format!("Could not start verification: {error:#}"),
                )
            });
        }

        let attempts = task["reconciliation"]["attempts"].as_u64().unwrap_or(0) + 1;
        let unchanged = |latest: &Value| {
            reported_at(latest) == reported_at(task) && run_session(latest) == run_session(task)
        };
        let begun = self.update_card(&project.id, task_id, |latest| {
            if !unchanged(latest)
                || !(recovered_legacy || verification_passed(latest, snapshot))
                || !matches!(reconciliation_status(latest), "queued" | "retrying")
            {
                return false;
            }
            set_reconciliation(
                latest,
                "running",
                attempts,
                None,
                "Integrating worker evidence…",
                &at(),
            );
            true
        })?;
        if !begun {
            return Ok(());
        }
        let complete = |message: &str, heads: Option<(&str, &str)>| {
            self.update_plan(&project.id, |state| {
                if card(state, task_id).is_none_or(|latest| {
                    !unchanged(latest) || reconciliation_status(latest) != "running"
                }) {
                    return false;
                }
                let at = at();
                orchestrate(state, task_id, PlanAction::Approve, None, &at);
                let Some(card) = card_mut(state, task_id) else {
                    return false;
                };
                set_reconciliation(card, "integrated", attempts, None, message, &at);
                if let Some((source, target)) = heads {
                    card["reconciliation"]["sourceHead"] = json!(source);
                    card["reconciliation"]["targetHead"] = json!(target);
                }
                card["attemptCount"] = json!(0);
                if let Some(card) = card.as_object_mut() {
                    card.remove("retryAt");
                }
                append_event(
                    card,
                    json!({
                        "id": format!("reconcile:integrated:{task_id}:{at}"),
                        "kind": "completion", "timestamp": at, "message": message,
                    }),
                );
                true
            })
            .map(|_| ())
        };
        let Some(lane) = lane(task) else {
            return complete("Local verification passed in the shared checkout.", None);
        };
        let record = |status: &str, reason: &str, message: &str| {
            self.update_card(&project.id, task_id, |card| {
                let at = at();
                set_reconciliation(card, status, attempts, Some(reason), message, &at);
                card["lastNote"] = json!(message);
                append_event(
                    card,
                    json!({
                        "id": format!("reconcile:{status}:{task_id}:{at}"),
                        "kind": if status == "needs_human" { "blocker" } else { "update" },
                        "timestamp": at,
                        "message": message,
                    }),
                );
                true
            })
            .map(|_| ())
        };
        let branch = text(lane, "branch");
        if filled(lane, "closedAt").is_some() {
            return record(
                "needs_human",
                "closed_before_integration",
                &format!("Task branch {branch} was closed before its latest report could be integrated. The branch was preserved."),
            );
        }
        let result = self.git_worktree_integrate(Req {
            req: GitWorktreeIntegrateRequest {
                expected_snapshot_id: if recovered_legacy {
                    String::new()
                } else {
                    snapshot.unwrap_or_default().to_string()
                },
                project_path: project.path.clone(),
                worktree_path: text(lane, "worktreePath").to_string(),
                expected_branch: branch.to_string(),
                base_commit: text(lane, "baseCommit").to_string(),
            },
        })?;
        let heads = Some((result.source_head.as_str(), result.target_head.as_str()));
        match result.status.as_str() {
            "integrated" | "empty" => complete(&result.message, heads),
            "verification_stale" => self.hold_report(project, task, &result.message),
            "orphaned_source" if recovered_legacy || has_event(task, |event| {
                text(event, "id").starts_with("automatic:legacy-recovery-complete:")
            }) => complete(
                "Project recovery confirmed the task branch was integrated and preserved the divergent orphan directory as a separate audit artifact.",
                heads,
            ),
            "orphaned_source" => record("awaiting_repair", "legacy_recovery", &result.message),
            "target_dirty" => record("retrying", "target_dirty", &result.message),
            other => {
                let (reason, prompt) = if other == "source_dirty" {
                    ("source_dirty", format!("Reconciliation found uncommitted task changes. Inspect every staged, unstaged, and untracked file, preserve valuable work in commits on {branch}, rerun the relevant checks, and report completed again. Do not discard changes merely to clean the tree."))
                } else {
                    ("conflict", format!("Reconciliation rolled back a Git conflict while integrating {branch}. Rebase the task branch onto the current opened project branch, resolve the conflict autonomously, rerun the relevant checks, commit the resolution, and report completed again."))
                };
                record("awaiting_repair", reason, &result.message)?;
                self.repair_task(project, task, &prompt)
            }
        }
    }

    /// Sends the worker back to its task, or a new one if it is gone.
    fn repair_task(&self, project: &Project, task: &Value, prompt: &str) -> Result<()> {
        let owners = assignees(task);
        let nodes = self.agent_nodes(&project.id)?;
        for node in nodes.iter().filter(|node| owners.contains(&node.id)) {
            let session_id = node_session(&node.data);
            let idle = self.lock_structured_sessions()?.contains_key(session_id)
                && self.finished_agent(node)?.is_some();
            if !idle {
                continue;
            }
            let config = self.node_launch(project, node)?;
            let mut request = serde_json::to_value(&config)?;
            for (key, value) in [
                ("sessionId", json!(session_id)),
                ("nodeId", json!(node.id)),
                ("adapterId", json!(text(&node.data, "adapterId"))),
                ("clientPromptId", json!(Uuid::now_v7().to_string())),
                ("mode", json!("auto")),
                ("prompt", json!(prompt)),
                ("historyText", json!(prompt)),
                ("canvasId", json!(node.canvas_id)),
                ("workspacePath", json!(project.path)),
                ("taskId", json!(text(task, "id"))),
            ] {
                request[key] = value;
            }
            self.session_prompt_submit(serde_json::from_value(request)?)?;
            return Ok(());
        }
        let canvas_id = nodes
            .iter()
            .find(|node| owners.contains(&node.id))
            .map(|node| node.canvas_id.clone())
            .map_or_else(|| self.project_canvas(&project.id), Ok)?;
        self.start_agent(project, task, prompt, &canvas_id, None)
    }

    fn project_canvas(&self, project_id: &str) -> Result<String> {
        let db = self.lock_db()?;
        if let Some(config) = load_ops_scheduler_config(&db, project_id)? {
            return Ok(config.canvas_id);
        }
        load_project_canvas_order(&db, project_id)?
            .into_iter()
            .next()
            .map(|canvas| canvas.id)
            .ok_or_else(|| anyhow!("The project has no canvas."))
    }

    // --- Starting work ------------------------------------------------------

    fn start_queued_tasks(&self, project: &Project) -> Result<()> {
        if !project.autonomous {
            return Ok(());
        }
        while self.lifecycle.is_running() {
            let lease = {
                let db = self.lock_db()?;
                claim_ops_lease(&db, &project.id, "core")?
            };
            let Some(lease) = lease else { break };
            let plan = self.plan(&project.id)?;
            let started = match card(&plan, &lease.task_id) {
                Some(task) if task["workerCheckpoint"].is_object() => {
                    self.resume_worker(project, &plan, task, &lease)
                }
                Some(task) => self.start_agent(
                    project,
                    task,
                    &work_prompt(&plan, task),
                    &lease.canvas_id,
                    Some(&lease),
                ),
                None => Err(anyhow!("The task was removed.")),
            };
            let Err(error) = started else { continue };
            let detail = format!("{error:#}");
            self.log
                .write(&format!("task-start:{}", lease.task_id), &detail);
            close_ops_lease(&*self.lock_db()?, &lease.id, "released")?;
            self.update_plan(&project.id, |state| {
                let Some(latest) = card(state, &lease.task_id) else {
                    return false;
                };
                if latest["workerCheckpoint"].is_object() {
                    hold_worker_recovery(state, &lease.task_id, &detail, &at());
                } else {
                    schedule_retry(state, &lease.task_id, &detail, OffsetDateTime::now_utc());
                }
                true
            })?;
        }
        Ok(())
    }

    fn saved_profile(&self, adapter_id: &str) -> Result<Option<LaunchProfile>> {
        let db = self.lock_db()?;
        let saved = db
            .query_row(
                "SELECT value_json FROM settings WHERE key = 'agentProfiles'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .and_then(|json| serde_json::from_str::<Value>(&json).ok())
            .unwrap_or_default();
        Ok(launch_profile(&saved, adapter_id))
    }

    fn node_launch(&self, project: &Project, node: &CanvasNodeDto) -> Result<LaunchConfig> {
        let base = self.saved_profile(text(&node.data, "adapterId"))?;
        let profile = pane_profile(base, &node.data);
        Ok(launch_config(profile.as_ref(), project.full_access))
    }

    /// Fails unless the adapter is installed, signed in, and verified with exactly
    /// these launch settings: the bar the shell sets for an agent a person starts.
    fn require_ready(&self, adapter_id: &str, config: &LaunchConfig) -> Result<AdapterDto> {
        let probe_config = AdapterLaunchConfig {
            model: config.model.clone(),
            thinking: config.thinking.clone(),
            approval_policy: config.approval_policy.clone(),
        };
        let (adapter, prepared) = {
            let db = self.lock_db()?;
            let adapter = adapter_registry(&db)?
                .into_iter()
                .find(|adapter| adapter.id == adapter_id)
                .ok_or_else(|| anyhow!("The coding agent {adapter_id} is not available."))?;
            let prepared = prepare_adapter_probe(&db, adapter_id, &config.args, &probe_config)?;
            (adapter, prepared)
        };
        let not_ready = || {
            anyhow!(
                "{} is not ready. Open Settings, rescan, and complete any sign-in or verification step.",
                adapter.display_name
            )
        };
        if !adapter.enabled || !adapter.supports_structured || adapter_id == "generic-shell" {
            return Err(not_ready());
        }
        let probe = run_prepared_adapter_probe(&prepared);
        let probe = finish_adapter_probe(&*self.lock_db()?, probe, &prepared)?;
        if probe.auth_status != "authenticated"
            || probe.verification_status != "verified"
            || probe.verified_args != config.args
        {
            return Err(not_ready());
        }
        Ok(adapter)
    }

    fn open_lane(&self, project: &Project, lane: &Value) -> Result<TaskLane> {
        let branch = text(lane, "branch");
        let saved_path = text(lane, "worktreePath");
        if let Some(closed) = filled(lane, "closedAt") {
            bail!("The task worktree was removed on {closed}. Create a new task or recover branch {branch} manually.");
        }
        let (repo, relative) = resolve_git_worktree_context(Path::new(&project.path))?;
        let registered = read_worktrees(&repo)
            .into_iter()
            .find(|tree| paths_equivalent(Path::new(&tree.path), Path::new(saved_path)))
            .filter(|tree| tree.branch == branch)
            .ok_or_else(|| anyhow!("Task lane {branch} is missing or points at a different worktree. Restore {saved_path} before resuming."))?;
        let cwd = normalize_command_cwd(Path::new(&registered.path).join(relative));
        if !cwd.is_dir() || !paths_equivalent(&cwd, Path::new(text(lane, "cwd"))) {
            bail!(
                "Task lane working directory does not match its registered project-relative path: {}",
                text(lane, "cwd")
            );
        }
        Ok(TaskLane {
            cwd: cwd.to_string_lossy().to_string(),
            branch: Some(branch.to_string()),
        })
    }

    /// The task's own worktree, created on first use. Projects outside Git share
    /// their one checkout.
    fn ensure_lane(&self, project: &Project, task: &Value) -> Result<TaskLane> {
        if let Some(lane) = lane(task) {
            return self.open_lane(project, lane);
        }
        if !is_git_repo(Path::new(&project.path)) {
            return Ok(TaskLane {
                cwd: project.path.clone(),
                branch: None,
            });
        }
        let task_id = text(task, "id");
        let created = self.git_worktree_create(Req {
            req: GitWorktreeCreateRequest {
                project_path: project.path.clone(),
                branch_name: None,
                task_id: Some(task_id.to_string()),
                worktree_path: None,
            },
        })?;
        let branch = created.worktree.branch.clone();
        let saved = self.update_card(&project.id, task_id, |card| {
            let at = at();
            card["taskLane"] = json!({
                "kind": "git-worktree",
                "worktreePath": created.worktree.path,
                "cwd": created.cwd,
                "branch": branch,
                "baseCommit": created.base_commit,
            });
            append_event(
                card,
                json!({
                    "id": format!("manual:task-lane:{at}"),
                    "kind": "update",
                    "timestamp": at,
                    "message": format!("Created task worktree {branch}"),
                }),
            );
            true
        });
        if !matches!(saved, Ok(true)) {
            bail!("Task worktree {branch} was created at {}, but the task could not record it. No agent was started.", created.worktree.path);
        }
        Ok(TaskLane {
            cwd: created.cwd,
            branch: Some(branch),
        })
    }

    /// Picks the adapter and specialist for a task, falling back to the scheduler's
    /// adapter when a suggested one is unavailable. An adapter the person pinned is
    /// never swapped.
    fn choose_agent(&self, project: &Project, task: &Value) -> Result<ChosenAgent> {
        let suggestion = task
            .get("workerSpecialist")
            .filter(|suggestion| suggestion.is_object());
        let pinned = filled(task, "workerAdapterId");
        let default = project.adapter_id.as_deref().filter(|id| !id.is_empty());
        let preferred = pinned
            .or_else(|| suggestion.and_then(|suggestion| filled(suggestion, "adapterId")))
            .or(default)
            .ok_or_else(|| anyhow!("Choose a coding agent for this project in Plan."))?;
        let choose = |adapter_id: &str| -> Result<ChosenAgent> {
            let profile = self.saved_profile(adapter_id)?;
            let config = launch_config(profile.as_ref(), project.full_access);
            let adapter = self.require_ready(adapter_id, &config)?;
            let snapshot = suggestion.zip(profile).map(|(suggestion, profile)| {
                let key = format!("{}:{}:worker", project.id, text(task, "id"));
                specialist_snapshot(suggestion, adapter_id, &profile, &key)
            });
            Ok(ChosenAgent {
                adapter,
                config,
                snapshot,
                fallback: None,
            })
        };
        let error = match choose(preferred) {
            Ok(chosen) => return Ok(chosen),
            Err(error) => error,
        };
        match default {
            Some(default) if pinned.is_none() && default != preferred => {
                let mut chosen = choose(default)?;
                chosen.fallback = Some(format!(
                    " Suggested {preferred} was unavailable; used {default}."
                ));
                Ok(chosen)
            }
            _ => Err(error),
        }
    }

    fn start_agent(
        &self,
        project: &Project,
        task: &Value,
        prompt: &str,
        canvas_id: &str,
        lease: Option<&OpsTaskLease>,
    ) -> Result<()> {
        let task_id = text(task, "id");
        let chosen = self.choose_agent(project, task)?;
        let lane = self.ensure_lane(project, task)?;
        let node_id = crate::id("node");
        let nodes = self.agent_nodes(&project.id)?;
        let callsign = next_callsign(nodes.iter().map(|node| node.title.as_str()));
        let assigned = self.update_plan(&project.id, |state| {
            // Someone may have taken, paused or moved a queued task meanwhile.
            if lease.is_some()
                && card(state, task_id).is_none_or(|card| {
                    column_role(state, card) != "queued"
                        || !assignees(card).is_empty()
                        || is_true(card, "paused")
                })
            {
                return false;
            }
            let at = at();
            orchestrate(
                state,
                task_id,
                PlanAction::Assign,
                Some((&node_id, &callsign)),
                &at,
            );
            let Some(card) = card_mut(state, task_id) else {
                return false;
            };
            if lane.branch.is_none() {
                card["lastNote"] = json!("Started in the shared checkout because this project is not a Git repository.");
                append_event(
                    card,
                    json!({
                        "id": format!("manual:shared-non-git:{at}"), "kind": "update", "timestamp": at,
                        "message": "Started in shared checkout (non-Git project)",
                    }),
                );
            }
            if let Some(snapshot) = &chosen.snapshot {
                append_event(
                    card,
                    json!({
                        "id": format!("automatic:bot:{at}:{}", text(snapshot, "avatarSeed")),
                        "kind": "update",
                        "timestamp": at,
                        "message": format!(
                            "Auto-selected {} for worker.{}",
                            text(snapshot, "name"),
                            chosen.fallback.as_deref().unwrap_or_default()
                        ),
                        "botSnapshot": snapshot,
                    }),
                );
            }
            true
        })?;
        if !assigned {
            // Not a failure: whoever changed the task decides what happens next.
            if let Some(lease) = lease {
                close_ops_lease(&*self.lock_db()?, &lease.id, "released")?;
            }
            return Ok(());
        }

        let latest = self.plan(&project.id)?;
        let board = sync_coordination_board(CoordinationBoardSyncRequest {
            cwd: project.path.clone(),
            callsigns: unique_callsigns(&nodes, Some(&callsign)),
            tasks: board_tasks(&latest),
        })?;
        let instructions = standing_prompt(
            &worker_prompt(
                prompt,
                task,
                &project.path,
                &board.tasks_path,
                &board.agents_path,
                &callsign,
            ),
            chosen.snapshot.as_ref(),
        );
        let mut request = serde_json::to_value(&chosen.config)?;
        for (key, value) in [
            ("nodeId", json!(node_id)),
            ("nodeTitle", json!(callsign)),
            ("adapterId", json!(chosen.adapter.id)),
            ("intent", json!("code")),
            ("canvasId", json!(canvas_id)),
            ("taskId", json!(task_id)),
            ("taskTitle", json!(text(task, "title"))),
            ("autonomyDepth", json!(0)),
            ("cwd", json!(lane.cwd)),
            ("prompt", json!(instructions.trim())),
        ] {
            request[key] = value;
        }
        let session = self.agent_structured_spawn(Req {
            req: serde_json::from_value(request)?,
        })?;
        let at = at();
        let mut data = json!({
            "adapterId": chosen.adapter.id,
            "adapterName": chosen.adapter.display_name,
            "transport": "structured",
            "taskId": task_id,
            "taskRole": "worker",
            "autoCloseTaskAgent": true,
            "preserveTaskState": false,
            "schedulerLeaseId": lease.map(|lease| lease.id.as_str()),
            "autonomyDepth": 0,
            "specialistRolePending": false,
            "transcript": [],
        });
        if let Some(snapshot) = chosen.snapshot {
            data["botSnapshot"] = snapshot;
        }
        bind_session(&mut data, &session, prompt);
        self.place_agent(
            project,
            CanvasNodeDto {
                id: node_id,
                canvas_id: canvas_id.to_string(),
                kind: "agent_terminal".to_string(),
                title: callsign,
                x: 0.0,
                y: 0.0,
                width: 600.0,
                height: 360.0,
                z_index: nodes.iter().map(|node| node.z_index + 1).max().unwrap_or(0),
                col_span: None,
                row_span: None,
                single_pane_width: None,
                single_pane_height: None,
                data,
                created_at: at.clone(),
                updated_at: at,
            },
            &session,
        )
    }

    /// Saves the pane for a session that just started, or stops the session: an
    /// agent no pane shows could not be seen or stopped.
    fn place_agent(
        &self,
        project: &Project,
        node: CanvasNodeDto,
        session: &SessionDto,
    ) -> Result<()> {
        let saved = self
            .lock_db()
            .and_then(|db| retry_sqlite_write(|| upsert_canvas_node(&db, &node.canvas_id, &node)));
        if let Err(error) = saved {
            let _ = self.agent_structured_kill(SessionKillRequest {
                session_id: session.id.clone(),
                termination_reason: Some(StructuredTerminationReason::Canceled),
            });
            return Err(error);
        }
        self.events.emit(
            "ops:agent-started",
            &json!({
                "projectId": project.id, "canvasId": node.canvas_id, "nodeId": node.id,
                "sessionId": session.id,
            }),
        );
        Ok(())
    }

    fn resume_worker(
        &self,
        project: &Project,
        plan: &Value,
        task: &Value,
        lease: &OpsTaskLease,
    ) -> Result<()> {
        let task_id = text(task, "id");
        let saved = &task["workerCheckpoint"];
        let prior = text(saved, "sessionId");
        let mut node = self
            .agent_nodes(&project.id)?
            .into_iter()
            .find(|node| node.id == checkpoint_node(task))
            .filter(|node| {
                text(&node.data, "taskId") == task_id
                    && text(&node.data, "adapterId") == text(saved, "adapterId")
                    && node_session(&node.data) == prior
                    && node.data.pointer("/runtimeCapabilities/resume") != Some(&json!(false))
            })
            .ok_or_else(|| anyhow!("The original agent session is unavailable for recovery."))?;
        let stopped = self
            .finished_agent(&node)?
            .is_some_and(|agent| agent.outcome == TurnOutcome::Failed);
        if !stopped {
            bail!("The original agent session is unavailable for recovery.");
        }
        let undelivered = list_prompt_deliveries(&*self.lock_db()?, prior)?
            .iter()
            .any(|delivery| !matches!(delivery.state.as_str(), "canceled" | "delivered"));
        if undelivered {
            bail!("Review the prompt queue before resuming the worker.");
        }
        let config = self.node_launch(project, &node)?;
        self.require_ready(text(&node.data, "adapterId"), &config)?;
        let cwd = match lane(task) {
            Some(lane) => self.open_lane(project, lane)?.cwd,
            None => project.path.clone(),
        };
        let prompt = checkpoint_prompt(task, &work_prompt(plan, task));
        let role_pending = is_true(&node.data, "specialistRolePending");
        let snapshot = node
            .data
            .get("botSnapshot")
            .filter(|_| role_pending)
            .cloned();
        let mut request = serde_json::to_value(&config)?;
        for (key, value) in [
            ("nodeId", json!(node.id)),
            ("nodeTitle", json!(node.title)),
            ("adapterId", json!(text(&node.data, "adapterId"))),
            ("intent", json!("code")),
            ("canvasId", json!(node.canvas_id)),
            ("taskId", json!(task_id)),
            ("taskTitle", json!(text(task, "title"))),
            (
                "parentSessionId",
                json!(filled(&node.data, "parentSessionId")),
            ),
            (
                "autonomyDepth",
                json!(node.data["autonomyDepth"].as_u64().unwrap_or(0)),
            ),
            ("cwd", json!(cwd)),
            ("prompt", json!(standing_prompt(&prompt, snapshot.as_ref()))),
            ("resumeSessionId", json!(prior)),
        ] {
            request[key] = value;
        }
        let session = self.agent_structured_spawn(Req {
            req: serde_json::from_value(request)?,
        })?;
        self.event_gate.turns.forget(prior);
        node.data["schedulerLeaseId"] = json!(lease.id);
        node.data["specialistRolePending"] = json!(false);
        node.updated_at = at();
        bind_session(&mut node.data, &session, &prompt);
        let (node_id, title) = (node.id.clone(), node.title.clone());
        self.place_agent(project, node, &session)?;
        let resumed = self.update_plan(&project.id, |state| {
            let Some(card) = card_mut(state, task_id).filter(|card| {
                card.pointer("/workerCheckpoint/sessionId")
                    .and_then(Value::as_str)
                    == Some(prior)
                    && !is_true(card, "paused")
            }) else {
                return false;
            };
            record_verification_history(card);
            orchestrate(
                state,
                task_id,
                PlanAction::Resume,
                Some((&node_id, &title)),
                &at(),
            );
            true
        })?;
        if !resumed {
            let _ = self.agent_structured_kill(SessionKillRequest {
                session_id: session.id.clone(),
                termination_reason: Some(StructuredTerminationReason::Canceled),
            });
            bail!("The task changed before recovery.");
        }
        Ok(())
    }
}

struct ChosenAgent {
    adapter: AdapterDto,
    config: LaunchConfig,
    snapshot: Option<Value>,
    fallback: Option<String>,
}

fn unique_callsigns(nodes: &[CanvasNodeDto], starting: Option<&str>) -> Vec<String> {
    let mut callsigns = nodes
        .iter()
        .filter(|node| text(&node.data, "transport") == "structured")
        .map(|node| node.title.clone())
        .chain(starting.map(str::to_string))
        .collect::<Vec<_>>();
    callsigns.sort();
    callsigns.dedup();
    callsigns
}

/// Points a pane's saved data at the session now running in it.
fn bind_session(data: &mut Value, session: &SessionDto, prompt: &str) {
    let id = session.id.as_str();
    for (key, value) in [
        ("sessionId", json!(id)),
        ("status", json!("running")),
        ("cwd", json!(session.cwd)),
        ("protocol", json!(session.protocol)),
        ("runtimeCapabilities", json!(session.capabilities)),
        (
            "runtimeInstanceId",
            json!(session.runtime_instance_id.as_deref().unwrap_or(id)),
        ),
        ("intent", json!(session.intent)),
        (
            "chatPreview",
            json!(prompt.trim().chars().take(320).collect::<String>()),
        ),
    ] {
        data[key] = value;
    }
}
