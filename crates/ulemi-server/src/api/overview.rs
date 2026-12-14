//! Account-wide counts and active work. Do not return specs, stored values or tool arguments.
use super::*;

#[derive(Default)]
struct Bytes(usize);

impl std::io::Write for Bytes {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        self.0 += data.len();
        Ok(data.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

pub(super) async fn get(Extract(state): Extract<State>) -> Api<Json<Value>> {
    static SCANS: Semaphore = Semaphore::const_new(2);
    let permit = SCANS.try_acquire().map_err(|_| Error::Overloaded)?;
    // A generation job left queued across a restart no longer has a live stream.
    let active: Vec<_> = state.streams.lock().await.keys().cloned().collect();
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let db = state.store.snapshot();
        let mut apps = Vec::new();
        for (_, app) in db.prefix(Table::Apps, &account_key("")) {
            let id = app["id"].as_str().ok_or(Error::Storage)?;
            let prefix = app_prefix(id);
            let mut bytes = Bytes::default();
            serde_json::to_writer(&mut bytes, app).map_err(|_| Error::Storage)?;
            let mut count = |table| -> Result<usize, Error> {
                let mut n = 0;
                for (_, row) in db.prefix(table, &prefix) {
                    serde_json::to_writer(&mut bytes, row).map_err(|_| Error::Storage)?;
                    n += 1;
                }
                Ok(n)
            };
            let records = count(Table::Records)?;
            let versions = count(Table::AppVersions)?;
            let spec = &app["spec"];
            let tools = spec["agent"]["tools"]
                .as_array()
                .map(Vec::as_slice)
                .unwrap_or_default();
            apps.push(json!({"id":id,"title":spec["title"],"bytes":bytes.0,
                "records":records,"versions":versions,"tools":tools}));
        }
        let mut runs = Vec::new();
        let mut add = |kind: &str, row: &Value| {
            if !matches!(
                row["status"].as_str(),
                Some("running" | "queued" | "generating")
            ) {
                return;
            }
            let prompt: String = row["prompt"]
                .as_str()
                .unwrap_or_default()
                .chars()
                .take(160)
                .collect();
            let mut run =
                json!({"kind":kind,"id":row["id"],"prompt":prompt,"status":row["status"]});
            if let Some(id) = row["app_id"].as_str() {
                run["app_id"] = json!(id);
            }
            runs.push(run);
        };
        for (_, row) in db.prefix(Table::Jobs, &format!("desk/{ACCOUNT}/")) {
            add("desk", row);
        }
        // Only the active index, never the duplicated turn or latest snapshots.
        for (_, row) in db.prefix(Table::Jobs, "active/turn/") {
            if row["app_id"]
                .as_str()
                .is_some_and(|id| db.get(Table::Apps, &account_key(id)).is_some())
            {
                add("app", row);
            }
        }
        for id in active {
            if let Some(row) = db.get(Table::Jobs, &account_key(&id)) {
                add("generation", row);
            }
        }
        let firecrawl = std::env::var("FIRECRAWL_API_KEY").is_ok_and(|v| !v.trim().is_empty());
        Ok(Json(json!({"apps":apps,"runs":runs,"firecrawl":firecrawl})))
    })
    .await
    .map_err(|_| Error::Storage)?
}
