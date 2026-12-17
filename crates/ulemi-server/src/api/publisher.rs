//! A workspace's trusted destination. Neither the app nor the model supplies
//! a token, repository, file path, branch or front matter.
use super::*;
use chrono::NaiveDate;
use chrono_tz::Tz;
use std::process::Stdio;
use tokio::io::{AsyncReadExt, AsyncWriteExt};

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct Publisher {
    pub(super) repository: String,
    pub(super) author: String,
    pub(super) url: String,
    #[serde(deserialize_with = "zone")]
    pub(super) time_zone: Tz,
    pub(super) style: String,
}

fn zone<'de, D: serde::Deserializer<'de>>(input: D) -> Result<Tz, D::Error> {
    String::deserialize(input)?
        .parse()
        .map_err(serde::de::Error::custom)
}

impl Publisher {
    pub(super) fn view(&self) -> Value {
        json!({"url":self.url,"author":self.author,"time_zone":self.time_zone.name()})
    }

    pub(super) fn next(&self, at: &str, from: u64) -> Option<u64> {
        use chrono::{NaiveTime, TimeZone};
        let time = NaiveTime::parse_from_str(at, "%H:%M").ok()?;
        let today = chrono::DateTime::from_timestamp_millis(from.try_into().ok()?)?
            .with_timezone(&self.time_zone)
            .date_naive();
        // The initial delivery is today, even for a morning approval.
        let first = today.succ_opt()?.and_time(time);
        (0..=180)
            .find_map(|m| {
                self.time_zone
                    .from_local_datetime(&(first + chrono::Duration::minutes(m)))
                    .earliest()
            })
            .map(|t| t.timestamp_millis() as u64)
    }
    pub(super) fn valid(&self) -> bool {
        let segment = |s: &str| {
            s.len() <= 100
                && s.as_bytes().first().is_some_and(u8::is_ascii_alphanumeric)
                && s.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        };
        self.repository
            .split_once('/')
            .is_some_and(|(a, b)| segment(a) && segment(b))
            && segment(&self.author)
            && reqwest::Url::parse(&self.url).is_ok_and(|url| {
                url.scheme() == "https"
                    && url.origin().ascii_serialization() == self.url.trim_end_matches('/')
            })
    }

    fn entry(&self, date: NaiveDate, draft: &str) -> Option<String> {
        if !self.valid() || !diary::safe(draft) {
            return None;
        }
        let (title, body) = draft.split_once("\n\n")?;
        let author = json!(self.author);
        let title = json!(title);
        Some(format!(
            "---\nlayout: post\ntitle: {title}\nauthor: {author}\ndate: {date}\n---\n\n{body}\n"
        ))
    }

    pub(super) async fn publish(&self, date: NaiveDate, draft: &str) -> Result<String, String> {
        static SLOTS: Semaphore = Semaphore::const_new(4);
        let _permit = SLOTS.try_acquire().map_err(|_| "Publisher busy")?;
        let entry = self.entry(date, draft).ok_or("Invalid public entry")?;
        let path = format!("{}/{date}.md", self.author);
        let endpoint = format!("repos/{}/contents/{path}", self.repository);
        // Omitting sha enforces create-only on GitHub, even for simultaneous
        // runs. If the reply was lost, reconcile with the exact file on main.
        let request = json!({"message":format!("Publish {} diary for {date}",self.author),
            "branch":"main","content":STANDARD.encode(&entry)});
        let created = api(&endpoint, Some(&request)).await.is_some_and(|result| {
            result["content"]["path"] == path && result["commit"]["sha"].is_string()
        });
        if !created {
            let file = api(&format!("{endpoint}?ref=main"), None)
                .await
                .ok_or("Could not confirm diary submission")?;
            if !same_file(&file, &path, &entry) {
                return Err("A different entry already exists for this day".into());
            }
        }
        Ok(format!(
            "{}/{}/{date}.html",
            self.url.trim_end_matches('/'),
            self.author
        ))
    }
}

fn same_file(file: &Value, path: &str, entry: &str) -> bool {
    file["type"] == "file"
        && file["path"] == path
        && file["encoding"] == "base64"
        && file["content"]
            .as_str()
            .is_some_and(|encoded| encoded.replace(['\r', '\n'], "") == STANDARD.encode(entry))
}

async fn api(endpoint: &str, payload: Option<&Value>) -> Option<Value> {
    let mut gh = tokio::process::Command::new("gh");
    gh.args(["api", "--hostname", "github.com", endpoint])
        .env_clear()
        .envs(std::env::vars().filter(|(k, _)| {
            matches!(
                k.as_str(),
                "PATH" | "HOME" | "TMPDIR" | "LANG" | "GH_CONFIG_DIR" | "XDG_CONFIG_HOME"
            )
        }))
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true);
    if payload.is_some() {
        gh.args(["--method", "PUT", "--input", "-"])
            .stdin(Stdio::piped());
    }
    let work = async {
        let mut child = gh.spawn().ok()?;
        if let Some(value) = payload {
            child
                .stdin
                .take()?
                .write_all(value.to_string().as_bytes())
                .await
                .ok()?;
        }
        let mut bytes = Vec::new();
        child
            .stdout
            .take()?
            .take(65537)
            .read_to_end(&mut bytes)
            .await
            .ok()?;
        if bytes.len() > 65536 || !child.wait().await.ok()?.success() {
            return None;
        }
        serde_json::from_slice(&bytes).ok()
    };
    tokio::time::timeout(Duration::from_secs(15), work)
        .await
        .ok()?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn site() -> Publisher {
        serde_json::from_value(json!({
            "repository":"team/journal","author":"Writer","url":"https://example.org/",
            "time_zone":"Asia/Shanghai","style":"brief"
        }))
        .unwrap()
    }

    #[test]
    fn first_repeat_is_tomorrow_in_the_publication_zone() {
        use chrono::TimeZone;
        let site = site();
        let instant = |d, h| {
            site.time_zone
                .with_ymd_and_hms(2026, 12, d, h, 0, 0)
                .unwrap()
                .timestamp_millis() as u64
        };
        for h in [1, 21, 23] {
            assert_eq!(site.next("22:00", instant(17, h)), Some(instant(18, 22)));
        }
    }

    #[test]
    fn destinations_cannot_change_the_api_path_or_embed_credentials() {
        let site = site();
        assert!(site.valid());
        for value in ["../other", "a/b", ".github", "name?ref=dev", "a%2fb"] {
            assert!(
                !Publisher {
                    author: value.into(),
                    ..site.clone()
                }
                .valid()
            );
        }
        assert!(
            !Publisher {
                repository: "team/repo/contents".into(),
                ..site.clone()
            }
            .valid()
        );
        assert!(
            !Publisher {
                url: "https://secret@example.org/".into(),
                ..site
            }
            .valid()
        );
    }

    #[test]
    fn only_plain_text_can_reach_the_public_page() {
        let date = NaiveDate::from_ymd_opt(2026, 12, 17).unwrap();
        let site = site();
        assert_eq!(
            site.entry(date, "小窗\n\n一盏灯。").unwrap(),
            "---\nlayout: post\ntitle: \"小窗\"\nauthor: \"Writer\"\ndate: 2026-12-17\n---\n\n一盏灯。\n"
        );
        for text in [
            "标题\n\n{{ site.data }}",
            "标题\n\n{% include file %}",
            "标题\n---\nlayout: bad\n\n正文",
            "标题\n\n一行<script>内容</script>",
            "标题\n\n密码",
        ] {
            assert!(site.entry(date, text).is_none());
        }
    }

    #[test]
    fn retry_requires_same_date_and_exact_file_content() {
        let path = "Writer/2026-12-17.md";
        let entry = "小窗\n\n一盏灯。\n";
        let mut encoded = STANDARD.encode(entry);
        encoded.insert(4, '\n');
        let file = json!({"type":"file","path":path,"encoding":"base64","content":encoded});
        assert!(same_file(&file, path, entry));
        assert!(!same_file(&file, path, entry.trim()));
        assert!(!same_file(&file, "Writer/2026-12-16.md", entry));
    }
}
