use crate::api::{self, State, account_key};
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use serde_json::json;
use std::{sync::Arc, time::Instant};
use tokio::{sync::Barrier, task::JoinSet};
use tower::ServiceExt;
use ulemi_store::{Change, Error, Guard, Mutation, Store, Table};

const READERS: usize = 64;
const WRITERS: usize = 16;
const APPS: usize = 8;
const READS: usize = 40_000;
const WRITES: usize = 120;

fn elapsed(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1e6
}
fn report(label: &str, mut samples: Vec<f64>, elapsed: f64) {
    samples.sort_unstable_by(f64::total_cmp);
    let percentile = |p: f64| samples[((samples.len() - 1) as f64 * p).ceil() as usize];
    println!(
        "{label}/s {:.0} · p50 {:.3} µs · p95 {:.3} µs · p99 {:.3} µs ({} operations)",
        samples.len() as f64 / elapsed,
        percentile(0.50),
        percentile(0.95),
        percentile(0.99),
        samples.len()
    );
}

pub async fn run() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let directory = tempfile::tempdir()?;
    let store = Store::open(directory.path().join("bench.redb"), 1024)?;
    let keys: Vec<_> = (0..APPS)
        .map(|index| account_key(&format!("bench-{index}")))
        .collect();
    store
        .write(Mutation {
            changes: keys
                .iter()
                .map(|key| Change(Table::Apps, key.clone(), Some(json!({"version":0}))))
                .collect(),
            ..Mutation::default()
        })
        .await?;
    let barrier = Arc::new(Barrier::new(READERS + WRITERS + 1));
    let mut tasks = JoinSet::new();
    for index in 0..READERS {
        let (store, key, barrier) = (store.clone(), keys[index % APPS].clone(), barrier.clone());
        tasks.spawn(async move {
            barrier.wait().await;
            let begin = Instant::now();
            let mut samples = Vec::with_capacity(READS);
            let mut previous = 0;
            for step in 0..READS {
                let start = Instant::now();
                let snapshot = store.snapshot();
                let version = snapshot.get(Table::Apps, &key).unwrap()["version"]
                    .as_u64()
                    .unwrap();
                assert!(version >= previous);
                if version > 0 {
                    assert_eq!(
                        snapshot
                            .get(Table::AppVersions, &format!("{key}/{version}"))
                            .unwrap()["version"],
                        version
                    );
                }
                previous = version;
                samples.push(elapsed(start));
                if step % 128 == 0 {
                    tokio::task::yield_now().await;
                }
            }
            (false, samples, begin.elapsed().as_secs_f64())
        });
    }
    for index in 0..WRITERS {
        let (store, key, barrier) = (store.clone(), keys[index % APPS].clone(), barrier.clone());
        tasks.spawn(async move {
            barrier.wait().await;
            let begin = Instant::now();
            let mut samples = Vec::with_capacity(WRITES);
            for _ in 0..WRITES {
                let start = Instant::now();
                loop {
                    let version = store.snapshot().get(Table::Apps, &key).unwrap()["version"]
                        .as_u64()
                        .unwrap();
                    let next = json!({"version":version+1});
                    let mutation = Mutation {
                        guards: vec![Guard::Version(key.clone(), version)],
                        changes: vec![
                            Change(Table::Apps, key.clone(), Some(next.clone())),
                            Change(
                                Table::AppVersions,
                                format!("{key}/{}", version + 1),
                                Some(next),
                            ),
                        ],
                        ..Mutation::default()
                    };
                    match store.write(mutation).await {
                        Ok(_) => break,
                        Err(Error::Conflict | Error::Overloaded) => tokio::task::yield_now().await,
                        Err(error) => panic!("{error}"),
                    }
                }
                samples.push(elapsed(start));
            }
            (true, samples, begin.elapsed().as_secs_f64())
        });
    }
    barrier.wait().await;
    let mut reads = Vec::new();
    let mut writes = Vec::new();
    let (mut read_wall, mut write_wall) = (0.0_f64, 0.0_f64);
    while let Some(result) = tasks.join_next().await {
        let (writer, samples, seconds) = result?;
        if writer {
            writes.extend(samples);
            write_wall = write_wall.max(seconds);
        } else {
            reads.extend(samples);
            read_wall = read_wall.max(seconds);
        }
    }
    let snapshot = store.snapshot();
    for key in keys {
        let expected = WRITES * WRITERS / APPS;
        assert_eq!(
            snapshot.get(Table::Apps, &key).unwrap()["version"],
            expected
        );
        assert_eq!(
            snapshot
                .prefix(Table::AppVersions, &format!("{key}/"))
                .count(),
            expected
        );
        for version in 1..=expected {
            assert_eq!(
                snapshot
                    .get(Table::AppVersions, &format!("{key}/{version}"))
                    .unwrap()["version"],
                version
            );
        }
    }
    drop(snapshot);
    report("reads", reads, read_wall);
    report("writes", writes, write_wall);

    let store = Store::open(directory.path().join("pressure.redb"), 1)?;
    let router = api::router(State::new(store.clone(), None));
    let mut saturated = false;
    for _ in 0..100 {
        let mut pending = Vec::new();
        for i in 0..16 {
            if let Ok(write) = store.submit(Mutation {
                changes: vec![Change(
                    Table::Records,
                    format!("load/{i}"),
                    Some(json!("x".repeat(300_000))),
                )],
                ..Mutation::default()
            }) {
                pending.push(write);
            }
        }
        let response = router
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/apps")
                    .header("content-type", "application/json")
                    .body(Body::from(
                        json!({"request_id":uuid::Uuid::new_v4().to_string(),"demo":"reading"})
                            .to_string(),
                    ))?,
            )
            .await?;
        if response.status() == StatusCode::SERVICE_UNAVAILABLE {
            assert_eq!(response.headers()["retry-after"], "1");
            saturated = true;
            break;
        }
        for write in pending {
            write.await?;
        }
    }
    assert!(saturated, "HTTP overload was not observed");
    println!(
        "64 readers · 16 writers · 8 shared apps · 0 lost updates · 0 inconsistent versions · HTTP 503 with Retry-After: 1"
    );
    Ok(())
}
