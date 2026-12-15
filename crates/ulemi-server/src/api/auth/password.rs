use super::*;
use argon2::{Algorithm, Argon2, Params, Version};
use tokio::sync::SemaphorePermit;
use zeroize::Zeroizing;

pub(super) fn key(workspace: &str) -> String {
    format!("password/{workspace}")
}

pub(super) fn record(h: &Accounts, workspace: &str) -> Option<Value> {
    h.registry
        .snapshot()
        .get(Table::Accounts, &key(workspace))
        .cloned()
}

// A new random salt on every reset also invalidates all earlier session
// revisions, including sessions created before the first password was set.
pub(super) fn revision(record: Option<&Value>) -> Option<&str> {
    record.and_then(|v| v["salt"].as_str())
}

pub(super) fn validate(value: &str) -> Api<()> {
    if !(8..=128).contains(&value.chars().count()) || value.trim().is_empty() {
        return Err(Fault::bad("Use a password of 8–128 characters"));
    }
    Ok(())
}

pub(super) fn reserve() -> Api<SemaphorePermit<'static>> {
    static SLOTS: Semaphore = Semaphore::const_new(2);
    SLOTS.try_acquire().map_err(|_| busy())
}

async fn derive(password: String, salt: String, permit: SemaphorePermit<'static>) -> Api<String> {
    let password = Zeroizing::new(password);
    tokio::task::spawn_blocking(move || {
        // The worker owns the permit even if the client disconnects.
        let _permit = permit;
        let params = Params::new(19 * 1024, 2, 1, Some(32)).map_err(|_| unavailable())?;
        let mut bytes = Zeroizing::new([0; 32]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(password.as_bytes(), salt.as_bytes(), &mut *bytes)
            .map_err(|_| unavailable())?;
        Ok(hex(&*bytes))
    })
    .await
    .map_err(|_| unavailable())?
}

pub(super) async fn create(password: String, permit: SemaphorePermit<'static>) -> Api<Value> {
    let salt = random();
    let hash = derive(password, salt.clone(), permit).await?;
    Ok(json!({"salt":salt,"argon2id":hash}))
}

#[derive(Deserialize)]
pub(super) struct Login {
    email: String,
    password: String,
    #[serde(default)]
    native: bool,
}

pub(super) async fn login(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<Login>,
) -> Api<Response> {
    if h.mailer.is_none() {
        return Err(unavailable());
    }
    let address = input.email.trim().to_ascii_lowercase();
    if !valid_address(&address) {
        return Err(denied());
    }
    let workspace = digest(&format!("email:{address}"));
    let credential = verify(&h, &headers, &workspace, input.password).await?;
    let token = h
        .issue_checked(&workspace, Some(credential), None, None)
        .await?;
    Ok(h.email_response(token, input.native))
}

pub(super) async fn verify(
    h: &Accounts,
    headers: &HeaderMap,
    workspace: &str,
    password: String,
) -> Api<Value> {
    {
        let mut pending = h.pending.lock().await;
        pending.limit(ip_limit(headers, "password"), 30, 60)?;
        pending.limit(format!("password/{workspace}"), 10, 300)?;
    }
    let permit = reserve()?;
    let credential = record(h, workspace);
    // Missing, restricted and OTP-only accounts take the same work and
    // produce the same public error as an incorrect password.
    let salt = revision(credential.as_ref())
        .map(str::to_owned)
        .unwrap_or_else(random);
    let expected = credential.as_ref().and_then(|v| v["argon2id"].as_str());
    let actual = derive(password, salt, permit).await?;
    let matches = equal(&actual, expected.unwrap_or(&"0".repeat(64)));
    if !matches
        || expected.is_none()
        || h.email_ids
            .as_ref()
            .is_some_and(|ids| !ids.iter().any(|id| id == workspace))
    {
        return Err(denied());
    }
    credential.ok_or_else(denied)
}
