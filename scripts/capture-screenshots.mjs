import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist");
const outDir = path.join(repoRoot, ".screenshots");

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
    defaultMaskDomain: "relay.example.com",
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
      email: "github.cobalt48@relay.example.com",
      state: "enabled",
      forDomain: "https://github.com",
      description: "GitHub",
      url: null,
      createdBy: "Fastmail Masked Email Extension",
      createdAt: "2026-11-20T14:22:00Z",
      lastMessageAt: "2026-12-10T09:15:00Z",
    },
    {
      id: "mask-raycast",
      email: "raycast.spark73@relay.example.com",
      state: "pending",
      forDomain: "https://raycast.com",
      description: "Raycast Pro",
      url: null,
      createdBy: "Fastmail Masked Email Extension",
      createdAt: "2026-12-14T20:05:00Z",
      lastMessageAt: null,
    },
    {
      id: "mask-stripe",
      email: "stripe.meadow19@relay.example.com",
      state: "enabled",
      forDomain: "https://stripe.com",
      description: "Stripe Billing",
      url: null,
      createdBy: "Fastmail Masked Email Extension",
      createdAt: "2026-11-02T11:10:00Z",
      lastMessageAt: "2026-12-08T18:40:00Z",
    },
    {
      id: "mask-figma",
      email: "figma.quartz61@relay.example.com",
      state: "disabled",
      forDomain: "https://figma.com",
      description: "Figma Community",
      url: null,
      createdBy: "Fastmail Masked Email Extension",
      createdAt: "2026-08-19T16:30:00Z",
      lastMessageAt: "2026-09-01T12:00:00Z",
    },
    {
      id: "mask-notion",
      email: "notion.breeze04@relay.example.com",
      state: "deleted",
      forDomain: "https://notion.so",
      description: "Old Notion Workspace",
      url: null,
      createdBy: "Fastmail Masked Email Extension",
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
      createdBy: "Fastmail Masked Email Extension",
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
      createdBy: "Fastmail Masked Email Extension",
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
      createdBy: "Fastmail Masked Email Extension",
      createdAt: "2026-09-22T17:00:00Z",
      lastMessageAt: "2026-12-11T22:10:00Z",
    },
  ],
};

function startStaticServer(rootDir) {
  return new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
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
    commands: {
      async getAll() {
        return [
          {
            name: "_execute_action",
            description: "Open or close Fastmail Masked Email",
            shortcut: config.shortcut ?? "⇧⌘M",
          },
        ];
      },
    },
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
];

const INLINE_SCENARIOS = [
  {
    name: "inline-dark-pill.png",
    colorScheme: "dark",
    theme: "dark",
    expandPopover: false,
  },
  {
    name: "inline-dark-popover.png",
    colorScheme: "dark",
    theme: "dark",
    expandPopover: true,
  },
  {
    name: "inline-light-popover.png",
    colorScheme: "light",
    theme: "light",
    expandPopover: true,
  },
];

function buildSignupPageHtml(isDark) {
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
    <title>Create your account — GitHub</title>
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
      <h1>Sign up for GitHub</h1>
      <p>Start building with a free personal account.</p>
      <label for="email">Email address</label>
      <input id="email" name="email" type="email" autocomplete="email" placeholder="you@example.com" />
      <label for="password">Password</label>
      <input id="password" name="password" type="password" placeholder="Create a password" />
    </main>
  </body>
</html>`;
}

function installInlineChromeMock(mockConfig) {
  window.chrome = {
    runtime: {
      lastError: null,
      sendMessage(message, callback) {
        if (message?.type === "FME_GET_INLINE_CONTEXT") {
          callback({
            ok: true,
            enabled: true,
            showExisting: true,
            theme: mockConfig.theme,
            siteDomain: "github.com",
            siteOrigin: "https://github.com",
            suggestedDescription: "GitHub",
            accounts: mockConfig.accounts.map((a) => ({
              id: a.id,
              label: a.label,
              username: a.username,
              defaultMaskDomain: a.defaultMaskDomain,
            })),
            selectedAccountId: "acc-personal",
            existingMasks: [
              {
                id: "mask-github",
                email: "github.cobalt48@relay.example.com",
                description: "GitHub",
                forDomain: "https://github.com",
                accountId: "acc-personal",
                accountLabel: "Personal",
              },
            ],
          });
          return;
        }
        callback({ ok: false, error: "Unmocked message" });
      },
    },
  };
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
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
}

async function main() {
  const popupHtmlPath = path.join(distDir, "popup.html");
  if (!existsSync(popupHtmlPath)) {
    console.error(
      `Error: ${popupHtmlPath} does not exist. Build the extension first with "pnpm run build".`,
    );
    process.exit(1);
  }

  await mkdir(outDir, { recursive: true });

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
      });

      await page.goto(`${baseUrl}${scenario.path}`, { waitUntil: "domcontentloaded" });
      await page.locator(scenario.readySelector).first().waitFor({ state: "visible", timeout: 10000 });

      if (scenario.interact) {
        await scenario.interact(page);
      }

      await waitForVisualStability(page);

      const outPath = path.join(outDir, scenario.name);
      await page.screenshot({ path: outPath });
      await context.close();

      if (pageErrors.length > 0) {
        throw new Error(`Page errors during ${scenario.name}:\n${pageErrors.join("\n")}`);
      }
      console.log(`Captured ${path.relative(repoRoot, outPath)}`);
    }

    const contentScriptPath = path.join(distDir, "content.js");
    if (existsSync(contentScriptPath)) {
      const contentScriptCode = await readFile(contentScriptPath, "utf8");
      for (const inlineScenario of INLINE_SCENARIOS) {
        const context = await browser.newContext({
          viewport: { width: 520, height: 640 },
          deviceScaleFactor: 2,
          colorScheme: inlineScenario.colorScheme,
        });
        const page = await context.newPage();
        const pageErrors = [];
        page.on("pageerror", (err) => pageErrors.push(err.message));

        await page.route("**/*", async (route) => {
          const reqUrl = route.request().url();
          if (reqUrl === "https://github.com/signup") {
            await route.fulfill({
              status: 200,
              contentType: "text/html; charset=utf-8",
              body: buildSignupPageHtml(inlineScenario.colorScheme === "dark"),
            });
            return;
          }
          await route.abort("blockedbyclient");
        });

        await page.addInitScript(installInlineChromeMock, {
          theme: inlineScenario.theme,
          accounts: MOCK_ACCOUNTS,
        });

        await page.goto("https://github.com/signup", { waitUntil: "domcontentloaded" });
        await page.addScriptTag({ content: contentScriptCode });

        const emailInput = page.locator("#email");
        await emailInput.focus();
        await page.waitForTimeout(150);

        if (inlineScenario.expandPopover) {
          const box = await emailInput.boundingBox();
          if (!box) throw new Error("Email input bounding box not found");
          await page.mouse.click(box.x + 80, box.y + box.height + 20);
          await page.waitForTimeout(180);
        }

        await waitForVisualStability(page);
        const outPath = path.join(outDir, inlineScenario.name);
        await page.screenshot({ path: outPath });
        await context.close();

        if (pageErrors.length > 0) {
          throw new Error(`Page errors during ${inlineScenario.name}:\n${pageErrors.join("\n")}`);
        }
        console.log(`Captured ${path.relative(repoRoot, outPath)}`);
      }
    }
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
