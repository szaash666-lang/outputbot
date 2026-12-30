# Open Skydive Website Documentation Source

This directory is the sole writable source of truth for the Open Skydive pages published on [valen-team.github.io/open-skydive/](https://valen-team.github.io/open-skydive/).

- `en/`: complete English documentation (all pages).
- `zh-Hans/`: tiered Chinese translations for user-facing overview and getting-started guides (`index.md`, `start/*`). Deep reference pages (`reference/*`) remain English-only and fall back cleanly on the website.
- Update docs here in the same PR as code changes. Do not hardcode latest patch versions or copy full release changelogs into `index.md`—the website pulls GitHub Releases automatically via `<RecentReleases />` and `<OpenSkydiveDownloads />`.
