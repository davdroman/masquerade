# Privacy Policy for Masquerade

**Effective Date:** December 21, 2026

## Summary

Masquerade has **no tracking, no analytics, no telemetry, and no developer-operated servers**. By default, your Fastmail data and API tokens stay in local browser storage on your device and are sent only to Fastmail's official API endpoints. Optional features that share data outside Fastmail, **Chrome Sync / Firefox Sync** and **Site Icons via DuckDuckGo**, are off by default and only activate if you explicitly turn them on.

## Data Stored Locally (Default)

By default, Masquerade stores data exclusively in your browser's device-local storage (`storage.local`). Nothing is written to browser sync storage (`storage.sync`) or sent to any third-party cloud unless you opt in:

- **Fastmail API tokens and account metadata** (account label, username, JMAP account ID, Fastmail JMAP API URL, default masked-email domain) for each Fastmail account you connect.
- **User preferences** (theme, side panel / sidebar vs. floating popup mode, inline helper toggles, auto-prefix preference, optional icon preference, and browser sync preference).
- **Local masked-email cache** so the popup and sidebar open immediately. Removing an account in Settings deletes its token, metadata, and cached masked emails from local storage. Uninstalling the extension removes all locally stored data.

## Optional (Off by Default): Chrome Sync / Firefox Sync

Browser sync is **off by default**. If you explicitly turn on **Chrome Sync** (on Chrome) or **Firefox Sync** (on Firefox) in Settings or during onboarding, Masquerade mirrors your connected Fastmail accounts (including their API tokens), selected account filter, and preferences into `storage.sync` so they stay synchronized across browser profiles signed into the same Google or Mozilla account.

- Your masked-email cache is never synced to `storage.sync`.
- Synced data is handled by Google (Chrome Sync) or Mozilla (Firefox Sync) under your browser's sync settings.
- You can turn sync off anytime in Settings, and you can delete all Masquerade data from `storage.sync` anytime using **Clear synced data** without removing your local accounts on this device.

## Local Backup Export & Import

Settings includes an optional **Export or import backup** tool for transferring accounts and preferences between browser profiles (or between Chrome and Firefox) without using cloud sync:

- Backups are generated, optionally encrypted, parsed, and decrypted **100% locally in your browser**. Masquerade never uploads or transmits backups anywhere.
- If you enter a passphrase when exporting, the backup payload is encrypted locally using Web Crypto (`PBKDF2-SHA256` key derivation and `AES-256-GCM` authenticated encryption) before downloading or copying.
- Plaintext backups (exported without a passphrase) include your Fastmail API tokens and should be stored and deleted carefully.

## Network Requests

### Required: Fastmail API

Masquerade communicates directly with Fastmail's official endpoints to fetch, create, edit, enable, disable, and delete Masked Emails on your behalf:

- `https://api.fastmail.com/*`
- `https://jmap.fastmail.com/*`

Before sending your Bearer token to a JMAP `apiUrl` returned during session discovery, Masquerade validates that the URL uses `https:` and a `*.fastmail.com` hostname. API tokens are only used inside Masquerade's privileged extension contexts (popup/sidebar and background script) and are never sent to content scripts or exposed to web pages.

### Optional (Off by Default): Site Icons via DuckDuckGo

By default, Masquerade makes zero requests to third-party icon services:

- **Chrome**: Reads site icons exclusively from Chrome's local on-device `/_favicon/` cache and renders deterministic letter monograms for uncached sites.
- **Firefox**: Reads `data:image/` favicons already held in memory for currently open tabs and renders deterministic letter monograms for other sites.

If you explicitly enable **Site Icons via DuckDuckGo** in Settings, your browser will request icons from `https://icons.duckduckgo.com/ip3/<domain>.ico` for masked emails without a local icon. Only the website domain name (for example, `github.com`) is sent, never your masked email addresses, API tokens, account info, or descriptions.

## Browser Permissions Explained

- **`storage`**: Saves your connected accounts, API tokens, preferences, and local cache in `storage.local`, and optionally mirrors accounts and preferences to `storage.sync` if you turn on **Chrome Sync** / **Firefox Sync**.
- **`activeTab`**: Reads the active tab's URL and allows inserting a newly created masked email into the focused input when you invoke the right-click context menu.
- **`tabs`**: Detects the active tab's domain to highlight matching masked emails for the current site and update the docked side panel / sidebar as you switch tabs (and reads open-tab `data:image/` favicons on Firefox).
- **`contextMenus`**: Adds a right-click **Create Masked Email** menu item on editable input fields.
- **`scripting`**: Fills the focused input field after you trigger the right-click context menu, and dynamically registers/unregisters the inline helper script if you opt in.
- **`sidePanel`** *(Chrome only)*: Displays Masquerade in Chrome's docked Side Panel. On Firefox, this is declared via `sidebar_action` without an extra permission.
- **`favicon`** *(Chrome only)*: Reads site icons from Chrome's local on-device favicon cache without making external network requests.
- **Optional host permissions (`https://*/*`, `http://*/*`)**: Used **only** if you turn on **Email Field Helper** in Settings. Until enabled, no content script is registered and Masquerade has no broad website access. Turning **Email Field Helper** off unregisters the content script and revokes the optional host permissions.
- **Firefox data collection declaration**: In `manifest.json`, Firefox declares `browser_specific_settings.gecko.data_collection_permissions.required: ["none"]` because Masquerade collects no analytics or telemetry and transmits no third-party data by default.

## Open Source & Transparency

Masquerade is open-source software licensed under GPL-3.0. You can audit every line of source code at:

- [https://github.com/davdroman/masquerade](https://github.com/davdroman/masquerade)

Masquerade is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by Fastmail**.

## Contact

If you have questions or concerns about this privacy policy, please open an issue on GitHub:

- [https://github.com/davdroman/masquerade/issues](https://github.com/davdroman/masquerade/issues)
