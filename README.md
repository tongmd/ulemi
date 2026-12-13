# Ulemi

![Ulemi 应用桌面](assets/ulemi-banner.png)

Ulemi 是一个个人应用桌面。用自然语言描述常用任务，就能创建应用。你可以自己填写表单、勾选清单，也可以让个人智能体在当前应用里代你操作。

## 使用操作台

1. 第一次打开时，可点选示例填入提示词，修改后点“发送”。也可以直接描述你需要的应用，例如“做一个出发前的行李清单，列出护照、换洗衣物和充电器”。
2. 在应用中心单击图标打开应用，拖动图标调整顺序。按 `/` 搜索，按回车打开第一项。在电脑上可放大应用窗口。
3. 打开应用后，底部输入框默认用于给智能体下指令。输入“勾选护照，把还没打包的东西存成一条笔记”，智能体就能读取清单、更新勾选状态并保存笔记。
4. 想调整应用本身时，切换到修改模式，再输入“加一个填写目的地的输入框”。

应用版本、填写内容、清单状态、笔记和智能体操作历史都会保存在服务端。打开“记录”可查看笔记、答复和各次工具调用的执行结果。左上角菜单可查看跨应用的最近记录。

点底部的 **＋** 打开示例。试试以下两种操作。

- **出行清单**。勾选护照，点击“保存未装箱物品”。Rust 会筛选、去重、排序并写入笔记，不调用模型。你也可以输入“帮我保存未装箱物品”，智能体可调用同一动作。
- **科研卡片台**。粘贴论文摘要，选中一段并点“保存选中原文”。点“生成并保存研究卡片”会请模型分析整段原文，再将卡片和笔记一起保存。

最小化会保留当前窗口、草稿和选区。关闭窗口会释放该页面。后台任务可以继续运行，回到应用或刷新后可查看进度并停止。停止只影响未执行的步骤。服务重启时未完成的任务会标为中断，请在“记录”中检查已提交的修改。发生编辑冲突时可选择本地或服务端的值。

**管理** 中可以查看应用动作及工具权限，预览历史版本或将旧定义恢复为新版本。恢复不会回滚记录和笔记。修改应用后，旧的定时计划失效。确认新动作后再添加计划。定时器以选定时刻为起点按固定间隔运行，夏令时切换后本地钟点可能变化。离线错过多个周期时只补最近一次。需要手动选择内容的动作无法定时执行。

## 本地运行

安装稳定版 Rust，在仓库根目录执行以下命令。需要模型生成应用或执行指令时，先在启动服务的终端设置 `OPENAI_API_KEY`。

```sh
cargo build --locked --release --bin ulemi
./target/release/ulemi serve
```

在浏览器中打开 [本地操作台](http://127.0.0.1:19620)。密钥只需在服务端配置。智能体会向模型服务发送本轮指令、当前应用的动作、选区、最近三轮对话和本轮工具结果。带分析步骤的动作会发送该步骤的输入。生成或修改应用时会发送应用需求、启用的项目偏好和待修改的应用定义。

| 环境变量 | 用途 | 默认值 |
| --- | --- | --- |
| `OPENAI_API_KEY` | 模型服务密钥 | 未设置 |
| `OPENAI_BASE_URL` | 模型服务地址 | `https://api.openai.com/v1` |
| `ULEMI_BROWSER_CHECKS` | 设为 `required` 时，新建、修改、恢复都必须通过隔离浏览器检查 | 未设置 |
| `ULEMI_MODEL` | 生成应用和执行指令使用的模型 | `gpt-4.1-mini` |

浏览器检查需要 Node.js、Playwright 和 Chromium 或 Chrome。可运行 `npm install --prefix "$HOME/.ulemi/browser" playwright@1.59.1`，设置 `NODE_PATH="$HOME/.ulemi/browser/node_modules"`。检查期间网络隔离，工具使用模拟回执。未开启强制模式时，A2UI 做组件及动作校验，HTML 优先做浏览器检查，缺少浏览器时做脚本语法检查，缺少 Node.js 时只做静态检查。

每个数据库对应一个工作区，默认文件是工作目录下的 `ulemi.redb`。通过 `serve --db 路径` 指定文件，使用 `--host` 和 `--port` 修改监听地址。

监听非回环地址前必须设置 `ULEMI_TOKEN`，远程访问请使用 HTTPS。浏览器登录时用户名可填任意非空值，密码为该令牌。API 客户端可使用 Bearer 令牌。

## 应用接口

| 请求 | 用途 |
| --- | --- |
| `GET /api/apps` | 列出应用 |
| `GET /api/activity` | 查看最近 40 条应用操作记录 |
| `GET /api/apps/{id}` | 读取指定应用及版本 |
| `POST /api/apps` | 提交 `prompt` 和 `request_id` 创建应用 |
| `POST /api/apps/{id}/revise` | 提交 `request_id`、`expected_version` 和修改指令 `prompt`，也可用 RFC 6902 格式的 `patch` 代替指令 |
| `GET /api/jobs/{id}/events` | 用创建或修改任务返回的任务 ID 订阅进度 |
| `POST /api/apps/{id}/ai` | 让智能体操作当前应用 |
| `POST /api/apps/{id}/runs` | 提交后台任务，传 `prompt` 或动作名 `action`、`context`、`request_id` 和 `expected_version` |
| `GET /api/runs/events` | 订阅工作区各应用的运行快照与进度 |
| `GET /api/apps/{id}/runs/{run}` | 查询回执。向同一路径追加 `/stop` 发起 POST 可停止任务 |
| `GET /api/apps/{id}/versions` | 查看版本。追加 `/{version}` 读取旧定义 |
| `POST /api/apps/{id}/rollback` | 提交 `version`、`expected_version` 和 `request_id` 恢复旧定义 |
| `GET /api/apps/{id}/schedules` | 查看计划。POST 提交 `action`、`first_at`、`interval_ms`、`expected_version`、`request_id` 和 `confirmed: true`，时间均为毫秒 |
| `PUT /api/apps/{id}/schedules/{schedule}` | 通过 `enabled` 暂停或恢复。DELETE 删除计划 |

每轮指令使用新的 `request_id`。以下是发给 `POST /api/apps/{id}/ai` 的请求体。

```json
{"prompt":"把清单中尚未勾选的项目保存为一条笔记","request_id":"packing-001"}
```

响应中的 `answer` 是智能体的答复。`tools` 数组中每项的 `name` 和 `ok` 分别表示调用的工具和执行是否成功。

- `get_app_state` 和 `set_field` 读取或更新当前应用的输入框和清单状态。每轮先读取字段，写入时校验应用版本和旧值。
- `list_notes`、`read_note` 和 `save_note` 列出、读取或保存当前应用的笔记。单次最多列出 100 条。
- `fetch_page` 只读取你在本轮指令中提供的公开网页。它不跟随重定向，单次最多读取 256 KiB。

应用的 `agent.instructions` 指定工作范围，`agent.tools` 限定可用工具。`actions` 中的每个动作包含 `id`、`label` 和最多 12 个步骤。以下片段适用于有 `items` 清单的 A2UI 应用。

```json
{
  "agent":{"tools":["get_app_state","save_note"]},
  "actions":[{"id":"remaining","label":"保存待办","steps":[
    {"op":"unchecked","field":"items"},{"op":"dedup"},{"op":"sort"},{"op":"save_note","title":"待办"}
  ]}]
}
```

A2UI 的按钮用 `props.action` 绑定动作 ID。HTML 可调用 `window.ulemi.setContext({page, selected})` 更新页面和选区，`await window.ulemi.run(id, context)` 返回结果文本。输入和输出对应本应用的 localStorage 键，监听 `storage` 事件可接收更新。动作内的 `fetch_page` 使用声明的固定网址，`analyze` 调用模型，写入前会校验输入与输出的旧值。

## 导入应用

导入前先停服并备份数据库。将应用整理为不超过 32 MiB 的 JSON 数组，每项包含唯一的 `id` 和应用定义 `spec`。

- `spec` 必须包含 `title` 和 `mode`。`a2ui` 模式用 `root` 保存组件树，`html` 模式用 `html` 保存页面源码。
- 每项还可提供版本号 `version`、应用记录对象 `records` 和网页存储键值对 `local_storage`。默认版本号为 1。

```sh
./target/release/ulemi migrate-legacy --input exported-apps.json --db ulemi.redb
```

导入在一个事务内完成，遇到重复的应用 ID 会拒绝整批写入。

## 移动端

[Android 和 iOS 客户端](apps/mobile/)使用固定的托管服务地址和登录认证域，无法直接登录上述自建服务。客户端支持图片查看和设备传感器，智能体请求由服务端处理。

- Android 需要 JDK 17 或以上版本 和 Android SDK 35。在 `apps/mobile/android` 目录运行 `./gradlew assembleDebug`，调试包位于 `app/build/outputs/apk/debug/`。发布更新时保留原应用 ID，递增 `versionCode`，用原密钥签名后再用[更新打包脚本](apps/mobile/scripts/prepare-android-update.py)生成发布目录。
- iOS 需要完整的 Xcode。打开 `apps/mobile/ios/LiveUI.xcodeproj`，选择 `LiveUI` 方案。真机运行需配置开发团队和签名。

## 验证

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
./target/release/ulemi bench-concurrency
# 以下两项需要浏览器环境
cargo test --locked -p ulemi-server -- --ignored
ULEMI_BIN="$PWD/target/release/ulemi" node crates/ulemi-server/tests/workbench.cjs
```
