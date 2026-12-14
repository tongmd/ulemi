//! Program definitions are immutable workspace versions. A launcher contains
//! only an app ID, never a snapshot of the app, a credential or its records.
use super::*;
use std::sync::LazyLock;
include!(concat!(env!("OUT_DIR"), "/library.rs"));

static APPS: LazyLock<Vec<Value>> = LazyLock::new(|| {
    [
        json!({"id":"travel-plan","title":"Travel planner","zh":"旅行规划","category":"work"}),
        json!({"id":"paper-watch","title":"Paper watch","zh":"论文追踪","category":"learn"}),
    ]
    .into_iter()
    .chain(
        ["catalog.json", "work.json", "studio.json", "play.json"]
            .into_iter()
            .filter_map(bundled)
            .flat_map(|raw| {
                serde_json::from_str::<Vec<Value>>(raw).expect("invalid bundled catalog")
            }),
    )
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
    if matches!(id, "travel-plan" | "paper-watch") {
        return Ok(planner(id, title, zh));
    }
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

fn planner(id: &str, title: &str, zh: bool) -> Value {
    let tr = |cn: &'static str, en: &'static str| if zh { cn } else { en };
    let field = |id: &str, label: &str, placeholder: &str, multiline: bool| json!({"id":id,"type":"Input","props":{"label":label,"placeholder":placeholder,"multiline":multiline}});
    let (mut inputs, tool, action, label, source, output, note, help) = if id == "travel-plan" {
        (
            vec![
                field(
                    "destination",
                    tr("目的地", "Destination"),
                    tr("京都，从上海出发", "Kyoto, departing from Shanghai"),
                    false,
                ),
                field(
                    "dates",
                    tr("出行日期或天数", "Dates or duration"),
                    tr("5 月 1 日至 4 日", "May 1–4"),
                    false,
                ),
                field(
                    "budget",
                    tr("预算", "Budget"),
                    tr(
                        "两人共 8000 元，含交通",
                        "¥8,000 for two including transport",
                    ),
                    false,
                ),
                field(
                    "preferences",
                    tr("偏好与限制", "Preferences and constraints"),
                    tr(
                        "喜欢散步和茶馆，尽量少换酒店",
                        "Walks and tea houses, minimal hotel changes",
                    ),
                    true,
                ),
            ],
            "analyze",
            "plan",
            tr("生成并保存行程", "Plan and save trip"),
            json!({"op":"inputs","fields":["destination","dates","budget","preferences"]}),
            "itinerary",
            tr("旅行行程", "Itinerary"),
            tr(
                "根据填写的内容规划，费用均为估算。可在记录中查看历次行程。",
                "Plans use your entries and estimated prices. Previous trips are saved in History.",
            ),
        )
    } else {
        (
            vec![field(
                "topic",
                tr("公开检索关键词", "Public search keywords"),
                tr("例如 大语言模型", "For example, language models"),
                false,
            )],
            "search_papers",
            "watch",
            tr("查找并保存新论文", "Find and save new papers"),
            json!({"op":"search_papers","field":"topic","empty":tr("近 30 天没有尚未收录的匹配论文。","No new matching papers from the last 30 days.")}),
            "digest",
            tr("新论文", "New papers"),
            tr(
                "仅将关键词发送给 Crossref，查找近 30 天的论文。可在管理中设置定时执行，在记录中查看已保存的论文。",
                "Only keywords go to Crossref. Track papers from the past 30 days. Set a schedule in Manage and see saved papers in History.",
            ),
        )
    };
    let mut steps = vec![source];
    if tool == "analyze" {
        steps.push(json!({"op":"analyze","prompt":tr(
            "用适合手机阅读的中文短段落按日期规划，避免表格，写明目的地、起点、每日路线与交通、费用分项和合计，遵守预算和偏好。标明假设及须核实的票价和开放时间。不编造实时信息或预订。控制在 2000 字内。",
            "Use short English paragraphs without tables. Plan for the supplied destination, dates, budget and preferences. Include daily routes, transport, estimated costs and total. State assumptions and what prices or opening times need checking. Never claim live information or bookings. Stay under 800 words.")}));
    }
    steps.push(json!({"op":"set_field","field":output}));
    steps.push(json!({"op":"save_note","title":note}));
    inputs.push(json!({"id":"run","type":"Button","props":{"label":label,"action":action}}));
    inputs.push(field(output, note, "", true));
    json!({"title":title,"mode":"a2ui",
        "agent":{"instructions":help,"tools":["get_app_state","set_field","save_note","list_notes","read_note",tool]},
        "actions":[{"id":action,"label":label,"steps":steps}],
        "root":{"type":"Stack","id":"root","children":[
            {"id":"help","type":"Text","props":{"text":help}},
            {"id":"form","type":"Card","children":inputs}
        ]}
    })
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
