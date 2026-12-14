//! Program definitions are immutable workspace versions. A launcher contains
//! only an app ID, never a snapshot of the app, a credential or its records.
use super::*;
use std::sync::LazyLock;
include!(concat!(env!("OUT_DIR"), "/library.rs"));

static APPS: LazyLock<Vec<Value>> = LazyLock::new(|| {
    ["catalog.json", "work.json", "studio.json", "play.json"]
        .into_iter()
        .filter_map(bundled)
        .flat_map(|raw| serde_json::from_str::<Vec<Value>>(raw).expect("invalid bundled catalog"))
        .collect()
});

pub(super) async fn catalog() -> Json<Vec<Value>> {
    Json(APPS.clone())
}

pub(super) fn app(id: &str, zh: bool) -> Api<Value> {
    let item = APPS
        .iter()
        .find(|v| v["id"] == id)
        .ok_or_else(Fault::missing)?;
    let title = item[if zh { "zh" } else { "title" }].as_str().unwrap();
    let code = bundled(&format!("{id}.js")).ok_or_else(Fault::missing)?;
    let mut css = bundled("library.css").unwrap().to_string();
    let mut common = bundled("common.js").unwrap().to_string();
    if item["category"] == "play" && id != "tabletop-desk" {
        css.push_str(bundled("play.css").unwrap_or_default());
        common.push_str(bundled("play.js").unwrap_or_default());
    } else if item["work"] == true {
        css.push_str(bundled("work.css").unwrap_or_default());
    }
    let html = bundled("shell.html")
        .unwrap()
        .replace("@@LANG@@", if zh { "zh" } else { "en" })
        .replace("@@ID@@", id)
        .replace("@@TITLE@@", title)
        .replace("@@CSS@@", &css)
        .replace("@@COMMON@@", &common)
        .replace(
            "@@DOCUMENTS@@",
            if item["documents"] == true {
                bundled("documents.js").unwrap()
            } else {
                ""
            },
        )
        .replace("@@TOOL@@", code);
    Ok(json!({"mode":"html","title":title,"html":html,
        "agent":{"instructions":"Help the user inspect and organize this app. Save a note only on request.","tools":["get_app_state","list_notes","read_note","save_note","calculate","statistics"]}}))
}

// Launch requests from different devices share the same installation. Keep
// explicit POST /api/apps available for callers that intentionally make copies.
pub(super) async fn open(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(mut input): Json<Input>,
) -> Api<(StatusCode, Json<Value>)> {
    if !identifier(&id)
        || !(APPS.iter().any(|v| v["id"] == id)
            || matches!(id.as_str(), "reading" | "packing" | "dinner" | "research"))
    {
        return Err(Fault::missing());
    }
    input.demo = Some(id.clone());
    input.prompt.clear();
    input.patch = None;
    input.expected_version = None;
    let key = format!("mini/{ACCOUNT}/{id}");
    // Releasing an obsolete claim uses compare-and-swap so a slow client
    // cannot invalidate a new installation that completed in the meantime.
    let db = state.store.snapshot();
    if let Some(prior) = db.get(Table::Idempotency, &key) {
        let app = prior["app_id"].as_str().ok_or(Error::Storage)?;
        let job = prior["job_id"].as_str().ok_or(Error::Storage)?;
        if db.get(Table::Apps, &account_key(app)).is_some()
            || state.streams.lock().await.contains_key(job)
        {
            return Ok((StatusCode::ACCEPTED, Json(prior.clone())));
        }
        let stale = prior.clone();
        let live = state.store.snapshot();
        if live.get(Table::Apps, &account_key(app)).is_some() {
            return Ok((StatusCode::ACCEPTED, Json(stale)));
        }
        let result = state
            .store
            .write(Mutation {
                guards: vec![Guard::Expected(
                    Table::Idempotency,
                    key.clone(),
                    Some(stale),
                )],
                changes: vec![Change(Table::Idempotency, key.clone(), None)],
                ..Mutation::default()
            })
            .await;
        if !matches!(result, Err(Error::Conflict)) {
            result?;
        }
    }
    enqueue_with_receipt(state, None, input, key).await
}
