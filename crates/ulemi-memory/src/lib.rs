use serde_json::{Value, json};
use std::time::Duration;

#[derive(Clone)]
pub struct Canon {
    client: reqwest::Client,
    base: String,
    token: Option<String>,
    owner: Option<String>,
}
impl Default for Canon {
    fn default() -> Self {
        let token = std::env::home_dir()
            .and_then(|home| std::fs::read_to_string(home.join(".canon/token")).ok())
            .map(|s| s.trim().to_owned());
        Self {
            client: reqwest::Client::builder()
                .no_proxy()
                .timeout(Duration::from_millis(4))
                .build()
                .expect("Canon HTTP client"),
            base: std::env::var("CANON_URL")
                .unwrap_or_else(|_| "http://127.0.0.1:19504".into())
                .trim_end_matches('/')
                .into(),
            token,
            owner: std::env::var("CANON_OWNER").ok(),
        }
    }
}
impl Canon {
    pub async fn recall(&self, query: &str) -> Option<Value> {
        let request = self.client.get(format!("{}/v1/memory", self.base)).query(&[
            ("project", "ulemi"),
            ("query", query),
            ("max_chars", "4000"),
        ]);
        self.send(request).await
    }
    pub async fn edit(&self, id: &str, request_id: &str, preference: Option<&str>) -> bool {
        let request = self.client.post(format!("{}/v1/events", self.base)).timeout(Duration::from_secs(2)).json(&json!({
            "idempotency_key": request_id, "agent_id": "ulemi", "project": "ulemi", "scope": "project",
            "rule_id": id, "kind": if preference.is_some() {"upsert"} else {"delete"}, "text": preference.unwrap_or("")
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
