use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};
mod actions;
pub use actions::{ACCOUNT_READS, Action, Agent, Step};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
pub enum AppSpec {
    A2ui {
        title: String,
        root: Node,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        agent: Option<Agent>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        actions: Vec<Action>,
    },
    Html {
        title: String,
        html: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        icon: Option<AppIcon>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        agent: Option<Agent>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        actions: Vec<Action>,
    },
}

// The launcher renders these primitives outside the app sandbox. No SVG
// markup, external references, styles, or event attributes are accepted.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AppIcon {
    bg: String,
    paths: Vec<(String, String)>,
}

impl AppIcon {
    fn valid(&self) -> bool {
        color(&self.bg)
            && (1..=6).contains(&self.paths.len())
            && self
                .paths
                .iter()
                .any(|(fill, _)| !fill.eq_ignore_ascii_case(&self.bg))
            && self.paths.iter().all(|(fill, d)| {
                let d = d.trim();
                color(fill)
                    && (6..=420).contains(&d.len())
                    && d.starts_with(['M', 'm'])
                    && d.ends_with(['Z', 'z'])
                    && d.bytes().all(|c| {
                        c.is_ascii_digit() || b"MmLlHhVvCcSsQqTtAaZz., +-\n\r\t".contains(&c)
                    })
            })
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Node {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: Kind,
    #[serde(default)]
    pub props: BTreeMap<String, Value>,
    #[serde(default)]
    pub children: Vec<Node>,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub enum Kind {
    Text,
    Heading,
    Image,
    Stack,
    Grid,
    Card,
    List,
    Checklist,
    Input,
    Button,
    Badge,
    Metric,
    Divider,
    Tabs,
    Chart,
}
impl AppSpec {
    pub fn parse(value: Value) -> Result<Self, String> {
        let spec: Self = serde_json::from_value(value).map_err(|error| error.to_string())?;
        match &spec {
            Self::A2ui {
                title,
                root,
                agent,
                actions,
            } => {
                label(title)?;
                root.validate(&mut HashSet::new(), 0, actions)?;
                actions::validate(agent.as_ref(), actions, Some(root))?;
            }
            Self::Html {
                title,
                html,
                icon,
                agent,
                actions,
            } => {
                label(title)?;
                if icon.as_ref().is_some_and(|i| !i.valid()) {
                    return Err("Invalid icon. Use #RRGGBB colors and 1–6 filled SVG paths, each M…Z and at most 420 characters.".into());
                }
                if html.trim().is_empty() || html.len() > 480_000 {
                    return Err("invalid HTML length".into());
                }
                actions::validate(agent.as_ref(), actions, None)?;
            }
        }
        Ok(spec)
    }

    pub fn revised(&self, patch: Value) -> Result<Self, String> {
        let patch: json_patch::Patch =
            serde_json::from_value(patch).map_err(|_| "expected RFC 6902 patch")?;
        if patch.0.is_empty() || patch.0.len() > 60 {
            return Err("expected 1–60 patch operations".into());
        }
        let mut document = serde_json::to_value(self).map_err(|error| error.to_string())?;
        json_patch::patch(&mut document, &patch).map_err(|error| error.to_string())?;
        let updated = Self::parse(document)?;
        if std::mem::discriminant(self) != std::mem::discriminant(&updated) {
            return Err("revision cannot change app mode".into());
        }
        Ok(updated)
    }
}

fn label(text: &str) -> Result<(), String> {
    if text.trim().is_empty() || text.len() > 240 {
        return Err("invalid title".into());
    }
    Ok(())
}

pub fn identifier(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 96
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
}

pub fn color(text: &str) -> bool {
    text.len() == 7
        && text.starts_with('#')
        && text.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
}

impl Node {
    fn validate<'a>(
        &'a self,
        ids: &mut HashSet<&'a str>,
        depth: usize,
        actions: &[Action],
    ) -> Result<(), String> {
        if depth > 12 || !identifier(&self.id) || !ids.insert(&self.id) || ids.len() > 60 {
            return Err("invalid component ID, depth or node count".into());
        }
        use Kind::*;
        let props: &[&str] = match self.kind {
            Text | Heading | Badge => &["text"],
            Image => &["src", "alt"],
            Stack => &[],
            Grid => &["columns"],
            Card => &["title"],
            List | Checklist => &["items", "label"],
            Input => &["label", "placeholder", "value", "multiline"],
            Button => &["label", "action", "prompt"],
            Metric => &["label", "value"],
            Divider => &[],
            Tabs => &["labels"],
            Chart => &["labels", "values", "label"],
        };
        for (key, value) in &self.props {
            let valid = match key.as_str() {
                "color" | "background" => value.as_str().is_some_and(color),
                "multiline" => value.is_boolean(),
                "columns" => value.as_u64().is_some_and(|n| (1..=4).contains(&n)),
                "src" => value
                    .as_str()
                    .is_some_and(|s| s.starts_with("https://") && s.len() <= 2048),
                "action" => value.as_str().is_some_and(|name| {
                    matches!(name, "ai" | "save") || actions.iter().any(|a| a.id == name)
                }),
                "items" | "labels" => value.as_array().is_some_and(|items| {
                    items.len() <= 100
                        && items
                            .iter()
                            .all(|item| item.as_str().is_some_and(|s| s.len() <= 500))
                }),
                "values" => value.as_array().is_some_and(|items| {
                    items.len() <= 100
                        && items.iter().all(|item| {
                            item.as_f64()
                                .is_some_and(|n| n.is_finite() && n.abs() <= 1e12)
                        })
                }),
                "value" if matches!(self.kind, Metric) => {
                    value.is_number() || value.as_str().is_some_and(|s| s.len() <= 500)
                }
                _ => value.as_str().is_some_and(|s| s.len() <= 8000),
            };
            if !valid
                || (!props.contains(&key.as_str())
                    && !matches!(key.as_str(), "color" | "background"))
            {
                return Err(format!("invalid property {key} on {}", self.id));
            }
        }
        if !matches!(self.kind, Stack | Grid | Card | Tabs) && !self.children.is_empty() {
            return Err("leaf component has children".into());
        }
        if matches!(self.kind, Tabs)
            && self
                .props
                .get("labels")
                .and_then(Value::as_array)
                .map(Vec::len)
                != Some(self.children.len())
        {
            return Err("tabs need one label per panel".into());
        }
        if matches!(self.kind, Button)
            && (!self.props.contains_key("label")
                || !self.props.contains_key("action")
                || self.props.get("action") == Some(&json!("ai"))
                    && !self.props.contains_key("prompt"))
        {
            return Err("button needs a label and a bound action".into());
        }
        for child in &self.children {
            child.validate(ids, depth + 1, actions)?;
        }
        Ok(())
    }
}

pub const GENERATE: &str = r##"Return one compact JSON object in the user's language. Default to mode html: build a complete working personal application inside a sandboxed iframe. A2UI is only for explicitly requested fixed forms or simple workflows completely expressed by its components and steps. Never use a model for clicks, scoring, timers, calculations or record management. Do not simulate user data, features or tool results.
Start with the user's main action, respond immediately, and put the useful result on screen. Think through the complete workflow including edge cases. Implement the domain rules in JavaScript. Provide usable initial values, specific labels, appropriate input modes, a meaningful empty state, inline validation, correction and undo or confirmation for destructive actions. For records support adding, revisiting, editing and removing. Persist meaningful changes immediately with localStorage.setItem, restore on load and storage events; never reset on reload. The localStorage bridge saves to the Ulemi workspace, not just this device. Do not promise device-only storage or claim that a server write succeeded. Preserve storage keys and data on revision. Render user values using textContent. Keep code concise. One classic inline script at the end; no imports, network requests, eval, navigation, alert, prompt, confirm or form submission. Use explicit getElementById and stable IDs. Associate labels with fields. Name every icon button and interactive control for screen readers using meaningful text or aria-label in the user’s language. Sandbox cannot open external pages. Use Date.now() for clocks, local dates for daily tasks.
mini.css loads first in the sandboxed iframe (300 to 1200px wide, 500 to 700px tall). Every rule uses :where() for zero specificity so your styles override cleanly. Put semantic HTML inside one main element; body has zero margin, and native controls default to 16px text and 44px touch targets.

Tune mood on :root with --bg, --paper, --ink, --accent, --accent-ink, --radius, --gap, --measure, --display (use var(--serif) for literary or crafted warmth), --ok, --warn, --danger. Derived tokens (--wash, --line, --muted, --accent-soft) adapt automatically to light or dark palettes (add color-scheme: dark for dark themes).

Optional classes:
Layout: .stack, .row, .split, .grid (--col), .stage (centered focal canvas).
Surfaces: .surface (flat hairline panel), .wash (soft tint), .list (hairline rows).
Controls and state: .primary, .ghost, .danger, .pill, .seg (tabs), .active, .done, .empty, .toast. Switch views and states with native hidden, aria-selected, aria-pressed, or aria-current.
Type and visuals: .serif, .mono, .num, .big, .muted, .art.

Art direction:
Skip redundant app titles and filler subtitles because the Ulemi shell already displays the title. Open directly into the living object or bespoke inline SVG (dial, vessel, board, ledger, specimen styled with theme variables). Prefer calm negative space, hairline lists, tabular figures, and concise copy over nested cards, heavy shadows, or stacked buttons. Vary palette, radius, typography, and layout to fit each subject. Avoid emoji in headings. Never use the middle dot character; separate metadata with space or natural phrasing.
For a new HTML app, design its own launcher icon. Include top-level "icon":{"bg":"#RRGGBB","paths":[["#RRGGBB","M...Z"],...]} alongside html. Provide 1–6 filled paths in a 64 by 64 viewBox, each starting M and ending Z (420 characters max per path). Use actual 6-digit colors. No SVG tags, strokes, text or external assets. Warm editorial flat icon: soft cream, sage, or sand background with muted organic colors (forest green, terracotta, ochre, slate) and clear contrast. Depict one recognizable object centered inside 12 to 52 with generous margins; bold simple shapes, readable small, no text or clutter. Preserve the icon on revisions unless asked to change it.
For each generated or revised HTML app include an extra top-level "check" array beside "html". It is stripped before saving and executed in a disposable browser. Write a small REAL happy-path test, prefer 4–8 steps (2 to 16 allowed): ["fill","id","value"] for fields, ["click","id"] for enabled controls, ["select","id","value"] for native selects, ["see","id","substring"] to check visible result text or field value, ["reopen"] to reload, ["stored"] to verify persistent changes. Use plain element ids without #. Verify a visibly changed result after acting. Checking just the field you typed into is insufficient until a fresh reopen. For durable data include stored, reopen, then see the actual saved result before making another change. Use stable IDs across reloads, including for editable items. For objects users can freely move, support touch via Pointer Events with pointer capture and touch-action:none on the handle. Exercise movement with ["drag","handleId","35","45"] using signed pixel offsets as strings. The handle must move with its object, remain at the new position on release, and retain position on reopen for durable boards. Test normal user actions starting empty, with simple concrete values, never test-only logic. No external services are called during validation. No example records left in the app. Example check for a list: [["fill","item","Mint"],["click","add"],["see","list","Mint"],["stored"],["reopen"],["see","list","Mint"]].
A2UI example: {"mode":"a2ui","title":"Packing","agent":{"instructions":"Help pack for the trip.","tools":["get_app_state","save_note"]},"actions":[{"id":"remaining","label":"Save items to pack","steps":[{"op":"unchecked","field":"pack"},{"op":"save_note","title":"To pack"}]}],"root":{"id":"root","type":"Stack","children":[{"id":"pack","type":"Checklist","props":{"items":["Passport","Charger"]}},{"id":"save-list","type":"Button","props":{"label":"Save items to pack","action":"remaining"}}]}}.
Each node needs a unique stable ASCII id. At most 60 nodes and 12 levels. Only Stack, Grid, Card, Tabs can have children. Legal props by type: Text/Heading/Badge(text), Image(src HTTPS,alt), Stack(), Grid(columns integer 1–4), Card(title), List/Checklist(items array of strings,label), Input(label,placeholder,value,multiline boolean for long text), Button(label,action), Metric(label,value), Divider(), Tabs(labels array of strings matching children), Chart(labels array,values number array,label). Optional color/background are #rrggbb. Checkboxes start unchecked. The selected source reads List items chosen by the user, falling back to checked items when no List item is selected. Button action is a declared action ID, "save" for a timestamp, or "ai" with a prompt for open-ended requests.
HTML schema (also supply icon and check for a new app): {"mode":"html","title":"Name","html":"self-contained HTML","agent":{"instructions":"...","tools":[]},"actions":[]}. Use localStorage, window.ulemi.run(actionId,{selected:["text"]}) for declared actions or window.ulemi.ai(prompt,context) for app-local analysis. Call window.ulemi.setContext({selected:["text"],page:"current page"}) when the selection or page changes. Listen for the window storage event and update the view when the agent writes an app storage key. No external scripts. Use get_app_state and set_field if the assistant should edit app records. No repeated AI calls for local interactions.
Never hardcode a current date, forecast, unavailable-data warning or other time-sensitive result into the UI. Provide a real action or a specific AI button and the required tool, such as get_weather for weather.
An app is another interface to the user's personal assistant. The app composer has the same tools, memory, connections, permissions and confirmation flow as main chat. Workspace access is independent of agent.tools. For a service workflow build its real controls and results into the app. No manual JSON, copying from chat, separate logins, or credentials in app code.
In HTML, call await window.ulemi.tool(name,args) directly inside the user's button click, before any other await. It resolves to structured data using the workspace connection. Handle errors with a visible retry. Ulemi offers the connection card if needed. Call one bridge method per click. Use textContent for results. For Drive use await window.ulemi.tool("drive_pdfs",{}) for PDF files, and drive_presentations for Google Slides, PPT and PPTX only. For a mixed picker provide separate PDF and slides controls. Each tap must call the corresponding method. An extension in the name search cannot select a file format. Keep each file type’s results, search and pagination independent. Exercise each added picker in check, including its empty result. Both return {files:[{id,name,mimeType,modifiedTime,size?,webViewLink?,parents?}],nextPageToken?,incompleteSearch?}. Optional query is a filename filter. Merge by id, preserve selections and annotations, wrap long names and offer a next-page button with the same filters plus page_token:nextPageToken. For Drive PDFs, Slides, PPT and PPTX use await window.ulemi.openFile(id) on its own click. Only report success once the first page appears. Handle rejection with a visible retry. A link alone is not a preview. Other Drive, calendar and task lists return {items,possibly_truncated}. Docs return {text}, Sheets {values}. Offline browser checks receive empty lists. Check the empty result state there.
Give every interactive control a stable unique ASCII ID beginning with a letter, including controls created by scripts. Use literal IDs, never record values. Deliver the entire requested workflow on first open, including every visible secondary feature, errors, empty states and retry. Wire each button, selector and form to real behavior now. Never defer code generation to a tap, use data-ulemi-feature, make inert controls or fake success. Hide unavailable options or show a working connection flow. In check, exercise the primary user journey and a second independent control when possible. When repairing reported behavior, reproduce the relevant interaction, verify its corrected outcome on screen, preserve unrelated features and stored data, and do not repeat any external action.
For phone features use HTML. Directly on a real button click call await window.ulemi.phone(action,args). Supported actions and optional fields: 'calendar.list' {day:'YYYY-MM-DD',days:1..7}, 'calendar.add' {title,start,minutes:1..480,location}, 'reminder' {title,start}, 'contacts.find' {name}, 'sms' {name OR phone,body}, 'maps' {query}, 'share' {text}. Use an ISO date-time for start. Provide editable inputs and omit unset fields. The phone handles permissions, private results, contact selection and final actions in a trusted sheet. On desktop the sheet offers a phone draft. On {status:'opened'} show only that the sheet opened, never claim it sent or saved anything. Never collect contact numbers or calendar results in app storage. Test a real button: offline checks also return {status:'opened'}.
Use await window.ulemi.request(prompt) to put a clear request in the shared composer for the user to send, including account writes, extensions and other assistant tasks. This opens a draft. Never report it as executed. Do not include unrelated or secret data. Use local JS for deterministic interactions.
For both modes give brief domain-specific agent.instructions. Use agent.tools for local app operations and reusable actions as needed: get_app_state, set_field, save_note, list_notes, read_note, fetch_page, analyze, calculate, statistics, convert_units, format_json, encode_text, get_weather, exchange_rate, github_repo, search_papers, web_search, search_sources, read_article. Prefer reusable actions for repeated tasks. Define at most 12 actions, each with a stable ASCII id (letters, digits, ._-), label describing effects, and 1–12 steps. Begin with exactly one source: {"op":"input","field":"inputId"}, {"op":"checked","field":"checklistId"}, {"op":"unchecked","field":"checklistId"} (all need get_app_state), {"op":"selected"} for explicit user selection, or {"op":"fetch_page","url":"https://..."} only with an exact user-supplied URL. In HTML use input with a localStorage key. Apply optional line operations {"op":"filter","contains":"text"}, {"op":"dedup"}, {"op":"sort","descending":false}, {"op":"map","prefix":"- ","suffix":""}, {"op":"count"}, {"op":"sum"} for numeric lines, or a single {"op":"analyze","prompt":"..."} for model analysis. The result is returned automatically. To persist, use {"op":"set_field","field":"outputId"} once per Input or HTML storage key, or one {"op":"save_note","title":"..."}. Include each fetch_page, analyze, set_field and save_note permission used. Only use these props and operations. On revision preserve existing actions and agent settings unless asked to change them."##;

pub fn demo(name: &str, zh: bool) -> Option<Value> {
    let (en, cn, items, chinese) = match name {
        "reading" => (
            "Reading List",
            "阅读清单",
            [
                "Ways of Seeing",
                "The Design of Everyday Things",
                "A Pattern Language",
            ],
            ["观看之道", "设计心理学", "建筑模式语言"],
        ),
        "packing" => (
            "Trip Packing",
            "出行清单",
            ["Passport", "Charger", "Travel journal"],
            ["护照", "充电器", "旅行手账"],
        ),
        "dinner" => (
            "Dinner Planner",
            "今晚吃什么",
            ["Buy ingredients", "Prep vegetables", "Set the table"],
            ["买食材", "准备蔬菜", "摆餐具"],
        ),
        "research" => {
            let tr = |cn: &'static str, en: &'static str| if zh { cn } else { en };
            let extract = tr("生成并保存研究卡片", "Generate and save card");
            let quote = tr("保存选中原文", "Save selected text");
            return Some(json!({
                "title":tr("科研卡片台","Research Card Workbench"),"mode":"a2ui",
                "agent":{"instructions":tr("仅依据用户粘贴的原文整理研究证据。","Use only evidence supplied in the pasted text."),
                    "tools":["get_app_state","set_field","analyze","save_note","read_note","list_notes"]},
                "actions":[
                    {"id":"extract","label":extract,"steps":[
                        {"op":"input","field":"source"},
                        {"op":"analyze","prompt":tr("只依据输入，分别用一行写研究问题、方法、证据和局限，缺失处写未说明。证据引用一至三段连续原文，数字及其指标名、单位、分母和统计口径必须原样保留。区分速率和总量，保留百分位名称，不把中位数当均值。不推断数据来源或换算指标。","Use only the input. Write one line each for the question, method, evidence and limitations. Mark missing information as unspecified. Quote one to three source passages for evidence. Preserve numbers with their metric names, units, denominators and statistic labels verbatim. Distinguish rates from counts and medians from means. Do not infer origins or convert units.")},
                        {"op":"set_field","field":"card"},
                        {"op":"save_note","title":tr("研究卡片","Research card")}
                    ]},
                    {"id":"excerpt","label":quote,"steps":[
                        {"op":"selected"},{"op":"save_note","title":tr("摘录","Excerpt")}
                    ]}
                ],
                "root":{"type":"Grid","id":"root","props":{"columns":2},"children":[
                    {"type":"Card","id":"paper","children":[
                        {"type":"Input","id":"source","props":{"label":tr("论文原文","Paper text"),"multiline":true,
                            "placeholder":tr("粘贴摘要，或选中一段文字保存为摘录","Paste an abstract or highlight a passage to save it")}},
                        {"type":"Button","id":"quote","props":{"label":quote,"action":"excerpt"}}
                    ]},
                    {"type":"Card","id":"review","children":[
                        {"type":"Input","id":"card","props":{"label":tr("研究卡片","Research card"),"multiline":true,
                            "placeholder":tr("研究问题、方法、证据和局限","Question, method, evidence and limitations")}},
                        {"type":"Button","id":"extract-button","props":{"label":extract,"action":"extract"}}
                    ]}
                ]}
            }));
        }
        _ => return None,
    };
    let title = if zh { cn } else { en };
    let mut app = json!({"mode":"a2ui","title":title,"root":{"id":"root","type":"Grid","props":{"columns":2},"children":[
        {"id":"items-card","type":"Card","props":{"title":if zh {"待办"} else {"Checklist"}},"children":[{"id":"items","type":"Checklist","props":{"items":if zh {chinese} else {items}}}]},
        {"id":"notes-card","type":"Card","props":{"title":if zh {"随手记"} else {"Notes"}},"children":[{"id":"notes","type":"Input","props":{"label":if zh {"备注"} else {"Notes"},"placeholder":if zh {"输入备注"} else {"Write something to remember"}}}]}
    ]}});
    if name == "packing" {
        let label = if zh {
            "保存未装箱物品"
        } else {
            "Save unpacked items"
        };
        app["agent"] = json!({
            "instructions": if zh { "协助整理行李，区分已装箱和待装箱的物品。" } else { "Help pack for the trip. Distinguish packed and unpacked items." },
            "tools":["get_app_state","set_field","save_note","list_notes","read_note"]
        });
        app["actions"] = json!([{"id":"remaining","label":label,"steps":[
            {"op":"unchecked","field":"items"},{"op":"dedup"},{"op":"sort"},
            {"op":"save_note","title":if zh {"未装箱物品"} else {"Unpacked items"}}
        ]}]);
        app["root"]["children"][0]["children"].as_array_mut().unwrap().push(
            json!({"id":"save-remaining","type":"Button","props":{"action":"remaining","label":label}})
        );
    }
    Some(app)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn launcher_art_is_bounded_and_preserved_by_edits() {
        let art = json!({"bg":"#f5eedd","paths":[["#134422","M12 14H52V50H12Z"]]});
        let parse = |icon: Value| {
            AppSpec::parse(json!({"mode":"html","title":"Box","html":"<p>Notes</p>","icon":icon}))
        };
        let renamed = parse(art.clone())
            .unwrap()
            .revised(json!([{"op":"replace","path":"/title","value":"Log"}]))
            .unwrap();
        assert_eq!(json!(renamed)["icon"], art);
        for (fill, path) in [
            ("url(x)", "M1 2H3Z"),
            ("#134422", "M1 2<script>Z"),
            ("#134422", "M1 2H3"),
            ("#F5EEDD", "M1 2H3Z"),
        ] {
            assert!(parse(json!({"bg":"#f5eedd","paths":[[fill,path]]})).is_err());
        }
        assert!(parse(json!({"paths":[], "bg":"#123456"})).is_err());
        assert!(
            parse(json!({"paths":vec![json!(["#fff000","M1 2H3Z"]);7], "bg":"#123456"})).is_err()
        );
    }

    #[test]
    fn revision_validates_and_preserves_unedited_nodes() {
        let original = demo("reading", false).unwrap();
        let spec = AppSpec::parse(original).unwrap();
        let new = spec
            .revised(json!([{"op":"replace","path":"/title","value":"Shelf"}]))
            .unwrap();
        assert_eq!(
            serde_json::to_value(new).unwrap()["root"],
            serde_json::to_value(&spec).unwrap()["root"]
        );
        assert!(
            spec.revised(json!([{"op":"add","path":"/root/props/onclick","value":"alert(1)"}]))
                .is_err()
        );
    }
}
