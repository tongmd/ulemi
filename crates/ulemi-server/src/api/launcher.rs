use super::*;
fn title(state: &State, id: &str) -> Api<String> {
    if !identifier(id) || matches!(id, "." | "..") {
        return Err(Fault::missing());
    }
    state
        .store
        .snapshot()
        .get(Table::Apps, &account_key(id))
        .and_then(|v| v["spec"]["title"].as_str())
        .map(str::to_owned)
        .ok_or_else(Fault::missing)
}
pub(super) async fn open(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Html<String>> {
    let shell = include_str!("../../../../web/index.html");
    let Ok(label) = title(&state, &id) else {
        // Deleted shortcuts still lead back to the authenticated workspace.
        return Ok(Html(shell.to_owned()));
    };
    let label = label
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;");
    // Safari should see only the individual app icon on a shortcut page.
    let shell = shell.replace("/assets/icon.png", &format!("/mini/{id}/icon.png"));
    Ok(Html(shell.replace(
        "<title>Ulemi</title>",
        &format!(
            r#"<title>{label}</title>
<link rel="manifest" crossorigin="use-credentials" href="/mini/{id}/app.webmanifest">
<meta name="apple-mobile-web-app-title" content="{label}">"#
        ),
    )))
}
pub(super) async fn manifest(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
) -> Api<Response> {
    let name = title(&state, &id)?;
    let path = format!("/mini/{id}/");
    let data = json!({"name":name,"short_name":name,"id":path,"start_url":path,"scope":path,"display":"standalone",
        "icons":[{"src":format!("{path}icon.png"),"type":"image/png","sizes":"512x512"}]});
    Ok((
        [(header::CONTENT_TYPE, "application/manifest+json")],
        data.to_string(),
    )
        .into_response())
}
pub(super) async fn icon(Extract(state): Extract<State>, Path(id): Path<String>) -> Api<Response> {
    title(&state, &id)?;
    let db = state.store.snapshot();
    let bytes = db
        .get(Table::Preferences, &flag_key(&id, "shortcut"))
        .and_then(Value::as_str)
        .and_then(|s| STANDARD.decode(s).ok())
        .ok_or_else(Fault::missing)?;
    Ok(([(header::CONTENT_TYPE, "image/png")], bytes).into_response())
}
pub(super) async fn cache(
    Extract(state): Extract<State>,
    Path(id): Path<String>,
    Json(data): Json<String>,
) -> Api<StatusCode> {
    title(&state, &id)?;
    let png = data.len() <= 1_500_000
        && STANDARD.decode(&data).is_ok_and(|b| {
            b.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\x02\0\0\0\x02\0")
                && b.ends_with(b"IEND\xaeB\x60\x82")
        });
    if !png {
        return Err(Fault::bad("Invalid launcher icon"));
    }
    let key = flag_key(&id, "shortcut");
    if state
        .store
        .snapshot()
        .get(Table::Preferences, &key)
        .and_then(Value::as_str)
        != Some(&data)
    {
        state
            .store
            .write(Mutation {
                guards: vec![Guard::Present(Table::Apps, account_key(&id))],
                changes: vec![Change(Table::Preferences, key, Some(json!(data)))],
                ..Mutation::default()
            })
            .await?;
    }
    Ok(StatusCode::NO_CONTENT)
}
