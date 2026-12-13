use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::collections::{BTreeMap, HashSet};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "mode", rename_all = "lowercase", deny_unknown_fields)]
pub enum AppSpec {
    A2ui { title: String, root: Node },
    Html { title: String, html: String },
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
            Self::A2ui { title, root } => {
                label(title)?;
                root.validate(&mut HashSet::new(), 0)?;
            }
            Self::Html { title, html } => {
                label(title)?;
                if html.trim().is_empty() || html.len() > 250_000 {
                    return Err("invalid HTML length".into());
                }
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
    fn validate<'a>(&'a self, ids: &mut HashSet<&'a str>, depth: usize) -> Result<(), String> {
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
            Input => &["label", "placeholder", "value"],
            Button => &["label", "action", "prompt"],
            Metric => &["label", "value"],
            Divider => &[],
            Tabs => &["labels"],
            Chart => &["labels", "values", "label"],
        };
        for (key, value) in &self.props {
            let valid = match key.as_str() {
                "color" | "background" => value.as_str().is_some_and(color),
                "columns" => value.as_u64().is_some_and(|n| (1..=4).contains(&n)),
                "src" => value
                    .as_str()
                    .is_some_and(|s| s.starts_with("https://") && s.len() <= 2048),
                "action" => matches!(value.as_str(), Some("ai" | "save")),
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
            child.validate(ids, depth + 1)?;
        }
        Ok(())
    }
}

pub const GENERATE: &str = r#"Return only a compact JSON object, no markdown or commentary. Build an interface for the personal agent. When requested, bind explicit action buttons with action "ai" and a natural-language prompt. The agent can read current fields, set inputs or checkboxes, and save and retrieve notes within the app. Use the user’s language. Do not fabricate saved data or tool results.
App schema: {"mode":"a2ui","title":"Short app name","root":{"id":"root","type":"Stack","props":{},"children":[]}}. Each node needs a unique stable ASCII id. At most 60 nodes and 12 levels. Only Stack, Grid, Card, Tabs can have children. Choose A2UI unless HTML is expressly requested. Legal props by type: Text/Heading/Badge(text), Image(src HTTPS,alt), Stack(), Grid(columns integer 1–4), Card(title), List/Checklist(items array of strings,label), Input(label,placeholder,value), Button(label,action "ai" or "save",prompt required for ai), Metric(label,value), Divider(), Tabs(labels array of strings matching children), Chart(labels array,values number array,label). Optional color/background are #rrggbb. Do not invent types or props. Use Checklist for checkable lists. Checkboxes always start unchecked. Example: {"id":"pack","type":"Checklist","props":{"items":["Passport","Charger"]}}. HTML schema is {"mode":"html","title":"Name","html":"self-contained HTML"}. HTML may use window.ulemi.ai(prompt, context) and localStorage through the host bridge."#;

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
        "research" => (
            "Research Card Workbench",
            "科研卡片台",
            [
                "Read the abstract",
                "Extract the method",
                "Record the evidence",
            ],
            ["阅读摘要", "提炼方法", "记录证据"],
        ),
        _ => return None,
    };
    let title = if zh { cn } else { en };
    Some(
        json!({"mode":"a2ui","title":title,"root":{"id":"root","type":"Grid","props":{"columns":2},"children":[
            {"id":"items-card","type":"Card","props":{"title":if zh {"待办"} else {"Checklist"}},"children":[{"id":"items","type":"Checklist","props":{"items":if zh {chinese} else {items}}}]},
            {"id":"notes-card","type":"Card","props":{"title":if zh {"随手记"} else {"Notes"}},"children":[{"id":"notes","type":"Input","props":{"label":if zh {"备注"} else {"Notes"},"placeholder":if zh {"输入备注"} else {"Write something to remember"}}}]}
        ]}}),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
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
