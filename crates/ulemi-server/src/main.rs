mod api;
mod bench;
mod migrate;

use clap::{Parser, Subcommand};
use std::{net::IpAddr, path::PathBuf};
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
            let listener = tokio::net::TcpListener::bind((host, port)).await?;
            api::startup(&state).await?;
            eprintln!("Ulemi listening on http://{}", listener.local_addr()?);
            axum::serve(listener, api::router(state))
                .with_graceful_shutdown(async {
                    let _ = tokio::signal::ctrl_c().await;
                })
                .await?;
        }
        Task::MigrateLegacy { input, db } => migrate::run(&input, &db).await?,
        Task::BenchConcurrency => bench::run().await?,
    }
    Ok(())
}
