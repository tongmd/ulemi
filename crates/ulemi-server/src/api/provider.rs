//! Each workspace snapshots its model for a whole turn, even across settings changes.
use super::*;
use aes_gcm::{Aes256Gcm, KeyInit, Nonce, aead::Aead};
use arc_swap::ArcSwap;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use std::{path::PathBuf, sync::LazyLock};

struct Budget {
    daily: u64,
    global: u64,
    input: usize,
    output: usize,
    slots: Semaphore,
}

static BUDGET: LazyLock<Budget> = LazyLock::new(|| {
    let setting = |name, default| match std::env::var(name) {
        Ok(value) => value.trim().parse::<usize>().unwrap_or(0),
        Err(std::env::VarError::NotPresent) => default,
        Err(_) => 0,
    };
    Budget {
        daily: setting("ULEMI_GUEST_DAILY_REQUESTS", 30) as u64,
        global: setting("ULEMI_GUEST_GLOBAL_DAILY_REQUESTS", 300) as u64,
        input: setting("ULEMI_GUEST_MAX_INPUT_BYTES", 65_536),
        output: setting("ULEMI_GUEST_MAX_OUTPUT_TOKENS", 4096),
        slots: Semaphore::new(setting("ULEMI_GUEST_CONCURRENCY", 4).min(Semaphore::MAX_PERMITS)),
    }
});

// Only the hosted guest model has this capability. Its counters live in the
// account database, outside workspace settings and provider revisions.
#[derive(Clone)]
pub(super) struct GuestLimits {
    ledger: Store,
    account: String,
}

impl GuestLimits {
    pub(super) fn new(ledger: Store, id: String) -> Self {
        Self {
            ledger,
            account: format!("quota/guest/{id}"),
        }
    }

    pub(super) async fn prepare(
        &self,
        path: &str,
        request: &Value,
    ) -> Api<(Vec<u8>, tokio::sync::SemaphorePermit<'static>)> {
        let permit = BUDGET.slots.try_acquire().map_err(|_| {
            Fault(
                StatusCode::TOO_MANY_REQUESTS,
                "Default model busy. Try again shortly.".into(),
            )
        })?;
        let mut request = request.clone();
        // Executable UI and its tests need a longer answer than regular chat.
        // An explicit operator limit takes precedence for every request.
        let json_mode = request["response_format"]["type"] == "json_object"
            || request["text"]["format"]["type"] == "json_object";
        let cap = if json_mode && std::env::var_os("ULEMI_GUEST_MAX_OUTPUT_TOKENS").is_none() {
            8192
        } else {
            BUDGET.output
        };
        match path {
            "responses" => {
                request["max_output_tokens"] = json!(cap);
                if request["tools"]
                    .as_array()
                    .is_some_and(|tools| tools.iter().any(|tool| tool["type"] == "web_search"))
                {
                    request["max_tool_calls"] = json!(1);
                }
            }
            "chat/completions" => request["max_completion_tokens"] = json!(cap),
            _ => return Err(config_error()),
        }
        let body = serde_json::to_vec(&request).map_err(|_| config_error())?;
        if body.len() > BUDGET.input {
            return Err(Fault(
                StatusCode::PAYLOAD_TOO_LARGE,
                "Default model context too large. Shorten the request or use your own model."
                    .into(),
            ));
        }
        self.charge().await?;
        Ok((body, permit))
    }

    // Commit both counters before dispatch. A failed or cancelled upstream
    // request can still incur cost, so it is never refunded on client errors.
    async fn charge(&self) -> Api<()> {
        loop {
            let today = (now() / 86_400_000) as u64;
            let mut debit = Mutation::default();
            {
                let db = self.ledger.snapshot();
                for (key, limit) in [
                    (self.account.as_str(), BUDGET.daily),
                    ("quota/all", BUDGET.global),
                ] {
                    let previous = db.get(Table::Accounts, key);
                    let mut used = 0;
                    if let Some(value) = previous {
                        let day = value["day"].as_u64().ok_or(Error::Storage)?;
                        if day > today {
                            return Err(Error::Storage.into());
                        }
                        if day == today {
                            used = value["count"].as_u64().ok_or(Error::Storage)?;
                        }
                    }
                    if used >= limit || BUDGET.output == 0 {
                        return Err(Fault(StatusCode::TOO_MANY_REQUESTS,
                            "Daily default model limit reached. Try tomorrow (UTC) or use your own model.".into()));
                    }
                    debit.guards.push(Guard::Expected(
                        Table::Accounts,
                        key.into(),
                        previous.cloned(),
                    ));
                    debit.changes.push(Change(
                        Table::Accounts,
                        key.into(),
                        Some(json!({"day":today,"count":used+1})),
                    ));
                }
            }
            match self.ledger.write(debit).await {
                Err(Error::Conflict) => continue,
                result => return result.map(|_| ()).map_err(Fault::from),
            }
        }
    }
}

pub(super) struct Providers {
    default: Arc<Model>,
    pub(super) live: ArcSwap<Model>,
    writer: Mutex<()>,
    secret: Option<PathBuf>,
}

#[derive(Clone, Copy, PartialEq, serde::Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub(super) enum Protocol {
    Auto,
    Responses,
    Chat,
}

#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Selection {
    revision: String,
    custom: bool,
    protocol: Option<Protocol>,
    #[serde(default)]
    endpoint: String,
    #[serde(default)]
    model: String,
    #[serde(default)]
    key: String,
}

struct PublicDns;
impl Resolve for PublicDns {
    fn resolve(&self, name: Name) -> Resolving {
        Box::pin(async move {
            let addresses: Vec<_> = tokio::net::lookup_host((name.as_str(), 443))
                .await?
                .collect();
            if addresses.is_empty() || addresses.iter().any(|a| !ulemi_tools::public(a.ip())) {
                return Err("Expected public HTTPS service".into());
            }
            Ok(Box::new(addresses.into_iter()) as Addrs)
        })
    }
}

fn config_error() -> Fault {
    Fault(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Model settings unavailable".into(),
    )
}

impl Selection {
    fn build(&self) -> Api<Model> {
        let invalid = || Fault::bad("Expected an HTTPS API base, model and API key");
        let url = reqwest::Url::parse(&self.endpoint).map_err(|_| invalid())?;
        if url.scheme() != "https"
            || url.port().is_some()
            || !url.username().is_empty()
            || url.password().is_some()
            || url.query().is_some()
            || url.fragment().is_some()
            || url.domain().is_none_or(|host| {
                !host.contains('.') || host.ends_with(".local") || host.ends_with(".localhost")
            })
            || self.endpoint.len() > 512
            || !(1..=160).contains(&self.model.len())
            || !self.model.bytes().all(|c| c.is_ascii_graphic())
            || !(1..=4096).contains(&self.key.len())
            || !self.key.bytes().all(|c| c.is_ascii_graphic())
        {
            return Err(invalid());
        }
        let protocol = self
            .protocol
            .filter(|p| *p != Protocol::Auto)
            .ok_or_else(invalid)?;
        let http = reqwest::Client::builder()
            .https_only(true)
            .no_proxy()
            .dns_resolver(Arc::new(PublicDns))
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(10))
            .timeout(Duration::from_secs(115))
            .build()
            .map_err(|_| config_error())?;
        Ok(Model {
            http,
            protocol,
            usage: None,
            endpoint: url.as_str().trim_end_matches('/').to_owned(),
            key: self.key.clone(),
            name: self.model.clone(),
            revision: self.revision.clone(),
        })
    }
}

const STORAGE: &str = "provider/local";
impl Providers {
    pub(super) fn new() -> Self {
        Self::with_default(Arc::new(Model::new()))
    }

    pub(super) fn with_default(default: Arc<Model>) -> Self {
        Self {
            live: ArcSwap::new(default.clone()),
            default,
            writer: Mutex::new(()),
            secret: None,
        }
    }

    fn cipher(&self, create: bool) -> Api<Aes256Gcm> {
        use std::io::Write;
        let path = self.secret.as_ref().ok_or_else(config_error)?;
        if create && !path.exists() {
            let mut key = [0u8; 32];
            getrandom::fill(&mut key).map_err(|_| config_error())?;
            let mut file = tempfile::NamedTempFile::new_in(path.parent().ok_or_else(config_error)?)
                .map_err(|_| config_error())?;
            file.write_all(&key)
                .and_then(|_| file.as_file().sync_all())
                .map_err(|_| config_error())?;
            if let Err(err) = file.persist_noclobber(path)
                && err.error.kind() != std::io::ErrorKind::AlreadyExists
            {
                return Err(config_error());
            }
        }
        let bytes = std::fs::read(path).map_err(|_| config_error())?;
        Aes256Gcm::new_from_slice(&bytes).map_err(|_| config_error())
    }

    // Bind encrypted service tokens to a purpose, service and connection ID.
    // Each workspace already has its own independently generated key.
    pub(super) fn protect(&self, purpose: &str, data: &Value) -> Api<Value> {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce).map_err(|_| config_error())?;
        let bytes = serde_json::to_vec(data).map_err(|_| config_error())?;
        let data = self
            .cipher(true)?
            .encrypt(
                &Nonce::from(nonce),
                aes_gcm::aead::Payload {
                    msg: &bytes,
                    aad: purpose.as_bytes(),
                },
            )
            .map_err(|_| config_error())?;
        Ok(json!({"value":STANDARD.encode(data),"nonce":nonce}))
    }

    pub(super) fn unprotect(&self, purpose: &str, stored: &Value) -> Api<Value> {
        let nonce: [u8; 12] =
            serde_json::from_value(stored["nonce"].clone()).map_err(|_| config_error())?;
        let blob = STANDARD
            .decode(stored["value"].as_str().ok_or_else(config_error)?)
            .map_err(|_| config_error())?;
        let bytes = self
            .cipher(false)?
            .decrypt(
                &Nonce::from(nonce),
                aes_gcm::aead::Payload {
                    msg: &blob,
                    aad: purpose.as_bytes(),
                },
            )
            .map_err(|_| config_error())?;
        serde_json::from_slice(&bytes).map_err(|_| config_error())
    }

    fn seal(&self, selection: &Selection) -> Api<Value> {
        let mut nonce = [0; 12];
        getrandom::fill(&mut nonce).map_err(|_| config_error())?;
        let bytes = serde_json::to_vec(selection).map_err(|_| config_error())?;
        let data = self
            .cipher(true)?
            .encrypt(&Nonce::from(nonce), bytes.as_ref())
            .map_err(|_| config_error())?;
        Ok(json!({"value":STANDARD.encode(data),"nonce":nonce}))
    }

    fn load(&self, stored: &Value) -> Api<Model> {
        if let Some(id) = stored["default"].as_str() {
            return Ok(Model {
                revision: id.to_owned(),
                ..(*self.default).clone()
            });
        }
        let nonce: [u8; 12] =
            serde_json::from_value(stored["nonce"].clone()).map_err(|_| config_error())?;
        let blob = STANDARD
            .decode(stored["value"].as_str().ok_or_else(config_error)?)
            .map_err(|_| config_error())?;
        let bytes = self
            .cipher(false)?
            .decrypt(&Nonce::from(nonce), blob.as_ref())
            .map_err(|_| config_error())?;
        serde_json::from_slice::<Selection>(&bytes)
            .map_err(|_| config_error())?
            .build()
    }
}

#[derive(Clone)]
pub(super) struct Workspace(pub(super) State);
impl axum::extract::FromRef<Workspace> for State {
    fn from_ref(workspace: &Workspace) -> Self {
        workspace.0.active()
    }
}
impl State {
    pub fn provider_storage(mut self, path: PathBuf) -> Result<Self, &'static str> {
        let providers = Arc::get_mut(&mut self.providers).ok_or("Workspace already started")?;
        let memory_path = path.with_extension("agent").join("MEMORY.md");
        // Provisioning is local to this workspace. No model or HTTP request can change the destination.
        let config = path.with_extension("publisher.json");
        if config.try_exists().map_err(|_| "Publisher unavailable")? {
            let site: publisher::Publisher = serde_json::from_slice(
                &std::fs::read(config).map_err(|_| "Could not read publisher")?,
            )
            .map_err(|_| "Invalid publisher")?;
            if !site.valid() {
                return Err("Invalid publisher");
            }
            self.publisher = Some(Arc::new(site));
        }
        providers.secret = Some(path);
        if let Some(saved) = self.store.snapshot().get(Table::Preferences, STORAGE) {
            let model = providers
                .load(saved)
                .map_err(|_| "Could not open model settings")?;
            providers.live.store(Arc::new(model));
        }
        self.memory_file = Some(Arc::new(
            memory::MemoryFile::open(&self.store, memory_path)
                .map_err(|_| "Could not open workspace MEMORY.md")?,
        ));
        Ok(self)
    }

    pub(super) fn active(&self) -> Self {
        Self {
            model: self.providers.live.load_full(),
            ..self.clone()
        }
    }
}

fn info(state: &State) -> Json<Value> {
    let model = state.providers.live.load();
    let custom = model.protocol != Protocol::Auto;
    Json(
        json!({"revision":model.revision,"model":model.name,"protocol":model.protocol,"custom":custom,
        "default_model":state.providers.default.name, "endpoint": if custom {&model.endpoint} else {""}}),
    )
}
pub(super) async fn read(Extract(state): Extract<State>) -> Json<Value> {
    info(&state)
}
pub(super) async fn set(
    Extract(state): Extract<State>,
    Json(mut selection): Json<Selection>,
) -> Api<Json<Value>> {
    let providers = &state.providers;
    let _guard = providers
        .writer
        .try_lock()
        .map_err(|_| Fault::from(Error::Conflict))?;
    if providers.live.load().revision != selection.revision {
        return Err(Error::Conflict.into());
    }
    selection.revision = new_id();
    let (model, saved) = if selection.custom {
        let model = selection.build()?;
        // Probe the requested protocol with no account or conversation data.
        let tools = [
            json!({"type":"function","function":{"name":"ping","description":"Check the connection","parameters":{"type":"object","properties":{}}}}),
        ];
        let mut input = vec![json!({"role":"user","content":"Call ping or reply OK."})];
        tokio::time::timeout(Duration::from_secs(20), model.respond(&mut input, &tools))
            .await
            .map_err(|_| {
                Fault(
                    StatusCode::GATEWAY_TIMEOUT,
                    "Model service timed out".into(),
                )
            })??;
        (model, providers.seal(&selection)?)
    } else {
        (
            Model {
                revision: selection.revision.clone(),
                ..(*providers.default).clone()
            },
            json!({"default":selection.revision}),
        )
    };
    state
        .store
        .write(Mutation {
            changes: vec![Change(Table::Preferences, STORAGE.into(), Some(saved))],
            ..Mutation::default()
        })
        .await?;
    providers.live.store(Arc::new(model));
    Ok(info(&state))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn hosted_guest_requests_are_bounded_across_restarts() {
        // Real HTTP and redb, with isolated credentials, limits and processes.
        let Ok(phase) = std::env::var("ULEMI_QUOTA_FIXTURE") else {
            let dir = tempfile::tempdir().unwrap();
            let socket = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}", socket.local_addr().unwrap());
            let echo = Router::new().fallback(post(|body: Json<Value>| async move { body }));
            let server = tokio::spawn(async move { axum::serve(socket, echo).await.unwrap() });
            for phase in ["run", "restart"] {
                let status = tokio::process::Command::new(std::env::current_exe().unwrap())
                    .args([
                        "--exact",
                        "api::provider::tests::hosted_guest_requests_are_bounded_across_restarts",
                    ])
                    .env_clear()
                    .current_dir(dir.path())
                    .env("ULEMI_QUOTA_FIXTURE", phase)
                    .env("OPENAI_BASE_URL", &url)
                    .env("OPENAI_API_KEY", "fixture")
                    .env("ULEMI_GUEST_DAILY_REQUESTS", "2")
                    .env("ULEMI_GUEST_GLOBAL_DAILY_REQUESTS", "4")
                    .env("ULEMI_GUEST_CONCURRENCY", "2")
                    .env("ULEMI_GUEST_MAX_INPUT_BYTES", "512")
                    .env("ULEMI_GUEST_MAX_OUTPUT_TOKENS", "64")
                    .status()
                    .await
                    .unwrap();
                assert!(status.success());
            }
            server.abort();
            return;
        };
        let _ = rustls_rustcrypto::provider().install_default();
        let accounts = Store::open("accounts.redb", 64).unwrap();
        let guest = |id: &str| {
            State::guest(
                Store::open(format!("{id}.redb"), 16).unwrap(),
                GuestLimits::new(accounts.clone(), id.to_owned()),
            )
            .provider_storage(format!("{id}.key").into())
            .unwrap()
            .active()
        };
        let a = guest("a");
        let body = json!({"input":"test"});
        let big = json!({"input":"x".repeat(512)});
        let limited = StatusCode::TOO_MANY_REQUESTS;
        if phase == "restart" {
            for (key, count) in [("guest/a", 2), ("guest/b", 2), ("all", 4)] {
                let db = accounts.snapshot();
                assert_eq!(
                    db.get(Table::Accounts, &format!("quota/{key}")).unwrap()["count"],
                    count
                );
            }
            for state in [a, guest("fresh")] {
                assert_eq!(
                    state.model.request("responses", &body).await.unwrap_err().0,
                    limited
                );
            }
            assert_eq!(Model::new().request("responses", &big).await.unwrap(), big);
            return;
        }
        assert_eq!(
            a.model.request("responses", &big).await.unwrap_err().0,
            StatusCode::PAYLOAD_TOO_LARGE
        );
        let search = json!({"tools":[{"type":"web_search"}]});
        let sent = a.model.request("responses", &search).await.unwrap();
        assert_eq!(sent["max_output_tokens"], 64);
        assert_eq!(sent["max_tool_calls"], 1);

        // Two contenders for the last personal credit. Only one reaches the server.
        let send = || a.model.request("chat/completions", &body);
        let (left, right) = tokio::join!(send(), send());
        let (ok, err) = if left.is_ok() {
            (left, right)
        } else {
            (right, left)
        };
        assert_eq!(ok.unwrap()["max_completion_tokens"], 64);
        assert_eq!(err.unwrap_err().0, limited);

        let selection: Selection = serde_json::from_value(json!({
            "revision":"custom","custom":true,"model":"test","endpoint":"https://example.org",
            "protocol":"chat","key":"fixture"
        }))
        .unwrap();
        let mut custom = selection.build().unwrap();
        custom.http = a.model.http.clone();
        custom.endpoint = a.model.endpoint.clone();
        a.providers.live.store(Arc::new(custom));
        assert_eq!(
            a.active().model.request("responses", &big).await.unwrap(),
            big
        );
        let reset = serde_json::from_value(json!({"custom":false,"revision":"custom"})).unwrap();
        let _ = set(Extract(a.active()), Json(reset)).await.unwrap();
        assert_eq!(
            a.active()
                .model
                .request("responses", &body)
                .await
                .unwrap_err()
                .0,
            limited
        );

        let b = guest("b");
        let send = || b.model.request("responses", &body);
        let (first, second, busy) = tokio::join!(biased; send(),send(),send());
        assert!(first.is_ok() && second.is_ok());
        assert!(busy.unwrap_err().1.contains("busy"));
        assert_eq!(
            guest("c")
                .model
                .request("responses", &body)
                .await
                .unwrap_err()
                .0,
            limited
        );
    }

    #[test]
    fn credentials_are_authenticated_and_never_part_of_the_default() {
        let dir = tempfile::tempdir().unwrap();
        let mut providers = Providers::new();
        providers.secret = Some(dir.path().join("test.key"));
        let mut selection = Selection {
            revision: new_id(),
            custom: true,
            endpoint: "https://example.com/v1".into(),
            model: "chosen".into(),
            protocol: Some(Protocol::Chat),
            key: "fixture-secret".into(),
        };
        let mut saved = providers.seal(&selection).unwrap();
        assert!(!saved.to_string().contains(&selection.key));
        let loaded = providers.load(&saved).unwrap();
        assert!(loaded.key == selection.key && loaded.name == selection.model);
        saved["nonce"][0] = json!(saved["nonce"][0].as_u64().unwrap() ^ 1);
        assert!(providers.load(&saved).is_err());
        for endpoint in [
            "http://example.org",
            "https://user@example.org",
            "https://127.0.0.1",
            "https://[::1]",
            "https://example.org:8000",
            "https://example.org/?token=x",
        ] {
            selection.endpoint = endpoint.to_owned();
            assert!(selection.build().is_err());
        }
        assert!(providers.live.load().protocol == Protocol::Auto);
    }
}
