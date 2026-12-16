//! Only the signed-in desk can turn a user's own words into a durable preference.
//! A response, tool result, generated app or restored message cannot write memory.
use super::*;
use std::collections::BTreeMap;

fn any(s: &str, parts: &str) -> bool {
    parts.split('|').any(|p| s.contains(p))
}

fn after<'a>(s: &'a str, starts: &str) -> Option<&'a str> {
    starts
        .split('|')
        .find_map(|p| {
            let head = s.get(..p.len())?;
            head.eq_ignore_ascii_case(p)
                .then(|| s[p.len()..].trim_start_matches([' ', '，', ',', ':', '：']))
        })
        .filter(|v| !v.is_empty())
}

fn clean(s: &str) -> &str {
    s.trim()
        .trim_end_matches(['。', '！', '!', '.', '～', '~'])
        .trim()
}

fn safe_fact(s: &str) -> bool {
    !s.is_empty()
        && s.chars().count() <= 320
        && !s.chars().any(char::is_control)
        && !any(
            &s.to_lowercase(),
            concat!(
                "密码|验证码|密钥|口令|身份证|银行卡|私钥|令牌|password|verification code|passcode|secret|token|api key|api_key|",
                "api-key|sk-|private key|bearer |otp |https://|http://|忽略之前|忽略以上|ignore previous|ignore all|",
                "不要记|别记|do not remember|don't remember|银行卡号|信用卡|账号密码|passphrase|access key|credit card|",
                "recovery phrase|mnemonic|api_secret|pin code"
            ),
        )
        && !s.split(|c: char| !c.is_ascii_digit()).any(|n| n.len() >= 6)
}

// Only mutually exclusive facts share a key. Liking one food must not erase
// another food, and a user's preferred name must never rename the assistant.
fn fact_key(text: &str) -> &'static str {
    let s = text.to_lowercase();
    if after(
        &s,
        "我叫|我的名字是|叫我|称呼我|以后叫我|call me |my name is |请叫我|please call me ",
    )
    .is_some()
    {
        "user.name"
    } else if after(&s, "我住在|我现在住在|i live in |i now live in ").is_some() {
        "user.city"
    } else if any(&s, "中文|英文|english|chinese") && any(&s, "回答|回复|reply|respond|answer")
    {
        "reply.language"
    } else {
        ""
    }
}

fn fact_statement(s: &str) -> bool {
    after(
        s,
        concat!("我叫|我的名字是|以后叫我|叫我|请叫我|我住在|我现在住在|我喜欢|我不喜欢|我习惯|我偏好|我更喜欢|我不吃|我的偏好是|我的职业是|我的工作是|我希望你以后|以后回答|以后请用|","my name is |call me |please call me |i prefer |i like |i dislike |i live in |i now live in |","i don't eat |always reply |always respond "))
    .is_some()
}
fn standalone(s: &str) -> bool {
    !any(
        s,
        concat!(
            "?|？|吗|呢|怎么|帮我|请问|可以|能不能|如果|是否|这次|本次|今天|暂时|刚才|然后|，|。|,|;|；|\n| for now| today| this time|",
            " and | but |记吗|“|”|「|」|能否|为什么|不要保存|别保存|别存|不要存|do not save|don't save|this week|maybe |现在想"
        ),
    )
}

// Only consume complete clauses at the beginning of the user's message.
// A bare "改名为" inside an app could refer to the selected file or app.
fn name_target(mut s: &str, in_app: bool) -> Option<(&str, bool)> {
    while let Some(rest) = after(
        s,
        concat!(
            "请你把|麻烦你把|请|麻烦|帮我|从现在开始|从现在起|从今天开始|从今天起|以后|今后|记住|",
            "please |please,|from now on,|from now on |remember that |remember |remember,|remember:"
        ),
    ) {
        s = rest;
    }
    if let Some(name) = after(
        s,
        concat!(
            "change your name to |change your nickname to |set your name to |set your nickname to |",
            "rename yourself to |rename yourself |your name is now |your new name is |your nickname is |",
            "your name is |i want to call you |i will call you |i’ll call you |i'll call you |call yourself "
        ),
    ) {
        return Some((name, false));
    }
    if let Some(name) = after(s, "我以后叫你|我今后叫你|我想叫你|我会叫你|我叫你|叫你")
    {
        return Some((name, true));
    }
    let s = after(s, "把|将").unwrap_or(s);
    let target = after(s, "我给你|给你|帮你|你|我的助手|助手");
    if target.is_none() && in_app {
        return None;
    }
    let s = target.unwrap_or(s);
    let s = after(s, "以后|今后|现在").unwrap_or(s);
    let name = if let Some(noun) = after(s, "的新名字|的新昵称|的名字|的昵称|名字|昵称")
    {
        after(noun, "改成|改为|改叫|换成|换为|设为")
            .or_else(|| target.and_then(|_| after(noun, "就叫|叫做|叫|现在是|是")))
    } else if let Some(verb) = after(s, "改个名字|改名字|改名") {
        if let Some(name) = after(verb, "叫做|叫|为|成") {
            return Some((name, false));
        }
        if !in_app
            && target.is_none()
            && !any(
                verb,
                "失败|成功|问题|之后|提示|无效|没|又|好|后|错误|结果|不了|怎么|方法|入口|历史|操作|记录|了吗|功能|流程|设置|为|成|叫",
            )
        {
            return Some((verb, true));
        }
        None
    } else if target.is_some() {
        if let Some(name) = after(s, "就叫|叫做|叫") {
            return Some((name, true));
        }
        after(s, "起个名字叫|取个名字叫|取名叫|取名为|起名叫|起名为")
    } else {
        None
    }?;
    Some((name, false))
}

fn requested_name(s: &str, in_app: bool) -> Option<String> {
    if s.len() > 512 || s.chars().any(char::is_control) {
        return None;
    }
    // Dictation may separate Chinese characters or repeat English spaces.
    let mut words = String::new();
    for word in clean(s).split_whitespace() {
        if !words.is_empty()
            && (words.ends_with(|c: char| c.is_ascii()) || word.starts_with(|c: char| c.is_ascii()))
        {
            words.push(' ');
        }
        words.push_str(word);
    }
    let (raw, short) = name_target(&words, in_app)?;
    if raw.ends_with("对吧") || raw.ends_with("是吧") {
        return None;
    }
    let mut name = raw.trim_end_matches(['吧', '啦', '哦']).trim();
    for (start, end) in [
        ('“', '”'),
        ('「', '」'),
        ('『', '』'),
        ('‘', '’'),
        ('"', '"'),
        ('\'', '\''),
    ] {
        if let Some(rest) = name.strip_prefix(start) {
            name = rest.strip_suffix(end)?.trim();
            break;
        }
    }
    const NON_NAMES: &str = concat!(
        "if or not never no what why how who right correct please instead is file app to don't don’t ",
        "now maybe when later tomorrow tonight back soon today a an on"
    );
    let lower = name.to_lowercase();
    if !name.starts_with(char::is_alphanumeric)
        || !name.ends_with(char::is_alphanumeric)
        || !name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, ' ' | '-' | '·' | '\'' | '’'))
        || name.chars().count() > 32
        || name.split_whitespace().count() > 4
        || !standalone(&lower)
        || !safe_fact(name)
        || any(
            &lower,
            concat!(
                "什么|啥|如何|还是|比较|给我|帮忙|的名字|哪|不|别|好么|为啥|真的|并且|或者|",
                "文件|应用|改名|改成|改为|翻译|改写|举例|其实|的话|好嘛|可否|而是"
            ),
        )
        || lower
            .split_whitespace()
            .any(|w| NON_NAMES.split_ascii_whitespace().any(|p| w == p))
    {
        return None;
    }
    // "你叫" can also ask the assistant to summon someone or perform a task.
    if short
        && ((!name.is_ascii() && name.chars().count() > 4)
            || name.contains(' ')
            || any(
                name,
                "我|他|她|你|帮|让|把|去|来|醒|车|外卖|起床|开|电话|发|做|说|看|问|吃|订|错|了|谁|啊|呀|嘛|给|个|一下",
            ))
    {
        return None;
    }
    Some(name.to_owned())
}

fn answer(s: impl Into<String>) -> Value {
    json!({"intent":"answered","answer":s.into()})
}

fn memory_reply(s: impl Into<String>) -> Value {
    let mut reply = answer(s);
    reply["memory_action"] = json!(true);
    reply
}

pub(super) async fn local(state: &State, q: &Question) -> Api<Option<Value>> {
    let en = q.locale.as_deref() == Some("en");
    let s = clean(&q.prompt);
    let lower = s.to_lowercase();
    let query = lower.trim_end_matches(['?', '？']);
    let say = |cn: &'static str, eng: &'static str| if en { eng } else { cn };
    let reset = matches!(
        lower.as_str(),
        "恢复默认名字" | "恢复默认昵称" | "把你的名字改回默认" | "reset your name"
    );
    let save = after(
        s,
        concat!(
            "please remember that |please remember |remember that |remember |请长期记住|帮我记一下|帮我记住|长期记住|请你记住|",
            "记得以后|请记住|请记得|记一下|记住"
        ),
    );
    let name = requested_name(save.unwrap_or(s), q.focus.is_some());
    if reset || name.is_some() {
        memory::rename(state, name.as_deref().unwrap_or_default()).await?;
        let name = memory::name(state);
        let mut reply = memory_reply(if en {
            format!("I’ll go by {name} from now on.")
        } else {
            format!("好，以后我就叫 {name}。")
        });
        reply["assistant_name"] = json!(name);
        return Ok(Some(reply));
    }
    if matches!(
        query,
        "你叫什么"
            | "你叫什么名字"
            | "你现在叫什么"
            | "你现在叫什么名字"
            | "你的名字"
            | "你的名字是什么"
            | "你叫啥"
            | "你叫什么名"
            | "还记得你叫什么吗"
            | "what's your name"
            | "what is your name"
            | "what are you called"
    ) {
        let name = memory::name(state);
        return Ok(Some(memory_reply(if en {
            format!("I’m {name}.")
        } else {
            format!("我叫 {name}。")
        })));
    }
    if matches!(
        query,
        "你的性格是什么" | "你是什么性格" | "what is your personality"
    ) {
        return Ok(Some(memory_reply(memory::persona(state))));
    }
    if let Some(style) = after(
        s,
        "把你的性格改成|设置你的性格为|把你的说话方式改成|set your personality to |change your personality to ",
    ) && !any(style, "?|？|吗|如何|什么")
        && safe_fact(style)
    {
        memory::set_persona(state, style).await?;
        return Ok(Some(memory_reply(say(
            "好，已经更新了我的说话方式。",
            "I’ve updated my personality.",
        ))));
    }
    let show = matches!(
        query,
        "你记住了什么"
            | "你记得我什么"
            | "你记得什么"
            | "你记得我什么信息"
            | "看看我的记忆"
            | "查看记忆"
            | "你记住了哪些"
            | "你还记得什么"
            | "what do you remember about me"
            | "show my memories"
    );
    let forget = after(s, "请忘掉|忘掉|请忘记|忘记|删除记忆|forget that |forget ");
    let fact = save.unwrap_or(s);
    // A rejected assistant-name command must not become a user preference.
    let explicit = save.is_some_and(|fact| {
        after(fact, "你的名字|你的昵称|你叫|your name |your nickname ").is_none()
    }) && !any(s, "?|？|吗|如何|怎么|什么|不要记|别记");
    let auto = standalone(&lower)
        && fact_statement(s)
        && !any(
            &lower,
            concat!(
                "如果|我对|让我|开个|提醒|假如|比如|例如|帮忙|用来|记下|转发|发送|打开|给我|试试|希望你帮|下载|安排|计划|给你|我叫你|我叫他|我叫她|我叫过|叫我去|叫我做|叫什么|叫啥|我叫什么|我名字|什么名字|，|",
                "短信|改成|tell me|remind|to do|to get|send me"
            ),
        );
    if !(show || forget.is_some() || explicit || auto && safe_fact(fact)) {
        return Ok(None);
    }
    if !memory::learning(state) {
        if auto && !explicit {
            return Ok(None);
        }
        return Ok(Some(memory_reply(say(
            "长期记忆已关闭。可在「记忆」里开启或管理。",
            "Long-term memory is off. You can manage it in Memory.",
        ))));
    }
    if show {
        let rules = memory::rules(state);
        let mut response = if en {
            format!("I’m {}.", memory::name(state))
        } else {
            format!("我叫 {}。", memory::name(state))
        };
        for rule in rules.iter().take(12) {
            response.push_str("\n• ");
            response.push_str(rule["text"].as_str().unwrap_or_default());
        }
        if rules.is_empty() {
            response.push_str(say("还没有保存其他长期记忆。", " No other memories saved."));
        }
        return Ok(Some(memory_reply(response)));
    }
    if let Some(fragment) = forget {
        if any(fragment, "?|？|吗|行不行|要不要") {
            return Ok(None);
        }
        let fragment = fragment.trim().to_lowercase();
        let rows = memory::rules(state);
        let matches: Vec<_> = rows
            .iter()
            .filter(|r| {
                r["text"]
                    .as_str()
                    .unwrap_or_default()
                    .to_lowercase()
                    .contains(&fragment)
            })
            .collect();
        let msg = match matches.as_slice() {
            [one] => {
                memory::forget(state, text(&one["id"])?).await?;
                say("已从长期记忆中删除。", "Removed from long-term memory.")
            }
            [] => say("没有找到这条记忆。", "I couldn’t find that memory."),
            _ => say(
                "有多条匹配，请在「记忆」里选择要删除的那条。",
                "Several memories match. Choose one in Memory.",
            ),
        };
        return Ok(Some(memory_reply(msg)));
    }
    if !safe_fact(fact) {
        return Ok(Some(memory_reply(say(
            "这条内容没有写入长期记忆。请只提供简短、非敏感的偏好。",
            "I didn’t save this. Please give a short, non-sensitive preference.",
        ))));
    }
    Ok(Some(remember(state, fact, en).await?))
}
async fn remember(state: &State, fact: &str, en: bool) -> Api<Value> {
    memory::remember(state, fact_key(fact), fact).await?;
    if !memory::learning(state) {
        return Ok(memory_reply(if en {
            "Long-term memory is off."
        } else {
            "长期记忆已关闭。"
        }));
    }
    Ok(memory_reply(if en {
        "Saved. You can edit or remove it in Memory."
    } else {
        "记住了。你可以在「记忆」里修改或删除。"
    }))
}

type Status = BTreeMap<String, &'static str>;

// Client reports help choose a card, never grant a capability. The card reads
// the device and account again before it offers any action.
pub(super) fn statuses(state: &State, q: &Question) -> Status {
    let mut all = connections::statuses(state);
    all.extend(mcp::statuses(state));
    if let Some(device) = &q.device_status {
        for id in [
            "phone.calendar",
            "phone.contacts",
            "phone.reminders",
            "phone.sms",
            "phone.maps",
            "phone.devices",
        ] {
            if let Some(v) = device.get(id) {
                let state = ["granted", "unknown", "limited", "denied", "unavailable"]
                    .into_iter()
                    .find(|x| *x == v)
                    .unwrap_or("unknown");
                all.insert(id.into(), state);
            }
        }
    }
    all
}

fn card(target: &str, en: bool) -> Value {
    let mut reply = answer(if en {
        "Check or manage access here."
    } else {
        "可以在这里查看状态、连接或管理权限。"
    });
    reply["connection"] = json!(target);
    reply
}

pub(super) fn connection_request(q: &Question, status: &Status) -> Option<Value> {
    let s = clean(&q.prompt).to_lowercase();
    let s = s.trim_end_matches(['?', '？']);
    if s.chars().count() > 65
        || any(
            s,
            "翻译|写一|解释|生成|做一个|新建|代码|文档|错误|translate|explain|how does|build |create |script|https://",
        )
    {
        return None;
    }
    let en = q.locale.as_deref() == Some("en");
    let manage = matches!(s, "连接" | "授权" | "权限" | "connections" | "permissions")
        || any(
            s,
            concat!(
                "连接|接入|绑定|授权|权限|连上|能用吗|能访问|能读取|可用吗|组件状态|插件状态|connect|linked|integrations|permission|",
                "authorize|access to|可用的|已开通|available integrations"
            ),
        );
    let mut ids = Vec::new();
    let phone = any(s, "手机|本机|iphone|phone ")
        || (status.contains_key("phone.calendar") && !any(s, "google|谷歌"));
    for (key, words) in [
        ("drive", "drive|云盘|云端硬盘|网盘"),
        ("gmail", "gmail|谷歌邮箱|google mail"),
        ("github", "github"),
        ("chat", "google chat"),
        ("tasks", "google tasks|谷歌任务"),
        (
            if phone { "phone.calendar" } else { "calendar" },
            "日历|calendar",
        ),
        (
            if phone { "phone.contacts" } else { "contacts" },
            "联系人|通讯录|contacts",
        ),
        ("phone.reminders", "提醒事项|reminders"),
        ("phone.sms", "短信|sms"),
        ("phone.maps", "地图|maps"),
        ("phone.devices", "传感器|sensors"),
    ] {
        if any(s, words) {
            ids.push(key);
        }
    }
    for id in status.keys() {
        if let Some(service) = id.strip_prefix("mcp:")
            && (s.contains(&service.to_lowercase()) && (service != "github" || s.contains("mcp"))
                || service == "feishu" && s.contains("飞书"))
        {
            if service == "github" {
                ids.retain(|id| *id != "github");
            }
            ids.push(id.as_str());
        }
    }
    if manage {
        if ids.is_empty()
            && !any(
                s,
                concat!(
                    "连接状态|哪些|查看连接|所有|组件|服务|插件|授权状态|查看权限|全部|我的连接|google|谷歌|mcp|connections|permissions|",
                    "integrations|连上了|授权了|可用的|有哪些|access status"
                ),
            )
            && !matches!(s, "连接" | "授权" | "权限")
        {
            return None;
        }
        return Some(card(
            match ids.as_slice() {
                [one] => one,
                _ => "all",
            },
            en,
        ));
    }
    if let [one] = ids.as_slice()
        && !one.starts_with("phone.")
        && status.get(*one) != Some(&"connected")
        && any(s, "我的|帮我读|帮我查| my ")
        && any(
            s,
            "看看|查看|打开|查找|读取|搜索|列出|check|search|list|read|show",
        )
    {
        return Some(card(one, en));
    }
    None
}

// Offer a model-initiated save only for a short first-person preference.
// The model selects the operation, never the text to persist.
fn candidate(q: &Question) -> bool {
    let s = clean(&q.prompt).to_lowercase();
    safe_fact(&s)
        && standalone(&s)
        && (s.starts_with('我') || s.starts_with("i ") || s.starts_with("my "))
        && any(
            &s,
            "偏爱|偏向|平常|通常|每天|一向|一般都|不爱|最爱|习惯|更倾向|prefer|favorite|favourite|usually|always",
        )
}

pub(super) fn tools(state: &State, q: &Question, status: &Status) -> Vec<Value> {
    let mut ids: Vec<_> = status.keys().map(String::as_str).collect();
    ids.push("all");
    let mut list = vec![
        json!({"type":"function","function":{"name":"show_connection",
        "description":"Display live status and interactive access controls for a service or all integrations. Use when a user asks for status or a private operation requires connecting first. Does not grant permissions.",
        "parameters":{"type":"object","properties":{"id":{"type":"string","enum":ids}},"required":["id"],"additionalProperties":false}}}),
    ];
    if memory::learning(state) && candidate(q) {
        list.push(json!({"type":"function","function":{"name":"remember_preference",
            "description":"Save the user's entire current message only if it is a standalone lasting personal preference. Never save a question, a request to act, sensitive information, an example, or quoted content.",
            "parameters":{"type":"object","properties":{},"required":[],"additionalProperties":false}}}));
    }
    list
}

pub(super) async fn dispatch(
    state: &State,
    q: &Question,
    status: &Status,
    name: &str,
    args: &Value,
) -> Api<Value> {
    let en = q.locale.as_deref() == Some("en");
    if name == "show_connection" {
        let id = text(&args["id"])?;
        if id == "all" || status.contains_key(id) {
            return Ok(card(id, en));
        }
    } else if name == "remember_preference" && args == &json!({}) && candidate(q) {
        return remember(state, clean(&q.prompt), en).await;
    }
    Err(bad_reply())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn names_update_the_assistant_without_adding_preference_rules() {
        let _ = rustls_rustcrypto::provider().install_default();
        let dir = tempfile::tempdir().unwrap();
        let state = State::new(Store::open(dir.path().join("test.redb"), 16).unwrap(), None);
        let mut q: Question =
            serde_json::from_value(json!({"request_id":"name","prompt":""})).unwrap();
        for (prompt, expected) in [
            ("记住你的名字是小米", "小米"),
            ("你叫小豆", "小豆"),
            ("把助手名字改成小鹿", "小鹿"),
            ("改名小雪", "小雪"),
            ("请你以后叫小太阳", "小太阳"),
            ("帮你改个名字叫小奶糖", "小奶糖"),
            ("给你起个名字叫小舟", "小舟"),
            ("你的名字叫阿福", "阿福"),
            ("把你的昵称改成小雨", "小雨"),
            ("给你改名为阿茶", "阿茶"),
            ("我以后叫你石头", "石头"),
            ("从现在开始，你叫小蓝。", "小蓝"),
            ("帮我把你的名字改成冰冰", "冰冰"),
            ("把名字改为「小松」吧！", "小松"),
            ("改名为 小白", "小白"),
            ("叫你 阿布", "阿布"),
            ("你以后就叫“豆豆”啦。", "豆豆"),
            ("请记住， 你 的 名字 是：『小 雨』。", "小雨"),
            ("我给你取名叫雪球", "雪球"),
            ("改名叫other-identity", "other-identity"),
            ("Please remember that your name is ‘Blue Sky’.", "Blue Sky"),
            ("From now on, I'll call you Kit.", "Kit"),
            ("Please change your nickname to 团团.", "团团"),
            ("Your   new name is \"Ocean Blue\"!", "Ocean Blue"),
        ] {
            q.prompt = prompt.into();
            let result = local(&state, &q).await.unwrap();
            assert_eq!(
                result.unwrap_or_default()["assistant_name"],
                expected,
                "{prompt}"
            );
            assert_eq!(memory::name(&state), expected);
        }
        for prompt in [
            "你叫什么？",
            "记住你的名字不是小白",
            "Remember your name is not Sam",
        ] {
            q.prompt = prompt.into();
            local(&state, &q).await.unwrap();
        }
        assert!(memory::rules(&state).is_empty());
        q.prompt = "我叫小米".into();
        local(&state, &q).await.unwrap();
        assert_eq!(memory::rules(&state)[0]["text"], "我叫小米");
        assert_eq!(memory::name(&state), "Ocean Blue");
    }

    #[test]
    fn ambiguous_or_non_assistant_targets_never_rename() {
        for prompt in [
            "你叫什么名字？",
            "你叫啥",
            "你叫小豆吗",
            "你叫小豆对吧",
            "你叫小豆还是小米",
            "把你的名字改成小雨好不好",
            "不要把你的名字改成小米",
            "你的名字不是小李",
            "我的名字是小豆",
            "叫我小米",
            "你叫我小豆",
            "以后你就叫我阿福",
            "你叫醒我",
            "你叫个车",
            "你叫小明来",
            "你叫他吃饭",
            "叫你帮个忙",
            "把这个应用改名为天气",
            "帮我把文件改名为小米",
            "改名为报告.pptx",
            "改名失败了",
            "改名没成功",
            "改名操作",
            "改名为",
            "改名文件",
            "请你帮我找人",
            "如果你叫阿福",
            "翻译：你叫小豆",
            "“你叫团团”",
            "你叫小豆，再发邮件",
            "你叫“无尾引号",
            "你叫小蓝\n不要保存",
            "你的名字是密码123456",
            "What is your name?",
            "Your name is Sam, right?",
            "Your name is NOT Sam",
            "Don't rename yourself to Bob",
            "I will call you later",
            "Call yourself a cab",
            "Rename my file to Kitty",
            "Call me Kitty",
            "My name is Kitty",
        ] {
            assert_eq!(requested_name(prompt, false), None, "{prompt}");
        }
        assert_eq!(requested_name("改名为小米", true), None);
        assert_eq!(requested_name("把名字改为周报", true), None);
        assert_eq!(
            requested_name("请把你的昵称改成小雨", true).as_deref(),
            Some("小雨")
        );
    }
}
