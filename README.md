# Ulemi

![Ulemi 应用桌面](assets/ulemi-banner.png)

Ulemi 是一个个人应用桌面。用自然语言描述常用任务，就能创建应用。你可以自己填写表单、勾选清单，也可以让个人智能体在当前应用里代你操作。

## 使用操作台

1. 第一次打开时，可点选示例填入提示词，修改后点“发送”。也可以直接描述你需要的应用，例如“做一个出发前的行李清单，列出护照、换洗衣物和充电器”。
2. 在应用中心单击图标打开应用，拖动图标调整顺序。按 `/` 搜索，按回车打开第一项。在电脑上可放大应用窗口。
3. 打开应用后，底部输入框默认用于给智能体下指令。输入“勾选护照，把还没打包的东西存成一条笔记”，智能体就能读取清单、更新勾选状态并保存笔记。
4. 想调整应用本身时，切换到修改模式，再输入“加一个填写目的地的输入框”。

应用版本、填写内容、清单状态、笔记和智能体操作历史都会保存在服务端。打开“记录”可查看笔记、答复和各次工具调用的执行结果。左上角菜单可查看跨应用的最近记录。

也可以在创建时要求加一个“保存待办”的按钮，让它读取清单并把未完成事项写成笔记。点击应用内的智能体按钮后，先确认指令再执行。底部输入栏中的指令会直接执行。

## 本地运行

安装稳定版 Rust，在仓库根目录执行以下命令。需要模型生成应用或执行指令时，先在启动服务的终端设置 `OPENAI_API_KEY`。

```sh
cargo build --locked --release --bin ulemi
./target/release/ulemi serve
```

在浏览器中打开 [本地操作台](http://127.0.0.1:19620)。密钥只需在服务端配置。模型服务会收到本轮指令、当前应用最近三轮对话和本轮调用的工具结果。生成或修改应用时会发送应用需求、启用的项目偏好和待修改的应用定义。

| 环境变量 | 用途 | 默认值 |
| --- | --- | --- |
| `OPENAI_API_KEY` | 模型服务密钥 | 未设置 |
| `OPENAI_BASE_URL` | 模型服务地址 | `https://api.openai.com/v1` |
| `ULEMI_MODEL` | 生成应用和执行指令使用的模型 | `gpt-4.1-mini` |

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

每轮指令使用新的 `request_id`。以下是发给 `POST /api/apps/{id}/ai` 的请求体。

```json
{"prompt":"把清单中尚未勾选的项目保存为一条笔记","request_id":"packing-001"}
```

响应中的 `answer` 是智能体的答复。`tools` 数组中每项的 `name` 和 `ok` 分别表示调用的工具和执行是否成功。

- `get_app_state` 和 `set_field` 读取或更新当前应用的输入框和清单状态。每轮先读取字段，写入时校验应用版本和旧值。
- `list_notes`、`read_note` 和 `save_note` 列出、读取或保存当前应用的笔记。单次最多列出 100 条。
- `fetch_page` 只读取你在本轮指令中提供的公开网页。它不跟随重定向，单次最多读取 256 KiB。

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
```
