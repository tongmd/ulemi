//! Authenticated GitHub operations. This module only builds arguments. The
//! caller must obtain confirmation for the exact arguments of every write.
use super::{Value, connections, json};
use base64::{Engine, engine::general_purpose::STANDARD};

type Tool = (
    &'static str,
    &'static str,
    &'static [&'static str],
    &'static [&'static str],
);
const TOOLS: &[Tool] = &[
    (
        "github_profile",
        "Read the signed-in GitHub user's public profile and repository counts.",
        &[],
        &[],
    ),
    (
        "github_repositories",
        "List my recently updated repositories, including private ones. Optional visibility all, private or public. Page starts at 1.",
        &["visibility", "page"],
        &[],
    ),
    (
        "github_search_issues",
        "Search GitHub issues and PRs. Use qualifiers such as is:pr, is:open, assignee:@me, optionally repo owner/name and page.",
        &["query", "repo", "page"],
        &["query"],
    ),
    (
        "github_issue",
        "Read an issue by repo owner/name and issue number.",
        &["repo", "number"],
        &["repo", "number"],
    ),
    (
        "github_pull_request",
        "Read PR details by repo owner/name and pull request number.",
        &["repo", "number"],
        &["repo", "number"],
    ),
    (
        "github_commits",
        "List recent commits for repo owner/name. Optional ref is a branch, tag or SHA.",
        &["repo", "ref", "page"],
        &["repo"],
    ),
    (
        "github_runs",
        "List recent GitHub Actions runs for repo owner/name. Optional branch filter.",
        &["repo", "branch", "page"],
        &["repo"],
    ),
    (
        "github_file",
        "Read a small source or documentation file from repo owner/name at a relative path. Optional ref. Never request credentials or secrets.",
        &["repo", "path", "ref"],
        &["repo", "path"],
    ),
    (
        "github_create_issue",
        "Propose a new issue in repo owner/name for user confirmation. Include a title and optional body.",
        &["repo", "title", "body"],
        &["repo", "title"],
    ),
    (
        "github_comment",
        "Propose a comment on an issue or PR for user confirmation. Supply repo owner/name, number and body.",
        &["repo", "number", "body"],
        &["repo", "number", "body"],
    ),
];

pub(super) fn definitions() -> Vec<Value> {
    TOOLS
        .iter()
        .map(|(name, description, fields, required)| {
            connections::tool(name, description, fields, required)
        })
        .collect()
}

pub(super) fn write(name: &str) -> bool {
    matches!(name, "github_create_issue" | "github_comment")
}

fn valid_name(s: &str) -> bool {
    !s.is_empty()
        && s.len() <= 100
        && !s.starts_with(['.', '-'])
        && s.bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
}

fn valid_path(s: &str) -> bool {
    s.len() <= 320
        && s.split('/')
            .enumerate()
            .all(|(i, part)| valid_name(part) || (i == 0 && part == ".github"))
}

fn source_path(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    if !valid_path(path)
        || [
            "secret",
            "credential",
            "password",
            "token",
            "id_rsa",
            "id_ed25519",
            "private_key",
            "vault",
            "keystore",
            "service-account",
            "service_account",
            "auth.json",
            "env.",
        ]
        .iter()
        .any(|key| lower.contains(key))
    {
        return false;
    }
    let file = lower.rsplit('/').next().unwrap_or_default();
    matches!(file, "readme" | "license" | "dockerfile" | "makefile")
        || file.rsplit_once('.').is_some_and(|(_, ext)| {
            matches!(
                ext,
                "md" | "rst"
                    | "txt"
                    | "rs"
                    | "py"
                    | "ts"
                    | "tsx"
                    | "js"
                    | "jsx"
                    | "mjs"
                    | "cjs"
                    | "go"
                    | "c"
                    | "cpp"
                    | "h"
                    | "java"
                    | "kt"
                    | "swift"
                    | "rb"
                    | "php"
                    | "html"
                    | "css"
                    | "vue"
                    | "sh"
                    | "toml"
                    | "yaml"
                    | "yml"
                    | "json"
            )
        })
}

fn sensitive(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    if [
        "private key-----",
        "github_pat_",
        "ghp_",
        "gho_",
        "ghs_",
        "ghu_",
        "ghr_",
        "bearer ",
        "sk-proj-",
        "sk_live_",
        "glpat-",
        "xoxb-",
        "xoxp-",
    ]
    .iter()
    .any(|token| lower.contains(token))
    {
        return true;
    }
    if text
        .split(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '-' | '_'))
        .any(|word| {
            word.len() >= 20
                && ["sk-", "AKIA", "ASIA", "AIza", "npm_"]
                    .iter()
                    .any(|key| word.starts_with(key))
        })
    {
        return true;
    }
    lower.lines().any(|line| {
        let compact: String = line
            .chars()
            .filter(|c| !matches!(c, ' ' | '\t' | '"' | '\'' | '_' | '-'))
            .collect();
        [
            "password",
            "passwd",
            "apikey",
            "token",
            "authorization",
            "secret",
            "accesskey",
            "privatekey",
        ]
        .iter()
        .any(|key| {
            compact
                .split(key)
                .skip(1)
                .any(|tail| tail.starts_with(['=', ':']))
        })
    })
}

fn check(key: &str, value: &str) -> bool {
    if value.is_empty()
        || value.len() > 4096
        || value.trim().is_empty()
        || value
            .chars()
            .any(|c| c.is_control() && !(key == "body" && matches!(c, '\n' | '\t')))
    {
        return false;
    }
    match key {
        "repo" => value.split_once('/').is_some_and(|(owner, repo)| {
            valid_name(owner) && owner.len() <= 39 && valid_name(repo)
        }),
        "number" | "page" => {
            value.bytes().all(|c| c.is_ascii_digit())
                && !value.starts_with('0')
                && value
                    .parse::<u32>()
                    .is_ok_and(|n| key != "page" || n <= 100)
        }
        "ref" | "branch" => valid_path(value),
        "path" => source_path(value),
        "visibility" => matches!(value, "all" | "private" | "public"),
        "query" => value.len() <= 512 && !sensitive(value),
        "title" => value.len() <= 256 && !sensitive(value),
        "body" => !sensitive(value),
        _ => false,
    }
}

pub(super) fn plan(name: &str, args: &Value) -> Result<Vec<String>, String> {
    let (_, _, fields, required) = TOOLS
        .iter()
        .find(|tool| tool.0 == name)
        .ok_or("Unknown GitHub tool")?;
    let input = args.as_object().ok_or("Expected GitHub arguments")?;
    if required.iter().any(|key| !input.contains_key(*key))
        || input
            .iter()
            .any(|(k, v)| !fields.contains(&k.as_str()) || !v.as_str().is_some_and(|s| check(k, s)))
    {
        return Err("Invalid or sensitive GitHub arguments".into());
    }
    let arg = |key: &str| args[key].as_str().unwrap_or_default();
    let repo = arg("repo");
    let number = arg("number");
    let mut fields = Vec::new();
    if matches!(
        name,
        "github_repositories" | "github_search_issues" | "github_commits" | "github_runs"
    ) {
        fields.push("per_page=10".to_owned());
        if let Some(page) = args["page"].as_str() {
            fields.push(format!("page={page}"));
        }
    }
    let endpoint = match name {
        "github_profile" => "user".into(),
        "github_repositories" => {
            fields.push("sort=updated".into());
            if let Some(visibility) = args["visibility"].as_str() {
                fields.push(format!("visibility={visibility}"));
            }
            "user/repos".into()
        }
        "github_search_issues" => {
            let q = arg("query");
            fields.push(if repo.is_empty() {
                format!("q={q}")
            } else {
                format!("q=repo:{repo} {q}")
            });
            fields.push("sort=updated".into());
            "search/issues".into()
        }
        "github_issue" => format!("repos/{repo}/issues/{number}"),
        "github_pull_request" => format!("repos/{repo}/pulls/{number}"),
        "github_commits" => {
            if let Some(reference) = args["ref"].as_str() {
                fields.push(format!("sha={reference}"));
            }
            format!("repos/{repo}/commits")
        }
        "github_runs" => {
            if let Some(branch) = args["branch"].as_str() {
                fields.push(format!("branch={branch}"));
            }
            format!("repos/{repo}/actions/runs")
        }
        "github_file" => {
            if let Some(reference) = args["ref"].as_str() {
                fields.push(format!("ref={reference}"));
            }
            format!("repos/{repo}/contents/{}", arg("path"))
        }
        "github_create_issue" => {
            fields.push(format!("title={}", arg("title")));
            if let Some(body) = args["body"].as_str() {
                fields.push(format!("body={body}"));
            }
            format!("repos/{repo}/issues")
        }
        "github_comment" => {
            fields.push(format!("body={}", arg("body")));
            format!("repos/{repo}/issues/{number}/comments")
        }
        _ => return Err("Unknown GitHub tool".into()),
    };
    let method = if write(name) { "POST" } else { "GET" };
    let mut argv = vec![
        "api".into(),
        "--hostname".into(),
        "github.com".into(),
        "--method".into(),
        method.into(),
        endpoint,
    ];
    // --raw-field keeps @paths, placeholders and option-like text literal.
    for field in fields {
        argv.extend(["--raw-field".into(), field]);
    }
    Ok(argv)
}

// Select known scalar fields only. Never forward raw API objects, download
// URLs, author email addresses or any private profile metadata.
fn pick(row: &Value, keys: &[(&str, &str)]) -> Value {
    let mut out = json!({});
    for &(key, pointer) in keys {
        let Some(value) = row.pointer(pointer) else {
            continue;
        };
        match value {
            Value::String(s) if !sensitive(s) => {
                if key == "url" && (!s.starts_with("https://github.com/") || s.contains('?')) {
                    continue;
                }
                let max = match key {
                    "body" => 4800,
                    "url" => 360,
                    "title" | "message" | "description" => 260,
                    _ => 120,
                };
                let clean = s[..s.floor_char_boundary(max)]
                    .chars()
                    .filter(|c| !c.is_control() || *c == '\n')
                    .collect::<String>();
                out[key] = json!(clean);
                if s.len() > max {
                    out["truncated"] = json!(true);
                }
            }
            Value::Bool(_) | Value::Number(_) => out[key] = value.clone(),
            _ => {}
        }
    }
    out
}

fn file(data: &Value) -> Option<Value> {
    if data["type"] != "file"
        || data["encoding"] != "base64"
        || !source_path(data["path"].as_str()?)
    {
        return None;
    }
    let encoded = data["content"].as_str()?;
    if encoded.len() > 90_000 {
        return None;
    }
    let raw = STANDARD.decode(encoded.replace(['\r', '\n'], "")).ok()?;
    let text = std::str::from_utf8(&raw).ok()?;
    if text.len() > 65_536
        || text
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
        || sensitive(text)
    {
        return None;
    }
    let mut out = pick(
        data,
        &[("path", "/path"), ("sha", "/sha"), ("url", "/html_url")],
    );
    out["text"] = json!(&text[..text.floor_char_boundary(6144)]);
    out["truncated"] = json!(text.len() > 6144);
    Some(out)
}

pub(super) fn output(name: &str, data: Value) -> Value {
    let list = |rows: &Value, keys: &[(&str, &str)]| -> Value {
        Value::Array(
            rows.as_array()
                .into_iter()
                .flatten()
                .take(10)
                .map(|row| pick(row, keys))
                .collect(),
        )
    };
    match name {
        "github_profile" => pick(
            &data,
            &[
                ("login", "/login"),
                ("name", "/name"),
                ("bio", "/bio"),
                ("url", "/html_url"),
                ("public_repos", "/public_repos"),
                ("private_repos", "/owned_private_repos"),
                ("followers", "/followers"),
            ],
        ),
        "github_repositories" => list(
            &data,
            &[
                ("repo", "/full_name"),
                ("private", "/private"),
                ("description", "/description"),
                ("branch", "/default_branch"),
                ("language", "/language"),
                ("updated", "/updated_at"),
                ("url", "/html_url"),
            ],
        ),
        "github_search_issues" => list(
            &data["items"],
            &[
                ("number", "/number"),
                ("title", "/title"),
                ("state", "/state"),
                ("author", "/user/login"),
                ("updated", "/updated_at"),
                ("url", "/html_url"),
            ],
        ),
        "github_issue" | "github_pull_request" => pick(
            &data,
            &[
                ("number", "/number"),
                ("title", "/title"),
                ("state", "/state"),
                ("author", "/user/login"),
                ("body", "/body"),
                ("comments", "/comments"),
                ("updated", "/updated_at"),
                ("url", "/html_url"),
                ("draft", "/draft"),
                ("merged", "/merged"),
                ("base", "/base/ref"),
                ("head", "/head/ref"),
                ("additions", "/additions"),
                ("deletions", "/deletions"),
            ],
        ),
        "github_commits" => list(
            &data,
            &[
                ("sha", "/sha"),
                ("author", "/author/login"),
                ("message", "/commit/message"),
                ("date", "/commit/author/date"),
                ("url", "/html_url"),
            ],
        ),
        "github_runs" => list(
            &data["workflow_runs"],
            &[
                ("id", "/id"),
                ("name", "/name"),
                ("title", "/display_title"),
                ("status", "/status"),
                ("conclusion", "/conclusion"),
                ("branch", "/head_branch"),
                ("created", "/created_at"),
                ("url", "/html_url"),
            ],
        ),
        "github_file" => file(&data).unwrap_or_else(
            || json!({"error":"File is unavailable, sensitive, binary or too large."}),
        ),
        "github_create_issue" | "github_comment" => pick(
            &data,
            &[("id", "/id"), ("number", "/number"), ("url", "/html_url")],
        ),
        _ => Value::Null,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn github_reads_only_use_fixed_endpoints_and_raw_strings() {
        assert_eq!(definitions().len(), 10);
        for (name, fields, endpoint) in [
            ("github_profile", json!({}), "user"),
            (
                "github_repositories",
                json!({"visibility":"private","page":"2"}),
                "user/repos",
            ),
            (
                "github_search_issues",
                json!({"repo":"team/app","query":"is:pr is:open"}),
                "search/issues",
            ),
            (
                "github_issue",
                json!({"repo":"team/app","number":"4"}),
                "repos/team/app/issues/4",
            ),
            (
                "github_pull_request",
                json!({"repo":"team/app","number":"4"}),
                "repos/team/app/pulls/4",
            ),
            (
                "github_commits",
                json!({"repo":"team/app","ref":"release/v2"}),
                "repos/team/app/commits",
            ),
            (
                "github_runs",
                json!({"repo":"team/app","branch":"main"}),
                "repos/team/app/actions/runs",
            ),
            (
                "github_file",
                json!({"repo":"team/app","path":".github/workflows/build.yml"}),
                "repos/team/app/contents/.github/workflows/build.yml",
            ),
        ] {
            assert!(!write(name));
            let argv = plan(name, &fields).unwrap();
            assert_eq!(
                argv[..6],
                [
                    "api",
                    "--hostname",
                    "github.com",
                    "--method",
                    "GET",
                    endpoint
                ]
            );
            assert!(
                argv[6..]
                    .chunks(2)
                    .all(|pair| pair.len() == 2 && pair[0] == "--raw-field")
            );
        }
    }

    #[test]
    fn github_write_plans_keep_user_text_literal() {
        let body = "@local-file\n{owner} --method DELETE";
        for (name, fields, endpoint) in [
            (
                "github_create_issue",
                json!({"repo":"team/app","title":"Test","body":body}),
                "repos/team/app/issues",
            ),
            (
                "github_comment",
                json!({"repo":"team/app","number":"17","body":body}),
                "repos/team/app/issues/17/comments",
            ),
        ] {
            assert!(write(name));
            let argv = plan(name, &fields).unwrap();
            assert_eq!(
                argv[..6],
                [
                    "api",
                    "--hostname",
                    "github.com",
                    "--method",
                    "POST",
                    endpoint
                ]
            );
            assert_eq!(argv[argv.len() - 2], "--raw-field");
            assert_eq!(argv.last().unwrap(), &format!("body={body}"));
        }
    }

    #[test]
    fn github_rejects_unsafe_or_surplus_arguments() {
        for path in [
            "../file.md",
            "/file.md",
            "a//b.md",
            "a/./b.md",
            "a%2Fb.rs",
            "{owner}.md",
            "x?ref=abc.rs",
            ".env",
            ".env.local",
            ".git/config",
            "secrets.json",
            "id_rsa",
            "private.pem",
            "auth.json",
            "assets/large.zip",
        ] {
            assert!(
                plan("github_file", &json!({"repo":"team/app","path":path})).is_err(),
                "{path}"
            );
        }
        for args in [
            json!({"repo":"https://github.com/team/app","number":"7"}),
            json!({"repo":"team/..","number":"7"}),
            json!({"repo":"team/app?x=y","number":"7"}),
            json!({"repo":"team/app","number":"0"}),
            json!({"repo":"team/app","number":17}),
            json!({"repo":"team/app","number":"7/comments"}),
            json!({"repo":"team/app","number":"7","argv":"--input"}),
        ] {
            assert!(plan("github_issue", &args).is_err());
        }
        assert!(
            plan(
                "github_comment",
                &json!({"repo":"team/app","number":"1","body":"token=example"})
            )
            .is_err()
        );
        assert!(plan("github_repositories", &json!({"page":"101"})).is_err());
        assert!(plan("github_unknown", &json!({})).is_err());
    }

    #[test]
    fn github_sanitizes_and_bounds_output() {
        let row = json!({"title":"ok","body":"password=example","user":{"login":"user","email":"not returned"},"url":"api","html_url":"https://example.org/","extra":true});
        assert_eq!(
            output("github_issue", row.clone()),
            json!({"title":"ok","author":"user"})
        );
        let many = output("github_search_issues", json!({"items":vec![row;20]}));
        assert_eq!(many.as_array().unwrap().len(), 10);
        let source = |s: &str| {
            output(
                "github_file",
                json!({"type":"file","path":"docs/readme.md","encoding":"base64","content":STANDARD.encode(s),"download_url":"never forwarded"}),
            )
        };
        let shown = source(&"例".repeat(2500));
        assert_eq!(shown["truncated"], true);
        assert_eq!(shown["text"].as_str().unwrap().len(), 6144);
        assert!(shown.get("download_url").is_none());
        for content in [
            "hello\0world",
            "-----BEGIN PRIVATE KEY-----",
            "Authorization: Bearer example",
            r#"{"api_key":"example"}"#,
        ] {
            assert!(source(content)["error"].is_string());
        }
    }
}
