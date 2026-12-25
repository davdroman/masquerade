import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist-chrome");
const outDir = path.join(repoRoot, ".screenshots");
const verifyOnly = process.argv.includes("--verify-only");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

const MOCK_ACCOUNTS = [
  {
    id: "acc-personal",
    label: "Personal",
    username: "alex@example.com",
    apiToken: "fmu1-mock-personal-token",
    jmapAccountId: "u1001personal",
    apiUrl: "https://api.fastmail.com/jmap/api/",
    addedAt: "2025-01-15T10:00:00Z",
    defaultMaskDomain: "example.com",
  },
  {
    id: "acc-work",
    label: "Work",
    username: "alex@acme.example",
    apiToken: "fmu1-mock-work-token",
    jmapAccountId: "u2002work",
    apiUrl: "https://api.fastmail.com/jmap/api/",
    addedAt: "2025-02-01T09:00:00Z",
    defaultMaskDomain: "acme.example",
  },
];

const MOCK_MASKS_BY_JMAP_ACCOUNT = {
  u1001personal: [
    {
      id: "mask-github",
      email: "github.cobalt48@example.com",
      state: "enabled",
      forDomain: "https://github.com",
      description: "GitHub",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-11-20T14:22:00Z",
      lastMessageAt: "2026-12-10T09:15:00Z",
    },
    {
      id: "mask-raycast",
      email: "raycast.spark73@example.com",
      state: "pending",
      forDomain: "https://raycast.com",
      description: "Raycast Pro",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-12-14T20:05:00Z",
      lastMessageAt: null,
    },
    {
      id: "mask-stripe",
      email: "stripe.meadow19@example.com",
      state: "enabled",
      forDomain: "https://stripe.com",
      description: "Stripe Billing",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-11-02T11:10:00Z",
      lastMessageAt: "2026-12-08T18:40:00Z",
    },
    {
      id: "mask-figma",
      email: "figma.quartz61@example.com",
      state: "disabled",
      forDomain: "https://figma.com",
      description: "Figma Community",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-08-19T16:30:00Z",
      lastMessageAt: "2026-09-01T12:00:00Z",
    },
    {
      id: "mask-notion",
      email: "notion.breeze04@example.com",
      state: "deleted",
      forDomain: "https://notion.so",
      description: "Old Notion Workspace",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2025-10-05T08:45:00Z",
      lastMessageAt: "2025-11-12T07:20:00Z",
    },
  ],
  u2002work: [
    {
      id: "mask-linear",
      email: "linear.orbit52@acme.example",
      state: "enabled",
      forDomain: "https://linear.app",
      description: "Linear Engineering",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-12-01T10:00:00Z",
      lastMessageAt: "2026-12-13T15:25:00Z",
    },
    {
      id: "mask-slack",
      email: "slack.harbor88@acme.example",
      state: "enabled",
      forDomain: "https://slack.com",
      description: "Slack Partner Channels",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-10-14T13:15:00Z",
      lastMessageAt: "2026-12-12T11:50:00Z",
    },
    {
      id: "mask-vercel",
      email: "vercel.prism37@acme.example",
      state: "enabled",
      forDomain: "https://vercel.com",
      description: "Vercel Deployments",
      url: null,
      createdBy: "Masquerade",
      createdAt: "2026-09-22T17:00:00Z",
      lastMessageAt: "2026-12-11T22:10:00Z",
    },
  ],
};

const GITHUB_EXISTING_MASKS = [
  {
    id: "mask-github",
    email: "github.cobalt48@example.com",
    description: "GitHub",
    forDomain: "https://github.com",
    accountId: "acc-personal",
    accountLabel: "Personal",
  },
];

function assert(condition, message) {
  if (!condition) {
    throw new Error(`UI assertion failed: ${message}`);
  }
}

const MOCK_FAVICON_PROBE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><circle cx="16" cy="16" r="10" fill="none" stroke="#888" stroke-width="2"/></svg>`;

const MOCK_FAVICON_SVGS = {
  "github.com": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#24292f"/><path fill="#ffffff" fill-rule="evenodd" d="M16 6.2c-5.5 0-10 4.5-10 10 0 4.4 2.9 8.2 6.8 9.5.5.1.7-.2.7-.5v-1.8c-2.8.6-3.4-1.2-3.4-1.2-.5-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.5 2.3 1.1 2.9.8.1-.6.3-1.1.6-1.3-2.2-.3-4.6-1.1-4.6-4.9 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.6 0 0 .8-.3 2.8 1 .8-.2 1.7-.3 2.5-.3s1.7.1 2.5.3c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.6.6.7 1 1.6 1 2.7 0 3.8-2.3 4.7-4.6 4.9.4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5 4-1.3 6.8-5.1 6.8-9.5 0-5.5-4.5-10-10-10Z"/></svg>`,
  "raycast.com": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#18181b"/><path fill="#ff6363" d="M10.1 19.6 7.5 17l1.8-1.8 2.6 2.6-1.8 1.8Zm2.3 2.3L15 24.5l1.8-1.8-2.6-2.6-1.8 1.8ZM22.2 9.8l-7.9 7.9 1.9 1.9 7.9-7.9-1.9-1.9Zm-2.9-2.3L16 10.8l1.9 1.9 3.3-3.3-1.9-1.9Zm5.2 5.2-3.3 3.3 1.9 1.9 3.3-3.3-1.9-1.9ZM11.7 12.8l-1.9 1.9 1.8 1.8 1.9-1.9-1.8-1.8Zm7.5 7.5-1.9 1.9 1.8 1.8 1.9-1.9-1.8-1.8Z"/></svg>`,
  "linear.app": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#5e6ad2"/><path fill="#ffffff" d="M7.2 18.6a9.6 9.6 0 0 0 6.2 6.2l-6.2-6.2Zm-.2-3.2 9.6 9.6c.7-.1 1.4-.3 2-.6L7.6 13.4c-.3.6-.5 1.3-.6 2Zm1.7-4.1 12 12c.5-.4 1-.9 1.4-1.4l-12-12c-.5.4-1 .9-1.4 1.4Zm3.2-2.6 11.4 11.4a9.6 9.6 0 0 0-11.4-11.4Z"/></svg>`,
  "stripe.com": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#635bff"/><path fill="#ffffff" d="M15.4 12.7c0-.8.7-1.2 1.8-1.2 1.6 0 3.6.5 5.2 1.3V8.2c-1.7-.7-3.4-1-5.2-1-4.2 0-7 2.2-7 5.9 0 5.7 7.9 4.8 7.9 7.3 0 1-.8 1.3-2 1.3-1.7 0-4-.7-5.7-1.7v4.7c2 .8 3.9 1.2 5.7 1.2 4.3 0 7.3-2.1 7.3-5.9 0-6.2-8-5.1-8-7.3Z"/></svg>`,
  "slack.com": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1a1d21"/><path fill="#e01e5a" d="M11.6 18.2a2 2 0 1 1-2-2h2v2Zm1 0a2 2 0 1 1 4 0v5a2 2 0 1 1-4 0v-5Z"/><path fill="#36c5f0" d="M13.8 11.6a2 2 0 1 1 2-2v2h-2Zm0 1a2 2 0 1 1 0 4h-5a2 2 0 1 1 0-4h5Z"/><path fill="#2eb67d" d="M20.4 13.8a2 2 0 1 1 2 2h-2v-2Zm-1 0a2 2 0 1 1-4 0v-5a2 2 0 1 1 4 0v5Z"/><path fill="#ecb22e" d="M18.2 20.4a2 2 0 1 1-2 2v-2h2Zm0-1a2 2 0 1 1 0-4h5a2 2 0 1 1 0 4h-5Z"/></svg>`,
  "vercel.com": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#111111"/><path fill="#ffffff" d="M16 8.5 24.5 23h-17L16 8.5Z"/></svg>`,
  "figma.com": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1e1e1e"/><path fill="#f24e1e" d="M12.5 13h3.5V6h-3.5a3.5 3.5 0 0 0 0 7Z"/><path fill="#ff7262" d="M16 6v7h3.5a3.5 3.5 0 0 0 0-7H16Z"/><path fill="#a259ff" d="M12.5 20h3.5v-7h-3.5a3.5 3.5 0 0 0 0 7Z"/><path fill="#1abcfe" d="M19.5 13a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7Z"/><path fill="#0acf83" d="M12.5 27a3.5 3.5 0 0 0 3.5-3.5V20h-3.5a3.5 3.5 0 0 0 0 7Z"/></svg>`,
  "notion.so": `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#ffffff"/><path fill="#191919" d="M9.5 8.5h3.3l6.2 9.4V8.5h3.5v15h-3.1l-6.4-9.7v9.7H9.5v-15Z"/></svg>`,
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
        if (reqUrl.pathname === "/_favicon" || reqUrl.pathname === "/_favicon/") {
          const pageUrlParam = reqUrl.searchParams.get("pageUrl") ?? "";
          let host = "";
          try {
            host = new URL(pageUrlParam).hostname.toLowerCase().replace(/^www\./, "");
          } catch {
            host = "";
          }
          const svg = MOCK_FAVICON_SVGS[host] ?? MOCK_FAVICON_PROBE_SVG;
          res.writeHead(200, { "Content-Type": "image/svg+xml; charset=utf-8" });
          res.end(svg);
          return;
        }
        let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, "");
        if (!relPath) relPath = "popup.html";

        const filePath = path.resolve(rootDir, relPath);
        if (!filePath.startsWith(rootDir + path.sep) && filePath !== rootDir) {
          res.writeHead(403);
          res.end("Forbidden");
          return;
        }

        const fileStat = await stat(filePath).catch(() => null);
        if (!fileStat || !fileStat.isFile()) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
        const body = await readFile(filePath);
        res.writeHead(200, { "Content-Type": contentType });
        res.end(body);
      } catch (err) {
        res.writeHead(500);
        res.end(String(err));
      }
    });

    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr === "string") {
        reject(new Error("Failed to bind static server port."));
        return;
      }
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function installChromeMock(config) {
  const store = {
    fastmail_accounts: structuredClone(config.accounts),
    extension_settings: structuredClone(config.settings),
  };
  if (config.selectedAccountId !== null && config.selectedAccountId !== undefined) {
    store.selected_account_id = config.selectedAccountId;
  }
  if (config.inlineHelperPromptState !== undefined) {
    store.inline_helper_prompt_state = config.inlineHelperPromptState;
  }

  const storageListeners = new Set();
  const noopEvent = () => ({
    addListener() {},
    removeListener() {},
    hasListener() {
      return false;
    },
  });

  function emitStorageChanges(changes) {
    if (Object.keys(changes).length === 0) return;
    for (const listener of storageListeners) {
      try {
        listener(changes, "local");
      } catch {
        // Ignore listener errors in mock harness.
      }
    }
  }

  window.chrome = {
    runtime: {
      getURL(p) {
        return new URL(String(p).replace(/^\/+/, ""), `${window.location.origin}/`).toString();
      },
    },
    storage: {
      local: {
        async get(keys) {
          if (keys === null || keys === undefined) {
            return structuredClone(store);
          }
          if (typeof keys === "string") {
            return keys in store ? { [keys]: structuredClone(store[keys]) } : {};
          }
          if (Array.isArray(keys)) {
            const out = {};
            for (const key of keys) {
              if (key in store) out[key] = structuredClone(store[key]);
            }
            return out;
          }
          const out = {};
          for (const [key, fallback] of Object.entries(keys)) {
            out[key] = key in store ? structuredClone(store[key]) : fallback;
          }
          return out;
        },
        async set(items) {
          const changes = {};
          for (const [key, value] of Object.entries(items)) {
            changes[key] = {
              oldValue: key in store ? structuredClone(store[key]) : undefined,
              newValue: structuredClone(value),
            };
            store[key] = structuredClone(value);
          }
          emitStorageChanges(changes);
        },
        async remove(keys) {
          const list = Array.isArray(keys) ? keys : [keys];
          const changes = {};
          for (const key of list) {
            if (key in store) {
              changes[key] = { oldValue: structuredClone(store[key]), newValue: undefined };
              delete store[key];
            }
          }
          emitStorageChanges(changes);
        },
      },
      onChanged: {
        addListener(fn) {
          storageListeners.add(fn);
        },
        removeListener(fn) {
          storageListeners.delete(fn);
        },
      },
    },
    tabs: {
      async query() {
        return config.activeTabUrl
          ? [{ id: 1, active: true, url: config.activeTabUrl }]
          : [];
      },
      async create(opts) {
        window.__mockCreatedTabUrls = window.__mockCreatedTabUrls ?? [];
        window.__mockCreatedTabUrls.push(opts?.url ?? "");
        return { id: 2, url: opts?.url ?? "" };
      },
      onActivated: noopEvent(),
      onUpdated: noopEvent(),
    },
    windows: {
      WINDOW_ID_NONE: -1,
      async getCurrent() {
        return { id: 1 };
      },
      onFocusChanged: noopEvent(),
    },
    action: {
      async setPopup() {},
      async openPopup() {},
    },
    sidePanel: {
      async setPanelBehavior() {},
      async open() {},
    },
    commands: (() => {
      let currentShortcut = config.shortcut !== undefined ? config.shortcut : "⇧⌘M";
      const commandListeners = new Set();
      const api = {
        async getAll() {
          return [
            {
              name: "_execute_action",
              description: "Open or close Masquerade",
              shortcut: currentShortcut,
            },
          ];
        },
      };
      if (config.supportsCommandUpdate) {
        api.update = async (details) => {
          const oldShortcut = currentShortcut;
          currentShortcut = details?.shortcut ?? "";
          window.__mockCommandUpdates = window.__mockCommandUpdates ?? [];
          window.__mockCommandUpdates.push(details);
          for (const fn of commandListeners) {
            fn({ name: details.name, oldShortcut, newShortcut: currentShortcut });
          }
        };
        api.reset = async (name) => {
          const oldShortcut = currentShortcut;
          currentShortcut = "";
          for (const fn of commandListeners) {
            fn({ name, oldShortcut, newShortcut: "" });
          }
        };
        api.onChanged = {
          addListener(fn) {
            commandListeners.add(fn);
          },
          removeListener(fn) {
            commandListeners.delete(fn);
          },
        };
      }
      return api;
    })(),
    permissions: {
      async contains() {
        return Boolean(config.settings?.inlineEmailHelper);
      },
      async request() {
        return true;
      },
      async remove() {
        return true;
      },
      onRemoved: noopEvent(),
    },
    scripting: {
      async getRegisteredContentScripts() {
        return [];
      },
      async registerContentScripts() {},
      async updateContentScripts() {},
      async unregisterContentScripts() {},
      async executeScript() {
        return [];
      },
    },
  };

  if (!navigator.clipboard) {
    Object.defineProperty(navigator, "clipboard", {
      value: { async writeText() {} },
      configurable: true,
    });
  }
}

async function attachOfflineRoutes(page) {
  await page.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.hostname === "127.0.0.1" || url.hostname === "localhost") {
      await route.continue();
      return;
    }

    if (
      url.protocol === "https:" &&
      (url.hostname === "api.fastmail.com" || url.hostname === "jmap.fastmail.com")
    ) {
      if (request.method() === "POST") {
        let payload = {};
        try {
          payload = request.postDataJSON() ?? {};
        } catch {
          payload = {};
        }

        const methodCalls = Array.isArray(payload.methodCalls) ? payload.methodCalls : [];
        const methodResponses = methodCalls.map(([name, args, callId]) => {
          const accountId = typeof args?.accountId === "string" ? args.accountId : "";
          if (name === "MaskedEmail/get") {
            const list = MOCK_MASKS_BY_JMAP_ACCOUNT[accountId] ?? [];
            return [
              "MaskedEmail/get",
              {
                accountId,
                state: "mock-state-1",
                list,
                notFound: [],
              },
              callId,
            ];
          }
          return ["error", { type: "unknownMethod", description: `Unmocked JMAP method: ${name}` }, callId];
        });

        await route.fulfill({
          status: 200,
          contentType: "application/json; charset=utf-8",
          body: JSON.stringify({ methodResponses }),
        });
        return;
      }

      await route.fulfill({
        status: 200,
        contentType: "application/json; charset=utf-8",
        body: JSON.stringify({
          username: "alex@example.com",
          apiUrl: "https://api.fastmail.com/jmap/api/",
          primaryAccounts: {
            "https://www.fastmail.com/dev/maskedemail": "u1001personal",
          },
          accounts: {
            u1001personal: { name: "alex@example.com", isPersonal: true },
          },
        }),
      });
      return;
    }

    // Enforce 100% offline execution by blocking every other external request.
    await route.abort("blockedbyclient");
  });
}

const SCENARIOS = [
  {
    name: "sidepanel-dark-unmatched.png",
    viewport: { width: 390, height: 760 },
    colorScheme: "dark",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://antigravity.google.com",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: { displayMode: "sidepanel", remoteFaviconFallback: false, theme: "system" },
    readySelector: ".mask-card",
  },
  {
    name: "sidepanel-dark-matched.png",
    viewport: { width: 390, height: 760 },
    colorScheme: "dark",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: { displayMode: "sidepanel", remoteFaviconFallback: false, theme: "system" },
    readySelector: ".mask-card.highlighted",
  },
  {
    name: "sidepanel-light-matched.png",
    viewport: { width: 390, height: 760 },
    colorScheme: "light",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: { displayMode: "sidepanel", remoteFaviconFallback: false, theme: "system" },
    readySelector: ".mask-card.highlighted",
  },
  {
    name: "popup-dark-matched.png",
    viewport: { width: 416, height: 600 },
    colorScheme: "dark",
    path: "/popup.html",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: { displayMode: "popup", remoteFaviconFallback: false, theme: "system" },
    readySelector: ".mask-card.highlighted",
  },
  {
    name: "sidepanel-dark-create.png",
    viewport: { width: 390, height: 760 },
    colorScheme: "dark",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: { displayMode: "sidepanel", remoteFaviconFallback: false, theme: "system" },
    readySelector: ".mask-card",
    async interact(page) {
      await page.getByRole("button", { name: "+ New", exact: true }).first().click();
      await page.locator("#fme-create-account").waitFor({ state: "visible" });
    },
  },
  {
    name: "sidepanel-dark-settings.png",
    viewport: { width: 390, height: 860 },
    colorScheme: "dark",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: {
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "system",
      inlineEmailHelper: true,
      inlineShowExisting: true,
    },
    readySelector: ".mask-card",
    async interact(page) {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByText("Settings & Accounts").waitFor({ state: "visible" });
      await page.locator(".shortcut-key").first().waitFor({ state: "visible" });
      const keycaps = await page.locator(".shortcut-key").allTextContents();
      assert(
        JSON.stringify(keycaps) === JSON.stringify(["⇧", "⌘", "M"]),
        `Expected dark settings shortcut keycaps ["⇧","⌘","M"], got ${JSON.stringify(keycaps)}`,
      );
    },
  },
  {
    name: "sidepanel-light-settings.png",
    viewport: { width: 390, height: 860 },
    colorScheme: "light",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: {
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "light",
      inlineEmailHelper: true,
      inlineShowExisting: true,
    },
    readySelector: ".mask-card",
    async interact(page) {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByText("Settings & Accounts").waitFor({ state: "visible" });
      await page.getByText("Site Icons via DuckDuckGo").waitFor({ state: "visible" });
      await page.locator(".shortcut-key").first().waitFor({ state: "visible" });
      const keycaps = await page.locator(".shortcut-key").allTextContents();
      assert(
        JSON.stringify(keycaps) === JSON.stringify(["⇧", "⌘", "M"]),
        `Expected light settings shortcut keycaps ["⇧","⌘","M"], got ${JSON.stringify(keycaps)}`,
      );
    },
  },
  {
    name: "sidepanel-dark-onboarding.png",
    viewport: { width: 390, height: 760 },
    colorScheme: "dark",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: [],
    selectedAccountId: null,
    settings: {
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "system",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    },
    readySelector: 'button:has-text("Connect Fastmail")',
  },
  {
    name: "sidepanel-dark-privacy-open.png",
    viewport: { width: 390, height: 860 },
    colorScheme: "dark",
    path: "/popup.html?surface=sidepanel",
    activeTabUrl: "https://github.com/settings",
    accounts: MOCK_ACCOUNTS,
    selectedAccountId: "__all__",
    settings: {
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    },
    readySelector: ".mask-card",
    async interact(page) {
      await page.getByRole("button", { name: "Settings", exact: true }).click();
      await page.getByText("Settings & Accounts").waitFor({ state: "visible" });
      await page.getByRole("button", { name: "+ Add account" }).click();
      const githubLink = page.locator(
        '.account-privacy-note a[href="https://github.com/davdroman/masquerade"]',
      );
      await githubLink.waitFor({ state: "visible" });
      await githubLink.scrollIntoViewIfNeeded();
    },
  },
];

const INLINE_SCENARIOS = [
  {
    name: "inline-dark-pill.png",
    colorScheme: "dark",
    theme: "dark",
    pageUrl: "https://github.com/signup",
    siteDomain: "github.com",
    siteOrigin: "https://github.com",
    suggestedDescription: "GitHub",
    pageTitle: "Create your account — GitHub",
    heading: "Sign up for GitHub",
    subtitle: "Start building with a free personal account.",
    existingMasks: GITHUB_EXISTING_MASKS,
    expandPopover: false,
  },
  {
    name: "inline-dark-pill-unmatched.png",
    colorScheme: "dark",
    theme: "dark",
    pageUrl: "https://app.revenuecat.com/login",
    siteDomain: "app.revenuecat.com",
    siteOrigin: "https://app.revenuecat.com",
    suggestedDescription: "RevenueCat",
    pageTitle: "Sign in — RevenueCat",
    heading: "Sign in to RevenueCat",
    subtitle: "Enter your work or personal email to continue.",
    existingMasks: [],
    expandPopover: false,
  },
  {
    name: "inline-dark-popover.png",
    colorScheme: "dark",
    theme: "dark",
    pageUrl: "https://github.com/signup",
    siteDomain: "github.com",
    siteOrigin: "https://github.com",
    suggestedDescription: "GitHub",
    pageTitle: "Create your account — GitHub",
    heading: "Sign up for GitHub",
    subtitle: "Start building with a free personal account.",
    existingMasks: GITHUB_EXISTING_MASKS,
    expandPopover: true,
  },
  {
    name: "inline-dark-popover-long-domain.png",
    colorScheme: "dark",
    theme: "dark",
    pageUrl: "https://app.revenuecat.com/login",
    siteDomain: "app.revenuecat.com",
    siteOrigin: "https://app.revenuecat.com",
    suggestedDescription: "RevenueCat",
    pageTitle: "Sign in — RevenueCat",
    heading: "Sign in to RevenueCat",
    subtitle: "Enter your work or personal email to continue.",
    existingMasks: [],
    expandPopover: true,
  },
  {
    name: "inline-light-popover.png",
    colorScheme: "light",
    theme: "light",
    pageUrl: "https://github.com/signup",
    siteDomain: "github.com",
    siteOrigin: "https://github.com",
    suggestedDescription: "GitHub",
    pageTitle: "Create your account — GitHub",
    heading: "Sign up for GitHub",
    subtitle: "Start building with a free personal account.",
    existingMasks: GITHUB_EXISTING_MASKS,
    expandPopover: true,
  },
];

function buildSignupPageHtml({ isDark, pageTitle, heading, subtitle }) {
  const bg = isDark ? "#0d1117" : "#f6f8fa";
  const cardBg = isDark ? "#161b22" : "#ffffff";
  const border = isDark ? "#30363d" : "#d0d7de";
  const text = isDark ? "#e6edf3" : "#1f2328";
  const muted = isDark ? "#8b949e" : "#656d76";
  const inputBg = isDark ? "#0d1117" : "#ffffff";
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>${pageTitle}</title>
    <style>
      * { box-sizing: border-box; }
      body {
        margin: 0;
        min-height: 100vh;
        display: flex;
        align-items: flex-start;
        justify-content: center;
        padding-top: 44px;
        background: ${bg};
        color: ${text};
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      .signup-card {
        width: 380px;
        background: ${cardBg};
        border: 1px solid ${border};
        border-radius: 12px;
        padding: 24px;
      }
      h1 { margin: 0 0 6px; font-size: 20px; font-weight: 600; }
      p { margin: 0 0 18px; font-size: 13px; color: ${muted}; }
      label { display: block; font-size: 13px; font-weight: 500; margin-bottom: 6px; }
      input {
        width: 100%;
        height: 38px;
        padding: 0 12px;
        border-radius: 6px;
        border: 1px solid ${border};
        background: ${inputBg};
        color: ${text};
        font-size: 14px;
        margin-bottom: 14px;
      }
      input:focus {
        outline: 2px solid #2f81f7;
        outline-offset: -1px;
      }
    </style>
  </head>
  <body>
    <main class="signup-card">
      <h1>${heading}</h1>
      <p>${subtitle}</p>
      <label for="email">Email address</label>
      <input id="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" placeholder="Create a password" />
    </main>
  </body>
</html>`;
}

function installInlineChromeMock(mockConfig) {
  if (mockConfig.observeClosedShadow) {
    const origAttachShadow = Element.prototype.attachShadow;
    const shadowRoots = new WeakMap();
    Element.prototype.attachShadow = function (init) {
      const root = origAttachShadow.call(this, init);
      shadowRoots.set(this, root);
      return root;
    };
    window.__getFmeShadowRoot = () => {
      const host = document.querySelector('[data-fme-inline-host="true"]');
      return host ? (shadowRoots.get(host) ?? null) : null;
    };
  }

  window.__fmeMockCreateRequests = [];

  window.chrome = {
    runtime: {
      lastError: null,
      sendMessage(message, callback) {
        if (message?.type === "FME_GET_INLINE_CONTEXT") {
          callback({
            ok: true,
            enabled: true,
            showExisting: mockConfig.showExisting ?? true,
            theme: mockConfig.theme,
            siteDomain: mockConfig.siteDomain,
            siteOrigin: mockConfig.siteOrigin,
            suggestedDescription: mockConfig.suggestedDescription,
            accounts: mockConfig.accounts.map((a) => ({
              id: a.id,
              label: a.label,
              username: a.username,
              defaultMaskDomain: a.defaultMaskDomain,
            })),
            selectedAccountId: mockConfig.selectedAccountId ?? "acc-personal",
            existingMasks: structuredClone(mockConfig.existingMasks ?? []),
          });
          return;
        }
        if (message?.type === "FME_CREATE_MASKED_EMAIL") {
          window.__fmeMockCreateRequests.push(structuredClone(message));
          const account =
            mockConfig.accounts.find((a) => a.id === message.accountId) ?? mockConfig.accounts[0];
          const domain = account?.defaultMaskDomain || "example.com";
          const prefix =
            typeof message.emailPrefix === "string" && message.emailPrefix.trim()
              ? message.emailPrefix.trim()
              : "masked";
          const email = `${prefix}.orchid42@${domain}`;
          callback({
            ok: true,
            email,
            accountId: account?.id ?? message.accountId,
            accountLabel: account?.label ?? "Personal",
            description: message.description ?? "",
            forDomain: message.forDomain ?? mockConfig.siteOrigin,
          });
          return;
        }
        callback({ ok: false, error: "Unmocked message" });
      },
    },
  };

  if (!navigator.clipboard) {
    Object.defineProperty(navigator, "clipboard", {
      value: { async writeText() {} },
      configurable: true,
    });
  }
}

async function waitForVisualStability(page) {
  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }
    const images = Array.from(document.images);
    await Promise.all(
      images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise((resolve) => {
              img.addEventListener("load", resolve, { once: true });
              img.addEventListener("error", resolve, { once: true });
            }),
      ),
    );
    const animations = typeof document.getAnimations === "function" ? [...document.getAnimations()] : [];
    const shadow = typeof window.__getFmeShadowRoot === "function" ? window.__getFmeShadowRoot() : null;
    if (shadow && typeof shadow.getAnimations === "function") {
      animations.push(...shadow.getAnimations());
    }
    await Promise.allSettled(
      animations
        .filter((a) => {
          const timing = a.effect?.getTiming?.();
          return timing && timing.iterations !== Infinity;
        })
        .map((a) => a.finished),
    );
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function waitForShadowSelector(page, selector, { visible = true, timeout = 3000 } = {}) {
  await page.waitForFunction(
    ({ sel, wantVisible }) => {
      const root = window.__getFmeShadowRoot?.();
      const el = root ? root.querySelector(sel) : null;
      if (!wantVisible) {
        return !el;
      }
      if (!el) return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    },
    { sel: selector, wantVisible: visible },
    { timeout },
  );
}

async function clickShadowElement(page, selector) {
  const rect = await page.evaluate((sel) => {
    const root = window.__getFmeShadowRoot?.();
    const el = root ? root.querySelector(sel) : null;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }, selector);
  assert(rect && rect.width > 0 && rect.height > 0, `Shadow element ${selector} not clickable`);
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
}

async function createInlineTestPage(browser, contentScriptCode, config) {
  const context = await browser.newContext({
    viewport: { width: 520, height: 640 },
    deviceScaleFactor: 2,
    colorScheme: config.colorScheme,
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (err) => pageErrors.push(err.message));

  await page.route("**/*", async (route) => {
    if (route.request().url() === config.pageUrl) {
      await route.fulfill({
        status: 200,
        contentType: "text/html; charset=utf-8",
        body: buildSignupPageHtml({
          isDark: config.colorScheme === "dark",
          pageTitle: config.pageTitle,
          heading: config.heading,
          subtitle: config.subtitle,
        }),
      });
      return;
    }
    await route.abort("blockedbyclient");
  });

  await page.addInitScript(installInlineChromeMock, {
    theme: config.theme,
    accounts: MOCK_ACCOUNTS,
    siteDomain: config.siteDomain,
    siteOrigin: config.siteOrigin,
    suggestedDescription: config.suggestedDescription,
    existingMasks: config.existingMasks,
    observeClosedShadow: config.observeClosedShadow ?? false,
  });

  await page.goto(config.pageUrl, { waitUntil: "domcontentloaded" });
  await page.addScriptTag({ content: contentScriptCode });

  return { context, page, pageErrors };
}

async function runInlineBehavioralChecks(browser, contentScriptCode) {
  // 1. Matched site: Stage 1 existing-masks dropdown, 1-click fill, Create-only popover, Back, × close, keyboard & Escape refocus
  {
    const { context, page, pageErrors } = await createInlineTestPage(browser, contentScriptCode, {
      colorScheme: "dark",
      theme: "dark",
      pageUrl: "https://github.com/signup",
      siteDomain: "github.com",
      siteOrigin: "https://github.com",
      suggestedDescription: "GitHub",
      pageTitle: "Create your account — GitHub",
      heading: "Sign up for GitHub",
      subtitle: "Start building with a free personal account.",
      existingMasks: GITHUB_EXISTING_MASKS,
      observeClosedShadow: true,
    });

    try {
      const emailInput = page.locator("#email");

      // Focus #email -> Stage 1 menu appears directly with existing mask + Create new action
      await emailInput.focus();
      await waitForShadowSelector(page, ".fme-menu");

      const stage1Info = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        const menu = root?.querySelector(".fme-menu");
        const existingRow = menu?.querySelector(".fme-existing-row");
        const createBtn = menu?.querySelector(".fme-menu-create-btn");
        return {
          hasPill: Boolean(root?.querySelector(".fme-pill")),
          existingCount: menu?.querySelectorAll(".fme-existing-row").length ?? 0,
          existingText: existingRow?.textContent?.trim() ?? "",
          createText: createBtn?.textContent?.trim() ?? "",
          createHasPopup: createBtn?.getAttribute("aria-haspopup") ?? null,
          createExpanded: createBtn?.getAttribute("aria-expanded") ?? null,
        };
      });
      assert(!stage1Info.hasPill, "Matched site should render .fme-menu instead of .fme-pill");
      assert(stage1Info.existingCount === 1, `Expected 1 existing row in Stage 1 menu, got ${stage1Info.existingCount}`);
      assert(
        stage1Info.existingText.includes("github.cobalt48@example.com") &&
          stage1Info.existingText.includes("Fill"),
        `Unexpected Stage 1 existing row text: "${stage1Info.existingText}"`,
      );
      assert(
        stage1Info.createText.includes("Create new masked email"),
        `Expected Stage 1 create action to mention "Create new masked email", got "${stage1Info.createText}"`,
      );
      assert(
        stage1Info.createHasPopup === "dialog" && stage1Info.createExpanded === "false",
        `Expected Stage 1 create button aria-haspopup="dialog" aria-expanded="false", got ${JSON.stringify(stage1Info)}`,
      );

      // Click "Create new masked email" -> opens Stage 2 Create-only popover (NO existing rows inside!)
      await clickShadowElement(page, ".fme-menu-create-btn");
      await waitForShadowSelector(page, ".fme-popover");

      const popoverInfo = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        const popover = root?.querySelector(".fme-popover");
        return {
          activeClass: root?.activeElement?.className ?? null,
          existingRowsInsidePopover: popover?.querySelectorAll(".fme-existing-row").length ?? -1,
          hasBackBtn: Boolean(popover?.querySelector(".fme-back-btn")),
        };
      });
      assert(
        popoverInfo.existingRowsInsidePopover === 0,
        `Create popover must contain ZERO .fme-existing-row elements, got ${popoverInfo.existingRowsInsidePopover}`,
      );
      assert(popoverInfo.hasBackBtn, "Create popover opened from matched site should show a Back button");
      assert(
        popoverInfo.activeClass === "fme-popover",
        `Expected mouse open to focus .fme-popover, got "${popoverInfo.activeClass}"`,
      );

      // Click Back button -> returns cleanly to Stage 1 menu
      await clickShadowElement(page, ".fme-back-btn");
      await waitForShadowSelector(page, ".fme-menu");
      await waitForShadowSelector(page, ".fme-popover", { visible: false });

      // Open Create popover again -> click × close -> click #email -> Stage 1 menu reappears
      await clickShadowElement(page, ".fme-menu-create-btn");
      await waitForShadowSelector(page, ".fme-popover");

      await clickShadowElement(page, ".fme-close-btn");
      await waitForShadowSelector(page, ".fme-popover", { visible: false });
      await waitForShadowSelector(page, ".fme-menu", { visible: false });

      await emailInput.click();
      await waitForShadowSelector(page, ".fme-menu");

      // Keyboard navigation in Stage 1 dropdown: ArrowDown -> existing row -> ArrowDown -> create btn -> ArrowUp -> existing row
      await page.keyboard.press("ArrowDown");
      const firstNavClass = await page.evaluate(
        () => window.__getFmeShadowRoot?.()?.activeElement?.className ?? null,
      );
      assert(
        firstNavClass === "fme-existing-row",
        `Expected ArrowDown from #email to focus .fme-existing-row, got "${firstNavClass}"`,
      );

      await page.keyboard.press("ArrowDown");
      const secondNavClass = await page.evaluate(
        () => window.__getFmeShadowRoot?.()?.activeElement?.className ?? null,
      );
      assert(
        secondNavClass === "fme-menu-create-btn",
        `Expected second ArrowDown to focus .fme-menu-create-btn, got "${secondNavClass}"`,
      );

      await page.keyboard.press("ArrowUp");
      const upNavClass = await page.evaluate(
        () => window.__getFmeShadowRoot?.()?.activeElement?.className ?? null,
      );
      assert(
        upNavClass === "fme-existing-row",
        `Expected ArrowUp to return focus to .fme-existing-row, got "${upNavClass}"`,
      );

      // Activate "Create new masked email" via keyboard -> opens Create popover & focuses #fme-inline-desc
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await waitForShadowSelector(page, ".fme-popover");
      const keyboardCreateFocusId = await page.evaluate(
        () => window.__getFmeShadowRoot?.()?.activeElement?.id ?? null,
      );
      assert(
        keyboardCreateFocusId === "fme-inline-desc",
        `Expected keyboard Create activation to focus #fme-inline-desc, got "${keyboardCreateFocusId}"`,
      );

      // Escape refocus regression from Stage 2 popover
      await page.keyboard.press("Escape");
      await waitForShadowSelector(page, ".fme-popover", { visible: false });
      await page.waitForTimeout(150);

      const stateAfterEscape = await page.evaluate(() => ({
        activeId: document.activeElement?.id ?? null,
        hasMenu: Boolean(window.__getFmeShadowRoot?.()?.querySelector(".fme-menu")),
        hasPopover: Boolean(window.__getFmeShadowRoot?.()?.querySelector(".fme-popover")),
      }));
      assert(
        stateAfterEscape.activeId === "email",
        `Expected focus to return to #email after Escape, got ${stateAfterEscape.activeId}`,
      );
      assert(!stateAfterEscape.hasMenu, "Menu should not immediately reopen after Escape");
      assert(!stateAfterEscape.hasPopover, "Popover should remain closed after Escape");

      await emailInput.evaluate((el) => el.blur());
      await emailInput.focus();
      await waitForShadowSelector(page, ".fme-menu");

      // Escape from focused Stage 1 menu row -> hides cleanly and refocuses #email without reopening
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Escape");
      await waitForShadowSelector(page, ".fme-menu", { visible: false });
      await page.waitForTimeout(150);

      const stateAfterMenuEscape = await page.evaluate(() => ({
        activeId: document.activeElement?.id ?? null,
        hasMenu: Boolean(window.__getFmeShadowRoot?.()?.querySelector(".fme-menu")),
      }));
      assert(
        stateAfterMenuEscape.activeId === "email",
        `Expected focus to return to #email after Stage 1 menu Escape, got ${stateAfterMenuEscape.activeId}`,
      );
      assert(!stateAfterMenuEscape.hasMenu, "Menu should not immediately reopen after Stage 1 Escape");

      // Refocus #email -> 1-click fill directly from Stage 1 existing row -> fills #email & shows toast
      await emailInput.evaluate((el) => el.blur());
      await emailInput.focus();
      await waitForShadowSelector(page, ".fme-menu");

      await clickShadowElement(page, ".fme-existing-row");
      await page.waitForFunction(
        () => document.querySelector("#email")?.value === "github.cobalt48@example.com",
        null,
        { timeout: 3000 },
      );
      await waitForShadowSelector(page, ".fme-menu", { visible: false });
      await waitForShadowSelector(page, ".fme-toast");

      const fillToastText = await page.evaluate(
        () => window.__getFmeShadowRoot?.()?.querySelector(".fme-toast")?.textContent ?? "",
      );
      assert(
        fillToastText.includes("github.cobalt48@example.com"),
        `Expected toast after 1-click fill to show existing mask, got "${fillToastText}"`,
      );

      // Clearing the filled email field while focused should immediately reopen the Stage 1 prompt
      await emailInput.fill("");
      await waitForShadowSelector(page, ".fme-menu");

      assert(pageErrors.length === 0, `Page errors during matched Stage 1/2 checks: ${pageErrors.join("; ")}`);
      console.log(
        "Verified matched Stage 1 menu (1-click fill, clear-to-reopen, keyboard nav), Create-only popover, Back, × close, and Escape refocus",
      );
    } finally {
      await context.close();
    }
  }

  // 2. Unmatched pill, keyboard ArrowDown, long domain badge non-truncation, and Create & Fill flow
  {
    const { context, page, pageErrors } = await createInlineTestPage(browser, contentScriptCode, {
      colorScheme: "dark",
      theme: "dark",
      pageUrl: "https://app.revenuecat.com/login",
      siteDomain: "app.revenuecat.com",
      siteOrigin: "https://app.revenuecat.com",
      suggestedDescription: "RevenueCat",
      pageTitle: "Sign in — RevenueCat",
      heading: "Sign in to RevenueCat",
      subtitle: "Enter your work or personal email to continue.",
      existingMasks: [],
      observeClosedShadow: true,
    });

    try {
      const emailInput = page.locator("#email");
      await emailInput.focus();
      await waitForShadowSelector(page, ".fme-pill");

      const pillInfo = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        const pill = root?.querySelector(".fme-pill");
        const trigger = pill?.querySelector(".fme-pill-trigger");
        return {
          text: pill?.textContent?.trim() ?? "",
          hasCloseBtn: Boolean(pill?.querySelector(".fme-close-btn")),
          hasMenu: Boolean(root?.querySelector(".fme-menu")),
          hasPopup: trigger?.getAttribute("aria-haspopup") ?? null,
          expanded: trigger?.getAttribute("aria-expanded") ?? null,
        };
      });
      assert(
        pillInfo.text === "Create Masked Email",
        `Expected unmatched pill text "Create Masked Email", got "${pillInfo.text}"`,
      );
      assert(!pillInfo.hasCloseBtn, "Unmatched inline pill must not render a × close button");
      assert(!pillInfo.hasMenu, "Unmatched site must render compact pill, not .fme-menu");
      assert(
        pillInfo.hasPopup === "dialog" && pillInfo.expanded === "false",
        `Expected pill trigger aria-haspopup="dialog" aria-expanded="false", got ${JSON.stringify(pillInfo)}`,
      );

      // Keyboard ArrowDown on unmatched pill -> opens Create popover & focuses #fme-inline-desc
      await page.keyboard.press("ArrowDown");
      await waitForShadowSelector(page, ".fme-popover");
      const arrowDownFocusId = await page.evaluate(
        () => window.__getFmeShadowRoot?.()?.activeElement?.id ?? null,
      );
      assert(
        arrowDownFocusId === "fme-inline-desc",
        `Expected ArrowDown on unmatched pill to focus #fme-inline-desc, got "${arrowDownFocusId}"`,
      );

      await page.keyboard.press("Escape");
      await waitForShadowSelector(page, ".fme-popover", { visible: false });
      await emailInput.evaluate((el) => el.blur());
      await emailInput.focus();
      await waitForShadowSelector(page, ".fme-pill");

      // Mouse click on unmatched pill -> opens Create-only popover without Back button
      await clickShadowElement(page, ".fme-pill-trigger");
      await waitForShadowSelector(page, ".fme-popover");
      await waitForVisualStability(page);

      // Verify long domain header badge does not truncate & popover has no existing rows or back button
      const badgeMetrics = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        const badge = root?.querySelector(".fme-site-badge");
        const popover = root?.querySelector(".fme-popover");
        if (!badge || !popover) return null;
        return {
          text: badge.textContent?.trim() ?? "",
          badgeScrollWidth: badge.scrollWidth,
          badgeClientWidth: badge.clientWidth,
          popoverScrollWidth: popover.scrollWidth,
          popoverClientWidth: popover.clientWidth,
          existingRowsInsidePopover: popover.querySelectorAll(".fme-existing-row").length,
          hasBackBtn: Boolean(popover.querySelector(".fme-back-btn")),
          activeClass: root?.activeElement?.className ?? null,
        };
      });
      assert(badgeMetrics !== null, "Site badge or popover missing in long-domain check");
      assert(
        badgeMetrics.text === "app.revenuecat.com",
        `Expected site badge "app.revenuecat.com", got "${badgeMetrics.text}"`,
      );
      assert(
        badgeMetrics.badgeScrollWidth <= badgeMetrics.badgeClientWidth,
        `Long domain badge truncated: scrollWidth (${badgeMetrics.badgeScrollWidth}) > clientWidth (${badgeMetrics.badgeClientWidth})`,
      );
      assert(
        badgeMetrics.popoverScrollWidth <= badgeMetrics.popoverClientWidth,
        `Popover overflowed horizontally: scrollWidth (${badgeMetrics.popoverScrollWidth}) > clientWidth (${badgeMetrics.popoverClientWidth})`,
      );
      assert(
        badgeMetrics.existingRowsInsidePopover === 0,
        `Unmatched Create popover must have ZERO .fme-existing-row elements, got ${badgeMetrics.existingRowsInsidePopover}`,
      );
      assert(
        !badgeMetrics.hasBackBtn,
        "Unmatched Create popover must not show a Back button when no existing masks exist",
      );
      assert(
        badgeMetrics.activeClass === "fme-popover",
        `Expected mouse open on unmatched pill to focus .fme-popover, got "${badgeMetrics.activeClass}"`,
      );

      // Fill prefix and submit Create & Fill
      await clickShadowElement(page, "#fme-inline-prefix");
      await page.keyboard.type("billing");

      const previewText = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        return root?.querySelector(".fme-hint")?.textContent?.trim() ?? "";
      });
      assert(
        previewText.includes("billing.1234@example.com"),
        `Expected prefix preview to include billing.1234@example.com, got "${previewText}"`,
      );

      await clickShadowElement(page, ".fme-btn-primary");
      await page.waitForFunction(
        () => document.querySelector("#email")?.value === "billing.orchid42@example.com",
        null,
        { timeout: 3000 },
      );

      await waitForShadowSelector(page, ".fme-popover", { visible: false });
      await waitForShadowSelector(page, ".fme-toast");

      const createCheck = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        return {
          filledValue: document.querySelector("#email")?.value ?? "",
          toastText: root?.querySelector(".fme-toast")?.textContent ?? "",
          requests: window.__fmeMockCreateRequests ?? [],
        };
      });
      assert(
        createCheck.filledValue === "billing.orchid42@example.com",
        `Expected #email to be filled with created mask, got "${createCheck.filledValue}"`,
      );
      assert(
        createCheck.toastText.includes("billing.orchid42@example.com"),
        `Expected toast to display created email, got "${createCheck.toastText}"`,
      );
      assert(createCheck.requests.length === 1, `Expected 1 create request, got ${createCheck.requests.length}`);
      assert(
        createCheck.requests[0].emailPrefix === "billing" &&
          createCheck.requests[0].forDomain === "https://app.revenuecat.com",
        `Unexpected create payload: ${JSON.stringify(createCheck.requests[0])}`,
      );

      assert(
        pageErrors.length === 0,
        `Page errors during long-domain & Create & Fill checks: ${pageErrors.join("; ")}`,
      );
      console.log("Verified unmatched pill, ArrowDown open, long domain non-truncation, and Create & Fill flow");
    } finally {
      await context.close();
    }
  }

  // 3. Short cross-origin iframe delegation (unclipped top-frame popover + bottom-right top-frame toast + fallback)
  {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 },
      colorScheme: "dark",
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    try {
      await page.route("https://*.example.test/**", (route) => {
        const url = route.request().url();
        if (url.startsWith("https://auth.example.test/")) {
          return route.fulfill({
            status: 200,
            contentType: "text/html; charset=utf-8",
            body: `<!doctype html><html><body style="margin:0;padding:12px;">
              <form>
                <input id="iframe-email" type="email" autocomplete="email" placeholder="Email" />
                <input id="iframe-password" type="password" />
              </form>
            </body></html>`,
          });
        }
        return route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: `<!doctype html><html><body style="margin:0;padding:40px;height:1800px;">
            <h1>Free Trial Signup</h1>
            <iframe id="signup-frame" src="https://auth.example.test/form" style="width:420px;height:150px;border:2px solid #555;"></iframe>
          </body></html>`,
        });
      });

      const frameIds = new Map();
      const framesById = new Map();
      let relayTopReachable = true;
      let recoveryPending = false;

      await page.exposeBinding("__fmeBgRelay", async (source, msg) => {
        const senderFrameId = frameIds.get(source.frame) ?? 0;
        if (msg?.type === "FME_GET_INLINE_CONTEXT") {
          return {
            ok: true,
            enabled: true,
            showExisting: true,
            autoPrefixAddresses: false,
            theme: "dark",
            siteDomain: "example.test",
            siteOrigin: "https://www.example.test",
            suggestedDescription: "Example",
            accounts: MOCK_ACCOUNTS.map((a) => ({
              id: a.id,
              label: a.label,
              username: a.username,
              defaultMaskDomain: a.defaultMaskDomain,
            })),
            selectedAccountId: "acc-personal",
            existingMasks: [],
          };
        }
        if (msg?.type === "FME_CREATE_MASKED_EMAIL") {
          return {
            ok: true,
            email: "trial.orchid42@example.com",
            accountId: msg.accountId,
            accountLabel: "Personal",
            description: msg.description ?? "",
            forDomain: msg.forDomain ?? "https://www.example.test",
          };
        }
        if (msg?.type === "FME_TOP_RECOVERY_STATE") {
          recoveryPending = Boolean(msg.active);
          return { ok: true };
        }
        if (msg?.type === "FME_IFRAME_CHECK_RECOVERY") {
          return { ok: true, recoveryPending };
        }
        const deliver = async (targetId, payload) => {
          if (targetId === 0 && !relayTopReachable) return { ok: false };
          const target = framesById.get(targetId);
          if (!target) return { ok: false };
          return target.evaluate((p) => window.__dispatchFmeRuntimeMessage?.(p) ?? { ok: false }, payload);
        };
        if (msg?.type === "FME_IFRAME_SHOW_OVERLAY") {
          recoveryPending = false;
          return deliver(0, {
            type: "FME_TOP_SHOW_OVERLAY",
            sessionId: msg.sessionId,
            pingId: msg.pingId,
            sourceFrameId: senderFrameId,
            context: msg.context,
            inputVisible: msg.inputVisible,
          });
        }
        if (msg?.type === "FME_IFRAME_UPDATE_RECT") {
          return deliver(0, {
            type: "FME_TOP_UPDATE_RECT",
            sessionId: msg.sessionId,
            pingId: msg.pingId,
            sourceFrameId: senderFrameId,
            localRect: msg.localRect,
            inputVisible: msg.inputVisible,
          });
        }
        if (msg?.type === "FME_IFRAME_HIDE_OVERLAY") {
          if (!msg.onlyIfUnmounted) recoveryPending = false;
          return deliver(0, {
            type: "FME_TOP_HIDE_OVERLAY",
            sessionId: msg.sessionId,
            sourceFrameId: senderFrameId,
            onlyIfUnmounted: msg.onlyIfUnmounted,
          });
        }
        if (msg?.type === "FME_IFRAME_SUSPEND_OVERLAY") {
          recoveryPending = true;
          return deliver(0, {
            type: "FME_TOP_SUSPEND_OVERLAY",
            sessionId: msg.sessionId,
            sourceFrameId: senderFrameId,
          });
        }
        if (msg?.type === "FME_IFRAME_RECONNECT_OVERLAY") {
          if (!recoveryPending) return { ok: false };
          return deliver(0, {
            type: "FME_TOP_RECONNECT_OVERLAY",
            pingId: msg.pingId,
            sourceFrameId: senderFrameId,
            inputVisible: msg.inputVisible,
          });
        }
        if (msg?.type === "FME_IFRAME_KEY_ACTION") {
          return deliver(0, {
            type: "FME_TOP_KEY_ACTION",
            sessionId: msg.sessionId,
            sourceFrameId: senderFrameId,
            action: msg.action,
          });
        }
        if (msg?.type === "FME_TOP_RELAY_TO_CHILD") {
          if (senderFrameId !== 0) return { ok: false };
          return deliver(msg.targetFrameId, msg.payload);
        }
        return { ok: false };
      });

      await page.goto("https://www.example.test/sign-up", { waitUntil: "load" });
      const topFrame = page.mainFrame();
      const childFrame = page.frame({ url: "https://auth.example.test/form" });
      assert(childFrame, "Expected cross-origin signup iframe to load");
      frameIds.set(topFrame, 0);
      framesById.set(0, topFrame);
      frameIds.set(childFrame, 1);
      framesById.set(1, childFrame);

      for (const frame of [topFrame, childFrame]) {
        await frame.evaluate(() => {
          const origAttach = Element.prototype.attachShadow;
          const map = new WeakMap();
          Element.prototype.attachShadow = function (init) {
            const root = origAttach.call(this, init);
            map.set(this, root);
            return root;
          };
          window.__getFmeShadowRoot = () => {
            const host = document.querySelector('[data-fme-inline-host="true"]');
            return host ? (map.get(host) ?? null) : null;
          };
          const listeners = [];
          window.__dispatchFmeRuntimeMessage = (payload) => {
            let resp = null;
            for (const fn of listeners) {
              fn(payload, { id: "test-ext" }, (r) => {
                resp = r;
              });
            }
            return resp;
          };
          window.chrome = {
            runtime: {
              id: "test-ext",
              lastError: null,
              onMessage: { addListener: (fn) => listeners.push(fn) },
              sendMessage(msg, cb) {
                window.__fmeBgRelay(msg).then((res) => cb?.(res));
              },
            },
          };
        });
        await frame.addScriptTag({ content: contentScriptCode });
      }

      // Focus email input inside the 150px cross-origin iframe
      await childFrame.locator("#iframe-email").click();
      await waitForShadowSelector(page, ".fme-pill");

      const childHasHost = await childFrame.evaluate(() =>
        Boolean(document.querySelector('[data-fme-inline-host="true"]')),
      );
      assert(!childHasHost, "Expected overlay host to mount in top frame, not inside short iframe");

      // Open Create Masked Email popover in top frame and verify it is NOT clipped to the 150px iframe
      await clickShadowElement(page, ".fme-pill-trigger");
      await waitForShadowSelector(page, ".fme-popover");
      await waitForVisualStability(page);

      const popoverMetrics = await page.evaluate(() => {
        const root = window.__getFmeShadowRoot?.();
        const popover = root?.querySelector(".fme-popover");
        const body = root?.querySelector(".fme-body");
        const rect = popover?.getBoundingClientRect();
        return {
          top: rect ? Math.round(rect.top) : -1,
          height: rect ? Math.round(rect.height) : -1,
          bodyClientH: body?.clientHeight ?? -1,
          bodyScrollH: body?.scrollHeight ?? -1,
        };
      });
      assert(
        popoverMetrics.height > 200 && popoverMetrics.bodyScrollH <= popoverMetrics.bodyClientH + 1,
        `Expected unclipped top-frame popover for short iframe, got ${JSON.stringify(popoverMetrics)}`,
      );

      // Scroll top page and verify delegated popover tracks the iframe input
      await page.evaluate(() => window.scrollTo(0, 60));
      await page.waitForTimeout(80);
      const scrolledTop = await page.evaluate(() => {
        const rect = window.__getFmeShadowRoot?.()?.querySelector(".fme-popover")?.getBoundingClientRect();
        return rect ? Math.round(rect.top) : -1;
      });
      assert(
        Math.abs(scrolledTop - (popoverMetrics.top - 60)) <= 2,
        `Expected top-frame popover to track scroll (${popoverMetrics.top - 60}), got ${scrolledTop}`,
      );

      // Submit Create & Fill in top frame -> fills cross-origin iframe input and shows toast at bottom-right of top page
      await clickShadowElement(page, ".fme-btn-primary");
      await waitForShadowSelector(page, ".fme-popover", { visible: false });
      await waitForShadowSelector(page, ".fme-toast");

      const filledEmail = await childFrame.locator("#iframe-email").inputValue();
      assert(
        filledEmail === "trial.orchid42@example.com",
        `Expected iframe email to be filled, got "${filledEmail}"`,
      );

      const toastMetrics = await page.evaluate(() => {
        const rect = window.__getFmeShadowRoot?.()?.querySelector(".fme-toast")?.getBoundingClientRect();
        return rect
          ? {
              right: Math.round(rect.right),
              bottom: Math.round(rect.bottom),
              vw: window.innerWidth,
              vh: window.innerHeight,
            }
          : null;
      });
      assert(
        toastMetrics &&
          Math.abs(toastMetrics.vw - toastMetrics.right - 16) <= 2 &&
          Math.abs(toastMetrics.vh - toastMetrics.bottom - 16) <= 2,
        `Expected toast at bottom-right of top viewport (16px inset), got ${JSON.stringify(toastMetrics)}`,
      );

      const childHasToast = await childFrame.evaluate(() =>
        Boolean(window.__getFmeShadowRoot?.()?.querySelector(".fme-toast")),
      );
      assert(!childHasToast, "Toast must not render inside the short iframe when delegated to top frame");

      // Clearing the filled email input inside the iframe should reopen the delegated pill in top frame
      await childFrame.locator("#iframe-email").fill("");
      await waitForShadowSelector(page, ".fme-pill");

      // Replacing the email input node during hydration must not dismiss the delegated pill
      await childFrame.evaluate(() => {
        const oldInput = document.getElementById("iframe-email");
        const parent = oldInput.parentElement;
        oldInput.remove();
        window.setTimeout(() => {
          const fresh = document.createElement("input");
          fresh.id = "iframe-email";
          fresh.type = "email";
          fresh.autocomplete = "email";
          fresh.placeholder = "Email";
          parent.prepend(fresh);
        }, 80);
      });
      await page.waitForTimeout(420);
      const pillSurvivedSwap = await page.evaluate(() =>
        Boolean(window.__getFmeShadowRoot?.()?.querySelector(".fme-pill")),
      );
      assert(pillSurvivedSwap, "Delegated pill must survive async email <input> replacement in Chromium");

      // Fallback check: when top frame is unreachable, child iframe still falls back to local pill
      await childFrame.locator("#iframe-password").focus();
      await waitForShadowSelector(page, ".fme-pill", { visible: false });
      relayTopReachable = false;
      await childFrame.locator("#iframe-email").focus();
      await childFrame.waitForFunction(() =>
        Boolean(window.__getFmeShadowRoot?.()?.querySelector(".fme-pill")),
      );

      assert(
        pageErrors.length === 0,
        `Page errors during cross-origin iframe delegation checks: ${pageErrors.join("; ")}`,
      );
      console.log(
        "Verified short cross-origin iframe delegation (unclipped top popover, scroll tracking, bottom-right toast, clear-to-reopen, fallback)",
      );
    } finally {
      await context.close();
    }
  }
}

async function main() {
  const popupHtmlPath = path.join(distDir, "popup.html");
  if (!existsSync(popupHtmlPath)) {
    console.error(
      `Error: ${popupHtmlPath} does not exist. Build the extension first with "pnpm run build".`,
    );
    process.exit(1);
  }

  if (!verifyOnly) {
    await mkdir(outDir, { recursive: true });
  }

  const { server, baseUrl } = await startStaticServer(distDir);
  let browser;

  try {
    browser = await chromium.launch({ headless: true });

    for (const scenario of SCENARIOS) {
      const context = await browser.newContext({
        viewport: scenario.viewport,
        deviceScaleFactor: 2,
        colorScheme: scenario.colorScheme,
      });

      const page = await context.newPage();
      const pageErrors = [];
      page.on("pageerror", (err) => pageErrors.push(err.message));

      await attachOfflineRoutes(page);
      await page.addInitScript(installChromeMock, {
        accounts: scenario.accounts,
        selectedAccountId: scenario.selectedAccountId,
        settings: scenario.settings,
        activeTabUrl: scenario.activeTabUrl,
        inlineHelperPromptState: "dismissed",
      });

      await page.goto(`${baseUrl}${scenario.path}`, { waitUntil: "domcontentloaded" });
      await page.locator(scenario.readySelector).first().waitFor({ state: "visible", timeout: 10000 });

      if (scenario.interact) {
        await scenario.interact(page);
      }

      await waitForVisualStability(page);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      assert(
        overflow.scrollWidth <= overflow.innerWidth,
        `Horizontal overflow in ${scenario.name}: scrollWidth (${overflow.scrollWidth}) > innerWidth (${overflow.innerWidth})`,
      );

      if (!verifyOnly) {
        const outPath = path.join(outDir, scenario.name);
        await page.screenshot({ path: outPath });
        console.log(`Captured ${path.relative(repoRoot, outPath)}`);
      } else {
        console.log(`Verified ${scenario.name} (no horizontal overflow)`);
      }

      await context.close();

      if (pageErrors.length > 0) {
        throw new Error(`Page errors during ${scenario.name}:\n${pageErrors.join("\n")}`);
      }
    }

    const contentScriptPath = path.join(distDir, "content.js");
    assert(
      existsSync(contentScriptPath),
      `${contentScriptPath} does not exist. Build the content script first.`,
    );
    const contentScriptCode = await readFile(contentScriptPath, "utf8");

    if (!verifyOnly) {
      for (const inlineScenario of INLINE_SCENARIOS) {
        const hasExisting = (inlineScenario.existingMasks?.length ?? 0) > 0;
        const { context, page, pageErrors } = await createInlineTestPage(
          browser,
          contentScriptCode,
          { ...inlineScenario, observeClosedShadow: true },
        );

        try {
          const emailInput = page.locator("#email");
          await emailInput.focus();
          await waitForShadowSelector(page, hasExisting ? ".fme-menu" : ".fme-pill");

          if (inlineScenario.expandPopover) {
            await clickShadowElement(
              page,
              hasExisting ? ".fme-menu-create-btn" : ".fme-pill-trigger",
            );
            await waitForShadowSelector(page, ".fme-popover");
          }

          await waitForVisualStability(page);
          const outPath = path.join(outDir, inlineScenario.name);
          await page.screenshot({ path: outPath });
          console.log(`Captured ${path.relative(repoRoot, outPath)}`);
        } finally {
          await context.close();
        }

        if (pageErrors.length > 0) {
          throw new Error(`Page errors during ${inlineScenario.name}:\n${pageErrors.join("\n")}`);
        }
      }
    }

    // Regression check for content-sized extension popup hosts (e.g. Ladybird),
    // which initialize the popup view at a tiny minimum size (25x25) and size
    // the popup window to the document's laid-out width and height.
    {
      const narrowContext = await browser.newContext({
        viewport: { width: 25, height: 25 },
        colorScheme: "dark",
      });
      const narrowPage = await narrowContext.newPage();
      const narrowErrors = [];
      narrowPage.on("pageerror", (err) => narrowErrors.push(err.message));
      try {
        await narrowPage.addInitScript(installChromeMock, {
          accounts: [],
          selectedAccountId: null,
          masksByAccount: {},
          settings: {
            displayMode: "popup",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
          activeTabUrl: "https://example.com",
        });
        await narrowPage.goto(`${baseUrl}/popup.html`, { waitUntil: "networkidle" });
        await narrowPage.waitForSelector(".section-title");

        const initialMetrics = await narrowPage.evaluate(() => ({
          surface: document.documentElement.dataset.surface,
          htmlWidth: document.documentElement.getBoundingClientRect().width,
          bodyWidth: document.body.getBoundingClientRect().width,
          rootWidth: document.getElementById("root").getBoundingClientRect().width,
          bodyHeight: document.body.getBoundingClientRect().height,
        }));
        assert(
          initialMetrics.surface === "popup",
          `Expected popup surface, got "${initialMetrics.surface}"`,
        );
        assert(
          initialMetrics.htmlWidth >= 415 &&
            initialMetrics.bodyWidth >= 415 &&
            initialMetrics.rootWidth >= 415,
          `Popup must request 416px even from a 25x25 initial viewport (got html=${initialMetrics.htmlWidth}, body=${initialMetrics.bodyWidth}, root=${initialMetrics.rootWidth})`,
        );
        assert(
          initialMetrics.bodyHeight >= 440 && initialMetrics.bodyHeight <= 600,
          `Expected popup height within 440..600px, got ${initialMetrics.bodyHeight}`,
        );

        await narrowPage.setViewportSize({
          width: Math.ceil(initialMetrics.htmlWidth),
          height: Math.min(600, Math.ceil(initialMetrics.bodyHeight)),
        });
        const settled = await narrowPage.evaluate(() => {
          const title = document.querySelector(".section-title");
          const tokenInput = document.querySelector("#fme-api-token");
          const submitBtn = document.querySelector('button[type="submit"]');
          const vw = document.documentElement.clientWidth;
          return {
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: vw,
            titleRect: title?.getBoundingClientRect(),
            inputRight: tokenInput?.getBoundingClientRect().right ?? 0,
            btnRight: submitBtn?.getBoundingClientRect().right ?? 0,
          };
        });
        assert(
          settled.scrollWidth <= settled.clientWidth + 1,
          `Popup overflowed after auto-sizing (${settled.scrollWidth} > ${settled.clientWidth})`,
        );
        assert(
          settled.titleRect && settled.titleRect.width >= 200 && settled.titleRect.height <= 36,
          `Onboarding heading wrapped or collapsed unexpectedly: ${JSON.stringify(settled.titleRect)}`,
        );
        assert(
          settled.inputRight > 0 &&
            settled.inputRight <= settled.clientWidth &&
            settled.btnRight > 0 &&
            settled.btnRight <= settled.clientWidth,
          `Onboarding controls clipped (inputRight=${settled.inputRight}, btnRight=${settled.btnRight}, vw=${settled.clientWidth})`,
        );
        assert(narrowErrors.length === 0, `Errors in narrow popup check: ${narrowErrors.join("; ")}`);
        console.log("Verified content-sized popup expansion from 25x25 initial viewport (onboarding unclipped)");

        // Verify onboarding Backup JSON "Choose File" opens filechooser via click, Space, and Enter,
        // and that plaintext Import with inlineEmailHelper dispatches FME_APPLY_BACKUP synchronously
        // BEFORE requesting optional host permission (surviving popup teardown on Firefox/Ladybird).
        await narrowPage.setViewportSize({ width: 416, height: 600 });
        await narrowPage.locator("summary.prefs-summary").first().click();
        const chooseFileBtn = narrowPage.locator(".backup-file-btn");
        await chooseFileBtn.waitFor({ state: "visible" });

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
          const chooserPromise = narrowPage.waitForEvent("filechooser", { timeout: 3000 });
          if (trigger === "click") {
            await chooseFileBtn.click();
          } else {
            await chooseFileBtn.focus();
            await narrowPage.keyboard.press(trigger);
          }
          const chooser = await chooserPromise;
          await chooser.setFiles({
            name: "dummy-backup.json",
            mimeType: "application/json",
            buffer: Buffer.from(dummyBackup, "utf8"),
          });
          await narrowPage.waitForFunction(() => {
            const el = document.querySelector(".backup-textarea");
            return el && el.value.includes("masquerade-backup");
          });
          if (trigger !== "Enter") {
            await narrowPage.locator(".backup-textarea").fill("");
          }
        }

        // Spy on sendMessage vs permissions.request ordering while simulating popup close
        // (permissions.request never resolves before teardown).
        await narrowPage.evaluate(() => {
          const events = [];
          window.__importOrderEvents = events;
          window.chrome.runtime.sendMessage = (msg) => {
            events.push(`sendMessage:${msg?.type ?? "unknown"}`);
            // Do not call callback (simulates popup torn down before response arrives).
          };
          window.chrome.permissions.request = () => {
            events.push("permissions.request");
            return new Promise(() => {});
          };
        });

        await narrowPage.locator('button.btn-primary', { hasText: /Import/i }).click();
        const importEvents = await narrowPage.evaluate(() => window.__importOrderEvents);
        assert(
          importEvents[0] === "sendMessage:FME_APPLY_BACKUP" &&
            importEvents[1] === "permissions.request",
          `Expected FME_APPLY_BACKUP before permissions.request, got ${JSON.stringify(importEvents)}`,
        );
        console.log("Verified Backup JSON Choose File (click/Space/Enter) & popup-safe import handoff");
      } finally {
        await narrowContext.close();
      }
    }

    // Regression check for the new-user autofill prompt banner:
    // 1. Appears after a new user connects their first account (inlineEmailHelper: false)
    // 2. Shows feedback if site permission is denied, and enables + dismisses when granted
    // 3. Appears after importing settings/backup with inlineEmailHelper: false, and stays dismissed on "Not now"
    {
      const autofillContext = await browser.newContext({
        viewport: { width: 390, height: 760 },
        deviceScaleFactor: 2,
        colorScheme: "dark",
      });
      const page = await autofillContext.newPage();
      const errors = [];
      page.on("pageerror", (err) => errors.push(err.message));
      try {
        await attachOfflineRoutes(page);
        await page.addInitScript(installChromeMock, {
          accounts: [],
          selectedAccountId: null,
          masksByAccount: {},
          settings: {
            displayMode: "sidepanel",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
          activeTabUrl: "https://stripe.com/register",
        });

        await page.goto(`${baseUrl}/popup.html?surface=sidepanel`, { waitUntil: "networkidle" });
        await page.locator("#fme-api-token").fill("fmu1-mock-onboarding-token");
        await page.locator('button[type="submit"]').click();

        const banner = page.locator(".banner-prompt");
        await banner.waitFor({ state: "visible", timeout: 4000 });
        await page.waitForSelector(".mask-card");
        const bannerText = await banner.textContent();
        assert(
          bannerText?.includes("Enable email autofill?"),
          `Expected autofill banner title, got "${bannerText}"`,
        );
        const overflowCheck = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        assert(
          overflowCheck.scrollWidth <= overflowCheck.clientWidth + 1,
          `Autofill banner caused horizontal overflow (${overflowCheck.scrollWidth} > ${overflowCheck.clientWidth})`,
        );

        if (!verifyOnly || process.env.CAPTURE_AUTOFILL_BANNER === "1") {
          await mkdir(outDir, { recursive: true });
          await page.screenshot({
            path: path.join(outDir, "autofill-banner-prompt.png"),
            fullPage: false,
          });
        }

        // Denied permission keeps the banner open and displays inline feedback.
        await page.evaluate(() => {
          window.chrome.permissions.request = async () => false;
        });
        await banner.locator("button.btn-primary").click();
        await banner.locator(".banner-note").waitFor({ state: "visible", timeout: 2000 });

        // Granting permission enables inlineEmailHelper and removes the banner.
        await page.evaluate(() => {
          window.__registeredScripts = [];
          window.chrome.permissions.request = async () => true;
          window.chrome.permissions.contains = async () => true;
          window.chrome.scripting.registerContentScripts = async (scripts) => {
            window.__registeredScripts.push(...scripts);
          };
        });
        await banner.locator("button.btn-primary").click();
        await banner.waitFor({ state: "hidden", timeout: 3000 });
        const afterEnable = await page.evaluate(async () => ({
          data: await window.chrome.storage.local.get(["extension_settings", "inline_helper_prompt_state"]),
          registered: window.__registeredScripts.length,
        }));
        assert(
          afterEnable.data.extension_settings?.inlineEmailHelper === true,
          "Expected inlineEmailHelper to be true after clicking Enable",
        );
        assert(
          afterEnable.data.inline_helper_prompt_state === "dismissed",
          "Expected prompt state to be dismissed after enabling",
        );
        assert(afterEnable.registered > 0, "Expected inline content script to be registered");

        // Second check: onboarding backup import with inlineEmailHelper: false shows banner, and "Not now" dismisses it.
        const importPage = await autofillContext.newPage();
        importPage.on("pageerror", (err) => errors.push(err.message));
        await attachOfflineRoutes(importPage);
        await importPage.addInitScript(installChromeMock, {
          accounts: [],
          selectedAccountId: null,
          masksByAccount: {},
          settings: {
            displayMode: "sidepanel",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
          activeTabUrl: "https://stripe.com/register",
        });
        await importPage.goto(`${baseUrl}/popup.html?surface=sidepanel`, { waitUntil: "networkidle" });
        await importPage.locator("summary.prefs-summary").first().click();
        const backupWithoutInline = JSON.stringify({
          format: "masquerade-backup",
          version: 1,
          encrypted: false,
          exportedAt: "2026-12-24T00:00:00.000Z",
          accounts: [
            {
              id: "acc-personal",
              label: "Personal",
              username: "alex@example.com",
              apiToken: "fmu1-dummy-token",
              jmapAccountId: "u1001personal",
              apiUrl: "https://api.fastmail.com/jmap/api/",
              addedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
          selectedAccountId: "acc-personal",
          settings: {
            displayMode: "sidepanel",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
        });
        await importPage.locator(".backup-textarea").fill(backupWithoutInline);
        await importPage.locator("button.btn-primary", { hasText: /Import/i }).click();

        const importBanner = importPage.locator(".banner-prompt");
        await importBanner.waitFor({ state: "visible", timeout: 4000 });
        await importBanner.locator("button.btn-ghost").click();
        await importBanner.waitFor({ state: "hidden", timeout: 2000 });
        const afterDismiss = await importPage.evaluate(() =>
          window.chrome.storage.local.get("inline_helper_prompt_state"),
        );
        assert(
          afterDismiss.inline_helper_prompt_state === "dismissed",
          "Expected Not now to persist dismissed state",
        );

        // Third check: existing user upgrading with accounts already saved and inlineEmailHelper: false
        // (no prior inline_helper_prompt_state key) also sees the autofill prompt banner.
        const existingUserPage = await autofillContext.newPage();
        existingUserPage.on("pageerror", (err) => errors.push(err.message));
        await attachOfflineRoutes(existingUserPage);
        await existingUserPage.addInitScript(installChromeMock, {
          accounts: [MOCK_ACCOUNTS[0]],
          selectedAccountId: MOCK_ACCOUNTS[0].id,
          masksByAccount: MOCK_MASKS_BY_JMAP_ACCOUNT,
          settings: {
            displayMode: "sidepanel",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
          activeTabUrl: "https://stripe.com/register",
        });
        await existingUserPage.goto(`${baseUrl}/popup.html?surface=sidepanel`, {
          waitUntil: "networkidle",
        });
        await existingUserPage.locator(".banner-prompt").waitFor({ state: "visible", timeout: 4000 });

        assert(errors.length === 0, `Errors in autofill banner check: ${errors.join("; ")}`);
        console.log(
          "Verified autofill prompt banner (new account, backup import, existing user, permission deny/grant, dismiss)",
        );
      } finally {
        await autofillContext.close();
      }
    }

    // Regression check for Keyboard Shortcut:
    // - Chrome (no commands.update) opens chrome://extensions/shortcuts
    // - Firefox / Ladybird (commands.update present) records, validates, cancels, updates, and clears inline
    {
      const shortcutContext = await browser.newContext({
        viewport: { width: 416, height: 600 },
        deviceScaleFactor: 2,
        colorScheme: "dark",
      });
      try {
        const chromePage = await shortcutContext.newPage();
        const chromeErrors = [];
        chromePage.on("pageerror", (err) => chromeErrors.push(err.message));
        await attachOfflineRoutes(chromePage);
        await chromePage.addInitScript(installChromeMock, {
          accounts: [MOCK_ACCOUNTS[0]],
          selectedAccountId: MOCK_ACCOUNTS[0].id,
          masksByAccount: MOCK_MASKS_BY_JMAP_ACCOUNT,
          settings: {
            displayMode: "popup",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
          shortcut: "",
          supportsCommandUpdate: false,
          inlineHelperPromptState: "dismissed",
          activeTabUrl: "https://github.com/signup",
        });
        await chromePage.goto(`${baseUrl}/popup.html`, { waitUntil: "networkidle" });
        await chromePage.locator('button[aria-label="Settings"]').click();
        await chromePage.locator(".shortcut-btn").click();
        assert(
          (await chromePage.locator(".shortcut-capture").count()) === 0,
          "Chrome must not open inline shortcut recorder when commands.update is absent",
        );
        const createdUrls = await chromePage.evaluate(() => window.__mockCreatedTabUrls ?? []);
        assert(
          JSON.stringify(createdUrls) === JSON.stringify(["chrome://extensions/shortcuts"]),
          `Expected chrome://extensions/shortcuts tab, got ${JSON.stringify(createdUrls)}`,
        );
        assert(chromeErrors.length === 0, `Unexpected Chrome shortcut errors: ${chromeErrors.join("; ")}`);

        const recorderPage = await shortcutContext.newPage();
        const recorderErrors = [];
        recorderPage.on("pageerror", (err) => recorderErrors.push(err.message));
        await attachOfflineRoutes(recorderPage);
        await recorderPage.addInitScript(installChromeMock, {
          accounts: [MOCK_ACCOUNTS[0]],
          selectedAccountId: MOCK_ACCOUNTS[0].id,
          masksByAccount: MOCK_MASKS_BY_JMAP_ACCOUNT,
          settings: {
            displayMode: "popup",
            remoteFaviconFallback: false,
            theme: "dark",
            inlineEmailHelper: false,
            inlineShowExisting: true,
            autoPrefixAddresses: false,
          },
          shortcut: "",
          supportsCommandUpdate: true,
          inlineHelperPromptState: "dismissed",
          activeTabUrl: "https://github.com/signup",
        });
        await recorderPage.goto(`${baseUrl}/popup.html`, { waitUntil: "networkidle" });
        await recorderPage.locator('button[aria-label="Settings"]').click();
        await recorderPage.locator(".shortcut-btn").click();
        const captureBox = recorderPage.locator(".shortcut-capture");
        await captureBox.waitFor({ state: "visible" });

        const recorderOverflow = await recorderPage.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        assert(
          recorderOverflow.scrollWidth <= recorderOverflow.clientWidth,
          `Inline shortcut recorder caused horizontal overflow (${recorderOverflow.scrollWidth} > ${recorderOverflow.clientWidth})`,
        );

        await recorderPage.keyboard.press("Shift+KeyM");
        await recorderPage.locator(".shortcut-error").waitFor({ state: "visible" });
        await recorderPage.keyboard.press("Escape");
        await captureBox.waitFor({ state: "hidden" });
        assert(
          await recorderPage.locator(".section-title").first().isVisible(),
          "Escape while recording must stay in Settings",
        );

        await recorderPage.locator(".shortcut-btn").click();
        await captureBox.waitFor({ state: "visible" });
        await recorderPage.keyboard.press("Alt+Shift+KeyK");
        await captureBox.waitFor({ state: "hidden" });
        await recorderPage.locator(".shortcut-edit-btn").waitFor({ state: "visible" });

        await recorderPage.locator(".shortcut-edit-btn").click();
        await recorderPage.locator(".shortcut-action-btn", { hasText: "Clear" }).click();
        await recorderPage.locator(".shortcut-btn").waitFor({ state: "visible" });

        const updates = await recorderPage.evaluate(() => window.__mockCommandUpdates ?? []);
        const expectedUpdates = [
          { name: "_execute_action", shortcut: "Alt+Shift+K" },
          { name: "_execute_action", shortcut: "" },
        ];
        assert(
          JSON.stringify(updates) === JSON.stringify(expectedUpdates),
          `Expected command updates ${JSON.stringify(expectedUpdates)}, got ${JSON.stringify(updates)}`,
        );
        assert(
          recorderErrors.length === 0,
          `Unexpected inline shortcut recorder errors: ${recorderErrors.join("; ")}`,
        );
        console.log(
          "Verified Keyboard Shortcut (Chrome shortcuts tab + inline recorder validation/Escape/save/clear)",
        );
      } finally {
        await shortcutContext.close();
      }
    }

    await runInlineBehavioralChecks(browser, contentScriptCode);
  } finally {
    if (browser) {
      await browser.close();
    }
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack : String(err));
  process.exit(1);
});
