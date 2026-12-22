use super::support::*;
use crate::*;

fn log_file(core: &Core) -> String {
    fs::read_to_string(core.paths.app_data_dir.join("logs/wheeljack.log")).unwrap_or_default()
}

#[test]
fn failed_commands_are_logged_even_when_the_caller_ignores_them() {
    let core = Core::new(test_init("log-command"), Arc::new(NullEventSink)).unwrap();
    core.call_json(r#"{"id":"a","command":"canvas_get","payload":{"canvasId":"missing"}}"#);
    core.call_json(r#"{"id":"b","command":"canvas_get","payload":{"canvasId":"missing"}}"#);
    let log = log_file(&core);
    assert!(log.contains("command:canvas_get command_failed:"), "{log}");
    assert_eq!(log.lines().count(), 1, "repeats collapse: {log}");
}

#[test]
fn background_errors_are_logged() {
    let core = Core::new(test_init("log-worker"), Arc::new(NullEventSink)).unwrap();
    core.events
        .emit("ops:scheduler-error", &json!({ "message": "disk is full" }));
    core.events
        .emit("activity:event", &json!({ "message": "routine" }));
    let log = log_file(&core);
    assert!(log.contains("ops:scheduler-error disk is full"));
    assert!(!log.contains("routine"));
}

#[test]
fn shell_errors_are_redacted_and_kept_on_one_line() {
    let core = Core::new(test_init("log-shell"), Arc::new(NullEventSink)).unwrap();
    let home = home_dir().unwrap().join("secret-project");
    core.call_json(
        &json!({
            "id": "a",
            "command": "diagnostics_log_write",
            "payload": {
                "source": "pane",
                "message": format!("TypeError in {}\n OPENAI_API_KEY=sk-abcdefghijklmnop1234", home.display()),
            }
        })
        .to_string(),
    );
    let response: Value = serde_json::from_str(
        &core.call_json(r#"{"id":"b","command":"diagnostics_log_tail","payload":{}}"#),
    )
    .unwrap();
    let lines = response["payload"].as_array().unwrap();
    assert_eq!(lines.len(), 1);
    let line = lines[0].as_str().unwrap();
    assert!(line.contains("shell:pane TypeError in ~"), "{line}");
    assert!(!line.contains("sk-abcdefghijklmnop1234"), "{line}");
}

#[test]
fn the_log_rotates_and_the_tail_spans_both_files() {
    let directory = temp_dir("log-rotate");
    let log = EventLog::new(&directory);
    log.write("test", "before rotation");
    let path = directory.join("logs/wheeljack.log");
    let mut contents = fs::read_to_string(&path).unwrap();
    contents.insert_str(0, &format!("{}\n", "x".repeat(1024 * 1024)));
    fs::write(&path, contents).unwrap();
    log.write("test", "after rotation");
    assert_eq!(fs::read_to_string(&path).unwrap().lines().count(), 1);
    let tail = read_log_tail(&directory, 2);
    assert!(tail[0].ends_with("before rotation"));
    assert!(tail[1].ends_with("after rotation"));
    fs::remove_dir_all(directory).unwrap();
}
