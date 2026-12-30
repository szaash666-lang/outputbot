# Third-party source trees

This directory holds pinned upstream source that is not part of the Cordis `vendor/` set.

## Open Skydive

| Field | Value |
|---|---|
| Path | `third_party/open-skydive/` |
| Upstream | https://github.com/Valen-Team/open-skydive |
| Version | 0.7.0 |
| Tag | `v0.7.0` |
| Commit | `3a13c5e61591b2fa71e8fee67be24fffd17a0b1d` |
| License | Apache-2.0 |

The DS Bot plugin in `packages/plugin/open-skydive` launches this tree as a sidecar. Do not edit the vendored sources; update the pin by replacing the directory from a tagged checkout and recording the new commit here.

Local pin fix: `tests/cli-and-v2-providers.test.mjs` had an extra blank line at EOF; it now ends with exactly one trailing newline so the repository whitespace check can pass.
