//! Optional prebuilt apps. The catalog contains data only. All installs follow
//! the normal app validation, sandbox, storage and revision paths.
use super::*;
use std::path::PathBuf;

fn directory() -> Option<PathBuf> {
    std::env::var_os("ULEMI_LIBRARY_DIR").map(PathBuf::from)
}

pub(super) async fn catalog() -> Json<Vec<Value>> {
    let Some(dir) = directory() else {
        return Json(vec![]);
    };
    let index = tokio::fs::read(dir.join("index.json"))
        .await
        .unwrap_or_default();
    Json(serde_json::from_slice(&index).unwrap_or_default())
}

async fn read(id: &str, ext: &str) -> Api<String> {
    if !identifier(id) || id.contains('.') {
        return Err(Fault::missing());
    }
    let file = directory()
        .ok_or_else(Fault::missing)?
        .join(format!("{id}.{ext}"));
    tokio::fs::read_to_string(file)
        .await
        .map_err(|_| Fault::missing())
}

pub(super) async fn license(Path(id): Path<String>) -> Api<Json<String>> {
    Ok(Json(read(&id, "txt").await?))
}

pub(super) async fn analysis_guide() -> Api<String> {
    read("data-analysis", "guide").await
}

pub(super) async fn writing_tool() -> Option<Value> {
    let file = directory()?.join("humanizer.guide");
    tokio::fs::try_exists(file).await.ok()?.then(|| json!({
        "type":"function","function":{"name":"humanizer",
        "description":"Load editing guidance when the user asks to polish prose, make writing sound natural, or remove AI-like wording. Apply it directly and preserve facts. Pass only the output language.",
        "parameters":{"type":"object","required":["language"],"properties":{
            "language":{"type":"string","enum":["zh","en","ja","es","fr","de","other"]}
        },"additionalProperties":false}}
    }))
}

pub(super) async fn writing_guide(args: &Value) -> Result<Value, String> {
    let Some(lang @ ("zh" | "en" | "ja" | "es" | "fr" | "de" | "other")) = args["language"]
        .as_str()
        .filter(|_| args.as_object().is_some_and(|a| a.len() == 1))
    else {
        return Err("Expected one language code".into());
    };
    let mut guide = read("humanizer", "guide").await.map_err(|e| e.1)?;
    if lang != "other" {
        guide.push_str("\n\n");
        guide.push_str(
            &read(&format!("humanizer-{lang}"), "guide")
                .await
                .map_err(|e| e.1)?,
        );
    }
    Ok(json!({"editing_reference":guide}))
}

pub(super) async fn app(id: &str, zh: bool) -> Api<Value> {
    let Json(items) = catalog().await;
    let meta = items
        .iter()
        .find(|item| item["id"] == id)
        .ok_or_else(Fault::missing)?;
    let html = read(id, "html").await?;
    Ok(
        json!({"mode":"html","title":meta[if zh{"zh"}else{"title"}],"html":html,
        "agent":{"instructions":"Help the user inspect and organize this app. Save a note only on request.","tools":["get_app_state","list_notes","read_note","save_note","calculate","statistics"]}}),
    )
}
