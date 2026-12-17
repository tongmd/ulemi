//! Opt-in MCP tools. Only the operator can supply an endpoint. A connection
//! stores a checked catalog and optional workspace-encrypted user token. No HTTP sessions are saved.
use super::*;
use reqwest::{Client, Url};
use sha2::{Digest, Sha256};
use std::sync::LazyLock;

const FEISHU: &str = "https://mcp.feishu.cn/mcp";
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

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Server {
    id: String,
    label: String,
    url: String,
    token_env: Option<String>,
    protocol: Option<String>,
    tools: Option<Vec<String>>,
    #[serde(default)]
    user_token: bool,
    // Only the operator can vouch for a read-only operation. An arbitrary
    // server's annotations are insufficient to establish a reusable grant.
    #[serde(default)]
    read_only_tools: Vec<String>,
}

fn configured(raw: &str) -> Vec<Server> {
    let mut servers = vec![Server {
        id: "dates".into(),
        label: "Ulemi Dates".into(),
        url: String::new(),
        token_env: None,
        protocol: None,
        tools: None,
        user_token: false,
        read_only_tools: vec!["interval".into()],
    }];
    let Ok(entries) = serde_json::from_str::<Vec<Server>>(raw) else {
        return servers;
    };
    for s in entries {
        let Ok(url) = Url::parse(&s.url) else {
            continue;
        };
        let local = matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"));
        if servers.len() >= 13
            || s.user_token && (s.token_env.is_some() || url.scheme() != "https")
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

fn installed(guest: bool) -> Vec<Server> {
    let raw = std::env::var("ULEMI_MCP_SERVERS").unwrap_or_default();
    let mut list = configured(&raw);
    if guest {
        list.retain(|s| s.user_token || s.url.is_empty());
    }
    if std::env::var_os("ULEMI_PUBLIC_ORIGIN").is_some() {
        for (id, label, url, readers) in [
            (
                "github",
                "GitHub",
                "https://api.githubcopilot.com/mcp/readonly",
                vec![
                    "search_repositories",
                    "list_issues",
                    "get_me",
                    "get_file_contents",
                    "list_pull_requests",
                    "search_issues",
                    "list_commits",
                    "get_commit",
                ],
            ),
            (
                "linear",
                "Linear",
                "https://mcp.linear.app/mcp/readonly",
                vec![
                    "get_issue",
                    "list_issues",
                    "get_project",
                    "list_projects",
                    "list_teams",
                    "list_users",
                    "get_team",
                    "list_comments",
                ],
            ),
            (
                "feishu",
                "Feishu",
                FEISHU,
                vec!["fetch-doc", "get-comments", "search-user"],
            ),
            (
                "notion",
                "Notion",
                "https://mcp.notion.com/mcp",
                vec![
                    "notion-search",
                    "notion-fetch",
                    "notion-get-teams",
                    "notion-get-users",
                    "notion-get-comments",
                ],
            ),
        ] {
            if !list.iter().any(|s| s.id == id) {
                let allowed = readers.into_iter().map(String::from).collect::<Vec<_>>();
                list.push(Server {
                    id: id.into(),
                    label: label.into(),
                    url: url.into(),
                    user_token: true,
                    read_only_tools: allowed.clone(),
                    tools: Some(allowed),
                    token_env: None,
                    protocol: None,
                });
            }
        }
    }
    list
}

pub(super) fn key(id: &str) -> String {
    format!("mcp/{ACCOUNT}/{id}")
}

fn servers(state: &State) -> &'static [Server] {
    static LOCAL: LazyLock<Vec<Server>> = LazyLock::new(|| installed(true));
    static HOST: LazyLock<Vec<Server>> = LazyLock::new(|| installed(false));
    if state.guest { &LOCAL } else { &HOST }
}

impl Server {
    fn key(&self) -> String {
        key(&self.id)
    }
    fn current<'a>(&self, db: &'a ulemi_store::StoreSnapshot) -> Option<&'a Value> {
        db.get(Table::Preferences, &self.key())
            .filter(|v| v["server"] == self.signature())
    }
    fn signature(&self) -> String {
        let mut digest = Sha256::new();
        digest.update(serde_json::to_vec(self).unwrap());
        if let Some(env) = &self.token_env {
            digest.update(std::env::var(env).unwrap_or_default());
        }
        auth::hex(&digest.finalize())
    }

    fn token(&self, state: &State, row: Option<&Value>) -> Rpc<Option<String>> {
        if !self.user_token {
            return Ok(None);
        }
        let row = row.ok_or(STALE)?;
        let purpose = format!("{}/{}", self.key(), revision(Some(row)));
        let value = state
            .providers
            .unprotect(&purpose, &row["credential"])
            .map_err(|_| STALE)?;
        Ok(Some(value.as_str().ok_or(STALE)?.to_owned()))
    }
}

fn revision(row: Option<&Value>) -> &str {
    row.and_then(|v| v["revision"].as_str()).unwrap_or("")
}

pub(super) fn revisions(state: &State, db: &ulemi_store::StoreSnapshot) -> HashMap<String, String> {
    servers(state)
        .iter()
        .filter_map(|s| {
            let row = s.current(db).filter(|r| r["enabled"] == true)?;
            Some((s.id.clone(), revision(Some(row)).to_owned()))
        })
        .collect()
}

pub(super) fn statuses(state: &State) -> std::collections::BTreeMap<String, &'static str> {
    let db = state.store.snapshot();
    servers(state)
        .iter()
        .filter(|s| !s.url.is_empty())
        .map(|s| {
            let on = s.current(&db).is_some_and(|r| r["enabled"] == true);
            (
                format!("mcp:{}", s.id),
                if on { "connected" } else { "disconnected" },
            )
        })
        .collect()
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
            "revision":revision(row),"tools":tools,"user_token":s.user_token,
            "last_used":row.filter(|_|enabled).and_then(|_|db.get(Table::Activity, &s.key())).and_then(Value::as_u64),
            "permissions":grants::list(&db,"mcp",&s.id,revision(row))})
        })
        .collect();
    Json(json!(rows))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Selection {
    enabled: bool,
    expected: String,
    token: Option<String>,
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
    if input.token.is_some() && (!s.user_token || !input.enabled) {
        return Err(Fault::bad("Unexpected credential"));
    }
    let rev = new_id();
    let mut record =
        json!({"revision":rev,"server":s.signature(),"enabled":input.enabled,"tools":[]});
    if input.enabled {
        let token = if let Some(token) = input.token {
            Some(token)
        } else if s.user_token {
            s.token(&state, s.current(&state.store.snapshot()))
                .map_err(Fault::bad)?
        } else {
            None
        };
        if let Some(token) = &token {
            if !(1..=8192).contains(&token.len())
                || !token
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-._~+/=".contains(&b))
            {
                return Err(Fault::bad("Invalid MCP credential"));
            }
            record["credential"] = state
                .providers
                .protect(&format!("{}/{rev}", s.key()), &json!(token))?;
        }
        record["tools"] = run(s, None, token).await.map_err(Fault::bad)?;
    }
    state
        .store
        .write_pruning(
            Mutation {
                guards: vec![Guard::Expected(Table::Preferences, s.key(), old)],
                changes: vec![
                    Change(Table::Preferences, s.key(), Some(record)),
                    Change(Table::Activity, s.key(), None),
                ],
                ..Mutation::default()
            },
            vec![grants::prune("mcp", &s.id)],
        )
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

// The server-owned job carries the exact validated arguments. A revision
// rotates every time the user reconnects, refreshes the catalog or disconnects.
pub(super) fn proposal(
    state: &State,
    name: &str,
    args: &Value,
    en: bool,
    planned: &HashMap<String, String>,
) -> Api<Value> {
    let (s, t, rev) = resolve(state, name, args).map_err(Fault::bad)?;
    if planned.get(&s.id) != Some(&rev) {
        return Err(Fault::bad(STALE));
    }
    let scope = s.scope(&t, args, en);
    let offer = json!({"intent":"confirm_tool","name":name,"title":t["title"],"server_id":s.id,"args":args,"account":s.label});
    Ok(grants::offer(state, offer, "mcp", &s.id, &rev, scope))
}

impl Server {
    fn scope(&self, tool: &Value, args: &Value, en: bool) -> Option<(String, String)> {
        if !self
            .read_only_tools
            .iter()
            .any(|t| tool["tool"] == t.as_str())
            || tool["destructive"] == true
        {
            return None;
        }
        let t = tool["title"].as_str()?;
        let label = if en { "Read only" } else { "只读" };
        let mut targets = serde_json::Map::new();
        for (k, v) in args.as_object()? {
            let lower = k.to_ascii_lowercase();
            if lower.ends_with("id")
                || matches!(
                    lower.as_str(),
                    "repo" | "owner" | "team" | "project" | "workspace" | "url"
                )
            {
                let text = v
                    .as_str()
                    .filter(|s| !s.is_empty() && s.len() <= 180 && !s.contains(char::is_control))?;
                targets.insert(k.clone(), json!(text));
            }
        }
        let dest = if targets.is_empty() {
            self.label.clone()
        } else {
            targets
                .values()
                .filter_map(|v| v.as_str())
                .collect::<Vec<_>>()
                .join(" / ")
        };
        Some((
            Value::Object(targets).to_string(),
            format!("{label} {t} ({dest})"),
        ))
    }
}

struct Call<'a> {
    state: &'a State,
    approval: &'a Value,
    tool: Value,
    args: &'a Value,
    revision: &'a str,
}

pub(super) async fn execute(
    state: &State,
    name: &str,
    args: &Value,
    approval: &Value,
) -> Result<Value, String> {
    let (s, tool, revision) = resolve(state, name, args)?;
    if approval["connection_revision"] != revision {
        return Err(STALE.into());
    }
    let token = {
        let db = state.store.snapshot();
        let current = s
            .current(&db)
            .filter(|r| r["revision"] == revision)
            .ok_or(STALE)?;
        s.token(state, Some(current))?
    };
    let result = run(
        s,
        Some(Call {
            state,
            approval,
            tool,
            args,
            revision: &revision,
        }),
        token,
    )
    .await
    .map_err(String::from)?;
    connections::mark_used(state, s.key(), &revision);
    Ok(result)
}

// A fresh session for every discovery or approved call. Validate the catalog
// again before use. A changed description or schema needs a new opt-in.
async fn run(server: &Server, call: Option<Call<'_>>, user_token: Option<String>) -> Rpc<Value> {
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
        .transpose()?
        .or(user_token);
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
                tools.push(json!({"destructive":t["annotations"]["destructiveHint"]==true,"fingerprint":auth::hex(&Sha256::digest(t.to_string())),"name":name,"tool":raw,"title":clip(title,120),"description":clip(description,640),"inputSchema":schema}));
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
        let authorized = || {
            revision(self.server.current(&call.state.store.snapshot())) == call.revision
                && grants::valid(
                    call.state,
                    call.approval,
                    call.approval["automatic"] == true,
                )
        };
        if !tools.contains(&call.tool) || !authorized() {
            return Err(STALE);
        }
        let data = self
            .rpc(
                "tools/call",
                json!({"name":call.tool["tool"],"arguments":call.args}),
            )
            .await?;
        // Do not persist a late private response from a revoked reader.
        if call.approval["can_remember"] == true && !authorized() {
            return Err(STALE);
        }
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
            req = if self.server.url == FEISHU && self.server.user_token {
                req.header("X-Lark-MCP-UAT", token).header(
                    "X-Lark-MCP-Allowed-Tools",
                    self.server.read_only_tools.join(","),
                )
            } else {
                req.bearer_auth(token)
            };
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

pub(super) fn summary(data: &Value) -> String {
    fn item(row: &Value) -> Option<String> {
        [
            "full_name",
            "title",
            "name",
            "summary",
            "text",
            "description",
            "message",
            "login",
        ]
        .iter()
        .filter_map(|k| row[k].as_str().map(str::trim))
        .find(|s| !s.is_empty())
        .map(|s| clip(s, 300).to_owned())
    }
    if let Some(raw) = data["text"].as_str() {
        if let Ok(parsed) = serde_json::from_str::<Value>(raw)
            && parsed.is_object()
        {
            return summary(&parsed);
        }
        return raw.into();
    }
    if let Some(rows) = [
        "items", "results", "issues", "projects", "teams", "users", "data",
    ]
    .iter()
    .find_map(|k| data[k].as_array())
    {
        let lines = rows
            .iter()
            .filter_map(item)
            .take(10)
            .map(|s| format!("- {s}"))
            .collect::<Vec<_>>();
        if !lines.is_empty() {
            return lines.join("\n");
        }
    }
    item(data).unwrap_or_else(|| data.to_string())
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
