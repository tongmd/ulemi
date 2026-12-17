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

pub(super) fn editing_source(spec: &AppSpec) -> Value {
    let mut value = json!(spec);
    if let Some(Value::String(html)) = value.get_mut("html")
        && mini_styles(html).is_empty()
    {
        for name in [
            "library.css",
            "play.css",
            "work.css",
            "common.js",
            "documents.js",
            "play.js",
        ] {
            if let Some(source) = bundled(name) {
                *html = html.replacen(source, &format!("/* bundled asset {name} */"), 1);
            }
        }
    }
    value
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
    if id == "sound-shelf" {
        css.push_str(bundled("sound-shelf.css").unwrap_or_default());
    }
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
            "用中文纯文本，第一行目的地简介，每天单独标题格式「第1天 主题」数字依次递增，每个站点独立一行「HH:MM 地点 | 简短介绍」，最后以独立标题「预算」列开支。避免表格，写明目的地、起点、每日路线与交通、费用分项和合计，遵守预算和偏好。标明假设及须核实的票价和开放时间。不编造实时信息或预订。控制在 2000 字内。",
            "Use English plain text. Start with a short introduction, then a heading like Day 1 Theme for each numbered day, then one stop per line as HH:MM place | description, ending with a separate Budget heading. No tables. Plan for the supplied destination, dates, budget and preferences. Include daily routes, transport, estimated costs and total. State assumptions and what prices or opening times need checking. Never claim live information or bookings. Stay under 800 words.")}));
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

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct DayEdit {
    expected_version: u64,
    index: usize,
    day: String,
    instruction: String,
    locale: String,
}

// Produce a single-day suggestion only. The existing record compare-and-set
// in the editor checks that the rest of the trip has not changed.
pub(super) async fn revise_day(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(edit): Json<DayEdit>,
) -> Api<Json<Value>> {
    if !identifier(&id)
        || edit.index >= 90
        || edit.day.trim().is_empty()
        || edit.day.len() > 12000
        || edit.instruction.trim().is_empty()
        || edit.instruction.len() > 2500
    {
        return Err(Fault::bad("Invalid day or edit request"));
    }
    let db = state.store.snapshot();
    let app = db
        .get(Table::Apps, &account_key(&id))
        .ok_or_else(Fault::missing)?;
    let field = |name: &str| {
        db.get(Table::Records, &format!("{}node.{name}", app_prefix(&id)))
            .and_then(Value::as_str)
            .unwrap_or_default()
    };
    if app["version"].as_u64() != Some(edit.expected_version)
        || !field("itinerary").replace("\r\n", "\n").contains(&edit.day)
    {
        return Err(Error::Conflict.into());
    }
    let prompt = if edit.locale == "zh" {
        "按用户修改要求调整旅行中的指定一天。只返回这一天的纯文本。原样保留第一行日期标题，其后每行一个 HH:MM 地点 | 简介。不要写其他日期、总预算或开场白。不要虚构实时信息或预订。"
    } else {
        "Revise this single travel day per the requested edit. Return just that day in plain text. Preserve its first line, then one HH:MM place | description per line. No other days, total budget, preamble or invented live details or bookings."
    };
    let input = json!({"destination":field("destination"),"preferences":field("preferences"),"day":edit.day,"requested_edit":edit.instruction});
    drop(db);
    let _permit = state
        .workers
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::Overloaded)?;
    let day = state
        .model
        .analyze(prompt, &input.to_string())
        .await
        .map_err(|e| Fault(StatusCode::BAD_GATEWAY, e))?;
    let mut lines = day.trim().lines().peekable();
    if lines.next() != edit.day.trim().lines().next()
        || lines.peek().is_none()
        || lines.any(|line| {
            let line = line.trim_start_matches(['#', ' ', '*']);
            (line.starts_with('第') && line.contains(['天', '日']))
                || line.to_ascii_lowercase().starts_with("day ")
        })
    {
        return Err(Fault(
            StatusCode::BAD_GATEWAY,
            "The edit was not limited to a single day".into(),
        ));
    }
    Ok(Json(json!({"day":day.trim()})))
}
