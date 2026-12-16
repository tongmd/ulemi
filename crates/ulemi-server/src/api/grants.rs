//! A grant belongs to exactly one workspace database, connection revision,
//! vetted operation and destination. Free-form model text is never an authority.
use super::*;
use sha2::{Digest, Sha256};

fn prefix() -> String {
    format!("grant/{ACCOUNT}/")
}

fn service_key(kind: &str, id: &str) -> String {
    format!("{}{kind}-{id}-", prefix())
}

pub(super) fn prune(kind: &str, id: &str) -> (Table, String) {
    (Table::Preferences, service_key(kind, id))
}

pub(super) fn list(
    db: &ulemi_store::StoreSnapshot,
    kind: &str,
    id: &str,
    revision: &str,
) -> Vec<Value> {
    db.prefix(Table::Preferences, &service_key(kind,id))
        .filter(|(_,r)| r["revision"]==revision && r["enabled"]==true)
        .map(|(_,r)| json!({"id":r["id"],"scope":r["scope"],"name":r["name"],"at":r["at"],"last_used":r["last_used"]}))
        .collect()
}

fn key(id: &str) -> String {
    format!("{}{id}", prefix())
}

pub(super) async fn revoke(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<StatusCode> {
    if !identifier(&id) {
        return Err(Fault::missing());
    }
    let key = key(&id);
    loop {
        let old = state
            .store
            .snapshot()
            .get(Table::Preferences, &key)
            .cloned()
            .ok_or_else(Fault::missing)?;
        if old["enabled"] != true {
            return Ok(StatusCode::NO_CONTENT);
        }
        // Keep a fence against approvals already open on other devices.
        let fence = json!({"enabled":false,"epoch":new_id()});
        match state
            .store
            .write(Mutation {
                guards: vec![Guard::Expected(Table::Preferences, key.clone(), Some(old))],
                changes: vec![Change(Table::Preferences, key.clone(), Some(fence))],
                ..Mutation::default()
            })
            .await
        {
            Err(Error::Conflict) => continue,
            result => {
                result?;
                return Ok(StatusCode::NO_CONTENT);
            }
        }
    }
}

// No arbitrary external write can be opted into. These adapters explicitly
// exclude guests, sending messages, invitations, edits and deletions.
pub(super) fn account_scope(name: &str, args: &Value, en: bool) -> Option<(String, String)> {
    let (field, default, zh, label) = match name {
        "calendar_create_event" => (
            "calendar_id",
            "primary",
            "添加日程，不邀请他人",
            "Create events without inviting guests",
        ),
        "tasks_create" => ("list_id", "@default", "添加待办", "Add tasks"),
        "docs_create" => (
            "folder_id",
            "root",
            "新建空白文档",
            "Create blank documents",
        ),
        "gmail_draft" => ("to", "", "保存邮件草稿，不发送", "Save unsent drafts"),
        _ => return None,
    };
    let dest = args[field].as_str().unwrap_or(default);
    let title = if en { label } else { zh };
    Some((dest.to_owned(), format!("{title} ({dest})")))
}

// Store only the bounded normalized scope on a rule. The authoritative
// proposal, including its exact arguments, remains in the Jobs table.
pub(super) fn offer(
    state: &State,
    mut proposal: Value,
    kind: &str,
    id: &str,
    revision: &str,
    scope: Option<(String, String)>,
) -> Value {
    proposal["expires_at"] = json!(now() + 900_000);
    proposal["connection_revision"] = json!(revision);
    proposal["can_remember"] = json!(scope.is_some());
    if let Some((bound, label)) = scope {
        let signature = Sha256::digest(json!([1, revision, proposal["name"], bound]).to_string());
        let grant = format!("{kind}-{id}-{}", auth::hex(&signature));
        let db = state.store.snapshot();
        proposal["epoch"] = db
            .get(Table::Preferences, &key(&grant))
            .map(|r| r["epoch"].clone())
            .unwrap_or_default();
        proposal["permission_id"] = json!(grant);
        proposal["scope"] = json!(label);
    }
    proposal
}

pub(super) fn valid(state: &State, proposal: &Value, automatic: bool) -> bool {
    if proposal["expires_at"]
        .as_u64()
        .is_none_or(|n| u128::from(n) <= now())
    {
        return false;
    }
    current(&state.store.snapshot(), proposal, automatic)
}

pub(super) fn current(db: &ulemi_store::StoreSnapshot, proposal: &Value, automatic: bool) -> bool {
    if !desk_tools::current_focus(db, proposal) {
        return false;
    }
    let Some(id) = proposal["permission_id"].as_str() else {
        return !automatic;
    };
    match db.get(Table::Preferences, &key(id)) {
        Some(r) => {
            r["epoch"] == proposal["epoch"]
                && (!automatic
                    || r["enabled"] == true && r["revision"] == proposal["connection_revision"])
        }
        None => !automatic && proposal["epoch"].is_null(),
    }
}

// Run after success. Guard both the connection and the previous rule so that
// recording last use cannot restore a concurrently revoked authorization.
pub(super) async fn record(state: &State, row: &Value, connection_key: String) -> bool {
    let Some(id) = row["permission_id"].as_str() else {
        return false;
    };
    let grant_key = key(id);
    for _ in 0..8 {
        let (connection, old) = {
            let db = state.store.snapshot();
            if !desk_tools::current_focus(&db, row) {
                return false;
            }
            let Some(c) = db
                .get(Table::Preferences, &connection_key)
                .filter(|c| c["revision"] == row["connection_revision"])
            else {
                return false;
            };
            (c.clone(), db.get(Table::Preferences, &grant_key).cloned())
        };
        let prior = old.as_ref().unwrap_or(&Value::Null);
        if prior["epoch"] != row["epoch"] || row["automatic"] == true && prior["enabled"] != true {
            return false;
        }
        let stamp = now();
        let first = if prior["enabled"] == true {
            prior["at"].clone()
        } else {
            json!(stamp)
        };
        let value = json!({"id":id,"enabled":true,"name":row["name"],"scope":row["scope"],"revision":row["connection_revision"],
            "epoch":row["epoch"],"at":first,"last_used":stamp});
        match state
            .store
            .write(Mutation {
                guards: vec![
                    Guard::Expected(Table::Preferences, connection_key.clone(), Some(connection)),
                    Guard::Expected(Table::Preferences, grant_key.clone(), old),
                ],
                changes: vec![Change(Table::Preferences, grant_key.clone(), Some(value))],
                ..Mutation::default()
            })
            .await
        {
            Ok(_) => return true,
            Err(Error::Conflict) => continue,
            _ => return false,
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn grants_are_scoped_to_connection_target_and_workspace() {
        let directory = tempfile::tempdir().unwrap();
        let registry = Store::open(directory.path().join("accounts.redb"), 32).unwrap();
        let guest = |id: &str| {
            State::guest(
                Store::open(directory.path().join(id), 32).unwrap(),
                provider::GuestLimits::new(registry.clone(), id.to_owned()),
            )
            .provider_storage(directory.path().join(format!("{id}.key")))
            .unwrap()
        };
        let a = guest("a");
        let b = guest("b");
        let secret = json!({"access":"private-fixture-token"});
        let boxed = a.providers.protect("calendar/v1", &secret).unwrap();
        assert!(!boxed.to_string().contains("private-fixture-token"));
        assert_eq!(
            a.providers.unprotect("calendar/v1", &boxed).unwrap(),
            secret
        );
        assert!(a.providers.unprotect("drive/v1", &boxed).is_err());
        assert!(b.providers.unprotect("calendar/v1", &boxed).is_err());

        let c = connections::key("calendar");
        a.store
            .write(Mutation {
                changes: vec![Change(
                    Table::Preferences,
                    c.clone(),
                    Some(json!({"revision":"r1"})),
                )],
                ..Mutation::default()
            })
            .await
            .unwrap();
        let propose = |calendar: &str, rev: &str| {
            let name = "calendar_create_event";
            let args = json!({"calendar_id":calendar});
            offer(
                &a,
                json!({"name":name}),
                "account",
                "calendar",
                rev,
                account_scope(name, &args, false),
            )
        };
        let first = propose("primary", "r1");
        assert!(valid(&a, &first, false));
        assert!(!valid(&a, &first, true));
        assert!(record(&a, &first, c.clone()).await);
        assert!(valid(&a, &first, true));
        assert!(!valid(&b, &first, true));
        assert!(!valid(&a, &propose("work", "r1"), true));
        assert!(!valid(&a, &propose("primary", "r2"), true));
        let mut expired = first.clone();
        expired["expires_at"] = json!(now() - 1);
        assert!(!valid(&a, &expired, true));
        assert!(!valid(&a, &expired, false));
        for unsafe_tool in [
            "github_comment",
            "github_create_issue",
            "gmail_send",
            "docs_append",
            "unknown",
        ] {
            assert!(account_scope(unsafe_tool, &json!({}), true).is_none());
        }
        let id = first["permission_id"].as_str().unwrap().to_owned();
        assert!(identifier(&id));
        revoke(Extract(a.clone()), Path(id)).await.unwrap();
        assert!(!valid(&a, &first, false));
        assert!(!record(&a, &first, c.clone()).await);
        let renewed = propose("primary", "r1");
        assert!(record(&a, &renewed, c).await);
        assert!(valid(&a, &renewed, true));
        assert!(!valid(&a, &first, true));
    }
}
