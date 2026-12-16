use super::*;
use ulemi_store::StoreSnapshot;

// Explicit app permissions always take precedence over the default tools.
pub(super) fn allowed(spec: &Value, name: &str) -> bool {
    if spec.get("agent").is_none() && spec.get("actions").is_none() {
        return matches!(
            name,
            "get_app_state"
                | "set_field"
                | "list_notes"
                | "read_note"
                | "save_note"
                | "fetch_page"
                | "get_weather"
        );
    }
    spec["agent"]["tools"]
        .as_array()
        .is_some_and(|tools| tools.iter().any(|tool| tool == name))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct ToolRequest {
    version: u64,
    name: String,
    args: Value,
}

// The trusted shell invokes a workspace read on the foreground app's behalf.
// A frame cannot select a workspace, supply a credential, or turn a read into
// a mutation. Check both app and connection revisions again before delivery.
pub(super) async fn account_tool(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(req): Json<ToolRequest>,
) -> Api<Json<Value>> {
    let name = &req.name;
    if !ulemi_core::ACCOUNT_READS.contains(&name.as_str()) || connections::write(name) {
        return Err(Fault(StatusCode::FORBIDDEN, "Unavailable read".into()));
    }
    let service = connections::service(name).ok_or_else(Fault::missing)?;
    let validate = || -> Api<()> {
        let db = state.store.snapshot();
        let app = desk_tools::active_version(&db, &id, req.version)?;
        if app["spec"]["mode"] != "html" {
            return Err(Fault(StatusCode::FORBIDDEN, "Unavailable read".into()));
        }
        Ok(())
    };
    validate()?;
    if !req.args.is_object() || req.args.to_string().len() > 18000 {
        return Err(Fault::bad("Invalid tool input"));
    }
    let revisions = connections::revisions(&state, &state.store.snapshot());
    let Some(expected) = revisions.get(service) else {
        return Ok(Json(json!({"connection":service})));
    };
    let _permit = state
        .workers
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::Overloaded)?;
    let result = connections::execute(&state, name, &req.args, None).await;
    validate()?;
    if connections::revoked(&state, service, &result) {
        return Ok(Json(json!({"connection":service})));
    }
    connections::unchanged(&state, service, Some(expected))?;
    let result = result.map_err(|err| Fault(StatusCode::BAD_GATEWAY, err))?;
    Ok(Json(json!({"result":result})))
}

pub(super) fn account_reads(user_chat: bool, active: impl FnOnce() -> Vec<Value>) -> Vec<Value> {
    if !user_chat {
        return vec![];
    }
    active()
        .into_iter()
        .filter(|tool| {
            let name = tool["function"]["name"].as_str().unwrap_or_default();
            !connections::write(name)
        })
        .collect()
}

pub(super) fn definitions(keys: &[String], spec: &Value) -> Vec<Value> {
    fn tool(name: &str, description: &str, properties: Value) -> Value {
        let required: Vec<_> = properties.as_object().unwrap().keys().collect();
        json!({"type":"function","function":{"name":name,"description":description,
            "parameters":{"type":"object","properties":properties,"required":required,"additionalProperties":false}}})
    }
    let text = json!({"type":"string"});
    let field = json!({"anyOf":[text,{"type":"boolean"}]});
    let mut tools = vec![
        tool(
            "get_app_state",
            "Read current inputs and checklist. Call this before editing any field.",
            json!({}),
        ),
        tool(
            "save_note",
            "Save a new note in this app and return its unique ID.",
            json!({"title":text,"text":text}),
        ),
        tool(
            "list_notes",
            "List up to 100 note IDs and titles. New agent notes are newest first. Older notes use ID order.",
            json!({}),
        ),
        tool(
            "read_note",
            "Read a note in this app by its ID.",
            json!({"id":text}),
        ),
    ];
    tools.extend(lookup::definitions());
    if !keys.is_empty() {
        tools.push(tool(
            "set_field",
            "Update one field from get_app_state. Copy its exact key and current value as expected. Use text for inputs or booleans for checkboxes. Stop on conflict.",
            json!({"key":{"type":"string","enum":keys},"expected":field,"value":field})
        ));
    }
    tools.retain(|tool| allowed(spec, tool["function"]["name"].as_str().unwrap()));
    if let Some(actions) = spec["actions"].as_array().filter(|a| !a.is_empty()) {
        let ids: Vec<_> = actions.iter().map(|action| &action["id"]).collect();
        let labels: Vec<_> = actions
            .iter()
            .map(|action| json!({"id":action["id"],"label":action["label"]}))
            .collect();
        tools.push(tool(
            "run_action",
            &format!(
                "Run one declared action when requested. Use the ID from this list: {}",
                json!(labels)
            ),
            json!({"action":{"type":"string","enum":ids}}),
        ));
    }
    tools
}

// Match web/app.js recordHash, including JS charCodeAt on surrogate pairs.
pub(super) fn hash(text: &str) -> u32 {
    text.encode_utf16().fold(2166136261u32, |h, unit| {
        (h ^ u32::from(unit)).wrapping_mul(16777619)
    })
}

fn record_hash(text: &str) -> String {
    let mut hash = hash(text);
    let mut digits = String::new();
    loop {
        digits.push(char::from_digit(hash % 36, 36).unwrap());
        hash /= 36;
        if hash == 0 {
            return digits.chars().rev().collect();
        }
    }
}

pub(super) fn fields(node: &Value, snapshot: &StoreSnapshot, prefix: &str, out: &mut Vec<Value>) {
    let Some(id) = node["id"].as_str() else {
        return;
    };
    let props = &node["props"];
    let stored = |key: &str| snapshot.get(Table::Records, &format!("{prefix}{key}"));
    let label = props["label"].as_str().filter(|s| !s.is_empty());
    match node["type"].as_str() {
        Some("Input") => {
            let mut key = format!("node.{id}");
            if key.len() > 96 {
                key = format!("node.{}", record_hash(id));
            }
            let label = label
                .or_else(|| props["placeholder"].as_str().filter(|s| !s.is_empty()))
                .unwrap_or(id);
            let value = stored(&key)
                .filter(|v| !v.is_null())
                .cloned()
                .unwrap_or_else(|| json!(props["value"].as_str().unwrap_or_default()));
            out.push(json!({"id":id,"key":key,"type":"input","label":label,"value":value}));
        }
        Some("Checklist") => {
            let mut seen = HashMap::new();
            let node_hash = record_hash(id);
            for item in props["items"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
            {
                let index = seen.entry(item).or_insert(0);
                let key = format!("check.{node_hash}.{}.{index}", record_hash(item));
                *index += 1;
                // Legacy CRUD records can contain any JSON. Mirror Boolean(value)
                // for display and allow edits only when the stored type matches.
                let checked = match stored(&key) {
                    None | Some(Value::Null) => false,
                    Some(Value::Bool(b)) => *b,
                    Some(Value::String(s)) => !s.is_empty(),
                    Some(v) => v.as_f64() != Some(0.0),
                };
                out.push(
                    json!({"id":id,"key":key,"type":"checkbox","group":label.unwrap_or(id),
                                "label":item,"value":checked,"checked":checked}),
                );
            }
        }
        _ => {}
    }
    for child in node["children"].as_array().into_iter().flatten() {
        fields(child, snapshot, prefix, out);
    }
}

pub(super) fn supplied_url(prompt: &str, url: &str) -> bool {
    (url.starts_with("https://") || url.starts_with("http://"))
        && prompt
            .split(|c: char| c.is_whitespace() || "<>\"‘’“”`（）()，。！？、：".contains(c))
            .any(|token| token == url)
}

pub(super) fn note_id() -> String {
    // Reverse milliseconds keep new notes ahead of older UUIDs in prefix scans.
    format!("0-{:020}-{}", u64::MAX - now() as u64, new_id())
}

pub(super) async fn run(
    store: &Store,
    id: &str,
    name: &str,
    args: &Value,
    user_prompt: &str,
    app_version: u64,
) -> Result<Value, String> {
    if !identifier(id) {
        return Err("Invalid app ID".into());
    }
    let argc = args.as_object().ok_or("Expected an object")?.len();
    let text = |k: &str| {
        args[k]
            .as_str()
            .filter(|s| !s.trim().is_empty())
            .ok_or("Missing text argument")
    };
    let prefix = app_prefix(id);
    let snapshot = store.snapshot();
    let app = snapshot
        .get(Table::Apps, &account_key(id))
        .ok_or("App not found")?;
    if app["version"].as_u64() != Some(app_version) {
        return Err("The app was revised during this turn. Stop editing.".into());
    }
    if !allowed(&app["spec"], name) {
        return Err("This tool is disabled for the current app".into());
    }
    if let Some(result) = utilities::run(name, args) {
        return result;
    }
    let (key, value, guards, receipt) = match (name, argc) {
        ("get_app_state", 0) | ("set_field", 3) => {
            let spec = &app["spec"];
            let mut items = Vec::new();
            fields(&spec["root"], &snapshot, &prefix, &mut items);
            if name == "get_app_state" {
                return Ok(
                    json!({"title":spec["title"],"mode":spec["mode"],"version":app["version"],"fields":items}),
                );
            }
            let key = text("key")?;
            let mut matching = items.iter().filter(|item| item["key"] == key);
            let field = matching.next().ok_or("Unknown field key")?;
            if matching.next().is_some() {
                return Err("Ambiguous field key".into());
            }
            let value = &args["value"];
            let valid = if field["type"] == "checkbox" {
                value.is_boolean() && args["expected"].is_boolean()
            } else {
                value
                    .as_str()
                    .is_some_and(|v| v.encode_utf16().count() <= 8000)
                    && args["expected"].is_string()
            };
            let path = format!("{prefix}{key}");
            let old = snapshot.get(Table::Records, &path).cloned();
            if !valid
                || field["value"] != args["expected"]
                || old
                    .as_ref()
                    .is_some_and(|v| !v.is_null() && v != &args["expected"])
            {
                return Err("Invalid value or stale field. Read the current state again.".into());
            }
            if value == &field["value"] {
                return Ok(json!({"unchanged":true,"key":key,"value":value,"changes":[]}));
            }
            let guards = vec![
                Guard::Version(account_key(id), app_version),
                Guard::Expected(Table::Records, path.clone(), old),
            ];
            (
                path,
                value.clone(),
                guards,
                json!({"saved":true,"changes":[{"key":key,"value":value}]}),
            )
        }
        ("save_note", 2) => {
            let (title, body) = (text("title")?, text("text")?);
            if title.len() > 240 || body.len() > 24_000 {
                return Err("Note too long".into());
            }
            let note = note_id();
            let path = format!("{prefix}note.{note}");
            let guards = vec![
                Guard::Version(account_key(id), app_version),
                Guard::Missing(Table::Records, path.clone()),
            ];
            (
                path,
                json!({"title":title,"text":body}),
                guards,
                json!({"saved":true,"id":note,"title":title,"changes":[{"id":note,"title":title}]}),
            )
        }
        ("list_notes", 0) => {
            let start = format!("{prefix}note.");
            let mut records = snapshot.prefix(Table::Records, &start);
            let notes: Vec<_> = records
                .by_ref()
                .take(100)
                .map(|(path, value)| {
                    let id = &path[start.len()..];
                    json!({"id":id,"title":value["title"].as_str().unwrap_or(id)})
                })
                .collect();
            return Ok(json!({"notes":notes,"truncated":records.next().is_some()}));
        }
        ("read_note", 1) => {
            let note = text("id")?;
            if !identifier(&format!("note.{note}")) {
                return Err("Invalid note ID".into());
            }
            let value = snapshot
                .get(Table::Records, &format!("{prefix}note.{note}"))
                .ok_or("Note not found")?;
            return Ok(json!({"id":note,"note":value}));
        }
        ("fetch_page", 1) => {
            drop(snapshot);
            return lookup::fetch(text("url")?, user_prompt).await;
        }
        _ => return Err("Unknown action or invalid arguments".into()),
    };
    drop(snapshot);
    if receipt.to_string().len() > 48_000 {
        return Err("Tool result too large".into());
    }
    store
        .write(Mutation {
            guards,
            changes: vec![Change(Table::Records, key, Some(value))],
            ..Mutation::default()
        })
        .await
        .map_err(|e| e.to_string())?;
    Ok(receipt)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn account_reads_require_active_scope_and_direct_chat() {
        assert!(account_reads(false, mail::definitions).is_empty());
        assert!(account_reads(true, Vec::new).is_empty());
        assert!(
            account_reads(true, mail::definitions)
                .iter()
                .any(|d| d["function"]["name"] == "gmail_search")
        );
        let mut spec = ulemi_core::demo("reading", false).unwrap();
        spec["agent"] = json!({"tools":[]});

        for tool in github::definitions()
            .into_iter()
            .chain(google::definitions())
            .chain(mail::definitions())
        {
            let name = tool["function"]["name"].as_str().unwrap();
            spec["agent"]["tools"] = json!([name]);
            assert_eq!(
                AppSpec::parse(spec.clone()).is_ok(),
                !connections::write(name),
                "{name}"
            );
            assert_eq!(
                account_reads(true, || vec![tool.clone()]).is_empty(),
                connections::write(name)
            );
        }
    }

    #[test]
    fn fetch_requires_a_whole_user_url() {
        let url = "https://example.org/a?q=1";
        assert!(supplied_url(&format!("阅读：{url}。"), url));
        assert!(!supplied_url(url, "https://example.org/a"));
        assert!(!supplied_url(url, &format!("{url}&extra=data")));
        assert!(!supplied_url(
            &format!("https://other.org/?next={url}"),
            url
        ));
    }

    #[tokio::test]
    async fn app_actions_persist_and_reject_conflicting_writes() {
        let dir = tempfile::tempdir().unwrap();
        let db = Store::open(dir.path().join("scratch.redb"), 16).unwrap();
        let app = json!({"version":1,"spec":{"mode":"a2ui","title":"Tasks","root":{
        "id":"root","type":"Stack","children":[
            {"id":"a".repeat(92),"type":"Input","props":{"label":"Owner","value":"A"}},
            {"id":"tasks","type":"Checklist","props":{"items":["喝水💧","喝水💧"]}}
        ]}}});
        db.write(Mutation {
            changes: ["one", "two"]
                .map(|id| Change(Table::Apps, account_key(id), Some(app.clone())))
                .into(),
            ..Mutation::default()
        })
        .await
        .unwrap();
        let empty = json!({});
        let state = run(&db, "one", "get_app_state", &empty, "", 1)
            .await
            .unwrap();
        // Constants generated by the browser's recordHash.
        assert_eq!(state["fields"][0]["key"], "node.dtbzht");
        assert_eq!(state["fields"][2]["key"], "check.1c1urpp.vz4en8.1");
        let keys = vec![String::from("node.dtbzht")];
        assert!(
            definitions(&[], &app["spec"])
                .iter()
                .all(|tool| tool["function"]["name"] != "set_field")
        );
        let tools = definitions(&keys, &app["spec"]);
        let setter = tools
            .iter()
            .find(|t| t["function"]["name"] == "set_field")
            .unwrap();
        assert_eq!(
            setter["function"]["parameters"]["properties"]["key"]["enum"],
            json!(keys)
        );
        let change = json!({"key":"node.dtbzht","expected":"A","value":"B"});
        let other = json!({"key":"node.dtbzht","expected":"A","value":"C"});
        // Same field key and value, but a different turn-start version.
        assert!(run(&db, "one", "set_field", &change, "", 0).await.is_err());
        let (a, b) = tokio::join!(
            run(&db, "one", "set_field", &change, "", 1),
            run(&db, "one", "set_field", &other, "", 1)
        );
        assert_ne!(a.is_ok(), b.is_ok());
        let winner = a.or(b).unwrap();
        let mut args = json!({"key":"check.1c1urpp.vz4en8.1","expected":false,"value":true});
        run(&db, "one", "set_field", &args, "", 1).await.unwrap();
        args["expected"] = json!(true);
        args["value"] = json!("false");
        assert!(run(&db, "one", "set_field", &args, "", 1).await.is_err());
        args["key"] = json!("note.test");
        assert!(run(&db, "one", "set_field", &args, "", 1).await.is_err());
        let state = run(&db, "one", "get_app_state", &empty, "", 1)
            .await
            .unwrap();
        assert_eq!(state["fields"][0]["value"], winner["changes"][0]["value"]);
        let long = json!({"key":"node.dtbzht","expected":state["fields"][0]["value"],"value":"字".repeat(8000)});
        let receipt = run(&db, "one", "set_field", &long, "", 1).await.unwrap();
        assert!(receipt.to_string().len() <= 48_000);
        assert_eq!(receipt["changes"][0]["value"], long["value"]);
        assert_eq!(state["fields"][1]["checked"], false);
        assert_eq!(state["fields"][2]["checked"], true);
        let note = json!({"title":"Entry","text":"Saved"});
        let saved = run(&db, "one", "save_note", &note, "", 1).await.unwrap();
        let second = run(&db, "one", "save_note", &note, "", 1).await.unwrap();
        assert_ne!(saved["id"], second["id"]);
        let id = json!({"id":saved["id"]});
        assert_eq!(
            run(&db, "one", "read_note", &id, "", 1).await.unwrap()["note"],
            note
        );
        assert!(run(&db, "two", "read_note", &id, "", 1).await.is_err());
        db.write(Mutation {
            changes: (0..100)
                .map(|i| {
                    Change(
                        Table::Records,
                        format!("{}note.legacy-{i}", app_prefix("one")),
                        Some(json!("old")),
                    )
                })
                .collect(),
            ..Mutation::default()
        })
        .await
        .unwrap();
        let listed = run(&db, "one", "list_notes", &empty, "", 1).await.unwrap();
        let notes = listed["notes"].as_array().unwrap();
        assert_eq!(notes.len(), 100);
        assert_eq!(listed["truncated"], true);
        assert!(notes[..2].iter().any(|note| note["id"] == second["id"]));
    }
}
