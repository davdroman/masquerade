# Masquerade

[![CI](https://github.com/davdroman/masquerade/actions/workflows/ci.yml/badge.svg)](https://github.com/davdroman/masquerade/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

A Chrome extension for Fastmail Masked Emails. Use it in Chrome's side panel, a floating popup, or directly inside signup forms.

![Masquerade side panel and in-page email field helper](docs/showcase.png)

## What it does

- Add multiple Fastmail accounts (Personal, Work, or custom labels) and search across all of them at once.
- Masked emails matching the active tab automatically float to the top.
- Create new addresses with an optional custom prefix and copy them straight to your clipboard.
- Turn on the optional **Email Field Helper** to fill an existing address or generate a new one directly from an email input.
- Use it docked in Chrome's side panel or as a floating popup, with a configurable keyboard shortcut and a right-click **Create Masked Email** menu on editable fields.
- Move your setup across browser profiles with opt-in **Chrome Sync** or local JSON backups (plaintext or encrypted with AES-256-GCM).
- Follows your system light or dark appearance (or pin either one in Settings).

## Privacy

API tokens stay in local browser storage (`chrome.storage.local`) by default and are sent only to Fastmail's official API endpoints. Chrome Sync (`chrome.storage.sync`) is off by default and can be turned off or cleared anytime. Backups are encrypted and decrypted locally in your browser and never uploaded anywhere. Because Masquerade uses a token scoped solely to Masked Email, it cannot read or send your mail.

There is no telemetry or tracking. Broad site access is only requested if you turn on **Email Field Helper**, and fallback website icons via DuckDuckGo are off by default (Chrome's local favicon cache and letter badges are used instead). See [PRIVACY.md](PRIVACY.md) for the full breakdown of permissions and network requests.

## Setup

### 1. Install manually (until Chrome Web Store release)
1. Download the latest `masquerade-v*.zip` from [GitHub Releases](https://github.com/davdroman/masquerade/releases) and unzip it, or build from source below.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the unzipped folder.

### 2. Connect your Fastmail account
1. Open [Fastmail Settings → Privacy & Security → API tokens](https://app.fastmail.com/settings/security/tokens).
2. Click **New API token**, choose **JMAP**, and leave **Read-only access** off.
3. Check only **Masked Email**, generate the token, and paste it into Masquerade.

## For Developers

Built with React, TypeScript, and Vite (`react` and `react-dom` are the only runtime dependencies). Uses [`mise`](https://mise.jdx.dev/) and `pnpm`:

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

Masquerade is licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE).

*Masquerade is an independent open-source project and is not affiliated with Fastmail.*
