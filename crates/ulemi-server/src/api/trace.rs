//! Only store bounded observations. Private service payloads stay out of traces.
use super::*;

fn preview(value: &Value, show: bool) -> Value {
    if show {
        let s = value.to_string();
        if s.len() <= 2048 {
            return value.clone();
        }
        return json!({"preview":s.chars().take(512).collect::<String>(),"truncated":true});
    }
    let fields = value.as_object().map(|o| {
        o.keys()
            .filter(|k| identifier(k))
            .take(20)
            .collect::<Vec<_>>()
    });
    json!({"private":true,"fields":fields,"bytes":value.to_string().len()})
}

pub(super) fn record(
    row: &mut Value,
    name: &str,
    args: &Value,
    result: &Result<Value, String>,
    start: Instant,
) {
    let elapsed = ms(start);
    let show = matches!(
        name,
        "calculate" | "statistics" | "convert_units" | "date_difference" | "mcp_dates_interval"
    );
    let output = match result {
        Ok(data) => preview(data, show),
        Err(e) => preview(&json!({"error":e}), show),
    };
    let item = json!({"name":name,"ok":result.is_ok(),"ms":elapsed,"input":preview(args,show||name=="use_skill"),"output":output});
    if !row["steps"].is_array() {
        row["steps"] = json!([]);
    }
    row["steps"].as_array_mut().unwrap().push(item);
}
fn key(id: &str) -> String {
    format!("trace/{ACCOUNT}/{id}")
}
pub(super) fn seal(row: &mut Value) -> Change {
    let object = row.as_object_mut().unwrap();
    let steps = object.remove("steps").unwrap_or_else(|| json!([]));
    let children = object.remove("children").unwrap_or_else(|| json!([]));
    let id = new_id();
    row["trace_id"] = json!(id);
    let data = json!({"id":id,"run":row["id"],"status":row["status"],"model":row["model"],"at":row["at"],"total_ms":row["total_ms"],"skill":row["skill"],"revision":row["revision"],"children":children,"steps":steps});
    Change(Table::Jobs, key(&id), Some(data))
}
pub(super) async fn read(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Json<Value>> {
    if !identifier(&id) {
        return Err(Fault::missing());
    }
    state
        .store
        .snapshot()
        .get(Table::Jobs, &key(&id))
        .cloned()
        .map(Json)
        .ok_or_else(Fault::missing)
}
