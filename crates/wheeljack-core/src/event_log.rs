//! A small local log of failures, so a bug report can say what went wrong.
//!
//! Every failed core command, background `*-error` event, WebView error and panic
//! lands here. It is stored only in the app-data directory. Lines are redacted
//! and the home directory is shortened before they are written, because users copy
//! them into public issues.

use super::*;

const LOG_DIRECTORY: &str = "logs";
const LOG_FILE: &str = "wheeljack.log";
const PREVIOUS_LOG_FILE: &str = "wheeljack.previous.log";
const MAX_LOG_BYTES: u64 = 1024 * 1024;
const MAX_MESSAGE_CHARS: usize = 1000;
/// An error repeated in a loop is written once per window rather than once per call.
const REPEAT_WINDOW: Duration = Duration::from_secs(30);

static PANIC_LOG: Mutex<Option<Arc<EventLog>>> = Mutex::new(None);

pub(crate) struct EventLog {
    directory: PathBuf,
    recent: Mutex<HashMap<String, Instant>>,
}

impl EventLog {
    pub(crate) fn new(app_data_dir: &Path) -> Self {
        Self {
            directory: app_data_dir.join(LOG_DIRECTORY),
            recent: Mutex::new(HashMap::new()),
        }
    }

    /// Never fails: losing a log line must not turn into a second error.
    pub(crate) fn write(&self, source: &str, message: &str) {
        let Ok(mut recent) = self.recent.lock() else {
            return;
        };
        self.write_locked(&mut recent, source, message);
    }

    fn write_locked(&self, recent: &mut HashMap<String, Instant>, source: &str, message: &str) {
        let line = format!("{} {}", single_line(source, 80), sanitize(message));
        recent.retain(|_, at| at.elapsed() < REPEAT_WINDOW);
        if recent.contains_key(&line) {
            return;
        }
        recent.insert(line.clone(), Instant::now());
        let _ = self.append(&format!("{} {line}\n", now()));
    }

    fn append(&self, line: &str) -> std::io::Result<()> {
        fs::create_dir_all(&self.directory)?;
        let path = self.directory.join(LOG_FILE);
        if fs::metadata(&path).is_ok_and(|metadata| metadata.len() >= MAX_LOG_BYTES) {
            fs::rename(&path, self.directory.join(PREVIOUS_LOG_FILE))?;
        }
        fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(path)?
            .write_all(line.as_bytes())
    }
}

/// The newest `limit` log lines, oldest first.
pub(crate) fn read_log_tail(app_data_dir: &Path, limit: usize) -> Vec<String> {
    let directory = app_data_dir.join(LOG_DIRECTORY);
    let mut lines = Vec::new();
    for file in [PREVIOUS_LOG_FILE, LOG_FILE] {
        if let Ok(bytes) = fs::read(directory.join(file)) {
            lines.extend(
                String::from_utf8_lossy(&bytes)
                    .lines()
                    .filter(|line| !line.is_empty())
                    .map(str::to_string),
            );
        }
    }
    lines.split_off(lines.len().saturating_sub(limit))
}

/// Directs panics to this log once [`install_panic_logging`] has run.
pub(crate) fn capture_panics_in(log: Arc<EventLog>) {
    if let Ok(mut target) = PANIC_LOG.lock() {
        *target = Some(log);
    }
}

/// Records panics on any thread, then runs the hook that was already installed.
/// The desktop host calls this once at startup.
pub fn install_panic_logging() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        // `try_lock` throughout: this thread may have panicked while holding either.
        if let Some(log) = PANIC_LOG.try_lock().ok().and_then(|log| log.clone()) {
            if let Ok(mut recent) = log.recent.try_lock() {
                let thread = thread::current();
                log.write_locked(
                    &mut recent,
                    "panic",
                    &format!("[{}] {info}", thread.name().unwrap_or("unnamed")),
                );
            };
        }
        previous(info);
    }));
}

fn sanitize(message: &str) -> String {
    let text = match redact_secrets_in_value(Value::String(message.to_string())) {
        Value::String(text) => text,
        _ => String::new(),
    };
    let text = match home_dir() {
        Some(home) if home.components().count() > 1 => {
            let home = home.to_string_lossy();
            text.replace(home.as_ref(), "~")
                .replace(&home.replace('\\', "/"), "~")
        }
        _ => text,
    };
    single_line(&text, MAX_MESSAGE_CHARS)
}

fn single_line(text: &str, limit: usize) -> String {
    text.split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(limit)
        .collect()
}
