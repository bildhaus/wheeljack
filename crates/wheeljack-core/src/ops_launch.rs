//! How a task agent is launched without the shell: which profile, which access
//! mode, which specialist role and which callsign. The shell resolves the same
//! things for agents a person starts; `tests/fixtures/ops_plan.json` holds the
//! cases both sides must agree on.

use super::*;
use crate::ops_plan::{filled, text};

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LaunchProfile {
    pub(crate) adapter_id: String,
    pub(crate) provider: String,
    pub(crate) model: String,
    pub(crate) thinking: String,
    pub(crate) approval_policy: String,
}

/// Arguments and protocol settings for one launch, in `agent_structured_spawn`'s shape.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct LaunchConfig {
    pub(crate) args: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) provider: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) thinking: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) approval_policy: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) sandbox: Option<String>,
}

fn default_profile(adapter_id: &str) -> Option<LaunchProfile> {
    let (provider, model, thinking, approval_policy) = match adapter_id {
        "codex-cli" => ("openai", "gpt-5.4-mini", "low", "on-request"),
        "claude-code" => ("anthropic", "haiku", "low", "manual"),
        "opencode" => ("openai", "openai/gpt-5.6-luna", "minimal", "ask"),
        "pi-coding-agent" => ("openai-codex", "gpt-5.4-mini", "minimal", ""),
        _ => return None,
    };
    Some(LaunchProfile {
        adapter_id: adapter_id.to_string(),
        provider: provider.to_string(),
        model: model.to_string(),
        thinking: thinking.to_string(),
        approval_policy: approval_policy.to_string(),
    })
}

fn supports_effort(adapter_id: &str, effort: &str) -> bool {
    match effort {
        "low" | "medium" | "high" | "xhigh" | "max" => true,
        "minimal" => adapter_id != "claude-code",
        "ultra" => adapter_id == "codex-cli",
        "off" => !matches!(adapter_id, "codex-cli" | "claude-code"),
        _ => false,
    }
}

/// The saved profile for an adapter; anything unsafe or unsupported falls back to
/// the default. Custom adapters have no profile and launch with their own command.
pub(crate) fn launch_profile(saved: &Value, adapter_id: &str) -> Option<LaunchProfile> {
    let mut profile = default_profile(adapter_id)?;
    // The last entry wins, as it does when the shell loads these settings.
    let Some(entry) = saved
        .as_array()
        .into_iter()
        .flatten()
        .rfind(|entry| text(entry, "adapterId") == adapter_id)
    else {
        return Some(profile);
    };
    let safe = |key: &str, limit: usize| {
        filled(entry, key)
            .map(str::trim)
            .filter(|value| crate::settings::safe_agent_token(value, limit))
            .map(str::to_string)
    };
    if let Some(provider) = safe("provider", 64) {
        profile.provider = provider;
    }
    if let Some(model) = safe("model", 128) {
        profile.model = model;
    }
    if supports_effort(adapter_id, text(entry, "thinking")) {
        profile.thinking = text(entry, "thinking").to_string();
    }
    if entry.get("approvalPolicy").and_then(Value::as_str) == Some("") {
        profile.approval_policy = String::new();
    } else if let Some(policy) = safe("approvalPolicy", 32) {
        profile.approval_policy = policy;
    }
    Some(profile)
}

/// Launch settings for a coding turn in a project with the given access mode.
pub(crate) fn launch_config(profile: Option<&LaunchProfile>, full_access: bool) -> LaunchConfig {
    let Some(profile) = profile else {
        return LaunchConfig::default();
    };
    let adapter = profile.adapter_id.as_str();
    let policy = match (full_access, adapter) {
        (true, "codex-cli") => "never",
        (true, "claude-code") => "bypassPermissions",
        (true, "opencode") => "allow",
        _ => profile.approval_policy.as_str(),
    };
    let owned = |values: &[&str]| values.iter().map(|value| value.to_string()).collect();
    let args: Vec<String> = match adapter {
        "codex-cli" => vec![
            "-c".to_string(),
            format!("model=\"{}\"", profile.model),
            "-c".to_string(),
            format!("model_reasoning_effort=\"{}\"", profile.thinking),
            "-c".to_string(),
            format!("approval_policy=\"{policy}\""),
        ],
        "claude-code" => {
            let mut args: Vec<String> = owned(&["--model", &profile.model]);
            if ["low", "medium", "high", "xhigh", "max"].contains(&profile.thinking.as_str()) {
                args.extend(["--effort".to_string(), profile.thinking.clone()]);
            }
            if !policy.is_empty() {
                args.extend(["--permission-mode".to_string(), policy.to_string()]);
            }
            args
        }
        "pi-coding-agent" => owned(&[
            "--provider",
            &profile.provider,
            "--model",
            &profile.model,
            "--thinking",
            &profile.thinking,
            if full_access {
                "--approve"
            } else {
                "--no-approve"
            },
        ]),
        _ => Vec::new(),
    };
    LaunchConfig {
        args,
        provider: Some(profile.provider.clone()),
        model: Some(profile.model.clone()),
        thinking: Some(profile.thinking.clone()),
        approval_policy: Some(policy.to_string()).filter(|policy| !policy.is_empty()),
        sandbox: (adapter == "codex-cli").then(|| {
            if full_access {
                "danger-full-access"
            } else {
                "workspace-write"
            }
            .to_string()
        }),
    }
}

/// The one-off specialist a task suggests, bound to the profile it will run with.
pub(crate) fn specialist_snapshot(
    suggestion: &Value,
    adapter_id: &str,
    profile: &LaunchProfile,
    stable_key: &str,
) -> Value {
    let name = text(suggestion, "name");
    let role = text(suggestion, "roleDescription");
    let mut hash: u32 = 2_166_136_261;
    for unit in format!("{stable_key}:{name}:{role}").encode_utf16() {
        hash = (hash ^ u32::from(unit)).wrapping_mul(16_777_619);
    }
    let mut launch = json!({ "adapterId": adapter_id, "thinking": profile.thinking });
    for (key, value) in [("provider", &profile.provider), ("model", &profile.model)] {
        if !value.is_empty() {
            launch[key] = json!(value);
        }
    }
    json!({
        "source": "one-off",
        "name": name,
        "roleDescription": role,
        "avatarSeed": format!("bot_{hash:08x}"),
        "launch": launch,
    })
}

/// The profile a pane runs with: its specialist's launch settings over the saved
/// profile, then whatever was changed on the pane itself.
pub(crate) fn pane_profile(
    base: Option<LaunchProfile>,
    node_data: &Value,
) -> Option<LaunchProfile> {
    let snapshot = node_data
        .get("botSnapshot")
        .filter(|snapshot| snapshot.is_object());
    let mut profile = match snapshot {
        Some(snapshot) => {
            let launch = &snapshot["launch"];
            let mut profile = base.unwrap_or_else(|| LaunchProfile {
                thinking: "medium".to_string(),
                approval_policy: "default".to_string(),
                ..LaunchProfile::default()
            });
            profile.adapter_id = text(launch, "adapterId").to_string();
            apply_overrides(&mut profile, launch);
            profile
        }
        None => base?,
    };
    if let Some(overrides) = node_data.get("agentProfile") {
        apply_overrides(&mut profile, overrides);
    }
    Some(profile)
}

fn apply_overrides(profile: &mut LaunchProfile, overrides: &Value) {
    for (key, field) in [
        ("provider", &mut profile.provider),
        ("model", &mut profile.model),
        ("thinking", &mut profile.thinking),
    ] {
        if let Some(value) = overrides.get(key).and_then(Value::as_str) {
            *field = value.to_string();
        }
    }
}

pub(crate) fn standing_prompt(prompt: &str, snapshot: Option<&Value>) -> String {
    let Some(snapshot) = snapshot else {
        return prompt.to_string();
    };
    format!(
        "Standing specialist role: {}\n\n{}\n\nApply this standing role throughout the task. Follow wheeljack's current project permissions and do not assume any additional authority.\n\nCurrent task:\n{}",
        text(snapshot, "name"),
        text(snapshot, "roleDescription"),
        prompt.trim()
    )
}

const CALLSIGNS: &[&str] = &[
    "Atlas", "Beacon", "Cipher", "Delta", "Echo", "Forge", "Ion", "Kepler", "Nova", "Orbit",
    "Pulse", "Relay", "Slate", "Vector", "Vega", "Rook",
];

pub(crate) fn next_callsign<'a>(titles: impl IntoIterator<Item = &'a str>) -> String {
    let used = titles
        .into_iter()
        .map(|title| title.trim().to_lowercase())
        .collect::<HashSet<_>>();
    let candidate = |index: usize| {
        let root = CALLSIGNS[index % CALLSIGNS.len()];
        match index / CALLSIGNS.len() {
            0 => root.to_string(),
            cycle => format!("{root}-{}", cycle + 1),
        }
    };
    // One more candidate than there are names in use always leaves one free.
    (0..=used.len() + CALLSIGNS.len())
        .map(candidate)
        .find(|name| !used.contains(&name.to_lowercase()))
        .unwrap_or_else(|| candidate(used.len() + CALLSIGNS.len() + 1))
}
