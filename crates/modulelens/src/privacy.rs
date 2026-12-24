//! Redaction and display safety for text that originates in project tooling.
//! Worker output passes through `Redactor` before it reaches a report, the API or the terminal.
use serde_json::Value;
use std::path::Path;

/// Environment names whose values are treated as secrets when they appear in tool output.
const SECRET_NAME_PARTS: [&str; 10] = [
    "TOKEN",
    "SECRET",
    "PASSWORD",
    "PASSWD",
    "API_KEY",
    "APIKEY",
    "PRIVATE_KEY",
    "CREDENTIAL",
    "ACCESS_KEY",
    "AUTH",
];
/// Shorter values are too likely to collide with ordinary words and paths to be redacted.
const MIN_SECRET_LEN: usize = 8;
pub const SECRET_PLACEHOLDER: &str = "[redacted]";

/// Replaces secret environment values, the project root and the home directory in tool output.
pub struct Redactor {
    secrets: Vec<String>,
    paths: Vec<(String, &'static str)>,
}
impl Redactor {
    /// Redactor for one worker run, using this process's environment and home directory.
    pub fn for_project(root: &Path) -> Self {
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .map(|h| h.to_string_lossy().into_owned());
        let secrets = std::env::vars_os().filter_map(|(name, value)| {
            let name = name.to_string_lossy().to_ascii_uppercase();
            SECRET_NAME_PARTS
                .iter()
                .any(|part| name.contains(part))
                .then(|| value.to_string_lossy().into_owned())
        });
        Self::new(&root.to_string_lossy(), home.as_deref(), secrets)
    }
    pub fn new(root: &str, home: Option<&str>, secrets: impl IntoIterator<Item = String>) -> Self {
        let mut secrets: Vec<String> = secrets
            .into_iter()
            .filter(|s| s.chars().count() >= MIN_SECRET_LEN)
            .collect();
        // Longest first, so a secret that contains another is removed whole.
        secrets.sort_by_key(|s| std::cmp::Reverse(s.len()));
        secrets.dedup();
        let mut paths = Vec::new();
        for (path, replacement) in [(Some(root), "."), (home, "~")] {
            if let Some(path) = path.map(|p| p.trim_end_matches(['/', '\\']))
                && path.len() > 1
            {
                paths.push((path.to_owned(), replacement));
            }
        }
        // The project root usually sits below home; replace the more specific path first.
        paths.sort_by_key(|(p, _)| std::cmp::Reverse(p.len()));
        Self { secrets, paths }
    }
    pub fn redact(&self, text: &str) -> String {
        let mut text = text.to_owned();
        for secret in &self.secrets {
            text = text.replace(secret.as_str(), SECRET_PLACEHOLDER);
        }
        for (path, replacement) in &self.paths {
            text = replace_path(&text, path, replacement);
        }
        text
    }
    pub fn redact_value(&self, value: &mut Value) {
        match value {
            Value::String(s) => *s = self.redact(s),
            Value::Array(a) => a.iter_mut().for_each(|v| self.redact_value(v)),
            Value::Object(m) => m.values_mut().for_each(|v| self.redact_value(v)),
            _ => {}
        }
    }
}

fn name_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '-' | '_' | '.' | '@' | '+')
}
/// Replaces `path` only where it is a whole path prefix, so `/home/al` leaves `/home/alex` alone.
fn replace_path(text: &str, path: &str, replacement: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut consumed = 0;
    while let Some(index) = text[consumed..].find(path).map(|i| consumed + i) {
        let end = index + path.len();
        let whole = !text[..index].chars().next_back().is_some_and(name_char)
            && !text[end..].chars().next().is_some_and(name_char);
        out.push_str(&text[consumed..index]);
        out.push_str(if whole { replacement } else { path });
        consumed = end;
    }
    out.push_str(&text[consumed..]);
    out
}

/// Characters that reorder or hide displayed text (Unicode bidirectional controls).
fn reorders_text(c: char) -> bool {
    matches!(c, '\u{061C}' | '\u{200E}' | '\u{200F}' | '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}
/// Removes terminal control sequences' introducers and bidirectional overrides; keeps newlines and tabs.
pub fn terminal_safe(value: &str) -> String {
    value
        .chars()
        .filter(|c| (!c.is_control() || *c == '\n' || *c == '\t') && !reorders_text(*c))
        .collect()
}
/// True when an identifier from a request would be unsafe to echo or pass on.
pub fn has_control(value: &str) -> bool {
    value.chars().any(|c| c.is_control() || reorders_text(c))
}

#[cfg(test)]
mod tests {
    use super::*;
    use proptest::prelude::*;

    fn redactor() -> Redactor {
        Redactor::new(
            "/home/al/work/app",
            Some("/home/al"),
            ["s3cr3t-value-123".to_string(), "short".to_string()],
        )
    }
    #[test]
    fn root_then_home_then_secret() {
        let r = redactor();
        assert_eq!(r.redact("/home/al/work/app/src/a.ts"), "./src/a.ts");
        assert_eq!(
            r.redact("/home/al/work/kit/index.d.ts"),
            "~/work/kit/index.d.ts"
        );
        assert_eq!(
            r.redact("failed with s3cr3t-value-123"),
            "failed with [redacted]"
        );
        assert_eq!(r.redact("a short word"), "a short word");
    }
    #[test]
    fn paths_are_replaced_only_at_boundaries() {
        let r = redactor();
        assert_eq!(r.redact("/home/alex/x"), "/home/alex/x");
        assert_eq!(r.redact("/home/al/work/app2/x"), "~/work/app2/x");
        assert_eq!(r.redact("'/home/al'"), "'~'");
        assert_eq!(r.redact("/mnt/home/al/x"), "/mnt/home/al/x");
        assert_eq!(r.redact("file:///home/al/x"), "file://~/x");
        assert_eq!(r.redact("/home/al/work/app/home/al"), "./home/al");
    }
    #[test]
    fn nested_values_are_redacted() {
        let mut value = serde_json::json!({"a":["/home/al/x",{"b":"s3cr3t-value-123"}],"n":1});
        redactor().redact_value(&mut value);
        assert_eq!(
            value,
            serde_json::json!({"a":["~/x",{"b":"[redacted]"}],"n":1})
        );
    }
    #[test]
    fn terminal_text_drops_escapes_and_reordering() {
        assert_eq!(
            terminal_safe("\u{1b}[31mred\u{202E}txt\u{7}\n\tok"),
            "[31mredtxt\n\tok"
        );
        assert!(has_control("a\u{0}b"));
        assert!(has_control("a\u{2066}b"));
        assert!(!has_control("@/lib/money"));
    }

    proptest! {
        #[test]
        fn terminal_safe_never_emits_controls(input in any::<String>()) {
            let out = terminal_safe(&input);
            prop_assert!(out.chars().all(|c| c == '\n' || c == '\t' || !(c.is_control() || reorders_text(c))));
        }
        #[test]
        fn redaction_never_leaves_a_secret(prefix in ".{0,40}", suffix in ".{0,40}", secret in "[A-Za-z0-9]{8,32}") {
            prop_assume!(!SECRET_PLACEHOLDER.contains(&secret));
            let r = Redactor::new("/nonexistent-root", None, [secret.clone()]);
            let out = r.redact(&format!("{prefix}{secret}{suffix}"));
            prop_assert!(!out.contains(&secret), "{out}");
        }
        #[test]
        fn redaction_never_leaves_the_root(prefix in "[a-z]{0,20} ", rest in "(/[a-z]{1,8}){0,4}") {
            let r = Redactor::new("/srv/project", Some("/srv"), []);
            // Compared whole: a folder inside the project may itself be called `srv`.
            prop_assert_eq!(r.redact(&format!("{prefix}/srv/project{rest}")), format!("{prefix}.{rest}"));
        }
    }
}
