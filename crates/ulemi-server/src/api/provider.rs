//! The server hosts one private workspace. Each request keeps the same model
//! and connection pool for its entire turn, even if settings change meanwhile.
use super::*;
use aes_gcm::{Aes256Gcm, KeyInit, Nonce, aead::Aead};
use arc_swap::ArcSwap;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use std::path::PathBuf;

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
        let default = Arc::new(Model::new());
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
            file.persist_noclobber(path).map_err(|_| config_error())?;
        }
        let bytes = std::fs::read(path).map_err(|_| config_error())?;
        Aes256Gcm::new_from_slice(&bytes).map_err(|_| config_error())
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
        providers.secret = Some(path);
        if let Some(saved) = self.store.snapshot().get(Table::Preferences, STORAGE) {
            let model = providers
                .load(saved)
                .map_err(|_| "Could not open model settings")?;
            providers.live.store(Arc::new(model));
        }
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
