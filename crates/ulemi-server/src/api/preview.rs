//! Only the authenticated shell can retrieve preview pixels. A handle belongs
//! to one workspace, app version and connection. Never serve the source file.
use super::*;
use tempfile::TempDir;
use tokio::sync::SemaphorePermit;

mod render;

static DOCUMENTS: Semaphore = Semaphore::const_new(8);
static RENDERS: Semaphore = Semaphore::const_new(3);
const TTL: Duration = Duration::from_secs(600);

pub(super) type Previews = Arc<Mutex<HashMap<String, Arc<Document>>>>;
pub(super) struct Document {
    app: String,
    version: u64,
    revision: String,
    dir: TempDir,
    pages: u32,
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
    let connect = || Ok(Json(json!({"connection":"drive"})));
    let Some(revision) = connections::revisions(&state, &db).remove("drive") else {
        return connect();
    };
    drop(db);
    let slot = DOCUMENTS.try_acquire().map_err(|_| Error::Overloaded)?;
    let dir = tempfile::tempdir().map_err(|_| Error::Storage)?;
    let result =
        connections::drive_download(&state, &request.file, &dir.path().join("source")).await;
    if connections::revoked(&state, "drive", &result) {
        return connect();
    }
    connections::unchanged(&state, "drive", Some(&revision))?;
    let kind =
        result.map_err(|_| Fault(StatusCode::BAD_GATEWAY, "Drive download failed".into()))?;
    let _permit = RENDERS.try_acquire().map_err(|_| Error::Overloaded)?;
    let pages = render::prepare(dir.path(), kind)
        .await
        .map_err(Fault::bad)?;
    let doc = Arc::new(Document {
        app: id.clone(),
        version: request.version,
        revision,
        dir,
        pages,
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
    let index = Arc::downgrade(&state.previews);
    let expired = key.clone();
    tokio::spawn(async move {
        tokio::time::sleep(TTL).await;
        if let Some(index) = index.upgrade() {
            index.lock().await.remove(&expired);
        }
    });
    Ok(Json(json!({"key":key,"pages":pages})))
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
    if n == 0 || n > doc.pages {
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
