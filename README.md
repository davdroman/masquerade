# Masquerade

[![CI](https://github.com/davdroman/masquerade/actions/workflows/ci.yml/badge.svg)](https://github.com/davdroman/masquerade/actions/workflows/ci.yml)
[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)

A minimal, open-source Manifest V3 Chrome extension for creating, searching, and managing Fastmail Masked Emails across multiple accounts.

![Masquerade feature showcase](docs/showcase.png)

## Features

- **Side panel or floating popup**: Opens in Chrome's docked **Side Panel** by default (staying open and updating the current site live as you switch tabs), with a one-click toggle to switch to a classic **Floating Popup** anytime.
- **Multiple Fastmail accounts**: Connect one or more Fastmail accounts via scoped API tokens, reorder them via drag-and-drop or arrow buttons (which also sets context-menu order), switch between accounts, or search across **All accounts** at once.
- **Current-site matching**: Automatically surfaces masked emails matching the active tab's domain and infers domains locally from descriptions when `forDomain` is missing.
- **Fast search, filters & 0 ms cache**: Instant multi-token search across email, domain, description, state, and account label, with `Active`, `Disabled`, `Deleted`, and `All` filters backed by a local cache.
- **Create, copy & manage masks**: Generate a masked email with auto-detected `forDomain`, optional description, and optional custom prefix, or edit, disable, soft-delete, and permanently destroy unused addresses.
- **Inline email-field helper (opt-in)**: Optionally displays a compact prompt below focused email inputs to fill an existing masked email in one click or create a new one without leaving the page.
- **Fastmail Light & Dark themes**: Follows your system theme automatically or pins Light or Dark mode.
- **Keyboard shortcut & right-click menu**: Assign a global shortcut in `chrome://extensions/shortcuts` (linked from **Settings**) or right-click any input field to create and fill a masked email directly.

## Security & Privacy

Read the full policy in [PRIVACY.md](PRIVACY.md).

- **Minimal runtime dependencies**: Only `react` and `react-dom` at runtime—zero analytics, telemetry, or external SDKs.
- **Privacy-by-default favicons**: Reads strictly from Chrome's local `/_favicon/` cache with deterministic letter monograms as fallback. Optional DuckDuckGo icon fallback (`icons.duckduckgo.com`) is **off by default**.
- **Device-only token storage**: API tokens are stored exclusively in `chrome.storage.local` and never synced to Chrome Sync.
- **Strict Fastmail API validation**: Host permissions are restricted to `https://api.fastmail.com/*` and `https://jmap.fastmail.com/*`, and JMAP `apiUrl` responses are validated to HTTPS `*.fastmail.com` before sending Bearer tokens.
- **Opt-in page access**: No content scripts are registered by default. Turning on **Email Field Helper** requests optional site access dynamically, and turning it off unregisters the script and revokes those permissions. API tokens never leave the background service worker.

## Install / Load in Chrome

1. Download the latest `masquerade-v*.zip` from [GitHub Releases](https://github.com/davdroman/masquerade/releases) and unzip it (or build from source with `mise run build` to generate `dist/`).
2. Open `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the unzipped folder (or `dist/`).

## Creating a Fastmail API Token

1. Open [Fastmail Settings → Privacy & Security → API tokens](https://app.fastmail.com/settings/security/tokens).
2. Click **New API token** and select **JMAP** (with **Read-only access** off).
3. Check **only** the **Masked Email** scope and generate the token.
4. Paste the token into Masquerade's **Settings** screen.

## Development & Tests

Managed with [`mise`](https://mise.jdx.dev/) and `pnpm`:

```bash
mise install
mise run setup
mise run check        # typecheck + unit tests + build into dist/
mise run dev          # watch and rebuild into dist/
mise run test-ui      # mocked Playwright UI & layout regression checks
mise run screenshots  # capture mocked screenshots into .screenshots/
mise run showcase     # compose docs/showcase.png & store-assets/
mise run package      # build and package release/masquerade-v*.zip
```

## License

Masquerade is licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE) for details.

*Masquerade is an independent open-source project and is not affiliated with Fastmail.*
