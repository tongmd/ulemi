use serde_json::{Value, json};
use std::{
    sync::{
        Arc,
        atomic::{AtomicBool, Ordering},
    },
    time::Duration,
};

pub const CLIENT_ID: &str = "ulemi";
pub const PROTOCOL_VERSION: u32 = 2;
pub const SUBSCRIBED_DOMAINS: &[&str] = &["all", "personal-apps", "ui-taste"];
pub const WRITABLE_DOMAINS: &[&str] = &["personal-apps", "ui-taste"];

#[derive(Clone)]
pub struct Canon {
    client: reqwest::Client,
    base: String,
    token: Option<String>,
    owner: Option<String>,
    handshaked: Arc<AtomicBool>,
}

impl Default for Canon {
    fn default() -> Self {
        let token = std::env::home_dir()
            .and_then(|home| std::fs::read_to_string(home.join(".canon/token")).ok())
            .map(|s| s.trim().to_owned());
        Self {
            client: reqwest::Client::builder()
                .no_proxy()
                .timeout(Duration::from_millis(250))
                .build()
                .expect("Canon HTTP client"),
            base: std::env::var("CANON_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:19504".into())
                .trim_end_matches('/')
                .into(),
            token,
            owner: std::env::var("CANON_OWNER").ok(),
            handshaked: Arc::new(AtomicBool::new(false)),
        }
    }
}

impl Canon {
    pub fn is_handshaked(&self) -> bool {
        self.handshaked.load(Ordering::Acquire)
    }

    pub async fn handshake(&self) -> Option<Value> {
        let request = self
            .client
            .post(format!("{}/v1/handshake", self.base))
            .timeout(Duration::from_millis(500))
            .json(&json!({
                "client_id": CLIENT_ID,
                "display_name": "Ulemi Personal App Workspace",
                "kind": "app",
                "app": "Ulemi",
                "project": "ulemi",
                "domains": SUBSCRIBED_DOMAINS,
                "scopes": ["project", "ulemi"],
                "writable_domains": WRITABLE_DOMAINS,
                "writable_scopes": ["project", "ulemi"],
                "protocol_version": PROTOCOL_VERSION,
            }));
        let reply = self.send(request).await;
        if reply.is_some() {
            self.handshaked.store(true, Ordering::Release);
        }
        reply
    }

    pub async fn recall(&self, query: &str) -> Option<Value> {
        let request = self.client.get(format!("{}/v1/memory", self.base)).query(&[
            ("client_id", CLIENT_ID),
            ("project", "ulemi"),
            ("query", query),
            ("max_chars", "4000"),
        ]);
        self.send(request).await
    }

    pub async fn align(&self, preference: &str) -> Option<Value> {
        let request = self
            .client
            .post(format!("{}/v1/align", self.base))
            .timeout(Duration::from_millis(500))
            .json(&json!({
                "client_id": CLIENT_ID,
                "scope": "project",
                "project": "ulemi",
                "domains": WRITABLE_DOMAINS,
                "text": preference,
            }));
        self.send(request).await
    }

    pub async fn edit(&self, id: &str, request_id: &str, preference: Option<&str>) -> bool {
        let request = self
            .client
            .post(format!("{}/v1/events", self.base))
            .timeout(Duration::from_secs(2))
            .json(&json!({
                "idempotency_key": request_id,
                "agent_id": CLIENT_ID,
                "client_id": CLIENT_ID,
                "project": "ulemi",
                "scope": "project",
                "domains": WRITABLE_DOMAINS,
                "rule_id": id,
                "kind": if preference.is_some() { "upsert" } else { "delete" },
                "text": preference.unwrap_or(""),
            }));
        self.send(request).await.is_some()
    }

    async fn send(&self, request: reqwest::RequestBuilder) -> Option<Value> {
        let request = if let Some(owner) = &self.owner {
            request.query(&[("owner", owner)])
        } else {
            request
        };
        let request = match &self.token {
            Some(token) => request.bearer_auth(token),
            None => request,
        };
        request
            .send()
            .await
            .ok()?
            .error_for_status()
            .ok()?
            .json()
            .await
            .ok()
    }
}
