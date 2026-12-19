# outputbot

English | [中文](README.zh.md)

**DS Bot on DeepSeek Harness — desktop app, DSH plugin, and built-in official API connectors (X, TikTok, and more).**

[![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-0.2.2--rc.5-4D6BFE)](https://github.com/deepseek-ai/deepseek-harness)
[![DS Bot](https://img.shields.io/badge/DS%20Bot-0.4.13-blue)](dsbot/README.md)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D24.9-339933)](package.json)
[![License](https://img.shields.io/badge/License-MIT%20%2F%20Apache--2.0-green)](LICENSE)

This repository is a combined workspace built on [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (`dsh`) and [DS Bot](https://github.com/Fei-Craft/DS-Bot), with additional integration work that includes a complete built-in TikTok official API connector.

- **DeepSeek Harness** is an open-source agent harness built on an everything-is-a-plugin architecture and powered by [Cordis](https://github.com/cordiverse/cordis).
- **DS Bot** turns DSH into a team of long-lived Bots that work in their own chats and group chats, keep memory, use tools, and connect to outside services.
- **This repository** packages the DSH monorepo, the DS Bot plugin (`packages/plugin/ds-bot/`), the DS Bot desktop app and companion apps (`dsbot/`), and native connectors such as X and TikTok.

## Features

### DeepSeek Harness

- Plugin-first architecture: sessions, agent loop, tools, model providers, sandbox, workspaces, LSP, MCP, skills, subagents, workflows, background jobs, schedules, prompt presets, and more.
- Multiple runtime surfaces: Web UI, Desktop app, CLI, Python SDK, and TypeScript SDK.
- Strict development gates: TypeScript strict mode, oxlint, 100% per-file coverage gate, snapshot tests, documentation checks, and package hygiene checks.

### DS Bot

- **Long-lived Bots** with their own profile (name, role, instructions, model, thinking level, working folder, permissions, character) and continuous conversations with automatic compaction and searchable history.
- **Team work**: Main Bots, Bot-to-Bot delegation, group chats with goals and shared tasks, roles and permissions, per-Bot models and presets.
- **Memory**: per-Bot, per-group, and shared team memory, with review, summaries, history, and archive.
- **Tools and capabilities**: Bot browser, computer use, web search and fetch, DeepSeek OCR/TTS/ASR services, local coding-agent CLIs, custom skills and MCP feature packs, API gateway/MCP server, and an external API.
- **Connectors** (Settings → Connectors, under **Connect**): GitHub, Mailbox (IMAP/SMTP plus Gmail, iCloud, QQ, 163, 126), X, TikTok, about 40 SaaS MCP services, and custom remote or stdio MCP servers.
- **IM bridges** (Settings → Connect → IM): WeChat, Feishu / Lark, DingTalk, WeCom, QQ, Telegram, Discord, Slack.
- **Remote access**: phone app, browser remote, and computer use; every Bot gets its own browser partition and cookie import in the desktop app.
- **Secrets**: encrypted vault in `secrets.json` (`scope: []` secrets never reach a Bot's shell), optional passphrase encryption, masking before logs and model requests.
- **8 UI languages**, themes, custom styles, motion settings, and responsive layout.

### Built-in native connectors

| Connector | Mode / auth | Capabilities |
|---|---|---|
| **GitHub** | OAuth device flow or token | Repositories, issues, pull requests via remote MCP |
| **Mailbox** | IMAP/SMTP account, Gmail OAuth, iCloud/QQ/163/126 presets | Search, read, draft, send with confirmation card, update |
| **X** | Grok CLI, App-Only Bearer Token, or X Platform OAuth 2.0 PKCE | Search posts/users/threads; OAuth adds timeline, mentions, bookmarks, DMs, posting, likes, reposts |
| **TikTok** | TikTok for Developers API or TikTok API for Business | Video publish/draft upload, comments, direct messages (details below) |

### TikTok connector

The built-in TikTok connector lives in `packages/plugin/ds-bot/src/host/connectors/tiktok/` and supports both official TikTok API surfaces in **Settings → Connectors → TikTok**:

| Mode | API host | Sign-in | Main tools |
|---|---|---|---|
| **TikTok Developer API** (`developer`) | `https://open.tiktokapis.com` | Login Kit desktop PKCE + local loopback callback (`http://127.0.0.1:56123/callback/`) | `tiktok_get_creator_info`, `tiktok_publish_video`, `tiktok_upload_draft`, `tiktok_post_status`, `tiktok_list_videos`, `tiktok_get_profile` |
| **TikTok API for Business** (`business`) | `https://business-api.tiktok.com/open_api/v1.3` | Accounts API OAuth with static `https://` redirect (paste callback URL) | `tiktok_list_comments`, `tiktok_list_comment_replies`, `tiktok_reply_comment`, `tiktok_create_comment`, `tiktok_list_conversations`, `tiktok_list_messages`, `tiktok_send_message`, `tiktok_list_videos`, `tiktok_get_profile`, `tiktok_publish_video_url`, `tiktok_business_post_status` |

Key behaviors:

- **Developer mode** publishes local MP4/MOV/WebM files from the Bot working folder through the Content Posting API. Uploads are streamed in sequential chunks (single chunk up to 64 MB; larger files split into 20 MB chunks with the final chunk up to 128 MB; 4 GB maximum) to a temporary `*.tiktokapis.com` URL without the access token.
- `tiktok_publish_video` first queries creator info and shows a `show_view` confirmation card. The user must explicitly choose the privacy level and interaction toggles (comments/duet/stitch default off) before anything is uploaded.
- **Business mode** adds comment management and Business Messaging on top of profile and video listing. It also optionally supports publishing a public `https://` video URL from a verified Business domain.
- Tool mounting is scope-gated. Only tools whose required scopes were granted appear in `teamTools`. Switching mode clears the other mode's secrets; disconnecting revokes tokens best-effort and removes both sets of secrets.
- `Read-only` hides write tools and refuses writes at execution. Per-Bot switches (`offFor`) hide TikTok tools from selected Bots. Native tools are bridged, so local-agent Bots see them as well.
- TikTok sign-in in Developer mode uses a loopback listener; Business mode cannot register a localhost redirect, so the callback URL is pasted into the Settings panel.
- Access tokens and client secrets stay in DS Bot's secrets vault: `CONNECTOR_TIKTOK_DEV_ACCESS_TOKEN`, `_REFRESH_TOKEN`, `_CLIENT_SECRET` and `CONNECTOR_TIKTOK_BIZ_ACCESS_TOKEN`, `_REFRESH_TOKEN`, `_CLIENT_SECRET`.

See [dsbot/docs/plans/2026-12-19-tiktok-connector.md](dsbot/docs/plans/2026-12-19-tiktok-connector.md) for the full design and security contract.

## Repository layout

| Path | Description |
|---|---|
| `packages/` | DeepSeek Harness workspace packages grouped by domain (`core/`, `agent/`, `api/`, `client/`, `host/`, `llm/`, `shell/`, `session/`, `subagent/`, `workflow/`, `plugin/`, ...) |
| `packages/plugin/ds-bot/` | DS Bot DSH plugin: host server (`src/host/`), browser client (`src/client/`), shared code, deep-view renderer, skills, tests, built bundles (`client.js`, `link.js`) |
| `packages/plugin/ds-bot/src/host/connectors/tiktok/` | TikTok connector API client (`api.js`) and connector state machine/tools (`index.js`) |
| `dsbot/` | Standalone DS Bot desktop app and companion services: `app/`, `mobile/`, `link/`, `cloud-auth/`, `telemetry/`, `docker/`, `browser-plugins/`, `docs/` |
| `dsbot/docs/plans/` | DS Bot design notes, including `2026-12-19-tiktok-connector.md` and `2026-12-09-x-connector.md` |
| `apps/` | Application entry points: `web/`, `desktop/`, `desktop-host/`, `cli/`, `plugin-market-generator/` |
| `docs/` | Architecture, development, testing, guides, and subsystem documentation |
| `scripts/` | Build, gate, release, verification, and DS Bot development scripts |
| `benchmarks/`, `snapshots/` | Performance gates and keyless recorded-session snapshot fixtures |
| `python/`, `native/` | Python SDK/runtime and native host addon |
| `vendor/`, `patches/` | Vendored Cordis packages and pnpm patches |
| `website/` | VitePress documentation site |
| `.github/`, `.gitlab-ci.yml` | CI and repository automation |
| `启动DS-Bot桌面版.bat` | Windows one-click launcher that runs `dsbot/start.ps1` |

## Requirements

- **Node.js >= 24.9.0** (see `package.json` engines)
- **pnpm 11.28.5** (`corepack enable` or `npm install -g pnpm@11.28.5`)
- **Git**
- Optional: Python (for `python/` tests and SDK), Docker (for `dsbot/docker`), ffmpeg (desktop test bench), and platform packaging toolchains (see `dsbot/app/` and `apps/desktop/` docs)
- A configured model provider (DeepSeek API key or any OpenAI/Anthropic/Gemini-compatible endpoint through Settings → Models)

## Getting started

### Clone and build

```sh
git clone https://github.com/szaash666-lang/outputbot.git
cd outputbot
pnpm install
pnpm run build
```

If you only work on the DS Bot plugin:

```sh
cd packages/plugin/ds-bot
npm install
npm run build
```

### Run

Run the built Web UI from source:

```sh
pnpm run start:web          # or: pnpm dsh web
pnpm dsh web --no-open      # do not open the browser
```

The Web UI starts at `http://127.0.0.1:3080` by default. For a rebuild-on-edit development loop:

```sh
pnpm run dev:web
```

Run the Desktop app from source:

```sh
pnpm run dev:desktop        # build, then launch the Desktop app
pnpm run start:desktop      # launch the built Desktop artifacts
```

On Windows, `启动DS-Bot桌面版.bat` runs `dsbot/start.ps1`, which prepares and launches the standalone DS Bot desktop app.

Run one headless task from source (needs `DEEPSEEK_API_KEY`):

```sh
pnpm dsh --profile headless "task"
pnpm run demo:ptc -- "task"
```

`Makefile` exposes short aliases: `make help`, `make build`, `make web`, `make desktop`, `make dev-web`, `make dev-desktop` (forward flags with `ARGS='--no-open'`).

### Use DS Bot as a DSH plugin

After installing DSH and configuring at least one model:

```sh
npx @deepseek-ai/dsh@0.2.2-rc.5 plugin --profile web add ds-bot
npx @deepseek-ai/dsh@0.2.2-rc.5 web
```

Or link a local checkout in the profile `package.json`:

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

The standalone desktop app (`dsbot/app`) bundles a pinned DSH, so you can also run DS Bot without installing DSH separately. See [dsbot/README.md](dsbot/README.md) for desktop, Docker, mobile, and relay deployment instructions.

### Configure a model

Open **Settings → Models → Providers** in the Web UI or Desktop app and add a provider and key. For headless runs, put credentials in the root `.env` (never commit it):

```sh
DEEPSEEK_API_KEY=...
# DEEPSEEK_BASE_URL=...   # optional
```

## Configuration

### Environment variables

| Variable | Purpose |
|---|---|
| `DEEPSEEK_API_KEY` | DeepSeek API key for headless runs and real-API tests |
| `DEEPSEEK_BASE_URL` | Optional custom DeepSeek API base URL |
| `DSH_HOME` | Overrides the DSH data directory (default `~/.dsh`); DS Bot data lives under `$DSH_HOME/bot` unless configured otherwise |
| `DS_BOT_WORKSPACE` | Default team workspace when `config.workspace` is unset |
| `DS_BOT_SECRETS_PASSPHRASE` / `DS_BOT_SECRETS_PASSPHRASE_FILE` | Unlock encrypted secrets at startup |
| `DS_BOT_GITHUB_OAUTH_CLIENT_ID` | Overrides the GitHub OAuth client id |
| `DS_BOT_GOOGLE_OAUTH_CLIENT_ID` / `DS_BOT_GOOGLE_OAUTH_CLIENT_SECRET` | Gmail Google sign-in client |
| `DS_BOT_TIKTOK_OAUTH_CALLBACK_PORT` | Developer-mode loopback callback port (default `56123`) |
| `DS_BOT_TIKTOK_DEV_CLIENT_KEY` / `DS_BOT_TIKTOK_BIZ_CLIENT_ID` | Fallback TikTok app identifiers when not entered in Settings |

Never commit credentials. `.env`, keys, and local data directories are ignored by Git.

### DS Bot plugin configuration

Options go in the profile's `cordis.patch.yml` under the `bot` entry; all are optional:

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

`cordis.yml` allows `!!js` under plugin `config` and entry `disabled`; all other metadata stays literal. See [docs/cordis-primer.md](docs/cordis-primer.md).

### Data, secrets, and backups

DS Bot stores data in `config.home` (default `$DSH_HOME/bot`, normally `~/.dsh/bot`):

- `state.json` — the team, Bots, groups, preferences, pending cards
- `secrets.json` — saved secrets and connector credentials (file mode 600; Windows relies on your user folder), optionally encrypted at rest
- `ledger/`, `memory/`, `avatars/`, `workspace/`, `chat-index.sqlite`, `usage.sqlite`, `logs/` — see [packages/plugin/ds-bot/README.md](packages/plugin/ds-bot/README.md#data-and-backups)
- Connector tokens live only in the secrets vault (`scope: []`), never in `state.json`.

Back up and restore by quitting DSH/DS Bot first and copying the whole data directory (`~/.dsh/` plus any custom `home`/`workspace`). See [Data and backups](packages/plugin/ds-bot/README.md#data-and-backups) for details.

## TikTok connector setup

### Developer mode: publishing local videos

1. Create an app at [developers.tiktok.com](https://developers.tiktok.com) and add **Login Kit** (Desktop) and **Content Posting API** (turn on Direct Post).
2. Register the desktop redirect URI pattern `http://127.0.0.1:*/callback/` and request the scopes `user.info.basic`, `video.publish`, `video.upload`, `video.list`.
3. In DS Bot, open **Settings → Connectors → TikTok**, choose **TikTok Developer API**, enter the Client Key and Client Secret, and click **Sign in with TikTok**. The default callback shown is `http://127.0.0.1:56123/callback/`.
4. Complete authorization in the browser and return to DS Bot. The panel should show the connected account and tool count.

Notes and limits:

- Unaudited apps can only publish to `SELF_ONLY` / private accounts, with a cap of 5 active users per 24 hours. Public visibility requires TikTok's Content Posting API audit.
- Other TikTok limits apply: about 15 posts per account per day, 6 publish-status requests per minute, maximum 4 GB per video, MP4/MOV/WebM, H.264/H.265/VP8/VP9, 23–60 FPS, 360–4096 px, up to 10 minutes (account limits may be lower).
- `tiktok_publish_video` always shows a confirmation card first; `tiktok_upload_draft` sends the video to the TikTok inbox as a draft.

### Business mode: comments and direct messages

1. Create an app at [business-api.tiktok.com/portal](https://business-api.tiktok.com/portal) with TikTok Accounts permissions and register a static `https://` redirect URI that ends with `/` (no query, fragment, or port).
2. Request scopes such as `user.info.basic`, `video.list`, `video.publish`, `comment.list`, `comment.list.manage`, `message.list.read`, `message.list.send`.
3. In **Settings → Connectors → TikTok**, choose **TikTok Business API**, fill in the App ID, Client Secret, and registered Redirect URI, then click **Sign in with TikTok**.
4. After authorizing in the browser, copy the full callback address and paste it into DS Bot's "Paste the address you land on" field, then finish sign-in.

Business mode notes and limits:

- Access tokens last 24 hours and refresh tokens one year. A new access token invalidates the previous one, so token refreshes are single-flight and concurrent calls reuse a rotated token.
- API responses always use HTTP 200; DS Bot treats `code === 0` as success and maps errors such as `40105` (Business Messaging not eligible) to actionable messages.
- Comments: listing supports up to 30 comments per page, inline replies, comment creation and reply creation (threshold text up to 1200 characters). New replies may take a few seconds to appear.
- Direct messages: conversations cover the last 90 days (max 100); message listing returns only the 20 most recent messages. You cannot start a conversation; you can only reply within 48 hours after the user last messaged the account, up to 10 messages. Business Messaging requires a TikTok Business account outside the EEA, Switzerland, and the UK, plus TikTok's Data Security and Privacy review.
- DS Bot opens no public webhook; incoming messages are read through tools and can be polled by scheduled tasks.
- `tiktok_publish_video_url` accepts a public `https://` video URL on a domain verified in the Business app and shows a confirmation card before publishing.

### Permissions

- **Read-only** (`connector-set` `{ id: 'tiktok', readOnly: true }`) hides all write tools and rejects writes at execution.
- **Per-Bot off** (`offFor`) hides all `tiktok_*` tools from selected Bots.
- Switching between Developer and Business clears the previous mode's credentials; disconnecting clears both and revokes tokens best-effort.
- Connector tools are bridged team tools (`tiktok_*`), usable by model Bots and local-agent Bots.

## Development

### Common root commands

| Command | What it does |
|---|---|
| `pnpm install` | Install workspace dependencies (pnpm workspaces, Node >= 24.9) |
| `pnpm run build` | Complete build (`build:artifacts` + `build:check`) |
| `pnpm run build:artifacts` | Compile TypeScript and bundle runtime/Web artifacts |
| `pnpm run build:check` | Typecheck aggregate tests/scripts against built artifacts |
| `pnpm run clean` | Remove build outputs and safe residue |
| `pnpm run typecheck` | Repository typecheck |
| `pnpm run lint` | oxlint |
| `pnpm run duplication` | Cross-file TypeScript clone detection |
| `pnpm run test` | Unit tests (builds native addon first) |
| `pnpm run test:coverage` | CI coverage gate (per-file 100% on `packages/*/*/src`) |
| `pnpm run test:e2e` | Real-API end-to-end tests (self-skip without `DEEPSEEK_API_KEY`) |
| `pnpm run test:snapshot` | Keyless recorded-session snapshot replay |
| `pnpm run test:expected` | Owner-local process expectations |
| `pnpm run test:web` | Web snapshot tests against built artifacts |
| `pnpm run test:gui` | Client/host GUI tests |
| `pnpm run hygiene` | publint, workspace/package/dependency checks |
| `pnpm run doc-sync` / `pnpm run test:docs` | Documentation gates and quick checks |
| `pnpm run website:build` | VitePress docs build (also dead-link check) |
| `pnpm run dsbot:build` / `pnpm run dsbot:test` | DS Bot plugin helper build/test scripts |

See [docs/development.md](docs/development.md) and [docs/testing.md](docs/testing.md) for the full command and policy reference.

### DS Bot plugin checks

Run these from `packages/plugin/ds-bot/`:

```sh
npm ci                     # plugin dependencies
npm run build              # src/client -> client.js (and link.js)
npm test                   # unit tests; also fail if client.js is stale
node scripts/build-client.mjs --check
npm run lint
```

Targeted TikTok connector tests:

```sh
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/connectors-tiktok.test.js
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/connectors-page.test.js
node --import ./test/harness-resolve.mjs --test --test-timeout=120000 --test-force-exit test/i18n.test.js
```

The DS Bot test harness needs the pinned `@deepseek-ai/*` packages (`npm run harness` installs them from `dev/harness/package-lock.json`) or `DSH_HARNESS` pointing at a DeepSeek Harness checkout.

Other DS Bot surfaces:

- Smoke and browser tests: see `packages/plugin/ds-bot/README.md#development` and `dsbot/README.md`.
- Desktop app tests: `cd dsbot/app && npm test`.

### Repository conventions

- Read [AGENTS.md](AGENTS.md) for repository-wide rules and [packages/AGENTS.md](packages/AGENTS.md) for package rules before changing `packages/`.
- Architecture: [docs/architecture.md](docs/architecture.md). Testing policy: [docs/testing.md](docs/testing.md). Contribution workflow: [CONTRIBUTING.md](CONTRIBUTING.md).
- Public APIs are pre-stable; update every consumer. Match evidence to the changed surface and run focused tests before pushing.

## Security and privacy

- Never commit credentials, keys, tokens, cookies, or `DSH_HOME` contents. Use `.env` locally or DS Bot's Secrets page.
- Connector credentials are written to the secrets vault with `scope: []` so Bots cannot read them through shells; values are masked before logs and model requests.
- Optional secrets encryption at rest uses a passphrase-derived key (scrypt + AES-256-GCM); unattended starts unlock with `DS_BOT_SECRETS_PASSPHRASE_FILE`.
- Review [SAFETY.md](SAFETY.md) before running the project, [dsbot/SECURITY_MODEL.md](dsbot/SECURITY_MODEL.md) for DS Bot's security model, and [docs/defensive-patterns/README.md](docs/defensive-patterns/README.md) when changing packages.
- TikTok and X connector requests are pinned to official hosts, refuse redirects, bound response sizes, and sanitize error messages.

## Troubleshooting

- **Wrong Node or pnpm version**: use Node >= 24.9 and pnpm 11.28.5, then rerun `pnpm install`.
- **Stale build or artifacts**: run `pnpm run clean && pnpm install && pnpm run build`; if a DSH upgrade leaves pins, follow the recovery guidance in [packages/plugin/ds-bot/README.md](packages/plugin/ds-bot/README.md) and `docs/known-issues.md` in `dsbot/`.
- **Windows symlink `EPERM` in tests**: some tests create symlinks and need Developer Mode or elevated privileges; this is an environment issue rather than a product failure.
- **TikTok Developer callback fails**: ensure your app registers `http://127.0.0.1:*/callback/` and the port matches `oauthCallbackPort` (default 56123); finish the sign-in from Settings so the local server is listening.
- **TikTok Business state mismatch or expired login**: start sign-in again from Settings and paste the complete new callback URL; the authorization code is single-use and short-lived.
- **TikTok 40105 from Business Messaging**: the account or app is not eligible (Business account outside EEA/CH/UK, Data Security and Privacy review, Advanced Access/Verified Business Account).
- **Videos only publish privately**: your TikTok app has not passed the Content Posting API audit, or the chosen privacy level is `SELF_ONLY`; unaudited apps are limited to `SELF_ONLY` and private accounts.
- **Port already in use**: change the Web port with `--port`, the TikTok callback with `DS_BOT_TIKTOK_OAUTH_CALLBACK_PORT`, and the connector loopback port with the profile's connector configuration.
- **Tests with real APIs skip**: set `DEEPSEEK_API_KEY` (and optional `DEEPSEEK_BASE_URL`) in `.env`.

## Documentation

- [DeepSeek Harness development guide](docs/development.md)
- [DeepSeek Harness architecture](docs/architecture.md)
- [Testing policy](docs/testing.md)
- [Web UI guide](docs/user/guide/index.md)
- [DS Bot plugin README](packages/plugin/ds-bot/README.md)
- [DS Bot desktop and companion README](dsbot/README.md)
- [TikTok connector design note](dsbot/docs/plans/2026-12-19-tiktok-connector.md)
- [X connector design note](dsbot/docs/plans/2026-12-09-x-connector.md)
- [Plugin and extension development reference](dsbot/docs/plugin-development.md)
- [DS Bot plugin development skill](packages/plugin/ds-bot/src/host/skills/ds-bot-plugin-dev/SKILL.md)

## License and credits

- DeepSeek Harness (root workspace) is licensed under **MIT**; see [LICENSE](LICENSE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- DS Bot plugin (`packages/plugin/ds-bot/`) and the DS Bot desktop/companion apps (`dsbot/`) are licensed under **Apache-2.0**; see [packages/plugin/ds-bot/LICENSE](packages/plugin/ds-bot/LICENSE), [dsbot/LICENSE](dsbot/LICENSE), and [dsbot/NOTICE](dsbot/NOTICE).
- Connector marks in `packages/plugin/ds-bot/src/client/connector-marks.js` draw on Simple Icons (CC0 1.0) and other attributions listed in [dsbot/NOTICE](dsbot/NOTICE).
- This workspace is built on DeepSeek Harness by [DeepSeek AI](https://deepseek.com) and DS Bot by Fei2411 and contributors; the TikTok connector and integration changes are part of this repository.

```bibtex
@misc{deepseek-harness2026,
  title={DeepSeek Harness: Everything is a Plugin},
  author={DeepSeek-AI},
  year={2026},
  publisher={GitHub},
  howpublished={\url{https://github.com/deepseek-ai/deepseek-harness}},
}
```
