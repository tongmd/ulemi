//! Read-only views of the current workspace. Return display data only, never
//! the stored spec, agent instructions, action bodies or HTML source.
use super::*;
use ulemi_store::StoreSnapshot;

fn active(snapshot: &StoreSnapshot, id: &str, app: &Value) -> bool {
    identifier(id)
        && app["id"] == id
        && snapshot.get(Table::Preferences, &flag_key(id, "archived")) != Some(&Value::Bool(true))
}

fn nodes<'a>(node: &'a Value, out: &mut Vec<&'a Value>) {
    out.push(node);
    for child in node["children"].as_array().into_iter().flatten() {
        nodes(child, out);
    }
}

fn summary(app: &Value, nodes: &[&Value]) -> Value {
    let spec = &app["spec"];
    let actions = spec["actions"]
        .as_array()
        .into_iter()
        .flatten()
        .map(|a| &a["label"]);
    let headings = nodes.iter().map(|node| {
        let p = &node["props"];
        match node["type"].as_str() {
            Some("Heading") => &p["text"],
            Some("Card") => &p["title"],
            _ => &p["label"],
        }
    });
    let mut labels = Vec::new();
    for label in actions
        .chain(headings)
        .filter_map(Value::as_str)
        .map(str::trim)
    {
        if !label.is_empty() && !labels.contains(&label) {
            labels.push(label);
        }
    }
    let description: String = labels.join(", ").chars().take(160).collect();
    json!({"id":app["id"],"title":spec["title"],"mode":spec["mode"],
        "version":app["version"],"description":description})
}

// Filter full values before clipping, so a match near the end of a long note
// or a later record is still reachable. Each section has its own byte budget.
fn section(
    rows: impl IntoIterator<Item = Value>,
    query: &str,
    mut bytes: usize,
    truncated: &mut bool,
) -> Value {
    let mut output = Vec::new();
    for mut row in rows {
        let mut matched = query.is_empty();
        let mut clipped = false;
        for cell in row.as_object_mut().unwrap().values_mut() {
            let Value::String(text) = cell else {
                matched |= !query.is_empty() && cell.to_string().contains(query);
                continue;
            };
            let hit = if query.is_empty() {
                None
            } else {
                let folded = text.to_lowercase();
                folded.find(query).map(|offset| {
                    if folded.len() == text.len() {
                        return offset;
                    }
                    // Case conversion can change UTF-8 lengths.
                    let mut position = 0;
                    for (i, ch) in text.char_indices() {
                        position += ch.to_lowercase().map(char::len_utf8).sum::<usize>();
                        if position > offset {
                            return i;
                        }
                    }
                    0
                })
            };
            matched |= hit.is_some();
            if text.len() > 1600 {
                let start =
                    text.floor_char_boundary(hit.unwrap_or(0).saturating_sub(400).min(text.len()));
                let end = text.floor_char_boundary((start + 1600).min(text.len()));
                *text = format!(
                    "{}{}{}",
                    if start > 0 { "…" } else { "" },
                    &text[start..end],
                    if end < text.len() { "…" } else { "" }
                );
                clipped = true;
            }
        }
        if !matched {
            continue;
        }
        *truncated |= clipped;
        let size = row.to_string().len() + 1;
        if size > bytes {
            *truncated = true;
            break;
        }
        bytes -= size;
        output.push(row);
    }
    Value::Array(output)
}

pub(super) fn catalog(state: &State) -> Value {
    let snapshot = state.store.snapshot();
    let prefix = account_key("");
    let apps = snapshot
        .prefix(Table::Apps, &prefix)
        .filter_map(|(key, app)| {
            if !active(&snapshot, &key[prefix.len()..], app) {
                return None;
            }
            let mut tree = Vec::new();
            nodes(&app["spec"]["root"], &mut tree);
            Some(summary(app, &tree))
        });
    let mut truncated = false;
    let apps = section(apps, "", 12_000, &mut truncated);
    json!({"apps":apps,"truncated":truncated})
}

fn display_data(tree: &[&Value]) -> impl Iterator<Item = Value> {
    tree.iter().flat_map(|node| {
        let mut data = Vec::new();
        let p = &node["props"];
        let kind = &node["type"];
        match kind.as_str() {
            Some("Heading" | "Text" | "Badge") => data.push(json!({"type":kind,"text":p["text"]})),
            Some("Metric") => data.push(json!({"type":kind,"label":p["label"],"value":p["value"]})),
            Some("List" | "Chart") => {
                let items = if kind == "Chart" {
                    &p["values"]
                } else {
                    &p["items"]
                };
                for (i, item) in items.as_array().into_iter().flatten().enumerate() {
                    data.push(
                        json!({"type":kind,"label":p["label"],"name":p["labels"][i],"value":item}),
                    );
                }
            }
            _ => {}
        }
        data
    })
}

pub(super) fn read(state: &State, id: &str, query: Option<&str>) -> Result<Value, String> {
    if !identifier(id) {
        return Err("Invalid app ID".into());
    }
    let query = query.unwrap_or_default().trim().to_lowercase();
    if query.len() > 512 {
        return Err("Search text too long".into());
    }
    let snapshot = state.store.snapshot();
    let app = snapshot
        .get(Table::Apps, &account_key(id))
        .filter(|app| active(&snapshot, id, app))
        .ok_or("App not found")?;
    let spec = &app["spec"];
    let mut tree = Vec::new();
    nodes(&spec["root"], &mut tree);
    let mut result = summary(app, &tree);
    let prefix = app_prefix(id);
    let mut truncated = false;
    if actions::allowed(spec, "get_app_state") {
        if spec["mode"] == "a2ui" {
            let mut fields = Vec::new();
            actions::fields(&spec["root"], &snapshot, &prefix, &mut fields);
            fields.retain(|f| f["value"].is_string() || f["value"].is_boolean());
            result["fields"] = section(fields, &query, 8000, &mut truncated);
            result["data"] = section(display_data(&tree), &query, 5000, &mut truncated);
        } else if spec["mode"] == "html" {
            let start = format!("{prefix}html.");
            let records = snapshot
                .prefix(Table::Records, &start)
                .filter_map(|(_, row)| {
                    let key = row["key"].as_str()?;
                    let value = row["value"].as_str()?;
                    let name = key.to_ascii_lowercase().replace(['-', '_'], "");
                    if ["password", "apikey", "token", "secret", "authorization"]
                        .iter()
                        .any(|s| name.contains(s))
                        || value.to_ascii_lowercase().contains("<script")
                    {
                        return None;
                    }
                    Some(json!({"key":key, "value":value}))
                });
            result["records"] = section(records, &query, 8000, &mut truncated);
        }
    }
    if actions::allowed(spec, "list_notes") {
        let bodies = actions::allowed(spec, "read_note");
        let start = format!("{prefix}note.");
        let notes = snapshot.prefix(Table::Records, &start).map(|(key, note)| {
            let id = &key[start.len()..];
            let mut entry = json!({"id":id,"title":note["title"].as_str().unwrap_or(id)});
            if bodies && let Some(text) = note["text"].as_str().or_else(|| note.as_str()) {
                entry["text"] = json!(text);
            }
            entry
        });
        result["notes"] = section(notes, &query, 6000, &mut truncated);
    }
    result["truncated"] = json!(truncated);
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn desk_reads_only_current_authorized_data() {
        let _ = rustls_rustcrypto::provider().install_default();
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().join("desk.redb"), 16).unwrap();
        let app = |id: &str, spec: Value| {
            Change(
                Table::Apps,
                account_key(id),
                Some(json!({"id":id,"version":1,"spec":spec})),
            )
        };
        let record =
            |path: &str, value: Value| Change(Table::Records, account_key(path), Some(value));
        let html = json!({"mode":"html","title":"Diary","html":"<script>hidden()</script>"});
        let mut limited = ulemi_core::demo("reading", false).unwrap();
        limited["agent"] = json!({"instructions":"private instructions","tools":["list_notes"]});
        store
            .write(Mutation {
                changes: vec![
                    app("pack", ulemi_core::demo("packing", false).unwrap()),
                    app("limited", limited),
                    app("web", html.clone()),
                    app("old", html),
                    Change(
                        Table::Preferences,
                        flag_key("old", "archived"),
                        Some(json!(true)),
                    ),
                    Change(
                        Table::Apps,
                        "other/foreign".into(),
                        Some(json!({"id":"foreign"})),
                    ),
                    record("pack/node.notes", json!("Flight 42")),
                    record("pack/note.a", json!({"title":"Check","text":"Passport"})),
                    record("limited/node.notes", json!("Private field")),
                    record(
                        "limited/note.b",
                        json!({"title":"Visible","text":"Private body"}),
                    ),
                    record("web/html.1", json!({"key":"todos","value":"Take a walk"})),
                    record(
                        "web/html.2",
                        json!({"key":"api_key","value":"Private token"}),
                    ),
                ],
                ..Mutation::default()
            })
            .await
            .unwrap();
        let state = State::new(store, None);
        let list = catalog(&state);
        assert_eq!(list["apps"].as_array().unwrap().len(), 3);
        assert!(!list.to_string().contains("Flight 42"));
        let pack = read(&state, "pack", None).unwrap();
        assert!(
            pack["description"]
                .as_str()
                .unwrap()
                .contains("Save unpacked items")
        );
        assert_eq!(pack["fields"][3]["value"], "Flight 42");
        assert_eq!(pack["notes"][0]["text"], "Passport");
        let limited = read(&state, "limited", None).unwrap();
        assert_eq!(limited["notes"], json!([{"id":"b","title":"Visible"}]));
        assert!(limited.get("fields").is_none());
        assert!(!limited.to_string().to_lowercase().contains("private"));
        let web = read(&state, "web", None).unwrap();
        assert_eq!(
            web["records"],
            json!([{"key":"todos","value":"Take a walk"}])
        );
        assert!(!web.to_string().contains("hidden()"));
        for id in ["old", "foreign", "missing", "pack/node.notes"] {
            assert!(read(&state, id, None).is_err());
        }
    }

    #[test]
    fn search_before_clipping_includes_late_matches() {
        let rows = [
            json!({"text":"a".repeat(5000)}),
            json!({"text":format!("{}Trip 行李","文".repeat(4000))}),
        ];
        let mut truncated = false;
        let results = section(rows, "trip", 1800, &mut truncated);
        assert_eq!(results.as_array().unwrap().len(), 1);
        assert!(results.to_string().contains("Trip 行李"));
        assert!(truncated && results.to_string().len() <= 1802);
    }
}
