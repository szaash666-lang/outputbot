# outputbot

[English](README.md) | 中文

**基于 DeepSeek Harness 的 DS Bot —— 桌面应用、DSH 插件，以及内置官方 API 连接器（X、TikTok 等）。**

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-4D6BFE)](https://github.com/deepseek-ai/deepseek-harness)
[![DS Bot](https://img.shields.io/badge/DS%20Bot-0.4.13-blue)](dsbot/README.zh.md)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24.9-339933)](package.json)
[![License](https://img.shields.io/badge/License-MIT%20%2F%20Apache--2.0-green)](LICENSE)

本仓库是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（`dsh`）与 [DS Bot](https://github.com/Fei-Craft/DS-Bot) 的整合工作区，并在其上加入了新的集成能力，包括完整内置的 TikTok 官方 API 连接器。

- **DeepSeek Harness**：开源智能体框架（agent harness），采用“一切皆插件”的架构，由 [Cordis](https://github.com/cordiverse/cordis) 驱动。
- **DS Bot**：把 DSH 变成一支长期存在的 Bot 团队；Bot 在各自私聊和群聊中工作，拥有记忆、工具和外部服务连接能力。
- **本仓库**：包含完整的 DSH monorepo、DS Bot 插件（`packages/plugin/ds-bot/`）、DS Bot 桌面应用及配套应用（`dsbot/`），以及 X、TikTok 等原生连接器。

## 功能特性

### DeepSeek Harness

- 插件优先架构：会话、agent 循环、工具、模型供应商、沙箱、工作区、LSP、MCP、技能、子代理、工作流、后台任务、定时任务、预设提示词等。
- 多种运行形态：Web UI、Desktop 应用、CLI、Python SDK 与 TypeScript SDK。
- 严格的开发门禁：TypeScript 严格模式、oxlint、每文件 100% 覆盖率门禁、快照测试、文档检查与包卫生检查。

### DS Bot

- **长期存在的 Bot**：每个 Bot 拥有自己的配置（名称、角色、指令、模型、思考强度、工作文件夹、权限、形象）和连续会话，支持自动压缩上下文与可检索历史。
- **团队协作**：主 Bot、Bot 间任务委派、带目标和共享任务的群聊、角色与权限、每个 Bot 独立的模型与预设。
- **记忆**：Bot 私人记忆、群聊记忆与团队共享记忆，支持审查、摘要、历史与归档。
- **工具与能力**：Bot 浏览器、电脑操作、网页搜索与抓取、DeepSeek OCR/TTS/ASR 服务、本地编码 Agent CLI、自定义技能与 MCP 功能包、API 网关/MCP 服务端以及外部 API。
- **连接器**（设置 → 连接 → 连接器）：GitHub、邮箱（IMAP/SMTP 及 Gmail、iCloud、QQ、163、126）、X、TikTok、约 40 个 SaaS MCP 服务，以及自定义远程或 stdio MCP 服务器。
- **IM 桥接**（设置 → 连接 → IM）：微信、飞书 / Lark、钉钉、企业微信、QQ、Telegram、Discord、Slack。
- **远程访问**：手机 App、浏览器远程与电脑操作；桌面应用中每个 Bot 有独立浏览器分区与 Cookie 导入。
- **密钥**：`secrets.json` 加密保险库（`scope: []` 的密钥不会进入 Bot shell），支持可选的口令加密，并在日志与模型请求前脱敏。
- **8 种界面语言**、主题、自定义样式、动效设置与响应式布局。

### 内置原生连接器

| 连接器 | 连接方式 / 鉴权 | 能力 |
|---|---|---|
| **GitHub** | OAuth 设备码流程或令牌 | 通过远程 MCP 访问仓库、Issue、Pull Request |
| **邮箱** | IMAP/SMTP 账号、Gmail OAuth、iCloud/QQ/163/126 预设 | 搜索、读取、草稿、确认卡发送、更新 |
| **X** | Grok CLI、App-Only Bearer Token 或 X Platform OAuth 2.0 PKCE | 搜索帖子/用户/线程；OAuth 额外支持时间线、提及、书签、私信、发帖、点赞、转发 |
| **TikTok** | TikTok for Developers API 或 TikTok API for Business | 视频发布/草稿上传、评论、私信（见下文） |

### TikTok 连接器

内置 TikTok 连接器位于 `packages/plugin/ds-bot/src/host/connectors/tiktok/`，在 **设置 → 连接器 → TikTok** 中同时支持两条官方 TikTok API 通道：

| 模式 | API 主机 | 登录方式 | 主要工具 |
|---|---|---|---|
| **TikTok Developer API**（`developer`） | `https://open.tiktokapis.com` | Login Kit 桌面端 PKCE + 本地回环回调（`http://127.0.0.1:56123/callback/`） | `tiktok_get_creator_info`、`tiktok_publish_video`、`tiktok_upload_draft`、`tiktok_post_status`、`tiktok_list_videos`、`tiktok_get_profile` |
| **TikTok API for Business**（`business`） | `https://business-api.tiktok.com/open_api/v1.3` | Accounts API OAuth，使用静态 `https://` 回调地址（粘贴回调 URL） | `tiktok_list_comments`、`tiktok_list_comment_replies`、`tiktok_reply_comment`、`tiktok_create_comment`、`tiktok_list_conversations`、`tiktok_list_messages`、`tiktok_send_message`、`tiktok_list_videos`、`tiktok_get_profile`、`tiktok_publish_video_url`、`tiktok_business_post_status` |

关键行为：

- **Developer 模式**通过 Content Posting API 发布 Bot 工作目录中的本地 MP4/MOV/WebM 视频。上传会按顺序分片流式发送到临时的 `*.tiktokapis.com` 地址（单片最大 64 MB；更大的文件按 20 MB 分片，末片最大 128 MB；文件上限 4 GB），上传请求不携带 access token。
- `tiktok_publish_video` 先查询 creator info，再显示 `show_view` 确认卡。用户必须显式选择隐私级别和互动开关（评论/合拍/拼接默认关闭），之后才会真正上传。
- **Business 模式**在资料和视频列表之外增加评论管理与 Business Messaging，也支持通过已验证 Business 域名上的公开 `https://` 视频 URL 发布（可选）。
- 工具按已授予的 scope 动态挂载，只有所需权限被授权的工具才会出现在 `teamTools`。切换模式会清理另一模式的密钥；断开连接会尽力撤销令牌并删除两套密钥。
- `Read-only` 会隐藏写工具并在执行时拒绝写入；每个 Bot 的 `offFor` 开关可对指定 Bot 隐藏 TikTok 工具。原生工具属于 bridged team tools，本地 Agent Bot 也可使用。
- Developer 模式登录使用本地回环监听；Business 模式无法注册 localhost 回调，因此需要把回调地址粘贴回设置面板。
- 访问令牌与 Client Secret 只保存在 DS Bot 密钥保险库：`CONNECTOR_TIKTOK_DEV_ACCESS_TOKEN`、`_REFRESH_TOKEN`、`_CLIENT_SECRET` 以及 `CONNECTOR_TIKTOK_BIZ_ACCESS_TOKEN`、`_REFRESH_TOKEN`、`_CLIENT_SECRET`。

完整设计与安全约束见 [dsbot/docs/plans/2026-12-19-tiktok-connector.md](dsbot/docs/plans/2026-12-19-tiktok-connector.md)。

## 仓库结构

| 路径 | 说明 |
|---|---|
| `packages/` | DeepSeek Harness 工作区包，按领域分组（`core/`、`agent/`、`api/`、`client/`、`host/`、`llm/`、`shell/`、`session/`、`subagent/`、`workflow/`、`plugin/` 等） |
| `packages/plugin/ds-bot/` | DS Bot DSH 插件：宿主服务（`src/host/`）、浏览器客户端（`src/client/`）、共享代码、deep-view 渲染、技能、测试与构建产物（`client.js`、`link.js`） |
| `packages/plugin/ds-bot/src/host/connectors/tiktok/` | TikTok 连接器 API 客户端（`api.js`）与连接状态机/工具（`index.js`） |
| `dsbot/` | 独立 DS Bot 桌面应用与配套服务：`app/`、`mobile/`、`link/`、`cloud-auth/`、`telemetry/`、`docker/`、`browser-plugins/`、`docs/` |
| `dsbot/docs/plans/` | DS Bot 设计说明，包括 `2026-12-19-tiktok-connector.md` 与 `2026-12-09-x-connector.md` |
| `apps/` | 应用入口：`web/`、`desktop/`、`desktop-host/`、`cli/`、`plugin-market-generator/` |
| `docs/` | 架构、开发、测试、指南与子系统文档 |
| `scripts/` | 构建、门禁、发布、校验与 DS Bot 开发脚本 |
| `benchmarks/`、`snapshots/` | 性能门禁与免密钥录制会话快照 |
| `python/`、`native/` | Python SDK/运行时与原生宿主插件 |
| `vendor/`、`patches/` | 内置 Cordis 包与 pnpm 补丁 |
| `website/` | VitePress 文档站点 |
| `.github/`、`.gitlab-ci.yml` | CI 与仓库自动化 |
| `启动DS-Bot桌面版.bat` | Windows 一键启动脚本，调用 `dsbot/start.ps1` |

## 环境要求

- **Node.js >= 24.9.0**（见 `package.json` 的 engines）
- **pnpm 11.28.5**（`corepack enable` 或 `npm install -g pnpm@11.28.5`）
- **Git**
- 可选：Python（用于 `python/` 测试与 SDK）、Docker（用于 `dsbot/docker`）、ffmpeg（桌面测试台）以及各平台打包工具链（参考 `dsbot/app/` 与 `apps/desktop/` 文档）
- 一个已配置的模型供应商（DeepSeek API Key，或在 设置 → 模型 中配置任意 OpenAI/Anthropic/Gemini 兼容端点）

## 快速开始

### 克隆与构建

```sh
git clone https://github.com/szaash666-lang/outputbot.git
cd outputbot
pnpm install
pnpm run build
```

如果只开发 DS Bot 插件：

```sh
cd packages/plugin/ds-bot
npm install
npm run build
```

### 运行

从源码运行已构建的 Web UI：

```sh
pnpm run start:web          # or: pnpm dsh web
pnpm dsh web --no-open      # do not open the browser
```

Web UI 默认启动在 `http://127.0.0.1:3080`。开发时监听改动并自动重建：

```sh
pnpm run dev:web
```

从源码运行 Desktop 应用：

```sh
pnpm run dev:desktop        # build, then launch the Desktop app
pnpm run start:desktop      # launch the built Desktop artifacts
```

Windows 下双击 `启动DS-Bot桌面版.bat` 会运行 `dsbot/start.ps1`，准备并启动独立 DS Bot 桌面应用。

从源码运行单个无头任务（需要 `DEEPSEEK_API_KEY`）：

```sh
pnpm dsh --profile headless "task"
pnpm run demo:ptc -- "task"
```

`Makefile` 提供了快捷别名：`make help`、`make build`、`make web`、`make desktop`、`make dev-web`、`make dev-desktop`（用 `ARGS='--no-open'` 传递参数）。

### 把 DS Bot 作为 DSH 插件使用

安装 DSH 并配置至少一个模型后：

```sh
npx @deepseek-ai/dsh@0.2.2-rc.5 plugin --profile web add ds-bot
npx @deepseek-ai/dsh@0.2.2-rc.5 web
```

也可以在 profile 的 `package.json` 中链接本地仓库：

```json
{
  "dependencies": {
    "ds-bot": "link:/path/to/outputbot/packages/plugin/ds-bot"
  },
  "dsh": {
    "profile": {
      "bundles": ["@deepseek-ai/dsh-base", "@deepseek-ai/dsh-web-app", "ds-bot"]
    }
  }
}
```

独立桌面应用（`dsbot/app`）内置固定版本的 DSH，因此不单独安装 DSH 也能运行 DS Bot。桌面端、Docker、移动端与中继部署说明见 [dsbot/README.zh.md](dsbot/README.zh.md)。

### 配置模型

在 Web UI 或桌面应用中打开 **设置 → 模型 → 供应商** 添加供应商与密钥。无头运行可在根目录 `.env` 中配置（不要提交到仓库）：

```sh
DEEPSEEK_API_KEY=...
# DEEPSEEK_BASE_URL=...   # optional
```

## 配置

### 环境变量

| 变量 | 用途 |
|---|---|
| `DEEPSEEK_API_KEY` | 无头运行与真实 API 测试使用的 DeepSeek API Key |
| `DEEPSEEK_BASE_URL` | 可选的 DeepSeek API 基础地址 |
| `DSH_HOME` | 覆盖 DSH 数据目录（默认 `~/.dsh`）；DS Bot 数据默认位于 `$DSH_HOME/bot` |
| `DS_BOT_WORKSPACE` | 未设置 `config.workspace` 时的默认团队工作区 |
| `DS_BOT_SECRETS_PASSPHRASE` / `DS_BOT_SECRETS_PASSPHRASE_FILE` | 启动时解锁加密的密钥存储 |
| `DS_BOT_GITHUB_OAUTH_CLIENT_ID` | 覆盖 GitHub OAuth 客户端 ID |
| `DS_BOT_GOOGLE_OAUTH_CLIENT_ID` / `DS_BOT_GOOGLE_OAUTH_CLIENT_SECRET` | Gmail Google 登录客户端 |
| `DS_BOT_TIKTOK_OAUTH_CALLBACK_PORT` | Developer 模式本地回环回调端口（默认 `56123`） |
| `DS_BOT_TIKTOK_DEV_CLIENT_KEY` / `DS_BOT_TIKTOK_BIZ_CLIENT_ID` | 未在设置页填写时使用的 TikTok 应用标识回退值 |

切勿提交任何凭据。`.env`、密钥与本地数据目录均已被 Git 忽略。

### DS Bot 插件配置

配置写在 profile 的 `cordis.patch.yml` 的 `bot` 条目下，全部可选：

```yaml
- id: bot
  name: ds-bot
  config:
    workspace: /path/to/workspace        # where the Bots work; default <home>/workspace
    home: /path/to/bot-data              # where the team is saved; default $DSH_HOME/bot
    checkRatio: 0.8                      # share of the model's usable window where the steward decides
    browser: true                        # force the Bot browser on or off (default on for Desktop)
    memory: true                         # false turns memory off
    memoryReview: true                   # false leaves memory to explicit bot_remember calls
    diagnosticsFile: false               # keep diagnostics in memory only
    updateCheck: true                    # check for DS Bot updates when a window opens
    github: false                        # hide the GitHub connector
    tiktok:                              # advanced/test overrides for the TikTok connector
      oauthCallbackPort: 56123
      devApiBase: https://open.tiktokapis.com
      bizApiBase: https://business-api.tiktok.com/open_api/v1.3
      maxConcurrent: 3
```

`cordis.yml` 仅在插件 `config` 与条目 `disabled` 下允许 `!!js`；其余元数据保持字面量。参见 [docs/cordis-primer.zh.md](docs/cordis-primer.zh.md)。

### 数据、密钥与备份

DS Bot 数据保存在 `config.home`（默认 `$DSH_HOME/bot`，通常为 `~/.dsh/bot`）：

- `state.json` —— 团队、Bot、群聊、偏好与待处理卡片
- `secrets.json` —— 保存的密钥与连接器凭据（文件权限 600；Windows 依赖用户目录保护），可选口令加密
- `ledger/`、`memory/`、`avatars/`、`workspace/`、`chat-index.sqlite`、`usage.sqlite`、`logs/` —— 详见 [packages/plugin/ds-bot/README.md](packages/plugin/ds-bot/README.md#data-and-backups)
- 连接器令牌只存在于密钥保险库（`scope: []`），绝不写入 `state.json`。

备份或恢复前先退出 DSH/DS Bot，再复制整个数据目录（`~/.dsh/` 以及自定义的 `home`/`workspace`）。详见 [数据与备份](packages/plugin/ds-bot/README.md#data-and-backups)。

## TikTok 连接器设置

### Developer 模式：发布本地视频

1. 在 [developers.tiktok.com](https://developers.tiktok.com) 创建应用，添加 **Login Kit**（Desktop）与 **Content Posting API**（开启 Direct Post）。
2. 注册桌面回调地址规则 `http://127.0.0.1:*/callback/`，申请 `user.info.basic`、`video.publish`、`video.upload`、`video.list` 权限。
3. 在 DS Bot 打开 **设置 → 连接器 → TikTok**，选择 **TikTok Developer API**，填写 Client Key 与 Client Secret，点击 **Sign in with TikTok**。默认显示的回调地址是 `http://127.0.0.1:56123/callback/`。
4. 在浏览器中完成授权并返回 DS Bot；面板应显示已连接账号与工具数量。

注意事项与限制：

- 未通过审核的应用只能以 `SELF_ONLY` / 私有账号发布，24 小时内最多 5 个活跃用户；公开可见发布需要通过 TikTok 的 Content Posting API 审核。
- 其他 TikTok 限制：每个账号约 15 条/天、发布状态每用户令牌 6 次/分钟、单个视频最大 4 GB、格式 MP4/MOV/WebM、编码 H.264/H.265/VP8/VP9、23–60 FPS、360–4096 像素、最长 10 分钟（账号本身限制可能更低）。
- `tiktok_publish_video` 总是先显示确认卡；`tiktok_upload_draft` 将视频作为草稿发送到 TikTok 收件箱。

### Business 模式：评论与私信

1. 在 [business-api.tiktok.com/portal](https://business-api.tiktok.com/portal) 创建应用并开通 TikTok Accounts 权限，登记一个以 `/` 结尾的静态 `https://` 重定向地址（不能带查询参数、片段或端口）。
2. 申请 `user.info.basic`、`video.list`、`video.publish`、`comment.list`、`comment.list.manage`、`message.list.read`、`message.list.send` 等权限。
3. 在 **设置 → 连接器 → TikTok** 选择 **TikTok Business API**，填写 App ID、Client Secret 与已登记的重定向 URI，点击 **Sign in with TikTok**。
4. 在浏览器中授权后，复制完整回调地址，粘贴到 DS Bot 的“粘贴你跳转到的地址”输入框并完成登录。

Business 模式注意事项与限制：

- 访问令牌有效期 24 小时，刷新令牌 1 年。新的 access token 会使旧 token 失效，因此刷新是单飞的，并发调用会复用已轮换的新 token。
- API 响应始终返回 HTTP 200；DS Bot 以 `code === 0` 作为成功信号，并把 `40105`（Business Messaging 不适用）等错误映射为可操作的提示。
- 评论：列表每页最多 30 条评论，支持内联回复、新建评论与回复（文本最长 1200 字符）；新回复可能需要几秒钟才会出现在列表中。
- 私信：会话只覆盖最近 90 天（最多 100 个）；消息列表只返回最近 20 条。不能主动发起会话，只能在用户最近一次来信后的 48 小时内回复，最多 10 条。Business Messaging 要求 TikTok Business 账号且注册地不在 EEA、瑞士或英国，并且应用通过 TikTok 的 Data Security and Privacy 审核。
- DS Bot 不开放公网 webhook；收到的消息通过工具读取，可由定时任务轮询。
- `tiktok_publish_video_url` 接收 Business 应用已验证域名上的公开 `https://` 视频地址，发布前显示确认卡。

### 权限与安全限制

- **Read-only**（`connector-set` `{ id: 'tiktok', readOnly: true }`）会隐藏所有写工具，并在执行时拒绝写入。
- **每个 Bot 的关闭开关**（`offFor`）可对指定 Bot 隐藏全部 `tiktok_*` 工具。
- 在 Developer 与 Business 之间切换会清理上一模式的凭据；断开连接会清理两套凭据并尽力撤销令牌。
- 连接器工具属于 bridged team tools（`tiktok_*`），模型 Bot 与本地 Agent Bot 都可使用。

## 开发

### 常用根命令

| 命令 | 作用 |
|---|---|
| `pnpm install` | 安装工作区依赖（pnpm workspaces，Node >= 24.9） |
| `pnpm run build` | 完整构建（`build:artifacts` + `build:check`） |
| `pnpm run build:artifacts` | 编译 TypeScript 并打包运行时与 Web 产物 |
| `pnpm run build:check` | 针对构建产物类型检查聚合测试与脚本 |
| `pnpm run clean` | 清理构建产物与安全残留 |
| `pnpm run typecheck` | 仓库类型检查 |
| `pnpm run lint` | oxlint |
| `pnpm run duplication` | 跨文件 TypeScript 克隆检测 |
| `pnpm run test` | 单元测试（先构建原生插件） |
| `pnpm run test:coverage` | CI 覆盖率门禁（`packages/*/*/src` 每文件 100%） |
| `pnpm run test:e2e` | 真实 API 端到端测试（无 `DEEPSEEK_API_KEY` 时自动跳过） |
| `pnpm run test:snapshot` | 免密钥录制会话快照回放 |
| `pnpm run test:expected` | 属主本地进程期望输出测试 |
| `pnpm run test:web` | 针对构建产物的 Web 快照测试 |
| `pnpm run test:gui` | 客户端/宿主 GUI 测试 |
| `pnpm run hygiene` | publint 与工作区/包/依赖检查 |
| `pnpm run doc-sync` / `pnpm run test:docs` | 文档门禁与快速检查 |
| `pnpm run website:build` | VitePress 文档构建（含死链检查） |
| `pnpm run dsbot:build` / `pnpm run dsbot:test` | DS Bot 插件辅助构建/测试脚本 |

完整命令与测试策略见 [docs/development.zh.md](docs/development.zh.md) 与 [docs/testing.zh.md](docs/testing.zh.md)。

### DS Bot 插件检查

在 `packages/plugin/ds-bot/` 目录下运行：

```sh
npm ci                     # plugin dependencies
npm run build              # src/client -> client.js (and link.js)
npm test                   # unit tests; also fail if client.js is stale
node scripts/build-client.mjs --check
npm run lint
```

单独运行 TikTok 连接器测试：

```sh
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/connectors-tiktok.test.js
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/connectors-page.test.js
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/i18n.test.js
```

DS Bot 测试环境需要固定版本的 `@deepseek-ai/*` 包（`npm run harness` 会依据 `dev/harness/package-lock.json` 从 `dev/harness/` 安装），或通过 `DSH_HARNESS` 指向一个 DeepSeek Harness 检出目录。

其他 DS Bot 测试：

- 冒烟与浏览器测试：见 `packages/plugin/ds-bot/README.md#development` 与 `dsbot/README.zh.md`。
- 桌面应用测试：`cd dsbot/app && npm test`。

### 仓库约定

- 修改 `packages/` 前，请阅读仓库级规则 [AGENTS.md](AGENTS.md) 与包级规则 [packages/AGENTS.md](packages/AGENTS.md)。
- 架构文档：[docs/architecture.zh.md](docs/architecture.zh.md)；测试策略：[docs/testing.zh.md](docs/testing.zh.md)；贡献流程：[CONTRIBUTING.zh.md](CONTRIBUTING.zh.md)。
- 公共 API 尚属预稳定阶段，变更时需要同步所有调用方；推送前按改动范围运行针对性测试。

## 安全与隐私

- 切勿提交凭据、密钥、令牌、Cookie 或 `DSH_HOME` 内容。本地使用 `.env` 或 DS Bot 的密钥页面。
- 连接器凭据以 `scope: []` 写入密钥保险库，Bot 无法通过 shell 读取；在日志与模型请求前会做脱敏。
- 可选的密钥静态加密使用口令派生密钥（scrypt + AES-256-GCM）；无人值守启动可用 `DS_BOT_SECRETS_PASSPHRASE_FILE` 解锁。
- 运行项目前请阅读 [SAFETY.zh.md](SAFETY.zh.md)，DS Bot 安全模型见 [dsbot/SECURITY_MODEL.md](dsbot/SECURITY_MODEL.md)，修改包时参考 [docs/defensive-patterns/README.zh.md](docs/defensive-patterns/README.zh.md)。
- TikTok 与 X 连接器请求固定到官方域名、拒绝重定向、限制响应大小并对错误消息脱敏。

## 常见问题

- **Node 或 pnpm 版本不对**：使用 Node >= 24.9 与 pnpm 11.28.5，然后重新执行 `pnpm install`。
- **构建或产物过期**：运行 `pnpm run clean && pnpm install && pnpm run build`；如果 DSH 升级后遗留版本固定问题，参考 `packages/plugin/ds-bot/README.md` 与 `dsbot/docs/known-issues.md` 中的恢复指引。
- **Windows 测试出现 symlink `EPERM`**：部分测试需要创建符号链接，需要开启开发者模式或使用管理员权限；这是环境问题，不是产品代码失败。
- **TikTok Developer 回调失败**：确认应用已注册 `http://127.0.0.1:*/callback/`，且端口与 `oauthCallbackPort` 一致（默认 56123）；请从设置页重新发起登录，以便本地回调服务器处于监听状态。
- **TikTok Business 状态不匹配或登录过期**：从设置页重新发起登录，并粘贴完整的新回调地址；授权码一次性且有效期很短。
- **TikTok Business Messaging 返回 40105**：账号或应用不符合条件（TikTok Business 账号且不在 EEA/瑞士/英国、通过 Data Security and Privacy 审核、具备 Advanced Access 或 Verified Business Account）。
- **视频只能私密发布**：TikTok 应用未通过 Content Posting API 审核，或选择了 `SELF_ONLY`；未过审应用只能 `SELF_ONLY` 且账号需为私有。
- **端口被占用**：Web 端口用 `--port` 修改；TikTok 回调用 `DS_BOT_TIKTOK_OAUTH_CALLBACK_PORT` 修改；连接器网关回环端口在 profile 的连接器配置中调整。
- **真实 API 测试被跳过**：在 `.env` 中设置 `DEEPSEEK_API_KEY`（以及可选的 `DEEPSEEK_BASE_URL`）。

## 文档

- [DeepSeek Harness 开发指南](docs/development.zh.md)
- [DeepSeek Harness 架构](docs/architecture.zh.md)
- [测试策略](docs/testing.zh.md)
- [Web UI 指南](docs/user/guide/index.zh.md)
- [DS Bot 插件说明](packages/plugin/ds-bot/README.md)
- [DS Bot 桌面端与配套应用说明](dsbot/README.zh.md)
- [TikTok 连接器设计说明](dsbot/docs/plans/2026-12-19-tiktok-connector.md)
- [X 连接器设计说明](dsbot/docs/plans/2026-12-09-x-connector.md)
- [插件与扩展开发参考](dsbot/docs/plugin-development.md)
- [DS Bot 插件开发技能](packages/plugin/ds-bot/src/host/skills/ds-bot-plugin-dev/SKILL.md)

## 许可证与致谢

- DeepSeek Harness（根工作区）采用 **MIT** 许可证；见 [LICENSE](LICENSE) 与 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
- DS Bot 插件（`packages/plugin/ds-bot/`）及 DS Bot 桌面/配套应用（`dsbot/`）采用 **Apache-2.0** 许可证；见 [packages/plugin/ds-bot/LICENSE](packages/plugin/ds-bot/LICENSE)、[dsbot/LICENSE](dsbot/LICENSE) 与 [dsbot/NOTICE](dsbot/NOTICE)。
- `packages/plugin/ds-bot/src/client/connector-marks.js` 中的连接器图标来自 Simple Icons（CC0 1.0）及其他来源，归属说明见 [dsbot/NOTICE](dsbot/NOTICE)。
- 本工作区基于 [DeepSeek AI](https://deepseek.com) 的 DeepSeek Harness 与 Fei2411 及贡献者的 DS Bot 构建；TikTok 连接器与集成改动属于本仓库的一部分。

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```
