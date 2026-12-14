// Each command is based on the app versions and flags the user actually saw.
// Check the whole set in the single writer before changing any of it.
use super::*;
use serde::Serialize;
use sha2::{Digest, Sha256};

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Item {
    id: String,
    version: u64,
    archived: bool,
    pinned: bool,
}

#[derive(Deserialize, Serialize, Copy, Clone, PartialEq)]
#[serde(rename_all = "lowercase")]
enum Action {
    Pin,
    Unpin,
    Archive,
    Restore,
    Rename,
    Delete,
}

#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Edit {
    request_id: String,
    action: Action,
    items: Vec<Item>,
    title: Option<String>,
    #[serde(default)]
    confirmed: bool,
}

pub(super) async fn update(
    Extract(state): Extract<State>,
    Json(edit): Json<Edit>,
) -> Api<StatusCode> {
    use Action::*;
    if !identifier(&edit.request_id)
        || !(1..=500).contains(&edit.items.len())
        || (edit.items.len() > 1 && !matches!(edit.action, Archive | Restore))
        || (edit.action == Delete && !edit.confirmed)
        || (edit.action == Rename) != edit.title.is_some()
    {
        return Err(Fault::bad("Invalid gallery change"));
    }
    let receipt = format!("gallery/{ACCOUNT}/{}", edit.request_id);
    let digest = Sha256::digest(serde_json::to_vec(&edit).map_err(|_| Error::Storage)?);
    let value = json!(STANDARD.encode(digest));
    let check = |actual: &Value| {
        if actual == &value {
            Ok(StatusCode::NO_CONTENT)
        } else {
            Err(Error::Conflict.into())
        }
    };
    let mut mutation = Mutation {
        receipt: Some((receipt.clone(), value.clone())),
        ..Mutation::default()
    };
    {
        let snapshot = state.store.snapshot();
        if let Some(prior) = snapshot.get(Table::Idempotency, &receipt) {
            return check(prior);
        }
        let mut ids = std::collections::HashSet::new();
        for item in &edit.items {
            let id = &item.id;
            if !identifier(id) || !ids.insert(id) {
                return Err(Fault::bad("Invalid or repeated app ID"));
            }
            let key = account_key(id);
            mutation
                .guards
                .push(Guard::Version(key.clone(), item.version));
            for (flag, expected) in [("archived", item.archived), ("pinned", item.pinned)] {
                let name = flag_key(id, flag);
                let old = snapshot.get(Table::Preferences, &name);
                if old.and_then(Value::as_bool).unwrap_or(false) != expected {
                    return Err(Error::Conflict.into());
                }
                mutation
                    .guards
                    .push(Guard::Expected(Table::Preferences, name, old.cloned()));
            }
            match edit.action {
                Archive | Restore | Pin | Unpin => {
                    let flag = if matches!(edit.action, Archive | Restore) {
                        "archived"
                    } else {
                        "pinned"
                    };
                    let on = matches!(edit.action, Pin | Archive);
                    mutation.changes.push(Change(
                        Table::Preferences,
                        flag_key(id, flag),
                        Some(json!(on)),
                    ));
                }
                Delete => {}
                Rename => {
                    let title = edit.title.as_deref().unwrap().trim();
                    if title.is_empty() || title.len() > 240 || title.chars().any(char::is_control)
                    {
                        return Err(Fault::bad("Invalid app name"));
                    }
                    let mut app = snapshot
                        .get(Table::Apps, &key)
                        .cloned()
                        .ok_or(Error::Missing)?;
                    let version = item.version.checked_add(1).ok_or(Error::Conflict)?;
                    let history = format!("{key}/{version:016}");
                    app["spec"]["title"] = json!(title);
                    app["version"] = json!(version);
                    app["updated"] = json!(now());
                    app.as_object_mut()
                        .ok_or(Error::Storage)?
                        .remove("restored_from");
                    mutation
                        .guards
                        .push(Guard::Missing(Table::AppVersions, history.clone()));
                    mutation
                        .changes
                        .push(Change(Table::AppVersions, history, Some(app.clone())));
                    mutation.changes.push(Change(Table::Apps, key, Some(app)));
                    // Only the title changed. Keep the exact same approved plans
                    // and leave any already stale or concurrently edited jobs alone.
                    for (name, schedule) in
                        snapshot.prefix(Table::Preferences, &format!("schedule/{ACCOUNT}/{id}/"))
                    {
                        if schedule["expected_version"] == item.version {
                            let mut saved = schedule.clone();
                            saved["expected_version"] = json!(version);
                            mutation.guards.push(Guard::Expected(
                                Table::Preferences,
                                name.to_owned(),
                                Some(schedule.clone()),
                            ));
                            mutation.changes.push(Change(
                                Table::Preferences,
                                name.to_owned(),
                                Some(saved),
                            ));
                        }
                    }
                }
            }
        }
    }
    let saved = if edit.action == Delete {
        remove(&state.store, &edit.items[0].id, mutation).await?
    } else {
        state.store.write(mutation).await?
    };
    check(&saved.ok_or(Error::Storage)?)
}

fn deletion(id: &str) -> String {
    format!("deleted/{ACCOUNT}/{id}")
}

pub(super) async fn remove(store: &Store, id: &str, mut change: Mutation) -> Api<Option<Value>> {
    if !identifier(id) {
        return Err(Fault::missing());
    }
    let prefix = app_prefix(id);
    change
        .changes
        .push(Change(Table::Apps, account_key(id), None));
    // Keep the job audit trail, but revoke access even to late generation results.
    change
        .changes
        .push(Change(Table::Idempotency, deletion(id), Some(json!(true))));
    let owned = vec![
        (Table::Records, prefix.clone()),
        (Table::AppVersions, prefix.clone()),
        (Table::Preferences, flag_key(id, "")),
        (Table::Preferences, format!("schedule/{prefix}")),
        (Table::Idempotency, format!("paper/{prefix}")),
        (Table::Idempotency, format!("paper-watch/{prefix}")),
    ];
    Ok(store.write_pruning(change, owned).await?)
}

// New and failed builds have no app row yet. Only an explicit deletion revokes them.
pub(super) fn deleted(db: &ulemi_store::StoreSnapshot, job: &Value) -> bool {
    job["app_id"]
        .as_str()
        .is_some_and(|id| db.get(Table::Idempotency, &deletion(id)).is_some())
}

pub(super) fn job(store: &Store, id: &str) -> Api<Value> {
    let db = store.snapshot();
    db.get(Table::Jobs, &account_key(id))
        .filter(|job| !deleted(&db, job))
        .cloned()
        .ok_or_else(Fault::missing)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::time::{Duration, sleep, timeout};

    #[tokio::test]
    async fn deletion_prunes_only_owned_rows_in_writer_order_and_survives_restart() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("gallery.redb");
        let store = Store::open(&file, 256).unwrap();
        let owned = |id: &str| {
            let p = app_prefix(id);
            [
                (Table::Apps, account_key(id)),
                (Table::AppVersions, format!("{p}0000000000000001")),
                (Table::Records, format!("{p}note.1")),
                (Table::Records, format!("{p}html.photo")),
                (Table::Preferences, flag_key(id, "shortcut")),
                (Table::Preferences, format!("schedule/{p}timer")),
                (Table::Idempotency, format!("paper/{p}10.1000/example")),
                (Table::Idempotency, format!("paper-watch/{p}action")),
            ]
        };
        let retained = [
            (Table::Activity, format!("{}event", app_prefix("a"))),
            (Table::Jobs, "turn/a/run".to_owned()),
            (
                Table::Idempotency,
                format!("rollback/{}one", app_prefix("a")),
            ),
            (Table::Preferences, account_key("setting")),
        ];
        let record = json!({"version":1});
        let seed = owned("a")
            .into_iter()
            .chain(owned("ab"))
            .chain(retained.clone());
        store
            .write(Mutation {
                changes: seed
                    .map(|(t, k)| Change(t, k, Some(record.clone())))
                    .collect(),
                ..Mutation::default()
            })
            .await
            .unwrap();
        let operation = |version| Mutation {
            guards: vec![Guard::Version(account_key("a"), version)],
            receipt: Some(("gallery/receipt".into(), json!(true))),
            ..Mutation::default()
        };
        assert_eq!(
            remove(&store, "a", operation(2)).await.unwrap_err().0,
            StatusCode::CONFLICT
        );
        let before = store.snapshot();
        for (table, key) in owned("a") {
            assert_eq!(before.get(table, &key), Some(&record));
        }
        let write = |i| Mutation {
            guards: vec![Guard::Present(Table::Apps, account_key("a"))],
            changes: vec![Change(
                Table::Records,
                format!("{}node.{i}", app_prefix("a")),
                Some(json!(i)),
            )],
            ..Mutation::default()
        };
        let queued: Vec<_> = (0..128).map(|i| store.submit(write(i)).unwrap()).collect();
        assert_eq!(
            remove(&store, "a", operation(1)).await.unwrap(),
            Some(json!(true))
        );
        for result in queued {
            result.await.unwrap();
        }
        assert!(matches!(store.write(write(128)).await, Err(Error::Missing)));
        let verify = |store: &Store| {
            let db = store.snapshot();
            for (table, key) in owned("a") {
                assert!(db.get(table, &key).is_none(), "{key}");
            }
            assert_eq!(db.prefix(Table::Records, &app_prefix("a")).count(), 0);
            for (table, key) in owned("ab").into_iter().chain(retained.clone()) {
                assert_eq!(db.get(table, &key), Some(&record), "{key}");
            }
            assert!(deleted(&db, &json!({"app_id":"a"})));
        };
        verify(&store);
        assert_eq!(before.get(Table::Apps, &account_key("a")), Some(&record));
        drop(before);
        drop(store);
        let store = timeout(Duration::from_secs(5), async {
            loop {
                if let Ok(store) = Store::open(&file, 128) {
                    break store;
                }
                sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        assert_eq!(
            remove(&store, "a", operation(1)).await.unwrap(),
            Some(json!(true))
        );
        verify(&store);
    }
}
