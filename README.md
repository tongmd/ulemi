# Ulemi

![Ulemi 应用桌面](assets/ulemi-banner.png)

Ulemi 是一个 Rust 个人智能体工作区。你可以直接问问题、交代任务，或把需要反复使用的流程做成应用。网页、Android 和 iOS 使用同一登录方式就能打开同一个工作区。桌面快捷方式只保存入口，应用和记录都留在 Ulemi。

## 使用操作台

1. 在桌面输入“比较北京和上海现在的气温”，可直接看到答复、来源和工具执行记录。继续输入可以追问。关闭问答后可在左上角的“记录”里找回。要创建应用，直接说“做个羽毛球双人记分牌，点左右两边就加分，可以撤销，21 分制，三局两胜”。
2. 在应用中心单击图标打开应用，拖动图标调整顺序。按 `/` 搜索，按回车打开第一项。在电脑上可放大应用窗口。
3. 打开应用后，底部输入框默认用于给智能体下指令。输入“勾选护照，把还没打包的东西存成一条笔记”，智能体就能读取清单、更新勾选状态并保存笔记。
4. 想调整应用本身时，切换到修改模式，再输入“加一个填写目的地的输入框”。

HTML 应用会在本机判断交互是否需要补充功能。普通输入、翻页和筛选继续使用已有逻辑。可选的本地按钮或选择框可以用稳定的 ID 和 `data-ulemi-feature` 标记，首次触发时由 Ulemi 生成实现。浏览器必须操作同一个控件并验证可见结果，验证通过才发布新版本。连续两次点击同一个无响应的普通按钮时，Ulemi 可以提示补全功能。判断时不上传键入内容。

应用版本、填写内容、清单状态、笔记和智能体操作历史都会保存在服务端。打开“记录”可查看笔记、答复和各次工具调用的执行结果。左上角菜单可查看跨应用的最近记录。

自定义应用默认使用沙盒内的 HTML、CSS 和 JavaScript。计分、计算和编辑在设备上即时执行，记录由 Rust 服务保存。模型为新应用同时生成操作检查，Ulemi 会在临时浏览器中测试页面和操作，发现问题后尝试修复。检查数据不会写入工作区。

在手机上选择 **连接手机**，按系统提示设置日历、联系人和提醒权限。可以跳过，也可以在 **连接** 中撤销。查空闲和找联系人在本机执行。短信由你在系统编辑器核对并发送。网页传给手机的是待打开的草稿，24 小时内可领取一次。

点底部的 **＋** 进入应用中心，也可以说“做一个能自动规划旅行的应用”。

- **旅行规划** 根据出发地、目的地、日期、预算和偏好规划路线，保存行程和费用估算。请在预订前核实价格与开放时间。
- **论文追踪** 把公开关键词发给 Crossref，查找近 30 天的论文并保留 DOI 链接。说“每天早上八点追踪 multimodal reasoning 新论文”，确认主题和时间。每条任务分别保存搜索词、时区和已读状态。临时搜索不改变定时任务。
- **唱片小屋** 首次点击播放后自动连播，可以选择循环、随机或播完停止。重新打开后需重新选择本机歌曲。

- **出行清单**。勾选护照，点击“保存未装箱物品”。Rust 会筛选、去重、排序并写入笔记，不调用模型。你也可以输入“帮我保存未装箱物品”，智能体可调用同一动作。
- **科研卡片台**。粘贴论文摘要，选中一段并点“保存选中原文”。点“生成并保存研究卡片”会请模型分析整段原文，再将卡片和笔记一起保存。

最小化会保留当前窗口、草稿和选区。关闭窗口会释放该页面。后台任务可以继续运行，回到应用或刷新后可查看进度并停止。停止只影响未执行的步骤。服务重启时未完成的任务会标为中断，请在“记录”中检查已提交的修改。发生编辑冲突时可选择本地或服务端的值。

**管理** 中可以查看应用动作及工具权限，查看和复制当前或历史版本的源码，预览历史版本或将旧定义恢复为新版本。恢复不会回滚记录和笔记。修改应用后，旧的定时计划失效。确认新动作后再添加计划。每日和每周任务按选定时区的本地钟点执行。离线错过多个周期时只补最近一次。需要手动选择内容的动作无法定时执行。

## 选择模型服务

默认使用工作区提供的服务。在“高级设置”中打开“模型服务”，可改用支持工具调用的 Chat Completions 或 Responses 接口。填写服务地址、模型和密钥，核对接收数据的域名后确认。Ulemi 不对自带 API 收费，第三方服务按其规则计费。

设置在同一个人工作区内共享。验证通过后，新对话、应用动作和定时执行会使用所选模型。请求可能包含当前应用数据、上下文和工具结果。密钥由服务端加密保存，浏览器无法通过设置接口取回。启用自带 API 后，妥善保管数据库旁的 `*.redb.key` 文件。恢复默认服务会移除当前自定义配置。

## 连接账号

在左上角菜单打开“连接”，按服务选择账号，确认后再提问。选择“断开”可停止后续访问。账号工具默认关闭。GitHub 可查仓库、议题、拉取请求、提交和工作流。Google 可查云端硬盘、文档、表格、幻灯片、日历、任务、邮件、联系人和 Chat。服务可用性取决于授权范围及对应 API 是否启用。

第一次执行写入时核对目标账号和参数。部分操作可选“仅这次”或“始终允许”。后者限于该账号、连接、操作和目标，可在连接详情中撤销。公开发布仍逐次确认。小应用的固定动作可单独授权，换版本后重新核对。确认在 15 分钟内有效，同一提案最多执行一次。超时后先到对应服务核实。应用和主聊天共用工作区连接。应用内输入框可以直接调用主聊天的工具。点击应用按钮也可以读取已授权的服务，缺少连接时会出现授权卡片。

已连接 Google Drive 的应用可在点击时调用 `window.ulemi.openFile(id)`。Ulemi 使用当前账号读取 Google 幻灯片、PPT、PPTX 或 PDF，在应用内按页预览。手机先获取预览编号，再查询处理进度，第一页可以显示后才向应用返回成功。服务端限制文件为 64 MiB。预览仅在配有 LibreOffice 和 Homebrew Poppler 的 macOS 服务端启用。临时文件在关闭预览或 10 分钟后清理。

仅在自己的工作区开启个人连接。拥有原工作区密码的人都可以访问服务器上可选的账号。新注册账号无法使用主机的私人连接、记忆或自定义 MCP 服务。用服务器的运行用户执行 `gh auth login` 和 `gog auth add 账号` 后，在服务启动环境设置 `ULEMI_CONNECTIONS=1`，并确保 `PATH` 能找到所用命令。密钥留在服务器上。查询结果会发给模型，答复会保存在工作区。

## 个人助手

在对话里说「把你的昵称改成小熊」「记住我偏好靠窗座位」或「忘记靠窗座位」。在「记忆」里可编辑昵称、说话方式和单条偏好，也可查看或复制 `MEMORY.md`。关闭长期记忆会暂停学习和使用偏好，保留昵称和说话方式。删除偏好不会删除原聊天。对话、应用内主动提问和应用生成会把助手资料及选取的偏好发给当前模型，请勿填写密钥等敏感信息。

每个工作区的记忆文件在 `<数据库路径>.agent/MEMORY.md`，备份和挂载需包含整个数据目录。页面保存即时生效。若手工编辑，请保留标题、引用格式和元数据，重启服务后读取。

说「查看连接状态」或「连接 Google Drive」可在对话卡片里管理账号、手机权限和扩展。卡片从当前设备和服务重新读取状态，查看本身不会授权。

## 本地运行

安装稳定版 Rust，在仓库根目录执行以下命令。需要模型生成应用或执行指令时，先在启动服务的终端设置 `OPENAI_API_KEY`。

```sh
cargo build --locked --release --bin ulemi
./target/release/ulemi serve
```

在浏览器中打开 [本地操作台](http://127.0.0.1:19620)。密钥只需在服务端配置。桌面会发送本轮指令、可用应用摘要、客户端时间和最多四轮追问上下文。应用内智能体会向模型服务发送本轮指令、当前应用的动作、选区、最近三轮对话和本轮工具结果。带分析步骤的动作会发送该步骤的输入。生成或修改应用时会发送应用需求、启用的项目偏好和待修改的应用定义。

| 环境变量 | 用途 | 默认值 |
| --- | --- | --- |
| `OPENAI_API_KEY` | 模型服务密钥 | 未设置 |
| `OPENAI_BASE_URL` | 模型服务地址 | `https://api.openai.com/v1` |
| `ULEMI_BROWSER_CHECKS` | 设为 `required` 时，新建、修改、恢复都必须通过隔离浏览器检查 | 未设置 |
| `ULEMI_MODEL` | 问答、生成应用和执行指令使用的模型 | `gpt-6.3-astra` |
| `ULEMI_CONNECTIONS` | 设为 `1` 启用账号选择 | 关闭 |
| `ULEMI_APK_PATH` | 提供已签名的 Android 安装包 | 未设置 |
| `ULEMI_MCP_SERVERS` | MCP 服务配置，JSON 数组 | 仅内置日期工具，默认断开 |
| `FIRECRAWL_API_KEY` | 提供额外的网页检索和正文提取服务 | 未设置时使用 Keenable |

实时问答需要模型服务支持 Responses API 的 `web_search`。天气、汇率、公开仓库与论文元数据分别来自 Open-Meteo、Frankfurter、GitHub 和 Crossref。仅用公开信息发起查询。

浏览器检查需要 Node.js、Playwright 和 Chromium 或 Chrome。可运行 `npm install --prefix "$HOME/.ulemi/browser" playwright@1.59.1`，设置 `NODE_PATH="$HOME/.ulemi/browser/node_modules"`。检查期间网络隔离，工具使用模拟回执。未开启强制模式时，A2UI 做组件及动作校验，模型生成的 HTML 交互用例需要可用的隔离浏览器。其他 HTML 在缺少浏览器时检查脚本语法，缺少 Node.js 时只做静态检查。

每个数据库对应一个工作区，默认文件是工作目录下的 `ulemi.redb`。通过 `serve --db 路径` 指定文件，使用 `--host` 和 `--port` 修改监听地址。

监听非回环地址前必须设置 `ULEMI_TOKEN`，远程访问请使用 HTTPS。浏览器登录时用户名可填任意非空值，密码为该令牌。API 客户端可使用 Bearer 令牌。

### 多账号登录

将 `ULEMI_PUBLIC_ORIGIN` 设为公开 HTTPS 站点的源地址，如 `https://ulemi.pages.dev`，同时设置 `ULEMI_TOKEN` 作为原工作区密码。反向代理应透传 Authorization、Cookie、Set-Cookie 和重定向，覆盖 X-Real-IP 为可信客户端地址。登录页会自动展示已配置的方式。

| 入口 | 服务端配置 | 回调路径 |
| --- | --- | --- |
| Google 登录 | `ULEMI_GOOGLE_CLIENT_ID` 和 `ULEMI_GOOGLE_CLIENT_SECRET` | `/auth/google/callback` |
| Google 工具连接 | `ULEMI_GOOGLE_AGENT_CLIENT_ID` 和 `ULEMI_GOOGLE_AGENT_CLIENT_SECRET` | `/auth/google/callback` |
| GitHub | `ULEMI_GITHUB_CLIENT_ID` 和 `ULEMI_GITHUB_CLIENT_SECRET` | `/auth/github/callback` |
| 邮箱和密码 | `ULEMI_MAILER` 指向发信程序的绝对路径。程序从标准输入读取一行含 `to` 和 `code` 的 JSON，发信成功后以 0 退出 | 注册或重设密码时，在发起操作的 App 或网页输入六位验证码，五分钟内有效 |

同时启用 Google 登录和工具连接时，请创建两个独立的 Web OAuth 客户端，分别登记同一个回调地址，例如 `https://ulemi.pages.dev/auth/google/callback`。登录客户端只用于身份验证，工具客户端用于连接和续期。工具客户端的 ID 或密钥缺失、与登录客户端重复时，Google 工具连接会关闭。两种功能可以单独启用。

可选的 `ULEMI_SIGNIN_EMAILS` 用逗号分隔允许接收验证码的邮箱。未设置时，发信程序会为所有申请登录的有效地址发信。

对话框和「创建应用」支持语音输入。点麦克风说话，听写结果会插入光标位置或替换选中的文字，确认后手动发送。iPhone 优先使用本机识别，安卓调用系统听写，网页版需要浏览器提供语音识别。设备或浏览器可能将语音交给系统服务识别。Ulemi 服务端不接收听写音频。

首次验证后工作区自动创建。使用邮箱和密码登录后，打开「连接 → 登录方式」即可绑定多个 Google 或 GitHub 账号。先验证 Ulemi 密码，选中第三方账号并确认绑定，以后用任一已绑定的账号登录都能回到这个工作区。已经独立使用过的账号不能再绑定，同名邮箱不会自动合并。解绑会使该登录方式签发的会话失效。登录不授予读取网盘、日历或仓库的权限。登录会话有效期 30 天。各工作区有独立的应用、记录、模型密钥和定时任务。备份时一并保管数据库旁的 `.accounts` 文件和 `.workspaces` 目录。

新用户使用默认模型时，按 UTC 自然日限制上游请求次数。每个用户默认 30 次，所有新用户合计 300 次，同时最多 4 个请求。一次问答可能包含多次工具调用和模型请求。可通过 `ULEMI_GUEST_DAILY_REQUESTS`、`ULEMI_GUEST_GLOBAL_DAILY_REQUESTS` 和 `ULEMI_GUEST_CONCURRENCY` 调整。默认每次回复上限为 4096 个 token，生成应用等 JSON 请求上限为 8192。设置 `ULEMI_GUEST_MAX_OUTPUT_TOKENS` 可统一限制。原工作区和自带 API 独立计量。

## 应用接口

| 请求 | 用途 |
| --- | --- |
| `POST /api/desk` | 传入 `request_id`、`prompt`，追问可附 `parent_id`，应用内对话附 `focus: {id, version}` |
| `GET /api/desk` | 最近 150 个回答。追加 `/{id}` 可查任务状态 |
| `POST /api/desk/{id}/confirm` | 传入布尔值 `confirmed`，确认或取消写入提案 |
| `GET /api/connections` | 查看账号和工具。向 `/{id}` 发送 PUT，传入新 `account` 和旧 `expected` |
| GET /api/schedules | 查看工作区任务和未读的执行结果 |
| GET / POST /api/phone | 查看已连接设备，绑定或断开设备，传递、撤回或领取草稿 |
| `GET /api/library` | 列出可安装模板。将选定的 `id` 作为 `demo` 提交给应用创建接口 |
| POST /api/library/{id}/open | 添加或打开同一小程序，并发首次打开复用同一任务 |
| GET /mini/{id}/ | 直达指定应用，沿用工作区登录验证 |
| GET /api/overview | 查看应用记录大小、权限和活动任务 |
| GET /api/apps/{id}/history.gitstream | 导出 Git fast-import 格式的定义历史 |
| POST /api/experiments，GET /api/experiments/{id} | 运行指令对照实验，按请求 ID 查询结果 |
| GET / PUT /api/studio | 读取和保存指令和技能。保存时需带上当前 revision |
| GET /api/mcp，PUT /api/mcp/{id} | 列出服务并通过 enabled、expected 切换连接 |
| GET /api/traces/{id} | 按回执的 trace_id 读取详情 |
| `GET /api/apps` | 列出应用 |
| `GET /api/activity` | 查看最近 40 条应用操作记录 |
| `GET /api/apps/{id}` | 读取指定应用及版本 |
| `POST /api/apps` | 提交 `prompt` 和 `request_id` 创建应用 |
| `POST /api/apps/{id}/revise` | 提交 `request_id`、`expected_version` 和修改指令 `prompt`，也可用 RFC 6902 格式的 `patch` 代替指令 |
| `GET /api/jobs/{id}/events` | 用创建或修改任务返回的任务 ID 订阅进度 |
| `POST /api/apps/{id}/ai` | 让智能体操作当前应用 |
| `POST /api/apps/{id}/tools` | 前台应用通过 `window.ulemi.tool(name, args)` 读取服务，请求包含 `version`、`name` 和 `args`。需要确认的操作可用 `window.ulemi.request(prompt)` 填入对话框 |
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

`agent.instructions` 和 `agent.tools` 描述应用本地动作的工作范围与工具。工作区的连接授权由个人助手统一管理。`actions` 中的每个动作包含 `id`、`label` 和最多 12 个步骤。以下片段适用于有 `items` 清单的 A2UI 应用。

```json
{
  "agent":{"tools":["get_app_state","save_note"]},
  "actions":[{"id":"remaining","label":"保存待办","steps":[
    {"op":"unchecked","field":"items"},{"op":"dedup"},{"op":"sort"},{"op":"save_note","title":"待办"}
  ]}]
}
```

A2UI 的按钮用 `props.action` 绑定动作 ID。HTML 可调用 `window.ulemi.setContext({page, selected})` 更新页面和选区，`await window.ulemi.run(id, context)` 返回结果文本。输入和输出对应本应用的 localStorage 键，监听 `storage` 事件可接收更新。动作内的 `fetch_page` 使用声明的固定网址，`analyze` 调用模型，写入前会校验输入与输出的旧值。

## 高级设置

左上角菜单提供以下四项设置。

- **指令** 可分别编辑桌面对话、应用内助手和应用生成的系统指令。选择恢复默认后点保存。账号访问限制和写入确认独立于这些指令。
- **技能** 内置文字润色与数据分析。每个技能独立保存适用场景、执行指令和参考资料。启用后由助手按需选择，也可指定给下一条提问。导出的技能只含这四项文本。导入后先检查，再启用并保存。
- **工具** 可检索函数、用途和输入格式。实际可用工具取决于任务、应用权限和账号连接。
- **MCP** 可连接内置日期工具和管理员配置的 HTTP 服务。首次授权时核对目标和参数。断开服务会让待执行的授权失效。

管理员可在服务启动环境配置最多 4 个外部服务，每个服务最多 8 个工具。例如以下配置只允许一个工具。凭据通过对应的环境变量传入，远程服务使用 HTTPS。

```sh
export ULEMI_MCP_SERVERS='[{"id":"office","label":"Office","url":"https://mcp.example.org/mcp","token_env":"ULEMI_MCP_OFFICE_TOKEN","tools":["search"]}]'
```

桌面默认直接回答。点 **协作** 后，下一条提问由两个独立请求并行起草和核查，再由第三次请求汇总。此模式不调用外部工具。点 **运行详情** 可查看耗时、工具结果和两路答复。账号、工作区记录和外部 MCP 参数只展示摘要。协作返回可供用户阅读的答复，模型内部推理不写入记录。

## 管理应用

在桌面点 **新建**，描述需求或从应用中心选择模板。搜索支持名称、模板和多个关键词。每页显示 48 个应用，支持跳页，置顶应用优先。可按桌面顺序、最近更新或名称排序。

点图标旁的 **…** 可以打开、改名、置顶、归档或删除。重命名会保留数据和已有定时任务。点 **多选** 后可以跨页选择，每批最多归档或恢复 500 个。归档后在 **已归档** 找回。永久删除需逐个确认，确认后会清除该应用的记录、版本、布局和定时任务，保留工作区会话与诊断记录。若其他窗口已修改选中的应用，整批操作会停止并刷新列表。

## 应用中心和桌面快捷方式

点击底部 **＋** 或菜单中的 **应用中心**，按分类或关键词查找应用。已添加的应用点击后直接打开，未添加的应用点击后创建并加入工作区。网页与 Android 共用同一份定义、数据和助手。

在应用右上角点 **管理 → 添加到桌面**。

- 安卓客户端会调起系统确认弹窗。确认后可从手机主屏幕直接打开应用。桌面不支持固定快捷方式时会显示提示。
- 网页端会打开应用直达页。浏览器提供安装选项时可点 **安装**。在 iOS 或 iPadOS 上，用 Safari 打开直达链接，点 **分享 → 添加到主屏幕**。
- 电脑端可点 **下载快捷方式**。macOS 下载 .webloc 文件，其他桌面系统下载 .url 文件。快捷方式不含密码，进入工作区需要登录。

左上角的 **扩展** 提供技能模板、权限、存储、运行任务与外部服务入口。服务端需要配置对应的账号或 MCP 服务并取得授权才能使用外部工具。

**指令实验室** 提供 11 种改写策略。每轮使用 1–2 条训练样例，分别用原始和候选指令回答 1–3 条独立验证题。改写请求仅接收训练数据和选定的历史训练得分。验证按去除首尾空格后的完全匹配计分。每轮最多 9 次模型调用，开始前需确认。它不修改模型权重。**模型训练配置** 可生成训练配置并读取本地训练日志，训练本身由外部计算环境执行。

**录屏与剪辑** 的录屏与视频下载限支持屏幕捕获和媒体录制的网页浏览器。录屏时在系统弹窗中选择窗口或屏幕，只录制画面。单次录屏最长两分钟，视频导出上限为 64 MiB。媒体原文件留在设备上，工作区保存编辑参数。

需要润色时，直接发“把这段文字改得自然些，保留所有数据”并附上原文。要找历史内容，可以说“帮我找之前讨论北京天气的对话”。搜索范围为最近 150 条已完成的工作区问答。

要做分组统计，可以在问题下一行粘贴第一行为列名的 CSV 或制表符分隔表格，或指定一个 Google Sheets 区域。例如“按部门汇总金额，告诉我各部门缺了几笔”。助手按需读取数据分析参考，Rust 直接从原始表格计算。空单元格单独计数，遇到截断表格会要求缩小范围。

## 移动端

界面根据设备语言、地区和时区选择中文或英文。在菜单的“语言”中可手动选择，或切回“跟随地区”。用户输入的内容保留原文。iPhone 可以直接在 Safari 中打开 [个人工作区](https://ulemi.pages.dev)。

用邮箱和密码直接登录。首次使用请点「创建账号」，收到验证码后设置密码。忘记密码时可以通过邮箱重设，重设后其他会话将失效。使用原工作区时可输入工作区密码或三分钟内有效的一次性登录码。

服务端启用 Google 或 GitHub 后，在手机上选择账号，通过系统浏览器授权并自动返回 Ulemi。要使用 Google 云端硬盘或访问 GitHub 仓库，再到「连接」选择相应服务并核对授权范围。断开连接也在这里操作。

登录后可以在「连接」中为当前设备开启面容 ID、触控 ID 或 Android 强生物识别解锁。iOS 钥匙串或 Android Keystore 保护设备会话。重新打开或从后台返回时由系统验证身份。会话过期后需重新登录。

[下载 Android APK](https://ulemi.pages.dev/ulemi.apk)。应用包名为 `dev.ulemi.android`，要求 Android 8.0 及以上版本和可用的系统 WebView。可以在其他应用中分享文本到 Ulemi，编辑后再发送。左上角菜单可退出登录。

在 `apps/mobile/android` 下使用 JDK 17 和 Android SDK 35 运行 `./gradlew assembleDebug assembleRelease lintDebug`。调试包位于 `app/build/outputs/apk/debug/`。发布前用私有签名密钥签名并执行 `apksigner verify`。以后更新需使用同一签名。

- iOS 需要完整的 Xcode。打开 `apps/mobile/ios/LiveUI.xcodeproj`，选择 `LiveUI` 方案。真机运行需配置开发团队和签名。

## 验证

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
cargo test --locked
./target/release/ulemi bench-concurrency
# 以下测试需要浏览器环境，公开数据测试需要联网
cargo test --locked -p ulemi-server -- --ignored
ULEMI_BIN="$PWD/target/release/ulemi" node --test crates/ulemi-server/tests/*.cjs
```
