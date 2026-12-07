use futures::{Stream, StreamExt};
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    pin::Pin,
    process::Stdio,
    sync::Arc,
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
    sync::{RwLock, Semaphore},
};
use ulemi_core::AppSpec;

pub const IDS: [&str; 8] = [
    "native", "codex", "claude", "agy", "dsh", "qwen", "zcode", "opencode",
];
pub type DeltaStream<'a> = Pin<Box<dyn Stream<Item = Result<String, String>> + Send + 'a>>;

pub trait Inference: Sync {
    fn stream_complete<'a>(&'a self, id: &'a str, prompt: &'a str) -> DeltaStream<'a>;

    fn complete_json<T: serde::de::DeserializeOwned>(
        &self,
        id: &str,
        prompt: &str,
    ) -> impl Future<Output = Result<T, String>> + Send {
        async {
            let mut stream = self.stream_complete(id, prompt);
            let mut output = String::new();
            while let Some(delta) = stream.next().await {
                output.push_str(&delta?);
                if output.len() > 400_000 {
                    return Err("inference output too large".into());
                }
            }
            serde_json::from_value(parse_json(&output)?)
                .map_err(|_| "harness output did not match the requested schema".into())
        }
    }
}

pub fn parse_json(output: &str) -> Result<Value, String> {
    for line in output.split_inclusive('\n').scan(0, |offset, line| {
        let start = *offset;
        *offset += line.len();
        Some((&output[start..], line))
    }) {
        let (tail, line) = line;
        if !line.trim_start().starts_with(['{', '[']) {
            continue;
        }
        let mut parser = serde_json::Deserializer::from_str(tail.trim_start()).into_iter::<Value>();
        if let Some(Ok(value)) = parser.next()
            && (value.is_array() || value.is_object())
        {
            return Ok(value);
        }
    }
    Err("harness returned invalid JSON".into())
}

#[derive(Clone)]
struct Provider {
    name: &'static str,
    url: String,
    key: String,
    model: String,
}
impl Provider {
    fn current() -> Option<Self> {
        let providers = [
            (
                "openlux",
                "OPENLUX_API_KEY",
                "https://api.openlux.ai/v1",
                "gpt-4.1-mini",
            ),
            (
                "openrouter",
                "OPENROUTER_API_KEY",
                "https://openrouter.ai/api/v1",
                "google/gemini-2.5-flash-lite",
            ),
            (
                "gemini",
                "GEMINI_API_KEY",
                "https://generativelanguage.googleapis.com/v1beta",
                "gemini-2.5-flash-lite",
            ),
            (
                "openai",
                "OPENAI_API_KEY",
                "https://api.openai.com/v1",
                "gpt-4.1-mini",
            ),
            (
                "deepseek",
                "DEEPSEEK_API_KEY",
                "https://api.deepseek.com/v1",
                "deepseek-chat",
            ),
            (
                "anthropic",
                "ANTHROPIC_API_KEY",
                "https://api.anthropic.com/v1",
                "claude-haiku-4-5",
            ),
        ];
        let selected = std::env::var("ULEMI_PROVIDER").ok();
        providers
            .into_iter()
            .filter(|(name, _, _, _)| selected.as_deref().is_none_or(|selected| selected == *name))
            .find_map(|(name, variable, url, model)| {
                let key = std::env::var(variable)
                    .ok()
                    .filter(|key| !key.trim().is_empty())?;
                Some(Self {
                    name,
                    key,
                    url: std::env::var(format!("{}_BASE_URL", name.to_uppercase()))
                        .unwrap_or_else(|_| url.into())
                        .trim_end_matches('/')
                        .into(),
                    model: std::env::var("ULEMI_MODEL").unwrap_or_else(|_| model.into()),
                })
            })
    }
}

#[derive(Clone, Serialize)]
pub struct Status {
    pub id: &'static str,
    pub available: bool,
    pub state: &'static str,
    pub ttft_ms: Option<f64>,
    pub total_ms: Option<f64>,
    pub detail: Option<String>,
}

#[derive(Clone)]
pub struct Matrix {
    client: reqwest::Client,
    provider: Option<Provider>,
    permits: Arc<Semaphore>,
    status: Arc<RwLock<Vec<Status>>>,
}

impl Default for Matrix {
    fn default() -> Self {
        Self {
            client: reqwest::Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .pool_idle_timeout(Duration::from_secs(90))
                .http2_keep_alive_interval(Duration::from_secs(15))
                .connect_timeout(Duration::from_secs(6))
                .timeout(Duration::from_secs(65))
                .build()
                .expect("provider HTTP client"),
            provider: Provider::current(),
            permits: Arc::new(Semaphore::new(8)),
            status: Arc::new(RwLock::new(Vec::new())),
        }
    }
}

fn provider_delta(value: &Value) -> Option<&str> {
    value
        .pointer("/choices/0/delta/content")
        .or_else(|| value.pointer("/delta/text"))
        .or_else(|| value.pointer("/candidates/0/content/parts/0/text"))
        .and_then(Value::as_str)
}

impl Matrix {
    fn native<'a>(&'a self, prompt: &'a str) -> DeltaStream<'a> {
        Box::pin(async_stream::try_stream! {
            let provider = self.provider.as_ref().ok_or("native provider is not configured")?;
            let messages = json!([{"role":"user","content":prompt}]);
            let request = match provider.name {
                "gemini" => self.client.post(format!("{}/models/{}:streamGenerateContent",provider.url,provider.model))
                    .query(&[("alt","sse")]).header("x-goog-api-key",&provider.key)
                    .json(&json!({"contents":[{"role":"user","parts":[{"text":prompt}]}],
                        "generationConfig":{"responseMimeType":"application/json","maxOutputTokens":8192}})),
                "anthropic" => self.client.post(format!("{}/messages",provider.url))
                    .header("x-api-key",&provider.key).header("anthropic-version","2023-06-01")
                    .json(&json!({"model":provider.model,"messages":messages,"stream":true,"max_tokens":8192})),
                _ => self.client.post(format!("{}/chat/completions",provider.url))
                    .bearer_auth(&provider.key)
                    .json(&json!({"model":provider.model,"messages":messages,"stream":true,"max_tokens":8192})),
            };
            let mut response = request.send().await.map_err(|error| if error.is_timeout() {"provider deadline expired"} else {"provider connection failed"})?;
            if !response.status().is_success() {
                Err(format!("{} returned HTTP {}", provider.name, response.status().as_u16()))?;
            }
            let mut buffer = Vec::new();
            while let Some(chunk) = response.chunk().await.map_err(|_| "provider stream interrupted")? {
                buffer.extend_from_slice(&chunk);
                if buffer.len() > 512_000 { Err("provider stream frame too large")?; }
                while let Some(end) = buffer.iter().position(|byte| *byte == b'\n') {
                    let line: Vec<_> = buffer.drain(..=end).collect();
                    let line = String::from_utf8_lossy(&line);
                    if let Some(data) = line.trim().strip_prefix("data:").map(str::trim) {
                        if data == "[DONE]" { return; }
                        if let Ok(event) = serde_json::from_str::<Value>(data) {
                            if event.get("error").is_some() { Err("provider reported a stream error")?; }
                            if let Some(delta) = provider_delta(&event).filter(|delta| !delta.is_empty()) { yield delta.to_owned(); }
                        }
                    }
                }
            }
        })
    }

    pub async fn statuses(&self) -> Vec<Status> {
        self.status.read().await.clone()
    }

    pub async fn probe(&self, live: bool, selected: Option<&str>) -> Vec<Status> {
        let results = futures::future::join_all(IDS.into_iter().filter(|id| selected.is_none_or(|selected| selected == *id)).map(|id| async move {
            let mut item = Status { id, available:false, state:"unavailable", ttft_ms:None, total_ms:None, detail:None };
            let ready = if id == "native" {
                self.provider.is_some()
            } else {
                let mut cmd = Command::new(id);
                clean_env(&mut cmd);
                let version = cmd.arg("--version").stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true);
                matches!(tokio::time::timeout(Duration::from_secs(8), version.status()).await, Ok(Ok(status)) if status.success())
            };
            if !ready { return item; }
            item.state = "configured";
            item.available = true;
            item.detail = (id == "native").then(|| self.provider.as_ref().map(|p| p.name.to_owned())).flatten();
            if live {
                let prompt = r#"Make a compact Reading List with two book titles you choose. Return only JSON, with no markdown or tool calls. Use this exact structure: {"mode":"a2ui","title":"Reading List","root":{"id":"books","type":"Checklist","props":{"items":["Ways of Seeing","A Pattern Language"]}}}"#;
                let start = Instant::now();
                let mut stream = self.stream_complete(id,prompt);
                let mut output = String::new();
                let outcome: Result<(),String> = async {
                    while let Some(delta) = stream.next().await {
                        let delta = delta?;
                        item.ttft_ms.get_or_insert(start.elapsed().as_secs_f64()*1000.0);
                        output.push_str(&delta);
                        if output.len() > 400_000 { return Err("probe output too large".into()); }
                    }
                    AppSpec::parse(parse_json(&output)?).map(|_| ()).map_err(|_| "probe schema invalid".into())
                }.await;
                item.total_ms = Some(start.elapsed().as_secs_f64()*1000.0);
                match outcome {
                    Ok(()) => item.state = "live",
                    Err(error) => {
                        item.state = "failed";
                        item.available = false;
                        item.detail = Some(error);
                    }
                }
            }
            item
        })).await;
        *self.status.write().await = results.clone();
        results
    }

    pub async fn observe(&self, id: &str, ttft_ms: Option<f64>, total_ms: f64, valid: bool) {
        if let Some(status) = self
            .status
            .write()
            .await
            .iter_mut()
            .find(|status| status.id == id)
        {
            status.ttft_ms = ttft_ms;
            status.total_ms = Some(total_ms);
            if valid {
                status.state = "live";
                status.available = true;
            }
        }
    }

    fn cli<'a>(&'a self, id: &'a str, prompt: &'a str) -> DeltaStream<'a> {
        Box::pin(async_stream::try_stream! {
            let _permit = self.permits.try_acquire().map_err(|_| "CLI worker pool is busy")?;
            let directory = tempfile::tempdir().map_err(|_| "could not prepare isolated CLI workspace")?;
            let mut command = Command::new(id);
            clean_env(&mut command);
            command.current_dir(directory.path()).stdout(Stdio::piped()).stderr(Stdio::null()).stdin(Stdio::null()).kill_on_drop(true);
            match id {
                "codex" => { command.args(["-c","mcp_servers={}","-c","sandbox_mode=\"read-only\"","-c","model_reasoning_effort=\"low\"","exec","--skip-git-repo-check","--ephemeral","--json",prompt]); }
                "claude" => { command.args(["-p","--effort","low","--model","haiku","--settings","{\"disableAllHooks\":true}","--tools","","--strict-mcp-config","--mcp-config","{\"mcpServers\":{}}","--no-session-persistence","--output-format","stream-json","--verbose","--include-partial-messages",prompt]); }
                "agy" => { command.args(["--mode","plan","--sandbox","--disable-slash-commands","--print-timeout","75s","-p",prompt]); }
                "dsh" => { command.args(["headless",prompt]); }
                "qwen" => { command.args(["--approval-mode","plan","--max-tool-calls","0","-o","stream-json","--include-partial-messages","-p",prompt]); }
                "zcode" => { command.args(["--mode","plan","--no-browser","--disallowed-tools","Bash,Edit,Write,Read,WebFetch","-p",prompt]); }
                "opencode" => {
                    let model = std::env::var("ULEMI_OPENCODE_MODEL").unwrap_or_else(|_| "opencode/deepseek-v4.1-flash-free".into());
                    command.env("OPENCODE_CONFIG_CONTENT", r#"{"permission":{"*":"deny"}}"#)
                        .args(["run","--pure","--model",&model,"--format","json","--",prompt]);
                }
                _ => Err("unknown harness")?,
            }
            #[cfg(unix)]
            command.process_group(0);
            let mut child = command.spawn().map_err(|_| "harness executable could not be started")?;
            #[cfg(unix)]
            let _group = ProcessGroup(child.id());
            let stdout = child.stdout.take().ok_or("harness stdout unavailable")?;
            let mut lines = BufReader::new(stdout).lines();
            let deadline = tokio::time::Instant::now() + Duration::from_secs(80);
            let mut partial = false;
            let mut output = String::new();
            while let Some(line) = tokio::time::timeout_at(deadline, lines.next_line()).await.map_err(|_| "harness deadline expired")?.map_err(|_| "harness output interrupted")? {
                if id == "claude"
                    && let Ok(event) = serde_json::from_str::<Value>(&line)
                    && event["subtype"] == "api_retry"
                    && let Some(status @ (401 | 403)) = event["error_status"].as_u64()
                {
                    Err(format!("Claude upstream returned HTTP {status}"))?;
                }
                if let Some(delta) = cli_delta(id, &line, partial) {
                    partial = true;
                    output.push_str(&delta);
                    if output.len() > 400_000 { Err("harness output exceeded size limit")?; }
                    yield delta;
                    if matches!(id,"codex"|"agy"|"dsh"|"zcode")
                        && let Ok(json) = parse_json(&output)
                        && (json.is_array() || json.get("mode").is_some() || json.get("answer").is_some())
                    { return; }
                }
            }
            let status = tokio::time::timeout_at(deadline, child.wait()).await.map_err(|_| "harness deadline expired")?.map_err(|_| "harness wait failed")?;
            if !status.success() { Err(format!("harness exited with status {}", status.code().map_or_else(|| "signal".into(), |code| code.to_string())))?; }
        })
    }
}

fn cli_delta(id: &str, line: &str, partial: bool) -> Option<String> {
    if matches!(id, "agy" | "dsh" | "zcode") {
        return Some(format!("{line}\n"));
    }
    let event: Value = serde_json::from_str(line).ok()?;
    let kind = event["type"].as_str()?;
    let text = match (id, kind) {
        ("codex", "item.completed") if event["item"]["type"] == "agent_message" => {
            event["item"]["text"].as_str()
        }
        ("claude" | "qwen", "stream_event") if event["event"]["delta"]["type"] == "text_delta" => {
            event["event"]["delta"]["text"].as_str()
        }
        ("claude" | "qwen", "assistant") if !partial => event["message"]["content"]
            .as_array()?
            .iter()
            .find_map(|item| item["text"].as_str()),
        ("claude" | "qwen", "result") if !partial => event["result"].as_str(),
        ("opencode", "text") => event["part"]["text"].as_str(),
        _ => None,
    };
    text.filter(|text| !text.is_empty()).map(str::to_owned)
}

fn clean_env(command: &mut Command) {
    command.env_clear();
    for key in [
        "HOME",
        "PATH",
        "USER",
        "LOGNAME",
        "SHELL",
        "LANG",
        "LC_ALL",
        "TMPDIR",
        "TERM",
        "XDG_DATA_HOME",
        "XDG_CONFIG_HOME",
        "DSH_HOME",
        "CODEX_HOME",
        "CLAUDE_CONFIG_DIR",
    ] {
        if let Some(value) = std::env::var_os(key) {
            command.env(key, value);
        }
    }
    for key in ["HTTPS_PROXY", "HTTP_PROXY", "ALL_PROXY"] {
        if let Ok(value) = std::env::var(key)
            && reqwest::Url::parse(&value)
                .is_ok_and(|proxy| proxy.username().is_empty() && proxy.password().is_none())
        {
            command.env(key, value);
        }
    }
    if let Some(value) = std::env::var_os("NO_PROXY") {
        command.env("NO_PROXY", value);
    }
    command.env("NO_COLOR", "1");
}

impl Inference for Matrix {
    fn stream_complete<'a>(&'a self, id: &'a str, prompt: &'a str) -> DeltaStream<'a> {
        if id == "native" {
            self.native(prompt)
        } else {
            self.cli(id, prompt)
        }
    }
}

#[cfg(unix)]
struct ProcessGroup(Option<u32>);

#[cfg(unix)]
impl Drop for ProcessGroup {
    fn drop(&mut self) {
        if let Some(id) = self.0.and_then(|id| i32::try_from(id).ok()) {
            let _ = nix::sys::signal::killpg(
                nix::unistd::Pid::from_raw(id),
                nix::sys::signal::Signal::SIGKILL,
            );
        }
    }
}
