use arc_swap::ArcSwap;
use im::OrdMap;
use redb::{Database, ReadableDatabase, ReadableTable, TableDefinition};
use serde_json::Value;
use std::{path::Path, sync::Arc};
use tokio::sync::{mpsc, oneshot};

#[derive(Clone, Copy, Debug)]
#[repr(usize)]
pub enum Table {
    Accounts,
    Apps,
    AppVersions,
    Records,
    Jobs,
    Preferences,
    Idempotency,
    Activity,
}

const TABLES: [TableDefinition<&str, &[u8]>; 8] = [
    TableDefinition::new("accounts"),
    TableDefinition::new("apps"),
    TableDefinition::new("app_versions"),
    TableDefinition::new("records"),
    TableDefinition::new("jobs"),
    TableDefinition::new("preferences"),
    TableDefinition::new("idempotency"),
    TableDefinition::new("activity"),
];

#[derive(Clone, Default)]
pub struct StoreSnapshot {
    tables: [OrdMap<String, Arc<Value>>; 8],
}
impl StoreSnapshot {
    pub fn get(&self, table: Table, key: &str) -> Option<&Value> {
        self.tables[table as usize].get(key).map(AsRef::as_ref)
    }

    pub fn prefix<'a>(
        &'a self,
        table: Table,
        prefix: &'a str,
    ) -> impl Iterator<Item = (&'a str, &'a Value)> {
        self.tables[table as usize]
            .range(prefix.to_owned()..)
            .take_while(move |(key, _)| key.starts_with(prefix))
            .map(|(key, value)| (key.as_str(), value.as_ref()))
    }
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("write queue is full")]
    Overloaded,
    #[error("resource changed")]
    Conflict,
    #[error("resource does not exist")]
    Missing,
    #[error("storage operation failed")]
    Storage,
}

pub enum Guard {
    Missing(Table, String),
    Present(Table, String),
    Expected(Table, String, Option<Value>),
    Version(String, u64),
}

pub struct Change(pub Table, pub String, pub Option<Value>);
#[derive(Default)]
pub struct Mutation {
    pub guards: Vec<Guard>,
    pub changes: Vec<Change>,
    pub receipt: Option<(String, Value)>,
}

struct Request {
    mutation: Mutation,
    prune: Vec<(Table, String)>,
    reply: oneshot::Sender<Result<Option<Value>, Error>>,
}

#[derive(Clone)]
pub struct Store {
    snapshot: Arc<ArcSwap<StoreSnapshot>>,
    queue: mpsc::Sender<Request>,
}

impl Store {
    pub fn open(
        path: impl AsRef<Path>,
        capacity: usize,
    ) -> Result<Self, Box<dyn std::error::Error + Send + Sync>> {
        let db = Database::create(path)?;
        let init = db.begin_write()?;
        for definition in TABLES {
            init.open_table(definition)?;
        }
        init.commit()?;
        let mut loaded = StoreSnapshot::default();
        let read = db.begin_read()?;
        for (index, definition) in TABLES.into_iter().enumerate() {
            for row in read.open_table(definition)?.iter()? {
                let (key, data) = row?;
                loaded.tables[index].insert(
                    key.value().to_owned(),
                    Arc::new(serde_json::from_slice(data.value())?),
                );
            }
        }
        drop(read);
        let snapshot = Arc::new(ArcSwap::from_pointee(loaded));
        let (queue, receiver) = mpsc::channel(capacity);
        let published = snapshot.clone();
        std::thread::Builder::new()
            .name("ulemi-writer".into())
            .spawn(move || writer(db, published, receiver))?;
        Ok(Self { snapshot, queue })
    }

    pub fn snapshot(&self) -> arc_swap::Guard<Arc<StoreSnapshot>> {
        self.snapshot.load()
    }

    pub fn try_submit(
        &self,
        mutation: &mut Mutation,
    ) -> Result<Option<impl Future<Output = Result<Option<Value>, Error>> + use<>>, Error> {
        self.enqueue(mutation, Vec::new())
    }

    fn enqueue(
        &self,
        mutation: &mut Mutation,
        prune: Vec<(Table, String)>,
    ) -> Result<Option<impl Future<Output = Result<Option<Value>, Error>> + use<>>, Error> {
        let permit = match self.queue.try_reserve() {
            Ok(permit) => permit,
            Err(mpsc::error::TrySendError::Full(_)) => return Ok(None),
            Err(mpsc::error::TrySendError::Closed(_)) => return Err(Error::Storage),
        };
        let (send, receive) = oneshot::channel();
        permit.send(Request {
            mutation: std::mem::take(mutation),
            prune,
            reply: send,
        });
        Ok(Some(
            async move { receive.await.map_err(|_| Error::Storage)? },
        ))
    }

    pub fn submit(
        &self,
        mut mutation: Mutation,
    ) -> Result<impl Future<Output = Result<Option<Value>, Error>> + use<>, Error> {
        self.try_submit(&mut mutation)?.ok_or(Error::Overloaded)
    }

    pub async fn write(&self, mutation: Mutation) -> Result<Option<Value>, Error> {
        self.submit(mutation)?.await
    }

    /// Remove matching rows after validation, before applying the changes.
    /// Resolve prefixes inside the writer so earlier queued inserts are included.
    pub async fn write_pruning(
        &self,
        mut mutation: Mutation,
        prefixes: Vec<(Table, String)>,
    ) -> Result<Option<Value>, Error> {
        if prefixes.iter().any(|(_, prefix)| prefix.is_empty()) {
            return Err(Error::Storage);
        }
        self.enqueue(&mut mutation, prefixes)?
            .ok_or(Error::Overloaded)?
            .await
    }
}

fn validate(snapshot: &StoreSnapshot, guards: &[Guard]) -> Result<(), Error> {
    for guard in guards {
        match guard {
            Guard::Missing(table, key) if snapshot.get(*table, key).is_some() => {
                return Err(Error::Conflict);
            }
            Guard::Present(table, key) if snapshot.get(*table, key).is_none() => {
                return Err(Error::Missing);
            }
            Guard::Expected(table, key, expected)
                if snapshot.get(*table, key) != expected.as_ref() =>
            {
                return Err(Error::Conflict);
            }
            Guard::Version(key, version) => {
                let app = snapshot.get(Table::Apps, key).ok_or(Error::Missing)?;
                if app["version"].as_u64() != Some(*version) {
                    return Err(Error::Conflict);
                }
            }
            _ => {}
        }
    }
    Ok(())
}

fn writer(db: Database, snapshot: ArcSwapHandle, mut receiver: mpsc::Receiver<Request>) {
    while let Some(first) = receiver.blocking_recv() {
        let mut batch = vec![first];
        while batch.len() < 128 {
            match receiver.try_recv() {
                Ok(request) => batch.push(request),
                Err(_) => break,
            }
        }
        let mut next = (**snapshot.load()).clone();
        let result = commit(&db, &mut next, &mut batch);
        match result {
            Ok(replies) => {
                snapshot.store(Arc::new(next));
                for (Request { reply, .. }, result) in batch.into_iter().zip(replies) {
                    let _ = reply.send(result);
                }
            }
            Err(_) => {
                for Request { reply, .. } in batch {
                    let _ = reply.send(Err(Error::Storage));
                }
            }
        }
    }
}
type ArcSwapHandle = Arc<ArcSwap<StoreSnapshot>>;
type Replies = Vec<Result<Option<Value>, Error>>;

fn commit(
    db: &Database,
    snapshot: &mut StoreSnapshot,
    batch: &mut [Request],
) -> Result<Replies, Box<dyn std::error::Error>> {
    let txn = db.begin_write()?;
    let mut replies = Vec::with_capacity(batch.len());
    let mut dirty = false;
    for Request {
        mutation, prune, ..
    } in batch
    {
        if let Some((key, _)) = &mutation.receipt
            && let Some(receipt) = snapshot.get(Table::Idempotency, key)
        {
            replies.push(Ok(Some(receipt.clone())));
            continue;
        }
        if let Err(error) = validate(snapshot, &mutation.guards) {
            replies.push(Err(error));
            continue;
        }
        for (table, prefix) in prune {
            let index = *table as usize;
            let keys: Vec<_> = snapshot
                .prefix(*table, prefix)
                .map(|(k, _)| k.to_owned())
                .collect();
            let mut rows = txn.open_table(TABLES[index])?;
            for key in keys {
                rows.remove(key.as_str())?;
                snapshot.tables[index].remove(&key);
                dirty = true;
            }
        }
        let receipt = mutation.receipt.take();
        if let Some((key, value)) = &receipt {
            mutation
                .changes
                .push(Change(Table::Idempotency, key.clone(), Some(value.clone())));
        }
        for Change(table, key, value) in mutation.changes.drain(..) {
            dirty = true;
            let index = table as usize;
            let mut table = txn.open_table(TABLES[index])?;
            if let Some(value) = value {
                let data = serde_json::to_vec(&value)?;
                table.insert(key.as_str(), data.as_slice())?;
                snapshot.tables[index].insert(key, Arc::new(value));
            } else {
                table.remove(key.as_str())?;
                snapshot.tables[index].remove(&key);
            }
        }
        replies.push(Ok(receipt.map(|(_, value)| value)));
    }
    if dirty {
        txn.commit()?;
    }
    Ok(replies)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expected_record_distinguishes_missing_null_and_changed() {
        let mut snapshot = StoreSnapshot::default();
        let check = |state: &StoreSnapshot, expected| {
            validate(
                state,
                &[Guard::Expected(Table::Records, "k".into(), expected)],
            )
        };
        check(&snapshot, None).unwrap();
        let records = Table::Records as usize;
        snapshot.tables[records].insert("k".into(), Arc::new(Value::Null));
        assert!(matches!(check(&snapshot, None), Err(Error::Conflict)));
        check(&snapshot, Some(Value::Null)).unwrap();
        snapshot.tables[records].insert("k".into(), Arc::new(Value::Bool(true)));
        assert!(matches!(
            check(&snapshot, Some(Value::Null)),
            Err(Error::Conflict)
        ));
    }
}
