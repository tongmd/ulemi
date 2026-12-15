// Device handoff is a draft, never an RPC into a phone. Only an explicit
// foreground gesture on the receiving device opens it. No contacts, calendar
// results or OS permission tokens are sent back to the server.
use super::*;
use sha2::{Digest, Sha256};

const SPACE: &str = "personal/space";
const TTL: u64 = 24 * 60 * 60 * 1000;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
pub(super) enum Command {
    Bind {
        key: String,
        platform: String,
    },
    Unbind {
        id: String,
    },
    Send {
        id: String,
        device: String,
        text: String,
    },
    Claim {
        id: String,
        key: String,
    },
    Cancel {
        id: String,
    },
}

fn digest(key: &str) -> Api<String> {
    if key.len() != 64 || !key.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Fault::bad("Invalid device key"));
    }
    Ok(STANDARD.encode(Sha256::digest(key)))
}
fn validate(id: &str) -> Api<()> {
    if id.len() != 32 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err(Fault::bad("Invalid ID"));
    }
    Ok(())
}
fn device(id: &str) -> String {
    format!("phone/device/{id}")
}
fn draft(id: &str) -> String {
    format!("phone/draft/{id}")
}

pub(super) async fn list(Extract(state): Extract<State>) -> Api<Json<Value>> {
    if state
        .store
        .snapshot()
        .get(Table::Preferences, SPACE)
        .is_none()
    {
        let result = state
            .store
            .write(Mutation {
                guards: vec![Guard::Missing(Table::Preferences, SPACE.into())],
                changes: vec![Change(
                    Table::Preferences,
                    SPACE.into(),
                    Some(json!(new_id())),
                )],
                ..Mutation::default()
            })
            .await;
        if let Err(e) = result
            && !matches!(e, Error::Conflict)
        {
            return Err(e.into());
        }
    }
    let db = state.store.snapshot();
    let space = db.get(Table::Preferences, SPACE).ok_or(Error::Storage)?;
    let devices: Vec<_> = db
        .prefix(Table::Preferences, "phone/device/")
        .map(|(_, row)| json!({"id":row["id"],"platform":row["platform"]}))
        .collect();
    let t = now() as u64;
    let drafts: Vec<_> = db
        .prefix(Table::Preferences, "phone/draft/")
        .filter(|(_, r)| r["until"].as_u64().is_some_and(|v| v > t) && r["status"] == "waiting")
        .map(|(_, r)| json!({"id":r["id"],"device":r["device"],"at":r["at"],"until":r["until"]}))
        .collect();
    Ok(Json(
        json!({"space":space,"devices":devices,"drafts":drafts}),
    ))
}

pub(super) async fn update(
    Extract(state): Extract<State>,
    Json(command): Json<Command>,
) -> Api<Json<Value>> {
    let db = state.store.snapshot().clone();
    let table = Table::Preferences;
    let read = |key: &str| db.get(table, key).ok_or_else(Fault::missing);
    let t = now() as u64;
    let mut m = Mutation::default();
    let mut response = Value::Null;
    let mut bump = false;
    match command {
        Command::Bind { key, platform } => {
            let hash = digest(&key)?;
            if !matches!(platform.as_str(), "Android" | "iPhone" | "iPad") {
                return Err(Fault::bad("Unsupported phone"));
            }
            let id = key[..32].to_owned();
            let path = device(&id);
            if let Some(existing) = db.get(table, &path) {
                if existing["hash"] != hash {
                    return Err(Error::Conflict.into());
                }
                return Ok(Json(json!({"id":id})));
            }
            if db.prefix(table, "phone/device/").count() >= 12 {
                return Err(Fault::bad("Disconnect an old phone first"));
            }
            m.guards.push(Guard::Missing(table, path.clone()));
            m.changes.push(Change(
                table,
                path,
                Some(json!({"id":id,"platform":platform,"hash":hash})),
            ));
            response = json!({"id":id});
            bump = true;
        }
        Command::Unbind { id } => {
            validate(&id)?;
            let path = device(&id);
            m.guards.push(Guard::Expected(
                table,
                path.clone(),
                Some(read(&path)?.clone()),
            ));
            m.changes.push(Change(table, path, None));
            for (key, row) in db
                .prefix(table, "phone/draft/")
                .filter(|(_, r)| r["device"] == id)
            {
                m.guards
                    .push(Guard::Expected(table, key.to_owned(), Some(row.clone())));
                m.changes.push(Change(table, key.to_owned(), None));
            }
            bump = true;
        }
        Command::Send {
            id,
            device: target,
            text,
        } => {
            validate(&id)?;
            validate(&target)?;
            if text.trim().is_empty() || text.len() > 4096 {
                return Err(Fault::bad("Please enter a short draft"));
            }
            let path = device(&target);
            m.guards.push(Guard::Expected(
                table,
                path.clone(),
                Some(read(&path)?.clone()),
            ));
            let mut active = 0;
            for (key, row) in db.prefix(table, "phone/draft/") {
                if row["until"].as_u64().is_some_and(|v| v <= t) {
                    m.changes.push(Change(table, key.to_owned(), None));
                } else {
                    active += 1;
                }
            }
            if active >= 64 {
                return Err(Fault::bad("Too many pending phone requests"));
            }
            let path = draft(&id);
            m.guards.push(Guard::Missing(table, path.clone()));
            m.changes.push(Change(table,path,Some(json!({"id":id,"device":target,"at":t,"until":t+TTL,"text":text,"status":"waiting"}))));
            bump = true;
        }
        Command::Claim { ref id, .. } | Command::Cancel { ref id } => {
            validate(id)?;
            let path = draft(id);
            let row = read(&path)?;
            if row["status"] != "waiting" || row["until"].as_u64().is_none_or(|v| v <= t) {
                return Err(Error::Conflict.into());
            }
            let mut next = row.clone();
            if let Command::Claim { ref key, .. } = command {
                let hash = digest(key)?;
                let target = device(row["device"].as_str().ok_or(Error::Storage)?);
                let d = read(&target)?;
                if d["hash"] != hash {
                    return Err(Fault::missing());
                }
                m.guards
                    .push(Guard::Expected(table, target, Some(d.clone())));
                response = json!({"text":row["text"]});
                next["status"] = json!("opened");
            } else {
                next["status"] = json!("cancelled");
            }
            next["text"] = Value::Null;
            m.guards
                .push(Guard::Expected(table, path.clone(), Some(row.clone())));
            m.changes.push(Change(table, path, Some(next)));
        }
    }
    if bump {
        let rev = "phone/revision";
        m.guards.push(Guard::Expected(
            table,
            rev.into(),
            db.get(table, rev).cloned(),
        ));
        m.changes
            .push(Change(table, rev.into(), Some(json!(new_id()))));
    }
    state.store.write(m).await?;
    Ok(Json(response))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn draft_is_device_scoped_and_only_one_claim_wins() {
        let _ = rustls_rustcrypto::provider().install_default();
        let dir = tempfile::tempdir().unwrap();
        let state = State::new(
            Store::open(dir.path().join("phone.redb"), 128).unwrap(),
            None,
        );
        let send = |cmd| update(Extract(state.clone()), Json(cmd));
        let key = "a".repeat(64);
        let id = "1".repeat(32);
        let d = send(Command::Bind {
            key: key.clone(),
            platform: "iPhone".into(),
        })
        .await
        .unwrap()
        .0["id"]
            .as_str()
            .unwrap()
            .to_owned();
        let push = || Command::Send {
            id: id.clone(),
            device: d.clone(),
            text: "Draft".into(),
        };
        let _ = send(push()).await.unwrap();
        assert!(send(push()).await.is_err());
        assert!(
            send(Command::Claim {
                id: id.clone(),
                key: "b".repeat(64)
            })
            .await
            .is_err()
        );
        let visible = list(Extract(state.clone())).await.unwrap().0.to_string();
        assert!(!visible.contains("Draft") && !visible.contains(&key));
        let mut workers = tokio::task::JoinSet::new();
        for _ in 0..32 {
            workers.spawn(send(Command::Claim {
                id: id.clone(),
                key: key.clone(),
            }));
        }
        let mut count = 0;
        while let Some(r) = workers.join_next().await {
            if let Ok(result) = r.unwrap() {
                assert_eq!(result.0["text"], "Draft");
                count += 1;
            }
        }
        assert_eq!(count, 1);
        let _ = send(Command::Unbind { id: d.clone() }).await.unwrap();
        assert!(send(push()).await.is_err());
    }
}
