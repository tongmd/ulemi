# Ulemi

![Ulemi · 按你的方式做个应用](assets/ulemi-banner.png)

用一句话描述你需要的应用。Ulemi 让你打开、使用和继续修改它，清单、笔记和 HTML 应用的存储会跨会话保留。Web 工作区内嵌在一个 Rust 可执行文件中。

[English](README.md) · [产品介绍](https://stonezhang.com/ulemi/)

## 一条命令启动

```sh
cargo run --release --bin ulemi -- serve
```

打开 [http://127.0.0.1:19620](http://127.0.0.1:19620)。可以即刻体验内置示例，也可以选择已配置的推理工具并描述新应用。数据库默认保存在当前目录的 `ulemi.redb`，可通过 `--db PATH` 指定位置。

```sh
cargo install --path crates/ulemi-server --locked
ulemi harness-check --live
ulemi bench-concurrency
```

Ulemi 默认监听本机回环地址。部署远程工作区时设置 `ULEMI_TOKEN`，并通过 HTTPS 访问。浏览器和移动端 WebView 可使用 HTTP Basic 认证，用户名任意非空，密码为令牌。API 客户端可使用 Bearer 令牌。每个数据库服务一个账户。

## 推理工具

外部 CLI 使用本机原有的安装和登录配置。Ulemi 为每次调用创建临时工作目录，限制并发进程数，并记录可用性和耗时。修订沿用应用原来的推理工具。

Native 支持 `OPENLUX_API_KEY`、`OPENROUTER_API_KEY`、`GEMINI_API_KEY`、`OPENAI_API_KEY`、`DEEPSEEK_API_KEY` 和 `ANTHROPIC_API_KEY`。通过 `ULEMI_PROVIDER` 和 `ULEMI_MODEL` 明确指定服务商和模型。可用 `OPENLUX_BASE_URL` 接入本地 OpenLux 代理。API 密钥由 Rust 宿主持有。

| 推理工具 | 本机实测 | TTFT | 总耗时 |
| --- | --- | ---: | ---: |
| Native | OpenLux 返回 HTTP 401 | — | 0.74 s |
| Codex | 有效 A2UI | 48.86 s | 48.86 s |
| Claude | 上游返回 HTTP 401 | — | 4.96 s |
| Antigravity | 有效 A2UI | 18.06 s | 18.06 s |
| DSH | 有效 A2UI | 9.56 s | 9.56 s |
| Qwen | 有效 A2UI | 14.47 s | 14.60 s |
| ZCode | 有效 A2UI | 14.43 s | 14.43 s |
| OpenCode | 调用超时 | — | 80.01 s |

单独探测时，OpenRouter 返回 HTTP 402，Gemini 返回 HTTP 401。OpenCode 的诊断调用在超时前出现了限流响应。

TTFT 记录适配器首次收到回答文本的时间。以行为单位输出的 CLI 可能在任务接近结束时才返回首段文本。工作区在等待模型输出时先显示进度骨架。

## 实测性能

| 指标 | 吞吐 | p50 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: |
| 快照读取 | 15,969,637/s | 0.291 µs | 0.667 µs | 0.834 µs |
| 持久化修订 | 1,038/s | 7.992 ms | 11.856 ms | 19.019 ms |

本轮共完成 2,560,000 次读取和 1,920 次持久化修订，没有丢失写入或出现不一致版本。

压测使用 64 个快照读任务和 16 个修订写任务，覆盖 8 个共享应用。写入使用乐观版本校验，最终逐个核对所有版本并检查写入总数。写队列饱和时返回 HTTP 503 和 `Retry-After: 1`。结果来自本机内部压测，实际性能受硬件和存储影响。

Playwright 覆盖 1440×900 和 390×844 下的中英文界面。DSH、Antigravity、ZCode 的真实流程在点击创建后 61 ms 内显示进度界面，完成自然语言修订，并在重新打开后保留记录。清单勾选本地处理低于 2 ms，样本在浏览器计时精度下显示为 0.0 ms。两个 favicon 路径均返回 200，测试期间无控制台或页面错误、无横向溢出。

## 应用与数据接口

- `GET /api/apps` 读取应用列表，`GET /api/apps/{id}` 打开应用。两者均从已提交的快照读取。
- `POST /api/apps` 和 `POST /api/apps/{id}/revise` 接收稳定的 `request_id` 并返回任务回执。修订时需提交 `expected_version`，并选择自然语言 `prompt` 或 RFC 6902 `patch`。过期版本返回 409，事件流位于 `/api/jobs/{id}/events`。
- `/api/apps/{id}/records` 和 `/api/apps/{id}/notes` 提供单个应用内的数据读写。HTML 沙箱提供 `window.ulemi.ai(prompt, context)`、`window.liveuiagent` 兼容别名及宿主持久化的 `localStorage`。
- `PUT /api/apps/{id}/tool-definitions` 注册声明式记录工具。通过 `POST /api/apps/{id}/tools` 调用工具或访问公开网页。
- `GET /evaluator/gui?app_id=…` 检查界面结构和对比度，`POST /evaluator/run` 接收 `app_id` 和行为步骤 `steps`。
- Canon 默认访问 `http://127.0.0.1:19504` 并读取 `~/.canon/token`，可通过 `CANON_URL` 和 `CANON_OWNER` 配置。召回超时为 4 ms，本地 redb 偏好用于回退。抽屉支持查看、编辑和忘记长期偏好。普通提示词仅用于当次生成。

存储采用纯 Rust redb，单写入器批量提交事务，再通过 `ArcSwap` 发布快照。A2UI 只渲染组件和属性白名单，最多 60 个节点。HTML 则在独立沙箱中通过宿主桥接使用受控能力。

## 旧数据

TypeScript 源码保存在 `legacy-ts-v1`，Android 和 iOS 源码保留在 `apps/mobile/`。

`ulemi migrate-legacy --input exported-apps.json --db ulemi.redb` 在同一事务中导入规范化 JSON。数组每项包含 `id`、`harness` 和合法的 `spec`，可附带 `version`、`records` 和 `local_storage`。原始 SQLite 数据和旧组件树需要先导出转换。

## 构建验证

```sh
cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test && cargo build --release
```

锁定依赖中没有 `rusqlite` 或 `libsqlite3-sys`。macOS 可执行文件使用系统标准库。
