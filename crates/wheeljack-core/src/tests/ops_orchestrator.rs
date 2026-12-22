//! Runs whole tasks against a stand-in agent, with no shell attached. Every project
//! here is one nobody has opened: only its scheduler is on.

use super::super::*;
use super::support::*;
use crate::ops_plan::*;
use std::os::unix::fs::PermissionsExt;

/// Speaks Claude's stream protocol. Each turn waits for a file saying how to end.
const AGENT: &str = r#"#!/bin/sh
if [ "$1" = "--version" ]; then echo 1.0; exit 0; fi
printf '{"type":"system","subtype":"init","session_id":"native-1"}\n'
while read -r line; do
  printf '%s\n' "$line" >> "$0.prompts"
  while [ ! -f "$0.outcome" ]; do sleep 0.02; done
  outcome=$(cat "$0.outcome"); rm "$0.outcome"
  if [ "$outcome" = die ]; then exit 1; fi
  printf '{"type":"result","subtype":"success","session_id":"native-1"}\n'
done
"#;

struct Fixture {
    core: Core,
    sink: Arc<RecordingSink>,
    project: PathBuf,
    agent: PathBuf,
}

impl Fixture {
    fn new(name: &str, git: bool, task: Value) -> Self {
        let init = test_init(name);
        let root = init.app_data_dir.clone();
        let sink = Arc::new(RecordingSink::default());
        let core = Core::new(init, sink.clone()).unwrap();
        let project = root.join("project");
        fs::create_dir_all(&project).unwrap();
        let project = project.canonicalize().unwrap();
        if git {
            run_git(&project, ["init", "-b", "main"]).unwrap();
            run_git(&project, ["config", "user.name", "Test"]).unwrap();
            run_git(&project, ["config", "user.email", "test@example.com"]).unwrap();
            fs::write(project.join(".gitignore"), ".wheeljack/\n").unwrap();
            run_git(&project, ["add", "."]).unwrap();
            run_git(&project, ["commit", "-m", "start"]).unwrap();
        }
        let agent = root.join("fake-agent");
        fs::write(&agent, AGENT).unwrap();
        fs::set_permissions(&agent, fs::Permissions::from_mode(0o755)).unwrap();

        let mut manifest = adapter_json(
            "fake",
            "Fake",
            &agent.to_string_lossy(),
            &agent.to_string_lossy(),
            "stdin",
        );
        manifest["supportsStructured"] = json!(true);
        manifest["streaming"] = json!({ "preferred": {
            "launchCommand": agent, "promptDelivery": "stdin", "protocol": "claude-stream-json",
            "sessionMode": "persistent-stdin", "supportsFollowUp": true,
        }});
        {
            let db = core.lock_db().unwrap();
            db.execute(
                "INSERT INTO projects (id, name, path, created_at, updated_at)
                 VALUES ('p', 'Project', ?1, 'now', 'now')",
                params![project.to_string_lossy()],
            )
            .unwrap();
            db.execute(
                "INSERT INTO canvases (id, project_id, name, camera_json, created_at, updated_at)
                 VALUES ('c', 'p', 'Main', '{\"x\":0,\"y\":0,\"scale\":1}', 'now', 'now')",
                [],
            )
            .unwrap();
            persist_adapter_manifest(&db, serde_json::from_value(manifest).unwrap()).unwrap();
            verify_fake(&db, &agent);
            let mut card = json!({
                "id": "task", "columnId": "todo", "title": "Build it", "detail": "All of it",
                "assignee": "Unassigned", "assigneeIds": [], "agentStatuses": {},
                "expectedFiles": [], "lastNote": "", "priority": "normal",
                "definitionOfDone": "done.txt exists", "constraints": "",
                "verificationCommand": "test -f done.txt",
            });
            for (key, value) in task.as_object().unwrap() {
                card[key] = value.clone();
            }
            let plan = json!({
                "version": 2,
                "columns": [
                    { "id": "todo", "title": "Ready", "role": "queued" },
                    { "id": "doing", "title": "Active", "role": "active" },
                    { "id": "check", "title": "Review", "role": "review" },
                    { "id": "done", "title": "Done", "role": "done" }
                ],
                "cards": [card], "prd": "", "tdd": "", "eventCursors": {},
            });
            save_project_ops_state(&db, "p", &plan, None).unwrap();
            configure_ops_scheduler(&db, "p", "c", true, false, 1, Some("fake")).unwrap();
        }
        Self {
            core,
            sink,
            project,
            agent,
        }
    }

    fn task(&self) -> Value {
        let db = self.core.lock_db().unwrap();
        let plan = load_project_ops_state(&db, "p").unwrap().unwrap().state;
        card(&plan, "task").unwrap().clone()
    }

    fn edit_task(&self, change: impl FnOnce(&mut Value)) {
        let db = self.core.lock_db().unwrap();
        let mut record = load_project_ops_state(&db, "p").unwrap().unwrap();
        change(card_mut(&mut record.state, "task").unwrap());
        save_project_ops_state(&db, "p", &record.state, Some(record.revision)).unwrap();
    }

    fn agents(&self) -> Vec<CanvasNodeDto> {
        load_nodes(&self.core.lock_db().unwrap(), "c").unwrap()
    }

    fn lease_states(&self) -> Vec<String> {
        let db = self.core.lock_db().unwrap();
        let mut statement = db
            .prepare("SELECT state FROM ops_task_leases ORDER BY leased_at, id")
            .unwrap();
        let states = statement.query_map([], |row| row.get(0)).unwrap();
        states.collect::<rusqlite::Result<_>>().unwrap()
    }

    fn sessions(&self) -> Vec<(String, String)> {
        let db = self.core.lock_db().unwrap();
        let mut statement = db.prepare("SELECT id, status FROM sessions").unwrap();
        let rows = statement
            .query_map([], |row| Ok((row.get(0)?, row.get(1)?)))
            .unwrap();
        rows.collect::<rusqlite::Result<_>>().unwrap()
    }

    fn events(&self, name: &str) -> Vec<Value> {
        self.sink
            .snapshot()
            .into_iter()
            .filter_map(|(event, payload)| (event == name).then_some(payload))
            .collect()
    }

    fn prompts(&self) -> String {
        fs::read_to_string(format!("{}.prompts", self.agent.display())).unwrap_or_default()
    }

    /// Passes until `done`, as the background thread would.
    fn run_until(&self, what: &str, done: impl Fn(&Self) -> bool) {
        let deadline = Instant::now() + Duration::from_secs(15);
        loop {
            self.core.run_ops_pass();
            if done(self) {
                return;
            }
            assert!(
                Instant::now() < deadline,
                "timed out waiting until {what}\n{:#}\nsessions: {:?}\nproblems: {:?}",
                self.task(),
                self.sessions(),
                self.events("ops:scheduler-error"),
            );
            thread::sleep(Duration::from_millis(30));
        }
    }

    /// The agent appends to its log exactly as its instructions tell it to.
    fn report(&self, status: &str, handoff: &str) {
        let callsign = &self.agents()[0].title;
        let instructions = self.prompts();
        let suffix = format!("/{callsign}.ndjson");
        let end = instructions.find(&suffix).unwrap() + suffix.len();
        let start = instructions[..end].rfind(' ').unwrap() + 1;
        let line = json!({
            "taskId": "task", "callsign": callsign, "task": "Build it", "status": status,
            "expectedFiles": ["done.txt"], "note": status, "handoff": handoff,
        });
        let mut log = fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&instructions[start..end])
            .unwrap();
        writeln!(log, "{line}").unwrap();
    }

    fn end_turn(&self, outcome: &str) {
        // Renamed into place, so the agent never reads a half-written file.
        let path = format!("{}.outcome", self.agent.display());
        fs::write(format!("{path}.new"), outcome).unwrap();
        fs::rename(format!("{path}.new"), path).unwrap();
    }

    fn start(&self) {
        self.run_until("the task starts", |f| !f.agents().is_empty());
        self.run_until("the agent gets its prompt", |f| !f.prompts().is_empty());
    }

    fn finish_with_file(&self) {
        let lane = self.task()["taskLane"]["cwd"].as_str().map(PathBuf::from);
        let cwd = lane.unwrap_or_else(|| self.project.clone());
        fs::write(cwd.join("done.txt"), "done").unwrap();
        if self.task()["taskLane"].is_object() {
            run_git(&cwd, ["add", "done.txt"]).unwrap();
            run_git(&cwd, ["commit", "-m", "work"]).unwrap();
        }
        self.report("completed", "Wrote done.txt");
        self.end_turn("ok");
    }

    fn approve_check(&self, remember: bool) -> Result<()> {
        let task = self.task();
        self.core
            .ops_verification_start(OpsVerificationStartRequest {
                project_id: "p".to_string(),
                task_id: "task".to_string(),
                command: text(&task, "verificationCommand").to_string(),
                reported_at: text(&task["report"], "reportedAt").to_string(),
                remember,
            })
    }
}

impl Drop for Fixture {
    fn drop(&mut self) {
        self.core.shutdown();
        let _ = fs::remove_dir_all(self.project.parent().unwrap());
    }
}

fn verify_fake(db: &Connection, agent: &Path) {
    let prepared = prepare_adapter_probe(db, "fake", &[], &AdapterLaunchConfig::default()).unwrap();
    db.execute(
        "INSERT OR REPLACE INTO adapter_verifications
         (adapter_id, executable_path, version, verified_at, verified_args_json, launch_fingerprint)
         VALUES ('fake', ?1, '1.0', 'now', '[]', ?2)",
        params![agent.to_string_lossy(), prepared.launch_fingerprint()],
    )
    .unwrap();
}

#[test]
fn a_project_nobody_opened_runs_a_task_to_an_integrated_result() {
    let fixture = Fixture::new("ops-run", true, json!({}));
    fixture.start();

    let task = fixture.task();
    let node = fixture.agents().remove(0);
    assert_eq!(text(&task, "columnId"), "doing");
    assert_eq!(task["assigneeIds"], json!([node.id]));
    assert_eq!(text(&node.data, "taskRole"), "worker");
    assert!(same_path(
        text(&node.data, "cwd"),
        text(&task["taskLane"], "cwd")
    ));
    assert_eq!(fixture.lease_states(), ["claimed"]);
    assert_eq!(
        fixture.events("ops:agent-started")[0]["nodeId"],
        json!(node.id)
    );
    assert!(fixture.prompts().contains("Work on Ops task: Build it"));

    // The report arrives, but nothing a person has not approved may run.
    fixture.finish_with_file();
    fixture.run_until("approval is needed", |f| {
        reconciliation_status(&f.task()) == "needs_human"
    });
    assert_eq!(text(&fixture.task(), "columnId"), "check");
    assert!(fixture.task()["verificationRun"].is_null());
    assert!(!fixture.project.join("done.txt").exists());

    // The agent's pane closes, and a save still in flight cannot revive it.
    fixture.run_until("the pane closes", |f| f.agents().is_empty());
    assert_eq!(fixture.lease_states(), ["completed"]);
    fixture
        .core
        .canvas_upsert_node(CanvasUpsertNodeRequest {
            canvas_id: "c".to_string(),
            node,
        })
        .unwrap();
    assert!(fixture.agents().is_empty());

    fixture.approve_check(false).unwrap();
    fixture.run_until("the work is integrated", |f| {
        reconciliation_status(&f.task()) == "integrated"
    });
    assert_eq!(text(&fixture.task(), "columnId"), "done");
    assert!(fixture.project.join("done.txt").exists());
    assert_eq!(fixture.events("ops:scheduler-error"), Vec::<Value>::new());
}

#[test]
fn an_approval_is_refused_when_the_command_changed_and_a_failed_check_never_integrates() {
    let fixture = Fixture::new("ops-check", true, json!({}));
    fixture.start();
    fixture.finish_with_file();
    fixture.run_until("approval is needed", |f| {
        reconciliation_status(&f.task()) == "needs_human"
    });
    let stale = OpsVerificationStartRequest {
        project_id: "p".to_string(),
        task_id: "task".to_string(),
        command: "true".to_string(),
        reported_at: text(&fixture.task()["report"], "reportedAt").to_string(),
        remember: true,
    };
    assert!(fixture.core.ops_verification_start(stale).is_err());

    fixture.edit_task(|task| task["verificationCommand"] = json!("exit 3"));
    fixture.approve_check(true).unwrap();
    fixture.run_until("the check fails", |f| {
        verification_status(&f.task()) == "failed"
    });
    for _ in 0..3 {
        fixture.core.run_ops_pass();
    }
    let task = fixture.task();
    assert_eq!(reconciliation_status(&task), "needs_human");
    assert_eq!(task["verificationRun"]["exitCode"], 3);
    assert!(!fixture.project.join("done.txt").exists());
}

#[test]
fn a_running_check_can_be_stopped() {
    let fixture = Fixture::new(
        "ops-stop",
        false,
        json!({ "verificationCommand": "sleep 30" }),
    );
    fixture.start();
    fixture.finish_with_file();
    fixture.run_until("approval is needed", |f| {
        reconciliation_status(&f.task()) == "needs_human"
    });
    fixture.approve_check(false).unwrap();
    let session_id = text(&fixture.task()["verificationRun"], "sessionId").to_string();
    fixture
        .core
        .ops_verification_stop(OpsVerificationStopRequest {
            project_id: "p".to_string(),
            task_id: "task".to_string(),
            session_id,
        })
        .unwrap();
    fixture.core.run_ops_pass();
    assert_eq!(verification_status(&fixture.task()), "canceled");
    assert_eq!(reconciliation_status(&fixture.task()), "needs_human");
}

#[test]
fn a_crashed_worker_resumes_its_own_session_in_its_own_worktree() {
    let fixture = Fixture::new("ops-crash", true, json!({}));
    fixture.start();
    let node = fixture.agents().remove(0);
    let lane = fixture.task()["taskLane"].clone();
    fixture.report("running", "");
    fixture.end_turn("die");
    fixture.run_until("recovery is queued", |f| {
        f.task()["workerCheckpoint"].is_object()
    });
    assert_eq!(fixture.lease_states(), ["failed"]);
    assert_eq!(fixture.task()["attemptCount"], 1);

    fixture.run_until("the worker resumes", |f| {
        f.task()["workerCheckpoint"].is_null()
    });
    let resumed = fixture.agents();
    assert_eq!(resumed.len(), 1, "recovery reuses the pane");
    assert_eq!(resumed[0].id, node.id);
    assert_ne!(resumed[0].data["sessionId"], node.data["sessionId"]);
    assert_eq!(fixture.task()["taskLane"], lane);
    fixture.run_until("the checkpoint prompt arrives", |f| {
        f.prompts().contains("from the last checkpoint")
    });

    fixture.finish_with_file();
    fixture.run_until("the resumed work is reported", |f| {
        f.task()["report"].is_object()
    });
}

fn wait_for_approval(fixture: &Fixture) {
    fixture.run_until("approval is needed", |f| {
        reconciliation_status(&f.task()) == "needs_human"
    });
}

#[test]
fn a_git_conflict_rolls_back_and_sends_an_agent_to_repair_the_branch() {
    let fixture = Fixture::new("ops-conflict", true, json!({}));
    fixture.start();
    // The same file arrives on the project's branch while the agent works.
    fs::write(fixture.project.join("done.txt"), "someone else").unwrap();
    run_git(&fixture.project, ["add", "done.txt"]).unwrap();
    run_git(&fixture.project, ["commit", "-m", "elsewhere"]).unwrap();
    fixture.finish_with_file();
    wait_for_approval(&fixture);
    fixture.run_until("the first pane closes", |f| f.agents().is_empty());
    fixture.approve_check(true).unwrap();
    fixture.run_until("a repair agent starts", |f| !f.agents().is_empty());
    let task = fixture.task();
    assert_eq!(text(&task, "columnId"), "doing");
    assert_eq!(task["assigneeIds"], json!([fixture.agents()[0].id]));
    assert_eq!(
        fs::read_to_string(fixture.project.join("done.txt")).unwrap(),
        "someone else"
    );
    fixture.run_until("the repair prompt arrives", |f| {
        f.prompts().contains("Rebase the task branch")
    });
}

#[test]
fn uncommitted_changes_in_the_project_delay_integration_without_an_agent() {
    let fixture = Fixture::new("ops-dirty", true, json!({}));
    fixture.start();
    fixture.finish_with_file();
    wait_for_approval(&fixture);
    fixture.run_until("the pane closes", |f| f.agents().is_empty());
    fs::write(fixture.project.join("draft.txt"), "mine").unwrap();
    fixture.approve_check(false).unwrap();
    fixture.run_until("integration waits", |f| {
        reconciliation_status(&f.task()) == "retrying"
    });
    assert_eq!(fixture.task()["reconciliation"]["reason"], "target_dirty");
    assert!(fixture.agents().is_empty());
    assert!(!fixture.project.join("done.txt").exists());

    fs::remove_file(fixture.project.join("draft.txt")).unwrap();
    fixture.run_until("it integrates by itself", |f| {
        reconciliation_status(&f.task()) == "integrated"
    });
}

#[test]
fn an_agent_with_direction_waiting_for_it_is_not_closed() {
    let fixture = Fixture::new("ops-steer", false, json!({}));
    fixture.start();
    fixture.edit_task(|task| {
        task["steeringDirective"] = json!({ "id": "d", "text": "Also this", "status": "queued" });
    });
    fixture.finish_with_file();
    wait_for_approval(&fixture);
    for _ in 0..3 {
        fixture.core.run_ops_pass();
    }
    assert_eq!(fixture.agents().len(), 1);
    fixture.edit_task(|task| task["steeringDirective"]["status"] = json!("canceled"));
    fixture.run_until("the pane closes", |f| f.agents().is_empty());
}

#[test]
fn a_task_whose_agent_is_not_ready_retries_later_and_says_why() {
    let fixture = Fixture::new("ops-unready", false, json!({}));
    fixture
        .core
        .lock_db()
        .unwrap()
        .execute("DELETE FROM adapter_verifications", [])
        .unwrap();
    fixture.core.run_ops_pass();
    let task = fixture.task();
    assert!(fixture.agents().is_empty());
    assert_eq!(text(&task, "columnId"), "todo");
    assert_eq!(reconciliation_status(&task), "retrying");
    assert!(text(&task["reconciliation"], "message").contains("Fake is not ready"));
    assert!(filled(&task, "retryAt").is_some());
    assert_eq!(fixture.lease_states(), ["released"]);

    verify_fake(&fixture.core.lock_db().unwrap(), &fixture.agent);
    fixture.edit_task(|task| task["retryAt"] = json!("2020-01-01T00:00:00.000Z"));
    fixture.start();
}

#[test]
fn paused_and_switched_off_schedulers_start_nothing() {
    for (enabled, paused) in [(false, false), (true, true)] {
        let fixture = Fixture::new(&format!("ops-idle-{enabled}"), false, json!({}));
        configure_ops_scheduler(
            &fixture.core.lock_db().unwrap(),
            "p",
            "c",
            enabled,
            paused,
            1,
            Some("fake"),
        )
        .unwrap();
        // Opening the project settles what exists; it must not start new work.
        fixture
            .core
            .ops_project_state_get(parse(json!({ "projectId": "p" })))
            .unwrap();
        fixture.core.run_ops_pass();
        assert!(fixture.agents().is_empty());
        assert_eq!(text(&fixture.task(), "columnId"), "todo");
    }
}

#[test]
fn the_background_thread_stops_with_the_core() {
    let mut init = test_init("ops-thread");
    init.test_mode = false;
    let root = init.app_data_dir.clone();
    let core = Arc::new(Core::new(init, Arc::new(NullEventSink)).unwrap());
    core.start_orchestration();
    core.start_orchestration();
    thread::sleep(Duration::from_millis(100));
    core.shutdown();
    let weak = Arc::downgrade(&core);
    drop(core);
    let deadline = Instant::now() + Duration::from_secs(5);
    while weak.strong_count() > 0 {
        assert!(Instant::now() < deadline, "the thread kept the core alive");
        thread::sleep(Duration::from_millis(20));
    }
    let _ = fs::remove_dir_all(root);
}
