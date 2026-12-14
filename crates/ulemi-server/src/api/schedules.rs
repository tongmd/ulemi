//! User-approved recurring app actions. The timer never interprets a new prompt.
use super::*;
use serde::Serialize;
use ulemi_store::StoreSnapshot;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Create {
    request_id: String,
    action: String,
    expected_version: u64,
    first_at: u64,
    interval_ms: u64,
    confirmed: bool,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Update {
    enabled: bool,
}

#[derive(Serialize, Deserialize)]
struct Schedule {
    id: String,
    app_id: String,
    action: String,
    prompt: String,
    approved: Value,
    expected_version: u64,
    first_at: u64,
    interval_ms: u64,
    enabled: bool,
    next_at: u64,
    last_at: Option<u64>,
    retry_unless_present: Option<String>,
}

fn prefix_root() -> String {
    format!("schedule/{ACCOUNT}/")
}

fn prefix(app: &str) -> String {
    format!("{}{app}/", prefix_root())
}

fn read(raw: &Value) -> Api<Schedule> {
    serde_json::from_value(raw.clone()).map_err(|_| Error::Storage.into())
}

fn app_row<'a>(db: &'a StoreSnapshot, app: &str) -> Api<&'a Value> {
    if !identifier(app) {
        return Err(Fault::bad("Invalid app ID"));
    }
    db.get(Table::Apps, &account_key(app))
        .ok_or_else(Fault::missing)
}

fn approved(app: &Value, action: &str, version: u64) -> Api<Value> {
    if app["version"].as_u64() != Some(version) {
        return Err(Error::Conflict.into());
    }
    let plan = workflow::resolve(&app["spec"], action).map_err(Fault::bad)?;
    if matches!(plan.steps.first(), Some(ulemi_core::Step::Selected {})) {
        return Err(Fault::bad("This action needs a live selection"));
    }
    Ok(json!(plan))
}

impl Schedule {
    fn current(&self, app: &Value) -> bool {
        approved(app, &self.action, self.expected_version).is_ok_and(|plan| plan == self.approved)
    }

    fn request_id(&self, slot: u64) -> String {
        format!("sched-{}-{slot}", self.id)
    }

    fn last_job<'a>(&self, db: &'a StoreSnapshot) -> Option<&'a Value> {
        let rid = self.request_id(self.last_at?);
        db.get(Table::Jobs, &format!("turn/{}/{rid}", self.app_id))
    }

    fn view(&self, db: &StoreSnapshot, app: &Value) -> Value {
        let stale = !self.current(app);
        let active = self.enabled && !stale;
        let job = self.last_job(db);
        let last = self.last_at.map(|slot| self.request_id(slot));
        let status = job.map(|row| &row["status"]).cloned().unwrap_or_else(|| {
            if self.last_at.is_none() {
                Value::Null
            } else if self.retry_unless_present.is_some() && active {
                json!("queued")
            } else {
                json!("interrupted")
            }
        });
        json!({
            "id":self.id, "app_id":self.app_id, "action":self.action, "prompt":self.prompt,
            "expected_version":self.expected_version, "first_at":self.first_at,
            "interval_ms":self.interval_ms, "enabled":active, "stale":stale,
            "next_at":active.then_some(self.next_at), "last_at":self.last_at,
            "last_request_id":last, "last_job_id":job.and_then(|v| v.get("id")),
            "last_status":status
        })
    }

    // Preserve the user's first instant as the phase, even after a late wake.
    fn slot(&self, at: u64) -> u64 {
        at - (at - self.first_at) % self.interval_ms
    }
}

pub(super) async fn list(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Json<Value>> {
    let db = state.store.snapshot();
    let app = app_row(&db, &id)?;
    let rows = db
        .prefix(Table::Preferences, &prefix(&id))
        .map(|(_, raw)| Ok(read(raw)?.view(&db, app)))
        .collect::<Api<Vec<_>>>()?;
    Ok(Json(Value::Array(rows)))
}

pub(super) async fn create(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(input): Json<Create>,
) -> Api<Json<Value>> {
    if !input.confirmed
        || !identifier(&input.request_id)
        || !identifier(&input.action)
        || input.first_at == 0
        || input.interval_ms < 60_000
        || input.first_at.saturating_add(input.interval_ms) > 8_640_000_000_000_000
    {
        return Err(Fault::bad(
            "Confirm the action and choose a valid start and interval of at least one minute",
        ));
    }
    let version = input.expected_version;
    let plan = approved(
        app_row(&state.store.snapshot(), &id)?,
        &input.action,
        version,
    )?;
    let schedule = Schedule {
        id: new_id(),
        app_id: id.clone(),
        action: input.action,
        prompt: plan["label"].as_str().ok_or(Error::Storage)?.to_owned(),
        approved: plan,
        expected_version: version,
        first_at: input.first_at,
        interval_ms: input.interval_ms,
        enabled: true,
        next_at: input.first_at,
        last_at: None,
        retry_unless_present: None,
    };
    let path = prefix(&id);
    let key = format!("{path}{}", schedule.id);
    let receipt = state
        .store
        .write(Mutation {
            guards: vec![
                Guard::Version(account_key(&id), version),
                Guard::Missing(Table::Preferences, key.clone()),
            ],
            changes: vec![Change(Table::Preferences, key, Some(json!(schedule)))],
            receipt: Some((format!("{path}{}", input.request_id), json!(schedule.id))),
        })
        .await?
        .ok_or(Error::Storage)?;
    let db = state.store.snapshot();
    let key = format!("{path}{}", receipt.as_str().ok_or(Error::Storage)?);
    let saved = read(db.get(Table::Preferences, &key).ok_or(Error::Missing)?)?;
    if saved.approved != schedule.approved
        || saved.expected_version != version
        || saved.first_at != input.first_at
        || saved.interval_ms != input.interval_ms
    {
        return Err(Error::Conflict.into());
    }
    Ok(Json(saved.view(&db, app_row(&db, &id)?)))
}

fn lookup(store: &Store, app: &str, id: &str) -> Api<(String, Value)> {
    if !identifier(app) || !identifier(id) {
        return Err(Fault::bad("Invalid schedule ID"));
    }
    let key = format!("{}{id}", prefix(app));
    let raw = store
        .snapshot()
        .get(Table::Preferences, &key)
        .cloned()
        .ok_or(Error::Missing)?;
    Ok((key, raw))
}

fn change(key: String, old: Value, new: Option<&Schedule>) -> Mutation {
    let mut guards = vec![Guard::Expected(Table::Preferences, key.clone(), Some(old))];
    if let Some(s) = new.filter(|s| s.enabled) {
        guards.push(Guard::Version(account_key(&s.app_id), s.expected_version));
    }
    Mutation {
        guards,
        changes: vec![Change(Table::Preferences, key, new.map(|s| json!(s)))],
        ..Mutation::default()
    }
}

pub(super) async fn update(
    Extract(state): Extract<State>,
    Path((app, id)): Path<(String, String)>,
    Json(input): Json<Update>,
) -> Api<Json<Value>> {
    let (key, old) = lookup(&state.store, &app, &id)?;
    let mut s = read(&old)?;
    if input.enabled && !s.current(app_row(&state.store.snapshot(), &app)?) {
        return Err(Error::Conflict.into());
    }
    if s.enabled != input.enabled {
        s.enabled = input.enabled;
        s.retry_unless_present = None;
        let at = now() as u64;
        if s.enabled && s.next_at <= at {
            s.next_at = s.slot(at) + s.interval_ms;
        }
        state.store.write(change(key, old, Some(&s))).await?;
    }
    let db = state.store.snapshot();
    Ok(Json(s.view(&db, app_row(&db, &app)?)))
}

pub(super) async fn remove(
    Extract(state): Extract<State>,
    Path((app, id)): Path<(String, String)>,
) -> Api<StatusCode> {
    let (key, old) = lookup(&state.store, &app, &id)?;
    state.store.write(change(key, old, None)).await?;
    Ok(StatusCode::NO_CONTENT)
}

// Claim one slot before dispatch. A crash between this write and agent::start
// leaves a pending slot with the *same* durable turn ID. The job reservation
// itself acknowledges dispatch, so no second cross-table commit is required.
async fn dispatch(state: State, key: String, at: u64) -> Api<()> {
    let old = state
        .store
        .snapshot()
        .get(Table::Preferences, &key)
        .cloned()
        .ok_or(Error::Missing)?;
    let mut s = read(&old)?;
    let slot = {
        let db = state.store.snapshot();
        if !s.enabled || !s.current(app_row(&db, &s.app_id)?) {
            return Ok(());
        }
        let job = s.last_job(&db);
        if job.is_some_and(|j| j["status"] == "running" || j["status"] == "queued") {
            return Ok(());
        }
        if s.retry_unless_present.is_some() && job.is_none() {
            s.last_at.ok_or(Error::Storage)?
        } else if s.next_at <= at {
            // Coalesce downtime into a single latest due slot, never a burst.
            let slot = s.slot(at);
            s.next_at = slot + s.interval_ms;
            s.last_at = Some(slot);
            s.retry_unless_present = Some(format!("turn/{}/{}", s.app_id, s.request_id(slot)));
            slot
        } else {
            return Ok(());
        }
    };
    state
        .store
        .write(change(key.clone(), old, Some(&s)))
        .await?;
    let turn = agent::Turn {
        request_id: s.request_id(slot),
        prompt: s.prompt.clone(),
        context: Value::Null,
        action: Some(s.action.clone()),
        expected_version: Some(s.expected_version),
    };
    if let Err(err) = agent::start(state.active(), s.app_id.clone(), turn).await {
        if err.0 != StatusCode::SERVICE_UNAVAILABLE {
            let claimed = json!(s);
            s.retry_unless_present = None;
            state.store.write(change(key, claimed, Some(&s))).await?;
        }
        return Err(err);
    }
    Ok(())
}

pub(super) fn spawn(state: State) {
    tokio::spawn(async move {
        let mut timer = tokio::time::interval(Duration::from_secs(1));
        timer.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
        loop {
            timer.tick().await;
            let at = now() as u64;
            let due: Vec<_> = {
                let db = state.store.snapshot();
                db.prefix(Table::Preferences, &prefix_root())
                    .filter(|(_, row)| {
                        row["enabled"] == true
                            && (row["next_at"].as_u64().is_some_and(|t| t <= at)
                                || row["retry_unless_present"]
                                    .as_str()
                                    .is_some_and(|key| db.get(Table::Jobs, key).is_none()))
                    })
                    .filter(|(_, row)| {
                        row["app_id"]
                            .as_str()
                            .and_then(|id| db.get(Table::Apps, &account_key(id)))
                            .is_some_and(|app| app["version"] == row["expected_version"])
                    })
                    .map(|(k, _)| k.to_owned())
                    .collect()
            };
            let mut running = tokio::task::JoinSet::new();
            for key in due {
                if running.len() >= 8 {
                    let _ = running.join_next().await;
                }
                running.spawn(dispatch(state.clone(), key, at));
            }
            while running.join_next().await.is_some() {}
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn setup() -> (tempfile::TempDir, State) {
        let _ = rustls_rustcrypto::provider().install_default();
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(dir.path().join("test.redb"), 128).unwrap();
        put_app(&store, 1).await;
        (dir, State::new(store, None))
    }

    async fn put_app(store: &Store, version: u64) {
        let app =
            json!({"id":"pack","version":version,"spec":ulemi_core::demo("packing",true).unwrap()});
        store
            .write(Mutation {
                changes: vec![Change(Table::Apps, account_key("pack"), Some(app))],
                ..Mutation::default()
            })
            .await
            .unwrap();
    }

    fn input() -> Create {
        Create {
            request_id: "new".into(),
            action: "remaining".into(),
            expected_version: 1,
            first_at: 10_000,
            interval_ms: 60_000,
            confirmed: true,
        }
    }

    async fn submit(state: &State, body: Create) -> Api<Value> {
        create(Extract(state.clone()), Path("pack".into()), Json(body))
            .await
            .map(|v| v.0)
    }

    #[tokio::test]
    async fn approval_requires_an_unchanged_action_without_live_selection() {
        let (_dir, state) = setup().await;
        let row = submit(&state, input()).await.unwrap();
        let (_, raw) = lookup(&state.store, "pack", row["id"].as_str().unwrap()).unwrap();
        let schedule = read(&raw).unwrap();
        let mut app = app_row(&state.store.snapshot(), "pack").unwrap().clone();
        assert!(schedule.current(&app));
        app["spec"]["actions"][0]["steps"][0] = json!({"op":"checked","field":"items"});
        assert!(approved(&app, "remaining", 1).is_ok());
        assert!(!schedule.current(&app));
        app["spec"]["actions"][0]["steps"][0] = json!({"op":"selected"});
        assert!(workflow::resolve(&app["spec"], "remaining").is_ok());
        assert!(approved(&app, "remaining", 1).is_err());
    }

    #[tokio::test]
    async fn consent_idempotency_pause_and_stale_versions() {
        let (_dir, state) = setup().await;
        for invalid in [
            Create {
                confirmed: false,
                ..input()
            },
            Create {
                interval_ms: 59_999,
                ..input()
            },
            Create {
                action: "unknown".into(),
                ..input()
            },
            Create {
                expected_version: 2,
                ..input()
            },
        ] {
            assert!(submit(&state, invalid).await.is_err());
        }
        let (a, b) = tokio::join!(submit(&state, input()), submit(&state, input()));
        let row = a.unwrap();
        assert_eq!(row, b.unwrap());
        assert!(
            submit(
                &state,
                Create {
                    interval_ms: 120_000,
                    ..input()
                }
            )
            .await
            .is_err()
        );
        let id = row["id"].as_str().unwrap();
        let key = format!("{}{id}", prefix("pack"));
        let target = || Path(("pack".into(), id.to_owned()));
        let toggle = |enabled| update(Extract(state.clone()), target(), Json(Update { enabled }));
        assert_eq!(toggle(false).await.unwrap().0["enabled"], false);
        dispatch(state.clone(), key.clone(), 80_000).await.unwrap();
        assert!(
            state
                .store
                .snapshot()
                .prefix(Table::Jobs, "turn/")
                .next()
                .is_none()
        );
        let before = now() as u64;
        let next = toggle(true).await.unwrap().0["next_at"].as_u64().unwrap();
        assert!(next > before && (next - 10_000).is_multiple_of(60_000));
        put_app(&state.store, 2).await;
        dispatch(state.clone(), key.clone(), next).await.unwrap();
        let rows = list(Extract(state.clone()), Path("pack".into()))
            .await
            .unwrap()
            .0;
        assert_eq!(rows[0]["stale"], true);
        assert_eq!(rows[0]["enabled"], false);
        assert!(toggle(true).await.is_err());
        assert!(
            state
                .store
                .snapshot()
                .prefix(Table::Jobs, "turn/")
                .next()
                .is_none()
        );
        assert_eq!(
            remove(Extract(state.clone()), target()).await.unwrap(),
            StatusCode::NO_CONTENT
        );
        assert!(
            state
                .store
                .snapshot()
                .get(Table::Preferences, &key)
                .is_none()
        );
    }

    #[tokio::test]
    async fn concurrent_wakes_and_retry_issue_one_turn_and_one_note() {
        let (_dir, state) = setup().await;
        let row = submit(&state, input()).await.unwrap();
        let key = format!("{}{}", prefix("pack"), row["id"].as_str().unwrap());
        // A busy worker pool leaves a durable claim, without a tool invocation.
        let permits = state
            .workers
            .clone()
            .try_acquire_many_owned(state.workers.available_permits() as u32)
            .unwrap();
        let err = dispatch(state.clone(), key.clone(), 195_000)
            .await
            .unwrap_err();
        assert_eq!(err.0, StatusCode::SERVICE_UNAVAILABLE);
        drop(permits);
        let mut wakes = tokio::task::JoinSet::new();
        for _ in 0..16 {
            wakes.spawn(dispatch(state.clone(), key.clone(), 196_000));
        }
        while let Some(result) = wakes.join_next().await {
            result.unwrap().unwrap();
        }
        tokio::time::timeout(Duration::from_secs(5), async {
            loop {
                let rows = list(Extract(state.clone()), Path("pack".into()))
                    .await
                    .unwrap()
                    .0;
                let row = &rows[0];
                assert_eq!(row["last_at"], 190_000);
                assert_eq!(row["next_at"], 250_000);
                if row["last_status"] != "running" {
                    assert_eq!(row["last_status"], "done");
                    assert_eq!(row["last_job_id"], row["last_request_id"]);
                    break;
                }
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .unwrap();
        dispatch(state.clone(), key, 197_000).await.unwrap();
        let db = state.store.snapshot();
        assert_eq!(db.prefix(Table::Jobs, "turn/pack/").count(), 1);
        assert_eq!(
            db.prefix(Table::Records, &format!("{}note.", app_prefix("pack")))
                .count(),
            1
        );
    }
}
