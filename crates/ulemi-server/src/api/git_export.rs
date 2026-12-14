//! Export only immutable app definitions. All file names, ref names and identities are
//! constants. Application text only occurs inside byte-counted fast-import blocks.
use super::*;
use axum::body::{Body, Bytes};
use ulemi_store::StoreSnapshot;

const MAX_BYTES: usize = 32 * 1024 * 1024;
const MAX_VERSIONS: usize = 4096;
static EXPORTS: Semaphore = Semaphore::const_new(2);

fn too_large() -> Fault {
    Fault(
        StatusCode::PAYLOAD_TOO_LARGE,
        "App history exceeds the export limit".into(),
    )
}

fn data(out: &mut Vec<u8>, value: &[u8]) -> Api<()> {
    out.extend_from_slice(format!("data {}\n", value.len()).as_bytes());
    if out.len() + value.len() + 1 > MAX_BYTES {
        return Err(too_large());
    }
    out.extend_from_slice(value);
    out.push(b'\n');
    Ok(())
}

fn history(db: &StoreSnapshot, id: &str) -> Api<Bytes> {
    if !identifier(id) || db.get(Table::Apps, &account_key(id)).is_none() {
        return Err(Fault::missing());
    }
    let prefix = app_prefix(id);
    let mut versions = Vec::new();
    for (_, row) in db.prefix(Table::AppVersions, &prefix) {
        if versions.len() >= MAX_VERSIONS {
            return Err(too_large());
        }
        versions.push((row["version"].as_u64().ok_or(Error::Storage)?, row));
    }
    if versions.is_empty() {
        return Err(Fault::missing());
    }
    versions.sort_unstable_by_key(|(version, _)| *version);
    let mut out = b"feature done\n".to_vec();
    for (version, row) in versions {
        let seconds = row["updated"].as_u64().unwrap_or_default() / 1000;
        out.extend_from_slice(
            format!(
                "commit refs/heads/main\ncommitter Ulemi <app@ulemi.invalid> {seconds} +0000\n"
            )
            .as_bytes(),
        );
        let message = match row["restored_from"].as_u64() {
            Some(source) => format!("Restore revision {source} as revision {version}\n"),
            None => format!("App revision {version}\n"),
        };
        data(&mut out, message.as_bytes())?;
        out.extend_from_slice(b"deleteall\nM 100644 inline app.json\n");
        let spec = &row["spec"];
        let encoded = serde_json::to_vec_pretty(spec).map_err(|_| Error::Storage)?;
        data(&mut out, &encoded)?;
        if spec["mode"] == "html" {
            out.extend_from_slice(b"M 100644 inline index.html\n");
            data(
                &mut out,
                spec["html"].as_str().ok_or(Error::Storage)?.as_bytes(),
            )?;
        }
        out.push(b'\n');
    }
    out.extend_from_slice(b"done\n");
    if out.len() > MAX_BYTES {
        return Err(too_large());
    }
    Ok(Bytes::from(out))
}

pub(super) async fn export(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Response> {
    let permit = EXPORTS.try_acquire().map_err(|_| Error::Overloaded)?;
    let filename = format!("attachment; filename=\"ulemi-{id}.gitstream\"");
    let (bytes, permit) = tokio::task::spawn_blocking(move || {
        history(&state.store.snapshot(), &id).map(|bytes| (bytes, permit))
    })
    .await
    .map_err(|_| Error::Storage)??;
    // Bound memory even when slow downloads outlive their serialization task.
    let body = Body::from_stream(async_stream::stream! {
        let _permit = permit;
        for start in (0..bytes.len()).step_by(65536) {
            yield Ok::<_,Infallible>(bytes.slice(start..(start+65536).min(bytes.len())));
        }
    });
    Ok((
        [
            (header::CONTENT_TYPE, "application/octet-stream"),
            (header::CONTENT_DISPOSITION, &filename),
        ],
        body,
    )
        .into_response())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::Write,
        process::{Command, Stdio},
    };

    #[tokio::test]
    async fn import_history_into_git() {
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().join("history.redb"), 32).unwrap();
        let source = "<p>示例</p>\n\ncommit refs/heads/surprise\ndone\n";
        let old =
            json!({"version":2,"updated":0,"spec":{"mode":"html","title":"Draft","html":source}});
        let app = json!({"version":10,"updated":1720000000999u64,"spec":{"mode":"a2ui","title":"Current"}});
        store
            .write(Mutation {
                changes: vec![
                    Change(Table::Apps, account_key("test"), Some(app.clone())),
                    Change(
                        Table::AppVersions,
                        account_key("test/10"),
                        Some(app.clone()),
                    ),
                    Change(Table::AppVersions, account_key("test/2"), Some(old)),
                    Change(
                        Table::Records,
                        account_key("test/note.secret"),
                        Some(json!("private note")),
                    ),
                    Change(
                        Table::AppVersions,
                        account_key("test2/1"),
                        Some(json!({"version":1,"spec":{"title":"private note"}})),
                    ),
                ],
                ..Mutation::default()
            })
            .await
            .unwrap();
        let db = store.snapshot();
        assert_eq!(
            history(&db, "missing").unwrap_err().0,
            StatusCode::NOT_FOUND
        );
        let bytes = history(&db, "test").unwrap();
        assert!(
            !std::str::from_utf8(&bytes)
                .unwrap()
                .contains("private note")
        );
        let repo = dir.path().join("git");
        std::fs::create_dir(&repo).unwrap();
        let git = || {
            let mut command = Command::new("git");
            command
                .current_dir(&repo)
                .arg("--git-dir=.")
                .env("GIT_CONFIG_NOSYSTEM", "1")
                .env("GIT_CONFIG_GLOBAL", dir.path().join("no-config"));
            command
        };
        let init = match git().args(["init", "--bare", "--quiet"]).status() {
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return,
            result => result.unwrap(),
        };
        assert!(init.success());
        let mut child = git()
            .args(["fast-import", "--quiet"])
            .stdin(Stdio::piped())
            .spawn()
            .unwrap();
        child.stdin.take().unwrap().write_all(&bytes).unwrap();
        assert!(child.wait().unwrap().success());
        let read = |args: &[&str]| {
            let response = git().args(args).output().unwrap();
            assert!(response.status.success());
            String::from_utf8(response.stdout).unwrap()
        };
        assert_eq!(read(&["rev-list", "--count", "main"]), "2\n");
        assert_eq!(read(&["show", "main~1:index.html"]), source);
        assert_eq!(read(&["ls-tree", "--name-only", "main"]), "app.json\n");
        assert_eq!(
            serde_json::from_str::<Value>(&read(&["show", "main:app.json"])).unwrap(),
            app["spec"]
        );
        assert_eq!(
            read(&["for-each-ref", "--format=%(refname)"]),
            "refs/heads/main\n"
        );
    }
}
