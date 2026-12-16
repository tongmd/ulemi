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

async fn reopen(path: &std::path::Path) -> Store {
    // Store's writer thread releases the database lock asynchronously.
    timeout(Duration::from_secs(5), async {
        loop {
            if let Ok(store) = Store::open(path, 128) {
                return store;
            }
            sleep(Duration::from_millis(10)).await;
        }
    })
    .await
    .unwrap()
}

async fn call(api: &Router, uri: &str, body: Option<Value>, code: StatusCode) -> Value {
    let req = Request::builder()
        .method(if body.is_some() { "PUT" } else { "GET" })
        .uri(uri)
        .header(header::CONTENT_TYPE, "application/json")
        .body(body.map_or_else(Body::empty, |v| Body::from(v.to_string())))
        .unwrap();
    let res = api.clone().oneshot(req).await.unwrap();
    assert_eq!(res.status(), code, "{uri}");
    if code.is_success() {
        serde_json::from_slice(&to_bytes(res.into_body(), 128_000).await.unwrap()).unwrap()
    } else {
        Value::Null
    }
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

    let store = reopen(&path).await;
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
    let owner = State::new(
        Store::open(dir.path().join("owner.redb"), 16).unwrap(),
        None,
    );
    memory::rename(&owner, "Owner").await.unwrap();
    memory::remember(&owner, "city", "owner only")
        .await
        .unwrap();
    memory::rename(&a, "Guest").await.unwrap();
    assert_eq!(memory::name(&b), "Ulemi");
    assert_eq!(memory::name(&owner), "Owner");
    assert!(!memory::context(&a, "owner").contains("owner only"));
    assert!(memory::rules(&b).is_empty());
    let (a, b) = (router(a), router(b));
    let ok = StatusCode::OK;
    let rule = json!({"id":"memo","text":"only in a"});
    let saved = call(&a, "/api/memory", Some(rule), ok).await;
    assert_eq!(saved["rules"][0]["id"], "memo");
    assert_eq!(saved["rules"][0]["text"], "only in a");
    assert!(!memory::context(&owner, "only in a").contains("only in a"));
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

#[tokio::test]
async fn memory_editor_controls_learning_independently_of_name() {
    let _ = rustls_rustcrypto::provider().install_default();
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("owner.redb");
    let state = State::new(Store::open(&path, 32).unwrap(), None);
    let api = router(state.clone());
    let read = || call(&api, "/api/memory", None, StatusCode::OK);
    let save = |edit| call(&api, "/api/memory", Some(edit), StatusCode::OK);
    assert_eq!(
        read().await,
        json!({"learning":true,"assistant_name":"Ulemi","persona":memory::persona(&state),"rules":[]})
    );
    let first = save(json!({"text":"  Walking tours  "})).await;
    assert_eq!(first["rules"][0]["text"], "Walking tours");
    assert_eq!(first, save(json!({"text":"walking   TOURS"})).await);
    let id = &first["rules"][0]["id"];
    save(json!({"assistant_name":" 小熊 "})).await;
    // Queue an automatic write behind a disable, while both still see the
    // enabled snapshot. The commit must check learning again.
    let hold = state.memory_writer.lock().await;
    let (disabled, raced, ()) = tokio::join!(biased;
        memory::edit(Extract(state.clone()),Json(memory::Edit::Learning{learning:false})),
        memory::remember(&state, "city", "queued write"),
        async { drop(hold) }
    );
    raced.unwrap();
    assert_eq!(disabled.unwrap().0, save(json!({"learning":false})).await);
    assert_eq!(
        call(&api, "/api/memory?profile=1", None, StatusCode::OK).await,
        json!({"assistant_name":"小熊"})
    );
    assert!(!memory::learning(&state));
    assert!(memory::rules(&state).is_empty());
    assert_eq!(
        serde_json::from_str::<Value>(&memory::context(&state, "Walking")).unwrap(),
        json!({"assistant_name":"小熊","persona":memory::persona(&state),"rules":[]})
    );
    let before = read().await;
    assert_eq!(before["rules"], first["rules"]);
    memory::remember(&state, "city", "disabled write")
        .await
        .unwrap();
    assert_eq!(read().await, before);
    for bad in [
        json!({"id":"x/../b","text":"escape"}),
        json!({"text":" "}),
        json!({"forget":true}),
        json!({"id":id,"forget":true,"text":"conflict"}),
        json!({"assistant_name":"x\ny"}),
        json!({"assistant_name":"熊".repeat(33)}),
        json!({"text":"x".repeat(4001)}),
        json!({"learning":true,"text":"ambiguous"}),
    ] {
        call(
            &api,
            "/api/memory",
            Some(bad),
            StatusCode::UNPROCESSABLE_ENTITY,
        )
        .await;
    }
    assert_eq!(read().await, before);
    let edited = save(json!({"id":id,"text":"Cycling tours"})).await;
    assert_eq!(edited["rules"][0]["text"], "Cycling tours");
    drop(api);
    drop(state);
    let state = State::new(reopen(&path).await, None);
    let api = router(state.clone());
    let save = |edit| call(&api, "/api/memory", Some(edit), StatusCode::OK);
    assert_eq!(
        call(&api, "/api/memory", None, StatusCode::OK).await,
        edited
    );
    assert!(memory::rules(&state).is_empty());
    save(json!({"learning":true})).await;
    assert_eq!(
        memory::rules(&state),
        [json!({"id":id,"text":"Cycling tours"})]
    );
    assert_eq!(
        save(json!({"assistant_name":"  "})).await["assistant_name"],
        "Ulemi"
    );
    assert_eq!(
        save(json!({"id":id,"forget":true})).await["rules"],
        json!([])
    );
    memory::forget(&state, id.as_str().unwrap()).await.unwrap();
    assert!(memory::rules(&state).is_empty());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn memory_concurrent_retries_and_keyed_updates_are_idempotent() {
    let _ = rustls_rustcrypto::provider().install_default();
    let dir = tempfile::tempdir().unwrap();
    let state = State::new(
        Store::open(dir.path().join("writes.redb"), 32).unwrap(),
        None,
    );
    const N: usize = 96;
    let barrier = Arc::new(Barrier::new(N));
    let mut clients = JoinSet::new();
    for i in 0..N {
        let (barrier, state) = (barrier.clone(), state.active());
        clients.spawn(async move {
            barrier.wait().await;
            if i % 3 == 0 {
                memory::remember(&state, "", "same note").await.unwrap();
            } else {
                let k = i % 16;
                memory::remember(&state, &format!("key {k}"), &format!("fact {k}"))
                    .await
                    .unwrap();
            }
        });
    }
    while let Some(result) = clients.join_next().await {
        result.unwrap();
    }
    let rows = memory::rules(&state);
    assert_eq!(rows.len(), 17);
    let id = &rows.iter().find(|r| r["text"] == "fact 1").unwrap()["id"];
    memory::remember(&state, "KEY  1", "edited").await.unwrap();
    let revision = || {
        state
            .store
            .snapshot()
            .get(Table::Accounts, ACCOUNT)
            .unwrap()["memory_revision"]
            .clone()
    };
    let old = revision();
    memory::remember(&state, "key 1", "edited").await.unwrap();
    memory::remember(&state, "", " same   NOTE").await.unwrap();
    assert_eq!(revision(), old);
    let after = memory::rules(&state);
    assert_eq!(after.len(), 17);
    assert!(after.contains(&json!({"id":id,"text":"edited"})));
    assert!(!after.iter().any(|r| r["text"] == "fact 1"));
}

#[tokio::test]
async fn memory_existing_rules_are_ranked_bounded_and_never_evicted() {
    let _ = rustls_rustcrypto::provider().install_default();
    let dir = tempfile::tempdir().unwrap();
    let state = State::new(
        Store::open(dir.path().join("legacy.redb"), 32).unwrap(),
        None,
    );
    let mut changes = vec![
        Change(
            Table::Accounts,
            ACCOUNT.into(),
            Some(json!({"learning":true,"other":42})),
        ),
        Change(
            Table::Preferences,
            account_key("gone"),
            Some(json!({"id":"gone","text":"forgotten","forgotten":true})),
        ),
        Change(
            Table::Preferences,
            "another/secret".into(),
            Some(json!({"id":"secret","text":"secret"})),
        ),
    ];
    for i in 0..256 {
        let id = format!("row-{i}");
        let text = match i {
            0 => "滑雪旅行优先安排周末".into(),
            1 => "Choose bicycle routes".into(),
            _ => format!("{}-{i}", "平".repeat(400)),
        };
        changes.push(Change(
            Table::Preferences,
            account_key(&id),
            Some(json!({"id":id,"text":text,"updated_at":i})),
        ));
    }
    state
        .store
        .write(Mutation {
            changes,
            ..Default::default()
        })
        .await
        .unwrap();
    for (query, expected) in [("我想去滑雪", "row-0"), ("BICYCLE trip", "row-1")] {
        let context = memory::context(&state, query);
        assert!(
            context.len() <= 4096 && !context.contains("secret") && !context.contains("forgotten")
        );
        let ranked: Value = serde_json::from_str(&context).unwrap();
        assert_eq!(ranked["rules"][0]["id"], expected);
        assert!(ranked["rules"].as_array().unwrap().len() <= 8);
    }
    assert_eq!(
        memory::remember(&state, "", "extra").await.unwrap_err().0,
        StatusCode::CONFLICT
    );
    assert_eq!(memory::rules(&state).len(), 256);
    memory::forget(&state, "row-1").await.unwrap();
    // Exercise independent writers with different locks sharing one store.
    let second = State::new(state.store.clone(), None);
    let (a, b) = tokio::join!(
        memory::remember(&state, "", "extra-a"),
        memory::remember(&second, "", "extra-b")
    );
    assert_ne!(a.is_ok(), b.is_ok());
    assert_eq!(a.and(b).unwrap_err().0, StatusCode::CONFLICT);
    let rows = memory::rules(&state);
    assert_eq!(rows.len(), 256);
    assert_eq!(
        rows.iter()
            .filter(|r| r["text"] == "extra-a" || r["text"] == "extra-b")
            .count(),
        1
    );
    let db = state.store.snapshot();
    assert_eq!(db.get(Table::Accounts, ACCOUNT).unwrap()["other"], 42);
    assert!(db.get(Table::Preferences, "another/secret").is_some());
    assert!(db.get(Table::Preferences, &account_key("gone")).is_some());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn memory_markdown_is_private_atomic_and_authoritative_after_restart() {
    use std::fs;
    let _ = rustls_rustcrypto::provider().install_default();
    let dir = tempfile::tempdir().unwrap();
    let db = dir.path().join("personal.redb");
    let path = dir.path().join("personal.redb.agent/MEMORY.md");
    let open = |store| State::new(store, None).provider_storage(db.with_added_extension("key"));
    let initial = State::new(Store::open(&db, 32).unwrap(), None);
    memory::remember(&initial, "travel", "Prefer trains")
        .await
        .unwrap();
    let state = open(initial.store.clone()).unwrap();
    drop(initial);
    assert_eq!(memory::rules(&state)[0]["text"], "Prefer trains");
    let name = "Kitty";
    memory::rename(&state, name).await.unwrap();
    let api = router(state.clone());
    let save = |edit| call(&api, "/api/memory", Some(edit), StatusCode::OK);
    let style = "温柔，简洁。\n\n## Learning\n<!-- a heading is just text -->";
    assert_eq!(save(json!({"persona":style})).await["persona"], style);
    assert!(
        memory::set_persona(&state, &"猫".repeat(1001))
            .await
            .is_err()
    );
    let mut clients = JoinSet::new();
    for i in 0..24 {
        let state = state.active();
        clients.spawn(async move {
            memory::remember(
                &state,
                "",
                &format!("line {}\n\n## Persona\n<!-- text -->", i % 8),
            )
            .await
            .unwrap()
        });
    }
    while let Some(result) = clients.join_next().await {
        result.unwrap();
    }
    let saved = save(json!({"learning":false})).await;
    assert_eq!(saved["rules"].as_array().unwrap().len(), 9);
    let context: Value = serde_json::from_str(&memory::context(&state, "trains")).unwrap();
    assert_eq!(
        context,
        json!({"assistant_name":name,"persona":style,"rules":[]})
    );
    let raw = fs::read_to_string(&path).unwrap();
    assert!(
        raw.contains("## Assistant\n> Kitty")
            && raw.contains("## Learning\nfalse")
            && raw.contains("Prefer trains")
    );
    assert_eq!(fs::read_dir(path.parent().unwrap()).unwrap().count(), 1);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        assert_eq!(
            fs::metadata(path.parent().unwrap())
                .unwrap()
                .permissions()
                .mode()
                & 0o777,
            0o700
        );
    }
    let get = || {
        Request::builder()
            .uri("/api/memory/file")
            .body(Body::empty())
            .unwrap()
    };
    assert_eq!(
        api.clone().oneshot(get()).await.unwrap().status(),
        StatusCode::UNAUTHORIZED
    );
    let mut req = get();
    req.extensions_mut().insert(auth::Authenticated);
    let res = api.oneshot(req).await.unwrap();
    assert_eq!(res.status(), StatusCode::OK);
    assert_eq!(
        res.headers()[header::CONTENT_TYPE],
        "text/plain; charset=utf-8"
    );
    assert_eq!(res.headers()[header::CACHE_CONTROL], "no-store");
    assert_eq!(res.headers()[header::X_CONTENT_TYPE_OPTIONS], "nosniff");
    assert_eq!(
        to_bytes(res.into_body(), 128_000).await.unwrap().as_ref(),
        raw.as_bytes()
    );

    let other = dir.path().join("other.redb");
    let other = State::new(Store::open(&other, 16).unwrap(), None)
        .provider_storage(other.with_added_extension("key"))
        .unwrap();
    assert_eq!(memory::name(&other), "Ulemi");
    assert!(memory::rules(&other).is_empty());
    let edited = raw
        .replace("> Kitty", "> Luna")
        .replace("Prefer trains", "Prefer walking");
    fs::write(&path, &edited).unwrap();
    assert_eq!(
        memory::rename(&state, "blocked").await.unwrap_err().0,
        StatusCode::CONFLICT
    );
    assert_eq!(fs::read_to_string(&path).unwrap(), edited);
    assert_eq!(memory::name(&state), "Luna");
    memory::rename(&state, "Luna Two").await.unwrap();
    assert!(
        fs::read_to_string(&path)
            .unwrap()
            .contains("Prefer walking")
    );
    memory::rename(&state, "Luna").await.unwrap();
    drop(state);
    let state = open(reopen(&db).await).unwrap();
    assert_eq!(memory::name(&state), "Luna");
    assert_eq!(memory::persona(&state), style);
    assert!(!memory::learning(&state));
    let api = router(state.clone());
    call(
        &api,
        "/api/memory",
        Some(json!({"learning":true})),
        StatusCode::OK,
    )
    .await;
    assert!(
        memory::rules(&state)
            .iter()
            .any(|r| r["text"] == "Prefer walking")
    );
    memory::remember(&state, "travel", "Prefer bicycles")
        .await
        .unwrap();
    assert_eq!(memory::rules(&state).len(), 9);
    memory::set_persona(&state, " ").await.unwrap();
    assert_eq!(memory::persona(&state), memory::persona(&other));
    let id = memory::rules(&state)
        .into_iter()
        .find(|r| r["text"] == "Prefer bicycles")
        .unwrap()["id"]
        .clone();
    memory::forget(&state, id.as_str().unwrap()).await.unwrap();
    assert!(
        !fs::read_to_string(&path)
            .unwrap()
            .contains("Prefer bicycles")
    );
    fs::write(&path, "unreadable edit").unwrap();
    assert!(open(state.store.clone()).is_err());
    assert_eq!(fs::read_to_string(&path).unwrap(), "unreadable edit");
}
