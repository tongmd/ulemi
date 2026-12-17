//! Only the authenticated shell can retrieve preview pixels. A handle belongs
//! to one workspace, app version and connection. Never serve the source file.
use super::*;
use tempfile::TempDir;
use tokio::sync::{Notify, SemaphorePermit, watch};

mod render;

static DOCUMENTS: Semaphore = Semaphore::const_new(8);
static RENDERS: Semaphore = Semaphore::const_new(3);
const TTL: Duration = Duration::from_secs(600);

pub(super) type Previews = Arc<Mutex<HashMap<String, Arc<Document>>>>;
enum Stage {
    Pending,
    Ready(u32),
    Reconnect,
    Failed(Fault),
}

pub(super) struct Document {
    app: String,
    version: u64,
    revision: String,
    dir: Arc<TempDir>,
    start: Arc<Notify>,
    stage: watch::Receiver<Stage>,
    _slot: SemaphorePermit<'static>,
}

impl Document {
    fn validate(&self, state: &State, id: &str) -> Api<()> {
        if id != self.app {
            return Err(Fault::missing());
        }
        desk_tools::active_version(&state.store.snapshot(), id, self.version)?;
        connections::unchanged(state, "drive", Some(&self.revision))
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Open {
    version: u64,
    file: String,
}

pub(super) async fn open(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(request): Json<Open>,
) -> Api<Json<Value>> {
    let db = state.store.snapshot();
    desk_tools::active_version(&db, &id, request.version)?;
    if request.file.is_empty()
        || request.file.len() > 256
        || !request
            .file
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err(Fault::bad("Invalid file identifier"));
    }
    let Some(revision) = connections::revisions(&state, &db).remove("drive") else {
        return Ok(Json(json!({"connection":"drive"})));
    };
    drop(db);
    let slot = DOCUMENTS.try_acquire().map_err(|_| Error::Overloaded)?;
    let dir = Arc::new(tempfile::tempdir().map_err(|_| Error::Storage)?);
    let (tx, stage) = watch::channel(Stage::Pending);
    let start = Arc::new(Notify::new());
    let doc = Arc::new(Document {
        app: id.clone(),
        version: request.version,
        revision: revision.clone(),
        dir: dir.clone(),
        start: start.clone(),
        stage,
        _slot: slot,
    });
    let key = new_id();
    {
        let mut previews = state.previews.lock().await;
        doc.validate(&state, &id)?;
        if previews.len() >= 3 {
            return Err(Error::Overloaded.into());
        }
        previews.insert(key.clone(), doc);
    }

    // The mobile bridge has a 30s read limit. Return the handle immediately.
    // A lost POST reply must not start a download or tie up a slot for ten minutes.
    let expired = key.clone();
    tokio::spawn(async move {
        let work = async {
            if tokio::time::timeout(Duration::from_secs(25), start.notified())
                .await
                .is_err()
            {
                return;
            }
            let result = prepare(&state, &request.file, &revision, &dir).await;
            tx.send_replace(result.unwrap_or_else(Stage::Failed));
            tokio::time::sleep(TTL).await;
        };
        tokio::select! {
            _ = tx.closed() => (),
            _ = work => { state.previews.lock().await.remove(&expired); }
        }
    });
    Ok(Json(json!({"key":key})))
}

async fn prepare(state: &State, file: &str, revision: &String, dir: &TempDir) -> Api<Stage> {
    connections::unchanged(state, "drive", Some(revision))?;
    let result = connections::drive_download(state, file, &dir.path().join("source")).await;
    if connections::revoked(state, "drive", &result) {
        return Ok(Stage::Reconnect);
    }
    connections::unchanged(state, "drive", Some(revision))?;
    let kind =
        result.map_err(|_| Fault(StatusCode::BAD_GATEWAY, "Drive download failed".into()))?;
    let _permit = RENDERS.try_acquire().map_err(|_| Error::Overloaded)?;
    render::prepare(dir.path(), kind)
        .await
        .map(Stage::Ready)
        .map_err(Fault::bad)
}

pub(super) async fn status(
    Extract(state): Extract<State>,
    Path((id, key)): Path<(String, String)>,
) -> Api<Json<Value>> {
    let doc = state
        .previews
        .lock()
        .await
        .get(&key)
        .cloned()
        .ok_or_else(Fault::missing)?;
    if doc.app != id {
        return Err(Fault::missing());
    }
    let mut stage = doc.stage.clone();
    if matches!(*stage.borrow(), Stage::Pending) {
        doc.validate(&state, &id)?;
        doc.start.notify_one();
        let _ = tokio::time::timeout(Duration::from_secs(4), stage.changed()).await;
    }
    if !state.previews.lock().await.contains_key(&key) {
        return Err(Fault::missing());
    }
    if matches!(*stage.borrow(), Stage::Reconnect) {
        return Ok(Json(json!({"connection":"drive"})));
    }
    doc.validate(&state, &id)?;
    match &*stage.borrow() {
        Stage::Ready(pages) => Ok(Json(json!({"pages":pages}))),
        Stage::Failed(fault) => Err(Fault(fault.0, fault.1.clone())),
        Stage::Pending if stage.has_changed().is_ok() => Ok(Json(json!({"pending":true}))),
        _ => Err(Fault::missing()),
    }
}

pub(super) async fn page(
    Extract(state): Extract<State>,
    Path((id, key, n)): Path<(String, String, u32)>,
) -> Api<Response> {
    let doc = state
        .previews
        .lock()
        .await
        .get(&key)
        .cloned()
        .ok_or_else(Fault::missing)?;
    if !matches!(*doc.stage.borrow(), Stage::Ready(pages) if (1..=pages).contains(&n)) {
        return Err(Fault::missing());
    }
    doc.validate(&state, &id)?;
    let _permit = RENDERS.try_acquire().map_err(|_| Error::Overloaded)?;
    let pixels = render::page(doc.dir.path(), n).await.map_err(Fault::bad)?;
    doc.validate(&state, &id)?;
    if !state.previews.lock().await.contains_key(&key) {
        return Err(Fault::missing());
    }
    Ok((
        [
            (header::CONTENT_TYPE, "image/jpeg"),
            (
                header::HeaderName::from_static("cross-origin-resource-policy"),
                "same-origin",
            ),
        ],
        pixels,
    )
        .into_response())
}

pub(super) async fn close(
    Extract(state): Extract<State>,
    Path((id, key)): Path<(String, String)>,
) -> StatusCode {
    let mut previews = state.previews.lock().await;
    if previews.get(&key).is_some_and(|d| d.app == id) {
        previews.remove(&key);
    }
    StatusCode::NO_CONTENT
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn preview_lifecycle_is_bound_to_app_and_version() {
        let dir = tempfile::tempdir().unwrap();
        // Enable host connections only in this child. They have a revision but
        // cannot download Drive files, so the real worker fails before any I/O.
        if std::env::var_os("ULEMI_PREVIEW_FIXTURE").is_none() {
            let result = std::process::Command::new(std::env::current_exe().unwrap())
                .args([
                    "--exact",
                    "api::preview::tests::preview_lifecycle_is_bound_to_app_and_version",
                ])
                .env_clear()
                .env("HOME", dir.path())
                .env("PATH", dir.path())
                .env("ULEMI_PREVIEW_FIXTURE", "1")
                .env("ULEMI_CONNECTIONS", "1")
                .status()
                .unwrap();
            assert!(result.success());
            return;
        }
        let _ = rustls_rustcrypto::provider().install_default();
        let store = Store::open(dir.path().join("preview.redb"), 16).unwrap();
        let app = |id: &str, version: u64| {
            Change(
                Table::Apps,
                account_key(id),
                Some(json!({"id":id,"version":version})),
            )
        };
        let drive = Change(
            Table::Preferences,
            connections::key("drive"),
            Some(json!({"source":"host","account":"fixture","revision":new_id()})),
        );
        store
            .write(Mutation {
                changes: vec![app("slides", 1), app("other", 1), drive],
                ..Mutation::default()
            })
            .await
            .unwrap();
        let state = State::new(store.clone(), None);
        let Json(receipt) = open(
            Extract(state.clone()),
            Path("slides".into()),
            Json(Open {
                version: 1,
                file: "deck".into(),
            }),
        )
        .await
        .unwrap();
        let key = receipt["key"].as_str().unwrap().to_owned();
        let path = |id: &str| Path((id.to_owned(), key.clone()));
        let poll = |id: &str| status(Extract(state.clone()), path(id));
        let delete = |id: &str| close(Extract(state.clone()), path(id));
        assert_eq!(poll("other").await.unwrap_err().0, StatusCode::NOT_FOUND);
        assert_eq!(delete("other").await, StatusCode::NO_CONTENT);
        assert!(matches!(
            *state.previews.lock().await[&key].stage.borrow(),
            Stage::Pending
        ));

        // Concurrent polls observe the same terminal result. A later app
        // revision must not receive that cached result.
        let (first, second) = tokio::join!(poll("slides"), poll("slides"));
        for result in [first, second] {
            assert_eq!(result.unwrap_err().0, StatusCode::BAD_GATEWAY);
        }
        store
            .write(Mutation {
                changes: vec![app("slides", 2)],
                ..Mutation::default()
            })
            .await
            .unwrap();
        assert_eq!(poll("slides").await.unwrap_err().0, StatusCode::CONFLICT);
        assert_eq!(delete("slides").await, StatusCode::NO_CONTENT);
        assert_eq!(poll("slides").await.unwrap_err().0, StatusCode::NOT_FOUND);
        assert!(state.previews.lock().await.is_empty());
    }
}
