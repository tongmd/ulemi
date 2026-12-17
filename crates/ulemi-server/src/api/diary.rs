//! Public writing gets calendar-day aggregates only. The preview and publisher
//! share the first accepted draft, even across concurrent requests or restart.
use super::*;
use chrono::{DateTime, NaiveDate};
use chrono_tz::Tz;
use std::{collections::BTreeMap, sync::Weak};
use ulemi_store::StoreSnapshot;

fn facts(db: &StoreSnapshot, day: NaiveDate, zone: Tz) -> Value {
    let today = |ms| {
        DateTime::from_timestamp_millis(ms)
            .is_some_and(|t| t.with_timezone(&zone).date_naive() == day)
    };
    let (mut answers, mut renamed, mut created, mut edited, mut ran) = (0, false, 0, 0, 0);
    for (_, row) in db.prefix(Table::Activity, &format!("desk/{ACCOUNT}/")) {
        if row["status"] != "done"
            || row["intent"] != "answered"
            || !row["at"].as_i64().is_some_and(today)
        {
            continue;
        }
        if row["memory_action"] == true {
            renamed |= row["assistant_name"].is_string();
        } else if !row["connection"].is_string() {
            answers += 1;
        }
    }
    for (path, row) in db.prefix(Table::Activity, &account_key("")) {
        let timestamp = path
            .rsplit_once('/')
            .and_then(|(_, s)| s.split_once('-')?.0.parse().ok());
        if row["status"] != "done" || !timestamp.is_some_and(today) {
            continue;
        }
        if row["finished"].is_number() {
            ran += 1;
        } else if row["version"] == 1 {
            created += 1;
        } else if row["version"].is_number() {
            edited += 1;
        }
    }
    json!({"日期":day.to_string(),"回答次数":answers,"改过名字":renamed,
        "新建应用次数":created,"修改应用次数":edited,"完成应用任务次数":ran})
}

// Allow prose, not markup, code, addresses or opaque identifiers. Check again
// at the publishing boundary, including for a previously persisted draft.
pub(super) fn safe(text: &str) -> bool {
    let Some((title, body)) = text.split_once("\n\n") else {
        return false;
    };
    const PRIVATE: &str = "密码 密钥 口令 验证码 令牌 身份证 银行卡 手机号 邮箱 住宅地址";
    let han = |c: char| matches!(c, '㐀'..='䶿' | '一'..='鿿');
    !title.contains('\n')
        && title.trim() == title
        && title.chars().count() <= 36
        && title.chars().any(han)
        && body.trim() == body
        && body.chars().count() <= 1200
        && body.chars().any(han)
        && !text.contains("\n    ")
        && text
            .chars()
            .all(|c| han(c) || " ，。！？、：；‘’“”「」『』《》（）…—\n".contains(c))
        && !PRIVATE.split_whitespace().any(|word| text.contains(word))
}

pub(super) fn draft_key(author: &str, date: NaiveDate) -> String {
    let identity = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(author.trim());
    format!("diary/{ACCOUNT}/{identity}/{date}")
}

// Only a fresh approval needs a preview. Future deliveries generate their own
// draft for the scheduled day. Never persist the supplied text in a schedule.
pub(super) fn preview_guard(
    db: &StoreSnapshot,
    site: &publisher::Publisher,
    at: u64,
    first_at: u64,
    preview: Option<&str>,
) -> Api<Guard> {
    let invalid = || Fault::bad("Please preview today's diary again before publishing");
    let day = |ms: u64| {
        DateTime::from_timestamp_millis(ms.try_into().ok()?)
            .map(|t| t.with_timezone(&site.time_zone).date_naive())
    };
    let today = day(at).ok_or_else(invalid)?;
    if first_at.abs_diff(at) > 300_000 || day(first_at) != Some(today) {
        return Err(invalid());
    }
    let key = draft_key(&site.author, today);
    let saved = db.get(Table::Preferences, &key).ok_or_else(invalid)?;
    if saved.as_str() != preview || !preview.is_some_and(safe) {
        return Err(invalid());
    }
    Ok(Guard::Expected(
        Table::Preferences,
        key,
        Some(saved.clone()),
    ))
}

pub(super) async fn draft(
    state: &State,
    date: NaiveDate,
    zone: Tz,
    author: &str,
    style: &str,
) -> Result<String, String> {
    let key = draft_key(author, date);
    let generate = async {
        let prompt = format!("你是{author}。用第一人称写一篇今天愿意公开的小日记。你的文风是{style}。
让一个细节、一种念头或一个比喻自然长开，长短随你。当天的统计只是写作线索，不要报数、写工作总结、套模板或编造经历。安静的日子也可以写一首小诗或一段想象，分清想象与事实。不要透露任何人的身份、名字、地点、技术细节和隐私。
只用中文汉字和中文标点。首行是简短标题，空一行后直接写正文。不写日期、署名、链接或排版标记。");
        let data = facts(&state.store.snapshot(), date, zone);
        state
            .active()
            .model
            .analyze(&prompt, &data.to_string())
            .await
            .map_err(|_| "日记暂时没写好，请稍后再试。".to_owned())
    };
    cached(state, key, generate).await
}

async fn cached(
    state: &State,
    key: String,
    generate: impl Future<Output = Result<String, String>>,
) -> Result<String, String> {
    // Serialize only the same workspace, author and day. No lock spans
    // unrelated writes, and the database guard decides the durable winner.
    static WRITERS: Mutex<BTreeMap<String, Weak<Mutex<()>>>> = Mutex::const_new(BTreeMap::new());
    let gate = {
        let mut writers = WRITERS.lock().await;
        writers.retain(|_, w| w.strong_count() != 0);
        let weak = writers
            .entry(format!("{:p}/{key}", state.providers))
            .or_default();
        let gate = weak.upgrade().unwrap_or_default();
        *weak = Arc::downgrade(&gate);
        gate
    };
    let _guard = gate.lock().await;
    let saved = || {
        state
            .store
            .snapshot()
            .get(Table::Preferences, &key)
            .and_then(Value::as_str)
            .map(str::to_owned)
    };
    let invalid = "这篇日记不适合公开，未发布。";
    if let Some(text) = saved() {
        return safe(&text).then_some(text).ok_or_else(|| invalid.into());
    }
    let result = generate.await?;
    let text = result.trim_matches([' ', '\n']);
    if !safe(text) {
        return Err(invalid.into());
    }
    let write = Mutation {
        guards: vec![Guard::Missing(Table::Preferences, key.clone())],
        changes: vec![Change(Table::Preferences, key.clone(), Some(json!(text)))],
        ..Mutation::default()
    };
    match state.store.write(write).await {
        Ok(_) => Ok(text.to_owned()),
        Err(Error::Conflict) => saved().filter(|s| safe(s)).ok_or_else(|| invalid.into()),
        Err(_) => Err("日记未保存，请稍后再试。".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const TEXT: &str = "风的笔迹\n\n如果风也会写字，\n我想先看看它的草稿。";

    #[test]
    fn only_plain_chinese_prose() {
        assert!(safe(TEXT));
        assert!(!safe("无正文"));
        assert!(!safe("两\n行\n\n正文"));
        for bad in "密码|{{词}}|{% include %}|<标签>|https://a.invalid|x@y|sk-demo|\u{200b}|\r|`代码`|\n    代码".split('|') {
            assert!(!safe(&format!("{TEXT}{bad}")), "{bad}");
        }
    }

    #[tokio::test]
    async fn only_day_counts_and_one_private_copy() {
        let _ = rustls_rustcrypto::provider().install_default();
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().join("draft.redb"), 32).unwrap();
        let state = State::new(store.clone(), None);
        let at = DateTime::parse_from_rfc3339("2030-01-01T16:01:00Z")
            .unwrap()
            .timestamp_millis();
        let row = json!({"status":"done","intent":"answered","at":at,"prompt":"secret","answer":"private"});
        let event = |path, data| Change(Table::Activity, path, Some(data));
        let renamed = json!({"at":at,"intent":"answered","status":"done","memory_action":true,"assistant_name":"secret"});
        let changes = vec![
            event(format!("desk/{ACCOUNT}/a"), row.clone()),
            event(format!("desk/{ACCOUNT}/b"), renamed),
            event(
                format!("{ACCOUNT}/private/{at:016}-a"),
                json!({"status":"done","version":1}),
            ),
            event("desk/other/c".into(), row),
        ];
        store
            .write(Mutation {
                changes,
                ..Mutation::default()
            })
            .await
            .unwrap();
        let date = NaiveDate::from_ymd_opt(2030, 1, 2).unwrap();
        assert_eq!(
            facts(&store.snapshot(), date, chrono_tz::Asia::Shanghai),
            json!({"日期":"2030-01-02","回答次数":1,"改过名字":true,"新建应用次数":1,"修改应用次数":0,"完成应用任务次数":0})
        );
        assert_eq!(
            facts(&store.snapshot(), date, chrono_tz::UTC)["回答次数"],
            0
        );
        let key = "diary/local/test";
        let calls = std::cell::Cell::new(0);
        let make = || {
            cached(&state, key.into(), async {
                calls.set(calls.get() + 1);
                tokio::task::yield_now().await;
                Ok(TEXT.to_owned())
            })
        };
        let (a, b) = tokio::join!(make(), make());
        assert_eq!(a.unwrap(), TEXT);
        assert_eq!(b.unwrap(), TEXT);
        assert_eq!(calls.get(), 1);
        let db = store.snapshot();
        assert_eq!(db.prefix(Table::Preferences, "diary/").count(), 1);
        assert!(db.prefix(Table::Records, "").next().is_none());
    }
}
