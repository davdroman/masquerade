# Masquerade

[![CI](https://github.com/davdroman/masquerade/actions/workflows/ci.yml/badge.svg)](https://github.com/davdroman/masquerade/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

A Chrome and Firefox extension for Fastmail Masked Emails. Use it in your browser's side panel or sidebar, a floating popup, or directly inside signup forms.

<p>
  <a href="https://chromewebstore.google.com/detail/masquerade/hbepakfalnenfebgkmojfabjjdpdllki"><img src="docs/chrome-web-store-badge.png" alt="Available in the Chrome Web Store" height="58" /></a>&nbsp;
  <a href="https://addons.mozilla.org/addon/masquerade-extension/"><img src="docs/firefox-addon-badge.svg" alt="Get the add-on for Firefox" height="58" /></a>
</p>

![Masquerade side panel and in-page email field helper](docs/showcase.png)

## What it does

- Add multiple Fastmail accounts (Personal, Work, or custom labels) and search across all of them at once.
- Masked emails matching the active tab automatically float to the top.
- Create new addresses with an optional custom prefix (or opt into automatic site-name prefixes) and copy them straight to your clipboard.
- Turn on the optional **Email Field Helper** to fill an existing address or generate a new one directly from an email input.
- Use it docked in Chrome's side panel or Firefox's sidebar, or as a floating popup, with a configurable keyboard shortcut and a right-click **Create Masked Email** menu on editable fields.
- Move your setup across profiles or browsers with opt-in **Chrome Sync** / **Firefox Sync** or local JSON backups (plaintext or encrypted with AES-256-GCM).
- Follows your system light or dark appearance (or pin either one in Settings).

## Privacy

API tokens stay in local browser storage (`storage.local`) by default and are sent only to Fastmail's official API endpoints. Browser sync (`storage.sync`) is off by default and can be turned off or cleared anytime. Backups are encrypted and decrypted locally in your browser and never uploaded anywhere. Because Masquerade uses a token scoped solely to Masked Email, it cannot read or send your mail.

There is no telemetry or tracking. Broad site access is only requested if you turn on **Email Field Helper**, and fallback website icons via DuckDuckGo are off by default (Chrome's local favicon cache, Firefox open-tab icons, and letter badges are used instead). See [PRIVACY.md](PRIVACY.md) for the full breakdown of permissions and network requests.

## Setup

### 1. Install
- **Chrome (and Chromium browsers):** Install directly from the **[Chrome Web Store](https://chromewebstore.google.com/detail/masquerade/hbepakfalnenfebgkmojfabjjdpdllki)**.
- **Firefox:** Install directly from **[Firefox Add-ons](https://addons.mozilla.org/addon/masquerade-extension/)**.

<details>
<summary>Or install manually from a GitHub Release or source</summary>

- **Chrome:** Download the latest `masquerade-v*-chrome.zip` from [GitHub Releases](https://github.com/davdroman/masquerade/releases) and unzip it (or build `dist-chrome/` below), open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and select the unzipped folder.
- **Firefox:** Build `dist-firefox/` below (or unzip `masquerade-v*-firefox.zip`), open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select `dist-firefox/manifest.json`.

</details>

### 2. Connect your Fastmail account
1. Open [Fastmail Settings → Privacy & Security → API tokens](https://app.fastmail.com/settings/security/tokens).
2. Click **New API token**, choose **JMAP**, and leave **Read-only access** off.
3. Check only **Masked Email**, generate the token, and paste it into Masquerade.

## For Developers

Built with React, TypeScript, and Vite (`react` and `react-dom` are the only runtime dependencies). Both Chrome (`dist-chrome/`) and Firefox (`dist-firefox/`) are built from the same codebase. Uses [`mise`](https://mise.jdx.dev/) and `pnpm`:

```bash
mise install
mise run setup
mise run check         # typecheck, unit tests, Chrome + Firefox builds, and Firefox add-on lint
mise run dev           # watch and rebuild Chrome into dist-chrome/
mise run dev-firefox   # watch and rebuild Firefox into dist-firefox/
mise run test-ui       # offline Playwright Chromium UI & layout regression checks
mise run test-firefox  # offline Playwright Firefox UI & content-script regression checks
mise run lint-firefox  # validate dist-firefox/ with Mozilla's addons-linter
mise run screenshots   # capture mocked screenshots into .screenshots/
mise run showcase      # generate docs/showcase.png and Chrome Web Store assets
mise run package       # package Chrome, Firefox, and AMO source zips into release/
```

## License

Masquerade is licensed under the GNU General Public License v3.0. See [LICENSE](LICENSE).

*Masquerade is an independent open-source project and is not affiliated with Fastmail.*
