// Chat Completions keeps assistant messages intact within a turn. Only the
// public text or flattened function calls leave this request-local transcript.
use super::*;
use std::collections::HashSet;

fn invalid() -> Fault {
    Fault(StatusCode::BAD_GATEWAY, "Invalid chat response".into())
}

fn request(name: &str, input: &[Value], tools: &[Value]) -> Api<Value> {
    let mut body = json!({"model": name, "messages": input});
    for item in body["messages"].as_array_mut().unwrap() {
        if item["type"] == "function_call_output" {
            let id = item["call_id"]
                .as_str()
                .filter(|s| !s.trim().is_empty())
                .ok_or_else(invalid)?;
            let text = item["output"].as_str().ok_or_else(invalid)?;
            *item = json!({"role":"tool", "tool_call_id":id, "content":text});
        }
    }
    if !tools.is_empty() {
        body["tools"] = json!(tools);
    }
    Ok(body)
}

fn parse(mut response: Value, input: &mut Vec<Value>) -> Api<agent::Reply> {
    let choice = response.pointer_mut("/choices/0").ok_or_else(invalid)?;
    let message = choice.get_mut("message").ok_or_else(invalid)?.take();
    if message["role"] != "assistant" {
        return Err(invalid());
    }
    let finish = choice["finish_reason"].as_str();
    if let Some(batch) = message["tool_calls"].as_array().filter(|v| !v.is_empty()) {
        if !matches!(finish, None | Some("tool_calls" | "stop")) {
            return Err(invalid());
        }
        let mut ids = HashSet::new();
        let mut calls = Vec::with_capacity(batch.len());
        for call in batch {
            let function = &call["function"];
            let id = call["id"].as_str().ok_or_else(invalid)?;
            let name = function["name"].as_str().ok_or_else(invalid)?;
            let args = function["arguments"].as_str().ok_or_else(invalid)?;
            if call["type"] != "function"
                || id.trim().is_empty()
                || !ids.insert(id)
                || name.trim().is_empty()
                || !serde_json::from_str::<Value>(args).is_ok_and(|v| v.is_object())
            {
                return Err(invalid());
            }
            calls.push(json!({"name":name, "arguments":args, "call_id":id}));
        }
        input.push(message);
        return Ok(agent::Reply::Calls(calls));
    }
    if !matches!(finish, None | Some("stop")) {
        return Err(invalid());
    }
    let answer = message["content"]
        .as_str()
        .filter(|text| !text.trim().is_empty() && text.len() <= 48_000)
        .ok_or_else(invalid)?;
    Ok(agent::Reply::Answer(answer.to_owned()))
}

pub(super) async fn respond(
    model: &Model,
    input: &mut Vec<Value>,
    tools: &[Value],
) -> Api<agent::Reply> {
    let body = request(&model.name, input, tools)?;
    let response = model.request("chat/completions", &body).await?;
    parse(response, input)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn batch(ids: &[&str]) -> Value {
        let calls: Vec<_> = ids
            .iter()
            .map(|id| {
                json!({"id":id,"type":"function",
            "function":{"name":"list_notes","arguments":"{}"}})
            })
            .collect();
        json!({"choices":[{"finish_reason":"tool_calls","message":{
            "role":"assistant","content":null,"reasoning_content":"private","tool_calls":calls
        }}]})
    }

    #[test]
    fn parallel_calls_round_trip_without_exposing_reasoning() {
        let mut input = vec![json!({"role":"user","content":"notes"})];
        let agent::Reply::Calls(calls) = parse(batch(&["a", "b"]), &mut input).unwrap() else {
            panic!("expected calls")
        };
        for (call, id) in calls.iter().zip(["a", "b"]) {
            assert_eq!(
                *call,
                json!({"call_id":id,"name":"list_notes","arguments":"{}"})
            );
            input.push(json!({"type":"function_call_output","call_id":id,"output":"[]"}));
        }
        let body = request("model", &input, &[]).unwrap();
        assert!(body.get("tools").is_none());
        assert_eq!(body["messages"][1]["reasoning_content"], "private");
        assert_eq!(
            body["messages"][3],
            json!({"role":"tool","tool_call_id":"b","content":"[]"})
        );
        assert_eq!(input[3]["type"], "function_call_output");
        let answer = json!({"choices":[{"message":{"role":"assistant","content":"done","reasoning_content":"private"}}]});
        assert!(matches!(parse(answer, &mut input), Ok(agent::Reply::Answer(s)) if s == "done"));
        assert_eq!(input.len(), 4);
    }

    #[test]
    fn reject_invalid_calls_before_appending_anything() {
        let mut input = vec![];
        let mut incomplete = batch(&["a"]);
        incomplete["choices"][0]["finish_reason"] = json!("length");
        for body in [batch(&["a", "a"]), batch(&[" "]), incomplete] {
            assert!(parse(body, &mut input).is_err());
            assert!(input.is_empty());
        }
    }
}
