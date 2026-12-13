//! Fixed public data sources. No model-supplied destination or credentials.
use super::*;

pub(super) fn definitions() -> Vec<Value> {
    let tool = |name: &str, description: &str, keys: &[&str]| {
        let properties: serde_json::Map<_, _> = keys
            .iter()
            .map(|key| (key.to_string(), json!({"type":"string"})))
            .collect();
        json!({"type":"function","function":{"name":name,"description":description,
            "parameters":{"type":"object","properties":properties,"required":keys,"additionalProperties":false}}})
    };
    vec![
        tool(
            "get_weather",
            "Current weather and three days of forecasts from Open-Meteo. Use the city name only, preferably in English. Check the returned place.",
            &["city"],
        ),
        tool(
            "exchange_rate",
            "Latest dated reference rate from one currency to another. Use three-letter currency codes such as USD and CNY.",
            &["from", "to"],
        ),
        tool(
            "github_repo",
            "Look up a public GitHub repository by owner and repo name, without a URL.",
            &["owner", "repo"],
        ),
        tool(
            "search_papers",
            "Search Crossref publication metadata by public topic or paper title. Supply only public keywords, never private text.",
            &["query"],
        ),
    ]
}

fn arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    let text = args[key].as_str().unwrap_or("").trim();
    let valid = match key {
        "from" | "to" => text.len() == 3 && text.bytes().all(|b| b.is_ascii_alphabetic()),
        "owner" | "repo" => {
            text.len() <= 100
                && !matches!(text, "" | "." | "..")
                && text
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b))
        }
        _ => {
            text.len() <= 200
                && text.chars().any(char::is_alphanumeric)
                && text
                    .chars()
                    .all(|c| c.is_alphanumeric() || " .,-_'’():+".contains(c))
        }
    };
    valid
        .then_some(text)
        .ok_or_else(|| format!("Invalid {key}"))
}

async fn get(url: &str) -> Result<Value, String> {
    let body = ulemi_tools::fetch(url).await?;
    serde_json::from_str(&body).map_err(|_| "Invalid public data response".into())
}

async fn weather(city: &str) -> Result<Value, String> {
    let mut geo =
        reqwest::Url::parse("https://geocoding-api.open-meteo.com/v1/search?count=1").unwrap();
    let chinese = city.chars().any(|c| ('\u{4e00}'..='\u{9fff}').contains(&c));
    geo.query_pairs_mut()
        .append_pair("name", city)
        .append_pair("language", if chinese { "zh" } else { "en" });
    let result = get(geo.as_str()).await?;
    let place = &result["results"][0];
    let lat = place["latitude"]
        .as_f64()
        .filter(|v| (-90.0..=90.0).contains(v))
        .ok_or("City not found. Try the English name.")?;
    let lon = place["longitude"]
        .as_f64()
        .filter(|v| (-180.0..=180.0).contains(v))
        .ok_or("Missing longitude")?;
    let url = format!(
        "https://api.open-meteo.com/v1/forecast?latitude={lat}&longitude={lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max&forecast_days=3&timezone=auto"
    );
    let v = get(&url).await?;
    if !v["current"]["temperature_2m"].is_number() || !v["current"]["time"].is_string() {
        return Err("No current weather data".into());
    }
    Ok(
        json!({"city":place["name"],"region":place["admin1"],"country":place["country"],"timezone":v["timezone"],
        "current":v["current"],"current_units":v["current_units"],"daily":v["daily"],"daily_units":v["daily_units"],
        "sources":[{"title":"Open-Meteo","url":url}]}),
    )
}

async fn rate(from: &str, to: &str) -> Result<Value, String> {
    let (base, quote) = (from.to_ascii_uppercase(), to.to_ascii_uppercase());
    if base == quote {
        return Err("Choose two different currencies".into());
    }
    let url = format!("https://api.frankfurter.dev/v2/rate/{base}/{quote}");
    let v = get(&url).await?;
    if v["base"] != base
        || v["quote"] != quote
        || !v["date"].is_string()
        || !v["rate"].as_f64().is_some_and(|n| n > 0.0)
    {
        return Err("No reference rate for this pair".into());
    }
    Ok(
        json!({"base":base,"quote":quote,"rate":v["rate"],"date":v["date"],
        "sources":[{"title":"Frankfurter","url":url}]}),
    )
}

async fn github(owner: &str, repo: &str) -> Result<Value, String> {
    let path = format!("{owner}/{repo}");
    let v = get(&format!("https://api.github.com/repos/{path}")).await?;
    if v["private"] != false
        || !v["full_name"]
            .as_str()
            .is_some_and(|s| s.eq_ignore_ascii_case(&path))
    {
        return Err("No matching public repository".into());
    }
    Ok(
        json!({"repository":v["full_name"],"description":v["description"],"language":v["language"],
        "stars":v["stargazers_count"],"forks":v["forks_count"],"license":v["license"]["spdx_id"],
        "last_push":v["pushed_at"],"archived":v["archived"],
        "sources":[{"title":path,"url":format!("https://github.com/{path}")}]}),
    )
}

async fn papers(query: &str) -> Result<Value, String> {
    let mut url = reqwest::Url::parse(
        "https://api.crossref.org/works?rows=4&select=title,DOI,published,container-title",
    )
    .unwrap();
    url.query_pairs_mut()
        .append_pair("query.bibliographic", query);
    let v = get(url.as_str()).await?;
    let items = v["message"]["items"]
        .as_array()
        .ok_or("Missing publication results")?;
    let mut sources = vec![json!({"title":"Crossref","url":url.as_str()})];
    let mut works = Vec::new();
    for item in items.iter().take(4) {
        let Some(title) = item["title"][0].as_str() else {
            continue;
        };
        let Some(doi) = item["DOI"].as_str().filter(|s| {
            s.starts_with("10.")
                && s.len() <= 240
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"./-_():;".contains(&b))
        }) else {
            continue;
        };
        works.push(json!({"title":title,"doi":doi,"year":item["published"]["date-parts"][0][0],"venue":item["container-title"][0]}));
        sources.push(json!({"title":title,"url":format!("https://doi.org/{doi}")}));
    }
    Ok(json!({"works":works,"sources":sources}))
}

pub(super) async fn run(name: &str, args: &Value) -> Option<Result<Value, String>> {
    let count = match name {
        "get_weather" | "search_papers" => 1,
        "exchange_rate" | "github_repo" => 2,
        _ => return None,
    };
    if args.as_object().map(|a| a.len()) != Some(count) {
        return Some(Err("Invalid public tool arguments".into()));
    }
    let work = async {
        static SLOTS: Semaphore = Semaphore::const_new(16);
        let _slot = SLOTS
            .try_acquire()
            .map_err(|_| "Public data service busy")?;
        let result = match name {
            "get_weather" => weather(arg(args, "city")?).await?,
            "exchange_rate" => rate(arg(args, "from")?, arg(args, "to")?).await?,
            "github_repo" => github(arg(args, "owner")?, arg(args, "repo")?).await?,
            _ => papers(arg(args, "query")?).await?,
        };
        if result.to_string().len() > 12_000 {
            return Err("Public result too large".to_owned());
        }
        Ok(result)
    };
    Some(
        tokio::time::timeout(Duration::from_secs(14), work)
            .await
            .unwrap_or_else(|_| Err("Public data request timed out".into())),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn fixed_destinations_and_parameters() {
        assert!(run("unknown", &Value::Null).await.is_none());
        assert_eq!(definitions().len(), 4);
        for (name, args) in [
            ("exchange_rate", json!({"from":"../","to":"USD"})),
            ("github_repo", json!({"owner":"..","repo":"test"})),
            ("get_weather", json!({"city":"Tokyo&count=40"})),
            (
                "search_papers",
                json!({"query":"abc","url":"https://example.org"}),
            ),
            ("search_papers", json!({"query":"x".repeat(201)})),
        ] {
            assert!(run(name, &args).await.unwrap().is_err());
        }
    }

    #[tokio::test]
    #[ignore = "Requires live public data services"]
    async fn live_public_services() {
        let _ = rustls_rustcrypto::provider().install_default();
        for (name, args, field) in [
            ("get_weather", json!({"city":"北京"}), "current"),
            ("exchange_rate", json!({"from":"usd","to":"CNY"}), "rate"),
            (
                "github_repo",
                json!({"owner":"rust-lang","repo":"rust"}),
                "stars",
            ),
            (
                "search_papers",
                json!({"query":"quantum computing"}),
                "works",
            ),
        ] {
            let value = run(name, &args)
                .await
                .unwrap()
                .unwrap_or_else(|e| panic!("{name}: {e}"));
            assert!(
                value["sources"][0]["url"]
                    .as_str()
                    .unwrap()
                    .starts_with("https://")
            );
            assert!(!value[field].is_null());
            if name == "search_papers" {
                assert!(value[field][0]["doi"].is_string());
            }
        }
    }
}
