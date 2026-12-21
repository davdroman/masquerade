import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firefox } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist-firefox");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

const TINY_PNG_DATA_URI =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAH0lEQVR42mP8z8AARIQB46jG4aFBB8aM4aFBB8aM4QEAD2MD/0f2xP4AAAAASUVORK5CYII=";

function verifyStaticBundle() {
  const manifestPath = path.join(distDir, "manifest.json");
  const contentPath = path.join(distDir, "content.js");
  const backgroundPath = path.join(distDir, "background.js");

  assert.ok(existsSync(manifestPath), "dist-firefox/manifest.json must exist");
  assert.ok(existsSync(contentPath), "dist-firefox/content.js must exist");
  assert.ok(existsSync(backgroundPath), "dist-firefox/background.js must exist");

  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.background, { scripts: ["background.js"], type: "module" });
  assert.equal(manifest.side_panel, undefined);
  assert.equal(manifest.sidebar_action?.default_panel, "popup.html?surface=sidepanel");
  assert.equal(manifest.sidebar_action?.open_at_install, false);
  assert.ok(!manifest.permissions.includes("sidePanel"));
  assert.ok(!manifest.permissions.includes("favicon"));
  assert.ok(manifest.browser_specific_settings?.gecko?.id);
  assert.deepEqual(
    manifest.browser_specific_settings?.gecko?.data_collection_permissions?.required,
    ["none"],
  );

  const contentCode = readFileSync(contentPath, "utf8");
  assert.ok(!/\binnerHTML\b/.test(contentCode), "content.js must not use innerHTML");
  assert.ok(!/^\s*import\s/m.test(contentCode), "content.js must be a self-contained IIFE");

  console.log("✓ Static Firefox bundle checks passed");
}

function startStaticServer(rootDir) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      if (reqUrl.pathname === "/mock-signup") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html>
<html>
  <body style="padding: 40px; font-family: system-ui;">
    <form>
      <label for="signup-email">Email address</label>
      <input id="signup-email" type="email" name="email" autocomplete="email" />
    </form>
  </body>
</html>`);
        return;
      }
      if (reqUrl.pathname === "/_favicon" || reqUrl.pathname === "/_favicon/") {
        res.writeHead(404);
        res.end("Not supported in Firefox");
        return;
      }

      const relPath = reqUrl.pathname === "/" ? "/popup.html" : reqUrl.pathname;
      const safePath = path.normalize(relPath).replace(/^(\.\.[/\\])+/, "");
      const absPath = path.join(rootDir, safePath);
      if (!absPath.startsWith(rootDir) || !existsSync(absPath)) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }

      const ext = path.extname(absPath);
      res.writeHead(200, { "Content-Type": MIME_TYPES[ext] ?? "application/octet-stream" });
      res.end(readFileSync(absPath));
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function installFirefoxExtensionMock(page, options = {}) {
  const enMessages = JSON.parse(
    readFileSync(path.join(repoRoot, "public", "_locales", "en", "messages.json"), "utf8"),
  );

  await page.addInitScript(
    ({ messages, tinyIcon, initialDisplayMode }) => {
      const calls = {
        sidebarOpen: 0,
        sidebarClose: 0,
        sidebarToggle: 0,
        openShortcutSettings: 0,
        tabsCreateUrls: [],
        openPopupArgs: [],
        faviconFetches: 0,
        windowClosed: 0,
      };
      window.__ffMockCalls = calls;
      window.close = () => {
        calls.windowClosed += 1;
      };

      const localStore = {
        fastmail_accounts: [
          {
            id: "acc-1",
            label: "Personal",
            username: "alex@example.com",
            apiToken: "mock-token-only",
            apiUrl: "https://api.fastmail.com/jmap/api/",
            jmapAccountId: "u123",
            defaultMaskDomain: "example.com",
            addedAt: "2026-01-01T00:00:00Z",
          },
        ],
        selected_account_id: "acc-1",
        extension_settings: {
          displayMode: initialDisplayMode,
          remoteFaviconFallback: false,
          theme: "dark",
          inlineEmailHelper: false,
          inlineShowExisting: true,
          autoPrefixAddresses: false,
          chromeSyncEnabled: false,
        },
        maskedEmailsCache: {
          "acc-1": [
            {
              id: "mask-1",
              email: "quiet.cloud1234@example.com",
              state: "enabled",
              forDomain: "https://github.com",
              description: "GitHub",
              url: null,
              createdBy: "Masquerade",
              createdAt: "2026-12-10T10:00:00Z",
              lastMessageAt: "2026-12-19T10:00:00Z",
            },
            {
              id: "mask-2",
              email: "bright.fern5678@example.com",
              state: "enabled",
              forDomain: "https://linear.app",
              description: "Linear",
              url: null,
              createdBy: "Masquerade",
              createdAt: "2026-12-08T10:00:00Z",
              lastMessageAt: null,
            },
          ],
        },
      };

      const listeners = new Set();
      function emitStorageChange(changes) {
        for (const fn of listeners) {
          fn(changes, "local");
        }
      }

      const storageArea = {
        async get(keys) {
          if (typeof keys === "string") return { [keys]: localStore[keys] };
          if (Array.isArray(keys)) {
            const out = {};
            for (const k of keys) out[k] = localStore[k];
            return out;
          }
          return { ...localStore };
        },
        async set(values) {
          const changes = {};
          for (const [k, v] of Object.entries(values)) {
            changes[k] = { oldValue: localStore[k], newValue: v };
            localStore[k] = v;
          }
          emitStorageChange(changes);
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          const changes = {};
          for (const k of list) {
            changes[k] = { oldValue: localStore[k] };
            delete localStore[k];
          }
          emitStorageChange(changes);
        },
      };

      const syncArea = {
        async get() {
          return {};
        },
        async set() {},
        async remove() {},
      };

      const activeTabs = [
        {
          id: 1,
          windowId: 10,
          active: true,
          url: "https://github.com/davdroman/masquerade",
          favIconUrl: tinyIcon,
          status: "complete",
        },
      ];

      function getMessage(key, subs) {
        const entry = messages[key];
        if (!entry) return "";
        const arr = subs === undefined ? [] : Array.isArray(subs) ? subs : [subs];
        return entry.message.replace(/\$\$|\$([1-9])/g, (m, idx) => {
          if (m === "$$") return "$";
          return arr[Number(idx) - 1] ?? "";
        });
      }

      const origFetch = window.fetch.bind(window);
      window.fetch = async (input, init) => {
        const url = typeof input === "string" ? input : input.url;
        if (url.includes("/_favicon")) {
          calls.faviconFetches += 1;
          return new Response("Not Found", { status: 404 });
        }
        if (url === "https://api.fastmail.com/jmap/api/") {
          return new Response(
            JSON.stringify({
              methodResponses: [
                [
                  "MaskedEmail/get",
                  { list: localStore.maskedEmailsCache["acc-1"] },
                  "list",
                ],
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return origFetch(input, init);
      };

      const sharedCommands = {
        async getAll() {
          return [{ name: "_execute_action", shortcut: "Command+Shift+M" }];
        },
        async openShortcutSettings() {
          calls.openShortcutSettings += 1;
        },
      };

      const sharedAction = {
        async setPopup() {},
        async openPopup(...args) {
          calls.openPopupArgs.push(args);
          if (args.length > 0) {
            throw new Error("Firefox action.openPopup does not accept arguments");
          }
        },
      };

      window.browser = {
        sidebarAction: {
          async open() {
            calls.sidebarOpen += 1;
          },
          async close() {
            calls.sidebarClose += 1;
          },
          async toggle() {
            calls.sidebarToggle += 1;
          },
        },
        commands: sharedCommands,
        action: sharedAction,
      };

      window.chrome = {
        runtime: {
          id: "masquerade-firefox-test",
          getURL: (p) => new URL(p, window.location.origin).toString(),
          lastError: undefined,
        },
        i18n: {
          getMessage,
          getUILanguage: () => "en-US",
        },
        storage: {
          local: storageArea,
          sync: syncArea,
          onChanged: {
            addListener: (fn) => listeners.add(fn),
            removeListener: (fn) => listeners.delete(fn),
          },
        },
        tabs: {
          async query() {
            return activeTabs;
          },
          async create(opts) {
            calls.tabsCreateUrls.push(opts.url);
          },
          onActivated: { addListener() {}, removeListener() {} },
          onUpdated: { addListener() {}, removeListener() {} },
        },
        windows: {
          WINDOW_ID_NONE: -1,
          async getCurrent() {
            return { id: 10 };
          },
          onFocusChanged: { addListener() {}, removeListener() {} },
        },
        permissions: {
          async contains() {
            return false;
          },
          async request() {
            return true;
          },
          async remove() {
            return true;
          },
        },
        scripting: {
          async getRegisteredContentScripts() {
            return [];
          },
          async registerContentScripts() {},
          async unregisterContentScripts() {},
          async executeScript() {},
        },
        commands: sharedCommands,
        action: sharedAction,
      };
    },
    {
      messages: enMessages,
      tinyIcon: TINY_PNG_DATA_URI,
      initialDisplayMode: options.displayMode ?? "sidepanel",
    },
  );
}

async function runFirefoxUiTests(baseUrl) {
  const browser = await firefox.launch({ headless: true });

  try {
    // 1. Sidebar view + Settings Firefox copy & APIs
    const context = await browser.newContext({ viewport: { width: 390, height: 760 } });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    await installFirefoxExtensionMock(page, { displayMode: "sidepanel" });
    await page.goto(`${baseUrl}/popup.html?surface=sidepanel`, { waitUntil: "networkidle" });
    await page.waitForSelector(".mask-card");

    // Verify open-tab data:image/ favicon rendered for github.com, zero /_favicon/ fetches
    const githubImgSrc = await page.locator(".mask-card").first().locator(".site-icon img").getAttribute("src");
    assert.ok(githubImgSrc?.startsWith("data:image/png;base64,"), "Expected seeded data:image/ favicon for active tab");

    // Verify Linear falls back to monogram without hitting /_favicon/
    const linearMonogram = await page.locator(".mask-card").nth(1).locator(".site-icon-monogram").textContent();
    assert.equal(linearMonogram?.trim(), "L");

    const preSettingsCalls = await page.evaluate(() => window.__ffMockCalls);
    assert.equal(preSettingsCalls.faviconFetches, 0, "Firefox must never fetch /_favicon/");

    // Open Settings
    await page.locator('button[aria-label="Settings"]').click();
    await page.waitForSelector(".section-title");

    const settingsText = await page.locator(".content").innerText();
    assert.ok(settingsText.includes("Firefox Sync"), "Settings must display 'Firefox Sync'");
    assert.ok(settingsText.includes("Mozilla"), "Settings must mention Mozilla account");
    assert.ok(!settingsText.includes("Chrome Sync"), "Firefox build must not display 'Chrome Sync'");
    assert.ok(!settingsText.includes("Google"), "Firefox build must not mention Google account");
    assert.ok(
      settingsText.includes("sites not currently open"),
      "Firefox build must show Firefox-accurate DuckDuckGo site icons description",
    );

    // Click shortcut button -> must call browser.commands.openShortcutSettings(), not chrome://extensions/shortcuts
    await page.locator(".shortcut-edit-btn").click();
    const postShortcutCalls = await page.evaluate(() => window.__ffMockCalls);
    assert.equal(postShortcutCalls.openShortcutSettings, 1);
    assert.deepEqual(postShortcutCalls.tabsCreateUrls, []);

    // Expand "+ Add account" and check Privacy & security note mentions Firefox Sync
    await page.locator(".add-account-btn").click();
    const privacyText = await page.locator(".account-privacy-note").innerText();
    assert.ok(privacyText.includes("Firefox Sync"));
    assert.ok(!privacyText.includes("Chrome Sync"));

    // Verify no horizontal overflow in Firefox sidebar
    const sidebarOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(sidebarOverflow, false, "Sidebar must not horizontally overflow");
    assert.deepEqual(errors, [], `Unexpected Firefox sidebar errors: ${errors.join("; ")}`);
    await context.close();
    console.log("✓ Firefox sidebar UI, copy, favicons & shortcut tests passed");

    // 2. Floating popup surface + switch popup -> sidebar
    const popupCtx = await browser.newContext({ viewport: { width: 416, height: 600 } });
    const popupPage = await popupCtx.newPage();
    const popupErrors = [];
    popupPage.on("pageerror", (e) => popupErrors.push(e.message));
    await installFirefoxExtensionMock(popupPage, { displayMode: "popup" });
    await popupPage.goto(`${baseUrl}/popup.html`, { waitUntil: "networkidle" });
    await popupPage.waitForSelector(".mask-card");

    const popupOverflow = await popupPage.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
    );
    assert.equal(popupOverflow, false, "Popup must not horizontally overflow");

    await popupPage.locator('button[aria-label="Dock to side panel"]').click();
    await popupPage.waitForFunction(() => window.__ffMockCalls.windowClosed === 1);
    const popupCalls = await popupPage.evaluate(() => window.__ffMockCalls);
    assert.equal(popupCalls.sidebarOpen, 1, "Dock to side panel must synchronously call sidebarAction.open()");
    assert.equal(popupCalls.windowClosed, 1, "Dock to side panel must close the popup after opening the sidebar");
    assert.deepEqual(popupErrors, [], `Unexpected Firefox popup errors: ${popupErrors.join("; ")}`);
    await popupCtx.close();
    console.log("✓ Firefox popup surface & sidebar switch tests passed");

    // 2b. Content-sized popup expansion from tiny initial viewport (Ladybird / auto-sized popup hosts)
    const tinyCtx = await browser.newContext({ viewport: { width: 25, height: 25 } });
    const tinyPage = await tinyCtx.newPage();
    const tinyErrors = [];
    tinyPage.on("pageerror", (e) => tinyErrors.push(e.message));
    await installFirefoxExtensionMock(tinyPage, { displayMode: "popup" });
    await tinyPage.goto(`${baseUrl}/popup.html`, { waitUntil: "networkidle" });
    await tinyPage.waitForSelector(".mask-card");

    const tinyMetrics = await tinyPage.evaluate(() => ({
      htmlWidth: document.documentElement.getBoundingClientRect().width,
      bodyWidth: document.body.getBoundingClientRect().width,
      rootWidth: document.getElementById("root").getBoundingClientRect().width,
    }));
    assert.ok(
      tinyMetrics.htmlWidth >= 415 && tinyMetrics.bodyWidth >= 415 && tinyMetrics.rootWidth >= 415,
      `Popup must expand to 416px from 25x25 initial viewport (got ${JSON.stringify(tinyMetrics)})`,
    );
    assert.deepEqual(tinyErrors, [], `Unexpected tiny-viewport popup errors: ${tinyErrors.join("; ")}`);
    await tinyCtx.close();
    console.log("✓ Firefox content-sized popup expansion from 25x25 initial viewport passed");

    // 2c. Onboarding Backup JSON Choose File (click/Space/Enter) & popup-safe import handoff
    const backupCtx = await browser.newContext({ viewport: { width: 416, height: 600 } });
    const backupPage = await backupCtx.newPage();
    const backupErrors = [];
    backupPage.on("pageerror", (e) => backupErrors.push(e.message));
    await installFirefoxExtensionMock(backupPage, { displayMode: "popup" });
    await backupPage.addInitScript(() => {
      // Override initial storage to onboarding (0 accounts) and no host permission yet.
      const origGet = window.chrome.storage.local.get;
      window.chrome.storage.local.get = async (keys) => {
        const res = await origGet(keys);
        if (keys === "fastmail_accounts") return { fastmail_accounts: [] };
        if (Array.isArray(keys)) {
          return { ...res, fastmail_accounts: [], selected_account_id: null };
        }
        return { ...res, fastmail_accounts: [], selected_account_id: null };
      };
      window.chrome.permissions.contains = async () => false;
    });
    await backupPage.goto(`${baseUrl}/popup.html`, { waitUntil: "networkidle" });
    await backupPage.locator("summary.prefs-summary").first().click();
    const ffChooseBtn = backupPage.locator(".backup-file-btn");
    await ffChooseBtn.waitFor({ state: "visible" });

    const dummyBackup = JSON.stringify(
      {
        format: "masquerade-backup",
        version: 1,
        encrypted: false,
        exportedAt: "2026-12-21T00:00:00.000Z",
        accounts: [
          {
            id: "dummy-acc-1",
            label: "Personal",
            username: "dummy@example.com",
            apiToken: "fmu1-dummy-token-0000",
            jmapAccountId: "u-dummy-1",
            apiUrl: "https://api.fastmail.com/jmap/api/",
            addedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
        selectedAccountId: "dummy-acc-1",
        settings: {
          displayMode: "popup",
          remoteFaviconFallback: false,
          theme: "dark",
          inlineEmailHelper: true,
          inlineShowExisting: true,
          autoPrefixAddresses: false,
        },
      },
      null,
      2,
    );

    for (const trigger of ["click", "Space", "Enter"]) {
      const chooserPromise = backupPage.waitForEvent("filechooser", { timeout: 3000 });
      if (trigger === "click") {
        await ffChooseBtn.click();
      } else {
        await ffChooseBtn.focus();
        await backupPage.keyboard.press(trigger);
      }
      const chooser = await chooserPromise;
      await chooser.setFiles({
        name: "dummy-backup.json",
        mimeType: "application/json",
        buffer: Buffer.from(dummyBackup, "utf8"),
      });
      await backupPage.waitForFunction(() => {
        const el = document.querySelector(".backup-textarea");
        return el && el.value.includes("masquerade-backup");
      });
      if (trigger !== "Enter") {
        await backupPage.locator(".backup-textarea").fill("");
      }
    }

    await backupPage.evaluate(() => {
      const events = [];
      window.__ffImportOrderEvents = events;
      window.chrome.runtime.sendMessage = (msg) => {
        events.push(`sendMessage:${msg?.type ?? "unknown"}`);
      };
      window.chrome.permissions.request = () => {
        events.push("permissions.request");
        return new Promise(() => {});
      };
    });
    await backupPage.locator("button.btn-primary", { hasText: /Import/i }).click();
    const ffImportEvents = await backupPage.evaluate(() => window.__ffImportOrderEvents);
    assert.deepEqual(
      ffImportEvents,
      ["sendMessage:FME_APPLY_BACKUP", "permissions.request"],
      `Expected FME_APPLY_BACKUP synchronously before permissions.request, got ${JSON.stringify(ffImportEvents)}`,
    );
    assert.deepEqual(backupErrors, [], `Unexpected backup import errors: ${backupErrors.join("; ")}`);
    await backupCtx.close();
    console.log("✓ Firefox Backup JSON Choose File & popup-safe import handoff tests passed");

    // 3. Inline Email Field Helper (content.js) inside Gecko
    const inlineCtx = await browser.newContext({ viewport: { width: 900, height: 650 } });
    const inlinePage = await inlineCtx.newPage();
    const inlineErrors = [];
    inlinePage.on("pageerror", (e) => inlineErrors.push(e.message));
    inlinePage.on("console", (msg) => {
      if (msg.type() === "error") inlineErrors.push(msg.text());
    });

    const enMessages = JSON.parse(
      readFileSync(path.join(repoRoot, "public", "_locales", "en", "messages.json"), "utf8"),
    );

    await inlinePage.addInitScript(({ messages }) => {
      window.chrome = {
        i18n: {
          getMessage(key, subs) {
            const entry = messages[key];
            if (!entry) return "";
            const arr = subs === undefined ? [] : Array.isArray(subs) ? subs : [subs];
            return entry.message.replace(/\$\$|\$([1-9])/g, (m, idx) =>
              m === "$$" ? "$" : (arr[Number(idx) - 1] ?? ""),
            );
          },
          getUILanguage: () => "en-US",
        },
        runtime: {
          lastError: undefined,
          sendMessage(msg, cb) {
            if (msg.type === "FME_GET_INLINE_CONTEXT") {
              cb({
                ok: true,
                enabled: true,
                showExisting: true,
                autoPrefixAddresses: false,
                theme: "dark",
                siteDomain: "example.org",
                siteOrigin: "https://example.org",
                suggestedDescription: "Example",
                accounts: [
                  {
                    id: "acc-1",
                    label: "Personal",
                    username: "alex@example.com",
                    defaultMaskDomain: "example.com",
                  },
                ],
                selectedAccountId: "acc-1",
                existingMasks: [
                  {
                    id: "m-1",
                    email: "calm.river42@example.com",
                    description: "Example",
                    forDomain: "https://example.org",
                    accountId: "acc-1",
                    accountLabel: "Personal",
                  },
                ],
              });
              return;
            }
            if (msg.type === "FME_CREATE_MASKED_EMAIL") {
              cb({
                ok: true,
                email: "fresh.pine99@example.com",
                accountId: "acc-1",
                accountLabel: "Personal",
                description: msg.description,
                forDomain: msg.forDomain,
              });
            }
          },
        },
      };
    }, { messages: enMessages });

    await inlinePage.goto(`${baseUrl}/mock-signup`, { waitUntil: "domcontentloaded" });

    const contentCode = readFileSync(path.join(distDir, "content.js"), "utf8");
    // Expose closed shadow root in test harness by intercepting attachShadow
    await inlinePage.evaluate(() => {
      const orig = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (init) {
        const root = orig.call(this, { ...init, mode: "open" });
        return root;
      };
    });
    await inlinePage.addScriptTag({ content: contentCode });

    await inlinePage.locator("#signup-email").click();
    await inlinePage.waitForSelector('[data-fme-inline-host="true"]', { state: "attached" });
    await inlinePage.waitForFunction(() => {
      const root = document.querySelector('[data-fme-inline-host="true"]')?.shadowRoot;
      return Boolean(root?.querySelector(".fme-menu-create-btn"));
    });

    // Stage 1: verify existing mask and Create button render with SVG icons (createElementNS)
    const stage1 = await inlinePage.evaluate(() => {
      const host = document.querySelector('[data-fme-inline-host="true"]');
      const root = host?.shadowRoot;
      return {
        svgCount: root?.querySelectorAll("svg").length ?? 0,
        text: root?.textContent ?? "",
      };
    });
    assert.ok(stage1.svgCount >= 2, `Expected SVG icons in inline menu, got ${stage1.svgCount}`);
    assert.ok(stage1.text.includes("calm.river42@example.com"));
    assert.ok(stage1.text.includes("Create new masked email"));

    // Click "Create new masked email" -> Stage 2 form -> Create & Fill
    await inlinePage.evaluate(() => {
      const root = document.querySelector('[data-fme-inline-host="true"]')?.shadowRoot;
      root?.querySelector(".fme-menu-create-btn")?.click();
    });
    await inlinePage.waitForTimeout(100);
    await inlinePage.evaluate(() => {
      const root = document.querySelector('[data-fme-inline-host="true"]')?.shadowRoot;
      root?.querySelector('button[type="submit"]')?.click();
    });

    await inlinePage.waitForFunction(
      () => document.getElementById("signup-email")?.value === "fresh.pine99@example.com",
    );

    assert.deepEqual(inlineErrors, [], `Unexpected Firefox inline helper errors: ${inlineErrors.join("; ")}`);
    await inlineCtx.close();
    console.log("✓ Firefox inline Email Field Helper (content.js) tests passed");

    // 4. Inline pill -> popover opening morph animation regression test (no capsule bulge)
    const morphCtx = await browser.newContext({ viewport: { width: 900, height: 650 } });
    const morphPage = await morphCtx.newPage();
    const morphErrors = [];
    morphPage.on("pageerror", (e) => morphErrors.push(e.message));
    morphPage.on("console", (msg) => {
      if (msg.type() === "error") morphErrors.push(msg.text());
    });

    await morphPage.addInitScript(({ messages }) => {
      window.chrome = {
        i18n: {
          getMessage(key, subs) {
            const entry = messages[key];
            if (!entry) return "";
            const arr = subs === undefined ? [] : Array.isArray(subs) ? subs : [subs];
            return entry.message.replace(/\$\$|\$([1-9])/g, (m, idx) =>
              m === "$$" ? "$" : (arr[Number(idx) - 1] ?? ""),
            );
          },
          getUILanguage: () => "en-US",
        },
        runtime: {
          lastError: undefined,
          sendMessage(msg, cb) {
            if (msg.type === "FME_GET_INLINE_CONTEXT") {
              cb({
                ok: true,
                enabled: true,
                showExisting: true,
                autoPrefixAddresses: false,
                theme: "dark",
                siteDomain: "developer.mozilla.org",
                siteOrigin: "https://developer.mozilla.org",
                suggestedDescription: "Mozilla",
                accounts: [
                  {
                    id: "acc-1",
                    label: "Personal",
                    username: "alex@example.com",
                    defaultMaskDomain: "example.com",
                  },
                ],
                selectedAccountId: "acc-1",
                existingMasks: [],
              });
            }
          },
        },
      };
    }, { messages: enMessages });

    await morphPage.goto(`${baseUrl}/mock-signup`, { waitUntil: "domcontentloaded" });
    await morphPage.evaluate(() => {
      const orig = Element.prototype.attachShadow;
      Element.prototype.attachShadow = function (init) {
        return orig.call(this, { ...init, mode: "open" });
      };
    });
    await morphPage.addScriptTag({ content: contentCode });

    await morphPage.locator("#signup-email").click();
    await morphPage.waitForFunction(() => {
      const root = document.querySelector('[data-fme-inline-host="true"]')?.shadowRoot;
      return Boolean(root?.querySelector(".fme-pill-trigger"));
    });

    const morphCheck = await morphPage.evaluate(() => {
      const root = document.querySelector('[data-fme-inline-host="true"]').shadowRoot;
      const pill = root.querySelector(".fme-pill");
      const pillHeight = pill.getBoundingClientRect().height;
      const maxAllowedRadius = Math.ceil(pillHeight / 2) + 1;

      root.querySelector(".fme-pill-trigger").click();
      const popover = root.querySelector(".fme-popover");
      const anims = popover.getAnimations();
      const morphAnim = anims.find((anim) => {
        const kf = anim.effect?.getKeyframes?.() ?? [];
        return kf.some((frame) => "borderRadius" in frame || "borderTopLeftRadius" in frame);
      });
      if (!morphAnim) {
        return { found: false, pillHeight, maxAllowedRadius, samples: [] };
      }

      morphAnim.pause();
      const samples = [];
      for (const tMs of [0, 25, 50, 100, 150, 200]) {
        morphAnim.currentTime = tMs;
        const style = getComputedStyle(popover);
        samples.push({
          tMs,
          radius: parseFloat(style.borderTopLeftRadius),
          width: parseFloat(style.width),
          height: parseFloat(style.height),
        });
      }
      morphAnim.play();
      return { found: true, pillHeight, maxAllowedRadius, samples };
    });

    assert.equal(morphCheck.found, true, "Expected pill -> popover morph animation");
    for (const sample of morphCheck.samples) {
      assert.ok(
        sample.radius >= 9.5 && sample.radius <= morphCheck.maxAllowedRadius,
        `At ${sample.tMs}ms, borderRadius was ${sample.radius}px (expected 10..${morphCheck.maxAllowedRadius}px; no capsule bulge)`,
      );
    }
    assert.deepEqual(morphErrors, [], `Unexpected Firefox morph errors: ${morphErrors.join("; ")}`);
    await morphCtx.close();
    console.log("✓ Firefox inline pill -> popover morph animation check passed (no capsule bulge)");
  } finally {
    await browser.close();
  }
}

async function main() {
  verifyStaticBundle();
  const { server, baseUrl } = await startStaticServer(distDir);
  try {
    await runFirefoxUiTests(baseUrl);
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
