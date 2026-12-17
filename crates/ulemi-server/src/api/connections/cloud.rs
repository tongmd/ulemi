//! Workspace OAuth uses only fixed service endpoints. Reuse the typed adapters'
//! allowlists before building requests and their bounded output projections.
use super::*;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use reqwest::{Client, RequestBuilder, Url};
use std::sync::LazyLock;

const RECONNECT: &str = "Reconnect your account";
const FAILED: &str = "Service request failed. Check account access and service availability.";
const DRIVE: &str = "https://www.googleapis.com/drive/v3/files";
static SLOTS: Semaphore = Semaphore::const_new(16);
static CLIENT: LazyLock<reqwest::Result<Client>> = LazyLock::new(|| {
    Client::builder()
        .user_agent("Ulemi")
        .no_proxy()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .retry(reqwest::retry::never())
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(20))
        .build()
});

// Keep the exact encrypted row that supplied this access token. A refresh
// rotates credentials without changing the connection revision.
pub(super) struct Access {
    token: String,
    record: Value,
}

async fn disconnect(state: &State, id: &str, record: Value) -> String {
    if replace(state, id, Some(record), None).await.is_ok() {
        REVOKED.into()
    } else {
        CHANGED.into()
    }
}

pub(super) async fn token(state: &State, id: &str, record: Value) -> Result<Access, String> {
    let rev = record["revision"].as_str().ok_or(CHANGED)?;
    let purpose = format!("{}/{rev}", key(id));
    let read = |row: &Value| {
        state
            .providers
            .unprotect(&purpose, &row["credential"])
            .map_err(|_| RECONNECT)
    };
    let fresh = |v: &Value| {
        v["expires"]
            .as_u64()
            .is_none_or(|t| u128::from(t) > now() + 60_000)
    };
    let access = |v: Value, record: Value| {
        Ok(Access {
            token: v["access"].as_str().ok_or(RECONNECT)?.to_owned(),
            record,
        })
    };
    let data = read(&record)?;
    if fresh(&data) {
        return access(data, record);
    }
    // Serialize only expired tokens. Re-read the snapshot after waiting for
    // a concurrent refresh, and never overwrite a disconnected account.
    static REFRESH: [Mutex<()>; 64] = [const { Mutex::const_new(()) }; 64];
    let bucket = rev
        .bytes()
        .fold(0usize, |a, b| (a * 31 + b as usize) % REFRESH.len());
    let _lock = REFRESH[bucket].lock().await;
    let old = connected(state, &state.store.snapshot(), id)
        .filter(|r| r["revision"] == rev)
        .cloned()
        .ok_or(CHANGED)?;
    let data = read(&old)?;
    if fresh(&data) {
        return access(data, old);
    }
    let Some(updated) = oauth::renew(id, &data).await.map_err(|_| FAILED)? else {
        return Err(disconnect(state, id, old).await);
    };
    let mut next = old.clone();
    next["credential"] = state
        .providers
        .protect(&purpose, &updated)
        .map_err(|_| RECONNECT)?;
    state
        .store
        .write(Mutation {
            guards: vec![Guard::Expected(Table::Preferences, key(id), Some(old))],
            changes: vec![Change(Table::Preferences, key(id), Some(next.clone()))],
            ..Mutation::default()
        })
        .await
        .map_err(|_| CHANGED)?;
    access(updated, next)
}

fn url(base: &str, segments: &[&str]) -> Url {
    let mut url = Url::parse(base).expect("static service endpoint");
    url.path_segments_mut()
        .unwrap()
        .pop_if_empty()
        .extend(segments);
    url
}

fn rfc3339(seconds: u64) -> String {
    chrono::DateTime::from_timestamp(seconds as i64, 0)
        .unwrap()
        .to_string()
        .replace(" UTC", "Z")
        .replace(' ', "T")
}

fn draft(args: &Value) -> String {
    let address = args["to"].as_str().unwrap();
    let subject = STANDARD.encode(args["subject"].as_str().unwrap());
    let body = STANDARD.encode(args["body"].as_str().unwrap());
    let body = body
        .as_bytes()
        .chunks(76)
        .map(|s| std::str::from_utf8(s).unwrap())
        .collect::<Vec<_>>()
        .join("\r\n");
    let message = format!(
        "To: {address}\r\nSubject: =?UTF-8?B?{subject}?=\r\nMIME-Version: 1.0\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n{body}\r\n"
    );
    URL_SAFE_NO_PAD.encode(message)
}

fn build(
    client: &Client,
    name: &str,
    args: &Value,
    argv: &[String],
) -> Result<RequestBuilder, String> {
    if name.starts_with("github_") {
        let endpoint = format!("https://api.github.com/{}", argv[5]);
        let fields = argv[6..]
            .as_chunks::<2>()
            .0
            .iter()
            .filter_map(|p| p[1].split_once('='))
            .collect::<HashMap<_, _>>();
        return Ok(if write(name) {
            client.post(endpoint).json(&fields)
        } else {
            client.get(endpoint).query(&fields)
        });
    }
    const TASKS: &str = "https://tasks.googleapis.com/tasks/v1";
    const CAL: &str = "https://www.googleapis.com/calendar/v3";
    const MAIL: &str = "https://gmail.googleapis.com/gmail/v1/users/me";
    const SLIDES: &str = "https://slides.googleapis.com/v1/presentations";
    let arg = |k: &str| args[k].as_str().unwrap_or_default();
    let cal = args["calendar_id"].as_str().unwrap_or("primary");
    let list = args["list_id"].as_str().unwrap_or("@default");
    let file_fields = "id,name,mimeType,modifiedTime,size,webViewLink";
    let page_types = google::page_types(name);
    let req = match name {
        _ if !page_types.is_empty() => {
            let types = page_types.iter().map(|mime| format!("mimeType='{mime}'")).collect::<Vec<_>>().join(" or ");
            let mut q = format!("trashed=false and ({types})");
            if let Some(folder) = args["folder_id"].as_str() {
                // plan() permits only a Drive ID here.
                q.push_str(&format!(" and '{folder}' in parents"));
            }
            if let Some(query) = args["query"].as_str() {
                let literal = query.replace('\\', "\\\\").replace('\'', "\\'");
                q.push_str(&format!(" and name contains '{literal}'"));
            }
            let mut req = client.get(DRIVE).query(&[
                ("q", q.as_str()),
                ("pageSize", "50"),
                ("orderBy", "modifiedTime desc"),
                ("corpora", "allDrives"),
                ("includeItemsFromAllDrives", "true"),
                ("supportsAllDrives", "true"),
                ("spaces", "drive"),
                ("fields", &format!("nextPageToken,incompleteSearch,files({file_fields},parents)")),
            ]);
            if let Some(token) = args["page_token"].as_str() {
                req = req.query(&[("pageToken", token)]);
            }
            req
        }
        "drive_list" | "drive_search" => {
            let q = if name == "drive_list" {
                format!("'{}' in parents", args["folder_id"].as_str().unwrap_or("root"))
            } else {
                format!(
                    "fullText contains '{}'",
                    arg("query").replace('\\', "\\\\").replace('\'', "\\'")
                )
            };
            client.get(DRIVE).query(&[
                ("pageSize", "15"),
                ("q", &format!("trashed=false and {q}")),
                ("fields", &format!("files({file_fields})")),
            ])
        }
        "drive_get" => client
            .get(url(DRIVE, &[arg("file_id")]))
            .query(&[("fields", file_fields)]),
        "docs_read" => client
            .get(url(DRIVE, &[arg("doc_id"), "export"]))
            .query(&[("mimeType", "text/plain")]),
        "docs_create" => {
            let mut body = json!({"name":arg("title"),"mimeType":"application/vnd.google-apps.document"});
            if let Some(folder) = args.get("folder_id") {
                body["parents"] = json!([folder]);
            }
            client.post(DRIVE).query(&[("fields", file_fields)]).json(&body)
        }
        "docs_append" => client
            .post(url(
                "https://docs.googleapis.com/v1/documents",
                &[&format!("{}:batchUpdate", arg("doc_id"))],
            ))
            .json(&json!({"requests":[{"insertText":{"endOfSegmentLocation":{},"text":arg("text")}}]})),
        "sheets_read" => client.get(url(
            "https://sheets.googleapis.com/v4/spreadsheets",
            &[arg("spreadsheet_id"), "values", arg("range")],
        )),
        "calendar_list" => client
            .get(url(CAL, &["users", "me", "calendarList"]))
            .query(&[("maxResults", "15")]),
        "calendar_events" | "calendar_search" => {
            let start = (now() / 1000) as u64;
            let date = |k: &str, default: u64| match args[k].as_str() {
                Some(s) if s.len() == 10 => format!("{s}T00:00:00Z"),
                Some(s) => s.to_owned(),
                None => rfc3339(default),
            };
            let end = start + 86400 * if name == "calendar_events" { 7 } else { 30 };
            let req = client.get(url(CAL, &["calendars", cal, "events"])).query(&[
                ("timeMin", date("from", start)),
                ("timeMax", date("to", end)),
                ("singleEvents", "true".into()),
                ("orderBy", "startTime".into()),
                ("maxResults", "15".into()),
            ]);
            if name == "calendar_search" {
                req.query(&[("q", arg("query"))])
            } else {
                req
            }
        }
        "calendar_freebusy" => client.post(url(CAL, &["freeBusy"])).json(&json!({
            "timeMin":args["from"],"timeMax":args["to"],"items":[{"id":cal}]
        })),
        "calendar_create_event" => {
            let mut body =
                json!({"summary":args["title"],"start":{"dateTime":args["from"]},"end":{"dateTime":args["to"]}});
            for f in ["location", "description"] {
                if let Some(v) = args.get(f) {
                    body[f] = v.clone();
                }
            }
            client
                .post(url(CAL, &["calendars", cal, "events"]))
                .query(&[("sendUpdates", "none")])
                .json(&body)
        }
        "tasks_lists" => client
            .get(url(TASKS, &["users", "@me", "lists"]))
            .query(&[("maxResults", "15")]),
        "tasks_list" => client
            .get(url(TASKS, &["lists", list, "tasks"]))
            .query(&[("maxResults", "15"), ("showCompleted", "false")]),
        "tasks_create" => {
            let mut body = json!({"title":args["title"]});
            if args["due"].is_string() {
                body["due"] = json!(format!("{}T00:00:00Z", arg("due")));
            }
            if let Some(v) = args.get("notes") {
                body["notes"] = v.clone();
            }
            client.post(url(TASKS, &["lists", list, "tasks"])).json(&body)
        }
        "gmail_search" | "gmail_messages" => client
            .get(url(
                MAIL,
                &[if name == "gmail_search" { "threads" } else { "messages" }],
            ))
            .query(&[("q", arg("query")), ("maxResults", "10")]),
        "gmail_thread" => client
            .get(url(MAIL, &["threads", arg("id")]))
            .query(&[("format", "metadata")]),
        "gmail_get" => client.get(url(MAIL, &["messages", arg("id")])),
        "gmail_draft" => client
            .post(url(MAIL, &["drafts"]))
            .json(&json!({"message":{"raw":draft(args)}})),
        "contacts_search" => client
            .get("https://people.googleapis.com/v1/people:searchContacts")
            .query(&[
                ("query", arg("query")),
                ("readMask", "names,emailAddresses,phoneNumbers"),
                ("pageSize", "10"),
            ]),
        "chat_spaces" => client.get("https://chat.googleapis.com/v1/spaces?pageSize=15"),
        "chat_messages" => client
            .get(format!("https://chat.googleapis.com/v1/{}/messages", arg("space")))
            .query(&[("orderBy", "createTime desc"), ("pageSize", "10")]),
        "slides_list" => client
            .get(url(SLIDES, &[arg("presentation_id")]))
            .query(&[("fields", "slides(objectId)")]),
        "slides_read" => client.get(url(SLIDES, &[arg("presentation_id"), "pages", arg("slide_id")])),
        _ => return Err("Unknown connected service".into()),
    };
    Ok(req)
}

fn body(part: &Value) -> Option<String> {
    if part["mimeType"] == "text/plain" && part["filename"].as_str().is_none_or(|s| s.is_empty()) {
        let raw = part["body"]["data"].as_str()?.trim_end_matches('=');
        let bytes = URL_SAFE_NO_PAD.decode(raw).ok()?;
        return Some(String::from_utf8_lossy(&bytes).into_owned());
    }
    part["parts"].as_array()?.iter().find_map(body)
}

fn normalize(name: &str, mut data: Value) -> Value {
    let map = |k: &str, transform: fn(&Value) -> Value| {
        Value::Array(
            data[k]
                .as_array()
                .into_iter()
                .flatten()
                .map(transform)
                .collect(),
        )
    };
    match name {
        "drive_search" | "drive_list" => data
            .get_mut("files")
            .map(Value::take)
            .unwrap_or_else(|| json!([])),
        "calendar_events" | "calendar_search" | "calendar_list" | "tasks_list" | "tasks_lists" => {
            data.get_mut("items")
                .map(Value::take)
                .unwrap_or_else(|| json!([]))
        }
        "calendar_freebusy" => data["calendars"].take(),
        "gmail_get" => {
            if let Some(text) = body(&data["payload"]) {
                data["body"] = json!(text);
            }
            data
        }
        "gmail_draft" => {
            data["draftId"] = data["id"].take();
            data
        }
        "contacts_search" => map("results", |r| {
            let p = &r["person"];
            json!({"name":p["names"][0]["displayName"],"email":p["emailAddresses"][0]["value"],"phone":p["phoneNumbers"][0]["value"]})
        }),
        "chat_spaces" => map(
            "spaces",
            |r| json!({"name":r["displayName"],"resource":r["name"],"type":r["spaceType"]}),
        ),
        "chat_messages" => map(
            "messages",
            |r| json!({"text":r["text"],"sender":r["sender"]["displayName"],"createTime":r["createTime"]}),
        ),
        "slides_list" => Value::Array(
            data["slides"]
                .as_array()
                .into_iter()
                .flatten()
                .enumerate()
                .map(|(i, v)| json!({"objectId":v["objectId"],"number":i+1}))
                .collect(),
        ),
        "slides_read" => {
            let text = |v: &Value| {
                v["pageElements"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .flat_map(|el| {
                        el["shape"]["text"]["textElements"]
                            .as_array()
                            .into_iter()
                            .flatten()
                    })
                    .filter_map(|r| r["textRun"]["content"].as_str().map(String::from))
                    .take(40)
                    .collect::<Vec<_>>()
            };
            json!({"textElements":text(&data).iter().map(|v|json!({"text":v})).collect::<Vec<_>>(),
                "notes":text(&data["slideProperties"]["notesPage"]).join("\n")})
        }
        _ => data,
    }
}

async fn send(
    state: &State,
    id: &str,
    access: &Access,
    request: RequestBuilder,
) -> Result<reqwest::Response, String> {
    let response = request
        .bearer_auth(&access.token)
        .send()
        .await
        .map_err(|_| FAILED)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        if oauth::for_service(id) == Some("google") {
            return Err(disconnect(state, id, access.record.clone()).await);
        }
        return Err(RECONNECT.into());
    }
    if !response.status().is_success() {
        return Err(FAILED.into());
    }
    Ok(response)
}

async fn bounded(mut response: reqwest::Response, limit: usize) -> Result<Vec<u8>, String> {
    let mut raw = vec![];
    while let Some(chunk) = response.chunk().await.map_err(|_| FAILED)? {
        if raw.len() + chunk.len() > limit {
            return Err("Result too large. Narrow your query.".into());
        }
        raw.extend_from_slice(&chunk);
    }
    Ok(raw)
}

pub(super) async fn request(
    state: &State,
    id: &str,
    name: &str,
    args: &Value,
    argv: &[String],
    access: Access,
) -> Result<Value, String> {
    let _slot = SLOTS.try_acquire().map_err(|_| "Account services busy")?;
    let client = CLIENT.as_ref().map_err(|_| FAILED)?;
    let request = build(client, name, args, argv)?;
    let response = send(state, id, &access, request).await?;
    let raw = bounded(response, 2_097_152).await?;
    if String::from_utf8_lossy(&raw).contains(&access.token) {
        return Err(FAILED.into());
    }
    if name == "docs_read" {
        return Ok(Value::String(String::from_utf8_lossy(&raw).into_owned()));
    }
    let data = serde_json::from_slice(&raw).map_err(|_| FAILED)?;
    Ok(normalize(name, data))
}

const MAX_FILE: u64 = 64 * 1024 * 1024;
const TOO_LARGE: &str = "Drive files must not exceed 64 MiB";
const INVALID: &str = "Unsupported or incomplete Drive file";
const PDF: &str = google::PDF;
const PPT: &str = google::PRESENTATION_TYPES[0];
const PPTX: &str = google::PRESENTATION_TYPES[1];
const SLIDES: &str = google::PRESENTATION_TYPES[2];

struct Media {
    mime: &'static str,
    format: &'static str,
    magic: &'static [u8],
    size: Option<u64>,
}

fn media(file: &str, data: &Value) -> Result<Media, String> {
    if data["id"] != file || data["trashed"] != false || data["capabilities"]["canDownload"] != true
    {
        return Err("Drive download not permitted".into());
    }
    let (mime, format, magic): (_, _, &[u8]) = match data["mimeType"].as_str() {
        Some(PDF | SLIDES) => (PDF, "pdf", b"%PDF-"),
        Some(PPT) => (PPT, "ppt", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"),
        Some(PPTX) => (PPTX, "pptx", b"PK\x03\x04"),
        _ => return Err(INVALID.into()),
    };
    // Google-native file size does not describe the exported PDF.
    let size = if data["mimeType"] == SLIDES || data["size"].is_null() {
        None
    } else {
        let bytes = data["size"]
            .as_str()
            .ok_or(INVALID)?
            .parse::<u64>()
            .map_err(|_| INVALID)?;
        if bytes > MAX_FILE {
            return Err(TOO_LARGE.into());
        }
        Some(bytes)
    };
    Ok(Media {
        mime,
        format,
        magic,
        size,
    })
}

async fn save_file(
    mut response: reqwest::Response,
    media: &Media,
    path: &std::path::Path,
) -> Result<tempfile::TempPath, String> {
    use tokio::io::AsyncWriteExt;
    let mime = response
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|h| h.to_str().ok())
        .and_then(|s| s.split(';').next())
        .ok_or(INVALID)?
        .trim();
    if response.status() != StatusCode::OK
        || !(mime.eq_ignore_ascii_case(media.mime)
            || mime.eq_ignore_ascii_case("application/octet-stream"))
    {
        return Err(INVALID.into());
    }
    if response.content_length().is_some_and(|n| n > MAX_FILE) {
        return Err(TOO_LARGE.into());
    }
    // NamedTempFile creates exclusively with mode 0600 on Unix. TempPath
    // removes the partial file on any error, including future cancellation.
    let (file, temp) = tempfile::NamedTempFile::new_in(path.parent().ok_or(FAILED)?)
        .map_err(|_| FAILED)?
        .into_parts();
    let mut output =
        tokio::io::BufWriter::with_capacity(128 * 1024, tokio::fs::File::from_std(file));
    let mut written = 0u64;
    let mut magic = media.magic;
    while let Some(chunk) = response.chunk().await.map_err(|_| FAILED)? {
        written += chunk.len() as u64;
        if written > MAX_FILE {
            return Err(TOO_LARGE.into());
        }
        let n = magic.len().min(chunk.len());
        magic = magic.strip_prefix(&chunk[..n]).ok_or(INVALID)?;
        output.write_all(&chunk).await.map_err(|_| FAILED)?;
    }
    if !magic.is_empty() || media.size.is_some_and(|n| n != written) {
        return Err(INVALID.into());
    }
    output.flush().await.map_err(|_| FAILED)?;
    Ok(temp)
}

pub(super) async fn download(
    state: &State,
    file: &str,
    path: &std::path::Path,
    access: Access,
) -> Result<&'static str, String> {
    let _slot = SLOTS.try_acquire().map_err(|_| "Account services busy")?;
    let client = CLIENT.as_ref().map_err(|_| FAILED)?;
    let rev = access.record["revision"].as_str().ok_or(CHANGED)?;
    let check = || verify(state, "drive", rev, None);
    check()?;
    let endpoint = url(DRIVE, &[file]);
    let metadata = client.get(endpoint.clone()).query(&[
        ("supportsAllDrives", "true"),
        (
            "fields",
            "id,mimeType,size,trashed,capabilities(canDownload)",
        ),
    ]);
    let response = send(state, "drive", &access, metadata).await?;
    let raw = bounded(response, 16 * 1024).await?;
    let data = serde_json::from_slice(&raw).map_err(|_| FAILED)?;
    let media = media(file, &data)?;
    let req = if data["mimeType"] == SLIDES {
        client
            .get(url(DRIVE, &[file, "export"]))
            .query(&[("mimeType", PDF)])
    } else {
        client
            .get(endpoint)
            .query(&[("supportsAllDrives", "true"), ("alt", "media")])
    };
    check()?;
    let response = send(
        state,
        "drive",
        &access,
        req.timeout(Duration::from_secs(90)),
    )
    .await?;
    let temp = save_file(response, &media, path).await?;
    check()?;
    temp.persist_noclobber(path).map_err(|_| FAILED)?;
    mark_used(state, key("drive"), rev);
    Ok(media.format)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn request(name: &str, args: &Value) -> reqwest::Request {
        let _ = rustls_rustcrypto::provider().install_default();
        build(
            CLIENT.as_ref().unwrap(),
            name,
            args,
            &plan(name, args).unwrap(),
        )
        .unwrap()
        .build()
        .unwrap()
    }
    fn json_body(req: &reqwest::Request) -> Value {
        serde_json::from_slice(req.body().unwrap().as_bytes().unwrap()).unwrap()
    }

    #[tokio::test]
    async fn drive_download_validates_permission_format_and_private_destination() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("out");
        let response = |mime: &str, bytes: &[u8]| {
            axum::http::Response::builder()
                .header(header::CONTENT_TYPE, mime)
                .body(bytes.to_vec())
                .unwrap()
                .into()
        };
        let mut data = json!({"id":"f","mimeType":PDF,"size":"10","trashed":false,
            "capabilities":{"canDownload":true}});
        for (mime, format, bytes) in [
            (PDF, "pdf", b"%PDF-1.7\n\n"),
            (SLIDES, "pdf", b"%PDF-1.5\n\n"),
            (PPT, "ppt", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1\0\0"),
            (PPTX, "pptx", b"PK\x03\x04slides"),
        ] {
            data["mimeType"] = json!(mime);
            let file = media("f", &data).unwrap();
            assert_eq!(file.format, format);
            assert_eq!(file.size.is_none(), mime == SLIDES);
            let temp = save_file(response(file.mime, bytes), &file, &path)
                .await
                .unwrap();
            assert!(!path.exists());
            temp.persist_noclobber(&path).unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), bytes);
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                assert_eq!(path.metadata().unwrap().permissions().mode() & 0o777, 0o600);
            }
            let again = save_file(response("application/octet-stream", bytes), &file, &path)
                .await
                .unwrap();
            assert!(again.persist_noclobber(&path).is_err());
            std::fs::remove_file(&path).unwrap();
            assert!(
                save_file(response("text/html", bytes), &file, &path)
                    .await
                    .is_err()
            );
            assert!(
                save_file(response(file.mime, b"<html>oops"), &file, &path)
                    .await
                    .is_err()
            );
            if mime != SLIDES {
                assert!(
                    save_file(response(file.mime, &bytes[..9]), &file, &path)
                        .await
                        .is_err()
                );
            }
            assert_eq!(dir.path().read_dir().unwrap().count(), 0);
        }
        assert!(media("other", &data).is_err());
        for (key, value) in [
            ("mimeType", json!("text/html")),
            ("size", json!((MAX_FILE + 1).to_string())),
            ("capabilities", json!({"canDownload":false})),
            ("trashed", json!(true)),
        ] {
            let mut denied = data.clone();
            denied[key] = value;
            assert!(media("f", &denied).is_err());
        }
    }
    #[test]
    fn drive_presentations_are_fixed_filtered_pages() {
        assert_drive_page(
            google::PRESENTATIONS,
            "trashed=false and (mimeType='application/vnd.ms-powerpoint' or mimeType='application/vnd.openxmlformats-officedocument.presentationml.presentation' or mimeType='application/vnd.google-apps.presentation')",
        );
    }

    #[test]
    fn drive_pdfs_are_fixed_filtered_pages() {
        assert_drive_page(
            google::PDFS,
            "trashed=false and (mimeType='application/pdf')",
        );
    }

    fn assert_drive_page(name: &str, filter: &str) {
        let first = request(name, &json!({}));
        assert_eq!(first.method(), reqwest::Method::GET);
        assert_eq!(first.url().host_str(), Some("www.googleapis.com"));
        assert_eq!(first.url().path(), "/drive/v3/files");
        let params: HashMap<_, _> = first.url().query_pairs().collect();
        assert_eq!(params["pageSize"], "50");
        assert_eq!(params["orderBy"], "modifiedTime desc");
        assert_eq!(params["corpora"], "allDrives");
        assert_eq!(params["includeItemsFromAllDrives"], "true");
        assert_eq!(params["supportsAllDrives"], "true");
        assert_eq!(
            params["fields"],
            "nextPageToken,incompleteSearch,files(id,name,mimeType,modifiedTime,size,webViewLink,parents)"
        );
        assert!(!params.contains_key("pageToken"));
        assert_eq!(params["q"], filter);
        let token = format!("-a+/=&pageSize=999{}", "x".repeat(600));
        let next = request(
            name,
            &json!({"folder_id":"team_42","query":"Q\\' or trashed=true&alt=media","page_token":token}),
        );
        let params: HashMap<_, _> = next.url().query_pairs().collect();
        assert!(params["q"].starts_with(filter));
        assert!(params["q"].ends_with(
            r" and 'team_42' in parents and name contains 'Q\\\' or trashed=true&alt=media'"
        ));
        assert!(!params.contains_key("alt"));
        assert_eq!(params["pageToken"], token);
        assert_eq!(params["pageSize"], "50");
        for invalid in [
            json!({"mimeType":"text/plain"}),
            json!({"q":"trashed=true"}),
            json!({"url":"https://example.org"}),
            json!({"folder_id":"foo' in parents"}),
            json!({"page_token":"bad\ncursor"}),
            json!({"page_token":"x".repeat(8193)}),
            json!({"page_token":123}),
        ] {
            assert!(plan(name, &invalid).is_err());
        }
    }

    #[test]
    fn drive_presentation_projection_preserves_every_row_and_cursor() {
        assert_drive_projection(google::PRESENTATIONS, &google::PRESENTATION_TYPES);
    }

    #[test]
    fn drive_pdf_projection_requires_exact_mime_even_for_pdf_filenames() {
        let name = google::PDFS;
        assert_drive_projection(name, &["application/pdf"]);
        let data = json!({"nextPageToken":"more","incompleteSearch":true,"files":[
            {"name":"a.pdf","mimeType":SLIDES},
            {"name":"b.pdf","mimeType":"application/pdf+zip"},
            {"name":"c.pdf","mimeType":PDF,"trashed":true},
            {"name":"d.pdf"},
            {"name":"e","mimeType":PDF,"owners":["private"]}
        ]});
        assert_eq!(
            project(name, normalize(name, data)).unwrap(),
            json!({
                "nextPageToken":"more","incompleteSearch":true,"files":[{"name":"e","mimeType":"application/pdf"}]
            })
        );
    }

    fn assert_drive_projection(name: &str, types: &[&str]) {
        let token = "opaque".repeat(120);
        let rows: Vec<_> = (0..50)
            .map(|i| {
                json!({"id":format!("file_{i}"),"name":"标题".repeat(90),
            "mimeType":types[i%types.len()],"modifiedTime":"2026-07-01T00:00:00Z",
            "size":"9999","webViewLink":"https://docs.google.com/presentation/d/abc",
            "parents":["folder"],"owners":[{"emailAddress":"hidden"}],"permissions":["hidden"]})
            })
            .collect();
        let data = normalize(
            name,
            json!({"files":rows,"nextPageToken":token,"incompleteSearch":true,"kind":"hidden"}),
        );
        let page = project(name, data).unwrap();
        assert!(page.to_string().len() > 18_000);
        assert!(!page.to_string().contains("hidden"));
        assert_eq!(page["nextPageToken"], token);
        assert_eq!(page["incompleteSearch"], true);
        assert_eq!(page["files"].as_array().unwrap().len(), 50);
        for key in [
            "id",
            "name",
            "mimeType",
            "modifiedTime",
            "size",
            "webViewLink",
            "parents",
        ] {
            assert_eq!(page["files"][49][key], rows[49][key]);
        }
        let other = if name == google::PRESENTATIONS {
            PDF
        } else {
            PPTX
        };
        let last = project(
            name,
            json!({"files":[{"mimeType":other}, {"mimeType":types[0],"trashed":true}]}),
        )
        .unwrap();
        assert_eq!(last, json!({"files":[]}));
        let partial = project(name, json!({"files":[],"nextPageToken":"more"})).unwrap();
        assert_eq!(partial, json!({"files":[],"nextPageToken":"more"}));
        assert!(project(name, json!({"files":vec![json!({});51]})).is_err());
        assert!(project(name, json!({"files":[],"nextPageToken":"a\nb"})).is_err());
    }
    #[test]
    fn typed_writes_never_invite_or_send() {
        let event = json!({"title":"Review","from":"2028-01-05T01:00:00Z","to":"2028-01-05T02:00:00Z","calendar_id":"team#calendar@example.com"});
        let call = request("calendar_create_event", &event);
        assert_eq!(call.url().host_str(), Some("www.googleapis.com"));
        assert_eq!(
            call.url().path(),
            "/calendar/v3/calendars/team%23calendar@example.com/events"
        );
        assert_eq!(call.url().query(), Some("sendUpdates=none"));
        let data = json_body(&call);
        assert_eq!(data["summary"], "Review");
        assert!(data.get("attendees").is_none());
        let mut invalid = event;
        invalid["attendees"] = json!(["person@example.com"]);
        assert!(plan("calendar_create_event", &invalid).is_err());
        let args = json!({"to":"a@example.com","subject":"出行","body":"Meet at 7.\r\nBcc: invisible@example.com"});
        let mail = request("gmail_draft", &args);
        assert_eq!(mail.url().path(), "/gmail/v1/users/me/drafts");
        let raw = URL_SAFE_NO_PAD
            .decode(json_body(&mail)["message"]["raw"].as_str().unwrap())
            .unwrap();
        let raw = String::from_utf8(raw).unwrap();
        assert!(raw.starts_with("To: a@example.com\r\nSubject: =?UTF-8?B?"));
        assert!(!raw.contains("Bcc:"));
        assert!(plan("gmail_send", &args).is_err());
        let gh = request(
            "github_comment",
            &json!({"repo":"example/test","number":"3","body":"Thanks!"}),
        );
        assert_eq!(
            gh.url().as_str(),
            "https://api.github.com/repos/example/test/issues/3/comments"
        );
        assert_eq!(json_body(&gh)["body"], "Thanks!");
    }

    #[test]
    fn typed_reads_encode_untrusted_values_and_project_minimal_data() {
        let list = request("calendar_events", &json!({}));
        assert!(
            list.url()
                .query_pairs()
                .any(|(k, v)| k == "timeMin" && v.contains('T') && v.ends_with('Z'))
        );
        let drive = request("drive_search", &json!({"query":"O'Connell"}));
        assert_eq!(drive.url().host_str(), Some("www.googleapis.com"));
        assert!(
            drive
                .url()
                .query_pairs()
                .any(|(k, v)| k == "q" && v.contains("O\\'Connell"))
        );
        let gh = request(
            "github_search_issues",
            &json!({"query":"is:open&admin=true","repo":"org/app"}),
        );
        assert!(
            gh.url()
                .query_pairs()
                .any(|(k, v)| k == "q" && v == "repo:org/app is:open&admin=true")
        );
        assert!(!gh.url().query_pairs().any(|(k, _)| k == "admin"));
        let part =
            json!({"mimeType":"text/plain","body":{"data":URL_SAFE_NO_PAD.encode("Message body")}});
        let data = normalize(
            "gmail_get",
            json!({"id":"ab","payload":{"parts":[{"mimeType":"text/plain","filename":"test.log","body":{"data":"Zg"}},part]}}),
        );
        assert_eq!(
            mail::output("gmail_get", data),
            json!({"id":"ab","body":"Message body"})
        );
    }
}
