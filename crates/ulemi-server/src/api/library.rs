//! Each tool ships with its own script and can run without the server.
use super::*;

macro_rules! library {
    ($file:literal) => {
        include_str!(concat!("../../../../web/library/", $file))
    };
}

pub(super) async fn catalog() -> Json<Vec<Value>> {
    Json(serde_json::from_str(library!("catalog.json")).expect("invalid bundled catalog"))
}

async fn page(id: &str, zh: bool) -> Api<(String, String)> {
    let Json(items) = catalog().await;
    let meta = items
        .iter()
        .find(|item| item["id"] == id)
        .ok_or_else(Fault::missing)?;
    let title = meta[if zh { "zh" } else { "title" }].as_str().unwrap();
    let code = match id {
        "action-minutes" => library!("action-minutes.js"),
        "fridge-keeper" => library!("fridge-keeper.js"),
        "daily-draw" => library!("daily-draw.js"),
        "study-map" => library!("study-map.js"),
        "reading-desk" => library!("reading-desk.js"),
        "english-workbench" => library!("english-workbench.js"),
        "perler-studio" => library!("perler-studio.js"),
        "kaoyan-flashcards" => library!("kaoyan-flashcards.js"),
        "tabletop-desk" => library!("tabletop-desk.js"),
        _ => return Err(Fault::missing()),
    };
    let html = library!("shell.html")
        .replace("@@LANG@@", if zh { "zh" } else { "en" })
        .replace("@@ID@@", id)
        .replace("@@TITLE@@", title)
        .replace("@@CSS@@", library!("library.css"))
        .replace("@@COMMON@@", library!("common.js"))
        .replace(
            "@@DOCUMENTS@@",
            if meta["documents"] == true {
                library!("documents.js")
            } else {
                ""
            },
        )
        .replace("@@TOOL@@", code);
    Ok((title.into(), html))
}

pub(super) async fn download(Path((id, lang)): Path<(String, String)>) -> Api<Response> {
    if !matches!(lang.as_str(), "zh" | "en") {
        return Err(Fault::missing());
    }
    let (_, html) = page(&id, lang == "zh").await?;
    Ok((
        [(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"ulemi-{id}.html\""),
        )],
        Html(format!("<!doctype html>{html}")),
    )
        .into_response())
}

pub(super) async fn app(id: &str, zh: bool) -> Api<Value> {
    let (title, html) = page(id, zh).await?;
    Ok(json!({"mode":"html","title":title,"html":html,
        "agent":{"instructions":"Help the user inspect and organize this app. Save a note only on request.","tools":["get_app_state","list_notes","read_note","save_note","calculate","statistics"]}}))
}
