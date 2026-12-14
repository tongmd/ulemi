//! Small read-only instruction experiments. Only training failures enter the
//! optimizer. Each evaluation call receives a fresh context and no tools.
use super::*;
use sha2::{Digest, Sha256};
#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Experiment {
    request_id: String,
    strategy: String,
    prompt: String,
    train: Vec<[String; 2]>,
    test: Vec<[String; 2]>,
    #[serde(default)]
    history: Vec<(String, usize)>,
}
fn strategy(name: &str) -> Api<&'static str> {
    Ok(match name {
        "reflect" => {
            "Analyze errors, identify a general cause and change only the responsible instruction."
        }
        "ace" => {
            "Turn successes into concrete rules, resolve conflicts with failure-derived rules, then consolidate a concise playbook."
        }
        "ape" => {
            "Infer a general task instruction from the training inputs and desired outputs. Ignore incidental details."
        }
        "awm" => {
            "Find common sequences of decisions and write a short conditional procedure reusable across cases."
        }
        "retrieve" => {
            "Identify where to retrieve the most similar example and how to adapt the rule without memorizing the example."
        }
        "opro" => {
            "Compare previous prompts with their training scores. Suggest a novel alternative to the most successful prompts."
        }
        "guard" => {
            "Minimize changes and preserve existing successful behavior. Avoid specializing to any single example."
        }
        "feedback" => {
            "Separate repeated errors from sporadic ones, prioritize consistent errors and preserve useful constraints."
        }
        "budget" => {
            "Rank potential edits by likely gain. Make at most one targeted edit within the original instruction length."
        }
        "trace" => {
            "Contrast observed training outputs and counterexamples to isolate a decision point and revise the decision rule."
        }
        "explore" => {
            "Explore a different solution strategy, preserving useful prior experience and explicit constraints."
        }
        _ => return Err(Fault::bad("Unknown experiment")),
    })
}
fn key(id: &str) -> String {
    format!("experiment/{ACCOUNT}/{id}")
}
fn check(e: &Experiment) -> Api<()> {
    strategy(&e.strategy)?;
    let valid = |s: &str, n| !s.trim().is_empty() && s.len() <= n;
    let mut seen = std::collections::HashSet::new();
    if !identifier(&e.request_id)
        || !valid(&e.prompt, 2400)
        || !(1..=2).contains(&e.train.len())
        || !(1..=3).contains(&e.test.len())
        || e.history.len() > 4
        || e.history.iter().any(|(p, s)| !valid(p, 2400) || *s > 2)
        || e.train.iter().chain(&e.test).any(|[x, y]| {
            !valid(x, 1200) || !valid(y, 480) || !seen.insert(x.trim().to_lowercase())
        })
    {
        return Err(Fault::bad(
            "Invalid sizes or repeated example. Use distinct training and test inputs.",
        ));
    }
    Ok(())
}
async fn predict(state: &State, prompt: &str, example: &[String; 2]) -> Api<Value> {
    let answer = state
        .model
        .analyze(prompt, &example[0])
        .await
        .map_err(Fault::bad)?;
    Ok(
        json!({"match":answer.trim()==example[1].trim(),"answer":answer.chars().take(600).collect::<String>()}),
    )
}
async fn run(state: &State, e: &Experiment) -> Api<Value> {
    let mut train = Vec::new();
    let mut score = 0;
    for item in &e.train {
        let result = predict(state, &e.prompt, item).await?;
        score += usize::from(result["match"] == true);
        train.push(json!({"input":item[0],"target":item[1],"observed":result["answer"]}));
    }
    let instruction = format!(
        "Revise the instruction below for new examples. {} Return only the replacement instruction, no commentary. Never embed training examples. Max 400 characters.",
        strategy(&e.strategy)?
    );
    let mut evidence = json!({"prompt":e.prompt,"training":train});
    if matches!(e.strategy.as_str(), "opro" | "explore" | "feedback") {
        evidence["prior_training_scores"] = json!(e.history);
    }
    let draft = state
        .model
        .analyze(&instruction, &evidence.to_string())
        .await
        .map_err(Fault::bad)?;
    let limited = matches!(e.strategy.as_str(), "guard" | "budget")
        && draft.len() > e.prompt.len() + if e.strategy == "guard" { 120 } else { 0 };
    let candidate = if limited { e.prompt.clone() } else { draft };
    if candidate.len() > 2400 {
        return Err(Fault::bad("Candidate too long"));
    }
    let mut results = Vec::new();
    for item in &e.test {
        let before = predict(state, &e.prompt, item).await?;
        let after = if candidate == e.prompt {
            before.clone()
        } else {
            predict(state, &candidate, item).await?
        };
        results.push(json!({"input":item[0],"expected":item[1],"before":before,"after":after}));
    }
    Ok(
        json!({"status":"done","candidate":candidate,"training_score":score,"limited":limited,"results":results}),
    )
}
fn replay(state: &State, k: &str, digest: &str) -> Api<Option<Value>> {
    let db = state.store.snapshot();
    let Some(job) = db.get(Table::Jobs, k) else {
        return Ok(None);
    };
    if job["digest"] != digest {
        return Err(Error::Conflict.into());
    }
    Ok(Some(public(job)))
}
fn public(job: &Value) -> Value {
    if job["status"] == "running" && now() > job["at"].as_u64().unwrap_or(0) as u128 + 155000 {
        return json!({"status":"failed","error":"Experiment interrupted"});
    }
    let mut result = job.clone();
    result.as_object_mut().unwrap().remove("digest");
    result
}
pub(super) async fn submit(
    Extract(state): Extract<State>,
    Json(e): Json<Experiment>,
) -> Api<Json<Value>> {
    static CAP: Semaphore = Semaphore::const_new(3);
    check(&e)?;
    let k = key(&e.request_id);
    let digest = STANDARD.encode(Sha256::digest(
        serde_json::to_vec(&e).map_err(|_| Error::Storage)?,
    ));
    if let Some(row) = replay(&state, &k, &digest)? {
        return Ok(Json(row));
    }
    let slot = CAP.try_acquire().map_err(|_| Error::Overloaded)?;
    let permit = state
        .workers
        .clone()
        .try_acquire_owned()
        .map_err(|_| Error::Overloaded)?;
    let pending = json!({"at":now(),"status":"running"});
    let mut job = pending.clone();
    job["digest"] = json!(digest);
    let prior = tokio::spawn(async move {
        let reservation = state
            .store
            .write(Mutation {
                guards: vec![Guard::Missing(Table::Jobs, k.clone())],
                changes: vec![Change(Table::Jobs, k.clone(), Some(job))],
                ..Mutation::default()
            })
            .await;
        if matches!(reservation, Err(Error::Conflict)) {
            return replay(&state, &k, &digest);
        }
        reservation?;
        tokio::spawn(async move {
            let _limits = (slot, permit);
            let outcome = tokio::time::timeout(Duration::from_secs(150), run(&state, &e)).await;
            let mut value = match outcome {
                Ok(Ok(value)) => value,
                Ok(Err(err)) => json!({"status":"failed","error":err.1}),
                Err(_) => json!({"status":"failed","error":"Experiment timed out"}),
            };
            value["digest"] = json!(digest);
            if let Err(error) = persist_job(
                &state.store,
                Mutation {
                    changes: vec![Change(Table::Jobs, k, Some(value))],
                    ..Mutation::default()
                },
            )
            .await
            {
                eprintln!("Experiment persistence error: {error}");
            }
        });
        Ok::<_, Fault>(None)
    })
    .await
    .map_err(|_| Error::Storage)??;
    Ok(Json(prior.unwrap_or(pending)))
}
pub(super) async fn read(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Json<Value>> {
    if !identifier(&id) {
        return Err(Fault::missing());
    }
    let db = state.store.snapshot();
    let row = db.get(Table::Jobs, &key(&id)).ok_or_else(Fault::missing)?;
    Ok(Json(public(row)))
}
