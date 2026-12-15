//! Extra login methods for verified email workspaces. A provider's immutable
//! subject selects exactly one workspace. Display names never select accounts.
use super::*;

fn forbidden() -> Fault {
    Fault(
        StatusCode::FORBIDDEN,
        "Verify the workspace password".into(),
    )
}
fn expired() -> Fault {
    Fault(StatusCode::GONE, "Login link expired".into())
}
fn subject_key(subject: &str) -> String {
    format!("subject/{subject}")
}
pub(super) fn method_key(workspace: &str, id: &str) -> String {
    format!("method/{workspace}/{id}")
}
fn session(h: &Accounts, headers: &HeaderMap) -> Api<String> {
    Ok(session_key(&h.credential(headers).ok_or_else(denied)?))
}

// Capture the route before handing a login back to the phone. A revoked
// identity must never switch the in-flight login to a different workspace.
pub(super) struct Target {
    workspace: String,
    method: Option<String>,
    revision: Option<String>,
}

impl Target {
    pub(super) fn resolve(h: &Accounts, provider: &str, subject: &str) -> Api<Self> {
        let principal = digest(&format!("{provider}:{subject}"));
        let db = h.registry.snapshot();
        if let Some(row) = db.get(Table::Accounts, &subject_key(&principal))
            && row["standalone"] != true
        {
            let workspace = row["workspace"].as_str().ok_or_else(denied)?;
            let method = row["id"].as_str().ok_or_else(denied)?;
            let revision = password::revision(db.get(Table::Accounts, &password::key(workspace)))
                .ok_or_else(denied)?;
            if h.email_ids
                .as_ref()
                .is_some_and(|ids| !ids.iter().any(|id| id == workspace))
            {
                return Err(denied());
            }
            return Ok(Self {
                workspace: workspace.into(),
                method: Some(method.into()),
                revision: Some(revision.into()),
            });
        }
        Ok(Self {
            workspace: principal,
            method: None,
            revision: None,
        })
    }

    pub(super) async fn issue(self, h: &Accounts) -> Api<String> {
        if let Some(method) = self.method {
            let record = password::record(h, &self.workspace);
            if password::revision(record.as_ref()) != self.revision.as_deref() {
                return Err(denied());
            }
            return h
                .issue_checked(&self.workspace, record, None, Some(&method))
                .await;
        }
        // Registration and first standalone sign-in race on the same key.
        // Never create a second workspace when a binding wins that race.
        let key = subject_key(&self.workspace);
        let prior = h.registry.snapshot().get(Table::Accounts, &key).cloned();
        match prior {
            Some(row) if row["standalone"] == true => {}
            Some(_) => return Err(denied()),
            None => {
                h.registry
                    .write(Mutation {
                        guards: vec![Guard::Missing(Table::Accounts, key.clone())],
                        changes: vec![Change(
                            Table::Accounts,
                            key,
                            Some(json!({"standalone":true})),
                        )],
                        ..Default::default()
                    })
                    .await?;
            }
        }
        h.issue(&self.workspace).await
    }
}

struct Manager {
    workspace: String,
    session: String,
    method: Option<String>,
    password: Value,
}

impl Manager {
    async fn require(h: &Accounts, headers: &HeaderMap) -> Api<Self> {
        let (workspace, revision, method) = h.identity_revision(headers).await?;
        let password = password::record(h, &workspace).ok_or_else(forbidden)?;
        if h.mailer.is_none()
            || revision.is_none()
            || password::revision(Some(&password)) != revision.as_deref()
            || h.email_ids
                .as_ref()
                .is_some_and(|ids| !ids.contains(&workspace))
        {
            return Err(forbidden());
        }
        Ok(Self {
            workspace,
            session: session(h, headers)?,
            method,
            password,
        })
    }

    async fn verify(&self, h: &Accounts, headers: &HeaderMap, value: String) -> Api<()> {
        let verified = password::verify(h, headers, &self.workspace, value)
            .await
            .map_err(|err| {
                if err.0 == StatusCode::UNAUTHORIZED {
                    forbidden()
                } else {
                    err
                }
            })?;
        if verified != self.password || h.identity(headers).await? != self.workspace {
            return Err(denied());
        }
        Ok(())
    }

    fn mutation(&self) -> Mutation {
        let mut guards = vec![
            Guard::Present(Table::Accounts, self.session.clone()),
            Guard::Expected(
                Table::Accounts,
                password::key(&self.workspace),
                Some(self.password.clone()),
            ),
        ];
        if let Some(id) = &self.method {
            guards.push(Guard::Present(
                Table::Accounts,
                method_key(&self.workspace, id),
            ));
        }
        Mutation {
            guards,
            ..Default::default()
        }
    }
}

pub(super) struct Attempt {
    workspace: String,
    session: String,
    provider: String,
    ticket: String,
    mobile: bool,
    expires: u64,
}

pub(super) struct Candidate {
    attempt: Attempt,
    subject: String,
    account: String,
    id: String,
}

impl Candidate {
    fn display(&self) -> Value {
        json!({"id":self.id,"provider":self.attempt.provider,"account":self.account})
    }
}

fn confirmation(session: &str) -> String {
    digest(&format!("confirm-login:{session}"))
}

pub(super) async fn list(Extract(h): Extract<Hub>, headers: HeaderMap) -> Api<Json<Value>> {
    let who = match Manager::require(&h, &headers).await {
        Ok(who) => who,
        Err(err) if err.0 == StatusCode::FORBIDDEN => {
            return Ok(Json(
                json!({"eligible":false,"providers":[],"identities":[],"pending":null}),
            ));
        }
        Err(err) => return Err(err),
    };
    let providers: Vec<_> = ["google", "github"]
        .into_iter()
        .filter(|p| oauth::enabled(p))
        .collect();
    let prefix = method_key(&who.workspace, "");
    let mut methods: Vec<Value> = h
        .registry
        .snapshot()
        .prefix(Table::Accounts, &prefix)
        .map(|(key, row)| {
            let id = &key[prefix.len()..];
            json!({"id":id,"provider":row["provider"],"account":row["account"],
                "created_at":row["created_at"],"current":who.method.as_deref()==Some(id)})
        })
        .collect();
    methods.sort_by_key(|m| m["created_at"].as_u64());
    let pending = h.pending.lock().await;
    let preview = match pending.challenges.get(&confirmation(&who.session)) {
        Some((until, Challenge::Confirm(c))) if *until > seconds() => c.display(),
        _ => Value::Null,
    };
    Ok(Json(
        json!({"eligible":true,"providers":providers,"identities":methods,"pending":preview}),
    ))
}

#[derive(Deserialize)]
pub(super) struct Begin {
    password: String,
    #[serde(default)]
    mobile: bool,
}

pub(super) async fn authorize(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Path(provider): Path<String>,
    Json(input): Json<Begin>,
) -> Api<Json<Value>> {
    let who = Manager::require(&h, &headers).await?;
    if !oauth::enabled(&provider) {
        return Err(Fault::missing());
    }
    who.verify(&h, &headers, input.password).await?;
    let ticket = random();
    let attempt = Attempt {
        workspace: who.workspace,
        session: who.session,
        provider,
        ticket: digest(&ticket),
        mobile: input.mobile,
        expires: seconds() + 600,
    };
    let mut pending = h.pending.lock().await;
    pending.challenges.remove(&confirmation(&attempt.session));
    pending.add(attempt.ticket.clone(), Challenge::Bind(attempt), 600)?;
    Ok(Json(
        json!({"url":format!("{}/auth/link/{ticket}", h.origin)}),
    ))
}

pub(super) fn begin(
    h: &Accounts,
    headers: &HeaderMap,
    pending: &mut Pending,
    key: &str,
    workspace: Option<&str>,
    mobile: bool,
) -> Api<Response> {
    let Some((until, Challenge::Bind(attempt))) = pending.challenges.get(key) else {
        return Err(expired());
    };
    if *until <= seconds()
        || attempt.mobile != mobile
        || (!mobile
            && (workspace != Some(&attempt.workspace) || session(h, headers)? != attempt.session))
    {
        return Ok(Redirect::to(if mobile {
            "ulemi://connect?error=1"
        } else {
            "/?login_link=error"
        })
        .into_response());
    }
    let Challenge::Bind(attempt) = pending.take(key)? else {
        return Err(expired());
    };
    let (browser, state, verifier) = (random(), random(), random());
    let name = attempt.provider.clone();
    let url = oauth::begin_identity(&name, &h.origin, &state, &verifier)?;
    pending.add(
        digest(&format!("{name}:{browser}:{state}")),
        Challenge::OAuth {
            name,
            verifier,
            binding: Some(attempt),
            link: None,
            challenge: None,
            next: "/".into(),
        },
        600,
    )?;
    Ok(h.set(Redirect::to(&url).into_response(), "oauth", &browser, 600))
}

fn handoff(session: &str, ticket: &str, provider: &str, code: &str) -> String {
    digest(&format!("bind-login:{session}:{ticket}:{provider}:{code}"))
}

pub(super) async fn callback(
    h: &Accounts,
    headers: &HeaderMap,
    attempt: Attempt,
    code: String,
    verifier: String,
) -> Api<Response> {
    let target = if attempt.mobile {
        if code.is_empty() || code.len() > 4096 || attempt.expires <= seconds() {
            "ulemi://connect?error=1".to_owned()
        } else {
            let id = random();
            let key = handoff(&attempt.session, &attempt.ticket, &attempt.provider, &id);
            h.pending
                .lock()
                .await
                .add(key, Challenge::BindReturn(attempt, code, verifier), 90)?;
            format!("ulemi://connect?code={id}")
        }
    } else if preview(h, headers, attempt, code, verifier).await.is_ok() {
        "/?login_link=confirm".into()
    } else {
        "/?login_link=error".into()
    };
    Ok(h.set(Redirect::to(&target).into_response(), "oauth", "", 0))
}

async fn preview(
    h: &Accounts,
    headers: &HeaderMap,
    attempt: Attempt,
    code: String,
    verifier: String,
) -> Api<Json<Value>> {
    if attempt.session != session(h, headers)?
        || attempt.workspace != h.identity(headers).await?
        || attempt.expires <= seconds()
    {
        return Err(expired());
    }
    let (subject, account) =
        oauth::finish_identity(&attempt.provider, &h.origin, &code, &verifier).await?;
    if h.identity(headers).await? != attempt.workspace {
        return Err(denied());
    }
    let ttl = attempt.expires.saturating_sub(seconds()).min(300);
    if ttl == 0 {
        return Err(expired());
    }
    let candidate = Candidate {
        subject: digest(&format!("{}:{subject}", attempt.provider)),
        account,
        attempt,
        id: random(),
    };
    let display = candidate.display();
    h.pending.lock().await.add(
        confirmation(&candidate.attempt.session),
        Challenge::Confirm(candidate),
        ttl,
    )?;
    Ok(Json(display))
}

pub(super) async fn complete(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Path(provider): Path<String>,
    Json(input): Json<CompleteLink>,
) -> Api<Json<Value>> {
    h.identity(&headers).await?;
    if !mobile_hex(&input.ticket) || !mobile_hex(&input.code) || !oauth::enabled(&provider) {
        return Err(expired());
    }
    let key = handoff(
        &session(&h, &headers)?,
        &digest(&input.ticket),
        &provider,
        &input.code,
    );
    let Ok(Challenge::BindReturn(attempt, code, verifier)) = h.pending.lock().await.take(&key)
    else {
        return Err(expired());
    };
    preview(&h, &headers, attempt, code, verifier).await
}

#[derive(Deserialize)]
pub(super) struct Confirmation {
    id: String,
    confirmed: bool,
}

pub(super) async fn confirm(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<Confirmation>,
) -> Api<StatusCode> {
    let who = Manager::require(&h, &headers).await?;
    let key = confirmation(&who.session);
    let mut pending = h.pending.lock().await;
    if !matches!(pending.challenges.get(&key),Some((_,Challenge::Confirm(c))) if c.id==input.id && c.attempt.workspace==who.workspace)
    {
        return Err(expired());
    }
    let Ok(Challenge::Confirm(c)) = pending.take(&key) else {
        return Err(expired());
    };
    drop(pending);
    if !input.confirmed {
        return Ok(StatusCode::NO_CONTENT);
    }
    let subject = subject_key(&c.subject);
    // Standalone accounts may already have a database or a signed-in device
    // without ever having written an explicit subject reservation.
    let path = h.root.join(format!("{}.redb", c.subject));
    if tokio::fs::try_exists(path)
        .await
        .map_err(|_| unavailable())?
        || h.spaces.read().unwrap().contains_key(&c.subject)
        || h.registry
            .snapshot()
            .prefix(Table::Accounts, "session/")
            .any(|(_, row)| row["id"] == c.subject)
    {
        return Err(Error::Conflict.into());
    }
    let method = method_key(&who.workspace, &c.id);
    let mut mutation = who.mutation();
    mutation
        .guards
        .push(Guard::Missing(Table::Accounts, subject.clone()));
    mutation
        .guards
        .push(Guard::Missing(Table::Accounts, method.clone()));
    let route = json!({"workspace":who.workspace,"id":c.id});
    let row = json!({"subject":c.subject,"provider":c.attempt.provider,"account":c.account,"created_at":now()});
    mutation
        .changes
        .push(Change(Table::Accounts, subject, Some(route)));
    mutation
        .changes
        .push(Change(Table::Accounts, method, Some(row)));
    h.registry.write(mutation).await?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
pub(super) struct Removal {
    id: String,
    password: String,
}

pub(super) async fn revoke(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<Removal>,
) -> Api<StatusCode> {
    let who = Manager::require(&h, &headers).await?;
    if !mobile_hex(&input.id) {
        return Err(Fault::missing());
    }
    let method = method_key(&who.workspace, &input.id);
    let row = h
        .registry
        .snapshot()
        .get(Table::Accounts, &method)
        .cloned()
        .ok_or_else(Fault::missing)?;
    who.verify(&h, &headers, input.password).await?;
    let subject = subject_key(row["subject"].as_str().ok_or_else(denied)?);
    let route = json!({"workspace":who.workspace,"id":input.id});
    let mut mutation = who.mutation();
    mutation
        .guards
        .push(Guard::Expected(Table::Accounts, method.clone(), Some(row)));
    mutation.guards.push(Guard::Expected(
        Table::Accounts,
        subject.clone(),
        Some(route),
    ));
    mutation
        .changes
        .push(Change(Table::Accounts, subject, None));
    mutation.changes.push(Change(Table::Accounts, method, None));
    h.registry.write(mutation).await?;
    Ok(StatusCode::NO_CONTENT)
}
