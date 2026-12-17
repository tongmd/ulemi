//! Google Workspace through OAuth and fixed gog commands. The caller confirms writes.
use super::connections;
use serde_json::{Value, json};

pub(super) const PRESENTATIONS: &str = "drive_presentations";
pub(super) const PDFS: &str = "drive_pdfs";
pub(super) const PDF: &str = "application/pdf";
pub(super) const PRESENTATION_TYPES: [&str; 3] = [
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "application/vnd.google-apps.presentation",
];
const PAGE_FIELDS: &[&str] = &["page_token", "folder_id", "query"];

// A nonempty allowlist identifies an OAuth-only, paginated Drive read.
// Use the same filter when constructing the query and projecting the result.
pub(super) fn page_types(name: &str) -> &'static [&'static str] {
    match name {
        PRESENTATIONS => &PRESENTATION_TYPES,
        PDFS => &[PDF],
        _ => &[],
    }
}

// Required arguments precede optional ones. The same schema gates argv construction.
type Tool = (&'static str, &'static str, &'static [&'static str], usize);
const TOOLS: &[Tool] = &[
    (
        "drive_search",
        "Search Google Drive for text or a filename. Returns up to 15 matches.",
        &["query"],
        1,
    ),
    (
        PRESENTATIONS,
        "List up to 50 visible Google Slides, PPT and PPTX files across My Drive and shared drives, newest modified first. Optional query filters names, folder_id limits to direct children. For more, pass nextPageToken as page_token with unchanged filters. If incompleteSearch is true, results may omit shared drives.",
        PAGE_FIELDS,
        0,
    ),
    (
        PDFS,
        "List up to 50 visible PDF files across My Drive and shared drives, newest modified first. Optional query filters names, folder_id limits to direct children. For more, pass nextPageToken as page_token with unchanged filters. If incompleteSearch is true, results may omit shared drives.",
        PAGE_FIELDS,
        0,
    ),
    (
        "drive_list",
        "List up to 15 files in a Google Drive folder, defaulting to the root.",
        &["folder_id"],
        0,
    ),
    (
        "drive_get",
        "Read metadata for a Google Drive file by ID.",
        &["file_id"],
        1,
    ),
    (
        "docs_read",
        "Read up to 8 KB of a Google Doc as plain text, using its Drive ID.",
        &["doc_id"],
        1,
    ),
    (
        "sheets_read",
        "Read a bounded Google Sheets A1 range of up to 500 cells, such as Sheet1!A1:D12.",
        &["spreadsheet_id", "range"],
        2,
    ),
    (
        "calendar_list",
        "List the user's Google calendars and their time zones.",
        &[],
        0,
    ),
    (
        "calendar_events",
        "List up to 15 upcoming events on the primary or specified calendar. Defaults to 7 days. Optional from and to are ISO dates or RFC3339 timestamps.",
        &["calendar_id", "from", "to"],
        0,
    ),
    (
        "calendar_search",
        "Search calendar events by keyword, defaulting to primary and the next 30 days. Pass from and to together for another date range.",
        &["query", "calendar_id", "from", "to"],
        1,
    ),
    (
        "calendar_freebusy",
        "Read busy intervals on one calendar, default primary. Use RFC3339 times with explicit offsets.",
        &["from", "to", "calendar_id"],
        2,
    ),
    ("tasks_lists", "List Google Tasks lists.", &[], 0),
    (
        "tasks_list",
        "List up to 15 current Google Tasks, defaulting to the main list.",
        &["list_id"],
        0,
    ),
    (
        "calendar_create_event",
        "Prepare one event for confirmation. Use YYYY-MM-DDTHH:MM:SS+08:00 or Z with the correct offset. Defaults to primary. Does not invite guests.",
        &[
            "title",
            "from",
            "to",
            "calendar_id",
            "location",
            "description",
        ],
        3,
    ),
    (
        "tasks_create",
        "Prepare one Google Task for confirmation. Optional due date is YYYY-MM-DD.",
        &["title", "list_id", "due", "notes"],
        1,
    ),
    (
        "docs_create",
        "Prepare an empty Google Doc for confirmation. Optionally specify the destination folder ID.",
        &["title", "folder_id"],
        1,
    ),
    (
        "docs_append",
        "Prepare to append plain text to a Google Doc. Preserve prior content. Requires confirmation.",
        &["doc_id", "text"],
        2,
    ),
];

pub(super) fn definitions() -> Vec<Value> {
    TOOLS
        .iter()
        .map(|&(name, description, fields, n)| {
            connections::tool(name, description, fields, &fields[..n])
        })
        .collect()
}

pub(super) fn write(name: &str) -> bool {
    matches!(
        name,
        "calendar_create_event" | "tasks_create" | "docs_create" | "docs_append"
    )
}

// Compare actual instants even when the two offsets differ.
pub(super) fn timestamp(s: &str, date_only: bool) -> Option<i64> {
    if !s.is_ascii() {
        return None;
    }
    let number = |start, end| {
        let part: &str = s.get(start..end)?;
        part.bytes()
            .all(|c| c.is_ascii_digit())
            .then(|| part.parse::<i64>().ok())?
    };
    let (y, m, d) = (number(0, 4)?, number(5, 7)?, number(8, 10)?);
    let leap = y % 4 == 0 && (y % 100 != 0 || y % 400 == 0);
    let months = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if y == 0
        || &s[4..5] != "-"
        || &s[7..8] != "-"
        || !(1..=12).contains(&m)
        || !(1..=months[m as usize - 1]).contains(&d)
    {
        return None;
    }
    let prev = y - 1;
    let day = prev * 365 + prev / 4 - prev / 100
        + prev / 400
        + months[..m as usize - 1].iter().sum::<i64>()
        + d;
    if date_only && s.len() == 10 {
        return Some(day * 86400);
    }
    let (h, min, sec) = (number(11, 13)?, number(14, 16)?, number(17, 19)?);
    if &s[10..11] != "T" || &s[13..14] != ":" || &s[16..17] != ":" || h > 23 || min > 59 || sec > 59
    {
        return None;
    }
    let offset = match &s[19..] {
        "Z" => 0,
        zone if zone.len() == 6
            && zone.starts_with(['+', '-'])
            && &zone[3..4] == ":"
            && zone != "-00:00" =>
        {
            let (hh, mm) = (number(20, 22)?, number(23, 25)?);
            if mm > 59 || hh * 60 + mm > 840 {
                return None;
            }
            (hh * 60 + mm) * if zone.starts_with('-') { -1 } else { 1 }
        }
        _ => return None,
    };
    Some(day * 86400 + (h * 60 + min - offset) * 60 + sec)
}

fn cells(range: &str) -> Option<usize> {
    let cell = |s: &str| {
        let i = s.bytes().position(|b| b.is_ascii_digit())?;
        let (col, row) = s.split_at(i);
        if !(1..=3).contains(&i)
            || !col.bytes().all(|b| b.is_ascii_alphabetic())
            || !row.bytes().all(|b| b.is_ascii_digit())
        {
            return None;
        }
        let x = col.bytes().fold(0usize, |n, b| {
            n * 26 + usize::from(b.to_ascii_uppercase() - b'A' + 1)
        });
        let y = row.parse::<usize>().ok()?;
        (y > 0 && y <= 10_000_000 && x <= 18278).then_some((x, y))
    };
    let a1 = range.rsplit_once('!').map_or(range, |(_, cells)| cells);
    let (a, b) = a1.split_once(':').unwrap_or((a1, a1));
    let ((x, y), (xx, yy)) = (cell(a)?, cell(b)?);
    (xx.checked_sub(x)? + 1).checked_mul(yy.checked_sub(y)? + 1)
}

fn valid_id(field: &str, id: &str) -> bool {
    if field == "list_id" && id == "@default" {
        return true;
    }
    if !id.bytes().any(|b| b.is_ascii_alphanumeric()) || id.starts_with('-') {
        return false;
    }
    let calendar = field == "calendar_id";
    if calendar
        && (id.contains("..")
            || id.starts_with(['.', '@'])
            || id.ends_with(['.', '@'])
            || id.matches('@').count() > 1)
    {
        return false;
    }
    id.bytes().all(|b| {
        b.is_ascii_alphanumeric() || b"_-".contains(&b) || calendar && b"@.+#".contains(&b)
    })
}

fn page_token(token: &str) -> bool {
    !token.is_empty() && token.len() <= 8192 && token.bytes().all(|b| b.is_ascii_graphic())
}

pub(super) fn plan(name: &str, args: &Value) -> Result<Vec<String>, String> {
    let &(_, _, fields, n) = TOOLS
        .iter()
        .find(|spec| spec.0 == name)
        .ok_or("Unknown Google tool")?;
    let args = args.as_object().ok_or("Expected Google tool arguments")?;
    if args.keys().any(|k| !fields.contains(&k.as_str()))
        || fields[..n].iter().any(|k| !args.contains_key(*k))
    {
        return Err("Unexpected or missing Google tool arguments".into());
    }
    for (k, v) in args {
        let text = v.as_str().ok_or("Expected a text argument")?;
        if k == "page_token" {
            if !page_token(text) {
                return Err("Invalid Drive page token".into());
            }
            continue;
        }
        let multiline = matches!(k.as_str(), "text" | "description" | "notes");
        let id = k.ends_with("_id");
        let valid = !text.trim().is_empty()
            && text.len() <= if multiline { 8000 } else { 256 }
            && !text
                .chars()
                .any(|c| c.is_control() && !(multiline && matches!(c, '\n' | '\t' | '\r')))
            && (!id || valid_id(k, text))
            && (multiline || !text.trim_start().starts_with('-'));
        if !valid {
            return Err(format!("Invalid Google argument {k}"));
        }
    }
    let value = |k: &str| args.get(k).and_then(Value::as_str);
    let arg = |k: &str| value(k).unwrap_or_default();
    let calendar = value("calendar_id").unwrap_or("primary");
    let list = value("list_id").unwrap_or("@default");
    let cmd = |parts: &[&str]| parts.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    let mut argv = match name {
        // OAuth only. No CLI flags can preserve both sorting and pagination.
        _ if !page_types(name).is_empty() => return Ok(Vec::new()),
        "drive_search" => cmd(&["drive", "search", "--max=15", "--", arg("query")]),
        "drive_list" => cmd(&["drive", "ls", "--max=15"]),
        "drive_get" => cmd(&["drive", "get", arg("file_id")]),
        "docs_read" => cmd(&["docs", "cat", arg("doc_id"), "--max-bytes=8000"]),
        "docs_create" => cmd(&["docs", "create", "--", arg("title")]),
        "docs_append" => cmd(&[
            "docs",
            "write",
            arg("doc_id"),
            "--append",
            &format!("--text={}", arg("text")),
        ]),
        "sheets_read" => {
            let range = arg("range");
            if range.starts_with('@')
                || range.matches('!').count() > 1
                || cells(range).is_none_or(|n| n > 500)
            {
                return Err("Use an A1 range of at most 500 cells".into());
            }
            cmd(&["sheets", "get", arg("spreadsheet_id"), range])
        }
        "tasks_lists" => cmd(&["tasks", "lists", "list", "--max=15"]),
        "tasks_list" => cmd(&["tasks", "list", list, "--max=15"]),
        "tasks_create" => {
            if let Some(due) = value("due")
                && (due.len() != 10 || timestamp(due, true).is_none())
            {
                return Err("Use YYYY-MM-DD for task due".into());
            }
            cmd(&["tasks", "add", list, &format!("--title={}", arg("title"))])
        }
        "calendar_list" => cmd(&["calendar", "calendars", "--max=15"]),
        "calendar_events" | "calendar_search" | "calendar_create_event" | "calendar_freebusy" => {
            let read = matches!(name, "calendar_events" | "calendar_search");
            let mut request = match name {
                "calendar_create_event" => cmd(&[
                    "calendar",
                    "create",
                    calendar,
                    &format!("--summary={}", arg("title")),
                    "--send-updates=none",
                ]),
                "calendar_freebusy" => cmd(&["calendar", "freebusy", calendar]),
                _ => cmd(&["calendar", "events", calendar, "--max=15"]),
            };
            if value("from").is_some() || value("to").is_some() {
                let from =
                    timestamp(arg("from"), read).ok_or("Invalid from date or missing time zone")?;
                let to =
                    timestamp(arg("to"), read).ok_or("Invalid to date or missing time zone")?;
                if to <= from || to - from > 366 * 86400 {
                    return Err("Use an increasing time window of at most one year".into());
                }
            } else {
                request.push(
                    if name == "calendar_search" {
                        "--days=30"
                    } else {
                        "--days=7"
                    }
                    .into(),
                );
            }
            if name == "calendar_search" {
                request.push(format!("--query={}", arg("query")));
            }
            request
        }
        _ => return Err("Unknown Google tool".into()),
    };
    if let Some(folder) = value("folder_id") {
        argv.insert(2, format!("--parent={folder}"));
    }
    for field in ["from", "to", "description", "location", "due", "notes"] {
        if let Some(v) = value(field) {
            argv.push(format!("--{field}={v}"));
        }
    }
    Ok(argv)
}

fn select(row: &Value, keys: &[&str]) -> Value {
    let mut out = json!({});
    for &key in keys {
        let Some(v) = row.get(key) else {
            continue;
        };
        out[key] = match v {
            Value::String(s) if s.len() > 512 => {
                json!(format!("{}…", &s[..s.floor_char_boundary(512)]))
            }
            Value::Object(_) if matches!(key, "start" | "end") => {
                select(v, &["date", "dateTime", "timeZone"])
            }
            Value::Object(_) | Value::Array(_) => continue,
            _ => v.clone(),
        };
    }
    out
}

// Page cursors and parent IDs must survive projection. Trimming the list
// before following nextPageToken would permanently skip the omitted files.
pub(super) fn drive_page(data: Value, types: &[&str]) -> Result<Value, String> {
    let rows = data["files"].as_array().ok_or("Invalid Drive page")?;
    if rows.len() > 50 {
        return Err("Unexpected Drive page size".into());
    }
    let mut files = Vec::with_capacity(rows.len());
    for row in rows {
        if row["trashed"] == true
            || !row["mimeType"]
                .as_str()
                .is_some_and(|mime| types.contains(&mime))
        {
            continue;
        }
        let mut file = json!({});
        for key in [
            "id",
            "name",
            "mimeType",
            "modifiedTime",
            "size",
            "webViewLink",
        ] {
            if let Some(value) = row[key].as_str() {
                file[key] = json!(value);
            }
        }
        if let Some(parents) = row["parents"].as_array() {
            file["parents"] = json!(parents.iter().filter_map(Value::as_str).collect::<Vec<_>>());
        }
        files.push(file);
    }
    let mut page = json!({"files":files});
    if let Some(token) = data.get("nextPageToken") {
        page["nextPageToken"] = json!(
            token
                .as_str()
                .filter(|t| page_token(t))
                .ok_or("Invalid Drive page token")?
        );
    }
    if data["incompleteSearch"] == true {
        page["incompleteSearch"] = json!(true);
    }
    Ok(page)
}

pub(super) fn output(name: &str, data: Value) -> Value {
    let fields: &[&str] = match name {
        "drive_search" | "drive_list" | "drive_get" => &[
            "id",
            "name",
            "mimeType",
            "modifiedTime",
            "size",
            "webViewLink",
        ],
        "calendar_list" => &["id", "summary", "primary", "timeZone", "accessRole"],
        "calendar_events" | "calendar_search" | "calendar_create_event" => &[
            "id", "summary", "start", "end", "location", "status", "htmlLink",
        ],
        "tasks_lists" | "tasks_list" | "tasks_create" => {
            &["id", "title", "due", "status", "notes", "webViewLink"]
        }
        "docs_create" | "docs_append" => &[
            "id",
            "docId",
            "documentId",
            "title",
            "name",
            "webViewLink",
            "appended",
        ],
        "docs_read" => {
            let Some(text) = data.as_str().or_else(|| data["text"].as_str()) else {
                return json!({"error":"No document text"});
            };
            return json!({"text":&text[..text.floor_char_boundary(8000.min(text.len()))],"possibly_truncated":text.len()>=7997});
        }
        "sheets_read" => {
            let mut out = json!({"range":data["range"],"values":[]});
            let mut budget = 10_000;
            // gog --results-only may unwrap a range to its values array.
            let Some(rows) = data.get("values").unwrap_or(&data).as_array() else {
                return json!({"error":"No spreadsheet values"});
            };
            if rows.len() > 500 {
                out["truncated"] = json!(true);
            }
            for row in rows.iter().take(500) {
                let n = row.to_string().len() + 1;
                if n > budget {
                    out["truncated"] = json!(true);
                    break;
                }
                budget -= n;
                out["values"].as_array_mut().unwrap().push(row.clone());
            }
            return out;
        }
        "calendar_freebusy" => {
            let Some((id, row)) = data.as_object().and_then(|o| o.iter().next()) else {
                return json!({"error":"Missing calendar"});
            };
            if row["errors"].as_array().is_some_and(|e| !e.is_empty()) || !row.is_object() {
                return json!({"error":"Calendar availability unavailable"});
            }
            let busy: Vec<_> = row["busy"]
                .as_array()
                .into_iter()
                .flatten()
                .take(60)
                .map(|v| select(v, &["start", "end"]))
                .collect();
            return json!({"calendar_id":id,"busy":busy,"truncated":row["busy"].as_array().is_some_and(|a|a.len()>60)});
        }
        _ => return Value::Null,
    };
    if let Some(rows) = data.as_array() {
        let mut items = Vec::new();
        let mut budget = 10_000;
        for row in rows.iter().take(15) {
            let entry = select(row, fields);
            let n = entry.to_string().len() + 1;
            if n > budget {
                break;
            }
            budget -= n;
            items.push(entry);
        }
        return json!({"items":items,"possibly_truncated":rows.len()>=15 || items.len()<rows.len()});
    }
    let row = ["file", "document", "event", "task"]
        .iter()
        .find_map(|k| data.get(*k).filter(|v| v.is_object()))
        .unwrap_or(&data);
    let mut out = select(row, fields);
    if write(name) {
        out["ok"] = json!(true);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn fixed_commands_and_confirmations() {
        assert_eq!(
            plan("docs_append", &json!({"doc_id":"doc_1","text":"--file=x"})).unwrap(),
            ["docs", "write", "doc_1", "--append", "--text=--file=x"]
        );
        assert!(plan("docs_create", &json!({"title":"Test","file":"x"})).is_err());
        assert!(plan("drive_get", &json!({"file_id":"--help"})).is_err());
        assert!(plan("drive_search", &json!({"query":"--raw-query"})).is_err());
        assert!(plan("tasks_create", &json!({"title":"Task","due":"2026-02-29"})).is_err());
        assert!(plan("tasks_create", &json!({"title":"Task","due":"2028-02-29"})).is_ok());
        for name in [
            "tasks_create",
            "docs_create",
            "docs_append",
            "calendar_create_event",
        ] {
            assert!(write(name));
        }
        assert!(!write("calendar_events"));
        assert!(plan("docs_delete", &json!({})).is_err());
    }

    #[test]
    fn explicit_offset_and_absolute_order() {
        let event = |from: &str, to: &str| {
            plan(
                "calendar_create_event",
                &json!({"title":"Demo","from":from,"to":to}),
            )
        };
        let end = "2027-01-02T04:00:00Z";
        assert!(event("2027-01-02T11:30:00+08:00", end).is_ok());
        for start in [
            "2027-01-02T12:00:00+08:00",
            "2027-01-02T00:00:00",
            "2027-01-01",
            "2027-01-01T00:00:00+24:00",
            "2026-02-30T00:00:00Z",
        ] {
            assert!(event(start, end).is_err());
        }
    }

    #[test]
    fn malformed_ids_and_flags_never_select_another_account_or_destination() {
        for id in [
            "",
            " ",
            "..",
            "/tmp/other",
            "../file",
            "doc?x=1",
            "a,b",
            "a b",
            "%2F",
            "--account=other",
            "a\0b",
            "a\nb",
            "https://example.org",
        ] {
            for (name, key) in [
                ("drive_get", "file_id"),
                ("docs_read", "doc_id"),
                ("drive_list", "folder_id"),
                ("tasks_list", "list_id"),
                ("calendar_events", "calendar_id"),
            ] {
                assert!(plan(name, &json!({(key):id})).is_err(), "{name}");
            }
        }
        for id in ["@bad", "bad@", "bad@@example.org", "a..b"] {
            assert!(plan("calendar_list", &json!({"calendar_id":id})).is_err());
            assert!(plan("calendar_events", &json!({"calendar_id":id})).is_err());
        }
        assert!(
            plan(
                "calendar_events",
                &json!({"calendar_id":"en.china#holiday@group.v.calendar.google.com"})
            )
            .is_ok()
        );
        assert!(plan("tasks_list", &json!({"list_id":"@default"})).is_ok());
        assert!(
            plan(
                "docs_append",
                &json!({"doc_id":"D","text":"ok","append":false})
            )
            .is_err()
        );
        assert!(plan("tasks_create", &json!({"title":"Task","account":"other"})).is_err());
        assert!(plan("calendar_create_event",&json!({"title":"Test","from":"2028-04-01T12:00:00Z","to":"2028-04-01T12:30:00Z","attendees":"extra"})).is_err());
        assert!(plan("docs_create", &json!({"title":"  --file=local"})).is_err());
        assert!(plan("drive_get", &json!({"file_id":23})).is_err());
    }

    #[test]
    fn literal_content_is_a_single_argument() {
        let title = "Demo --account=other; 'quoted' $name";
        assert_eq!(
            plan("docs_create", &json!({"title":title,"folder_id":"abc"})).unwrap(),
            ["docs", "create", "--parent=abc", "--", title]
        );
        assert_eq!(
            plan("drive_search", &json!({"query":title})).unwrap(),
            ["drive", "search", "--max=15", "--", title]
        );
        let argv = plan(
            "tasks_create",
            &json!({"title":title,"notes":"first\n--repeat=daily"}),
        )
        .unwrap();
        assert_eq!(argv.len(), 5);
        assert_eq!(argv[3], format!("--title={title}"));
        assert_eq!(argv[4], "--notes=first\n--repeat=daily");
    }

    #[test]
    fn time_bounds_apply_before_invocation() {
        for from in [
            "",
            "2027-00-01T00:00:00Z",
            "2027-02-29T00:00:00Z",
            "2027-04-31T00:00:00Z",
            "2027-01-01T24:00:00Z",
            "2027-01-01T00:60:00Z",
            "2027-01-01T00:00:00-00:00",
            "2027-01-01T00:00:00+14:01",
            "2027-01-01T00:00:00+01:60",
            "2027-01-01T00:00:00Z --all",
            "2027-01-01T00:00:00-05:00",
            "2024-01-01T00:00:00Z",
        ] {
            assert!(
                plan(
                    "calendar_freebusy",
                    &json!({"from":from,"to":"2027-01-01T04:00:00Z"})
                )
                .is_err()
            );
        }
        assert!(
            plan(
                "calendar_search",
                &json!({"query":"Demo","from":"2027-01-01"})
            )
            .is_err()
        );
        assert!(
            plan(
                "calendar_events",
                &json!({"from":"2028-02-29","to":"2028-03-01"})
            )
            .is_ok()
        );
        assert!(
            plan(
                "calendar_freebusy",
                &json!({"from":"2027-01-01T08:00:00+08:00","to":"2027-01-01T01:00:00Z"})
            )
            .is_ok()
        );
    }

    #[test]
    fn bounded_range_and_minimized_output() {
        assert_eq!(cells("'Q1 Sales'!A1:E100"), Some(500));
        for range in ["A:B", "A0", "--render=FORMULA", "A1:Z99999", "Z9:A1"] {
            assert!(
                plan(
                    "sheets_read",
                    &json!({"spreadsheet_id":"sheet","range":range})
                )
                .is_err()
            );
        }
        let events = output(
            "calendar_events",
            json!([{"summary":"Demo","attendees":[{}],"start":{"date":"2027-01-02","extra":"ignored"}}]),
        );
        assert_eq!(
            events["items"][0],
            json!({"summary":"Demo","start":{"date":"2027-01-02"}})
        );
        assert_eq!(
            output("calendar_freebusy", json!({"primary":{}}))["busy"],
            json!([])
        );
        assert!(
            output("calendar_freebusy", json!({"primary":{"errors":[{}]}}))["error"].is_string()
        );
    }
}
