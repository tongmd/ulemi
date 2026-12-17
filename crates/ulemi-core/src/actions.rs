use super::*;

// These are chat-only reads. They cannot become scheduled action steps.
pub const ACCOUNT_READS: &[&str] = &[
    "github_profile",
    "github_repositories",
    "github_search_issues",
    "github_issue",
    "github_pull_request",
    "github_commits",
    "github_runs",
    "github_file",
    "drive_search",
    "drive_presentations",
    "drive_pdfs",
    "drive_list",
    "drive_get",
    "docs_read",
    "sheets_read",
    "calendar_list",
    "calendar_events",
    "calendar_search",
    "calendar_freebusy",
    "tasks_lists",
    "tasks_list",
    "gmail_search",
    "gmail_messages",
    "gmail_get",
    "gmail_thread",
    "contacts_search",
    "chat_spaces",
    "chat_messages",
    "slides_list",
    "slides_read",
];

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Agent {
    #[serde(default)]
    pub instructions: String,
    #[serde(default)]
    pub tools: Vec<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Action {
    pub id: String,
    pub label: String,
    pub steps: Vec<Step>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub enum Step {
    DailyPost {
        at: String,
    },
    Input {
        field: String,
    },
    Inputs {
        fields: Vec<String>,
    },
    SearchPapers {
        field: String,
        empty: String,
    },
    Checked {
        field: String,
    },
    Unchecked {
        field: String,
    },
    Selected {},
    FetchPage {
        url: String,
    },
    Filter {
        contains: String,
    },
    Dedup {},
    Sort {
        #[serde(default)]
        descending: bool,
    },
    Map {
        #[serde(default)]
        prefix: String,
        #[serde(default)]
        suffix: String,
    },
    Count {},
    Sum {},
    Analyze {
        prompt: String,
    },
    SetField {
        field: String,
    },
    SaveNote {
        title: String,
    },
}

impl Step {
    pub fn name(&self) -> &'static str {
        match self {
            Self::DailyPost { .. } => "daily_post",
            Self::Input { .. } => "input",
            Self::Inputs { .. } => "inputs",
            Self::SearchPapers { .. } => "search_papers",
            Self::Checked { .. } => "checked",
            Self::Unchecked { .. } => "unchecked",
            Self::Selected {} => "selected",
            Self::FetchPage { .. } => "fetch_page",
            Self::Filter { .. } => "filter",
            Self::Dedup {} => "dedup",
            Self::Sort { .. } => "sort",
            Self::Map { .. } => "map",
            Self::Count {} => "count",
            Self::Sum {} => "sum",
            Self::Analyze { .. } => "analyze",
            Self::SetField { .. } => "set_field",
            Self::SaveNote { .. } => "save_note",
        }
    }
}

fn find(node: &Node, id: &str) -> Option<Kind> {
    if node.id == id {
        Some(node.kind)
    } else {
        node.children.iter().find_map(|child| find(child, id))
    }
}

pub(super) fn validate(
    agent: Option<&Agent>,
    actions: &[Action],
    root: Option<&Node>,
) -> Result<(), String> {
    let mut tools = HashSet::new();
    if let Some(agent) = agent {
        if agent.instructions.len() > 4000 {
            return Err("agent instructions too long".into());
        }
        for tool in &agent.tools {
            if !(ACCOUNT_READS.contains(&tool.as_str())
                || matches!(
                    tool.as_str(),
                    "get_app_state"
                        | "set_field"
                        | "list_notes"
                        | "read_note"
                        | "save_note"
                        | "fetch_page"
                        | "analyze"
                        | "calculate"
                        | "statistics"
                        | "convert_units"
                        | "format_json"
                        | "encode_text"
                        | "web_search"
                        | "search_sources"
                        | "read_article"
                        | "get_weather"
                        | "exchange_rate"
                        | "github_repo"
                        | "search_papers"
                ))
                || !tools.insert(tool.as_str())
            {
                return Err(format!("unknown or duplicate agent tool {tool}"));
            }
        }
    }
    if actions.len() > 12 {
        return Err("at most 12 actions".into());
    }
    let mut ids = HashSet::new();
    for action in actions {
        label(&action.label)?;
        if !identifier(&action.id)
            || matches!(action.id.as_str(), "ai" | "save")
            || !ids.insert(&action.id)
        {
            return Err("invalid, duplicate or reserved action ID".into());
        }
        if !(1..=12).contains(&action.steps.len()) {
            return Err("an action needs 1–12 steps".into());
        }
        let mut outputs = HashSet::new();
        let mut analyzed = false;
        let mut saved = false;
        for (index, step) in action.steps.iter().enumerate() {
            use Step::*;
            let source = matches!(
                step,
                Input { .. }
                    | Inputs { .. }
                    | DailyPost { .. }
                    | SearchPapers { .. }
                    | Checked { .. }
                    | Unchecked { .. }
                    | Selected {}
                    | FetchPage { .. }
            );
            if source != (index == 0) {
                return Err(
                    "start with one input, inputs, search_papers, checked, unchecked, selected or fetch_page step"
                        .into(),
                );
            }
            let permission = match step {
                Input { .. }
                | Inputs { .. }
                | SearchPapers { .. }
                | Checked { .. }
                | Unchecked { .. } => Some("get_app_state"),
                SetField { .. } | SaveNote { .. } | FetchPage { .. } | Analyze { .. } => {
                    Some(step.name())
                }
                _ => None,
            };
            if let Some(name) = permission
                && !tools.contains(name)
            {
                return Err(format!("{} requires {name} in agent.tools", action.id));
            }
            let valid = match step {
                DailyPost { at } => {
                    root.is_none()
                        && action.steps.len() == 1
                        && at.len() == 5
                        && at.split_once(':').is_some_and(|(h, m)| {
                            h.len() == 2
                                && m.len() == 2
                                && h.bytes().chain(m.bytes()).all(|c| c.is_ascii_digit())
                                && h < "24"
                                && m < "60"
                        })
                }
                Input { field } | SetField { field } => {
                    identifier(field)
                        && root.is_none_or(|node| matches!(find(node, field), Some(Kind::Input)))
                        && (!matches!(step, SetField { .. }) || outputs.insert(field))
                }
                Inputs { fields } => {
                    let mut unique = HashSet::new();
                    (2..=12).contains(&fields.len())
                        && fields.iter().all(|f| {
                            unique.insert(f)
                                && matches!(root.and_then(|node| find(node, f)), Some(Kind::Input))
                        })
                }
                SearchPapers { field, empty } => {
                    tools.contains("search_papers")
                        && label(empty).is_ok()
                        && matches!(root.and_then(|node| find(node, field)), Some(Kind::Input))
                }
                Checked { field } | Unchecked { field } => matches!(
                    root.and_then(|node| find(node, field)),
                    Some(Kind::Checklist)
                ),
                FetchPage { url } => {
                    let host = url
                        .strip_prefix("https://")
                        .or_else(|| url.strip_prefix("http://"))
                        .and_then(|url| url.split(['/', '?', '#']).next())
                        .unwrap_or_default();
                    url.len() <= 2048
                        && !host.is_empty()
                        && !host.contains('@')
                        && !url.contains(['{', '}', '\\'])
                        && !url.contains(char::is_whitespace)
                }
                Filter { contains } => !contains.is_empty() && contains.len() <= 500,
                Map { prefix, suffix } => (1..=500).contains(&(prefix.len() + suffix.len())),
                Analyze { prompt } => {
                    !std::mem::replace(&mut analyzed, true)
                        && !prompt.trim().is_empty()
                        && prompt.len() <= 4000
                }
                SaveNote { title } => !std::mem::replace(&mut saved, true) && label(title).is_ok(),
                _ => true,
            };
            if !valid {
                return Err(format!(
                    "invalid or duplicate {} step in {}",
                    step.name(),
                    action.id
                ));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validate_action_references_and_permissions_on_every_revision() {
        let spec = AppSpec::parse(demo("packing", true).unwrap()).unwrap();
        for (path, value) in [
            ("/agent/tools", json!(["get_app_state"])),
            (
                "/agent/tools",
                json!(["get_app_state", "save_note", "shell"]),
            ),
            ("/actions/0/id", json!("ai")),
            ("/actions/0/steps/0/field", json!("notes")),
            ("/actions/0/steps/1", json!({"op":"input","field":"notes"})),
            (
                "/actions/0/steps/1",
                json!({"op":"dedup","code":"forbidden"}),
            ),
            (
                "/actions/0/steps/1",
                json!({"op":"save_note","title":"Again"}),
            ),
            ("/root/children/0/children/1/props/action", json!("missing")),
        ] {
            assert!(
                spec.revised(json!([{"op":"replace","path":path,"value":value}]))
                    .is_err(),
                "{path}"
            );
        }
    }

    #[test]
    fn html_actions_accept_only_known_steps_and_literal_destinations() {
        let mut spec = json!({"mode":"html","title":"Page","html":"<p>Page</p>",
        "agent":{"tools":["fetch_page","analyze","set_field"]},
        "actions":[{"id":"read","label":"Read page","steps":[
            {"op":"fetch_page","url":"https://example.org/path"},
            {"op":"analyze","prompt":"Summarize"},
            {"op":"set_field","field":"summary"}
        ]}]});
        AppSpec::parse(spec.clone()).unwrap();
        for source in [
            json!({"op":"fetch_page","url":"https://example.org/{data}"}),
            json!({"op":"fetch_page","url":"file:///tmp/example"}),
            json!({"op":"fetch_page","url":"https://user:pass@example.org"}),
            json!({"op":"selected","url":"https://example.org"}),
            json!({"op":"shell","command":"anything"}),
        ] {
            spec["actions"][0]["steps"][0] = source;
            assert!(AppSpec::parse(spec.clone()).is_err());
        }
    }
}
