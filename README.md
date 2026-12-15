# Fastmail Masked Email (Chrome Extension)

A minimal, auditable Manifest V3 Chromium extension for creating, searching, and managing Fastmail Masked Emails across one or more Fastmail accounts.

## Features

- **Side panel or floating popup**: Opens in the browser's docked **Side Panel** by default (staying open and updating the current site live as you switch tabs), with a one-click toggle to switch to a classic **Floating Popup** anytime.
- **Multiple Fastmail accounts**: Connect one or more Fastmail accounts via scoped API tokens, reorder them via drag-and-drop or arrow buttons (also controls context-menu order), switch between accounts, or search across **All accounts** at once.
- **Site icons & name → domain inference**: Displays each mask's site favicon using your browser's local favicon cache (with deterministic colored letter monograms as fallback, plus an opt-in DuckDuckGo fallback toggle that is **off by default**). For masks without `forDomain`, infers domains locally from descriptions (e.g. `Slack` → `slack.com`) for both icons and current-site matching.
- **Current-site matching**: Automatically highlights masked emails matching the active tab's domain.
- **Search & filter**: Fast multi-token search across email, domain, description, state, and account label, with `Active`, `Disabled`, `Deleted`, and `All` filters.
- **Create & copy**: Generate a new masked email (with auto-detected `forDomain`, optional description, and optional custom prefix) and copy it immediately to your clipboard.
- **Manage existing masks**: Edit domain/description, enable/disable, soft-delete (bounce mail), or permanently destroy unused addresses.
- **Inline email-field helper (opt-in)**: Optionally shows a compact prompt below focused email fields on web pages so you can 1-click fill an existing masked email for that site or create a new one without leaving the form. Uses optional host permissions and registers no content script until enabled.
- **Keyboard shortcut**: Assign a browser shortcut in `chrome://extensions/shortcuts` (linked directly from **Settings**) to open and close the extension.
- **Right-click input menu**: Right-click any editable input field to create and fill a masked email directly:
  - With **1 account**, clicks directly into **Create Masked Email**.
  - With **2+ accounts**, opens a submenu asking which account to create it for.

## Security & Privacy Model

- **Minimal runtime dependencies**: Only `react` and `react-dom` at runtime. Zero analytics, telemetry, or external SDKs.
- **Privacy-by-default favicons**: Reads strictly from the browser's on-device `/_favicon/` cache with zero outbound requests. Optional DuckDuckGo icon fallback (`icons.duckduckgo.com`) is **off by default**.
- **Device-only token storage**: API tokens are saved exclusively in `chrome.storage.local` (never synced to Chrome Sync).
- **Strict host permissions**: API host permissions are limited to `https://api.fastmail.com/*` and `https://jmap.fastmail.com/*`, and JMAP `apiUrl` responses are validated to HTTPS `*.fastmail.com` hosts before sending Bearer tokens.
- **Opt-in page access**: By default, no content scripts are registered and page interaction happens only when you click the context menu (`activeTab` + `scripting`). Enabling the inline email-field helper requests optional site access and registers `content.js` dynamically — disabling it unregisters the script and revokes site access. API tokens never leave the extension's background service worker.

## Setup & Build

Managed with [`mise`](https://mise.jdx.dev/) and `pnpm`:

```bash
mise install
mise run setup
mise run check   # typecheck + unit tests + build into dist/
```

For live rebuilds while developing:

```bash
mise run dev
```

## Load in Chrome (or any Chromium browser)

1. Run `mise run build` to generate `dist/`.
2. Open `chrome://extensions`.
3. Enable **Developer mode** (top right).
4. Click **Load unpacked** and select the `dist/` directory.

## Creating a Fastmail API Token

1. Open [Fastmail Settings → Privacy & Security → API tokens](https://app.fastmail.com/settings/security/tokens).
2. Click **New API token** and pick **JMAP** (with **Read-only access** off).
3. Select **only** the **Masked Email** scope and generate the token.
4. Paste the token into the extension's **Settings** screen.
