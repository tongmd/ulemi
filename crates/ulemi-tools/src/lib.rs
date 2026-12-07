//! Bounded public HTTP fetch. Each connection uses the validated address.
use std::{
    net::{IpAddr, Ipv4Addr},
    time::Duration,
};
use url::Url;

fn public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, c, _] = ip.octets();
    !matches!(
        (a, b, c),
        (0 | 10 | 127 | 224..=255, _, _)
            | (100, 64..=127, _)
            | (169, 254, _)
            | (172, 16..=31, _)
            | (192, 0 | 168, _)
            | (198, 18 | 19, _)
            | (198, 51, 100)
            | (203, 0, 113)
    )
}
fn public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => public_v4(ip),
        IpAddr::V6(ip) => {
            let segments = ip.segments();
            segments[0] & 0xe000 == 0x2000
                && segments[0] != 0x2002
                && !(segments[0] == 0x2001 && (segments[1] < 0x200 || segments[1] == 0xdb8))
        }
    }
}

pub async fn fetch(input: &str) -> Result<String, &'static str> {
    tokio::time::timeout(Duration::from_secs(8), fetch_public(input))
        .await
        .map_err(|_| "fetch timed out")?
}

async fn fetch_public(input: &str) -> Result<String, &'static str> {
    let url = Url::parse(input).map_err(|_| "invalid URL")?;
    let host = url.domain().ok_or("expected public domain")?;
    let port = match (url.scheme(), url.port_or_known_default()) {
        ("https", Some(443)) => 443,
        ("http", Some(80)) => 80,
        _ => return Err("unsupported URL scheme or port"),
    };
    if !url.username().is_empty() || url.password().is_some() {
        return Err("URL credentials are disabled");
    }
    let addresses: Vec<_> = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| "DNS lookup failed")?
        .collect();
    if addresses.is_empty() || addresses.iter().any(|addr| !public(addr.ip())) {
        return Err("destination must resolve to public addresses");
    }
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, &addresses)
        .build()
        .map_err(|_| "client construction failed")?;
    let mut response = client.get(url).send().await.map_err(|_| "fetch failed")?;
    if !response.status().is_success() {
        return Err("upstream returned an unsuccessful status");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "fetch interrupted")? {
        if bytes.len() + chunk.len() > 262_144 {
            return Err("response exceeds 256 KiB");
        }
        bytes.extend(chunk);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// A custom tool can operate on one host-owned record in its own app.
#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case", deny_unknown_fields)]
pub enum Operation {
    Read,
    Write,
    Delete,
}

#[derive(Clone, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CustomTool {
    pub name: String,
    pub operation: Operation,
    pub record: String,
}
