//! Opt-in MCP tools. Only the operator can supply an endpoint. A connection
//! stores a checked tool catalog, never its credential or HTTP session.
use super::*;
use reqwest::{Client, Url};
use std::{
    hash::{BuildHasher, DefaultHasher, Hash, Hasher, RandomState},
    sync::LazyLock,
};

const LEGACY: &str = "2025-11-25";
const MODERN: &str = "2026-07-28";
const INVALID: &str = "Invalid MCP response";
const STALE: &str = "MCP connection changed. Refresh tools and ask again.";
type Rpc<T> = Result<T, &'static str>;
static SLOTS: Semaphore = Semaphore::const_new(8);
static CLIENT: LazyLock<reqwest::Result<Client>> = LazyLock::new(|| {
    Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(12))
        .build()
});

#[derive(Deserialize, Hash)]
#[serde(deny_unknown_fields)]
struct Server {
    id: String,
    label: String,
    url: String,
    token_env: Option<String>,
    protocol: Option<String>,
    tools: Option<Vec<String>>,
}

fn configured(raw: &str) -> Vec<Server> {
    let mut servers = vec![Server {
        id: "dates".into(),
        label: "Ulemi Dates".into(),
        url: String::new(),
        token_env: None,
        protocol: None,
        tools: None,
    }];
    let Ok(entries) = serde_json::from_str::<Vec<Server>>(raw) else {
        return servers;
    };
    for s in entries {
        let Ok(url) = Url::parse(&s.url) else {
            continue;
        };
        let local = matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
        if servers.len() >= 5
            || servers.iter().any(|a| a.id == s.id)
            || !(1..=16).contains(&s.id.len())
            || !s
                .id
                .bytes()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
            || s.label.trim().is_empty()
            || s.label.len() > 128
            || s.label.contains(char::is_control)
            || s.url.len() > 2048
            || !url.has_host()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || !(url.scheme() == "https" || (local && url.scheme() == "http"))
            || !matches!(s.protocol.as_deref(), None | Some(LEGACY | MODERN))
            || s.token_env.as_ref().is_some_and(|v| {
                !v.starts_with("ULEMI_MCP_")
                    || !v.ends_with("_TOKEN")
                    || !v
                        .bytes()
                        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
            })
        {
            continue;
        }
        servers.push(s);
    }
    servers
}

fn servers(state: &State) -> &'static [Server] {
    static LOCAL: LazyLock<Vec<Server>> = LazyLock::new(|| configured(""));
    static HOST: LazyLock<Vec<Server>> =
        LazyLock::new(|| configured(&std::env::var("ULEMI_MCP_SERVERS").unwrap_or_default()));
    if state.guest { &LOCAL } else { &HOST }
}

impl Server {
    fn key(&self) -> String {
        format!("mcp/{ACCOUNT}/{}", self.id)
    }
    fn current<'a>(&self, db: &'a ulemi_store::StoreSnapshot) -> Option<&'a Value> {
        db.get(Table::Preferences, &self.key())
            .filter(|v| v["server"] == self.signature())
    }
    fn signature(&self) -> u64 {
        let mut hash = DefaultHasher::new();
        self.hash(&mut hash);
        hash.finish()
    }
}

fn revision(row: Option<&Value>) -> &str {
    row.and_then(|v| v["revision"].as_str()).unwrap_or("")
}

pub(super) async fn list(Extract(state): Extract<State>) -> Json<Value> {
    let db = state.store.snapshot();
    let rows: Vec<_> = servers(&state)
        .iter()
        .map(|s| {
            let row = s.current(&db);
            let enabled = row.is_some_and(|r| r["enabled"] == true);
            let tools = row
                .filter(|_| enabled)
                .map(|r| r["tools"].clone())
                .unwrap_or_else(|| json!([]));
            json!({"id":s.id,"label":s.label,"local":s.url.is_empty(),
            "protocol":s.protocol.as_deref().unwrap_or(LEGACY),"enabled":enabled,
            "revision":revision(row),"tools":tools})
        })
        .collect();
    Json(json!(rows))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Selection {
    enabled: bool,
    expected: String,
}

pub(super) async fn select(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(input): Json<Selection>,
) -> Api<StatusCode> {
    let s = servers(&state)
        .iter()
        .find(|s| s.id == id)
        .ok_or_else(Fault::missing)?;
    let db = state.store.snapshot();
    if revision(s.current(&db)) != input.expected {
        return Err(Error::Conflict.into());
    }
    let old = db.get(Table::Preferences, &s.key()).cloned();
    drop(db);
    let tools = if input.enabled {
        run(s, None).await.map_err(Fault::bad)?
    } else {
        json!([])
    };
    let record =
        json!({"revision":new_id(),"server":s.signature(),"enabled":input.enabled,"tools":tools});
    state
        .store
        .write(Mutation {
            guards: vec![Guard::Expected(Table::Preferences, s.key(), old)],
            changes: vec![Change(Table::Preferences, s.key(), Some(record))],
            ..Mutation::default()
        })
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(super) fn active(state: &State) -> Vec<Value> {
    let db = state.store.snapshot();
    servers(state).iter().filter_map(|s|s.current(&db))
        .filter(|r|r["enabled"]==true)
        .flat_map(|r|r["tools"].as_array().into_iter().flatten())
        .map(|t|json!({"type":"function","function":{"name":t["name"],"description":t["description"],"parameters":t["inputSchema"]}}))
        .collect()
}

fn resolve(state: &State, name: &str, args: &Value) -> Rpc<(&'static Server, Value, String)> {
    let id = name
        .strip_prefix("mcp_")
        .and_then(|s| s.split_once('_'))
        .ok_or(STALE)?
        .0;
    let s = servers(state).iter().find(|s| s.id == id).ok_or(STALE)?;
    let db = state.store.snapshot();
    let row = s
        .current(&db)
        .filter(|r| r["enabled"] == true)
        .ok_or(STALE)?;
    let tool = row["tools"]
        .as_array()
        .and_then(|tools| tools.iter().find(|t| t["name"] == name))
        .ok_or(STALE)?;
    let schema = &tool["inputSchema"];
    let fields = args.as_object().ok_or("Expected named arguments")?;
    if args.to_string().len() > 16_000
        || schema["required"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|k| !k.as_str().is_some_and(|k| fields.contains_key(k)))
        || (schema["additionalProperties"] == false
            && fields.keys().any(|k| schema["properties"].get(k).is_none()))
    {
        return Err("Invalid MCP arguments");
    }
    Ok((s, tool.clone(), revision(Some(row)).to_owned()))
}

// The server-owned job is the authority. Also bind it to the exact call and
// expire it on restart, when the configured credentials may have changed.
fn binding(revision: &str, name: &str, args: &Value) -> String {
    static EPOCH: LazyLock<RandomState> = LazyLock::new(RandomState::new);
    format!("{:016x}", EPOCH.hash_one((revision, name, args)))
}

pub(super) fn proposal(state: &State, name: &str, args: &Value) -> Api<Value> {
    let (s, t, rev) = resolve(state, name, args).map_err(Fault::bad)?;
    let grant = binding(&rev, name, args);
    Ok(
        json!({"intent":"confirm_tool","name":name,"title":t["title"],"server_id":s.id,
        "args":args,"account":s.label,"grant":grant}),
    )
}

struct Call<'a> {
    state: &'a State,
    tool: Value,
    args: &'a Value,
    revision: String,
}

pub(super) async fn execute(
    state: &State,
    name: &str,
    args: &Value,
    confirmed: Option<&str>,
) -> Result<Value, String> {
    let (s, tool, revision) = resolve(state, name, args)?;
    if confirmed != Some(binding(&revision, name, args).as_str()) {
        return Err(STALE.into());
    }
    run(
        s,
        Some(Call {
            state,
            tool,
            args,
            revision,
        }),
    )
    .await
    .map_err(String::from)
}

// A fresh session for every discovery or approved call. Validate the catalog
// again before use. A changed description or schema needs a new opt-in.
async fn run(server: &Server, call: Option<Call<'_>>) -> Rpc<Value> {
    let _permit = SLOTS.try_acquire().map_err(|_| "MCP services busy")?;
    let token = server
        .token_env
        .as_ref()
        .map(|key| {
            std::env::var(key)
                .ok()
                .filter(|v| {
                    !v.is_empty()
                        && v.bytes()
                            .all(|b| b.is_ascii_alphanumeric() || b"-._~+/=".contains(&b))
                })
                .ok_or("MCP service credential unavailable")
        })
        .transpose()?;
    let mut session = Session {
        server,
        token,
        version: server.protocol.as_deref().unwrap_or(LEGACY),
        session: None,
    };
    let outcome = tokio::time::timeout(Duration::from_secs(20), session.operation(call)).await;
    if session.session.is_some()
        && let Ok(req) = session.request(reqwest::Method::DELETE)
    {
        let _ = req
            .header("MCP-Protocol-Version", session.version)
            .timeout(Duration::from_secs(1))
            .send()
            .await;
    }
    outcome.map_err(|_| "MCP service timed out")?
}

struct Session<'a> {
    server: &'a Server,
    version: &'a str,
    token: Option<String>,
    session: Option<HeaderValue>,
}

impl Session<'_> {
    async fn operation(&mut self, call: Option<Call<'_>>) -> Rpc<Value> {
        if self.version != MODERN {
            let init = self
                .rpc(
                    "initialize",
                    json!({"protocolVersion":LEGACY,"capabilities":{},"clientInfo":client_info()}),
                )
                .await?;
            if !init["capabilities"]["tools"].is_object() {
                return Err("MCP service has no tools");
            }
            self.version = match init["protocolVersion"].as_str() {
                Some(LEGACY) => LEGACY,
                Some("2025-06-18") => "2025-06-18",
                Some("2025-03-26") => "2025-03-26",
                _ => return Err("Unsupported MCP protocol"),
            };
            self.rpc("notifications/initialized", json!({})).await?;
        }
        let mut tools = vec![];
        let mut params = json!({});
        for page in 0..4 {
            let result = self.rpc("tools/list", params).await?;
            for t in result["tools"].as_array().ok_or(INVALID)? {
                let raw = t["name"].as_str().ok_or(INVALID)?;
                if self
                    .server
                    .tools
                    .as_ref()
                    .is_some_and(|allow| !allow.iter().any(|n| n == raw))
                {
                    continue;
                }
                let name = format!("mcp_{}_{}", self.server.id, raw.replace('.', "-"));
                let schema = &t["inputSchema"];
                if raw.is_empty()
                    || !raw
                        .bytes()
                        .all(|c| c.is_ascii_alphanumeric() || b"._-".contains(&c))
                    || name.len() > 64
                    || schema["type"] != "object"
                    || schema.to_string().len() > 4096
                    || schema.to_string().contains("\"x-mcp-header\"")
                {
                    continue;
                }
                if tools.iter().any(|item: &Value| item["name"] == name) {
                    return Err("Duplicate MCP tool name");
                }
                let title = t["title"].as_str().unwrap_or(raw);
                let description = t["description"].as_str().unwrap_or(title);
                tools.push(json!({"name":name,"tool":raw,"title":clip(title,120),"description":clip(description,640),"inputSchema":schema}));
                if tools.len() == 8 {
                    break;
                }
            }
            let Some(cursor) = result["nextCursor"].as_str().filter(|s| !s.is_empty()) else {
                break;
            };
            if tools.len() == 8 || page == 3 {
                break;
            }
            params = json!({"cursor":cursor});
        }
        if tools.is_empty() {
            return Err("No compatible MCP tools found");
        }
        let Some(call) = call else {
            return Ok(Value::Array(tools));
        };
        if !tools.contains(&call.tool)
            || revision(self.server.current(&call.state.store.snapshot())) != call.revision
        {
            return Err(STALE);
        }
        let data = self
            .rpc(
                "tools/call",
                json!({"name":call.tool["tool"],"arguments":call.args}),
            )
            .await?;
        if data["isError"] == true {
            return Err("MCP tool reported an error");
        }
        if let Some(v) = data.get("structuredContent").filter(|s| s.is_object()) {
            if v.to_string().len() > 16_000 {
                return Err("MCP result too large");
            }
            return Ok(v.clone());
        }
        let parts: Vec<_> = data["content"]
            .as_array()
            .ok_or(INVALID)?
            .iter()
            .filter(|p| p["type"] == "text")
            .filter_map(|p| p["text"].as_str())
            .collect();
        if parts.is_empty() {
            return Err("MCP tool did not return text or structured data");
        }
        let text = parts.join("\n");
        Ok(json!({"text":clip(&text,16_000),"truncated":text.len()>16_000}))
    }

    fn request(&self, method: reqwest::Method) -> Rpc<reqwest::RequestBuilder> {
        let client = CLIENT.as_ref().map_err(|_| "MCP client unavailable")?;
        let mut req = client
            .request(method, &self.server.url)
            .header("Accept", "application/json, text/event-stream");
        if let Some(token) = &self.token {
            req = req.bearer_auth(token);
        }
        if let Some(sid) = &self.session {
            req = req.header("Mcp-Session-Id", sid);
        }
        Ok(req)
    }

    async fn rpc(&mut self, method: &str, mut params: Value) -> Rpc<Value> {
        let notification = method == "notifications/initialized";
        if self.version == MODERN {
            params["_meta"] = json!({"io.modelcontextprotocol/protocolVersion":MODERN,
                "io.modelcontextprotocol/clientInfo":client_info(),"io.modelcontextprotocol/clientCapabilities":{}});
        }
        let mut message = json!({"jsonrpc":"2.0","method":method,"params":params});
        if !notification {
            message["id"] = json!(new_id());
        }
        let reply = if self.server.url.is_empty() {
            dates_rpc(&message)?
        } else {
            let mut req = self.request(reqwest::Method::POST)?;
            if method != "initialize" {
                req = req.header("MCP-Protocol-Version", self.version);
            }
            if self.version == MODERN {
                req = req.header("Mcp-Method", method);
                if let Some(name) = message["params"]["name"].as_str() {
                    req = req.header("Mcp-Name", name);
                }
            }
            let response = req
                .json(&message)
                .send()
                .await
                .map_err(|_| "MCP service unavailable")?;
            if !response.status().is_success() {
                return Err("MCP service rejected request");
            }
            if notification {
                if response.status() != StatusCode::ACCEPTED {
                    return Err(INVALID);
                }
                return Ok(Value::Null);
            }
            if method == "initialize" {
                self.session = response.headers().get("Mcp-Session-Id").cloned();
                if self.session.as_ref().is_some_and(|id| {
                    id.len() > 512
                        || id.is_empty()
                        || !id.as_bytes().iter().all(u8::is_ascii_graphic)
                }) {
                    return Err(INVALID);
                }
            }
            response_json(response, &message["id"]).await?
        };
        if notification {
            return Ok(Value::Null);
        }
        if reply["jsonrpc"] != "2.0"
            || reply["id"] != message["id"]
            || reply.get("error").is_some()
            || !reply["result"].is_object()
            || reply["result"]
                .get("resultType")
                .is_some_and(|t| t != "complete")
        {
            return Err(INVALID);
        }
        let payload = reply["result"].to_string();
        if self.token.as_deref().is_some_and(|t| payload.contains(t))
            || self
                .session
                .as_ref()
                .and_then(|h| h.to_str().ok())
                .is_some_and(|sid| {
                    let escaped = json!(sid).to_string();
                    payload.contains(&escaped[1..escaped.len() - 1])
                })
        {
            return Err("Unsafe MCP response");
        }
        Ok(reply["result"].clone())
    }
}

fn client_info() -> Value {
    json!({"name":"ulemi","version":env!("CARGO_PKG_VERSION")})
}
fn clip(text: &str, n: usize) -> &str {
    &text[..text.floor_char_boundary(text.len().min(n))]
}

// Stop once our response arrives. SSE streams can stay open after that frame.
async fn response_json(mut response: reqwest::Response, id: &Value) -> Rpc<Value> {
    let sse = match response
        .headers()
        .get("content-type")
        .and_then(|h| h.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
    {
        "application/json" => false,
        "text/event-stream" => true,
        _ => return Err(INVALID),
    };
    let mut bytes = Vec::new();
    let mut start = 0;
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| INVALID)? {
        if bytes.len() + chunk.len() > 262_144 {
            return Err("MCP response too large");
        }
        let previous = bytes.len();
        bytes.extend_from_slice(&chunk);
        if !sse {
            continue;
        }
        for i in previous..bytes.len() {
            if bytes[i] != b'\n' {
                continue;
            }
            let line = &bytes[start..i];
            let line = line.strip_suffix(b"\r").unwrap_or(line);
            start = i + 1;
            if let Some(value) = line.strip_prefix(b"data:") {
                data.extend_from_slice(value);
                data.push(b'\n');
            } else if line.is_empty() && !data.is_empty() {
                if !data.iter().all(u8::is_ascii_whitespace) {
                    let frame: Value = serde_json::from_slice(&data).map_err(|_| INVALID)?;
                    if frame["id"] == *id && frame.get("method").is_none() {
                        return Ok(frame);
                    }
                }
                data.clear();
            }
        }
    }
    if sse {
        return Err(INVALID);
    }
    serde_json::from_slice(&bytes).map_err(|_| INVALID)
}

// Transport-free, read-only reference server. Its requests, tool discovery
// and returned content follow the same JSON-RPC path as remote tools.
fn dates_rpc(msg: &Value) -> Rpc<Value> {
    let result = match msg["method"].as_str() {
        Some("initialize") => {
            json!({"protocolVersion":LEGACY,"capabilities":{"tools":{}},"serverInfo":client_info()})
        }
        Some("notifications/initialized") => return Ok(Value::Null),
        Some("tools/list") => json!({"tools":[{"name":"interval","title":"Date interval",
            "description":"Count elapsed days, weekdays (Mon-Fri) and weekend days from start inclusive to end exclusive. ISO YYYY-MM-DD dates. No public holiday adjustments.",
            "inputSchema":{"type":"object","additionalProperties":false,"required":["start","end"],
                "properties":{"start":{"type":"string","format":"date"},"end":{"type":"string","format":"date"}}}}]}),
        Some("tools/call") if msg["params"]["name"] == "interval" => {
            let a = &msg["params"]["arguments"];
            let (start, end) = (day(&a["start"])?, day(&a["end"])?);
            if end < start {
                return Err("End date precedes start date");
            }
            let days = end - start;
            let weekdays =
                days / 7 * 5 + (start..start + days % 7).filter(|d| d % 7 < 5).count() as u32;
            let data = json!({"start":a["start"],"end":a["end"],"days":days,"weekdays":weekdays,"weekend_days":days-weekdays});
            json!({"structuredContent":data,"content":[{"type":"text","text":data.to_string()}]})
        }
        _ => return Err(INVALID),
    };
    Ok(json!({"jsonrpc":"2.0","id":msg["id"],"result":result}))
}

// google::timestamp counts 0001-01-01 (Monday) as day one.
fn day(date: &Value) -> Rpc<u32> {
    date.as_str()
        .filter(|s| s.len() == 10)
        .and_then(|s| google::timestamp(s, true))
        .map(|seconds| (seconds / 86400 - 1) as u32)
        .ok_or("Enter a valid date in YYYY-MM-DD format")
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn calendar_edges_and_endpoint_policy() {
        assert!(day(&json!("1900-02-29")).is_err());
        assert!(day(&json!("2000-02-29")).is_ok());
        assert_eq!(day(&json!("1970-01-01")).unwrap() % 7, 3);
        for bad in [
            "2026-01-00",
            "2026-11-31",
            "2024-03-04T00:00:00Z",
            "2026-02-29",
            "0000-01-01",
            "2026-０1-1",
        ] {
            assert!(day(&json!(bad)).is_err());
        }
        for url in [
            "http://example.test/mcp",
            "http://localhost.example.test",
            "https://secret:token@example.test",
            "https://example.test/?token=x",
            "file:///tmp/nope",
        ] {
            assert_eq!(
                configured(&json!([{"id":"corp","label":"Corp","url":url}]).to_string()).len(),
                1
            );
        }
    }
}
