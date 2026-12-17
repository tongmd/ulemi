use super::*;
use std::collections::HashSet;
use ulemi_core::{Action, Step};
use ulemi_store::StoreSnapshot;

// Always resolve from the stored, validated spec. Callers supply only an ID.
pub(super) fn resolve(spec: &Value, action: &str) -> Result<Action, String> {
    let (AppSpec::A2ui { actions, .. } | AppSpec::Html { actions, .. }) =
        AppSpec::parse(spec.clone())?;
    actions
        .into_iter()
        .find(|a| a.id == action)
        .ok_or_else(|| "Unknown app action".into())
}

fn lines(text: &str) -> Vec<String> {
    text.lines()
        .filter(|s| !s.trim().is_empty())
        .map(str::to_owned)
        .collect()
}

fn selected(context: &Value) -> Result<Vec<String>, String> {
    let mut rows = match &context["selected"] {
        Value::String(text) => lines(text),
        Value::Array(items) => items
            .iter()
            .map(|item| {
                item.as_str()
                    .map(str::to_owned)
                    .ok_or("Expected selected text")
            })
            .collect::<Result<Vec<_>, _>>()?,
        _ => return Err("Select text or items first".into()),
    };
    rows.retain(|row| !row.trim().is_empty());
    if rows.is_empty() {
        return Err("Select text or items first".into());
    }
    Ok(rows)
}

fn expect(snapshot: &StoreSnapshot, update: &mut Mutation, path: &str) {
    let old = snapshot.get(Table::Records, path).cloned();
    update
        .guards
        .push(Guard::Expected(Table::Records, path.to_owned(), old));
}

pub(super) async fn run(
    state: &State,
    id: &str,
    version: u64,
    action: &str,
    context: &Value,
    mut progress: impl FnMut(&str) -> Result<(), String>,
) -> Result<Value, String> {
    if !identifier(id) {
        return Err("Invalid app ID".into());
    }
    let snapshot = state.store.snapshot().clone();
    let app = snapshot
        .get(Table::Apps, &account_key(id))
        .ok_or("App not found")?;
    if app["version"].as_u64() != Some(version) {
        return Err("The app changed. Refresh and retry.".into());
    }
    let spec = &app["spec"];
    let action = resolve(spec, action)?;
    let prefix = app_prefix(id);
    let html = spec["mode"] == "html";
    let mut fields = Vec::new();
    actions::fields(&spec["root"], &snapshot, &prefix, &mut fields);
    let mut keys = HashSet::new();
    if fields.iter().any(|item| !keys.insert(item["key"].as_str())) {
        return Err("Ambiguous field key".into());
    }
    let input = |field: &str| -> Result<(String, String, &str), String> {
        if html {
            let path = format!("{prefix}html.{:08x}", actions::hash(field));
            let value = match snapshot.get(Table::Records, &path) {
                Some(v) if v["key"] == field => {
                    v["value"].as_str().ok_or("Invalid storage value")?
                }
                Some(_) => return Err("Ambiguous storage key".into()),
                None => "",
            };
            return Ok((path, field.to_owned(), value));
        }
        let item = fields
            .iter()
            .find(|f| f["id"] == field && f["type"] == "input")
            .ok_or("Unknown input")?;
        let key = item["key"].as_str().ok_or("Unknown input")?;
        Ok((
            format!("{prefix}{key}"),
            key.to_owned(),
            item["value"].as_str().ok_or("Invalid input value")?,
        ))
    };

    let required = |field: &str| {
        let (path, _, value) = input(field)?;
        if value.trim().is_empty() {
            let label = fields
                .iter()
                .find(|f| f["id"] == field)
                .and_then(|f| f["label"].as_str())
                .unwrap_or(field);
            return Err(if label.is_ascii() {
                format!("Enter {label} first")
            } else {
                format!("请先填写{label}")
            });
        }
        Ok((path, value.trim()))
    };

    // Stage effects in memory. Guard the source records too, so an edit during
    // analysis cannot leave stale derived fields or a partially written note.
    let mut update = Mutation::default();
    update.guards.push(Guard::Version(account_key(id), version));
    let mut changes = Vec::new();
    let mut sources = Vec::new();
    let claim = schedules::claim(&snapshot, id, &action.id, context)?;
    let mut subscription = String::new();
    let mut pinned = None;
    if let Some((guard, schedule, topic)) = claim {
        update.guards.push(guard);
        subscription = format!("{schedule}/");
        pinned = topic;
    }
    let watch = format!("paper-watch/{prefix}{subscription}{}", action.id);
    let mut rows: Vec<String> = Vec::new();
    for step in &action.steps {
        progress(step.name())?;
        match step {
            Step::DailyPost { .. } => {
                let site = state
                    .publisher
                    .as_ref()
                    .ok_or("No public journal connected")?;
                let scheduled = !subscription.is_empty();
                let slot = if scheduled {
                    context["slot"].as_i64().ok_or("Invalid publishing date")?
                } else {
                    now() as i64
                };
                let date = chrono::DateTime::from_timestamp_millis(slot)
                    .ok_or("Invalid publishing date")?
                    .with_timezone(&site.time_zone)
                    .date_naive();
                let draft =
                    diary::draft(state, date, site.time_zone, &site.author, &site.style).await?;
                if scheduled {
                    schedules::check_publication(state, id, &action.id, context, site.view())?;
                    progress("commit")?;
                    let url = site.publish(date, &draft).await?;
                    rows.push(format!("已提交 {date} 的日记，网站更新后可查看。\n{url}"));
                } else {
                    rows.push(draft);
                }
            }
            Step::Input { field } => {
                let (path, _, value) = input(field)?;
                expect(&snapshot, &mut update, &path);
                rows = lines(value);
            }
            Step::Inputs { fields } => {
                let mut data = serde_json::Map::new();
                required(&fields[0])?;
                for field in fields {
                    let (path, _, value) = input(field)?;
                    expect(&snapshot, &mut update, &path);
                    data.insert(field.clone(), json!(value.trim()));
                }
                rows.push(Value::Object(data).to_string());
            }
            Step::SearchPapers { field, empty } => {
                let query = if let Some(topic) = pinned.as_deref() {
                    topic
                } else {
                    let (path, query) = required(field)?;
                    expect(&snapshot, &mut update, &path);
                    query
                };
                let args = json!({"query":query});
                let papers = schedules::paper_search(state, id, &action.id, context, query, || {
                    public_tools::papers(&args, true)
                })
                .await?;
                let current = state.store.snapshot();
                for item in papers["works"].as_array().ok_or("Missing papers")? {
                    let doi = item["doi"]
                        .as_str()
                        .ok_or("Missing DOI")?
                        .to_ascii_lowercase();
                    let key = format!("paper/{prefix}{subscription}{doi}");
                    if current.get(Table::Idempotency, &key).is_some() {
                        continue;
                    }
                    // Claim each DOI in the same transaction that saves the note.
                    if matches!(action.steps.last(), Some(Step::SaveNote { .. })) {
                        update
                            .guards
                            .push(Guard::Missing(Table::Idempotency, key.clone()));
                        update
                            .changes
                            .push(Change(Table::Idempotency, key, Some(json!(true))));
                    }
                    let text = |k: &str| item[k].as_str().unwrap_or_default();
                    sources.push(json!({"title":text("title"),"url":text("url")}));
                    rows.push(format!(
                        "{}   {}\n{}\n{}",
                        text("date"),
                        text("venue"),
                        text("title"),
                        text("url")
                    ));
                }
                if rows.is_empty() {
                    return Ok(json!({"text":empty,"changes":[]}));
                }
                // Concurrent searches can return different subsets of the same topic.
                // Publish one coherent digest per snapshot, leaving unseen DOIs eligible.
                if matches!(action.steps.last(), Some(Step::SaveNote { .. })) {
                    update.guards.push(Guard::Expected(
                        Table::Idempotency,
                        watch.clone(),
                        snapshot.get(Table::Idempotency, &watch).cloned(),
                    ));
                    update.changes.push(Change(
                        Table::Idempotency,
                        watch.clone(),
                        Some(json!(new_id())),
                    ));
                }
                rows.insert(0, query.to_owned());
            }
            Step::Checked { field } | Step::Unchecked { field } => {
                let wanted = matches!(step, Step::Checked { .. });
                for item in fields.iter().filter(|f| f["id"] == *field) {
                    let path = format!("{prefix}{}", item["key"].as_str().unwrap());
                    expect(&snapshot, &mut update, &path);
                    if item["checked"] == wanted {
                        rows.push(item["label"].as_str().unwrap().to_owned());
                    }
                }
            }
            Step::Selected {} => rows = selected(context)?,
            // The URL is a literal in the approved action. No interpolation,
            // model, field, or invocation argument can choose the destination.
            Step::FetchPage { url } => rows = lines(&ulemi_tools::fetch(url).await?),
            Step::Filter { contains } => rows.retain(|row| row.contains(contains)),
            Step::Dedup {} => {
                let mut seen = HashSet::new();
                rows.retain(|row| seen.insert(row.clone()));
            }
            Step::Sort { descending } => {
                rows.sort();
                if *descending {
                    rows.reverse();
                }
            }
            Step::Map { prefix, suffix } => {
                for row in &mut rows {
                    *row = format!("{prefix}{row}{suffix}");
                }
            }
            Step::Count {} => rows = vec![rows.len().to_string()],
            Step::Sum {} => {
                let mut sum = 0.0;
                for row in &rows {
                    sum += row
                        .trim()
                        .parse::<f64>()
                        .map_err(|_| "Expected a number on each line")?;
                    if !sum.is_finite() {
                        return Err("Sum must be finite".into());
                    }
                }
                rows = vec![sum.to_string()];
            }
            Step::Analyze { prompt } => {
                if rows.is_empty() {
                    return Err("No items to analyze".into());
                }
                let instructions = spec["agent"]["instructions"].as_str().unwrap_or_default();
                let prompt = format!("{instructions}\n{prompt}");
                rows = lines(&state.model.analyze(prompt.trim(), &rows.join("\n")).await?);
            }
            // A watch adds an independent note. It must not replace the
            // visible result of a concurrent, unrelated search in the app.
            Step::SetField { .. } if pinned.is_some() => (),
            Step::SetField { field } => {
                let (path, key, old) = input(field)?;
                let value = rows.join("\n");
                if value.trim().is_empty() || value.encode_utf16().count() > 8000 {
                    return Err("Empty or oversized field result".into());
                }
                expect(&snapshot, &mut update, &path);
                if old == value {
                    continue;
                }
                if update.changes.iter().any(|c| c.1 == path) {
                    return Err("Duplicate storage key".into());
                }
                let record = if html {
                    json!({"key":key,"value":value})
                } else {
                    json!(value)
                };
                update
                    .changes
                    .push(Change(Table::Records, path, Some(record)));
                changes.push(json!({"key":key,"value":value}));
            }
            Step::SaveNote { title } => {
                let text = rows.join("\n");
                if text.trim().is_empty() {
                    return Err("No items to save".into());
                }
                let note = actions::note_id();
                let path = format!("{prefix}note.{note}");
                update
                    .guards
                    .push(Guard::Missing(Table::Records, path.clone()));
                update.changes.push(Change(
                    Table::Records,
                    path,
                    Some(json!({"title":title,"text":text})),
                ));
                changes.push(json!({"id":note,"title":title}));
            }
        }
        if rows.len() > 1000
            || rows.iter().map(String::len).sum::<usize>() + rows.len().saturating_sub(1) > 24_000
        {
            return Err("Action result exceeds 1000 items or 24 KB".into());
        }
    }
    let mut result = json!({"text":rows.join("\n"),"changes":changes});
    if !sources.is_empty() {
        result["sources"] = Value::Array(sources);
    }
    if result.to_string().len() > 48_000 {
        return Err("Action receipt too large".into());
    }
    if !update.changes.is_empty() {
        progress("commit")?;
        if let Err(error) = state.store.write(update).await {
            // A manual refresh and the scheduler may have started from the same form.
            if matches!(error, Error::Conflict)
                && let Some(Step::SearchPapers { field, empty }) = action.steps.first()
            {
                let live = state.store.snapshot();
                let (path, _, _) = input(field)?;
                if live.get(Table::Records, &path) == snapshot.get(Table::Records, &path)
                    && live.get(Table::Apps, &account_key(id)) == Some(app)
                    && live.get(Table::Idempotency, &watch)
                        != snapshot.get(Table::Idempotency, &watch)
                {
                    return Ok(json!({"text":empty,"changes":[]}));
                }
            }
            return Err(error.to_string());
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn setup(spec: Value) -> (tempfile::TempDir, State) {
        let _ = rustls_rustcrypto::provider().install_default();
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().join("scratch.redb"), 16).unwrap();
        store
            .write(Mutation {
                changes: vec![Change(
                    Table::Apps,
                    account_key("test"),
                    Some(json!({"version":1,"spec":spec})),
                )],
                ..Mutation::default()
            })
            .await
            .unwrap();
        (dir, State::new(store, None))
    }

    #[tokio::test]
    async fn planners_require_visible_inputs_and_permissions_before_dispatch() {
        for zh in [true, false] {
            for (template, action, field) in [
                ("travel-plan", "plan", "destination"),
                ("paper-watch", "watch", "topic"),
            ] {
                let mut spec = library::app(template, zh).unwrap();
                resolve(&spec, action).unwrap();
                let (_dir, state) = setup(spec.clone()).await;
                let result = run(
                    &state,
                    "test",
                    1,
                    action,
                    &json!({"topic":"private"}),
                    |_| Ok(()),
                )
                .await;
                let error = result.unwrap_err();
                assert!(error.contains(if zh { "请先填写" } else { "Enter" }));
                assert_eq!(
                    state
                        .store
                        .snapshot()
                        .prefix(Table::Records, &app_prefix("test"))
                        .count(),
                    0
                );
                let tools = spec["agent"]["tools"].as_array_mut().unwrap();
                let permission = tools.pop().unwrap();
                assert!(resolve(&spec, action).is_err());
                spec["agent"]["tools"]
                    .as_array_mut()
                    .unwrap()
                    .push(permission);
                if field == "topic" {
                    spec["actions"][0]["steps"][0]["field"] = json!("private");
                } else {
                    spec["actions"][0]["steps"][0]["fields"] = json!([field, field]);
                }
                assert!(resolve(&spec, action).is_err());
            }
        }
    }

    #[tokio::test]
    async fn scoped_tools_and_packing_action_read_current_values() {
        let spec = ulemi_core::demo("packing", false).unwrap();
        let tools = actions::definitions(&[], &spec);
        assert!(tools.iter().any(|t| t["function"]["name"] == "run_action"));
        assert!(!tools.iter().any(|t| t["function"]["name"] == "fetch_page"));
        let (_dir, state) = setup(spec).await;
        let denied = actions::run(
            &state.store,
            "test",
            "fetch_page",
            &json!({"url":"https://example.org"}),
            "",
            1,
        )
        .await
        .unwrap_err();
        assert!(denied.contains("disabled"));
        let fields = actions::run(&state.store, "test", "get_app_state", &json!({}), "", 1)
            .await
            .unwrap();
        let change = json!({"key":fields["fields"][0]["key"],"expected":false,"value":true});
        actions::run(&state.store, "test", "set_field", &change, "", 1)
            .await
            .unwrap();
        let mut events = Vec::new();
        let result = run(&state, "test", 1, "remaining", &Value::Null, |op| {
            events.push(op.to_owned());
            Ok(())
        })
        .await
        .unwrap();
        assert_eq!(
            events,
            ["unchecked", "dedup", "sort", "save_note", "commit"]
        );
        assert_eq!(result["text"], "Charger\nTravel journal");
        let id = json!({"id":result["changes"][0]["id"]});
        let read = actions::run(&state.store, "test", "read_note", &id, "", 1)
            .await
            .unwrap();
        assert_eq!(read["note"]["text"], result["text"]);
        assert!(
            run(&state, "test", 2, "remaining", &Value::Null, |_| Ok(()))
                .await
                .is_err()
        );
        assert!(
            run(&state, "test", 1, "unknown", &Value::Null, |_| Ok(()))
                .await
                .is_err()
        );
    }

    #[tokio::test]
    async fn html_selected_items_round_trip_with_no_redundant_write() {
        let (_dir,state) = setup(json!({"mode":"html","title":"Total","html":"<p>Sum</p>",
            "agent":{"tools":["get_app_state","set_field"]},"actions":[
                {"id":"total","label":"Total","steps":[{"op":"selected"},{"op":"filter","contains":"1"},
                    {"op":"dedup"},{"op":"sum"},{"op":"set_field","field":"total"}]},
                {"id":"show","label":"Show","steps":[{"op":"input","field":"total"},{"op":"map","prefix":"$"}]}
            ]})).await;
        let total = |data| run(&state, "test", 1, "total", data, |_| Ok(()));
        let selected = json!({"selected":["13","2","13","10"]});
        let result = total(&selected).await.unwrap();
        assert_eq!(result["changes"], json!([{"key":"total","value":"23"}]));
        assert_eq!(total(&selected).await.unwrap()["changes"], json!([]));
        assert!(total(&Value::Null).await.is_err());
        assert!(total(&json!({"selected":["1e999"]})).await.is_err());
        let show = run(&state, "test", 1, "show", &Value::Null, |_| Ok(()))
            .await
            .unwrap();
        assert_eq!(show["text"], "$23");
    }

    #[tokio::test]
    async fn cancel_or_concurrent_edit_leaves_no_partial_effects() {
        let mut spec = ulemi_core::demo("packing", false).unwrap();
        spec["actions"][0]["steps"] = json!([
            {"op":"checked","field":"items"},{"op":"count"},{"op":"set_field","field":"notes"},
            {"op":"save_note","title":"Packed count"}
        ]);
        let (_dir, state) = setup(spec).await;
        let fields = actions::run(&state.store, "test", "get_app_state", &json!({}), "", 1)
            .await
            .unwrap();
        let source = format!(
            "{}{}",
            app_prefix("test"),
            fields["fields"][0]["key"].as_str().unwrap()
        );
        let canceled = run(&state, "test", 1, "remaining", &Value::Null, |step| {
            if step == "commit" {
                return Err("Stopped".into());
            }
            Ok(())
        })
        .await;
        assert_eq!(canceled.unwrap_err(), "Stopped");
        assert_eq!(
            state
                .store
                .snapshot()
                .prefix(Table::Records, &app_prefix("test"))
                .count(),
            0
        );
        let raced = run(&state, "test", 1, "remaining", &Value::Null, |step| {
            if step == "commit" {
                // Queue an edit ahead of the single workflow mutation.
                drop(
                    state
                        .store
                        .submit(Mutation {
                            changes: vec![Change(
                                Table::Records,
                                source.clone(),
                                Some(json!(true)),
                            )],
                            ..Mutation::default()
                        })
                        .unwrap(),
                );
            }
            Ok(())
        })
        .await;
        assert_eq!(raced.unwrap_err(), Error::Conflict.to_string());
        assert_eq!(
            state
                .store
                .snapshot()
                .prefix(Table::Records, &app_prefix("test"))
                .count(),
            1
        );
        let saved = run(&state, "test", 1, "remaining", &Value::Null, |_| Ok(()))
            .await
            .unwrap();
        assert_eq!(saved["changes"][0], json!({"key":"node.notes","value":"1"}));
        assert_eq!(saved["changes"][1]["title"], "Packed count");
    }
}
