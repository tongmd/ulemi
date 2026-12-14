use super::*;
use axum::body::{Body, to_bytes};
use std::collections::HashSet;
use tokio::{
    sync::Barrier,
    task::JoinSet,
    time::{sleep, timeout},
};
use tower::ServiceExt;

async fn request(router: &Router, path: &str, body: Option<Value>, status: StatusCode) -> Value {
    let req = Request::builder()
        .method(if body.is_some() { "POST" } else { "GET" })
        .uri(format!("/api/apps/pack/runs{path}"))
        .header(header::CONTENT_TYPE, "application/json")
        .body(body.map_or_else(Body::empty, |v| Body::from(v.to_string())))
        .unwrap();
    let response = router.clone().oneshot(req).await.unwrap();
    assert_eq!(response.status(), status);
    serde_json::from_slice(&to_bytes(response.into_body(), 128_000).await.unwrap()).unwrap()
}

fn action(id: &str) -> Value {
    json!({"request_id":id, "action":"remaining", "expected_version":1})
}

async fn receipt(router: &Router, id: &str) -> Value {
    timeout(Duration::from_secs(5), async {
        loop {
            let row = request(router, &format!("/{id}"), None, StatusCode::OK).await;
            assert_eq!(row["id"], id);
            if row["status"] != "running" {
                return row;
            }
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn concurrent_runs_commit_once_per_request_and_survive_restart() {
    let _ = rustls_rustcrypto::provider().install_default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("runs.redb");
    let store = Store::open(&path, 128).unwrap();
    let app = json!({"id":"pack","version":1,"spec":ulemi_core::demo("packing",true).unwrap()});
    store
        .write(Mutation {
            changes: vec![Change(Table::Apps, account_key("pack"), Some(app))],
            ..Mutation::default()
        })
        .await
        .unwrap();
    let api = router(State::new(store.clone(), None));

    // All clients race on the same app. Half also share the same request ID.
    const N: usize = 12;
    let barrier = Arc::new(Barrier::new(2 * N));
    let mut clients = JoinSet::new();
    for i in 0..2 * N {
        let (api, barrier) = (api.clone(), barrier.clone());
        clients.spawn(async move {
            let id = if i < N {
                "shared".to_owned()
            } else {
                format!("run-{i}")
            };
            barrier.wait().await;
            let row = request(&api, "", Some(action(&id)), StatusCode::ACCEPTED).await;
            assert_eq!(row["id"], id);
            id
        });
    }
    let mut ids = HashSet::new();
    while let Some(result) = clients.join_next().await {
        ids.insert(result.unwrap());
    }
    assert_eq!(ids.len(), N + 1);
    let mut notes = HashSet::new();
    for id in ids {
        let row = receipt(&api, &id).await;
        assert_eq!(row["status"], "done");
        let note = row["tools"][0]["changes"][0]["id"].as_str().unwrap();
        let key = format!("{}note.{note}", app_prefix("pack"));
        assert_eq!(
            store.snapshot().get(Table::Records, &key).unwrap()["text"],
            row["answer"]
        );
        assert!(notes.insert(key));
    }
    let shared = receipt(&api, "shared").await;
    let mut changed = action("shared");
    changed["context"] = json!({"changed":true});
    request(&api, "", Some(changed), StatusCode::CONFLICT).await;
    let mut stale = action("stale");
    stale["expected_version"] = json!(0);
    request(&api, "", Some(stale), StatusCode::CONFLICT).await;
    request(&api, "/stale", None, StatusCode::NOT_FOUND).await;

    // Simulate losing power after a reservation, before a terminal receipt.
    let pending = json!({"id":"pending","app_id":"pack","action":"remaining","prompt":shared["prompt"],
        "status":"running","context":null,"version":1,"tools":[],"at":now()});
    store
        .write(Mutation {
            changes: vec![
                Change(
                    Table::Jobs,
                    "turn/pack/pending".into(),
                    Some(pending.clone()),
                ),
                Change(
                    Table::Jobs,
                    "active/turn/pack/pending".into(),
                    Some(pending),
                ),
            ],
            ..Mutation::default()
        })
        .await
        .unwrap();
    drop(api);
    drop(store);

    // Store's writer thread releases the database lock asynchronously.
    let store = timeout(Duration::from_secs(5), async {
        loop {
            if let Ok(store) = Store::open(&path, 128) {
                return store;
            }
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap();
    let state = State::new(store.clone(), None);
    agent::recover(&state).await.unwrap();
    let api = router(state);
    let interrupted = receipt(&api, "pending").await;
    assert_eq!(interrupted["status"], "interrupted");
    for row in [shared, interrupted] {
        let id = row["id"].as_str().unwrap();
        assert_eq!(receipt(&api, id).await, row);
        assert_eq!(
            request(&api, "", Some(action(id)), StatusCode::ACCEPTED).await,
            row
        );
    }
    let db = store.snapshot();
    assert_eq!(db.prefix(Table::Jobs, "active/").count(), 0);
    assert_eq!(db.prefix(Table::Jobs, "turn/pack/").count(), N + 2);
    assert_eq!(
        db.prefix(Table::Activity, &app_prefix("pack")).count(),
        N + 2
    );
    assert_eq!(
        db.prefix(Table::Records, &app_prefix("pack"))
            .map(|(k, _)| k.to_owned())
            .collect::<HashSet<_>>(),
        notes
    );
}

// Run in a separate process so every host integration is configured without
// touching credentials or racing the other tests' environment.
#[tokio::test]
async fn guest_workspaces_isolate_host_services() {
    let dir = tempfile::tempdir().unwrap();
    if std::env::var_os("ULEMI_GUEST_FIXTURE").is_none() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        listener.set_nonblocking(true).unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let services = json!([{"id":"host","label":"Host","url":url}]);
        let status = std::process::Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "api::run_tests::guest_workspaces_isolate_host_services",
            ])
            .env_clear()
            .env("ULEMI_GUEST_FIXTURE", "1")
            .env("HOME", dir.path())
            .env("PATH", dir.path())
            .env("CANON_URL", url)
            .env("ULEMI_MCP_SERVERS", services.to_string())
            .env("ULEMI_CONNECTIONS", "1")
            .env("FIRECRAWL_API_KEY", "fixture")
            .status()
            .unwrap();
        assert!(status.success());
        assert_eq!(
            listener.accept().unwrap_err().kind(),
            std::io::ErrorKind::WouldBlock
        );
        return;
    }
    let _ = rustls_rustcrypto::provider().install_default();
    let accounts = Store::open(dir.path().join("accounts.redb"), 16).unwrap();
    let guest = |name: &str| {
        State::guest(
            Store::open(dir.path().join(name), 16).unwrap(),
            provider::GuestLimits::new(accounts.clone(), name.to_owned()),
        )
    };
    let a = guest("a.redb").active();
    let b = guest("b.redb").active();
    assert!(a.canon.is_none() && b.canon.is_none());
    // Even a stale account preference must not grant access to the host CLI.
    a.store
        .write(Mutation {
            changes: vec![Change(
                Table::Preferences,
                format!("connection/{ACCOUNT}/github"),
                Some(json!("owner")),
            )],
            ..Mutation::default()
        })
        .await
        .unwrap();
    assert!(connections::active(&a).is_empty());
    assert!(
        connections::execute(&a, "github_profile", &json!({}), None)
            .await
            .is_err()
    );
    assert!(mcp::active(&a).is_empty());
    assert!(web_sources::firecrawl(&a).is_none());
    async fn call(api: &Router, uri: &str, body: Option<Value>, code: StatusCode) -> Value {
        let req = Request::builder()
            .method(if body.is_some() { "PUT" } else { "GET" })
            .uri(uri)
            .header(header::CONTENT_TYPE, "application/json")
            .body(body.map_or_else(Body::empty, |v| Body::from(v.to_string())))
            .unwrap();
        let res = api.clone().oneshot(req).await.unwrap();
        assert_eq!(res.status(), code, "{uri}");
        serde_json::from_slice(&to_bytes(res.into_body(), 128_000).await.unwrap()).unwrap()
    }
    let (a, b) = (router(a), router(b));
    let ok = StatusCode::OK;
    let rule = json!({"id":"memo","text":"only in a"});
    assert_eq!(
        call(&a, "/api/memory", Some(rule), ok).await["rules"][0]["text"],
        "only in a"
    );
    assert_eq!(call(&b, "/api/memory", None, ok).await["rules"], json!([]));
    assert_eq!(
        call(&a, "/api/overview", None, ok).await["firecrawl"],
        false
    );
    assert_eq!(call(&a, "/api/connections", None, ok).await, json!([]));
    call(
        &a,
        "/api/connections/github",
        Some(json!({"account":"","expected":"owner"})),
        StatusCode::UNPROCESSABLE_ENTITY,
    )
    .await;
    let listed = call(&a, "/api/mcp", None, ok).await;
    assert_eq!(listed.as_array().unwrap().len(), 1);
    assert_eq!(listed[0]["id"], "dates");
    call(
        &a,
        "/api/mcp/host",
        Some(json!({"enabled":true,"expected":""})),
        StatusCode::NOT_FOUND,
    )
    .await;
}
