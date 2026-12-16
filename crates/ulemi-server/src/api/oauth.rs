use super::*;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::{Client, Url};
use sha2::{Digest, Sha256};
use std::sync::LazyLock;

struct Provider {
    name: &'static str,
    authorize: &'static str,
    token: &'static str,
    user: &'static str,
    scope: &'static str,
}

// The server's single-use OAuth state determines which client exchanges a
// code. A callback parameter must never select the authority.
enum ClientRole {
    Login,
    Connection,
}

fn provider(name: &str) -> Api<Provider> {
    match name {
        "google" => Ok(Provider {
            name: "google",
            authorize: "https://accounts.google.com/o/oauth2/v2/auth",
            token: "https://oauth2.googleapis.com/token",
            user: "https://openidconnect.googleapis.com/v1/userinfo",
            scope: "openid",
        }),
        "github" => Ok(Provider {
            name: "github",
            authorize: "https://github.com/login/oauth/authorize",
            token: "https://github.com/login/oauth/access_token",
            user: "https://api.github.com/user",
            scope: "",
        }),
        _ => Err(Fault::missing()),
    }
}

fn denied() -> Fault {
    Fault(StatusCode::UNAUTHORIZED, "Sign-in failed".into())
}

fn unavailable() -> Fault {
    Fault(
        StatusCode::BAD_GATEWAY,
        "Sign-in provider unavailable".into(),
    )
}

impl Provider {
    fn credentials(&self, role: ClientRole) -> Api<(String, String)> {
        let prefix = match (self.name, role) {
            ("google", ClientRole::Login) => "ULEMI_GOOGLE_CLIENT",
            ("google", ClientRole::Connection) => "ULEMI_GOOGLE_AGENT_CLIENT",
            ("github", _) => "ULEMI_GITHUB_CLIENT",
            _ => return Err(Fault::missing()),
        };
        let read = |suffix: &str| {
            std::env::var(format!("{prefix}_{suffix}"))
                .ok()
                .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_graphic()))
                .ok_or_else(Fault::missing)
        };
        let (id, secret) = (read("ID")?, read("SECRET")?);
        if prefix == "ULEMI_GOOGLE_AGENT_CLIENT"
            && (std::env::var("ULEMI_GOOGLE_CLIENT_ID").as_deref() == Ok(id.as_str())
                || std::env::var("ULEMI_GOOGLE_CLIENT_SECRET").as_deref() == Ok(secret.as_str()))
        {
            return Err(Fault::missing());
        }
        Ok((id, secret))
    }

    fn callback(&self, origin: &str, verifier: &str) -> Api<String> {
        let url = Url::parse(origin).map_err(|_| denied())?;
        let local = url.scheme() == "http"
            && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if (url.scheme() != "https" && !local)
            || url.origin().ascii_serialization() != origin
            || !(43..=128).contains(&verifier.len())
            || !verifier
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"-._~".contains(&b))
        {
            return Err(denied());
        }
        Ok(format!("{origin}/auth/{}/callback", self.name))
    }

    fn authorize(&self, id: &str, origin: &str, state: &str, verifier: &str) -> Api<String> {
        if state.is_empty() || state.len() > 2048 || state.chars().any(char::is_control) {
            return Err(denied());
        }
        let redirect = self.callback(origin, verifier)?;
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier));
        let mut url = Url::parse(self.authorize).map_err(|_| unavailable())?;
        url.query_pairs_mut().extend_pairs([
            ("client_id", id),
            ("redirect_uri", redirect.as_str()),
            ("response_type", "code"),
            ("scope", self.scope),
            ("state", state),
            ("code_challenge", &challenge),
            ("code_challenge_method", "S256"),
        ]);
        Ok(url.into())
    }

    fn subject(&self, user: &Value) -> Api<String> {
        match self.name {
            "google" => user["sub"]
                .as_str()
                .filter(|s| (1..=255).contains(&s.len()) && s.bytes().all(|b| b.is_ascii_graphic()))
                .map(str::to_owned),
            "github" => user["id"]
                .as_u64()
                .filter(|&id| id > 0)
                .map(|id| id.to_string()),
            _ => None,
        }
        .ok_or_else(denied)
    }
}

pub(super) fn enabled(name: &str) -> bool {
    provider(name)
        .and_then(|p| p.credentials(ClientRole::Login))
        .is_ok()
}

pub(super) fn begin(name: &str, origin: &str, state: &str, verifier: &str) -> Api<String> {
    let provider = provider(name)?;
    let (id, _) = provider.credentials(ClientRole::Login)?;
    provider.authorize(&id, origin, state, verifier)
}

// An extra login identity uses the sign-in client, never account-tool access.
pub(super) fn begin_identity(name: &str, origin: &str, state: &str, verifier: &str) -> Api<String> {
    let mut p = provider(name)?;
    let (id, _) = p.credentials(ClientRole::Login)?;
    if name == "google" {
        p.scope = "openid email";
    }
    let url = p.authorize(&id, origin, state, verifier)?;
    Ok(format!("{url}&prompt=select_account"))
}

async fn read(response: reqwest::Response) -> Api<Value> {
    if !response.status().is_success() {
        return Err(if response.status().is_client_error() {
            denied()
        } else {
            unavailable()
        });
    }
    let value = json_body(response).await?;
    if value.get("error").is_some() {
        return Err(denied());
    }
    Ok(value)
}

async fn json_body(mut response: reqwest::Response) -> Api<Value> {
    let mut data = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| unavailable())? {
        if data.len() + chunk.len() > 65_536 {
            return Err(unavailable());
        }
        data.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&data).map_err(|_| unavailable())
}

static SLOTS: Semaphore = Semaphore::const_new(12);
static CLIENT: LazyLock<reqwest::Result<Client>> = LazyLock::new(|| {
    Client::builder()
        .https_only(true)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .user_agent("Ulemi")
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(10))
        .build()
});

fn scope(service: &str) -> Option<&'static str> {
    Some(match service {
        "github" => "repo",
        "drive" => {
            "openid email https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/drive.file"
        }
        "calendar" => {
            "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly https://www.googleapis.com/auth/calendar.freebusy"
        }
        "tasks" => "openid email https://www.googleapis.com/auth/tasks",
        "contacts" => "openid email https://www.googleapis.com/auth/contacts.readonly",
        "chat" => {
            "openid email https://www.googleapis.com/auth/chat.spaces.readonly https://www.googleapis.com/auth/chat.messages.readonly"
        }
        "gmail" => {
            "openid email https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.compose"
        }
        _ => return None,
    })
}

pub(super) fn for_service(service: &str) -> Option<&'static str> {
    scope(service)?;
    let name = if service == "github" {
        "github"
    } else {
        "google"
    };
    std::env::var_os("ULEMI_PUBLIC_ORIGIN")?;
    provider(name)
        .ok()?
        .credentials(ClientRole::Connection)
        .ok()?;
    Some(name)
}

pub(super) fn begin_link(service: &str, origin: &str, state: &str, verifier: &str) -> Api<String> {
    let mut p = provider(for_service(service).ok_or_else(denied)?)?;
    let (client_id, _) = p.credentials(ClientRole::Connection)?;
    p.scope = scope(service).ok_or_else(denied)?;
    let mut url = p.authorize(&client_id, origin, state, verifier)?;
    if p.name == "google" {
        url.push_str("&access_type=offline&prompt=consent");
    }
    Ok(url)
}

async fn exchange(
    name: &str,
    role: ClientRole,
    origin: &str,
    code: &str,
    verifier: &str,
) -> Api<(Value, Value)> {
    let provider = provider(name)?;
    let (id, secret) = provider.credentials(role)?;
    let redirect = provider.callback(origin, verifier)?;
    if code.is_empty() || code.len() > 4096 || !code.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(denied());
    }
    let _slot = SLOTS.try_acquire().map_err(|_| unavailable())?;
    let client = CLIENT.as_ref().map_err(|_| unavailable())?;
    let response = client
        .post(provider.token)
        .header(header::ACCEPT, "application/json")
        .form(&[
            ("grant_type", "authorization_code"),
            ("client_id", &id),
            ("client_secret", &secret),
            ("code", code),
            ("code_verifier", verifier),
            ("redirect_uri", &redirect),
        ])
        .send()
        .await
        .map_err(|_| unavailable())?;
    let token = read(response).await?;
    let bearer = token["access_token"]
        .as_str()
        .filter(|s| !s.is_empty() && s.bytes().all(|b| b.is_ascii_graphic()))
        .ok_or_else(denied)?;
    let response = client
        .get(provider.user)
        .header(header::ACCEPT, "application/json")
        .bearer_auth(bearer)
        .send()
        .await
        .map_err(|_| unavailable())?;
    let user = read(response).await?;
    provider.subject(&user)?;
    Ok((user, token))
}

pub(super) async fn finish(name: &str, origin: &str, code: &str, verifier: &str) -> Api<String> {
    let (user, _) = exchange(name, ClientRole::Login, origin, code, verifier).await?;
    provider(name)?.subject(&user)
}

pub(super) async fn finish_identity(
    name: &str,
    origin: &str,
    code: &str,
    verifier: &str,
) -> Api<(String, String)> {
    let (user, _) = exchange(name, ClientRole::Login, origin, code, verifier).await?;
    let subject = provider(name)?.subject(&user)?;
    let label = if name == "google" {
        let address = user["email"]
            .as_str()
            .filter(|s| {
                user["email_verified"] == true && s.len() <= 320 && !s.contains(char::is_control)
            })
            .ok_or_else(denied)?;
        let (local, domain) = address
            .split_once('@')
            .filter(|(l, d)| !l.is_empty() && !d.is_empty())
            .ok_or_else(denied)?;
        let prefix: String = local.chars().take(2).collect();
        let suffix = if local.chars().count() > 3 {
            &local[local.char_indices().last().unwrap().0..]
        } else {
            ""
        };
        format!("{prefix}•••{suffix}@{domain}")
    } else {
        user["login"]
            .as_str()
            .filter(|s| {
                !s.is_empty()
                    && s.len() <= 100
                    && s.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
            })
            .ok_or_else(denied)?
            .to_owned()
    };
    Ok((subject, label))
}

fn process(service: &str, user: &Value, token: Value) -> Api<Value> {
    let name = if service == "github" {
        "github"
    } else {
        "google"
    };
    let subject = provider(name)?.subject(user)?;
    let field = if name == "github" { "login" } else { "email" };
    let account = user[field]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 320 && !s.contains(char::is_control))
        .ok_or_else(denied)?;
    if name == "google" && user["email_verified"] != true {
        return Err(denied());
    }
    let credentials = credential(service, &token, None)?;
    Ok(json!({"account":account,"subject":subject,"credentials":credentials}))
}

pub(super) const DRIVE_SCOPE_REQUIRED: &str = "drive_scope_required";
pub(super) const DRIVE_EXCHANGE_FAILED: &str = "drive_exchange_failed";

fn credential(service: &str, token: &Value, old: Option<&Value>) -> Api<Value> {
    // The user may grant only a subset. Never activate an operation whose
    // scope was missing at authorization time.
    let scopes = token["scope"]
        .as_str()
        .or_else(|| old?["scope"].as_str())
        .ok_or_else(denied)?
        .to_owned();
    for need in scope(service).ok_or_else(denied)?.split_whitespace() {
        let need = if need == "email" {
            "https://www.googleapis.com/auth/userinfo.email"
        } else {
            need
        };
        if !scopes
            .split([',', ' '])
            .any(|s| s == need || need.ends_with("/userinfo.email") && s == "email")
        {
            if old.is_none()
                && service == "drive"
                && need.starts_with("https://www.googleapis.com/auth/drive.")
            {
                return Err(Fault(StatusCode::FORBIDDEN, DRIVE_SCOPE_REQUIRED.into()));
            }
            return Err(denied());
        }
    }
    let access = token["access_token"]
        .as_str()
        .filter(|s| !s.is_empty() && s.len() <= 8192 && s.bytes().all(|b| b.is_ascii_graphic()))
        .ok_or_else(denied)?;
    let refresh = token["refresh_token"]
        .as_str()
        .or_else(|| old?["refresh"].as_str());
    let expires = token["expires_in"]
        .as_u64()
        .map(|ttl| now() + u128::from(ttl.min(86400 * 365)) * 1000);
    if service != "github" && expires.is_none() {
        return Err(denied());
    }
    Ok(json!({"access":access,"refresh":refresh,"expires":expires,"scope":scopes}))
}

pub(super) async fn finish_link(
    service: &str,
    origin: &str,
    code: &str,
    verifier: &str,
) -> Api<Value> {
    let result = exchange(
        for_service(service).ok_or_else(denied)?,
        ClientRole::Connection,
        origin,
        code,
        verifier,
    )
    .await
    .and_then(|(user, token)| process(service, &user, token));
    result.map_err(|fault| {
        if service == "drive" && fault.1 != DRIVE_SCOPE_REQUIRED {
            Fault(StatusCode::BAD_GATEWAY, DRIVE_EXCHANGE_FAILED.into())
        } else {
            fault
        }
    })
}

// None is reserved for a definitive rejection of this Google refresh grant.
// Provider outages, malformed responses and client configuration errors leave it intact.
pub(super) async fn renew(service: &str, old: &Value) -> Api<Option<Value>> {
    let provider = provider(for_service(service).ok_or_else(denied)?)?;
    let (id, secret) = provider.credentials(ClientRole::Connection)?;
    let refresh = old["refresh"].as_str().ok_or_else(denied)?;
    let _slot = SLOTS.try_acquire().map_err(|_| unavailable())?;
    let response = CLIENT
        .as_ref()
        .map_err(|_| unavailable())?
        .post(provider.token)
        .header(header::ACCEPT, "application/json")
        .form(&[
            ("client_id", id.as_str()),
            ("client_secret", secret.as_str()),
            ("refresh_token", refresh),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await
        .map_err(|_| unavailable())?;
    if provider.name == "google"
        && matches!(
            response.status(),
            StatusCode::BAD_REQUEST | StatusCode::UNAUTHORIZED
        )
    {
        return if json_body(response).await?["error"] == "invalid_grant" {
            Ok(None)
        } else {
            Err(unavailable())
        };
    }
    let token = read(response).await?;
    credential(service, &token, Some(old)).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ORIGIN: &str = "https://ulemi.example";
    const VERIFIER: &str = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";

    #[test]
    fn connection_scopes_are_independent_from_login_and_refresh_is_bounded() {
        let work = scope("calendar").unwrap();
        assert!(!work.contains("drive") && !work.contains("gmail"));
        let user = json!({"sub":"verified-123","email":"guest@example.test","email_verified":true});
        let token = json!({"access_token":"credential","scope":work,"refresh_token":"refresh","expires_in":1});
        let record = process("calendar", &user, token.clone()).unwrap();
        assert_eq!(record["subject"], "verified-123");
        assert!(process("drive", &user, token.clone()).is_err());
        let mut unverified = user;
        unverified["email_verified"] = json!(false);
        assert!(process("calendar", &unverified, token).is_err());
        let old = &record["credentials"];
        let renewed = credential(
            "calendar",
            &json!({"access_token":"another","expires_in":3600}),
            Some(old),
        )
        .unwrap();
        assert_eq!(renewed["refresh"], "refresh");
        assert_eq!(renewed["access"], "another");
        assert!(
            credential(
                "calendar",
                &json!({"access_token":"another","expires_in":3600,"scope":"openid"}),
                Some(old)
            )
            .is_err()
        );
        assert!(
            process(
                "github",
                &json!({"id":9,"login":"guest"}),
                json!({"access_token":"abc","scope":""})
            )
            .is_err()
        );
        assert!(scope("unknown").is_none());
    }

    #[test]
    fn minimal_scopes_and_s256_match_rfc7636() {
        for (name, host, scope) in [
            ("google", "accounts.google.com", "openid"),
            ("github", "github.com", ""),
        ] {
            let auth = provider(name)
                .unwrap()
                .authorize("client", ORIGIN, "a&b", VERIFIER)
                .unwrap();
            let url = Url::parse(&auth).unwrap();
            assert_eq!(url.host_str(), Some(host));
            let q: HashMap<_, _> = url.query_pairs().collect();
            assert_eq!(q["scope"], scope);
            assert_eq!(q["state"], "a&b");
            assert_eq!(q["redirect_uri"], format!("{ORIGIN}/auth/{name}/callback"));
            assert_eq!(q["code_challenge_method"], "S256");
            assert_eq!(
                q["code_challenge"],
                "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
            );
            assert!(!auth.contains(VERIFIER) && !auth.contains("client_secret"));
        }
    }

    #[test]
    fn reject_untrusted_parameters_and_mutable_identities() {
        assert!(!enabled("github.example"));
        let google = provider("google").unwrap();
        let github = provider("github").unwrap();
        for bad in [
            "http://ulemi.example",
            "https://evil@ulemi.example",
            "https://ulemi.example/?next=a",
        ] {
            assert!(google.callback(bad, VERIFIER).is_err());
        }
        assert!(google.callback(ORIGIN, "short").is_err());
        assert!(google.authorize("client", ORIGIN, "", VERIFIER).is_err());
        let user = json!({"sub":"000123","id":456,"email":"unused@example.org"});
        assert_eq!(google.subject(&user).unwrap(), "000123");
        assert_eq!(github.subject(&user).unwrap(), "456");
        let invalid = json!({"id":"456","login":"alice","email":"unused@example.org"});
        assert!(google.subject(&invalid).is_err() && github.subject(&invalid).is_err());
    }

    #[tokio::test]
    async fn rejects_redirects_and_oversized_or_sensitive_errors() {
        for (status, body) in [
            (302, r#"{"sub":"redirect"}"#.to_owned()),
            (200, format!(r#"{{"sub":"{}"}}"#, "x".repeat(65_536))),
            (200, r#"{"error":"private"}"#.to_owned()),
            (400, "private".to_owned()),
        ] {
            let response = axum::http::Response::builder()
                .status(status)
                .body(body)
                .unwrap();
            let err = read(response.into()).await.unwrap_err();
            assert!(!err.1.contains("private"));
        }
    }
}
