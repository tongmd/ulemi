# Ulemi

![Ulemi · Make an app your way](assets/ulemi-banner.png)

Ulemi turns a description into a working app you can open, use, and revise. Checklists, notes, and HTML app storage persist between sessions. The workspace ships as one Rust executable with an embedded web frontend.

[简体中文](README.zh-CN.md) · [Product page](https://stonezhang.com/ulemi/)

## Quick start

```sh
cargo run --release --bin ulemi -- serve
```

Open [http://127.0.0.1:19620](http://127.0.0.1:19620). Start with a built-in example for instant playback, or select a configured harness and describe an app. The default database is `ulemi.redb` in the working directory. Use `--db PATH` to choose another file.

```sh
cargo install --path crates/ulemi-server --locked
ulemi harness-check --live
ulemi bench-concurrency
```

Ulemi binds to loopback by default. For a remote workspace, configure `ULEMI_TOKEN` and put the server behind HTTPS. The browser and mobile WebView can use HTTP Basic authentication with any nonempty username and the token as the password. API clients can send the token as a bearer credential. Each database serves one account.

## Harnesses

Select a CLI harness that is already configured on the host. Ulemi starts each turn in a temporary working directory, bounds subprocess concurrency, and records availability and timing. App revisions keep their original harness.

For Native, export one of `OPENLUX_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `DEEPSEEK_API_KEY`, or `ANTHROPIC_API_KEY`. Use `ULEMI_PROVIDER` and `ULEMI_MODEL` to set the provider and model explicitly. Set `OPENLUX_BASE_URL` to use a local OpenLux relay. Provider credentials stay in the Rust host. CLI adapters use their own host configuration and authentication.

| Harness | Host probe | TTFT | Total |
| --- | --- | ---: | ---: |
| Native | OpenLux HTTP 401 | — | 0.74 s |
| Codex | Valid A2UI | 48.86 s | 48.86 s |
| Claude | Upstream HTTP 401 | — | 4.96 s |
| Antigravity | Valid A2UI | 18.06 s | 18.06 s |
| DSH | Valid A2UI | 9.56 s | 9.56 s |
| Qwen | Valid A2UI | 14.47 s | 14.60 s |
| ZCode | Valid A2UI | 14.43 s | 14.43 s |
| OpenCode | Deadline expired | — | 80.01 s |

OpenRouter returned HTTP 402 and Gemini returned HTTP 401 when probed separately. The OpenCode diagnostics recorded a rate-limit response before the deadline.

TTFT is the time to the first answer text exposed by the adapter. Line-oriented CLIs can report their first text near completion. The interface displays a progress skeleton before model output arrives.

## Performance

| Metric | Throughput | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| Snapshot reads | 15,969,637/s | 0.291 µs | 0.667 µs | 0.834 µs |
| Durable revisions | 1,038/s | 7.992 ms | 11.856 ms | 19.019 ms |

Across 2,560,000 reads and 1,920 committed revisions, the run found zero lost updates and zero inconsistent versions.

The benchmark runs 64 snapshot readers and 16 optimistic revision writers on eight shared apps. It checks every committed version, compares the final counts against the submitted writes, and exercises HTTP saturation. Saturated requests return HTTP 503 with `Retry-After: 1`. The numbers describe an internal local benchmark and depend on the host and storage.

Playwright covered the English and Chinese workspace at 1440×900 and 390×844. The three live DSH, Antigravity, and ZCode workflows showed the progress view within 61 ms of clicking Create, revised through natural language, and kept their records after reopening. A checklist change took less than 2 ms in the browser handler. DevTools timing resolution reported 0.0 ms for the sampled handler. The same Playwright run checked both favicon endpoints and found zero console errors, page errors, or horizontal overflow.

## App and data APIs

- `GET /api/apps` lists persisted snapshots. `GET /api/apps/{id}` opens an app without inference.
- `POST /api/apps` and `POST /api/apps/{id}/revise` accept a stable `request_id` and return a job receipt. Revisions require `expected_version`. Send either a natural-language `prompt` or an RFC 6902 `patch`. Stale writes return 409. Follow progress at `/api/jobs/{id}/events`.
- `/api/apps/{id}/records` and `/api/apps/{id}/notes` expose per-app CRUD. The HTML iframe exposes `window.ulemi.ai(prompt, context)`, the `window.liveuiagent` alias, and host-backed `localStorage`.
- `PUT /api/apps/{id}/tool-definitions` registers declarative record operations. `POST /api/apps/{id}/tools` invokes a named tool or the public HTTP fetch tool.
- `GET /evaluator/gui?app_id=…` evaluates A2UI structure and contrast. `POST /evaluator/run` accepts an `app_id` and an array of behavior `steps`.
- Canon memory uses `CANON_URL` or `http://127.0.0.1:19504` and reads `~/.canon/token`. `CANON_OWNER` selects a Canon workspace. Recall has a 4 ms timeout and local redb preferences provide fallback. The drawer supports preference inspection, explicit edits and forgetting. Ordinary generation prompts are ephemeral.

The store uses pure-Rust redb and publishes committed snapshots with `ArcSwap`. A bounded single writer batches ACID mutations. The A2UI renderer accepts a whitelist of components and properties and enforces a 60-node limit. HTML apps run in an opaque sandbox with a host bridge.

## Legacy data

The TypeScript source is preserved at `legacy-ts-v1`. Android and iOS source remains in `apps/mobile/`.

`ulemi migrate-legacy --input exported-apps.json --db ulemi.redb` imports a normalized JSON export in one transaction. Each array entry supplies `id`, `harness`, a validated `spec`, and optional `version`, `records`, and `local_storage` maps. This importer accepts exported app documents. Direct SQLite database import and conversion of legacy component trees require an export step.

## Verification

```sh
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test && cargo build --release
```

The lockfile contains zero `rusqlite` and `libsqlite3-sys` entries. On macOS the executable links the operating system's standard libraries.
