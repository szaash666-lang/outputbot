# Open Skydive observation plugin

DS Bot plugin that runs pinned [Open Skydive](https://github.com/Valen-Team/open-skydive) 0.7.0 as a sidecar. Bots can observe the screen, read local OCR, verify an expected result, and request annotations. Clicks, typing, scrolling, and dragging stay on the existing Computer Use provider.

## Install

From a DSH profile that already loads `ds-bot`:

```sh
dsh plugin --profile web add ./packages/plugin/open-skydive
```

The plugin is off until it is enabled in Settings → Plugins. Each Bot can turn it off independently.

Source sidecar lookup order:

1. Plugin config `home` or `OPEN_SKYDIVE_HOME`
2. Repository `third_party/open-skydive`
3. A local Open Skydive install

To show the Open Skydive desktop overlay from the pinned source tree:

```sh
cd third_party/open-skydive
npm ci
npx install-electron
```

The 134 MB speech pack is not bundled.

## What Bots can call

| Tool | Role |
|---|---|
| `mcp__open-skydive__skydive_observe` | Screenshot plus optional local Tesseract OCR (`include_ocr: true`) |
| `mcp__open-skydive__skydive_annotate` | Request overlay marks; the observe bridge accepts the request |
| `mcp__open-skydive__skydive_verify` | Check an expected visible result |
| `mcp__open-skydive__skydive_stop` | Cancel in-flight observation |
| `mcp__open-skydive__skydive_locate` | Enabled only when `VALEN_API_URL` is set |

Denied: `skydive_act` (including dry-run) and `skydive_decide`.

## Permissions

Observation follows Computer Use. If Computer Use is off, or the Bot level is `off`, Open Skydive tools are denied. `view` and higher may observe. User takeover blocks new observation calls.

The plugin starts a loopback observe bridge with a one-time token and runs MCP with `SKYDIVE_MCP_BRIDGE_ONLY=1`, so the MCP process cannot fall back to its own unauthenticated full-screen capture. Open Skydive 0.7.0 documents a desktop bridge server that this pin does not implement; the plugin hosts the observe half of that protocol and refuses `/v1/act`.

macOS needs Screen Recording for capture. Windows capture uses the primary display. Linux X11 needs ImageMagick `import` or `scrot`. Wayland is limited.

`skydive_verify` and optional `skydive_locate` send the screenshot to the configured Valen endpoint. Leave `VALEN_API_URL` unset to keep locate off. OCR stays local when Tesseract is installed.

Computer Use will not click Open Skydive, DS Bot, or DSH windows.

## Tests

```sh
node --test packages/plugin/open-skydive/test/*.test.js
```

Tests use a fake capture function and do not take a live screenshot.
