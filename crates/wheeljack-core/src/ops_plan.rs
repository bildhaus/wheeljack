//! Pure transitions on a project's Plan document.
//!
//! The Plan is stored as JSON whose schema the shell owns, so these functions read
//! and patch `Value`s and leave every field they do not know about alone. None of
//! them touch the database, the clock or the filesystem: callers pass `at`.
//!
//! The shell applies the same assignment rules to actions a person takes. Both
//! sides replay `tests/fixtures/ops_plan.json`, so a rule changed on only one side
//! fails a test.

use super::*;

const MAX_TASK_EVENTS: usize = 80;
const REPORT_MARKER: &str = "wheeljack.report ";
const CONTRACT_MARKER: &str = "wheeljack.ops_contract ";

/// Milliseconds and a `Z` suffix, matching the shell's `Date.toISOString()`.
pub(crate) fn plan_timestamp(at: OffsetDateTime) -> String {
    let at = at.to_offset(time::UtcOffset::UTC);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        at.year(),
        u8::from(at.month()),
        at.day(),
        at.hour(),
        at.minute(),
        at.second(),
        at.millisecond()
    )
}

pub(crate) fn text<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or_default()
}

/// A string field that is present and not blank.
pub(crate) fn filled<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    Some(text(value, key)).filter(|value| !value.trim().is_empty())
}

pub(crate) fn is_true(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool) == Some(true)
}

fn present(value: &Value, key: &str) -> bool {
    value.get(key).is_some_and(|field| !field.is_null())
}

/// Sets a field, or removes it for `None`: the shell's `undefined`.
fn set(value: &mut Value, key: &str, next: Option<Value>) {
    let Some(object) = value.as_object_mut() else {
        return;
    };
    match next {
        Some(next) => object.insert(key.to_string(), next),
        None => object.remove(key),
    };
}

fn clear(value: &mut Value, keys: &[&str]) {
    for key in keys {
        set(value, key, None);
    }
}

fn strings(value: &Value, key: &str) -> Vec<String> {
    value
        .get(key)
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect()
}

fn unique(values: impl IntoIterator<Item = String>) -> Vec<String> {
    let mut seen = HashSet::new();
    values
        .into_iter()
        .filter(|value| seen.insert(value.clone()))
        .collect()
}

fn array<'a>(state: &'a Value, key: &str) -> &'a [Value] {
    state
        .get(key)
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .unwrap_or_default()
}

pub(crate) fn cards(state: &Value) -> &[Value] {
    array(state, "cards")
}

pub(crate) fn card<'a>(state: &'a Value, card_id: &str) -> Option<&'a Value> {
    cards(state).iter().find(|card| text(card, "id") == card_id)
}

pub(crate) fn card_mut<'a>(state: &'a mut Value, card_id: &str) -> Option<&'a mut Value> {
    state
        .get_mut("cards")?
        .as_array_mut()?
        .iter_mut()
        .find(|card| text(card, "id") == card_id)
}

pub(crate) fn column_for_role(state: &Value, role: &str) -> String {
    let columns = array(state, "columns");
    columns
        .iter()
        .find(|column| text(column, "role") == role)
        .or_else(|| columns.first())
        .map(|column| text(column, "id").to_string())
        .unwrap_or_else(|| role.to_string())
}

pub(crate) fn column_role<'a>(state: &'a Value, card: &Value) -> &'a str {
    array(state, "columns")
        .iter()
        .find(|column| text(column, "id") == text(card, "columnId"))
        .map(|column| text(column, "role"))
        .unwrap_or_default()
}

pub(crate) fn assignees(card: &Value) -> Vec<String> {
    strings(card, "assigneeIds")
}

pub(crate) fn reconciliation_status(card: &Value) -> &str {
    card.pointer("/reconciliation/status")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

pub(crate) fn verification_status(card: &Value) -> &str {
    card.pointer("/verificationRun/status")
        .and_then(Value::as_str)
        .unwrap_or_default()
}

fn attempts(card: &Value) -> u64 {
    card.pointer("/reconciliation/attempts")
        .and_then(Value::as_u64)
        .unwrap_or(0)
}

pub(crate) fn needs_human_acceptance(card: &Value) -> bool {
    text(card, "reviewPolicy") == "human"
        && card
            .pointer("/verificationRun/humanAcceptedAt")
            .and_then(Value::as_str)
            .is_none()
}

pub(crate) fn append_event(card: &mut Value, event: Value) {
    let mut events = card
        .get("events")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    if events
        .iter()
        .any(|item| text(item, "id") == text(&event, "id"))
    {
        return;
    }
    events.push(event);
    let excess = events.len().saturating_sub(MAX_TASK_EVENTS);
    events.drain(..excess);
    set(card, "events", Some(Value::Array(events)));
}

pub(crate) fn has_event(card: &Value, matches: impl Fn(&Value) -> bool) -> bool {
    array(card, "events").iter().any(matches)
}

pub(crate) fn set_reconciliation(
    card: &mut Value,
    status: &str,
    attempts: u64,
    reason: Option<&str>,
    message: &str,
    at: &str,
) {
    let mut next = json!({
        "status": status, "attempts": attempts, "message": message, "updatedAt": at,
    });
    set(&mut next, "reason", reason.map(|reason| json!(reason)));
    set(card, "reconciliation", Some(next));
}

pub(crate) fn retry_delay(attempts: u64) -> Duration {
    if attempts < 5 {
        Duration::from_millis(1_000 * (1 << attempts.saturating_sub(1)))
            .min(Duration::from_secs(30))
    } else {
        Duration::from_secs(300)
    }
}

fn after(at: OffsetDateTime, delay: Duration) -> String {
    plan_timestamp(at + delay)
}

pub(crate) fn record_verification_history(card: &mut Value) {
    let Some(run) = card.get("verificationRun").filter(|run| run.is_object()) else {
        return;
    };
    let status = text(run, "status");
    if status == "running" {
        return;
    }
    let session_id = text(run, "sessionId");
    let exit = run
        .get("exitCode")
        .and_then(Value::as_i64)
        .map(|code| format!(" (exit {code})"))
        .unwrap_or_default();
    let snapshot = filled(run, "snapshotId")
        .map(|snapshot| format!(" · {snapshot}"))
        .unwrap_or_default();
    let event = json!({
        "id": format!("verification:{session_id}"),
        "kind": "update",
        "timestamp": run.get("endedAt").and_then(Value::as_str).unwrap_or(text(run, "startedAt")),
        "runId": session_id,
        "status": status,
        "message": format!("{} — {status}{exit}{snapshot}", text(run, "command")),
    });
    append_event(card, event);
}

/// Ownership changes the core makes on its own. `complete`, `pause` and `transfer`
/// are only ever a person's decision, so they exist in the shell alone.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum PlanAction {
    Assign,
    Resume,
    Review,
    Release,
    Approve,
}

impl PlanAction {
    fn as_str(self) -> &'static str {
        match self {
            Self::Assign => "assign",
            Self::Resume => "resume",
            Self::Review => "review",
            Self::Release => "release",
            Self::Approve => "approve",
        }
    }
}

pub(crate) fn orchestrate(
    state: &mut Value,
    card_id: &str,
    action: PlanAction,
    agent: Option<(&str, &str)>,
    at: &str,
) {
    let active = column_for_role(state, "active");
    let review = column_for_role(state, "review");
    let queued = column_for_role(state, "queued");
    let done = column_for_role(state, "done");
    let Some(card) = card_mut(state, card_id) else {
        return;
    };
    let agent_id = agent.map(|(id, _)| id);
    let label = agent.map(|(id, label)| if label.is_empty() { id } else { label });
    let mut event = json!({
        "id": format!("manual:{}:{at}:{}", action.as_str(), agent_id.unwrap_or_default()),
        "timestamp": at,
    });
    set(&mut event, "targetId", agent_id.map(|id| json!(id)));
    let statuses = |card: &Value, status: &str| {
        Value::Object(
            card.get("agentStatuses")
                .and_then(Value::as_object)
                .into_iter()
                .flatten()
                .map(|(id, _)| (id.clone(), json!(status)))
                .collect(),
        )
    };
    let (kind, message) = match action {
        PlanAction::Assign | PlanAction::Resume => {
            set(card, "columnId", Some(json!(active)));
            if let Some(id) = agent_id {
                set(card, "assigneeIds", Some(json!([id])));
                set(card, "agentStatuses", Some(json!({ id: "assigned" })));
            }
            if let Some(label) = label {
                set(card, "assignee", Some(json!(label)));
            }
            if filled(card, "startedAt").is_none() {
                set(card, "startedAt", Some(json!(at)));
            }
            set(card, "paused", Some(json!(false)));
            clear(
                card,
                &[
                    "workerCheckpoint",
                    "completedAt",
                    "pausedAt",
                    "reviewerId",
                    "verificationRun",
                    "approvalAttempt",
                    "report",
                    "reconciliation",
                    "retryAt",
                ],
            );
            if card
                .pointer("/steeringDirective/kind")
                .and_then(Value::as_str)
                == Some("file_conflict")
            {
                clear(card, &["steeringDirective"]);
            }
            if action == PlanAction::Resume {
                ("update", "Work resumed".to_string())
            } else {
                (
                    "assignment",
                    label.map_or("Task assigned".to_string(), |label| {
                        format!("Task assigned to {label}")
                    }),
                )
            }
        }
        PlanAction::Review => {
            set(card, "columnId", Some(json!(review)));
            set(card, "reviewerId", agent_id.map(|id| json!(id)));
            set(card, "paused", Some(json!(false)));
            clear(card, &["pausedAt", "approvalAttempt"]);
            let owner = assignees(card).first().cloned();
            set(&mut event, "callsign", owner.map(|id| json!(id)));
            (
                "update",
                label.map_or("Review requested".to_string(), |label| {
                    format!("Review requested from {label}")
                }),
            )
        }
        PlanAction::Release => {
            set(card, "columnId", Some(json!(queued)));
            set(card, "assignee", Some(json!("Unassigned")));
            set(card, "assigneeIds", Some(json!([])));
            set(card, "agentStatuses", Some(json!({})));
            set(card, "paused", Some(json!(false)));
            clear(
                card,
                &[
                    "workerCheckpoint",
                    "retryAt",
                    "reviewerId",
                    "agentFiles",
                    "startedAt",
                    "completedAt",
                    "pausedAt",
                    "verificationRun",
                    "approvalAttempt",
                    "runProgress",
                    "steeringDirective",
                ],
            );
            (
                "update",
                "Returned to Ready; previous ownership released".to_string(),
            )
        }
        PlanAction::Approve => {
            let finished = statuses(card, "done");
            set(card, "columnId", Some(json!(done)));
            set(card, "agentStatuses", Some(finished));
            set(card, "completedAt", Some(json!(at)));
            set(card, "paused", Some(json!(false)));
            clear(card, &["pausedAt", "approvalAttempt"]);
            ("completion", "Reconciled and integrated".to_string())
        }
    };
    set(&mut event, "kind", Some(json!(kind)));
    set(&mut event, "message", Some(json!(message)));
    append_event(card, event);
}

// --- Agent board events -----------------------------------------------------

/// Maps every way an agent may name itself on the board to its pane id. A callsign
/// two panes share is ambiguous, so it maps to neither.
pub(crate) fn agent_aliases<'a>(
    agents: impl IntoIterator<Item = (&'a str, &'a str)>,
) -> HashMap<String, String> {
    let mut titles: HashMap<String, Vec<String>> = HashMap::new();
    let mut aliases = HashMap::new();
    for (id, title) in agents {
        aliases.insert(identity_key(id), id.to_string());
        titles
            .entry(identity_key(title))
            .or_default()
            .push(id.to_string());
    }
    for (title, ids) in titles {
        if let [id] = ids.as_slice() {
            aliases.insert(title, id.clone());
        }
    }
    aliases
}

fn identity_key(value: &str) -> String {
    value.trim().to_lowercase()
}

fn canonical_id(value: &str, aliases: &HashMap<String, String>) -> String {
    aliases
        .get(&identity_key(value))
        .cloned()
        .unwrap_or_else(|| value.to_string())
}

fn normalize_identities(card: &mut Value, aliases: &HashMap<String, String>) {
    let mut statuses = serde_json::Map::new();
    for (id, status) in card
        .get("agentStatuses")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        statuses.insert(canonical_id(id, aliases), status.clone());
    }
    let mut files: serde_json::Map<String, Value> = serde_json::Map::new();
    for (id, _) in card
        .get("agentFiles")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
    {
        let canonical = canonical_id(id, aliases);
        let merged = unique(
            files
                .get(&canonical)
                .map(|value| json!({ "files": value }))
                .map(|value| strings(&value, "files"))
                .unwrap_or_default()
                .into_iter()
                .chain(strings(&card["agentFiles"], id)),
        );
        files.insert(canonical, json!(merged));
    }
    let expected = unique(
        strings(card, "expectedFiles")
            .into_iter()
            .chain(all_files(&files)),
    );
    let owners = unique(assignees(card).iter().map(|id| canonical_id(id, aliases)));
    let reviewer = filled(card, "reviewerId").map(|id| json!(canonical_id(id, aliases)));
    set(card, "agentStatuses", Some(Value::Object(statuses)));
    set(card, "agentFiles", Some(Value::Object(files)));
    set(card, "expectedFiles", Some(json!(expected)));
    set(card, "assigneeIds", Some(json!(owners)));
    set(card, "reviewerId", reviewer);
    for event in card
        .get_mut("events")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        for key in ["callsign", "targetId"] {
            let canonical = filled(event, key).map(|id| json!(canonical_id(id, aliases)));
            set(event, key, canonical);
        }
    }
}

fn all_files(files: &serde_json::Map<String, Value>) -> Vec<String> {
    files
        .values()
        .filter_map(Value::as_array)
        .flatten()
        .filter_map(Value::as_str)
        .map(str::to_string)
        .collect()
}

fn truncated(value: &str, limit: usize) -> String {
    value.chars().take(limit).collect()
}

#[derive(Default)]
struct WorkerReport {
    summary: String,
    checks: Vec<String>,
    risks: Vec<String>,
    evidence: String,
}

fn parse_report(handoff: &str) -> WorkerReport {
    let mut report = WorkerReport::default();
    let mut evidence = Vec::new();
    let list = |payload: &Value, key: &str| {
        strings(payload, key)
            .iter()
            .map(|item| item.trim())
            .filter(|item| !item.is_empty())
            .map(|item| truncated(item, 500))
            .take(20)
            .collect::<Vec<_>>()
    };
    for line in handoff.lines() {
        let payload = line
            .trim_start()
            .strip_prefix(REPORT_MARKER)
            .and_then(|json| serde_json::from_str::<Value>(json).ok());
        let Some(payload) = payload else {
            evidence.push(line);
            continue;
        };
        report.summary = truncated(text(&payload, "summary").trim(), 500);
        report.checks = list(&payload, "checks");
        report.risks = list(&payload, "risks");
    }
    report.evidence = evidence.join("\n").trim().to_string();
    report
}

struct TaskContract {
    definition_of_done: String,
    constraints: String,
    verification_command: String,
}

fn parse_contract(handoff: &str, card_id: &str) -> Option<TaskContract> {
    // The first well-formed directive decides, even when it names another task.
    let contract = handoff.lines().find_map(|line| {
        let start = line.find(CONTRACT_MARKER)? + CONTRACT_MARKER.len();
        let payload = serde_json::from_str::<Value>(line[start..].trim()).ok()?;
        filled(&payload, "taskId")?;
        filled(&payload, "definitionOfDone")?;
        filled(&payload, "verificationCommand")?;
        Some(payload)
    })?;
    (text(&contract, "taskId") == card_id).then(|| TaskContract {
        definition_of_done: text(&contract, "definitionOfDone").trim().to_string(),
        constraints: text(&contract, "constraints").trim().to_string(),
        verification_command: text(&contract, "verificationCommand").trim().to_string(),
    })
}

fn status_label(status: &str) -> &'static str {
    match status {
        "queued" => "Queued",
        "running" | "in_progress" => "Working",
        "review" => "Review needed",
        "needs_input" => "Needs input",
        "blocked" => "Blocked",
        "completed" => "Completed",
        "done" => "Done",
        "failed" => "Failed",
        "disconnected" => "Disconnected",
        "paused" => "Paused",
        _ => "Updated",
    }
}

pub(crate) fn apply_board_events(
    state: &mut Value,
    response: &CoordinationBoardEventsResponse,
    aliases: &HashMap<String, String>,
) {
    if !aliases.is_empty() {
        for card in state
            .get_mut("cards")
            .and_then(Value::as_array_mut)
            .into_iter()
            .flatten()
        {
            normalize_identities(card, aliases);
        }
    }
    let columns = PlanColumns {
        queued: column_for_role(state, "queued"),
        active: column_for_role(state, "active"),
        review: column_for_role(state, "review"),
        done: column_for_role(state, "done"),
    };
    for event in &response.events {
        if let Some(card) = event
            .task_id
            .as_deref()
            .and_then(|task_id| card_mut(state, task_id))
        {
            apply_board_event(card, event, &columns, aliases);
        }
    }
    set(state, "eventCursors", Some(json!(response.cursors)));
}

struct PlanColumns {
    queued: String,
    active: String,
    review: String,
    done: String,
}

fn apply_board_event(
    card: &mut Value,
    event: &CoordinationBoardEventDto,
    columns: &PlanColumns,
    aliases: &HashMap<String, String>,
) {
    let status = event.status.as_str();
    let at = event.timestamp.as_str();
    let agent = canonical_id(&event.callsign, aliases);
    let card_id = text(card, "id").to_string();
    let handoff = event.handoff.as_deref().unwrap_or_default();
    let note = event.note.as_deref().filter(|note| !note.is_empty());
    let reported = matches!(status, "completed" | "done");
    let working = matches!(status, "running" | "in_progress");
    let contract = reported
        .then(|| parse_contract(handoff, &card_id))
        .flatten();
    let worker_report = if contract.is_some() {
        let without_contract = handoff
            .lines()
            .filter(|line| !line.contains(CONTRACT_MARKER))
            .collect::<Vec<_>>()
            .join("\n");
        parse_report(without_contract.trim())
    } else {
        parse_report(handoff)
    };
    let evidence = Some(worker_report.evidence.as_str()).filter(|text| !text.is_empty());

    let cleanup_needs_integration = card
        .pointer("/taskLane/cleanup/requiresIntegration")
        .and_then(Value::as_bool)
        == Some(true);
    let maintenance_agent = cleanup_needs_integration
        && has_event(card, |entry| {
            text(entry, "id").starts_with("manual:maintenance:") && text(entry, "targetId") == agent
        });
    let first_status = !card
        .pointer("/agentStatuses")
        .and_then(Value::as_object)
        .is_some_and(|statuses| statuses.contains_key(&agent));

    let mut statuses = card
        .get("agentStatuses")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    statuses.insert(agent.clone(), json!(status));
    let mut files = card
        .get("agentFiles")
        .and_then(Value::as_object)
        .cloned()
        .unwrap_or_default();
    files.insert(agent.clone(), json!(event.expected_files));

    let everyone = |allowed: &[&str]| {
        statuses
            .values()
            .all(|value| value.as_str().is_some_and(|value| allowed.contains(&value)))
    };
    // An agent's log can drain after its process has exited. Once its work is
    // checkpointed, late progress must not pull the task out of the queue.
    let checkpointed = card
        .pointer("/workerCheckpoint/nodeId")
        .and_then(Value::as_str)
        == Some(agent.as_str());
    let column = if checkpointed && (working || matches!(status, "failed" | "disconnected")) {
        None
    } else if matches!(
        status,
        "blocked" | "needs_input" | "failed" | "disconnected" | "review"
    ) || (status == "completed" && everyone(&["completed", "done"]))
        || (status == "done" && everyone(&["done"]))
    {
        Some(&columns.review)
    } else if status == "paused" {
        Some(&columns.queued)
    } else if working && !maintenance_agent {
        Some(&columns.active)
    } else {
        None
    };
    if let Some(column) = column {
        set(card, "columnId", Some(json!(column)));
    }

    if reported {
        if present(card, "workerCheckpoint") {
            clear(card, &["workerCheckpoint", "retryAt"]);
        }
        let summary = if worker_report.summary.is_empty() {
            let source = evidence.or(note).unwrap_or("Worker completed the task.");
            truncated(source.lines().next().unwrap_or_default(), 500)
        } else {
            worker_report.summary.clone()
        };
        set(
            card,
            "report",
            Some(json!({
                "status": "reported",
                "summary": summary,
                "evidence": evidence.or(note).unwrap_or("Worker reported completion."),
                "checks": worker_report.checks,
                "risks": worker_report.risks,
                "reportedAt": at,
                "agentId": agent,
            })),
        );
        let (next, message) = if text(card, "reviewPolicy") == "human" {
            (
                "needs_human",
                "This task explicitly requires human acceptance.",
            )
        } else {
            (
                "queued",
                "Worker evidence is ready for automatic reconciliation.",
            )
        };
        let attempts = attempts(card);
        set_reconciliation(card, next, attempts, None, message, at);
        clear(card, &["verificationRun"]);
        if cleanup_needs_integration {
            if let Some(cleanup) = card.pointer_mut("/taskLane/cleanup") {
                clear(cleanup, &["retryAt"]);
            }
        }
    }

    set(card, "agentStatuses", Some(Value::Object(statuses)));
    let expected = unique(all_files(&files));
    set(card, "expectedFiles", Some(json!(expected)));
    set(card, "agentFiles", Some(Value::Object(files)));
    if let Some(latest) = evidence.or(note) {
        set(card, "lastNote", Some(json!(latest)));
    }
    let proposed = contract
        .map(|contract| {
            [
                contract.definition_of_done,
                contract.constraints,
                contract.verification_command,
            ]
        })
        .unwrap_or_default();
    for (key, proposal) in ["definitionOfDone", "constraints", "verificationCommand"]
        .into_iter()
        .zip(proposed)
    {
        let value = match text(card, key).trim() {
            "" => proposal,
            current => current.to_string(),
        };
        set(card, key, Some(json!(value)));
    }
    if let Some(progress) = &event.progress {
        set(card, "runProgress", serde_json::to_value(progress).ok());
        if progress.current_step_id.is_none() {
            if let Some(progress) = card.get_mut("runProgress") {
                clear(progress, &["currentStepId"]);
            }
        }
    }
    clear(card, &["approvalAttempt"]);
    if working {
        if filled(card, "startedAt").is_none() {
            set(card, "startedAt", Some(json!(at)));
        }
        clear(card, &["completedAt", "pausedAt"]);
        set(card, "paused", Some(json!(false)));
    }
    if text(card, "columnId") == columns.done {
        set(card, "completedAt", Some(json!(at)));
    }
    if status == "paused" {
        set(card, "pausedAt", Some(json!(at)));
        set(card, "paused", Some(json!(true)));
    }

    let kind = if !handoff.is_empty() {
        "handoff"
    } else {
        match status {
            "blocked" | "needs_input" | "failed" | "disconnected" => "blocker",
            "review" => "review",
            "completed" | "done" => "completion",
            "paused" => "pause",
            _ if working && first_status => "assignment",
            _ => "update",
        }
    };
    let mut entry = json!({
        "id": event.id,
        "kind": kind,
        "timestamp": at,
        "message": evidence.or(note).unwrap_or(status_label(status)),
        "callsign": agent,
        "files": event.expected_files,
        "status": status,
    });
    let run_id = event.run_id.clone().or_else(|| {
        event
            .progress
            .as_ref()
            .map(|progress| progress.run_id.clone())
    });
    set(&mut entry, "runId", run_id.map(|id| json!(id)));
    append_event(card, entry);
}

// --- Recovery ---------------------------------------------------------------

/// The session a failed worker left behind.
pub(crate) struct WorkerCheckpoint<'a> {
    pub(crate) node_id: &'a str,
    pub(crate) session_id: &'a str,
    pub(crate) adapter_id: &'a str,
}

/// Returns a failed worker's task to the queue, bound to the session it should
/// resume. Leaves the task alone when someone else has since taken it over.
pub(crate) fn queue_worker_recovery(
    state: &mut Value,
    card_id: &str,
    worker: &WorkerCheckpoint<'_>,
    detail: &str,
    now: OffsetDateTime,
) -> bool {
    let queued = column_for_role(state, "queued");
    let done = column_for_role(state, "done");
    let Some(card) = card_mut(state, card_id) else {
        return false;
    };
    if filled(card, "completedAt").is_some()
        || is_true(card, "paused")
        || present(card, "report")
        || card
            .pointer("/taskLane/closedAt")
            .and_then(Value::as_str)
            .is_some()
        || verification_status(card) == "running"
        || text(card, "columnId") == done
        || assignees(card) != [worker.node_id]
    {
        return false;
    }
    let at = plan_timestamp(now);
    let attempts = card
        .get("attemptCount")
        .and_then(Value::as_u64)
        .unwrap_or(0)
        + 1;
    record_verification_history(card);
    clear(card, &["verificationRun", "approvalAttempt"]);
    set(card, "columnId", Some(json!(queued)));
    set(card, "assigneeIds", Some(json!([])));
    set(
        card,
        "workerCheckpoint",
        Some(json!({
            "nodeId": worker.node_id,
            "sessionId": worker.session_id,
            "adapterId": worker.adapter_id,
        })),
    );
    set(card, "attemptCount", Some(json!(attempts)));
    set(
        card,
        "retryAt",
        Some(json!(after(now, retry_delay(attempts)))),
    );
    set_reconciliation(card, "retrying", attempts, None, detail, &at);
    append_event(
        card,
        json!({
            "id": format!("scheduler:resume:{}", worker.session_id),
            "timestamp": at,
            "kind": "update",
            "targetId": worker.node_id,
            "message": format!("{detail} Scheduled recovery from the last session."),
        }),
    );
    true
}

/// Stops automatic recovery and hands the task to a person.
pub(crate) fn hold_worker_recovery(state: &mut Value, card_id: &str, message: &str, at: &str) {
    let active = column_for_role(state, "active");
    let Some(card) = card_mut(state, card_id) else {
        return;
    };
    let Some(checkpoint) = card
        .get("workerCheckpoint")
        .filter(|checkpoint| checkpoint.is_object())
        .cloned()
    else {
        return;
    };
    let node_id = text(&checkpoint, "nodeId");
    let attempts = card
        .get("attemptCount")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    set(card, "columnId", Some(json!(active)));
    set(card, "assigneeIds", Some(json!([node_id])));
    clear(card, &["workerCheckpoint", "retryAt"]);
    set_reconciliation(card, "needs_human", attempts, None, message, at);
    append_event(
        card,
        json!({
            "id": format!("scheduler:hold:{}", text(&checkpoint, "sessionId")),
            "timestamp": at,
            "kind": "blocker",
            "message": message,
            "targetId": node_id,
        }),
    );
}

/// Releases a task that could not start and delays its next attempt.
pub(crate) fn schedule_retry(state: &mut Value, card_id: &str, detail: &str, now: OffsetDateTime) {
    let Some(attempts) = card(state, card_id).map(|card| {
        card.get("attemptCount")
            .and_then(Value::as_u64)
            .unwrap_or(0)
            + 1
    }) else {
        return;
    };
    let at = plan_timestamp(now);
    orchestrate(state, card_id, PlanAction::Release, None, &at);
    let Some(card) = card_mut(state, card_id) else {
        return;
    };
    set(card, "attemptCount", Some(json!(attempts)));
    set(
        card,
        "retryAt",
        Some(json!(after(now, retry_delay(attempts)))),
    );
    set_reconciliation(card, "retrying", attempts, None, detail, &at);
    let note = if attempts < 5 {
        format!("Retrying autonomously after attempt {attempts}.")
    } else {
        format!("Recovery will keep retrying in the background (attempt {attempts}).")
    };
    set(card, "lastNote", Some(json!(note)));
    append_event(
        card,
        json!({
            "id": format!("scheduler:retry:{card_id}:{attempts}:{at}"),
            "kind": "update",
            "timestamp": at,
            "message": format!("Autonomous retry {attempts} scheduled"),
        }),
    );
}

pub(crate) fn checkpoint_prompt(card: &Value, contract: &str) -> String {
    let mut recorded = card.clone();
    record_verification_history(&mut recorded);
    let checks = array(&recorded, "events")
        .iter()
        .filter(|event| text(event, "id").starts_with("verification:"))
        .map(|event| text(event, "message"))
        .collect::<Vec<_>>();
    let recent = &checks[checks.len().saturating_sub(3)..];
    let progress = card
        .pointer("/runProgress/steps")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|step| format!("[{}] {}", text(step, "state"), text(step, "label")))
        .collect::<Vec<_>>()
        .join("\n");
    [
        format!(
            "Resume wheeljack task {} from the last checkpoint. Inspect existing edits before continuing. Preserve uncommitted work.",
            text(card, "id")
        ),
        contract.to_string(),
        match text(card, "lastNote") {
            "" => String::new(),
            note => format!("Last handoff: {note}"),
        },
        progress,
        if recent.is_empty() {
            String::new()
        } else {
            format!("Prior local checks (historical only):\n{}", recent.join("\n"))
        },
        "Report fresh evidence and blockers before finishing.".to_string(),
    ]
    .into_iter()
    .filter(|part| !part.is_empty())
    .collect::<Vec<_>>()
    .join("\n\n")
}

// --- Verification -----------------------------------------------------------

pub(crate) fn same_path(left: &str, right: &str) -> bool {
    let normalize = |value: &str| value.replace('\\', "/").trim_end_matches('/').to_string();
    let windows = |value: &str| {
        value.starts_with("//")
            || (value
                .as_bytes()
                .first()
                .is_some_and(u8::is_ascii_alphabetic)
                && value[1..].starts_with(":/"))
    };
    let (left, right) = (normalize(left), normalize(right));
    if left.is_empty() {
        return false;
    }
    if windows(&left) && windows(&right) {
        left.to_lowercase() == right.to_lowercase()
    } else {
        left == right
    }
}

/// Whether the recorded check passed against exactly the work in `snapshot_id`.
pub(crate) fn verification_passed(card: &Value, snapshot_id: Option<&str>) -> bool {
    let Some(run) = card.get("verificationRun").filter(|run| run.is_object()) else {
        return false;
    };
    if text(run, "status") != "passed"
        || run.get("exitCode").and_then(Value::as_i64) != Some(0)
        || filled(run, "command").is_none()
        || text(run, "command") != text(card, "verificationCommand")
    {
        return false;
    }
    let Some(lane) = card.get("taskLane").filter(|lane| lane.is_object()) else {
        return text(run, "baseCommit").is_empty() && text(run, "worktreePath").is_empty();
    };
    filled(lane, "closedAt").is_none()
        && same_path(text(run, "worktreePath"), text(lane, "worktreePath"))
        && same_path(text(run, "cwd"), text(lane, "cwd"))
        && text(run, "baseCommit") == text(lane, "baseCommit")
        && filled(run, "snapshotId").is_some()
        && filled(run, "snapshotId") == snapshot_id
}

pub(crate) fn verification_intervention(card: &mut Value, message: &str, at: &str) {
    if let Some(run) = card.get_mut("verificationRun") {
        clear(run, &["humanAcceptedAt"]);
    }
    let attempts = attempts(card);
    set_reconciliation(
        card,
        "needs_human",
        attempts,
        Some("verification"),
        message,
        at,
    );
}

pub(crate) fn finish_verification(
    card: &mut Value,
    session_id: &str,
    exit_code: Option<i64>,
    snapshot_id: Option<&str>,
    failure: Option<&str>,
    at: &str,
) {
    if !present(card, "report")
        || verification_status(card) != "running"
        || card
            .pointer("/verificationRun/sessionId")
            .and_then(Value::as_str)
            != Some(session_id)
    {
        return;
    }
    let has_lane = card.get("taskLane").is_some_and(Value::is_object);
    let Some(run) = card.get_mut("verificationRun") else {
        return;
    };
    let before = filled(run, "snapshotId").map(str::to_string);
    let changed = has_lane && exit_code == Some(0) && before.as_deref() != snapshot_id;
    let shared = !has_lane && text(run, "worktreePath").is_empty();
    let (status, message) = if let Some(failure) = failure {
        ("failed", failure.to_string())
    } else if changed {
        (
            "failed",
            "The task changed during verification. Run the command again.".to_string(),
        )
    } else {
        match exit_code {
            Some(0) if shared => (
                "passed",
                "Verification passed in the shared checkout.".to_string(),
            ),
            Some(0) if snapshot_id.is_some() => ("passed", "Verification passed.".to_string()),
            Some(0) => (
                "failed",
                "Verification failed because its Git snapshot could not be captured.".to_string(),
            ),
            Some(code) => (
                "failed",
                format!("Verification failed with exit code {code}."),
            ),
            None => (
                "failed",
                "Verification ended without an exit code.".to_string(),
            ),
        }
    };
    set(run, "status", Some(json!(status)));
    set(run, "endedAt", Some(json!(at)));
    set(run, "exitCode", exit_code.map(|code| json!(code)));
    let recorded_snapshot = (status == "passed").then_some(snapshot_id).flatten();
    set(run, "snapshotId", recorded_snapshot.map(|id| json!(id)));
    set(run, "message", Some(json!(message)));
    record_verification_history(card);
    if !verification_passed(card, snapshot_id) {
        let detail = if status == "passed" {
            "Verification is stale."
        } else {
            &message
        };
        verification_intervention(card, detail, at);
        return;
    }
    let (next, detail) = if text(card, "reviewPolicy") == "human" {
        (
            "needs_human",
            "Verification passed. Human acceptance required.",
        )
    } else {
        ("queued", "Verification passed. Ready to reconcile.")
    };
    let attempts = attempts(card);
    set_reconciliation(card, next, attempts, None, detail, at);
}

// --- Objectives -------------------------------------------------------------

/// Reports an objective once all its child tasks are done, so it reconciles like
/// any other task. Returns whether anything changed.
pub(crate) fn advance_objective(state: &mut Value, at: &str) -> bool {
    let Some(review) = array(state, "columns")
        .iter()
        .find(|column| text(column, "role") == "review")
        .map(|column| text(column, "id").to_string())
    else {
        return false;
    };
    let ready = cards(state).iter().find(|parent| {
        if present(parent, "report") || column_role(state, parent) == "done" {
            return false;
        }
        let mut children = cards(state)
            .iter()
            .filter(|child| text(child, "parentId") == text(parent, "id"))
            .peekable();
        children.peek().is_some() && children.all(|child| column_role(state, child) == "done")
    });
    let Some(parent_id) = ready.map(|parent| text(parent, "id").to_string()) else {
        return false;
    };
    let Some(card) = card_mut(state, &parent_id) else {
        return false;
    };
    set(card, "columnId", Some(json!(review)));
    set(
        card,
        "report",
        Some(json!({
            "status": "reported",
            "summary": "All child tasks were reconciled.",
            "evidence": "The objective's decomposed work completed and is ready for final reconciliation.",
            "checks": [],
            "risks": [],
            "reportedAt": at,
        })),
    );
    let next = if text(card, "reviewPolicy") == "human" {
        "needs_human"
    } else {
        "queued"
    };
    set_reconciliation(
        card,
        next,
        0,
        None,
        "Child results are ready for objective reconciliation.",
        at,
    );
    append_event(
        card,
        json!({
            "id": format!("reconcile:children:{parent_id}:{at}"),
            "kind": "completion",
            "timestamp": at,
            "message": "All child tasks reconciled",
        }),
    );
    true
}

// --- Prompts ----------------------------------------------------------------

pub(crate) fn work_prompt(state: &Value, card: &Value) -> String {
    let contract = [
        ("definitionOfDone", "Definition of done"),
        ("constraints", "Constraints"),
        ("verificationCommand", "Verification"),
    ]
    .into_iter()
    .filter(|(key, _)| !text(card, key).is_empty())
    .map(|(key, label)| format!("{label}:\n{}", text(card, key)))
    .collect::<Vec<_>>()
    .join("\n\n");
    let dependencies = strings(card, "dependencyIds")
        .iter()
        .filter_map(|id| self::card(state, id))
        .map(|dependency| text(dependency, "title"))
        .filter(|title| !title.is_empty())
        .map(|title| format!("- {title}"))
        .collect::<Vec<_>>()
        .join("\n");
    let mut prompt = format!(
        "Work on Ops task: {}\n\n{}",
        text(card, "title"),
        text(card, "detail")
    );
    if !contract.is_empty() {
        prompt.push_str(&format!("\n\n{contract}"));
    }
    if !dependencies.is_empty() {
        prompt.push_str(&format!("\n\nDependencies:\n{dependencies}"));
    }
    prompt.trim().to_string()
}

/// The coordination contract wrapped around a worker's task instruction.
pub(crate) fn worker_prompt(
    prompt: &str,
    card: &Value,
    project_path: &str,
    tasks_path: &str,
    agents_path: &str,
    callsign: &str,
) -> String {
    let id = text(card, "id");
    let separator = if agents_path.contains('\\') {
        "\\"
    } else {
        "/"
    };
    let project_separator = if project_path.ends_with(['\\', '/']) {
        ""
    } else {
        separator
    };
    let log_name = callsign
        .encode_utf16()
        .map(|unit| match u8::try_from(unit) {
            Ok(byte) if byte.is_ascii_alphanumeric() || b"._-".contains(&byte) => char::from(byte),
            _ => '-',
        })
        .collect::<String>();
    let log_name = match log_name.trim_matches(['-', '_', '.']) {
        "" => "agent",
        name => name,
    };
    let missing_contract =
        filled(card, "definitionOfDone").is_none() || filled(card, "verificationCommand").is_none();
    let or = |key: &str, fallback: &str| match text(card, key).trim() {
        "" => json!(fallback).to_string(),
        value => json!(value).to_string(),
    };
    let contract = format!(
        "{CONTRACT_MARKER}{{\"taskId\":{},\"definitionOfDone\":{},\"constraints\":{},\"verificationCommand\":{}}}",
        json!(id),
        or("definitionOfDone", "<observable completion criteria derived from the finished implementation>"),
        or("constraints", ""),
        or("verificationCommand", "<repository-valid command that verifies this implementation>"),
    );
    [
        format!("You are a fresh, dedicated worker for wheeljack task {id}: {}.", text(card, "title")),
        "Do not claim unrelated tasks or reuse this session for other work.".to_string(),
        if missing_contract {
            "Implement only this task's objective, then derive its missing verification contract from the finished implementation and repository.".to_string()
        } else {
            "Implement only this task's contract and verify the result.".to_string()
        },
        String::new(),
        "Read before acting:".to_string(),
        format!("- {tasks_path} (authoritative live task contract)"),
        format!("- {project_path}{project_separator}KANBAN.md only as optional planning context; it may be a snapshot and is never live task status"),
        format!("- Relevant peer logs under {agents_path}"),
        String::new(),
        "Coordination lifecycle:".to_string(),
        format!("- Your callsign is {callsign}. Append status events only to {agents_path}{separator}{log_name}.ndjson."),
        format!("- Each line is one JSON object with taskId {id}, callsign, task, status, expectedFiles, note, and handoff. You may also include runId and an explicit progress snapshot: {{ runId, updatedAt, currentStepId?, steps: [{{ id, label, state }}] }}, where state is pending, running, blocked, done, or failed."),
        "- Report only steps you actually know. Omit progress entirely when you cannot report it truthfully.".to_string(),
        "- Append running before work; append blocked or needs_input when stuck.".to_string(),
        format!("- If expectedFiles overlaps another active task, use list_agents and send_message to agree on one owner. The yielding agent must emit resolve_file_conflict with taskId {id} and its complete remaining files list; do not edit an overlapping file until one owner remains."),
        if missing_contract {
            format!("- Before your final response, derive the missing contract, run its verification command, commit valuable task changes when working in Git, then append completed with a handoff whose first two lines are exactly the directives below (replace placeholders); put concise evidence on following lines:\n{contract}\n{REPORT_MARKER}{{\"summary\":\"<outcome>\",\"checks\":[\"<command> — passed\"],\"risks\":[]}}")
        } else {
            format!("- Before your final response, run the relevant checks, commit valuable task changes when working in Git, then append completed with a handoff containing one exact `wheeljack.report` JSON line with summary, only checks actually run (including outcome), and known risks; for example: `{REPORT_MARKER}{{\"summary\":\"Implemented the task\",\"checks\":[\"bun test — passed\"],\"risks\":[]}}`. Put concise supporting evidence on following lines. wheeljack will reconcile and integrate the report automatically; do not request a separate reviewer unless risk requires one.")
        },
        String::new(),
        "Task instruction:".to_string(),
        prompt.trim().to_string(),
    ]
    .join("\n")
}

/// Tasks as the shared board lists them. Objectives only group other tasks.
pub(crate) fn board_tasks(state: &Value) -> Vec<CoordinationTaskDto> {
    cards(state)
        .iter()
        .filter(|card| {
            text(card, "kind") != "objective"
                && !cards(state)
                    .iter()
                    .any(|child| text(child, "parentId") == text(card, "id"))
        })
        .map(|card| CoordinationTaskDto {
            id: text(card, "id").to_string(),
            title: text(card, "title").to_string(),
            detail: text(card, "detail").to_string(),
            status: text(card, "columnId").to_string(),
            assignees: match text(card, "assignee") {
                owner if owner.eq_ignore_ascii_case("unassigned") => Vec::new(),
                owners => owners
                    .split(" / ")
                    .map(str::trim)
                    .filter(|owner| !owner.is_empty())
                    .map(str::to_string)
                    .collect(),
            },
            priority: text(card, "priority").to_string(),
        })
        .collect()
}
