# Masquerade

[![CI](https://github.com/davdroman/masquerade/actions/workflows/ci.yml/badge.svg)](https://github.com/davdroman/masquerade/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

Create, search, and manage your Fastmail Masked Emails right from Chrome — built to feel native to Fastmail, with multi-account support and full open-source transparency.

![Masquerade side panel in Dark and Light themes](docs/showcase-panel.png)

![Masquerade in-page email field helper](docs/showcase-inline.png)

## Why Masquerade?

- **Multiple Fastmail accounts** — Switch between Personal, Work, or custom accounts, or search everything at once.
- **Instant current-site matching** — Automatically highlights masked emails for the website you're viewing.
- **Create & fill without leaving the page** — Turn on the optional **Email Field Helper** to fill an existing address in one click or generate a new one directly from any email field.
- **Side panel or floating popup** — Keep it docked on the side as you browse, or switch to a classic popup anytime.
- **Light & Dark themes** — Matches Fastmail's look and follows your system appearance automatically.
- **Keyboard shortcut & right-click menu** — Set a shortcut to toggle Masquerade from any tab, or right-click any input field to generate and fill an address.

## Privacy First

- **Your API token stays on your device** — Never synced to the cloud and only sent to Fastmail's official servers.
- **No inbox access** — Uses a token scoped only to Masked Email, so Masquerade cannot read or send your mail.
- **No tracking or site access by default** — Zero analytics. Site access is only requested if you opt in to the Email Field Helper, and external site icons via DuckDuckGo are off by default.
- **Open source** — Every line of code is public under GPLv3. Read the full policy in [PRIVACY.md](PRIVACY.md).

## Getting Started

### 1. Connect your Fastmail account
1. Open [Fastmail Settings → Privacy & Security → API tokens](https://app.fastmail.com/settings/security/tokens).
2. Click **New API token**, choose **JMAP**, and leave **Read-only access** off.
3. Check **only** **Masked Email** and generate the token.
4. Paste it into Masquerade.

### 2. Install manually (until Chrome Web Store release)
1. Download the latest `masquerade-v*.zip` from [GitHub Releases](https://github.com/davdroman/masquerade/releases) and unzip it (or build from source below).
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

---

## For Developers

Built with React, TypeScript, and Vite (only `react` and `react-dom` at runtime). Managed with [`mise`](https://mise.jdx.dev/) and `pnpm`:

```bash
mise install
mise run setup
mise run check        # typecheck, unit tests, and production build (dist/)
mise run dev          # watch and rebuild into dist/
mise run test-ui      # offline Playwright UI & layout regression checks
mise run screenshots  # capture mocked screenshots into .screenshots/
mise run showcase     # generate docs/showcase.png and Chrome Web Store assets
mise run package      # package release/masquerade-v*.zip
```

## License

Masquerade is licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE).

*Masquerade is an independent open-source project and is not affiliated with Fastmail.*
