use serde_json::{Value, json};
use ulemi_core::{AppSpec, Kind, Node};

fn luminance(color: &str) -> f64 {
    [0.2126, 0.7152, 0.0722]
        .into_iter()
        .enumerate()
        .map(|(index, weight)| {
            let start = index * 2 + 1;
            let light =
                f64::from(u8::from_str_radix(&color[start..start + 2], 16).unwrap_or_default())
                    / 255.0;
            weight
                * if light <= 0.04045 {
                    light / 12.92
                } else {
                    ((light + 0.055) / 1.055).powf(2.4)
                }
        })
        .sum()
}
fn inspect(node: &Node, text: &str, background: &str, issues: &mut Vec<String>) -> usize {
    let text = node
        .props
        .get("color")
        .and_then(Value::as_str)
        .unwrap_or(text);
    let background = node
        .props
        .get("background")
        .and_then(Value::as_str)
        .unwrap_or(background);
    let a = luminance(text);
    let b = luminance(background);
    if (a.max(b) + 0.05) / (a.min(b) + 0.05) < 4.5 {
        issues.push(format!("{}: contrast below 4.5:1", node.id));
    }
    if matches!(node.kind, Kind::Image) && !node.props.contains_key("alt") {
        issues.push(format!("{}: missing image description", node.id));
    }
    if matches!(node.kind, Kind::Input) && !node.props.contains_key("label") {
        issues.push(format!("{}: missing input label", node.id));
    }
    1 + node
        .children
        .iter()
        .map(|child| inspect(child, text, background, issues))
        .sum::<usize>()
}

pub fn gui(spec: &AppSpec) -> Value {
    let AppSpec::A2ui { root, .. } = spec else {
        return json!({"score":null,"issues":["HTML requires a browser audit"]});
    };
    let mut issues = Vec::new();
    let nodes = inspect(root, "#141517", "#FFFFFF", &mut issues);
    json!({"score":100usize.saturating_sub(issues.len()*10),"nodes":nodes,"issues":issues,"node_limit":60,"mobile":"responsive renderer"})
}

fn find<'a>(node: &'a Node, id: &str) -> Option<&'a Node> {
    (node.id == id)
        .then_some(node)
        .or_else(|| node.children.iter().find_map(|child| find(child, id)))
}
pub fn run(spec: &AppSpec, steps: &[Value]) -> Value {
    let AppSpec::A2ui { root, .. } = spec else {
        return json!({"passed":false,"error":"expected A2UI"});
    };
    let mut state = serde_json::Map::new();
    let results: Vec<_> = steps
        .iter()
        .map(|step| {
            let id = step["id"].as_str().unwrap_or_default();
            let value = &step["value"];
            let passed =
                find(root, id).is_some_and(|node| match (step["action"].as_str(), node.kind) {
                    (Some("input"), Kind::Input) => value.is_string(),
                    (Some("tab"), Kind::Tabs) => value
                        .as_u64()
                        .is_some_and(|index| index < node.children.len() as u64),
                    (Some("check"), Kind::Checklist) => {
                        value.is_boolean()
                            && step["item"].as_str().is_some_and(|item| {
                                node.props
                                    .get("items")
                                    .and_then(Value::as_array)
                                    .is_some_and(|items| {
                                        items.iter().any(|v| v.as_str() == Some(item))
                                    })
                            })
                    }
                    (Some("click"), Kind::Button) => true,
                    (Some("exists"), _) => true,
                    _ => false,
                });
            if passed && !value.is_null() {
                let key = step["item"]
                    .as_str()
                    .map_or_else(|| id.to_owned(), |item| format!("{id}:{item}"));
                state.insert(key, value.clone());
            }
            json!({"id":id,"passed":passed})
        })
        .collect();
    json!({"passed":results.iter().all(|step| step["passed"] == true),"steps":results,"state":state})
}
