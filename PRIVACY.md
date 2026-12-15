# Privacy Policy for Masquerade

**Effective Date:** December 15, 2026

## Summary

Masquerade has **no tracking, no analytics, no telemetry, and no developer-operated servers**. Your Fastmail data and API tokens stay on your device and are sent only to Fastmail's official API endpoints—plus, only if you explicitly opt in, domain names of displayed masks to DuckDuckGo for fallback site icons.

## Data Stored Locally

Masquerade stores data exclusively in Chrome's device-local storage (`chrome.storage.local`). Nothing is synced via Chrome Sync (`chrome.storage.sync`) or sent to any third-party cloud:

- **Fastmail API tokens and account metadata** (account label, username, JMAP account ID, default masked-email domain) for each Fastmail account you connect.
- **User preferences** (theme, side panel vs. floating popup mode, inline helper toggles, and optional icon preference).
- **Local masked-email cache** so the popup and side panel open immediately. Removing an account in Settings deletes its token, metadata, and cached masked emails from local storage. Uninstalling the extension removes all locally stored data.

## Network Requests

### Required: Fastmail API

Masquerade communicates directly with Fastmail's official endpoints to fetch, create, edit, enable, disable, and delete Masked Emails on your behalf:

- `https://api.fastmail.com/*`
- `https://jmap.fastmail.com/*`

Before sending your Bearer token to a JMAP `apiUrl` returned during session discovery, Masquerade validates that the URL uses `https:` and a `*.fastmail.com` hostname. API tokens never leave the extension's background service worker and are never exposed to web pages.

### Optional (Off by Default): Site Icons via DuckDuckGo

By default, Masquerade displays site icons exclusively from Chrome's local on-device `/_favicon/` cache and deterministic letter monograms, making zero requests to third-party icon services.

If you explicitly enable **Site Icons via DuckDuckGo** in Settings, Chrome will request icons from `https://icons.duckduckgo.com` for masked emails whose sites are not in your browser's local favicon cache. Only the website domain name (for example, `github.com`) is sent—never your masked email addresses, API tokens, account info, or descriptions.

## Chrome Permissions Explained

- **`storage`**: Saves your connected accounts, API tokens, preferences, and local cache in `chrome.storage.local`.
- **`activeTab`**: Reads the active tab's URL and allows inserting a newly created masked email into the focused input when you invoke the right-click context menu.
- **`tabs`**: Detects the active tab's domain to highlight matching masked emails for the current site and update the docked side panel as you switch tabs.
- **`contextMenus`**: Adds a right-click **Create Masked Email** menu item on editable input fields.
- **`scripting`**: Fills the focused input field after you trigger the right-click context menu, and dynamically registers/unregisters the inline helper script if you opt in.
- **`sidePanel`**: Displays Masquerade in Chrome's docked Side Panel.
- **`favicon`**: Reads site icons from Chrome's local on-device favicon cache without making external network requests.
- **Optional host permissions (`https://*/*`, `http://*/*`)**: Used **only** if you turn on **Email Field Helper** in Settings. Until enabled, no content script is registered and Masquerade has no broad website access. Turning **Email Field Helper** off unregisters the content script and revokes the optional host permissions.

## Open Source & Transparency

Masquerade is open-source software licensed under GPL-3.0. You can audit every line of source code at:

- [https://github.com/davdroman/masquerade](https://github.com/davdroman/masquerade)

Masquerade is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by Fastmail**.

## Contact

If you have questions or concerns about this privacy policy, please open an issue on GitHub:

- [https://github.com/davdroman/masquerade/issues](https://github.com/davdroman/masquerade/issues)
