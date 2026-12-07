mod api;
mod bench;
mod migrate;

use clap::{Parser, Subcommand};
use std::{net::IpAddr, path::PathBuf};
use ulemi_harness::Matrix;
use ulemi_store::Store;

#[derive(Parser)]
#[command(name = "ulemi", version, about = "Make an app your way")]
struct Args {
    #[command(subcommand)]
    command: Task,
}
#[derive(Subcommand)]
enum Task {
    Serve {
        #[arg(long, default_value = "127.0.0.1")]
        host: IpAddr,
        #[arg(long, default_value_t = 19620)]
        port: u16,
        #[arg(long, default_value = "ulemi.redb")]
        db: PathBuf,
    },
    BenchConcurrency,
    MigrateLegacy {
        #[arg(long)]
        input: PathBuf,
        #[arg(long, default_value = "ulemi.redb")]
        db: PathBuf,
    },
    HarnessCheck {
        #[arg(long)]
        live: bool,
        #[arg(long, value_parser = clap::builder::PossibleValuesParser::new(ulemi_harness::IDS))]
        only: Option<String>,
    },
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    rustls_rustcrypto::provider()
        .install_default()
        .map_err(|_| "TLS provider already initialized")?;
    match Args::parse().command {
        Task::Serve { host, port, db } => {
            let token = std::env::var("ULEMI_TOKEN").ok().filter(|s| !s.is_empty());
            if !host.is_loopback() && token.is_none() {
                return Err("set ULEMI_TOKEN before binding to a non-loopback address".into());
            }
            let store = Store::open(db, 1024)?;
            let state = api::State::new(store, token);
            let probe = state.matrix.clone();
            tokio::spawn(async move {
                probe.probe(false, None).await;
                probe.probe(true, None).await;
            });
            let listener = tokio::net::TcpListener::bind((host, port)).await?;
            eprintln!("Ulemi listening on http://{}", listener.local_addr()?);
            axum::serve(listener, api::router(state))
                .with_graceful_shutdown(async {
                    let _ = tokio::signal::ctrl_c().await;
                })
                .await?;
        }
        Task::MigrateLegacy { input, db } => migrate::run(&input, &db).await?,
        Task::BenchConcurrency => bench::run().await?,
        Task::HarnessCheck { live, only } => {
            println!(
                "{}",
                serde_json::to_string_pretty(
                    &Matrix::default().probe(live, only.as_deref()).await
                )?
            );
        }
    }
    Ok(())
}
