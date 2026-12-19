# Built-in TikTok connector (Developer + Business)

Date: 2026-12-19. Code: `packages/plugin/ds-bot/src/host/connectors/tiktok/` (`api.js`, `index.js`), wired through `packages/plugin/ds-bot/src/host/connectors/catalog.js` and `index.js`, surfaced in `packages/plugin/ds-bot/src/client/connectors.js`, `connectors-page.js`, `bot-connectors.js`, and `connector-marks.js`.

## Connection modes

The TikTok connector supports two official TikTok API surfaces in Settings → Connectors → TikTok:

1. **TikTok Developer API (`mode: 'developer'`)**: TikTok for Developers at `https://open.tiktokapis.com`. Login Kit desktop OAuth with PKCE (SHA-256 hex challenge) and a local loopback callback (`http://127.0.0.1:56123/callback/`, or the configured `oauthCallbackPort`). Tools are mounted by granted scopes:
   - `video.publish`: `tiktok_get_creator_info`, `tiktok_publish_video`
   - `video.upload`: `tiktok_upload_draft`
   - `video.publish` or `video.upload`: `tiktok_post_status`
   - `video.list`: `tiktok_list_videos`
   - `user.info.basic`: `tiktok_get_profile`
   - Direct post and draft upload stream a local MP4/MOV/WebM file from the Bot working folder in sequential chunks to TikTok's temporary upload URL (1 chunk up to 64 MB; larger files split into 20 MB chunks with the final chunk up to 128 MB; 4 GB maximum). The upload URL must stay on `*.tiktokapis.com` and never receives the access token.
   - `tiktok_publish_video` first queries creator info and shows a `show_view` confirmation card (caption, privacy level with no usable default, comments/duet/stitch toggles defaulting off, read-only file name). TikTok's Content Sharing Guidelines require the user to choose privacy and interactions manually before content is sent.
2. **TikTok API for Business (`mode: 'business'`)**: TikTok API for Business at `https://business-api.tiktok.com/open_api/v1.3`. The account authorization URL uses a static `https://` redirect URI ending in `/` with no port, so the connection flow opens the authorization page and accepts the pasted callback URL or authorization code (state-checked). Access tokens last 24 hours and refresh tokens one year; a new access token invalidates the previous one, so refreshes are single-flight. Business envelopes always answer HTTP 200; `code === 0` is the success signal.
   - Base scopes: `user.info.basic` (or `user.info.profile` / `user.info.username` / `user.info.stats`) for `tiktok_get_profile`, `video.list` for `tiktok_list_videos`.
   - Comments: `comment.list` mounts `tiktok_list_comments` and `tiktok_list_comment_replies`; `comment.list.manage` mounts `tiktok_reply_comment` and `tiktok_create_comment`.
   - Business Messaging: `message.list.read` mounts `tiktok_list_conversations` and `tiktok_list_messages`; `message.list.send` mounts `tiktok_send_message`. TikTok only allows replies inside the 48-hour window after a user messages the account (up to 10 messages), and requires a Business account outside the EEA/Switzerland/UK plus data security review; ineligible accounts get an actionable 40105 message. No public webhook is opened; messages are polled through tools and can be scheduled.
   - Optional publishing: `video.publish` also mounts `tiktok_publish_video_url` (TikTok pulls a public https video URL from a verified domain; confirmation card first) and `tiktok_business_post_status`.

All tokens and client secrets (`CONNECTOR_TIKTOK_DEV_ACCESS_TOKEN`, `_REFRESH_TOKEN`, `_CLIENT_SECRET` and `CONNECTOR_TIKTOK_BIZ_ACCESS_TOKEN`, `_REFRESH_TOKEN`, `_CLIENT_SECRET`) stay in DS Bot's encrypted Secrets vault (`scope: []`), never in `state.json`. Switching modes clears the other mode's secrets; disconnecting revokes tokens best-effort and clears both sets.

## Hosting and security

Both API surfaces are pinned to their official hosts with redirects refused, bounded response bodies, request timeouts, and sanitized errors. The local upload URL must be `https://` on `tiktokapis.com` without credentials or redirection. Video paths are resolved through the Bot's working folder, approved extra folders, and team folder rules, rejecting private Bot folders, protected data folders, non-video extensions, and files over 4 GB; files are read chunk by chunk with `fs.open` so large videos are never buffered whole.

Each Bot can turn TikTok off through `offFor`; `Read-only` hides write tools and refuses writes at execution. Native tools are bridged team tools, so local-agent Bots see them too.

## User prerequisites

- Developer mode: create an app on developers.tiktok.com, add Login Kit (Desktop, redirect `http://127.0.0.1:*/callback/`) and Content Posting API (Direct Post enabled), request `user.info.basic`, `video.publish`, `video.upload`, and `video.list`. Unaudited apps can only post privately (`SELF_ONLY`); public visibility requires the Content Posting API audit.
- Business mode: create an app on business-api.tiktok.com/portal with TikTok Accounts permissions (Accounts API Access Application Form since 2026-03-20), request `comment.list`, `comment.list.manage`, `video.list`, `video.publish`, profile scopes, and Business Messaging scopes; messaging additionally needs the account and app reviews described above.
