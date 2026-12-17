//! User-approved recurring app actions. The timer never interprets a new prompt.
use super::*;
use serde::Serialize;
use ulemi_store::StoreSnapshot;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Create {
    publication: Option<Value>,
    preview: Option<String>,
    request_id: String,
    action: String,
    expected_version: u64,
    first_at: u64,
    interval_ms: u64,
    confirmed: bool,
    topic: Option<String>,
    time_zone: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Update {
    enabled: bool,
}

#[derive(Serialize, Deserialize)]
struct Schedule {
    #[serde(skip_serializing_if = "Option::is_none")]
    publication: Option<Value>,
    id: String,
    app_id: String,
    action: String,
    prompt: String,
    approved: Value,
    expected_version: u64,
    first_at: u64,
    interval_ms: u64,
    topic: Option<String>,
    time_zone: Option<String>,
    enabled: bool,
    next_at: u64,
    last_at: Option<u64>,
    #[serde(default)]
    manual_retry: bool,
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

fn publication<'a>(db: &'a StoreSnapshot, path: &'a str) -> Option<&'a Value> {
    db.prefix(Table::Preferences, path)
        .map(|(_, row)| row)
        .filter(|row| row["publication"].is_object())
        .max_by_key(|row| row["expected_version"].as_u64())
}

// A public post is one host-owned step. Carry only the immediately preceding
// approval, in the same transaction as the edit. Restoring removed behavior
// must never revive a lapsed grant.
pub(super) fn retain_publication(
    state: &State,
    id: &str,
    version: u64,
    spec: &AppSpec,
    update: &mut Mutation,
) {
    let (Some(site), AppSpec::Html { actions, .. }) = (&state.publisher, spec) else {
        return;
    };
    if version == 0
        || !actions
            .iter()
            .any(|a| matches!(a.steps.as_slice(), [ulemi_core::Step::DailyPost { .. }]))
    {
        return;
    }
    let db = state.store.snapshot();
    let path = prefix(id);
    let prior = publication(&db, &path);
    let key = match prior.and_then(|s| s["id"].as_str()) {
        Some(sid) => format!("{path}{sid}"),
        None => format!("{path}post-{version}"),
    };
    // A concurrent approval, pause or timer claim must not be overwritten.
    update.guards.push(Guard::Expected(
        Table::Preferences,
        key.clone(),
        prior.cloned(),
    ));
    if let Some(raw) = prior
        && raw["expected_version"] == version
        && raw["publication"] == site.view()
        && let Some(action) = actions.iter().find(|a| raw["action"] == a.id)
        && raw["approved"]["steps"] == json!(action.steps)
    {
        let mut next = raw.clone();
        next["expected_version"] = json!(version + 1);
        next["approved"] = json!(action);
        next["prompt"] = json!(action.label);
        update
            .changes
            .push(Change(Table::Preferences, key, Some(next)));
    }
}

// Order unread results newest first. These are pointers into the immutable
// job history. Displaying one batch never acknowledges a different one.
fn results(app: &str, id: &str) -> String {
    format!("schedule/{ACCOUNT}/{app}/{id}/")
}

fn unread(path: &str, slot: u64) -> String {
    format!("{path}unread/{:020}", u64::MAX - slot)
}

// The same transaction that finishes a run publishes its result. An empty
// paper check updates the receipt but must not displace the last delivery.
pub(super) fn publish(state: &State, app: &str, row: &Value, changes: &mut Vec<Change>) {
    let (Some(id), Some(slot)) = (
        row["context"]["schedule"].as_str(),
        row["context"]["slot"].as_u64(),
    ) else {
        return;
    };
    if row["status"] != "done" || !identifier(id) {
        return;
    }
    let db = state.store.snapshot();
    let Some(schedule) = db
        .get(Table::Preferences, &format!("{}{id}", prefix(app)))
        .and_then(|raw| read(raw).ok())
    else {
        return;
    };
    let items = row["sources"].as_array().map_or(0, Vec::len);
    if schedule.last_at != Some(slot)
        || row["id"] != schedule.request_id(slot)
        || (schedule.topic.is_some() && items == 0)
    {
        return;
    }
    let path = results(app, id);
    let batch = json!({"job_id":row["id"],"slot":slot,"at":row["finished"],"items":items});
    changes.push(Change(
        Table::Activity,
        format!("{path}latest"),
        Some(batch.clone()),
    ));
    changes.push(Change(Table::Activity, unread(&path, slot), Some(batch)));
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Slot {
    slot: u64,
}

pub(super) async fn mark_read(
    Extract(state): Extract<State>,
    Path((app, id)): Path<(String, String)>,
    Json(input): Json<Slot>,
) -> Api<Json<Value>> {
    let (key, _) = lookup(&state.store, &app, &id)?;
    let target = unread(&results(&app, &id), input.slot);
    // Deleting this exact slot is idempotent under concurrent device reads.
    // The schedule row itself is also a guard on an in-flight workflow.
    // Editing that row to mark a result read would cancel the next check.
    if state
        .store
        .snapshot()
        .get(Table::Activity, &target)
        .is_some()
    {
        state
            .store
            .write(Mutation {
                guards: vec![Guard::Present(Table::Preferences, key.clone())],
                changes: vec![Change(Table::Activity, target, None)],
                ..Mutation::default()
            })
            .await?;
    }
    let db = state.store.snapshot();
    let s = read(db.get(Table::Preferences, &key).ok_or(Error::Missing)?)?;
    Ok(Json(s.view(&state, &db, app_row(&db, &app)?)))
}

impl Schedule {
    // Two devices can pick different first dates for the same daily or weekly
    // watch. Compare the local clock (and weekday), including across DST.
    fn start_key(&self) -> u64 {
        use chrono::Offset;
        if self.topic.is_none() || !matches!(self.interval_ms, 86_400_000 | 604_800_000) {
            return self.first_at;
        }
        let mut start = self.first_at as i64;
        if let Some(zone) = self
            .time_zone
            .as_ref()
            .and_then(|z| z.parse::<chrono_tz::Tz>().ok())
            && let Some(at) = chrono::DateTime::from_timestamp_millis(start)
        {
            start += i64::from(at.with_timezone(&zone).offset().fix().local_minus_utc()) * 1000;
        }
        start.rem_euclid(self.interval_ms as i64) as u64
    }

    fn watch_key(&self) -> Option<String> {
        use sha2::{Digest, Sha256};
        let topic = self.topic.as_ref()?;
        let key = json!([
            self.expected_version,
            self.action,
            topic,
            self.time_zone,
            self.interval_ms,
            self.start_key()
        ]);
        let digest = auth::hex(&Sha256::digest(key.to_string()));
        Some(format!(
            "paper-watch/{}active/{digest}",
            app_prefix(&self.app_id)
        ))
    }

    fn current(&self, state: &State, app: &Value) -> bool {
        self.publication.as_ref().is_none_or(|p| {
            state
                .publisher
                .as_ref()
                .is_some_and(|site| *p == site.view())
        }) && approved(app, &self.action, self.expected_version)
            .is_ok_and(|plan| plan == self.approved)
    }

    fn request_id(&self, slot: u64) -> String {
        let suffix = if self.manual_retry { "-retry" } else { "" };
        format!("sched-{}-{slot}{suffix}", self.id)
    }

    fn job_key(&self, slot: u64) -> String {
        format!("turn/{}/{}", self.app_id, self.request_id(slot))
    }

    fn last_job<'a>(&self, db: &'a StoreSnapshot) -> Option<&'a Value> {
        db.get(Table::Jobs, &self.job_key(self.last_at?))
    }

    fn retryable(&self, job: &Value) -> bool {
        let Some(slot) = self.last_at else {
            return false;
        };
        if self.manual_retry
            || self.next_at <= now() as u64
            || self.topic.is_none()
            || self.publication.is_some()
            || !matches!(job["status"].as_str(), Some("failed" | "interrupted"))
            || job["id"] != self.request_id(slot)
            || job["app_id"] != self.app_id
            || job["version"] != self.expected_version
            || job["action"] != self.action
            || job["context"]["schedule"] != self.id
            || job["context"]["slot"] != slot
        {
            return false;
        }
        // Pinned searches skip set_field. Only a final save_note commits
        // the local digest atomically with the per-subscription DOI claims.
        let Some((source, rest)) = self.approved["steps"]
            .as_array()
            .and_then(|steps| steps.split_first())
        else {
            return false;
        };
        source["op"] == "search_papers"
            && rest.iter().enumerate().all(|(i, step)| {
                step["op"] == "set_field" || (step["op"] == "save_note" && i + 1 == rest.len())
            })
    }

    fn view(&self, state: &State, db: &StoreSnapshot, app: &Value) -> Value {
        let stale = !self.current(state, app);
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
        let path = results(&self.app_id, &self.id);
        let pending = db
            .prefix(Table::Activity, &format!("{path}unread/"))
            .next()
            .map(|(_, b)| b.clone());
        let batch = pending
            .as_ref()
            .or_else(|| db.get(Table::Activity, &format!("{path}latest")));
        json!({
            "unread":pending.is_some(),"batch":batch,
            "last_checked_at":job.and_then(|j|j.get("finished")),
            "new_items":job.and_then(|j|j["sources"].as_array()).map_or(0,Vec::len),
            "id":self.id, "app_id":self.app_id, "action":self.action, "prompt":self.prompt,
            "title":app["spec"]["title"],"topic":self.topic,"time_zone":self.time_zone,
            "expected_version":self.expected_version, "first_at":self.first_at,
            "interval_ms":self.interval_ms, "enabled":active, "stale":stale,
            "next_at":active.then_some(self.next_at), "last_at":self.last_at,
            "last_request_id":last, "last_job_id":job.and_then(|v| v.get("id")),
            "last_status":status, "can_retry":active && job.is_some_and(|j| self.retryable(j))
        })
    }

    // Calendar repeats follow local wall time. At a DST fold take the
    // earlier instant; at a missing hour advance to the first valid minute.
    fn window(&self, at: u64) -> (u64, u64) {
        use chrono::{DateTime, TimeZone};
        let base = at - (at - self.first_at) % self.interval_ms;
        let fixed = (base, base + self.interval_ms);
        if !matches!(self.interval_ms, 86_400_000 | 604_800_000) {
            return fixed;
        }
        let Some(tz) = self
            .time_zone
            .as_ref()
            .and_then(|z| z.parse::<chrono_tz::Tz>().ok())
        else {
            return fixed;
        };
        let Some(first) = DateTime::from_timestamp_millis(self.first_at as i64) else {
            return fixed;
        };
        let start = first.with_timezone(&tz).naive_local();
        let days = (self.interval_ms / 86_400_000) as i64;
        let instant = |n: i64| {
            if n == 0 {
                return Some(self.first_at);
            }
            let day = start.checked_add_signed(chrono::Duration::try_days(days * n)?)?;
            (0..=180).find_map(|m| {
                let t = day.checked_add_signed(chrono::Duration::minutes(m))?;
                tz.from_local_datetime(&t)
                    .earliest()
                    .map(|t| t.timestamp_millis() as u64)
            })
        };
        let n = ((at - self.first_at) / self.interval_ms) as i64;
        for k in (n - 1).max(0)..=n + 1 {
            if let (Some(a), Some(b)) = (instant(k), instant(k + 1))
                && a <= at
                && b > at
            {
                return (a, b);
            }
        }
        fixed
    }
}

pub(super) async fn all(Extract(state): Extract<State>) -> Api<Json<Value>> {
    let db = state.store.snapshot();
    let mut rows = Vec::new();
    for (_, raw) in db.prefix(Table::Preferences, &prefix_root()) {
        let s = read(raw)?;
        let Ok(app) = app_row(&db, &s.app_id) else {
            continue;
        };
        let mut row = s.view(&state, &db, app);
        if let Some(job) = s.last_job(&db) {
            row["summary"] = json!(
                job["answer"]
                    .as_str()
                    .or_else(|| job["error"].as_str())
                    .map(|v| v.chars().take(240).collect::<String>())
            );
        }
        rows.push(row);
    }
    rows.sort_by_key(|r| r["next_at"].as_u64().unwrap_or(u64::MAX));
    Ok(Json(Value::Array(rows)))
}

pub(super) async fn list(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Json<Value>> {
    let db = state.store.snapshot();
    let app = app_row(&db, &id)?;
    let rows = db
        .prefix(Table::Preferences, &prefix(&id))
        .map(|(_, raw)| Ok(read(raw)?.view(&state, &db, app)))
        .collect::<Api<Vec<_>>>()?;
    Ok(Json(Value::Array(rows)))
}

// Bind a second device's confirmation to the existing approval without
// touching its timer. A later replay after deletion must not recreate it.
async fn publication_receipt(
    state: &State,
    db: &StoreSnapshot,
    request: &str,
    saved: &Schedule,
) -> Api<()> {
    if let Some(id) = db.get(Table::Idempotency, request) {
        return if id.as_str() == Some(saved.id.as_str()) {
            Ok(())
        } else {
            Err(Error::Conflict.into())
        };
    }
    let key = format!("{}{}", prefix(&saved.app_id), saved.id);
    let receipt = state
        .store
        .write(Mutation {
            guards: vec![
                Guard::Version(account_key(&saved.app_id), saved.expected_version),
                Guard::Present(Table::Preferences, key),
            ],
            receipt: Some((request.into(), json!(saved.id))),
            ..Mutation::default()
        })
        .await?;
    if receipt != Some(json!(saved.id)) {
        return Err(Error::Conflict.into());
    }
    Ok(())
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
    let db = state.store.snapshot();
    let app = app_row(&db, &id)?;
    let plan = approved(app, &input.action, version)?;
    if let Some(ref zone) = input.time_zone
        && zone.parse::<chrono_tz::Tz>().is_err()
    {
        return Err(Fault::bad("Invalid time zone"));
    }
    let paper = plan["steps"][0]["op"] == "search_papers";
    let topic = input.topic.map(|v| v.trim().to_owned());
    if paper != topic.is_some()
        || topic
            .as_ref()
            .is_some_and(|v| v.is_empty() || v.len() > 400 || v.chars().any(char::is_control))
    {
        return Err(Fault::bad(
            "Confirm a fixed public search topic for this watch",
        ));
    }
    let post = plan["steps"][0]["op"] == "daily_post";
    let path = prefix(&id);
    let request = format!("{path}{}", input.request_id);
    let mut first = input.first_at;
    let mut previous = None;
    let mut preview_guard = None;
    if post {
        let site = state
            .publisher
            .as_ref()
            .ok_or_else(|| Fault::bad("No publication destination"))?;
        if input.publication != Some(site.view())
            || input.interval_ms != 86_400_000
            || input.time_zone.as_deref() != Some(site.time_zone.name())
        {
            return Err(Fault::bad(
                "Confirm the public destination and daily schedule",
            ));
        }
        if let Some(raw) = publication(&db, &path) {
            let existing = read(raw)?;
            if existing.current(&state, app) {
                if existing.approved != plan {
                    return Err(Error::Conflict.into());
                }
                publication_receipt(&state, &db, &request, &existing).await?;
                return Ok(Json(existing.view(&state, &db, app)));
            }
            previous = Some(raw.clone());
        }
        preview_guard = Some(diary::preview_guard(
            &db,
            site,
            now() as u64,
            input.first_at,
            input.preview.as_deref(),
        )?);
        first = site
            .next(
                plan["steps"][0]["at"].as_str().ok_or(Error::Storage)?,
                input.first_at,
            )
            .ok_or_else(|| Fault::bad("Invalid publishing time"))?;
    } else if input.publication.is_some() || input.preview.is_some() {
        return Err(Fault::bad("The selected action cannot publish"));
    }
    drop(db);
    let mut schedule = Schedule {
        publication: input.publication,
        topic,
        time_zone: input.time_zone,
        // All devices share one publication slot, even across revisions.
        id: if let Some(raw) = &previous {
            raw["id"].as_str().ok_or(Error::Storage)?.to_owned()
        } else if post {
            format!("post-{version}")
        } else {
            new_id()
        },
        app_id: id.clone(),
        action: input.action,
        prompt: plan["label"].as_str().ok_or(Error::Storage)?.to_owned(),
        approved: plan,
        expected_version: version,
        first_at: first,
        interval_ms: input.interval_ms,
        enabled: true,
        next_at: first,
        last_at: None,
        manual_retry: false,
        retry_unless_present: None,
    };
    if post {
        // Start the requested first delivery in the same transaction as approval.
        schedule.last_at = Some(input.first_at);
        schedule.retry_unless_present = Some(schedule.job_key(input.first_at));
    }
    let key = format!("{path}{}", schedule.id);
    let prune = previous
        .is_some()
        .then(|| (Table::Activity, results(&id, &schedule.id)));
    let mut insert = Mutation {
        guards: vec![
            Guard::Version(account_key(&id), version),
            Guard::Expected(Table::Preferences, key.clone(), previous),
        ],
        changes: vec![Change(Table::Preferences, key, Some(json!(schedule)))],
        receipt: Some((request.clone(), json!(schedule.id))),
    };
    insert.guards.extend(preview_guard);
    // Reserve the recurring watch with its row. Keep a random schedule ID so
    // removing and starting again cannot reuse an old run or seen-paper set.
    let watch = schedule.watch_key();
    if let Some(key) = &watch {
        insert
            .guards
            .push(Guard::Missing(Table::Idempotency, key.clone()));
        insert.changes.push(Change(
            Table::Idempotency,
            key.clone(),
            Some(json!(schedule.id)),
        ));
    }
    let mut creation = state
        .store
        .write_pruning(insert, prune.into_iter().collect())
        .await;
    if matches!(creation, Err(Error::Conflict))
        && let Some(key) = watch
    {
        // Bind this device's request to the winner without editing or resuming it.
        let winner = state
            .store
            .snapshot()
            .get(Table::Idempotency, &key)
            .cloned()
            .ok_or(Error::Conflict)?;
        creation = state
            .store
            .write(Mutation {
                guards: vec![
                    Guard::Version(account_key(&id), version),
                    Guard::Expected(Table::Idempotency, key, Some(winner.clone())),
                ],
                receipt: Some((request.clone(), winner)),
                ..Mutation::default()
            })
            .await;
    }
    let db = state.store.snapshot();
    let schedule_id = match creation {
        Ok(Some(receipt)) => receipt.as_str().ok_or(Error::Storage)?.to_owned(),
        Err(Error::Conflict) if post && app_row(&db, &id)?["version"] == version => {
            schedule.id.clone()
        }
        Err(e) => return Err(e.into()),
        _ => return Err(Error::Storage.into()),
    };
    let key = format!("{path}{schedule_id}");
    let saved = read(db.get(Table::Preferences, &key).ok_or(Error::Missing)?)?;
    if saved.approved != schedule.approved
        || saved.expected_version != version
        || saved.topic != schedule.topic
        || saved.time_zone != schedule.time_zone
        || saved.start_key() != schedule.start_key()
        || saved.publication != schedule.publication
        || saved.interval_ms != input.interval_ms
    {
        return Err(Error::Conflict.into());
    }
    if post {
        publication_receipt(&state, &db, &request, &saved).await?;
    }
    Ok(Json(saved.view(&state, &db, app_row(&db, &id)?)))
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

// Reserve one new attempt for the same clock slot. Dispatch uses the usual
// durable queue, so a disconnected client or a second device cannot replay it.
pub(super) async fn retry(
    Extract(state): Extract<State>,
    Path((app, id)): Path<(String, String)>,
    Json(input): Json<Slot>,
) -> Api<Json<Value>> {
    let (key, old) = lookup(&state.store, &app, &id)?;
    let mut s = read(&old)?;
    let db = state.store.snapshot();
    if s.last_at != Some(input.slot) || !s.enabled || !s.current(&state, app_row(&db, &app)?) {
        return Err(Error::Conflict.into());
    }
    if !s.manual_retry {
        let job = s
            .last_job(&db)
            .filter(|job| s.retryable(job))
            .ok_or(Error::Conflict)?;
        let original = s.job_key(input.slot);
        s.manual_retry = true;
        let pending = s.job_key(input.slot);
        s.retry_unless_present = Some(pending.clone());
        let mut claim = change(key.clone(), old, Some(&s));
        claim
            .guards
            .push(Guard::Expected(Table::Jobs, original, Some(job.clone())));
        claim.guards.push(Guard::Missing(Table::Jobs, pending));
        match state.store.write(claim).await {
            Ok(_) | Err(Error::Conflict) => (),
            Err(e) => return Err(e.into()),
        }
    }
    // A concurrent winner is a replay only for this exact slot.
    let db = state.store.snapshot();
    let saved = read(db.get(Table::Preferences, &key).ok_or(Error::Missing)?)?;
    let app = app_row(&db, &app)?;
    if !saved.manual_retry
        || saved.last_at != Some(input.slot)
        || !saved.enabled
        || !saved.current(&state, app)
    {
        return Err(Error::Conflict.into());
    }
    Ok(Json(saved.view(&state, &db, app)))
}

pub(super) async fn update(
    Extract(state): Extract<State>,
    Path((app, id)): Path<(String, String)>,
    Json(input): Json<Update>,
) -> Api<Json<Value>> {
    let (key, old) = lookup(&state.store, &app, &id)?;
    let mut s = read(&old)?;
    if input.enabled && !s.current(&state, app_row(&state.store.snapshot(), &app)?) {
        return Err(Error::Conflict.into());
    }
    if s.enabled != input.enabled {
        s.enabled = input.enabled;
        s.retry_unless_present = None;
        let at = now() as u64;
        if s.enabled && s.next_at <= at {
            s.next_at = s.window(at).1;
        }
        state.store.write(change(key, old, Some(&s))).await?;
    }
    let db = state.store.snapshot();
    Ok(Json(s.view(&state, &db, app_row(&db, &app)?)))
}

pub(super) async fn remove(
    Extract(state): Extract<State>,
    Path((app, id)): Path<(String, String)>,
) -> Api<StatusCode> {
    let (key, old) = lookup(&state.store, &app, &id)?;
    let watch = read(&old)?.watch_key();
    let mut delete = change(key, old, None);
    if let Some(key) = watch
        && state.store.snapshot().get(Table::Idempotency, &key) == Some(&json!(id))
    {
        delete.guards.push(Guard::Expected(
            Table::Idempotency,
            key.clone(),
            Some(json!(id)),
        ));
        delete.changes.push(Change(Table::Idempotency, key, None));
    }
    state
        .store
        .write_pruning(delete, vec![(Table::Activity, results(&app, &id))])
        .await?;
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
        if !s.enabled || !s.current(&state, app_row(&db, &s.app_id)?) {
            return Ok(());
        }
        let job = s.last_job(&db);
        if job.is_some_and(|j| j["status"] == "running" || j["status"] == "queued") {
            return Ok(());
        }
        if s.retry_unless_present.is_some() && job.is_none() && (!s.manual_retry || s.next_at > at)
        {
            s.last_at.ok_or(Error::Storage)?
        } else if s.next_at <= at {
            // Coalesce downtime into a single latest due slot, never a burst.
            let (slot, next) = s.window(at);
            s.next_at = next;
            s.last_at = Some(slot);
            s.manual_retry = false;
            s.retry_unless_present = Some(s.job_key(slot));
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
        context: json!({"schedule":s.id,"slot":slot}),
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

// Resolve the claimed slot again at execution. Only the stored approval
// supplies the topic; callers cannot inject a different query as app context.
pub(super) fn claim(
    db: &StoreSnapshot,
    app: &str,
    action: &str,
    context: &Value,
) -> Result<Option<(Guard, String, Option<String>)>, String> {
    let Some(id) = context["schedule"].as_str() else {
        return Ok(None);
    };
    let key = format!("{}{id}", prefix(app));
    let row = db
        .get(Table::Preferences, &key)
        .ok_or("Schedule was removed")?;
    if !identifier(id)
        || row["enabled"] != true
        || row["action"] != action
        || row["last_at"] != context["slot"]
        || !context["slot"].is_u64()
    {
        return Err("Schedule is no longer active".into());
    }
    Ok(Some((
        Guard::Expected(Table::Preferences, key, Some(row.clone())),
        id.to_string(),
        row["topic"].as_str().map(str::to_owned),
    )))
}

// The publishing destination is provisioned by the workspace operator, outside
// generated HTML. Bind both that destination and the exact action to the approval.
pub(super) fn check_publication(
    state: &State,
    app: &str,
    action: &str,
    context: &Value,
    destination: Value,
) -> Result<(), String> {
    let db = state.store.snapshot();
    let id = context["schedule"].as_str().ok_or("Missing approval")?;
    let row = db
        .get(Table::Preferences, &format!("{}{id}", prefix(app)))
        .ok_or("Approval removed")?;
    let s = read(row).map_err(|_| "Invalid approval")?;
    if s.publication != Some(destination)
        || !s.enabled
        || action != s.action
        || s.last_at != context["slot"].as_u64()
        || !app_row(&db, app).is_ok_and(|a| s.current(state, a))
    {
        return Err("Publication approval changed".into());
    }
    Ok(())
}

// Retry only a transient read failure, never the action or its storage effects.
// Recheck the original approved slot after the delay and before any network I/O.
pub(super) async fn paper_search<F: Future<Output = Result<Value, String>> + Send>(
    state: &State,
    app: &str,
    action: &str,
    context: &Value,
    query: &str,
    request: impl Fn() -> F,
) -> Result<Value, String> {
    let first = request().await;
    let Some(id) = context["schedule"].as_str() else {
        return first;
    };
    if !first.as_ref().is_err_and(|error| {
        matches!(
            error.as_str(),
            "fetch timed out"
                | "fetch interrupted"
                | "fetch failed"
                | "DNS lookup failed"
                | ulemi_tools::TRANSIENT_HTTP_ERROR
        )
    }) {
        return first;
    }
    tokio::time::sleep(Duration::from_millis(500)).await;
    {
        let db = state.store.snapshot();
        let key = format!("{}{id}", prefix(app));
        let schedule = db
            .get(Table::Preferences, &key)
            .and_then(|r| read(r).ok())
            .ok_or("Schedule was removed")?;
        if !schedule.enabled
            || schedule.action != action
            || schedule.topic.as_deref() != Some(query)
            || schedule.last_at.is_none()
            || schedule.last_at != context["slot"].as_u64()
            || !app_row(&db, app).is_ok_and(|a| schedule.current(state, a))
        {
            return Err("Schedule is no longer active".into());
        }
    }
    request().await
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
            publication: None,
            preview: None,
            time_zone: None,
            topic: None,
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

    const PREVIEW: &str = "小窗\n\n我想把风留给下一页。";

    fn site(author: &str, url: &str) -> Arc<publisher::Publisher> {
        Arc::new(publisher::Publisher {
            repository: "team/journal".into(),
            author: author.into(),
            url: url.into(),
            style: "brief".into(),
            time_zone: chrono_tz::Asia::Shanghai,
        })
    }

    fn draft(day: chrono::NaiveDate) -> Change {
        Change(
            Table::Preferences,
            diary::draft_key("Writer", day),
            Some(json!(PREVIEW)),
        )
    }

    #[tokio::test]
    async fn preview_must_match_the_site_day_even_within_clock_tolerance() {
        let (_dir, state) = setup().await;
        let writer = site("Writer", "https://example.org");
        let midnight = chrono::DateTime::parse_from_rfc3339("2030-01-02T00:00:00+08:00").unwrap();
        let day = midnight.date_naive();
        let at = midnight.timestamp_millis() as u64 + 10_000;
        // Even identical texts on consecutive dates do not authorize a different day.
        state
            .store
            .write(Mutation {
                changes: vec![draft(day.pred_opt().unwrap()), draft(day)],
                ..Mutation::default()
            })
            .await
            .unwrap();
        let db = state.store.snapshot();
        let valid = |first, text| diary::preview_guard(&db, &writer, at, first, text).is_ok();
        assert!(valid(at - 5_000, Some(PREVIEW)));
        assert!(!valid(at - 20_000, Some(PREVIEW)));
        assert!(!valid(at + 300_001, Some(PREVIEW)));
        assert!(!valid(at, None));
        assert!(!valid(at, Some("另一篇\n\n还没有预览。")));
        assert!(
            diary::preview_guard(
                &db,
                &site("Other", "https://example.org"),
                at,
                at,
                Some(PREVIEW)
            )
            .is_err()
        );
    }

    #[tokio::test]
    async fn changed_publisher_requires_fresh_approval_for_the_same_slot() {
        let (_dir, mut state) = setup().await;
        let app = json!({"id":"pack","version":1,"spec":{"mode":"html","title":"Journal",
            "html":"<p>Journal</p>","actions":[
                {"id":"other","label":"Other","steps":[{"op":"daily_post","at":"22:00"}]},
                {"id":"post","label":"Preview","steps":[{"op":"daily_post","at":"22:00"}]}]}});
        let today = chrono::DateTime::from_timestamp_millis(now() as i64)
            .unwrap()
            .with_timezone(&chrono_tz::Asia::Shanghai)
            .date_naive();
        state
            .store
            .write(Mutation {
                changes: vec![
                    Change(Table::Apps, account_key("pack"), Some(app)),
                    draft(today),
                ],
                ..Mutation::default()
            })
            .await
            .unwrap();
        let consent = |s: &State, id: &str| Create {
            publication: s.publisher.as_ref().map(|p| p.view()),
            preview: Some(PREVIEW.into()),
            expected_version: 1,
            action: "post".into(),
            request_id: id.into(),
            first_at: now() as u64,
            interval_ms: 86_400_000,
            time_zone: Some("Asia/Shanghai".into()),
            ..input()
        };
        state.publisher = Some(site("Writer", "https://example.org"));
        let original = submit(&state, consent(&state, "first")).await.unwrap();
        let other = Create {
            action: "other".into(),
            ..consent(&state, "second")
        };
        assert_eq!(
            submit(&state, other).await.unwrap_err().0,
            StatusCode::CONFLICT
        );
        for changed in [
            None,
            Some(site("Other", "https://example.org")),
            Some(site("Writer", "https://example.net")),
        ] {
            state.publisher = changed;
            let Json(rows) = all(Extract(state.clone())).await.unwrap();
            assert_eq!(rows[0]["stale"], true);
            assert_eq!(rows[0]["enabled"], false);
            assert!(rows[0]["next_at"].is_null());
            let key = format!("{}{}", prefix("pack"), original["id"].as_str().unwrap());
            dispatch(state.clone(), key, now() as u64).await.unwrap();
            assert!(
                state
                    .store
                    .snapshot()
                    .prefix(Table::Jobs, "turn/")
                    .next()
                    .is_none()
            );
        }
        let (a, b) = tokio::join!(
            submit(&state, consent(&state, "deviceA")),
            submit(&state, consent(&state, "deviceB"))
        );
        let approved = a.unwrap();
        assert_eq!(approved, b.unwrap());
        assert_eq!(approved["enabled"], true);
        assert_eq!(approved["id"], original["id"]);
        let Json(rows) = list(Extract(state.clone()), Path("pack".into()))
            .await
            .unwrap();
        assert_eq!(rows, json!([approved]));
        let target = || Path(("pack".into(), approved["id"].as_str().unwrap().to_owned()));
        let slot = approved["last_at"].as_u64().unwrap();
        record_job(&state, approved["id"].as_str().unwrap(), "interrupted").await;
        assert_eq!(
            retry(Extract(state.clone()), target(), Json(Slot { slot }))
                .await
                .unwrap_err()
                .0,
            StatusCode::CONFLICT
        );
        let paused = update(
            Extract(state.clone()),
            target(),
            Json(Update { enabled: false }),
        )
        .await
        .unwrap()
        .0;
        let yesterday = || Create {
            first_at: now() as u64 - 86_400_000,
            ..consent(&state, "deviceA")
        };
        assert_eq!(submit(&state, yesterday()).await.unwrap(), paused);
        assert_eq!(
            submit(&state, consent(&state, "deviceC")).await.unwrap(),
            paused
        );
        remove(Extract(state.clone()), target()).await.unwrap();
        assert!(submit(&state, yesterday()).await.is_err());
        for device in ["deviceA", "deviceB", "deviceC"] {
            assert_eq!(
                submit(&state, consent(&state, device)).await.unwrap_err().0,
                StatusCode::NOT_FOUND
            );
        }
        assert_eq!(all(Extract(state)).await.unwrap().0, json!([]));
    }

    #[test]
    fn local_morning_survives_both_dst_changes() {
        let ts = |s: &str| {
            chrono::DateTime::parse_from_rfc3339(s)
                .unwrap()
                .timestamp_millis() as u64
        };
        let first = ts("2026-03-07T08:00:00-05:00");
        let s = Schedule {
            publication: None,
            id: "daily".into(),
            app_id: "p".into(),
            action: "watch".into(),
            prompt: String::new(),
            approved: Value::Null,
            expected_version: 1,
            first_at: first,
            interval_ms: 86_400_000,
            topic: Some("robot".into()),
            time_zone: Some("America/New_York".into()),
            enabled: true,
            next_at: first,
            last_at: None,
            manual_retry: false,
            retry_unless_present: None,
        };
        assert_eq!(s.window(first).1 - first, 23 * 3_600_000);
        let oct = ts("2026-10-31T08:00:00-04:00");
        assert_eq!(s.window(oct).1 - oct, 25 * 3_600_000);
    }

    #[tokio::test]
    async fn approval_requires_an_unchanged_action_without_live_selection() {
        let (_dir, state) = setup().await;
        let row = submit(&state, input()).await.unwrap();
        let (_, raw) = lookup(&state.store, "pack", row["id"].as_str().unwrap()).unwrap();
        let schedule = read(&raw).unwrap();
        let mut app = app_row(&state.store.snapshot(), "pack").unwrap().clone();
        assert!(schedule.current(&state, &app));
        app["spec"]["actions"][0]["steps"][0] = json!({"op":"checked","field":"items"});
        assert!(approved(&app, "remaining", 1).is_ok());
        assert!(!schedule.current(&state, &app));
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

    async fn put_watch(store: &Store, version: u64) {
        let app = json!({"id":"pack","version":version,"spec":library::app("paper-watch", false).unwrap()});
        store
            .write(Mutation {
                changes: vec![Change(Table::Apps, account_key("pack"), Some(app))],
                ..Mutation::default()
            })
            .await
            .unwrap();
    }

    fn watch(request: &str) -> Create {
        Create {
            request_id: request.into(),
            action: "watch".into(),
            topic: Some("solar".into()),
            time_zone: Some("America/New_York".into()),
            first_at: chrono::DateTime::parse_from_rfc3339("2026-03-07T08:00:00-05:00")
                .unwrap()
                .timestamp_millis() as u64,
            interval_ms: 86_400_000,
            ..input()
        }
    }

    // Reserve through the real dispatcher with a busy pool. Record the job
    // locally so these tests never contact a search or publishing service.
    async fn claimed_watch(state: &State) -> (String, u64) {
        put_watch(&state.store, 1).await;
        let slot = now() as u64;
        let row = submit(
            state,
            Create {
                first_at: slot,
                ..watch("watch")
            },
        )
        .await
        .unwrap();
        let id = row["id"].as_str().unwrap().to_owned();
        let _pool = state
            .workers
            .clone()
            .try_acquire_many_owned(state.workers.available_permits() as u32)
            .unwrap();
        let (key, _) = lookup(&state.store, "pack", &id).unwrap();
        assert_eq!(
            dispatch(state.clone(), key, slot).await.unwrap_err().0,
            StatusCode::SERVICE_UNAVAILABLE
        );
        (id, slot)
    }

    async fn record_job(state: &State, id: &str, status: &str) -> Value {
        let (_, raw) = lookup(&state.store, "pack", id).unwrap();
        let s = read(&raw).unwrap();
        let slot = s.last_at.unwrap();
        let mut row = json!({"id":s.request_id(slot), "version":s.expected_version, "app_id":"pack",
            "action":s.action, "status":status, "context":{"schedule":id,"slot":slot}, "finished":slot+1});
        if status == "done" {
            row["sources"] = json!([{"title":"Paper"}]);
        }
        let mut changes = vec![Change(Table::Jobs, s.job_key(slot), Some(row.clone()))];
        publish(state, "pack", &row, &mut changes);
        state
            .store
            .write(Mutation {
                changes,
                ..Mutation::default()
            })
            .await
            .unwrap();
        row
    }

    #[tokio::test]
    async fn concurrent_retries_share_one_attempt_and_preserve_the_delivery_slot() {
        use axum::body::{Body, to_bytes};
        use tower::ServiceExt;
        let (_dir, state) = setup().await;
        let (id, slot) = claimed_watch(&state).await;
        let original = record_job(&state, &id, "failed").await;
        let before = all(Extract(state.clone())).await.unwrap().0;
        assert_eq!(before[0]["can_retry"], true);
        let api = router(state.clone());
        let attempt = || {
            let req = Request::post(format!("/api/apps/pack/schedules/{id}/retry"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(Body::from(json!({"slot":slot}).to_string()))
                .unwrap();
            let request = api.clone().oneshot(req);
            async move {
                let res = request.await.unwrap();
                assert_eq!(res.status(), StatusCode::OK);
                serde_json::from_slice::<Value>(&to_bytes(res.into_body(), 128_000).await.unwrap())
                    .unwrap()
            }
        };
        let mut calls = tokio::task::JoinSet::new();
        for _ in 0..16 {
            calls.spawn(attempt());
        }
        let expected = format!("sched-{id}-{slot}-retry");
        while let Some(result) = calls.join_next().await {
            let row = result.unwrap();
            assert_eq!(row["last_status"], "queued");
            assert_eq!(row["last_request_id"], expected);
            assert_eq!(row["can_retry"], false);
            for k in [
                "first_at",
                "last_at",
                "next_at",
                "topic",
                "interval_ms",
                "time_zone",
            ] {
                assert_eq!(row[k], before[0][k]);
            }
        }
        let mut late = original.clone();
        late["status"] = json!("done");
        late["sources"] = json!([{}]);
        let mut changes = vec![];
        publish(&state, "pack", &late, &mut changes);
        assert!(changes.is_empty());
        record_job(&state, &id, "done").await;
        let row = attempt().await;
        assert_eq!(row["last_status"], "done");
        assert_eq!(row["batch"]["slot"], slot);
        assert_eq!(row["batch"]["job_id"], expected);
        let db = state.store.snapshot();
        assert_eq!(db.prefix(Table::Jobs, "turn/pack/").count(), 2);
        assert_eq!(
            db.get(Table::Jobs, &format!("turn/pack/sched-{id}-{slot}")),
            Some(&original)
        );
    }

    #[tokio::test]
    async fn manual_retry_is_bounded_and_never_delays_a_new_slot() {
        let (_dir, state) = setup().await;
        let (id, slot) = claimed_watch(&state).await;
        record_job(&state, &id, "interrupted").await;
        let attempt = |slot| {
            retry(
                Extract(state.clone()),
                Path(("pack".into(), id.clone())),
                Json(Slot { slot }),
            )
        };
        let row = attempt(slot).await.unwrap().0;
        let next = row["next_at"].as_u64().unwrap();
        record_job(&state, &id, "failed").await;
        let exhausted = attempt(slot).await.unwrap().0;
        assert_eq!(exhausted["last_request_id"], row["last_request_id"]);
        assert_eq!(exhausted["last_status"], "failed");
        assert_eq!(exhausted["can_retry"], false);
        let _pool = state
            .workers
            .clone()
            .try_acquire_many_owned(state.workers.available_permits() as u32)
            .unwrap();
        let (key, _) = lookup(&state.store, "pack", &id).unwrap();
        let wake = |at| dispatch(state.clone(), key.clone(), at);
        assert_eq!(
            wake(next).await.unwrap_err().0,
            StatusCode::SERVICE_UNAVAILABLE
        );
        assert_eq!(attempt(slot).await.unwrap_err().0, StatusCode::CONFLICT);
        record_job(&state, &id, "failed").await;
        let again = attempt(next).await.unwrap().0;
        assert_eq!(again["last_request_id"], format!("sched-{id}-{next}-retry"));
        let later = again["next_at"].as_u64().unwrap();
        assert_eq!(
            wake(later).await.unwrap_err().0,
            StatusCode::SERVICE_UNAVAILABLE
        );
        let view = all(Extract(state)).await.unwrap().0;
        assert_eq!(view[0]["last_request_id"], format!("sched-{id}-{later}"));
    }

    #[tokio::test]
    async fn retry_needs_an_unchanged_enabled_watch_and_a_matching_failed_run() {
        let (_dir, state) = setup().await;
        let (id, slot) = claimed_watch(&state).await;
        let target = || Path(("pack".into(), id.clone()));
        let attempt = || retry(Extract(state.clone()), target(), Json(Slot { slot }));
        assert!(serde_json::from_value::<Slot>(json!({"slot":slot,"topic":"other"})).is_err());
        assert_eq!(attempt().await.unwrap_err().0, StatusCode::CONFLICT);
        for status in ["queued", "running", "done", "canceled"] {
            record_job(&state, &id, status).await;
            assert_eq!(attempt().await.unwrap_err().0, StatusCode::CONFLICT);
        }
        let job = record_job(&state, &id, "failed").await;
        let (_, raw) = lookup(&state.store, "pack", &id).unwrap();
        let mut s = read(&raw).unwrap();
        assert!(s.retryable(&job));
        s.approved["steps"][1] = json!({"op":"analyze","prompt":"do extra work"});
        assert!(!s.retryable(&job));
        for enabled in [false, true] {
            let row = update(Extract(state.clone()), target(), Json(Update { enabled }))
                .await
                .unwrap()
                .0;
            assert_eq!(row["can_retry"], enabled);
            if !enabled {
                assert_eq!(attempt().await.unwrap_err().0, StatusCode::CONFLICT);
            }
        }
        put_watch(&state.store, 2).await;
        assert_eq!(attempt().await.unwrap_err().0, StatusCode::CONFLICT);
        assert_eq!(all(Extract(state)).await.unwrap().0[0]["can_retry"], false);
    }

    #[tokio::test]
    async fn simultaneous_watch_confirmations_share_one_run_until_removal() {
        let (_dir, state) = setup().await;
        put_watch(&state.store, 1).await;
        let (a, b) = tokio::join!(
            submit(&state, watch("phone")),
            submit(&state, watch("desktop"))
        );
        let row = a.unwrap();
        assert_eq!(row, b.unwrap());
        assert_eq!(all(Extract(state.clone())).await.unwrap().0, json!([row]));
        let target = || Path(("pack".into(), row["id"].as_str().unwrap().to_owned()));
        let paused = update(
            Extract(state.clone()),
            target(),
            Json(Update { enabled: false }),
        )
        .await
        .unwrap()
        .0;
        let mut tomorrow = watch("tablet");
        tomorrow.first_at += 23 * 3_600_000; // 08:00 after the spring DST change.
        tomorrow.topic = Some(" solar ".into());
        assert_eq!(submit(&state, tomorrow).await.unwrap(), paused);
        remove(Extract(state.clone()), target()).await.unwrap();
        for request in ["phone", "desktop", "tablet"] {
            assert_eq!(
                submit(&state, watch(request)).await.unwrap_err().0,
                StatusCode::NOT_FOUND
            );
        }
        let again = submit(&state, watch("fresh")).await.unwrap();
        assert_ne!(again["id"], row["id"]);
        assert_eq!(all(Extract(state)).await.unwrap().0, json!([again]));
    }

    #[tokio::test]
    async fn watch_confirmations_are_scoped_to_the_approved_search_and_timing() {
        let (_dir, state) = setup().await;
        put_watch(&state.store, 1).await;
        let (a, b) = tokio::join!(
            submit(&state, watch("first")),
            submit(
                &state,
                Create {
                    topic: Some("wind".into()),
                    ..watch("other")
                }
            )
        );
        let id = a.unwrap()["id"].clone();
        assert_ne!(b.unwrap()["id"], id);
        for change in [
            Create {
                first_at: watch("clock").first_at + 60_000,
                ..watch("clock")
            },
            Create {
                interval_ms: 604_800_000,
                ..watch("weekly")
            },
            Create {
                time_zone: Some("America/Toronto".into()),
                ..watch("zone")
            },
        ] {
            assert_ne!(submit(&state, change).await.unwrap()["id"], id);
        }
        for invalid in [
            Create {
                topic: Some("wind".into()),
                ..watch("first")
            },
            Create {
                confirmed: false,
                ..watch("unconfirmed")
            },
        ] {
            assert!(submit(&state, invalid).await.is_err());
        }
        assert_eq!(
            all(Extract(state.clone()))
                .await
                .unwrap()
                .0
                .as_array()
                .unwrap()
                .len(),
            5
        );
        put_watch(&state.store, 2).await;
        assert!(submit(&state, watch("stale")).await.is_err());
        let renewed = submit(
            &state,
            Create {
                expected_version: 2,
                ..watch("renew")
            },
        )
        .await
        .unwrap();
        assert_ne!(renewed["id"], id);
    }

    #[tokio::test]
    async fn empty_checks_preserve_batches_and_concurrent_reads_only_clear_the_open_slot() {
        let (_dir, state) = setup().await;
        let (_other_dir, other) = setup().await;
        put_watch(&state.store, 1).await;
        let schedule = submit(
            &state,
            Create {
                action: "watch".into(),
                topic: Some("multimodal reasoning".into()),
                ..input()
            },
        )
        .await
        .unwrap();
        let id = schedule["id"].as_str().unwrap();
        let target = || Path(("pack".to_string(), id.to_string()));
        let snapshot = || all(Extract(state.clone()));
        let acknowledge = |slot| mark_read(Extract(state.clone()), target(), Json(Slot { slot }));
        // Publish two deliveries and an empty check without external HTTP.
        for (slot, count) in [(10_000, 2), (70_000, 1), (130_000, 0)] {
            let (key, raw) = lookup(&state.store, "pack", id).unwrap();
            let mut s = read(&raw).unwrap();
            s.last_at = Some(slot);
            s.next_at = slot + 60_000;
            state.store.write(change(key, raw, Some(&s))).await.unwrap();
            let request = s.request_id(slot);
            let row = json!({"id":request,"status":"done","context":{"schedule":id,"slot":slot},
                "finished":slot+100,"sources":vec![Value::Null;count]});
            let mut changes = vec![Change(
                Table::Jobs,
                format!("turn/pack/{request}"),
                Some(row.clone()),
            )];
            publish(&state, "pack", &row, &mut changes);
            state
                .store
                .write(Mutation {
                    changes,
                    ..Mutation::default()
                })
                .await
                .unwrap();
        }
        let paused = update(
            Extract(state.clone()),
            target(),
            Json(Update { enabled: false }),
        )
        .await
        .unwrap()
        .0;
        assert_eq!(paused["last_checked_at"], 130_100);
        assert_eq!(paused["new_items"], 0);
        assert_eq!(paused["batch"]["slot"], 70_000);
        assert_eq!(paused["unread"], true);
        assert!(paused["next_at"].is_null());
        assert!(
            mark_read(Extract(other), target(), Json(Slot { slot: 70_000 }))
                .await
                .is_err()
        );
        let (a, b) = tokio::join!(acknowledge(70_000), acknowledge(70_000));
        for r in [a, b] {
            let row = r.unwrap().0;
            assert_eq!(row["batch"]["slot"], 10_000);
            assert_eq!(row["unread"], true);
        }
        assert_eq!(acknowledge(10_000).await.unwrap().0["unread"], false);
        let row = snapshot().await.unwrap().0;
        assert_eq!(row[0]["unread"], false);
        assert_eq!(row[0]["batch"]["slot"], 70_000);
        assert_eq!(row[0]["enabled"], false);
        remove(Extract(state.clone()), target()).await.unwrap();
        assert_eq!(
            state
                .store
                .snapshot()
                .prefix(Table::Activity, &results("pack", id))
                .count(),
            0
        );
    }

    #[tokio::test]
    async fn watch_retry_observes_pause_and_only_retries_the_read_once() {
        use std::sync::atomic::{AtomicUsize, Ordering};
        let (_dir, state) = setup().await;
        put_watch(&state.store, 1).await;
        let row = submit(
            &state,
            Create {
                action: "watch".into(),
                topic: Some("solar".into()),
                ..input()
            },
        )
        .await
        .unwrap();
        let id = row["id"].as_str().unwrap();
        let (key, raw) = lookup(&state.store, "pack", id).unwrap();
        let mut schedule = read(&raw).unwrap();
        schedule.last_at = Some(10_000);
        state
            .store
            .write(change(key, raw, Some(&schedule)))
            .await
            .unwrap();
        let context = json!({"schedule":id,"slot":10_000});
        let reads = AtomicUsize::new(0);
        let search_once = |error: &'static str| {
            let reads = &reads;
            paper_search(&state, "pack", "watch", &context, "solar", move || {
                std::future::ready(if reads.fetch_add(1, Ordering::SeqCst) == 0 {
                    Err(error.to_string())
                } else {
                    Ok(json!({"works":[]}))
                })
            })
        };
        let result = search_once(ulemi_tools::TRANSIENT_HTTP_ERROR).await;
        assert_eq!(result.unwrap(), json!({"works":[]}));
        assert_eq!(reads.swap(0, Ordering::SeqCst), 2);
        let permanent = "upstream returned an unsuccessful status";
        assert_eq!(search_once(permanent).await.unwrap_err(), permanent);
        assert_eq!(reads.load(Ordering::SeqCst), 1);
        let calls = AtomicUsize::new(0);
        let timeout = || {
            calls.fetch_add(1, Ordering::SeqCst);
            std::future::ready(Err("fetch timed out".to_string()))
        };
        let search = || paper_search(&state, "pack", "watch", &context, "solar", timeout);
        assert!(search().await.is_err());
        assert_eq!(calls.load(Ordering::SeqCst), 2);
        let pause = async {
            tokio::time::sleep(Duration::from_millis(30)).await;
            let _ = update(
                Extract(state.clone()),
                Path(("pack".to_string(), id.to_string())),
                Json(Update { enabled: false }),
            )
            .await
            .unwrap();
        };
        let (answer, _) = tokio::join!(search(), pause);
        assert_eq!(answer.unwrap_err(), "Schedule is no longer active");
        assert_eq!(calls.load(Ordering::SeqCst), 3);
        assert!(
            paper_search(&state, "pack", "watch", &Value::Null, "solar", timeout)
                .await
                .is_err()
        );
        assert_eq!(calls.load(Ordering::SeqCst), 4);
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
