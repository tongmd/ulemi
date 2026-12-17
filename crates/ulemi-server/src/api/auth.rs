//! The public endpoint authenticates before selecting a private workspace.
//! No raw email addresses, passwords or session tokens enter the account store.
mod identities;
mod password;
use super::*;
use axum::{
    extract::DefaultBodyLimit,
    http::{HeaderMap, Method},
    response::Redirect,
};
use sha2::{Digest, Sha256};
use std::{
    path::{Path as FilePath, PathBuf},
    process::Stdio,
};
use subtle::ConstantTimeEq;
use tokio::{io::AsyncWriteExt, sync::OnceCell};
use tower::ServiceExt;

type StartupError = Box<dyn std::error::Error + Send + Sync>;
type Hub = Arc<Accounts>;
const LIFETIME: u64 = 30 * 86400;
const OWNER: &str = "owner";

#[derive(Clone)]
pub(super) struct Authenticated;

#[derive(Clone)]
pub(super) struct LinkContext {
    hub: Hub,
    workspace: String,
    session: String,
}

struct Link {
    workspace: String,
    mobile_proof: Option<String>,
    state: State,
    service: String,
    revision: Option<String>,
}

struct Accounts {
    origin: String,
    password: String,
    mailer: Option<PathBuf>,
    email_ids: Option<Vec<String>>,
    registry: Store,
    root: PathBuf,
    owner: Router,
    spaces: std::sync::RwLock<HashMap<String, Arc<OnceCell<Router>>>>,
    pending: Mutex<Pending>,
}

#[derive(Default)]
struct Pending {
    challenges: HashMap<String, (u64, Challenge)>,
    limits: HashMap<String, (u64, usize)>,
}

enum Challenge {
    Email {
        workspace: String,
        purpose: Option<EmailPurpose>,
        proof: String,
        remaining: u8,
    },
    Device {
        workspace: String,
        revision: Option<String>,
        method: Option<String>,
    },
    Mobile(identities::Target),
    Bind(identities::Attempt),
    BindReturn(identities::Attempt, String, String),
    Confirm(identities::Candidate),
    Start(Box<Link>),
    LinkReturn {
        link: Box<Link>,
        code: String,
        verifier: String,
    },
    OAuth {
        link: Option<Box<Link>>,
        binding: Option<identities::Attempt>,
        name: String,
        verifier: String,
        next: String,
        challenge: Option<String>,
    },
}

fn seconds() -> u64 {
    (now() / 1000) as u64
}
pub(super) fn hex(bytes: &[u8]) -> String {
    use std::fmt::Write;
    let mut text = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        write!(text, "{b:02x}").unwrap();
    }
    text
}
fn digest(value: &str) -> String {
    hex(&Sha256::digest(value))
}
fn equal(a: &str, b: &str) -> bool {
    bool::from(a.as_bytes().ct_eq(b.as_bytes()))
}
fn random() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("secure randomness unavailable");
    hex(&bytes)
}
fn denied() -> Fault {
    Fault(StatusCode::UNAUTHORIZED, "Sign-in required".into())
}
fn busy() -> Fault {
    Fault(StatusCode::TOO_MANY_REQUESTS, "Try again later".into())
}
fn unavailable() -> Fault {
    Fault(
        StatusCode::SERVICE_UNAVAILABLE,
        "Sign-in unavailable".into(),
    )
}

impl Pending {
    fn limit(&mut self, key: String, max: usize, ttl: u64) -> Api<()> {
        let now = seconds();
        self.limits.retain(|_, (end, _)| *end > now);
        if self.limits.len() >= 8192 {
            return Err(busy());
        }
        let (_, count) = self.limits.entry(key).or_insert((now + ttl, 0));
        if *count >= max {
            return Err(busy());
        }
        *count += 1;
        Ok(())
    }
    fn add(&mut self, key: String, challenge: Challenge, ttl: u64) -> Api<()> {
        let now = seconds();
        self.challenges.retain(|_, (end, _)| *end > now);
        if self.challenges.len() >= 4096 {
            return Err(busy());
        }
        self.challenges.insert(key, (now + ttl, challenge));
        Ok(())
    }
    fn take(&mut self, key: &str) -> Api<Challenge> {
        self.challenges
            .remove(key)
            .filter(|(end, _)| *end > seconds())
            .map(|(_, v)| v)
            .ok_or_else(denied)
    }
}

impl Accounts {
    fn cookie_name(&self, name: &str) -> String {
        let prefix = if self.origin.starts_with("https:") {
            "__Host-"
        } else {
            ""
        };
        format!("{prefix}ulemi-{name}")
    }
    fn cookie<'a>(&self, headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
        let wanted = self.cookie_name(name);
        headers
            .get_all(header::COOKIE)
            .iter()
            .filter_map(|v| v.to_str().ok())
            .flat_map(|s| s.split(';'))
            .filter_map(|s| s.trim().split_once('='))
            .find_map(|(k, v)| (k == wanted).then_some(v))
    }
    fn set(&self, mut response: Response, name: &str, value: &str, seconds: u64) -> Response {
        let secure = if self.origin.starts_with("https:") {
            "; Secure"
        } else {
            ""
        };
        let value = format!(
            "{}={value}; Max-Age={seconds}; Path=/; HttpOnly; SameSite=Lax{secure}",
            self.cookie_name(name)
        );
        response.headers_mut().append(
            header::SET_COOKIE,
            value.parse().expect("server-generated cookie"),
        );
        response
    }
    fn credential(&self, headers: &HeaderMap) -> Option<String> {
        if let Some(header) = headers.get(header::AUTHORIZATION) {
            let a = header.to_str().ok()?;
            if let Some(token) = a.strip_prefix("Bearer ") {
                return Some(token.into());
            }
            let pair = String::from_utf8(STANDARD.decode(a.strip_prefix("Basic ")?).ok()?).ok()?;
            let (name, token) = pair.split_once(':')?;
            return (!name.is_empty()).then(|| token.to_owned());
        }
        self.cookie(headers, "session").map(str::to_owned)
    }
    async fn check_owner(&self, headers: &HeaderMap, value: &str) -> Api<()> {
        let key = ip_limit(headers, "basic");
        let mut pending = self.pending.lock().await;
        if pending
            .limits
            .get(&key)
            .is_some_and(|(end, count)| *end > seconds() && *count >= 30)
        {
            return Err(busy());
        }
        if !equal(&digest(value), &self.password) {
            pending.limit(key, 30, 60)?;
            return Err(denied());
        }
        Ok(())
    }
    async fn identity(&self, headers: &HeaderMap) -> Api<String> {
        self.identity_revision(headers).await.map(|(id, ..)| id)
    }
    async fn identity_revision(
        &self,
        headers: &HeaderMap,
    ) -> Api<(String, Option<String>, Option<String>)> {
        let token = self.credential(headers).ok_or_else(denied)?;
        if headers.contains_key(header::AUTHORIZATION)
            && !(token.len() == 67 && token.starts_with("ua_"))
        {
            self.check_owner(headers, &token).await?;
            return Ok((OWNER.into(), None, None));
        }
        if token.len() != 67 || !token.starts_with("ua_") {
            return Err(denied());
        }
        let snapshot = self.registry.snapshot();
        let session = snapshot
            .get(Table::Accounts, &session_key(&token))
            .filter(|v| v["expires"].as_u64().is_some_and(|exp| exp > seconds()))
            .ok_or_else(denied)?;
        let id = session["id"].as_str().ok_or_else(denied)?;
        let revision = password::revision(snapshot.get(Table::Accounts, &password::key(id)));
        if session["revision"].as_str() != revision {
            return Err(denied());
        }
        let method = session["method"].as_str();
        if let Some(method) = method
            && snapshot
                .get(Table::Accounts, &identities::method_key(id, method))
                .is_none()
        {
            return Err(denied());
        }
        Ok((
            id.to_owned(),
            revision.map(str::to_owned),
            method.map(str::to_owned),
        ))
    }
    async fn issue(&self, id: &str) -> Api<String> {
        self.issue_checked(id, None, None, None).await
    }
    // Compare against the same record that was authenticated, even after
    // waiting for a password hash. Reset and session rotation commit together.
    async fn issue_checked(
        &self,
        id: &str,
        expected: Option<Value>,
        replacement: Option<Value>,
        method: Option<&str>,
    ) -> Api<String> {
        let token = format!("ua_{}", random());
        let key = session_key(&token);
        let credential = password::key(id);
        let revision = password::revision(replacement.as_ref().or(expected.as_ref()));
        let session =
            json!({"id":id,"expires":seconds()+LIFETIME,"revision":revision,"method":method});
        let mut changes = vec![Change(Table::Accounts, key.clone(), Some(session))];
        if let Some(record) = replacement {
            changes.push(Change(Table::Accounts, credential.clone(), Some(record)));
        }
        let mut guards = vec![
            Guard::Missing(Table::Accounts, key),
            Guard::Expected(Table::Accounts, credential, expected),
        ];
        if let Some(method) = method {
            guards.push(Guard::Present(
                Table::Accounts,
                identities::method_key(id, method),
            ));
        }
        self.registry
            .write(Mutation {
                guards,
                changes,
                ..Default::default()
            })
            .await
            .map_err(|e| match e {
                Error::Conflict | Error::Missing => denied(),
                other => other.into(),
            })?;
        Ok(token)
    }
    async fn login(&self, workspace: &str, response: Response) -> Api<Response> {
        let token = self.issue(workspace).await?;
        Ok(self.set(response, "session", &token, LIFETIME))
    }
    fn email_response(&self, token: String, native: bool) -> Response {
        if native {
            return Json(json!({"token":token})).into_response();
        }
        self.set(
            StatusCode::NO_CONTENT.into_response(),
            "session",
            &token,
            LIFETIME,
        )
    }
    fn cell(&self, id: &str) -> Arc<OnceCell<Router>> {
        if let Some(cell) = self.spaces.read().unwrap().get(id) {
            return cell.clone();
        }
        self.spaces
            .write()
            .unwrap()
            .entry(id.to_owned())
            .or_default()
            .clone()
    }
    async fn workspace(&self, id: &str) -> Api<Router> {
        if id == OWNER {
            return Ok(self.owner.clone());
        }
        if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(denied());
        }
        let cell = self.cell(id);
        cell.get_or_try_init(|| async {
            let path = self.root.join(format!("{id}.redb"));
            let usage = provider::GuestLimits::new(self.registry.clone(), id.to_owned());
            let state = tokio::task::spawn_blocking(move || {
                let store = Store::open(&path, 1024).map_err(|_| unavailable())?;
                State::guest(store, usage)
                    .provider_storage(path.with_added_extension("key"))
                    .map_err(|_| unavailable())
            })
            .await
            .map_err(|_| unavailable())??;
            startup(&state).await?;
            Ok(router(state))
        })
        .await
        .cloned()
    }
}

fn session_key(token: &str) -> String {
    format!("session/{}", digest(token))
}
fn ip_limit(headers: &HeaderMap, kind: &str) -> String {
    let ip = headers
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<std::net::IpAddr>().ok());
    format!("{kind}/{ip:?}")
}

pub async fn service(state: State, db: &FilePath) -> Result<Router, StartupError> {
    let Some(raw) = std::env::var_os("ULEMI_PUBLIC_ORIGIN") else {
        return Ok(router(state));
    };
    let origin = raw.into_string().map_err(|_| "Invalid public origin")?;
    let url = reqwest::Url::parse(&origin)?;
    if url.origin().ascii_serialization() != origin
        || !(url.scheme() == "https"
            || url.scheme() == "http"
                && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]")))
    {
        return Err("Public sign-in requires a canonical HTTPS origin".into());
    }
    let password = digest(
        state
            .token
            .as_deref()
            .ok_or("ULEMI_TOKEN required for public sign-in")?,
    );
    let root = db.with_added_extension("workspaces");
    std::fs::create_dir_all(&root)?;
    let registry = Store::open(db.with_added_extension("accounts"), 1024)?;
    let hub = Arc::new(Accounts {
        origin,
        password,
        mailer: std::env::var_os("ULEMI_MAILER").map(PathBuf::from),
        email_ids: std::env::var_os("ULEMI_SIGNIN_EMAILS").map(|list| {
            list.to_string_lossy()
                .split(',')
                .map(|s| digest(&format!("email:{}", s.trim().to_ascii_lowercase())))
                .collect()
        }),
        registry,
        root,
        owner: router(state),
        spaces: Default::default(),
        pending: Default::default(),
    });
    // Scheduled jobs must resume even when a user has not opened a browser yet.
    for file in std::fs::read_dir(&hub.root)? {
        let path = file?.path();
        if path.extension().is_some_and(|ext| ext == "redb")
            && let Some(id) = path.file_stem().and_then(|v| v.to_str())
            && hub.workspace(id).await.is_err()
        {
            eprintln!("Could not resume one workspace");
        }
    }
    let registry = hub.registry.clone();
    tokio::spawn(async move {
        loop {
            let now = seconds();
            let changes = registry
                .snapshot()
                .prefix(Table::Accounts, "session/")
                .filter(|(_, v)| v["expires"].as_u64().is_none_or(|exp| exp <= now))
                .map(|(key, _)| Change(Table::Accounts, key.into(), None))
                .collect::<Vec<_>>();
            if !changes.is_empty() {
                let _ = registry
                    .write(Mutation {
                        changes,
                        ..Default::default()
                    })
                    .await;
            }
            tokio::time::sleep(Duration::from_secs(3600)).await;
        }
    });
    let public = Router::new()
        .route(
            "/health",
            get(|| async { Json(json!({"status":"ok","service":"ulemi"})) }),
        )
        .route(
            "/favicon.ico",
            get(|| async {
                asset(
                    "image/x-icon",
                    include_bytes!("../../../../assets/favicon.ico"),
                )
            }),
        )
        .route(
            "/login",
            get(|| async { Html(include_str!("../../../../web/login.html")) }),
        )
        .route(
            "/login.css",
            get(|| async {
                asset(
                    "text/css; charset=utf-8",
                    include_bytes!("../../../../web/login.css"),
                )
            }),
        )
        .route(
            "/login.js",
            get(|| async {
                asset(
                    "text/javascript; charset=utf-8",
                    include_bytes!("../../../../web/login.js"),
                )
            }),
        )
        .route(
            "/assets/bear.png",
            get(|| async { asset("image/png", include_bytes!("../../../../assets/bear.png")) }),
        )
        .route(
            "/assets/icon.png",
            get(|| async { asset("image/png", include_bytes!("../../../../assets/icon.png")) }),
        )
        .route(
            "/favicon-96x96.png",
            get(|| async {
                asset(
                    "image/png",
                    include_bytes!("../../../../assets/favicon-96x96.png"),
                )
            }),
        )
        .route("/ulemi.apk", get(android_package))
        .route("/auth/options", get(options))
        .route("/auth/owner", post(owner))
        .route("/auth/logout", post(logout))
        .route("/auth/email/start", post(email_start))
        .route("/auth/email/verify", post(email_verify))
        .route("/auth/email/login", post(password::login))
        .route("/auth/mobile/exchange", post(mobile_exchange))
        .route("/api/login-methods", get(identities::list))
        // The authenticated Android bridge accepts mutations only under /api.
        .route("/api/login-methods/device", post(pair))
        .route(
            "/api/login-methods/{provider}/authorize",
            post(identities::authorize),
        )
        .route(
            "/api/login-methods/{provider}/complete",
            post(identities::complete),
        )
        .route("/api/login-methods/confirm", post(identities::confirm))
        .route("/api/login-methods/revoke", post(identities::revoke))
        .route("/api/connections/{service}/complete", post(complete_link))
        .route("/auth/device", post(pair))
        .route("/auth/device/exchange", post(exchange))
        .route("/auth/link/{ticket}", get(begin_link))
        .route("/auth/{provider}", get(authorize))
        .route("/auth/{provider}/callback", get(callback))
        .layer(DefaultBodyLimit::max(4096));
    Ok(public
        .fallback(dispatch)
        .layer(middleware::from_fn_with_state(hub.clone(), boundary))
        .with_state(hub))
}

fn native_client(headers: &HeaderMap) -> bool {
    headers
        .get(header::USER_AGENT)
        .and_then(|s| s.to_str().ok())
        .is_some_and(|ua| ua.contains("UlemiAndroid/") || ua.contains("UlemiMobile/"))
}

fn challenge_needed(h: &Hub, headers: &HeaderMap) -> bool {
    native_client(headers)
        && !headers.contains_key(header::AUTHORIZATION)
        && h.credential(headers).is_none()
}

fn challenge() -> Response {
    (
        StatusCode::UNAUTHORIZED,
        [(header::WWW_AUTHENTICATE, r#"Basic realm="Ulemi""#)],
    )
        .into_response()
}

async fn boundary(Extract(h): Extract<Hub>, req: Request, next: Next) -> Response {
    let headers = req.headers();
    if !matches!(*req.method(), Method::GET | Method::HEAD)
        && (headers
            .get(header::ORIGIN)
            .is_some_and(|v| v != h.origin.as_str())
            || headers
                .get("sec-fetch-site")
                .is_some_and(|v| v != "same-origin" && v != "none"))
    {
        return StatusCode::FORBIDDEN.into_response();
    }
    // These routes bypass dispatch. WKWebView sends its credential only
    // after the first request to a new protection space is challenged.
    let path = req.uri().path();
    let mut response = if (path == "/api/login-methods" || path.starts_with("/api/login-methods/"))
        && challenge_needed(&h, headers)
    {
        challenge()
    } else {
        next.run(req).await
    };
    let headers = response.headers_mut();
    headers.insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("private, no-store"),
    );
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.entry(header::CONTENT_SECURITY_POLICY).or_insert(HeaderValue::from_static("default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'"));
    response
}

fn cell_link(path: &str) -> bool {
    path.strip_prefix("/mini/")
        .and_then(|p| p.strip_suffix('/'))
        .is_some_and(|id| {
            !id.is_empty()
                && id
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"_-".contains(&c))
        })
}

async fn dispatch(Extract(h): Extract<Hub>, mut req: Request) -> Api<Response> {
    let headers = req.headers();
    let id = match h.identity(headers).await {
        Ok(id) => id,
        Err(fault) if fault.0 == StatusCode::TOO_MANY_REQUESTS => return Err(fault),
        Err(_) => {
            let path = req.uri().path();
            let native = native_client(headers);
            if !native
                && !headers.contains_key(header::AUTHORIZATION)
                && req.method() == Method::GET
            {
                if path == "/" {
                    return Ok(Redirect::to("/login").into_response());
                }
                if cell_link(path) {
                    return Ok(Redirect::to(&format!("/login?next={path}")).into_response());
                }
            }
            if native || headers.contains_key(header::AUTHORIZATION) {
                return Ok(challenge());
            }
            return Err(denied());
        }
    };
    let app = h.workspace(&id).await?;
    req.extensions_mut().insert(Authenticated);
    if req.uri().path().ends_with("/authorize") {
        let session = digest(&h.credential(req.headers()).ok_or_else(denied)?);
        req.extensions_mut().insert(LinkContext {
            hub: h,
            workspace: id,
            session,
        });
    }
    req.headers_mut().remove(header::AUTHORIZATION);
    req.headers_mut().remove(header::COOKIE);
    Ok(app.oneshot(req).await.unwrap())
}

async fn options(Extract(h): Extract<Hub>, headers: HeaderMap) -> Json<Value> {
    Json(json!({
        "signed_in": h.identity(&headers).await.is_ok(),
        "email": h.mailer.is_some(),
        "restricted": h.email_ids.is_some(),
        "google": oauth::enabled("google"),
        "github": oauth::enabled("github")
    }))
}
#[derive(Deserialize)]
struct Password {
    password: String,
    #[serde(default)]
    native: bool,
}
async fn owner(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<Password>,
) -> Api<Response> {
    h.check_owner(&headers, &input.password).await?;
    if input.native {
        return Ok(Json(json!({"token": h.issue(OWNER).await?})).into_response());
    }
    h.login(OWNER, StatusCode::NO_CONTENT.into_response()).await
}

async fn logout(Extract(h): Extract<Hub>, headers: HeaderMap) -> Api<Response> {
    if let Some(token) = h.credential(&headers)
        && token.starts_with("ua_")
        && h.registry
            .snapshot()
            .get(Table::Accounts, &session_key(&token))
            .is_some()
    {
        h.registry
            .write(Mutation {
                changes: vec![Change(Table::Accounts, session_key(&token), None)],
                ..Default::default()
            })
            .await?;
    }
    Ok(h.set(StatusCode::NO_CONTENT.into_response(), "session", "", 0))
}

#[derive(Deserialize)]
struct Code {
    code: String,
}

async fn pair(Extract(h): Extract<Hub>, headers: HeaderMap) -> Api<Json<Value>> {
    let (id, revision, method) = h.identity_revision(&headers).await?;
    let mut pending = h.pending.lock().await;
    pending.limit(format!("pair/{id}"), 10, 60)?;
    const ALPHABET: &[u8] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    let mut bytes = [0u8; 10];
    getrandom::fill(&mut bytes).map_err(|_| unavailable())?;
    let code: String = "UM-"
        .chars()
        .chain(bytes.map(|b| ALPHABET[usize::from(b) % ALPHABET.len()] as char))
        .collect();
    pending
        .challenges
        .retain(|_, (_, c)| !matches!(c,Challenge::Device{workspace,..} if workspace==&id));
    pending.add(
        digest(&code),
        Challenge::Device {
            workspace: id,
            revision,
            method,
        },
        180,
    )?;
    Ok(Json(json!({"code":code})))
}

async fn exchange(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<Code>,
) -> Api<Json<Value>> {
    let mut pending = h.pending.lock().await;
    pending.limit(ip_limit(&headers, "exchange"), 30, 60)?;
    let code = input.code.trim().to_ascii_uppercase();
    if !code.starts_with("UM-") || code.len() != 13 {
        return Err(denied());
    }
    let Challenge::Device {
        workspace,
        revision,
        method,
    } = pending.take(&digest(&code))?
    else {
        return Err(denied());
    };
    drop(pending);
    let credential = password::record(&h, &workspace);
    if password::revision(credential.as_ref()) != revision.as_deref() {
        return Err(denied());
    }
    Ok(Json(
        json!({"token":h.issue_checked(&workspace,credential,None,method.as_deref()).await?}),
    ))
}

#[derive(Deserialize)]
#[serde(rename_all = "lowercase")]
enum EmailPurpose {
    Register,
    Reset,
}

#[derive(Deserialize)]
struct Address {
    email: String,
    purpose: Option<EmailPurpose>,
}

fn valid_address(value: &str) -> bool {
    let Some((local, domain)) = value.split_once('@') else {
        return false;
    };
    value.len() <= 254
        && (1..=64).contains(&local.len())
        && !local.starts_with(['-', '.'])
        && !local.ends_with('.')
        && !local.contains("..")
        && local
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b".-_+".contains(&b))
        && domain.contains('.')
        && domain.split('.').all(|part| {
            (1..=63).contains(&part.len())
                && !part.starts_with('-')
                && !part.ends_with('-')
                && part.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
}

async fn send_email(exe: &FilePath, address: &str, code: &str) -> Api<()> {
    let mut child = tokio::process::Command::new(exe)
        .env_clear()
        .envs(
            std::env::vars()
                .filter(|(key, _)| matches!(key.as_str(), "PATH" | "HOME" | "TMPDIR" | "LANG")),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|_| unavailable())?;
    let data = format!("{}\n", json!({"to":address,"code":code}));
    child
        .stdin
        .take()
        .ok_or_else(unavailable)?
        .write_all(data.as_bytes())
        .await
        .map_err(|_| unavailable())?;
    if !child.wait().await.is_ok_and(|status| status.success()) {
        return Err(unavailable());
    }
    Ok(())
}

async fn email_start(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<Address>,
) -> Api<Response> {
    let exe = h.mailer.as_deref().ok_or_else(unavailable)?;
    let address = input.email.trim().to_ascii_lowercase();
    if !valid_address(&address) {
        return Err(Fault::bad("Invalid email"));
    }
    let workspace = digest(&format!("email:{address}"));
    let allowed = h
        .email_ids
        .as_ref()
        .is_none_or(|ids| ids.contains(&workspace));
    {
        let mut pending = h.pending.lock().await;
        pending.limit(format!("cool/{workspace}"), 1, 60)?;
        pending.limit(format!("mail/{workspace}"), 6, 3600)?;
        pending.limit(ip_limit(&headers, "mail"), 12, 3600)?;
        if allowed {
            pending.limit("mails".into(), 40, 3600)?;
            pending.limit("daily".into(), 150, 86400)?;
        }
    }
    let browser = random();
    // Do not disclose the address list or create a redeemable challenge.
    if !allowed {
        tokio::time::sleep(Duration::from_secs(2)).await;
        return Ok(h.set(
            StatusCode::NO_CONTENT.into_response(),
            "email",
            &browser,
            300,
        ));
    }
    let mut digits = String::new();
    while digits.len() < 6 {
        let mut b = [0u8; 1];
        getrandom::fill(&mut b).map_err(|_| unavailable())?;
        if b[0] < 250 {
            digits.push(char::from(b'0' + b[0] % 10))
        }
    }
    tokio::time::timeout(Duration::from_secs(15), send_email(exe, &address, &digits))
        .await
        .map_err(|_| unavailable())??;
    let mut pending = h.pending.lock().await;
    pending
        .challenges
        .retain(|_, (_, c)| !matches!(c,Challenge::Email{workspace:id,..} if id==&workspace));
    pending.add(
        digest(&browser),
        Challenge::Email {
            workspace,
            purpose: input.purpose,
            proof: digest(&format!("{browser}:{digits}")),
            remaining: 5,
        },
        300,
    )?;
    Ok(h.set(
        StatusCode::NO_CONTENT.into_response(),
        "email",
        &browser,
        300,
    ))
}

#[derive(Deserialize)]
struct VerifyEmail {
    code: String,
    password: Option<String>,
    #[serde(default)]
    native: bool,
}

async fn email_verify(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<VerifyEmail>,
) -> Api<Response> {
    if let Some(value) = &input.password {
        password::validate(value)?;
    }
    let browser = h.cookie(&headers, "email").ok_or_else(denied)?;
    let key = digest(browser);
    let mut pending = h.pending.lock().await;
    let Some((
        end,
        Challenge::Email {
            proof,
            remaining,
            purpose,
            ..
        },
    )) = pending.challenges.get_mut(&key)
    else {
        return Err(denied());
    };
    if *end <= seconds() || *remaining == 0 {
        return Err(denied());
    }
    if purpose.is_some() != input.password.is_some() {
        return Err(Fault::bad("Password does not match verification purpose"));
    }
    if !equal(&digest(&format!("{browser}:{}", input.code)), proof) {
        *remaining -= 1;
        return Err(denied());
    }
    // Do not burn a valid code when the password workers are busy.
    let reset = input
        .password
        .map(|value| password::reserve().map(|slot| (value, slot)))
        .transpose()?;
    let Challenge::Email {
        workspace, purpose, ..
    } = pending.take(&key)?
    else {
        return Err(denied());
    };
    drop(pending);
    let expected = password::record(&h, &workspace);
    // Reveal registration state only after checking the email code. A verified
    // OTP-only account may set its first password without losing its workspace.
    match purpose {
        Some(EmailPurpose::Register) if password::revision(expected.as_ref()).is_some() => {
            return Err(Fault(
                StatusCode::CONFLICT,
                "Account already has a password".into(),
            ));
        }
        Some(EmailPurpose::Reset)
            if expected.is_none() && !h.spaces.read().unwrap().contains_key(&workspace) =>
        {
            return Err(Fault(StatusCode::CONFLICT, "No account to reset".into()));
        }
        _ => {}
    }
    let replacement = match reset {
        Some((value, slot)) => Some(password::create(value, slot).await?),
        None if expected.is_none() => Some(json!({"verified":true})),
        None => None,
    };
    let token = h
        .issue_checked(&workspace, expected, replacement, None)
        .await?;
    let response = h.email_response(token, input.native);
    Ok(if input.native {
        response
    } else {
        h.set(response, "email", "", 0)
    })
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct OAuthQuery {
    next: String,
    state: String,
    code: String,
    error: String,
    challenge: Option<String>,
}

// Only static stage labels. Never format URLs, request fields or provider errors.
fn drive_stage(service: &str, stage: &'static str) {
    if service == "drive" {
        eprintln!("[drive-link] {stage}");
    }
}

// Browser links verify the workspace at start and callback. Native links
// can finish only in the initiating app session, even if Safari is signed
// into a different workspace. The browser never receives an app session.
impl LinkContext {
    pub(super) async fn issue(
        self,
        state: State,
        service: String,
        revision: Option<String>,
        mobile: bool,
    ) -> Api<Json<Value>> {
        let ticket = random();
        let mut pending = self.hub.pending.lock().await;
        pending.limit(format!("links/{}", self.workspace), 30, 60)?;
        drive_stage(
            &service,
            if mobile {
                "authorize.mobile"
            } else {
                "authorize.web"
            },
        );
        let link = Link {
            workspace: self.workspace,
            mobile_proof: mobile.then(|| digest(&format!("{}:{ticket}", self.session))),
            state,
            service,
            revision,
        };
        pending.add(digest(&ticket), Challenge::Start(Box::new(link)), 600)?;
        Ok(Json(
            json!({"url":format!("{}/auth/link/{ticket}",self.hub.origin)}),
        ))
    }
}

fn link_path(path: &str) -> bool {
    path.strip_prefix("/auth/link/")
        .is_some_and(|id| id.len() == 64 && id.bytes().all(|b| b.is_ascii_hexdigit()))
}

async fn begin_link(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Path(ticket): Path<String>,
    Query(params): Query<HashMap<String, String>>,
) -> Api<Response> {
    let path = format!("/auth/link/{ticket}");
    if !link_path(&path) {
        return Err(Fault::missing());
    }
    let mobile = params.get("mobile").is_some_and(|v| v == "1");
    let workspace = if mobile {
        None
    } else {
        let Ok(id) = h.identity(&headers).await else {
            return Ok(Redirect::to(&format!("/login?next={path}")).into_response());
        };
        Some(id)
    };
    let mut pending = h.pending.lock().await;
    let key = digest(&ticket);
    if matches!(pending.challenges.get(&key), Some((_, Challenge::Bind(_)))) {
        return identities::begin(
            &h,
            &headers,
            &mut pending,
            &key,
            workspace.as_deref(),
            mobile,
        );
    }
    if !matches!(pending.challenges.get(&key),Some((_,Challenge::Start(l)))
        if l.mobile_proof.is_some() == mobile && workspace.as_ref().is_none_or(|w| w == &l.workspace))
    {
        if mobile {
            return Ok(Redirect::to("ulemi://connect?error=1").into_response());
        }
        return Ok(Redirect::to("/?connected=error").into_response());
    }
    let Challenge::Start(link) = pending.take(&key)? else {
        return Err(denied());
    };
    let name = oauth::for_service(&link.service)
        .ok_or_else(denied)?
        .to_owned();
    let (browser, state, verifier) = (random(), random(), random());
    let url = oauth::begin_link(&link.service, &h.origin, &state, &verifier)?;
    drive_stage(&link.service, "begin.redirect");
    pending.add(
        digest(&format!("{name}:{browser}:{state}")),
        Challenge::OAuth {
            name,
            verifier,
            next: "/".into(),
            link: Some(link),
            binding: None,
            challenge: None,
        },
        600,
    )?;
    Ok(h.set(Redirect::to(&url).into_response(), "oauth", &browser, 600))
}

async fn authorize(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Path(name): Path<String>,
    Query(params): Query<OAuthQuery>,
) -> Api<Response> {
    if params
        .challenge
        .as_deref()
        .is_some_and(|value| !mobile_hex(value))
    {
        return Err(Fault::bad("Invalid mobile challenge"));
    }
    let next =
        if params.next == "/login?device=1" || cell_link(&params.next) || link_path(&params.next) {
            params.next
        } else {
            "/".into()
        };
    let browser = random();
    let state = random();
    let verifier = random();
    let url = oauth::begin(&name, &h.origin, &state, &verifier)?;
    let mut pending = h.pending.lock().await;
    pending.limit(ip_limit(&headers, "oauth"), 60, 60)?;
    pending.add(
        digest(&format!("{name}:{browser}:{state}")),
        Challenge::OAuth {
            link: None,
            binding: None,
            name,
            verifier,
            next,
            challenge: params.challenge,
        },
        600,
    )?;
    Ok(h.set(Redirect::to(&url).into_response(), "oauth", &browser, 600))
}

async fn callback(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Path(name): Path<String>,
    Query(params): Query<OAuthQuery>,
) -> Api<Response> {
    let browser = h.cookie(&headers, "oauth").unwrap_or_default();
    let key = digest(&format!("{name}:{browser}:{}", params.state));
    let Ok(Challenge::OAuth {
        link,
        binding,
        name,
        verifier,
        next,
        challenge,
    }) = h.pending.lock().await.take(&key)
    else {
        return Ok(Redirect::to("/login?error=1").into_response());
    };
    if let Some(binding) = binding {
        return identities::callback(&h, &headers, binding, params.code, verifier).await;
    }
    if let Some(link) = link {
        let accepted = params.error.is_empty()
            && !params.code.is_empty()
            && params.code.len()
                <= if link.mobile_proof.is_some() {
                    2048
                } else {
                    4096
                };
        drive_stage(
            &link.service,
            if accepted {
                "callback.code"
            } else if params.error == "access_denied" {
                "callback.denied"
            } else {
                "callback.failed"
            },
        );
        if let Some(proof) = &link.mobile_proof {
            let mut location = "ulemi://connect?error=1".to_owned();
            if accepted {
                let handoff = random();
                let key = link_key(&link.workspace, &link.service, proof, &handoff);
                h.pending.lock().await.add(
                    key,
                    Challenge::LinkReturn {
                        link,
                        code: params.code,
                        verifier,
                    },
                    90,
                )?;
                location = format!("ulemi://connect?code={handoff}");
            }
            return Ok(h.set(Redirect::to(&location).into_response(), "oauth", "", 0));
        }
        let result = async {
            if !accepted || h.identity(&headers).await? != link.workspace {
                return Err(denied());
            }
            save_link(&h, &headers, &link, &params.code, &verifier).await
        }
        .await;
        let status = match result {
            Ok(()) => link.service.as_str(),
            Err(Fault(_, error)) if error == oauth::DRIVE_SCOPE_REQUIRED => {
                "error&reason=drive_scope_required"
            }
            Err(Fault(_, error)) if error == oauth::DRIVE_EXCHANGE_FAILED => {
                "error&reason=drive_exchange_failed"
            }
            Err(_) => "error",
        };
        let response = Redirect::to(&format!("/?connected={status}")).into_response();
        return Ok(h.set(response, "oauth", "", 0));
    }
    let result = oauth::finish(&name, &h.origin, &params.code, &verifier)
        .await
        .and_then(|subject| identities::Target::resolve(&h, &name, &subject));
    if let Some(challenge) = challenge {
        let mut location = "ulemi://signin?error=1".to_owned();
        if let Ok(target) = result {
            let code = random();
            if h.pending
                .lock()
                .await
                .add(mobile_key(&code, &challenge), Challenge::Mobile(target), 90)
                .is_ok()
            {
                location = format!("ulemi://signin?code={code}");
            }
        }
        return Ok(h.set(Redirect::to(&location).into_response(), "oauth", "", 0));
    }
    let response = match result {
        Ok(target) => {
            let token = target.issue(&h).await?;
            h.set(
                Redirect::to(&next).into_response(),
                "session",
                &token,
                LIFETIME,
            )
        }
        Err(_) => Redirect::to(if next == "/login?device=1" {
            "/login?device=1&error=1"
        } else {
            "/login?error=1"
        })
        .into_response(),
    };
    Ok(h.set(response, "oauth", "", 0))
}

#[derive(Deserialize)]
struct CompleteLink {
    ticket: String,
    code: String,
}

fn link_key(workspace: &str, service: &str, proof: &str, code: &str) -> String {
    digest(&format!("link:{workspace}:{service}:{proof}:{code}"))
}

async fn save_link(
    h: &Hub,
    headers: &HeaderMap,
    link: &Link,
    code: &str,
    verifier: &str,
) -> Api<()> {
    let service = &link.service;
    let record = oauth::finish_link(service, &h.origin, code, verifier)
        .await
        .inspect_err(|e| {
            drive_stage(
                service,
                if e.1 == oauth::DRIVE_SCOPE_REQUIRED {
                    "exchange.scope_required"
                } else {
                    "exchange.failed"
                },
            );
        })?;
    if h.identity(headers).await? != link.workspace {
        return Err(denied());
    }
    let result = connections::linked(&link.state, service, link.revision.clone(), record).await;
    drive_stage(
        service,
        if result.is_ok() {
            "save.ok"
        } else {
            "save.failed"
        },
    );
    result
}

async fn complete_link(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Path(service): Path<String>,
    Json(input): Json<CompleteLink>,
) -> Api<Response> {
    if challenge_needed(&h, &headers) {
        drive_stage(&service, "complete.challenge");
        return Ok(challenge());
    }
    let workspace = h.identity(&headers).await?;
    drive_stage(&service, "complete.received");
    if !mobile_hex(&input.ticket)
        || !mobile_hex(&input.code)
        || oauth::for_service(&service).is_none()
    {
        return Err(denied());
    }
    let session = digest(&h.credential(&headers).ok_or_else(denied)?);
    let proof = digest(&format!("{session}:{}", input.ticket));
    let key = link_key(&workspace, &service, &proof, &input.code);
    let Challenge::LinkReturn {
        link,
        code,
        verifier,
    } = h.pending.lock().await.take(&key)?
    else {
        return Err(denied());
    };
    save_link(&h, &headers, &link, &code, &verifier).await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

fn mobile_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || matches!(b, b'a'..=b'f'))
}

// The browser receives only a one-use code, bound to the initiating app's
// verifier. A different verifier cannot consume the legitimate handoff.
fn mobile_key(code: &str, challenge: &str) -> String {
    digest(&format!("mobile:{code}:{challenge}"))
}

#[derive(Deserialize)]
struct MobileExchange {
    code: String,
    verifier: String,
}

async fn mobile_exchange(
    Extract(h): Extract<Hub>,
    headers: HeaderMap,
    Json(input): Json<MobileExchange>,
) -> Api<Json<Value>> {
    let mut pending = h.pending.lock().await;
    pending.limit(ip_limit(&headers, "mobile"), 30, 60)?;
    if !mobile_hex(&input.code) || !mobile_hex(&input.verifier) {
        return Err(denied());
    }
    let key = mobile_key(&input.code, &digest(&input.verifier));
    let Challenge::Mobile(target) = pending.take(&key)? else {
        return Err(denied());
    };
    drop(pending);
    Ok(Json(json!({"token": target.issue(&h).await?})))
}
