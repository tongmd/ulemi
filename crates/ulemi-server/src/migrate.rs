use crate::api::account_key;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{collections::BTreeMap, path::Path};
use ulemi_core::{AppSpec, identifier};
use ulemi_harness::IDS;
use ulemi_store::{Change, Guard, Mutation, Store, Table};

#[derive(Deserialize)]
struct ExportedApp {
    id: String,
    harness: String,
    spec: Value,
    #[serde(default = "first_version")]
    version: u64,
    #[serde(default)]
    records: BTreeMap<String, Value>,
    #[serde(default)]
    local_storage: BTreeMap<String, String>,
}

fn first_version() -> u64 {
    1
}

pub async fn run(input: &Path, db: &Path) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    let file = std::fs::File::open(input)?;
    if file.metadata()?.len() > 32 * 1024 * 1024 {
        return Err("migration file exceeds 32 MiB".into());
    }
    let apps: Vec<ExportedApp> = serde_json::from_reader(std::io::BufReader::new(file))?;
    let mut mutation = Mutation::default();
    for app in &apps {
        if !identifier(&app.id)
            || !IDS.contains(&app.harness.as_str())
            || app.version == 0
            || app.version == u64::MAX
        {
            return Err(format!("invalid ID, version or harness for {}", app.id).into());
        }
        let spec = AppSpec::parse(app.spec.clone())?;
        let key = account_key(&app.id);
        if mutation
            .guards
            .iter()
            .any(|guard| matches!(guard,Guard::Missing(_,id) if *id==key))
        {
            return Err(format!("duplicate app ID {}", app.id).into());
        }
        mutation
            .guards
            .push(Guard::Missing(Table::Apps, key.clone()));
        let value = json!({"id":app.id,"harness":app.harness,"spec":spec,"version":app.version,"updated":0});
        mutation
            .changes
            .push(Change(Table::Apps, key.clone(), Some(value.clone())));
        mutation.changes.push(Change(
            Table::AppVersions,
            format!("{key}/{:016}", app.version),
            Some(value),
        ));
        for (record, data) in &app.records {
            if !identifier(record) || record.starts_with("html.") {
                return Err(format!("invalid record ID in {}", app.id).into());
            }
            mutation.changes.push(Change(
                Table::Records,
                format!("{key}/{record}"),
                Some(data.clone()),
            ));
        }
        for (name, value) in &app.local_storage {
            if name.len() > 512 || value.len() > 120000 {
                return Err("HTML storage entry exceeds limits".into());
            }
            let hash = name.encode_utf16().fold(2166136261u32, |hash, unit| {
                (hash ^ u32::from(unit)).wrapping_mul(16777619)
            });
            mutation.changes.push(Change(
                Table::Records,
                format!("{key}/html.{hash:08x}"),
                Some(json!({"key":name,"value":value})),
            ));
        }
    }
    Store::open(db, 1024)?.write(mutation).await?;
    println!("Imported {} apps", apps.len());
    Ok(())
}
