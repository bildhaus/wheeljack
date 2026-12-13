use super::super::*;
use super::support::temp_dir;

fn ops_db() -> Connection {
    let db = Connection::open_in_memory().unwrap();
    run_migrations(&db).unwrap();
    db.execute(
        "INSERT INTO projects (id, name, path, created_at, updated_at)
         VALUES ('project-1', 'Project', 'C:/project', 'now', 'now')",
        [],
    )
    .unwrap();
    db.execute(
        "INSERT INTO canvases (id, project_id, name, camera_json, created_at, updated_at)
         VALUES ('canvas-1', 'project-1', 'Main', '{}', 'now', 'now')",
        [],
    )
    .unwrap();
    db
}

fn state() -> Value {
    json!({
        "columns": [
            { "id": "queued", "role": "queued" },
            { "id": "done", "role": "done" }
        ],
        "cards": [
            {
                "id": "task-1",
                "columnId": "queued",
                "assigneeIds": [],
                "dependencyIds": []
            },
            {
                "id": "task-2",
                "columnId": "queued",
                "assigneeIds": [],
                "dependencyIds": []
            }
        ]
    })
}

#[test]
fn ops_state_revisions_reject_stale_writers() {
    let db = ops_db();
    let first = save_ops_state(&db, "canvas-1", "project-1", &state(), None).unwrap();
    assert_eq!(first.revision, 1);
    let second = save_ops_state(
        &db,
        "canvas-1",
        "project-1",
        &json!({ "columns": [], "cards": [] }),
        Some(first.revision),
    )
    .unwrap();
    assert_eq!(second.revision, 2);
    assert!(save_ops_state(&db, "canvas-1", "project-1", &state(), Some(1)).is_err());
    assert_eq!(
        load_ops_state(&db, "canvas-1").unwrap().unwrap().revision,
        2
    );
}

#[test]
fn project_ops_state_is_shared_and_revision_fenced() {
    let db = ops_db();
    db.execute(
        "INSERT INTO canvases (id, project_id, name, camera_json, created_at, updated_at)
         VALUES ('canvas-2', 'project-1', 'Second', '{}', 'now', 'now')",
        [],
    )
    .unwrap();
    let first = save_project_ops_state(&db, "project-1", &state(), None).unwrap();
    assert_eq!(first.revision, 1);
    assert_eq!(
        load_project_ops_state(&db, "project-1")
            .unwrap()
            .unwrap()
            .state["cards"][0]["id"],
        "task-1"
    );
    let replacement = json!({ "columns": [], "cards": [] });
    let second =
        save_project_ops_state(&db, "project-1", &replacement, Some(first.revision)).unwrap();
    assert_eq!(second.revision, 2);
    assert!(save_project_ops_state(&db, "project-1", &state(), Some(1)).is_err());
}

#[test]
fn ops_state_save_retries_a_transient_write_lock() {
    let dir = temp_dir("ops-state-busy-retry");
    fs::create_dir_all(&dir).unwrap();
    let path = dir.join("ops.sqlite3");
    let db = open_app_connection(&path).unwrap();
    run_migrations(&db).unwrap();
    db.execute(
        "INSERT INTO projects (id, name, path, created_at, updated_at)
         VALUES ('project-1', 'Project', 'C:/project', 'now', 'now')",
        [],
    )
    .unwrap();
    db.execute(
        "INSERT INTO canvases (id, project_id, name, camera_json, created_at, updated_at)
         VALUES ('canvas-1', 'project-1', 'Main', '{}', 'now', 'now')",
        [],
    )
    .unwrap();
    db.busy_timeout(Duration::from_millis(1)).unwrap();

    let (locked_tx, locked_rx) = std::sync::mpsc::channel();
    let locker = thread::spawn(move || {
        let locker = open_app_connection(&path).unwrap();
        let tx = Transaction::new_unchecked(&locker, TransactionBehavior::Immediate).unwrap();
        locked_tx.send(()).unwrap();
        thread::sleep(Duration::from_millis(120));
        tx.commit().unwrap();
    });
    locked_rx.recv().unwrap();

    let saved = save_ops_state(&db, "canvas-1", "project-1", &state(), None).unwrap();
    locker.join().unwrap();
    assert_eq!(saved.revision, 1);
}

#[test]
fn ops_scheduler_leases_tasks_once_with_pause_and_concurrency() {
    let db = ops_db();
    save_ops_state(&db, "canvas-1", "project-1", &state(), None).unwrap();
    configure_ops_scheduler(
        &db,
        "project-1",
        "canvas-1",
        true,
        false,
        2,
        Some("codex-cli"),
    )
    .unwrap();

    let created = tick_ops_scheduler(&db).unwrap();
    assert_eq!(created.len(), 2);
    assert_ne!(created[0].task_id, created[1].task_id);
    assert!(tick_ops_scheduler(&db).unwrap().is_empty());

    let first = claim_ops_lease(&db, "project-1", "owner-1")
        .unwrap()
        .unwrap();
    let second = claim_ops_lease(&db, "project-1", "owner-1")
        .unwrap()
        .unwrap();
    assert_ne!(first.task_id, second.task_id);
    assert!(claim_ops_lease(&db, "project-1", "owner-1")
        .unwrap()
        .is_none());
    heartbeat_ops_lease(&db, &first.id, "owner-1").unwrap();
    assert!(heartbeat_ops_lease(&db, &first.id, "wrong-owner").is_err());

    configure_ops_scheduler(
        &db,
        "project-1",
        "canvas-1",
        true,
        true,
        2,
        Some("codex-cli"),
    )
    .unwrap();
    finish_ops_lease(&db, &first.id, "owner-1", "completed").unwrap();
    finish_ops_lease(&db, &second.id, "owner-1", "released").unwrap();
    assert!(tick_ops_scheduler(&db).unwrap().is_empty());

    configure_ops_scheduler(
        &db,
        "project-1",
        "canvas-1",
        true,
        false,
        2,
        Some("codex-cli"),
    )
    .unwrap();
    assert_eq!(tick_ops_scheduler(&db).unwrap().len(), 2);
    configure_ops_scheduler(
        &db,
        "project-1",
        "canvas-1",
        true,
        true,
        2,
        Some("codex-cli"),
    )
    .unwrap();
    assert!(claim_ops_lease(&db, "project-1", "owner-1")
        .unwrap()
        .is_none());
    let pending: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM ops_task_leases WHERE state = 'pending'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(pending, 0);
}

#[test]
fn ops_scheduler_recovers_a_lease_owned_by_a_previous_process() {
    let db = ops_db();
    save_project_ops_state(&db, "project-1", &state(), None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 1, None).unwrap();
    let lease = claim_ops_lease(&db, "project-1", "old-process")
        .unwrap()
        .unwrap();

    assert!(finish_ops_lease(&db, &lease.id, "new-process", "failed").is_err());
    let recovered = recover_ops_lease(&db, &lease.id, "failed").unwrap();
    assert_eq!(recovered.state, "failed");
    assert!(recover_ops_lease(&db, &lease.id, "failed").is_err());
}

fn overdue(db: &Connection, lease_id: &str) {
    db.execute(
        "UPDATE ops_task_leases SET expires_at = '2000-01-01T00:00:00Z' WHERE id = ?1",
        params![lease_id],
    )
    .unwrap();
}

fn lease_state(db: &Connection, lease_id: &str) -> String {
    db.query_row(
        "SELECT state FROM ops_task_leases WHERE id = ?1",
        params![lease_id],
        |row| row.get(0),
    )
    .unwrap()
}

// A reloaded WebView cannot heartbeat the leases its previous instance claimed.
// The lease must still hold while its agent runs, or the freed slot lets the
// scheduler exceed the concurrency limit.
#[test]
fn ops_scheduler_keeps_a_lease_alive_while_its_agent_session_runs() {
    let db = ops_db();
    save_project_ops_state(&db, "project-1", &state(), None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 1, None).unwrap();
    let lease = claim_ops_lease(&db, "project-1", "webview-before-reload")
        .unwrap()
        .unwrap();
    db.execute(
        "INSERT INTO nodes (id, canvas_id, kind, title, x, y, width, height, z_index, data_json, created_at, updated_at)
         VALUES ('agent-node', 'canvas-1', 'agent_terminal', 'Agent', 0, 0, 1, 1, 1, ?1, 'now', 'now')",
        params![json!({ "schedulerLeaseId": lease.id }).to_string()],
    )
    .unwrap();
    db.execute(
        "INSERT INTO sessions (id, node_id, adapter_id, command_json, cwd, status, created_at, updated_at)
         VALUES ('agent-session', 'agent-node', 'codex-cli', '[]', 'C:/project', 'running', 'now', 'now')",
        [],
    )
    .unwrap();

    // No heartbeat arrived in time, but the agent is still working.
    overdue(&db, &lease.id);
    let result = preview(&db, state());
    assert_eq!(result.claimed_task_ids, [lease.task_id]);
    assert!(result.starts.is_empty());
    assert!(tick_ops_scheduler(&db).unwrap().is_empty());
    assert_eq!(lease_state(&db, &lease.id), "claimed");
    assert!(claim_ops_lease(&db, "project-1", "webview-after-reload")
        .unwrap()
        .is_none());

    // Once the session ends, the lease is only as alive as its heartbeats.
    db.execute(
        "UPDATE sessions SET status = 'completed' WHERE id = 'agent-session'",
        [],
    )
    .unwrap();
    overdue(&db, &lease.id);
    let offered = tick_ops_scheduler(&db).unwrap();
    assert_eq!(lease_state(&db, &lease.id), "expired");
    assert_eq!(offered.len(), 1);
}

#[test]
fn ops_scheduler_does_not_extend_a_lease_for_another_panes_session() {
    let db = ops_db();
    save_project_ops_state(&db, "project-1", &state(), None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 1, None).unwrap();
    let lease = claim_ops_lease(&db, "project-1", "webview")
        .unwrap()
        .unwrap();
    db.execute(
        "INSERT INTO nodes (id, canvas_id, kind, title, x, y, width, height, z_index, data_json, created_at, updated_at)
         VALUES ('other-node', 'canvas-1', 'agent_terminal', 'Other', 0, 0, 1, 1, 1, '{\"schedulerLeaseId\":\"another-lease\"}', 'now', 'now')",
        [],
    )
    .unwrap();
    db.execute(
        "INSERT INTO sessions (id, node_id, adapter_id, command_json, cwd, status, created_at, updated_at)
         VALUES ('other-session', 'other-node', 'codex-cli', '[]', 'C:/project', 'running', 'now', 'now')",
        [],
    )
    .unwrap();

    overdue(&db, &lease.id);
    tick_ops_scheduler(&db).unwrap();
    assert_eq!(lease_state(&db, &lease.id), "expired");
}

#[test]
fn ops_scheduler_never_leases_objective_cards() {
    let db = ops_db();
    let objective_state = json!({
        "columns": [
            { "id": "queued", "role": "queued" },
            { "id": "done", "role": "done" }
        ],
        "cards": [
            { "id": "objective", "kind": "objective", "columnId": "queued", "assigneeIds": [] },
            { "id": "child", "kind": "task", "parentId": "objective", "columnId": "queued", "assigneeIds": [] }
        ]
    });
    save_project_ops_state(&db, "project-1", &objective_state, None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 2, None).unwrap();

    let leases = tick_ops_scheduler(&db).unwrap();
    assert_eq!(leases.len(), 1);
    assert_eq!(leases[0].task_id, "child");
}

#[test]
fn ops_scheduler_releases_pending_leases_for_deleted_tasks() {
    let db = ops_db();
    save_ops_state(&db, "canvas-1", "project-1", &state(), None).unwrap();
    configure_ops_scheduler(
        &db,
        "project-1",
        "canvas-1",
        true,
        false,
        2,
        Some("codex-cli"),
    )
    .unwrap();

    let created = tick_ops_scheduler(&db).unwrap();
    let deleted_task_id = created[0].task_id.clone();
    let deleted_lease_id = created[0].id.clone();
    let mut updated_state = state();
    updated_state["cards"]
        .as_array_mut()
        .unwrap()
        .retain(|card| card["id"] != deleted_task_id);
    save_ops_state(&db, "canvas-1", "project-1", &updated_state, Some(1)).unwrap();

    let claimed = claim_ops_lease(&db, "project-1", "owner-1")
        .unwrap()
        .unwrap();
    assert_ne!(claimed.task_id, deleted_task_id);
    let deleted_lease_state: String = db
        .query_row(
            "SELECT state FROM ops_task_leases WHERE id = ?1",
            params![deleted_lease_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(deleted_lease_state, "released");
}

#[test]
fn ops_scheduler_revalidates_pending_leases_before_claim() {
    let db = ops_db();
    save_ops_state(&db, "canvas-1", "project-1", &state(), None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 2, None).unwrap();
    let created = tick_ops_scheduler(&db).unwrap();
    let paused_task_id = created[0].task_id.clone();
    let paused_lease_id = created[0].id.clone();
    let mut updated_state = state();
    updated_state["cards"]
        .as_array_mut()
        .unwrap()
        .iter_mut()
        .find(|card| card["id"] == paused_task_id)
        .unwrap()["paused"] = json!(true);
    save_ops_state(&db, "canvas-1", "project-1", &updated_state, Some(1)).unwrap();

    let claimed = claim_ops_lease(&db, "project-1", "owner-1")
        .unwrap()
        .unwrap();
    assert_ne!(claimed.task_id, paused_task_id);
    let paused_lease_state: String = db
        .query_row(
            "SELECT state FROM ops_task_leases WHERE id = ?1",
            params![paused_lease_id],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(paused_lease_state, "released");
}

#[test]
fn ops_scheduler_releases_pending_leases_when_the_active_canvas_changes() {
    let db = ops_db();
    db.execute(
        "INSERT INTO canvases (id, project_id, name, camera_json, created_at, updated_at)
         VALUES ('canvas-2', 'project-1', 'Second', '{}', 'now', 'now')",
        [],
    )
    .unwrap();
    save_ops_state(&db, "canvas-1", "project-1", &state(), None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 2, None).unwrap();
    assert_eq!(tick_ops_scheduler(&db).unwrap().len(), 2);

    configure_ops_scheduler(&db, "project-1", "canvas-2", true, false, 2, None).unwrap();
    let pending_old_canvas: i64 = db
        .query_row(
            "SELECT COUNT(*) FROM ops_task_leases
             WHERE state = 'pending' AND canvas_id = 'canvas-1'",
            [],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(pending_old_canvas, 0);
    assert!(tick_ops_scheduler(&db)
        .unwrap()
        .iter()
        .all(|lease| lease.canvas_id == "canvas-2"));
}

#[test]
fn ops_scheduler_blocks_only_hard_dependencies_and_future_retries() {
    let db = ops_db();
    let state = json!({
        "columns": [
            { "id": "queued", "role": "queued" },
            { "id": "done", "role": "done" }
        ],
        "cards": [
            { "id": "upstream", "columnId": "queued", "assigneeIds": [] },
            {
                "id": "soft-dependent",
                "columnId": "queued",
                "assigneeIds": [],
                "dependencyIds": ["upstream"],
                "dependencyKinds": { "upstream": "soft" }
            },
            {
                "id": "hard-dependent",
                "columnId": "queued",
                "assigneeIds": [],
                "dependencyIds": ["upstream"],
                "dependencyKinds": { "upstream": "hard" }
            },
            {
                "id": "backing-off",
                "columnId": "queued",
                "assigneeIds": [],
                "retryAt": "2999-01-01T00:00:00Z"
            },
            {
                "id": "depends-on-archived",
                "columnId": "queued",
                "assigneeIds": [],
                "dependencyIds": ["archived-upstream"],
                "dependencyKinds": { "archived-upstream": "hard" }
            }
        ],
        "archivedCards": [{ "id": "archived-upstream", "columnId": "done" }]
    });
    save_ops_state(&db, "canvas-1", "project-1", &state, None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 4, None).unwrap();

    let leases = tick_ops_scheduler(&db).unwrap();
    let task_ids = leases
        .into_iter()
        .map(|lease| lease.task_id)
        .collect::<HashSet<_>>();
    assert_eq!(
        task_ids,
        HashSet::from([
            "upstream".to_string(),
            "soft-dependent".to_string(),
            "depends-on-archived".to_string()
        ])
    );
}

fn preview(db: &Connection, state: Value) -> OpsSchedulerPreview {
    let changes = db.total_changes();
    let result = preview_ops_scheduler(
        db,
        OpsSchedulerPreviewRequest {
            project_id: "project-1".into(),
            adapter_id: "codex-cli".into(),
            concurrency_limit: 2,
            state,
        },
    )
    .unwrap();
    assert_eq!(
        db.total_changes(),
        changes,
        "preview must not write to SQLite"
    );
    result
}

#[test]
fn paused_preview_matches_real_pickup_order_and_eligibility() {
    let db = ops_db();
    let mut plan = state();
    plan["archivedCards"] = json!([{ "id": "archived" }]);
    plan["cards"] = json!([
        {"id":"parent","columnId":"queued"},
        {"id":"paused","columnId":"queued","paused":true},
        {"id":"assigned","columnId":"queued","assigneeIds":["agent"]},
        {"id":"closed","columnId":"queued","taskLane":{"closedAt":"now"}},
        {"id":"retry","columnId":"queued","retryAt":"2999-01-01T00:00:00Z"},
        {"id":"blocked","columnId":"queued","dependencyIds":["unknown"]},
        {"id":"one","parentId":"parent","columnId":"queued","dependencyIds":["archived"]},
        {"id":"two","columnId":"queued","dependencyIds":["one"],"dependencyKinds":{"one":"soft"}},
        {"id":"three","columnId":"queued","priority":"high"}
    ]);
    save_project_ops_state(&db, "project-1", &plan, None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, true, 1, Some("old")).unwrap();
    let result = preview(&db, plan);
    assert_eq!(result.starts.len(), 2);
    assert_eq!(result.waiting_task_ids, ["three"]);
    assert!(result.claimed_task_ids.is_empty());
    assert_eq!(result.starts[0].task_id, "one");
    assert_eq!(result.starts[1].task_id, "two");
    assert!(tick_ops_scheduler(&db).unwrap().is_empty());
    configure_ops_scheduler(
        &db,
        "project-1",
        "canvas-1",
        true,
        false,
        2,
        Some("codex-cli"),
    )
    .unwrap();
    for start in result.starts {
        let lease = claim_ops_lease(&db, "project-1", "owner").unwrap().unwrap();
        assert_eq!(lease.task_id, start.task_id);
        assert_eq!(lease.adapter_id, Some(start.adapter_id));
    }
}

#[test]
fn preview_preserves_pending_starts_and_ignores_ineligible_reservations() {
    let db = ops_db();
    let mut plan = state();
    save_project_ops_state(&db, "project-1", &plan, None).unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 2, Some("old")).unwrap();
    tick_ops_scheduler(&db).unwrap();
    let claimed = claim_ops_lease(&db, "project-1", "owner").unwrap().unwrap();
    configure_ops_scheduler(&db, "project-1", "canvas-1", true, false, 3, Some("new")).unwrap();
    plan["cards"]
        .as_array_mut()
        .unwrap()
        .insert(0, json!({"id":"added","columnId":"queued"}));
    let result = preview(&db, plan.clone());
    assert_eq!(result.claimed_task_ids, [claimed.task_id]);
    assert_eq!(result.starts.len(), 2);
    assert_eq!(result.starts[0].adapter_id, "old");
    assert_eq!(result.starts[1].task_id, "added");
    assert_eq!(result.starts[1].adapter_id, "new");
    plan["cards"]
        .as_array_mut()
        .unwrap()
        .retain(|c| c["id"] != result.starts[0].task_id);
    let edited = preview(&db, plan);
    assert_eq!(edited.starts.len(), 1);
    assert_eq!(edited.starts[0].task_id, "added");
}

#[test]
fn run_history_scopes_sessions_to_the_project_without_requiring_live_nodes() {
    let db = ops_db();
    db.execute_batch(
        r#"INSERT INTO projects (id, name, path, created_at, updated_at)
             VALUES ('other', 'Other', '/other', 'now', 'now');
           INSERT INTO canvases (id, project_id, name, camera_json, created_at, updated_at)
             VALUES ('second', 'project-1', 'Second', '{}', 'now', 'now'),
                    ('outside', 'other', 'Other', '{}', 'now', 'now');"#,
    )
    .unwrap();
    for (id, canvas, source, task) in [
        ("z", "canvas-1", "structured_agent", "task"),
        ("a", "second", "structured_agent", "task"),
        ("other", "outside", "structured_agent", "task"),
        ("shell", "canvas-1", "pty", "task"),
        ("chat", "canvas-1", "structured_agent", ""),
    ] {
        db.execute(
            "INSERT INTO sessions (id, node_id, node_title, adapter_id, command_json, cwd, status, created_at, updated_at)
             VALUES (?1, 'deleted', 'Builder', 'codex-cli', ?2, '/private', 'running', '2026-08-01T00:00:00Z', 'now')",
            params![id, json!({"canvasId":canvas, "source":source, "taskId":task, "args":["private"]}).to_string()],
        ).unwrap();
    }
    let before = db.total_changes();
    let rows = load_ops_run_history(&db, "project-1").unwrap();
    assert_eq!(db.total_changes(), before);
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[1].session_id, "z");
    assert_eq!(
        serde_json::to_value(&rows[0]).unwrap(),
        json!({
            "sessionId": "a", "nodeId": "deleted", "agentName": "Builder", "taskId": "task",
            "adapterId": "codex-cli", "cwd": "/private", "startedAt": "2026-08-01T00:00:00Z", "status": "running"
        })
    );
}

#[test]
fn run_history_sums_observed_tokens_for_each_attempt_and_preserves_measured_zero() {
    let db = ops_db();
    db.execute_batch(
        r#"INSERT INTO sessions (id, node_id, adapter_id, command_json, cwd, status, started_at, ended_at, exit_code, created_at, updated_at)
             VALUES ('failed', 'worker', 'codex-cli', '{"source":"structured_agent","taskId":"task","canvasId":"canvas-1"}',
                     '/repo', 'failed', '2026-08-01T01:00:00Z', '2026-08-01T01:10:00Z', 17, 'now', 'now'),
                    ('retry', 'worker', 'codex-cli', '{"source":"structured_agent","taskId":"task","canvasId":"canvas-1","resumedFromSessionId":"failed","taskTitle":"Original task"}',
                     '/repo', 'completed', '2026-08-01T02:00:00Z', '2026-08-01T02:10:00Z', 0, 'now', 'now');"#,
    ).unwrap();
    for (id, key, input, output) in [
        ("failed", "1", 4, 1),
        ("failed", "2", 6, 2),
        ("retry", "1", 5, 0),
    ] {
        db.execute(
            "INSERT INTO usage_records (session_id, source_event_key, adapter_id, provider_id, node_id, node_title, cwd,
               occurred_at, input_tokens, output_tokens, cost_source, billing_classification, created_at, updated_at)
             VALUES (?1, ?2, 'codex-cli', 'openai', 'worker', 'Worker', '/repo',
               'now', ?3, ?4, 'unpriced', 'subscription', 'now', 'now')",
            params![id, key, input, output],
        ).unwrap();
    }
    let rows = load_ops_run_history(&db, "project-1").unwrap();
    assert_eq!(rows.len(), 2);
    assert_eq!(rows[0].exit_code, Some(17));
    assert_eq!(rows[0].ended_at.as_deref(), Some("2026-08-01T01:10:00Z"));
    assert_eq!(
        (rows[0].input_tokens, rows[0].output_tokens),
        (Some(10), Some(3))
    );
    assert_eq!(
        (rows[1].input_tokens, rows[1].output_tokens),
        (Some(5), Some(0))
    );
    assert_eq!(rows[1].resumed_from_session_id.as_deref(), Some("failed"));
    assert_eq!(rows[1].task_title.as_deref(), Some("Original task"));
}
