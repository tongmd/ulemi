//! Public search and article extraction. Only the selected provider receives the input.
use super::State;
use reqwest::{Client, RequestBuilder, Url};
use serde_json::{Value, json};
use std::{sync::LazyLock, time::Duration};
use tokio::sync::Semaphore;

const BAD_URL: &str = "Use a public HTTPS article URL without credentials";
const MAX_OUTPUT: usize = 12_000;

fn article_url(raw: &str) -> Result<Url, &'static str> {
    let rest = raw.strip_prefix("https://").ok_or(BAD_URL)?;
    let authority = rest.split(['/', '?', '#']).next().ok_or(BAD_URL)?;
    if raw.len() > 2000
        || authority.is_empty()
        || authority.contains('@')
        || raw.contains('\\')
        || raw.chars().any(|c| c.is_control() || c.is_whitespace())
    {
        return Err(BAD_URL);
    }
    let url = Url::parse(raw).map_err(|_| BAD_URL)?;
    let host = url.domain().ok_or(BAD_URL)?;
    let (_, suffix) = host.rsplit_once('.').ok_or(BAD_URL)?;
    if url.port().is_some()
        || url.query_pairs().any(|(key, _)| {
            let key = key.to_ascii_lowercase().replace('-', "_");
            matches!(key.as_str(), "key" | "sig" | "auth" | "password" | "code")
                || ["token", "signature", "credential", "api_key", "secret"]
                    .iter()
                    .any(|word| key.contains(word))
        })
        || host.len() > 253
        || matches!(
            suffix,
            "local"
                | "localhost"
                | "localdomain"
                | "internal"
                | "lan"
                | "home"
                | "corp"
                | "arpa"
                | "onion"
                | "test"
                | "invalid"
                | "example"
        )
        || host.split('.').any(|label| {
            label.is_empty()
                || label.len() > 63
                || label.starts_with('-')
                || label.ends_with('-')
                || !label
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        })
    {
        return Err(BAD_URL);
    }
    Ok(url)
}

enum Lookup<'a> {
    Search(&'a str),
    Page(&'a str),
}

fn build(client: &Client, input: Lookup<'_>, key: Option<&str>) -> RequestBuilder {
    match (input, key) {
        (Lookup::Search(query), Some(key)) => client
            .post("https://api.firecrawl.dev/v2/search")
            .bearer_auth(key)
            .json(&json!({"query":query,"limit":5,"sources":[{"type":"web"}]})),
        (Lookup::Page(url), Some(key)) => client
            .post("https://api.firecrawl.dev/v2/scrape")
            .bearer_auth(key)
            .json(&json!({"url":url,"formats":["markdown"],"onlyMainContent":true})),
        (Lookup::Search(query), None) => client
            .post("https://api.keenable.ai/v1/search/public")
            .header("X-Keenable-Title", "Ulemi")
            .json(&json!({"query":query,"max_results":5})),
        (Lookup::Page(url), None) => client
            .get("https://api.keenable.ai/v1/fetch/public")
            .header("X-Keenable-Title", "Ulemi")
            .query(&[("url", url)]),
    }
}

pub(super) fn firecrawl(state: &State) -> Option<String> {
    if state.guest {
        return None;
    }
    std::env::var("FIRECRAWL_API_KEY")
        .ok()
        .filter(|v| !v.trim().is_empty())
}

async fn request(state: &State, input: Lookup<'_>) -> Result<Value, String> {
    static SLOTS: Semaphore = Semaphore::const_new(12);
    static CLIENT: LazyLock<reqwest::Result<Client>> = LazyLock::new(|| {
        Client::builder()
            .https_only(true)
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .connect_timeout(Duration::from_secs(3))
            .timeout(Duration::from_secs(11))
            .build()
    });
    let _slot = SLOTS.try_acquire().map_err(|_| "Web service busy")?;
    if let Lookup::Page(raw) = &input {
        let url = article_url(raw)?;
        let host = url.domain().ok_or(BAD_URL)?;
        let mut ips =
            tokio::time::timeout(Duration::from_secs(2), tokio::net::lookup_host((host, 443)))
                .await
                .map_err(|_| BAD_URL)?
                .map_err(|_| BAD_URL)?
                .peekable();
        if ips.peek().is_none() || !ips.all(|addr| ulemi_tools::public(addr.ip())) {
            return Err(BAD_URL.into());
        }
    }
    let client = CLIENT.as_ref().map_err(|_| "Web client unavailable")?;
    let key = firecrawl(state);
    let mut response = build(client, input, key.as_deref().map(str::trim))
        .send()
        .await
        .map_err(|_| "Web request failed")?;
    if !response.status().is_success() {
        return Err(format!(
            "Web service returned HTTP {}",
            response.status().as_u16()
        ));
    }
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Web request interrupted")?
    {
        if body.len() + chunk.len() > 262_144 {
            return Err("Web response too large".into());
        }
        body.extend_from_slice(&chunk);
    }
    let data: Value = serde_json::from_slice(&body).map_err(|_| "Invalid web response")?;
    if key.is_some() && data["success"] != true {
        return Err("Firecrawl request failed".into());
    }
    Ok(data)
}

fn clip(s: &str, limit: usize) -> &str {
    &s[..s.floor_char_boundary(s.len().min(limit))]
}

fn results(data: &Value) -> Result<Value, String> {
    let rows = data["results"]
        .as_array()
        .or_else(|| data["data"]["web"].as_array())
        .ok_or("Missing web search results")?;
    let mut results = Vec::new();
    let mut sources = Vec::new();
    let mut remaining = MAX_OUTPUT - 64;
    for row in rows.iter().take(10) {
        let Some(url) = row["url"].as_str().filter(|s| article_url(s).is_ok()) else {
            continue;
        };
        if sources.iter().any(|s: &Value| s["url"] == url) {
            continue;
        }
        let title = clip(
            row["title"]
                .as_str()
                .filter(|t| !t.trim().is_empty())
                .unwrap_or(url),
            200,
        );
        let snippet = clip(
            row["snippet"]
                .as_str()
                .or_else(|| row["description"].as_str())
                .unwrap_or(""),
            800,
        );
        let item = json!({"url":url,"title":title,"snippet":snippet});
        let source = json!({"url":url,"title":title});
        let bytes = item.to_string().len() + source.to_string().len() + 2;
        if bytes <= remaining {
            remaining -= bytes;
            results.push(item);
            sources.push(source);
        }
        if results.len() == 5 {
            break;
        }
    }
    Ok(json!({"results":results,"sources":sources}))
}

pub(super) async fn search(state: &State, query: &str) -> Result<Value, String> {
    let query = query.trim();
    if query.is_empty() || query.len() > 600 || query.chars().any(char::is_control) {
        return Err("Use a short public search query".into());
    }
    results(&request(state, Lookup::Search(query)).await?)
}

fn article(url: &str, data: &Value) -> Result<Value, String> {
    let meta = &data["data"]["metadata"];
    if let Some(final_url) = data["url"].as_str().or_else(|| meta["url"].as_str())
        && article_url(final_url)?.origin() != article_url(url)?.origin()
    {
        return Err("Article redirected to a different site".into());
    }
    let text = data["content"]
        .as_str()
        .or_else(|| data["data"]["markdown"].as_str())
        .filter(|s| !s.trim().is_empty())
        .ok_or("No article text returned")?;
    let title = clip(
        data["title"]
            .as_str()
            .or_else(|| meta["title"].as_str())
            .unwrap_or(url),
        200,
    );
    let mut body = clip(text, 9_000);
    loop {
        let out = json!({"body":body,"url":url,"sources":[{"url":url,"title":title}],
            "truncated":text.len() > body.len() || data["truncated"] == true});
        if out.to_string().len() <= MAX_OUTPUT {
            return Ok(out);
        }
        if body.len() < 256 {
            return Err("Article result too large".into());
        }
        body = clip(body, body.len() * 3 / 4);
    }
}

pub(super) async fn page(state: &State, url: &str) -> Result<Value, String> {
    // A fragment is local browser state and can contain credentials.
    let url = url.split('#').next().unwrap_or_default();
    article(url, &request(state, Lookup::Page(url)).await?)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_public_https_domains() {
        for url in [
            "http://example.com",
            "https://localhost",
            "https://intra.local",
            "https://127.0.0.1",
            "https://2130706433",
            "https://[::1]",
            "https://10.1.2.3",
            "https://x:y@example.com",
            "https://@example.com",
            "https://example.com:9000/",
            "https://bad..com",
            "https://example.com/?access%5Ftoken=test",
            "https://example.com/?X-Amz-Signature=test",
            "https://example.com\\@evil.com",
            "https:///example.com",
        ] {
            assert!(article_url(url).is_err(), "{url}");
        }
        assert!(article_url("https://example.com/abc").is_ok());
    }

    #[test]
    fn both_formats_are_bounded_and_filter_sources() {
        let url = "https://example.com/";
        let k =
            json!({"results":[{"url":url,"snippet":"Hi"},{"url":url},{"url":"http://localhost"}]});
        let f = json!({"data":{"web":[{"url":url,"description":"Hi"}]}});
        assert_eq!(results(&k).unwrap(), results(&f).unwrap());
        assert_eq!(results(&k).unwrap()["results"][0]["snippet"], "Hi");
        assert!(results(&json!("unexpected plain text")).is_err());
        assert!(article(url, &json!({"content":" "})).is_err());
        assert!(article(url, &json!({"content":"text","url":"https://other.org"})).is_err());
        let out = article(url, &json!({"data":{"markdown":"文\n".repeat(20_000)}})).unwrap();
        assert!(out.to_string().len() <= MAX_OUTPUT);
        assert_eq!(out["truncated"], true);
    }

    #[test]
    fn provider_credentials_stay_in_headers() {
        let _ = rustls_rustcrypto::provider().install_default();
        let client = Client::new();
        for input in [
            Lookup::Search("nature"),
            Lookup::Page("https://example.com/"),
        ] {
            let req = build(&client, input, Some("mock-token")).build().unwrap();
            assert_eq!(req.url().host_str(), Some("api.firecrawl.dev"));
            assert!(req.url().query().is_none());
            assert_eq!(req.headers()["authorization"], "Bearer mock-token");
        }
        let req = build(&client, Lookup::Page("https://example.com/?a=1&b=2"), None)
            .build()
            .unwrap();
        assert_eq!(req.url().host_str(), Some("api.keenable.ai"));
        assert_eq!(req.url().query_pairs().count(), 1);
        assert!(!req.headers().contains_key("authorization"));
    }
}
