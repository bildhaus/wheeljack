//! Replays Plan rules recorded from the shell. See `apps/desktop/src/opsPlanParity.test.ts`.

use super::super::*;
use crate::ops_launch::*;
use crate::ops_plan::*;

const AT: &str = "2026-01-02T03:04:05.678Z";

fn at() -> OffsetDateTime {
    OffsetDateTime::from_unix_timestamp_nanos(1_767_323_045_678_000_000).unwrap()
}

fn action(name: &str) -> PlanAction {
    match name {
        "assign" => PlanAction::Assign,
        "resume" => PlanAction::Resume,
        "review" => PlanAction::Review,
        "release" => PlanAction::Release,
        "approve" => PlanAction::Approve,
        other => panic!("unknown action {other}"),
    }
}

fn profile(value: &Value) -> Option<LaunchProfile> {
    value.is_object().then(|| LaunchProfile {
        adapter_id: text(value, "adapterId").to_string(),
        provider: text(value, "provider").to_string(),
        model: text(value, "model").to_string(),
        thinking: text(value, "thinking").to_string(),
        approval_policy: text(value, "approvalPolicy").to_string(),
    })
}

fn replay(rule: &str, input: &Value) -> Value {
    let card = &input["card"];
    match rule {
        "orchestrate" => {
            let mut state = input["state"].clone();
            let agent = input["agent"].as_array().map(|agent| {
                (
                    agent[0].as_str().unwrap_or_default(),
                    agent[1].as_str().unwrap_or_default(),
                )
            });
            orchestrate(&mut state, "task", action(text(input, "action")), agent, AT);
            state
        }
        "history" => {
            let mut card = card.clone();
            record_verification_history(&mut card);
            card
        }
        "passed" => json!(verification_passed(card, filled(input, "snapshotId"))),
        "workPrompt" => json!(work_prompt(&input["state"], &input["state"]["cards"][0])),
        "checkpointPrompt" => json!(checkpoint_prompt(card, "Keep the API")),
        "workerPrompt" => json!(worker_prompt(
            " Do it ",
            card,
            text(input, "projectPath"),
            "/board/TASKS.md",
            text(input, "agentsPath"),
            text(input, "callsign"),
        )),
        "boardTasks" => json!(board_tasks(&input["state"])),
        "profile" => json!(launch_profile(&input["saved"], text(input, "adapterId"))),
        "launch" => json!(launch_config(
            profile(&input["profile"]).as_ref(),
            is_true(input, "full")
        )),
        "specialist" => {
            let profile = profile(&input["profile"]).unwrap();
            let suggestion = &input["suggestion"];
            let adapter = filled(suggestion, "adapterId").unwrap_or(&profile.adapter_id);
            specialist_snapshot(suggestion, adapter, &profile, "project:task:worker")
        }
        "paneProfile" => json!(pane_profile(profile(&input["base"]), &input["data"])),
        "standingPrompt" => json!(standing_prompt(
            " Do it ",
            input
                .get("snapshot")
                .filter(|snapshot| snapshot.is_object())
        )),
        "callsign" => json!(next_callsign(
            input["titles"]
                .as_array()
                .unwrap()
                .iter()
                .filter_map(Value::as_str)
        )),
        other => panic!("unknown rule {other}"),
    }
}

fn assert_replays(fixture: &str, replay: impl Fn(&str, &Value) -> Value) {
    let cases = serde_json::from_str::<Vec<Value>>(fixture).unwrap();
    assert!(!cases.is_empty());
    let mut failures = Vec::new();
    for case in &cases {
        let actual = replay(text(case, "rule"), &case["input"]);
        if actual != case["expected"] {
            failures.push(format!(
                "{}\n  expected {}\n  actual   {actual}",
                case["name"], case["expected"]
            ));
        }
    }
    assert!(failures.is_empty(), "{}", failures.join("\n\n"));
}

#[test]
fn shared_rules_match_the_shell() {
    assert_replays(include_str!("fixtures/ops_plan.json"), replay);
}

fn sorted_files(mut state: Value) -> Value {
    // File claims are a set; their order follows map iteration, which differs.
    for card in state["cards"].as_array_mut().into_iter().flatten() {
        if let Some(files) = card["expectedFiles"].as_array_mut() {
            files.sort_by_key(|file| file.to_string());
        }
    }
    state
}

/// These rules moved here from the shell; the cases are what it did before the move.
#[test]
fn core_rules_match_what_the_shell_used_to_do() {
    let now = at();
    assert_eq!(plan_timestamp(now), AT);
    let fixture = include_str!("fixtures/ops_plan_core.json");
    assert_replays(fixture, |rule, input| match rule {
        "board" => {
            let mut state = input["state"].clone();
            let agents = input["agents"].as_array().unwrap();
            let aliases = agent_aliases(
                agents
                    .iter()
                    .map(|agent| (text(agent, "id"), text(agent, "title"))),
            );
            let response = serde_json::from_value(input["response"].clone()).unwrap();
            apply_board_events(&mut state, &response, &aliases);
            sorted_files(state)
        }
        "finish" => {
            let mut card = input["card"].clone();
            finish_verification(
                &mut card,
                text(input, "sessionId"),
                input["exitCode"].as_i64(),
                filled(input, "snapshotId"),
                filled(input, "failure"),
                AT,
            );
            card
        }
        "recover" => {
            let mut state = input["state"].clone();
            let worker = &input["worker"];
            let worker = WorkerCheckpoint {
                node_id: text(worker, "nodeId"),
                session_id: text(worker, "sessionId"),
                adapter_id: text(worker, "adapterId"),
            };
            let changed = queue_worker_recovery(&mut state, "task", &worker, "Atlas failed.", now);
            assert_eq!(changed, state != input["state"]);
            state
        }
        "retryDelay" => {
            json!(retry_delay(input["attempts"].as_u64().unwrap()).as_millis() as u64)
        }
        "hold" => {
            let mut state = input["state"].clone();
            hold_worker_recovery(&mut state, "task", "Missing cursor", AT);
            state
        }
        other => panic!("unknown rule {other}"),
    });
}

fn objective_state(children: &[&str]) -> Value {
    let mut cards = vec![json!({ "id": "goal", "kind": "objective", "columnId": "doing" })];
    cards.extend(children.iter().enumerate().map(|(index, column)| {
        json!({ "id": format!("child-{index}"), "parentId": "goal", "columnId": column })
    }));
    json!({
        "columns": [
            { "id": "todo", "role": "queued" }, { "id": "doing", "role": "active" },
            { "id": "review", "role": "review" }, { "id": "done", "role": "done" }
        ],
        "cards": cards,
    })
}

#[test]
fn an_objective_reports_once_every_child_is_done() {
    for waiting in [vec![], vec!["done", "doing"]] {
        let mut state = objective_state(&waiting);
        assert!(!advance_objective(&mut state, AT));
        assert_eq!(state, objective_state(&waiting));
    }
    let mut state = objective_state(&["done", "done"]);
    assert!(advance_objective(&mut state, AT));
    let goal = card(&state, "goal").unwrap();
    assert_eq!(text(goal, "columnId"), "review");
    assert_eq!(reconciliation_status(goal), "queued");
    assert!(!advance_objective(&mut state, AT), "reports only once");
}

#[test]
fn a_task_that_cannot_start_returns_to_the_queue_with_backoff() {
    let now = at();
    let mut state = objective_state(&["doing"]);
    let task = card_mut(&mut state, "child-0").unwrap();
    task["assigneeIds"] = json!(["worker"]);
    task["attemptCount"] = json!(1);
    schedule_retry(&mut state, "child-0", "Adapter missing", now);
    let task = card(&state, "child-0").unwrap();
    assert_eq!(text(task, "columnId"), "todo");
    assert_eq!(task["assigneeIds"], json!([]));
    assert_eq!(task["attemptCount"], 2);
    assert_eq!(text(task, "retryAt"), "2026-01-02T03:04:07.678Z");
    assert_eq!(task["reconciliation"]["message"], "Adapter missing");
}
