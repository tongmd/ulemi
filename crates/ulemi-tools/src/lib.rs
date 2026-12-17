//! Bounded public HTTP fetch. Each connection uses the validated address.
use reqwest::{
    StatusCode, Url,
    header::{HeaderMap, RETRY_AFTER},
};
use std::{
    net::{IpAddr, Ipv4Addr},
    time::Duration,
};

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
pub fn public(ip: IpAddr) -> bool {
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

pub const TRANSIENT_HTTP_ERROR: &str = "upstream temporarily unavailable";

fn check_status(status: StatusCode, headers: &HeaderMap) -> Result<(), &'static str> {
    if status.is_success() {
        return Ok(());
    }
    // A server-specified delay takes precedence over a caller's short retry.
    if matches!(status.as_u16(), 408 | 500 | 502 | 503 | 504) && !headers.contains_key(RETRY_AFTER)
    {
        return Err(TRANSIENT_HTTP_ERROR);
    }
    Err("upstream returned an unsuccessful status")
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
        .user_agent("Ulemi/0.1")
        .redirect(reqwest::redirect::Policy::none())
        .resolve_to_addrs(host, &addresses)
        .build()
        .map_err(|_| "client construction failed")?;
    let mut response = client.get(url).send().await.map_err(|_| "fetch failed")?;
    check_status(response.status(), response.headers())?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "fetch interrupted")? {
        if bytes.len() + chunk.len() > 262_144 {
            return Err("response exceeds 256 KiB");
        }
        bytes.extend(chunk);
    }
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_transient_statuses_without_retry_after_allow_a_short_retry() {
        let headers = HeaderMap::new();
        let mut wait = HeaderMap::new();
        wait.insert(RETRY_AFTER, "60".parse().unwrap());
        assert_eq!(check_status(StatusCode::OK, &headers), Ok(()));
        for code in [408, 500, 502, 503, 504] {
            let status = StatusCode::from_u16(code).unwrap();
            assert_eq!(check_status(status, &headers), Err(TRANSIENT_HTTP_ERROR));
            assert_ne!(
                check_status(status, &wait).unwrap_err(),
                TRANSIENT_HTTP_ERROR
            );
        }
        for code in [302, 400, 403, 404, 429, 501, 505] {
            let status = StatusCode::from_u16(code).unwrap();
            assert_ne!(
                check_status(status, &headers).unwrap_err(),
                TRANSIENT_HTTP_ERROR
            );
        }
    }
}
