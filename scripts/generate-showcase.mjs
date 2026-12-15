import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const screenshotsDir = path.join(repoRoot, ".screenshots");
const docsDir = path.join(repoRoot, "docs");
const storeAssetsDir = path.join(repoRoot, "store-assets");
const icon128Path = path.join(repoRoot, "public", "icons", "icon-128.png");

const REQUIRED_SCREENSHOTS = [
  "sidepanel-dark-matched.png",
  "sidepanel-light-matched.png",
  "inline-dark-pill.png",
  "inline-dark-popover.png",
  "inline-dark-pill-unmatched.png",
  "sidepanel-dark-settings.png",
  "sidepanel-dark-create.png",
  "sidepanel-dark-privacy-open.png",
];

function toDataUri(filePath) {
  if (!existsSync(filePath)) {
    throw new Error(
      `Missing required image: ${path.relative(repoRoot, filePath)}. Run "pnpm run screenshots" first.`,
    );
  }
  const base64 = readFileSync(filePath).toString("base64");
  return `data:image/png;base64,${base64}`;
}

function escapeHtml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

const CHECK_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
  <path d="M3.5 8.5L6.5 11.5L12.5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;

const BASE_STYLES = `
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
  }

  html, body {
    width: 100%;
    height: 100%;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    color: #f2f5f8;
    -webkit-font-smoothing: antialiased;
    text-rendering: optimizeLegibility;
  }

  .studio {
    position: relative;
    width: 100%;
    height: 100%;
    background:
      radial-gradient(960px 580px at 84% 12%, rgba(0, 103, 185, 0.24), transparent 64%),
      radial-gradient(640px 460px at 14% 92%, rgba(105, 179, 231, 0.14), transparent 62%),
      linear-gradient(155deg, #121416 0%, #151a21 52%, #18202b 100%);
  }

  .studio::before {
    content: "";
    position: absolute;
    inset: 0;
    background: radial-gradient(circle at 50% 0%, rgba(105, 179, 231, 0.08), transparent 48%);
    pointer-events: none;
  }

  .frame {
    position: relative;
    border-radius: 12px;
    overflow: hidden;
    background: #14171a;
    border: 1px solid rgba(255, 255, 255, 0.12);
    box-shadow:
      0 26px 64px rgba(0, 0, 0, 0.56),
      0 6px 18px rgba(0, 0, 0, 0.36),
      inset 0 1px 0 rgba(255, 255, 255, 0.08);
  }

  .frame--light {
    background: #f6f8fa;
    border: 1px solid rgba(255, 255, 255, 0.26);
    box-shadow:
      0 26px 64px rgba(0, 0, 0, 0.52),
      0 6px 18px rgba(0, 0, 0, 0.32);
  }

  .frame img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: top center;
  }

  .browser-chrome {
    height: 30px;
    padding: 0 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    background: #181d24;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  }

  .browser-dots {
    display: flex;
    gap: 5px;
    flex-shrink: 0;
  }

  .browser-dots span {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.18);
  }

  .browser-url {
    flex: 1;
    height: 19px;
    padding: 0 10px;
    border-radius: 5px;
    background: rgba(255, 255, 255, 0.06);
    color: #93a4b8;
    font-size: 11px;
    font-weight: 500;
    line-height: 19px;
    letter-spacing: 0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .browser-body {
    width: 100%;
    height: calc(100% - 30px);
    background: #0d1117;
    overflow: hidden;
  }
`;

function buildReadmeShowcaseHtml(images) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .canvas {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 36px 40px 36px;
    display: flex;
    flex-direction: column;
    gap: 26px;
  }

  .topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 24px;
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 16px;
  }

  .brand-icon {
    width: 48px;
    height: 48px;
    border-radius: 50%;
    box-shadow: 0 8px 22px rgba(0, 103, 185, 0.34);
    flex-shrink: 0;
  }

  .brand-title {
    font-size: 28px;
    font-weight: 700;
    letter-spacing: -0.025em;
    line-height: 1.15;
    color: #f5f8fb;
  }

  .brand-subtitle {
    margin-top: 3px;
    font-size: 15px;
    font-weight: 450;
    color: #9eb1c4;
    letter-spacing: -0.005em;
  }

  .pills {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .pill {
    padding: 6px 11px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.05);
    border: 1px solid rgba(255, 255, 255, 0.1);
    color: #b7c6d6;
    font-size: 12px;
    font-weight: 550;
    letter-spacing: 0.01em;
  }

  .grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 1.06fr 1fr 1fr;
    gap: 20px;
    align-items: stretch;
  }

  .col {
    display: flex;
    flex-direction: column;
    gap: 11px;
    min-height: 0;
  }

  .col-header {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-left: 2px;
  }

  .col-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: #69b3e7;
    box-shadow: 0 0 10px rgba(105, 179, 231, 0.65);
    flex-shrink: 0;
  }

  .col-title {
    font-size: 14px;
    font-weight: 600;
    color: #e6edf4;
    letter-spacing: -0.01em;
  }

  .col-frame {
    flex: 1;
    min-height: 0;
  }

  .col-frame > img {
    width: 100%;
    height: auto;
    object-fit: unset;
    object-position: top center;
  }

  .inline-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: 50% 42%;
  }
</style>
</head>
<body>
  <div class="studio">
    <div class="canvas">
      <header class="topbar">
        <div class="brand">
          <img class="brand-icon" src="${images.icon128}" alt="Masquerade" />
          <div>
            <div class="brand-title">Masquerade</div>
            <div class="brand-subtitle">Fastmail Masked Email manager for Chrome — multi-account, private, open source</div>
          </div>
        </div>
        <div class="pills">
          <span class="pill">Manifest V3</span>
          <span class="pill">Local-only tokens</span>
          <span class="pill">GPL-3.0</span>
        </div>
      </header>

      <main class="grid">
        <section class="col">
          <div class="col-header">
            <span class="col-dot"></span>
            <h2 class="col-title">Side Panel &amp; Current Site</h2>
          </div>
          <div class="frame col-frame">
            <img src="${images.sidepanelDarkMatched}" alt="Side panel dark theme" />
          </div>
        </section>

        <section class="col">
          <div class="col-header">
            <span class="col-dot"></span>
            <h2 class="col-title">In-Page Email Popover</h2>
          </div>
          <div class="frame col-frame">
            <div class="browser-chrome">
              <div class="browser-dots"><span></span><span></span><span></span></div>
              <div class="browser-url">github.com/signup</div>
            </div>
            <div class="browser-body">
              <img class="inline-img" src="${images.inlineDarkPopover}" alt="In-page email popover" />
            </div>
          </div>
        </section>

        <section class="col">
          <div class="col-header">
            <span class="col-dot"></span>
            <h2 class="col-title">Fastmail Light &amp; Dark</h2>
          </div>
          <div class="frame frame--light col-frame">
            <img src="${images.sidepanelLightMatched}" alt="Side panel light theme" />
          </div>
        </section>

        <section class="col">
          <div class="col-header">
            <span class="col-dot"></span>
            <h2 class="col-title">Shortcuts &amp; Privacy</h2>
          </div>
          <div class="frame col-frame">
            <img src="${images.sidepanelDarkSettings}" alt="Settings and privacy" />
          </div>
        </section>
      </main>
    </div>
  </div>
</body>
</html>`;
}

function buildCwsSplitHtml({ images, eyebrow, headline, bullets, stageHtml, stageStyles = "" }) {
  const bulletsMarkup = bullets
    .map(
      ({ title, detail }) => `
        <li class="bullet">
          <span class="bullet-icon">${CHECK_ICON_SVG}</span>
          <div class="bullet-text">
            <strong>${escapeHtml(title)}</strong>
            <span>${escapeHtml(detail)}</span>
          </div>
        </li>`,
    )
    .join("");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .layout {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 52px 60px;
    display: flex;
    align-items: center;
    gap: 48px;
  }

  .copy {
    width: 432px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
  }

  .eyebrow {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 18px;
  }

  .eyebrow-icon {
    width: 28px;
    height: 28px;
    border-radius: 50%;
    box-shadow: 0 4px 12px rgba(0, 103, 185, 0.35);
  }

  .eyebrow-text {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: #69b3e7;
  }

  .headline {
    font-size: 38px;
    font-weight: 700;
    line-height: 1.15;
    letter-spacing: -0.028em;
    color: #f4f7fa;
  }

  .bullets {
    margin-top: 28px;
    list-style: none;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }

  .bullet {
    display: flex;
    align-items: flex-start;
    gap: 12px;
  }

  .bullet-icon {
    width: 22px;
    height: 22px;
    margin-top: 2px;
    border-radius: 50%;
    background: rgba(105, 179, 231, 0.15);
    border: 1px solid rgba(105, 179, 231, 0.32);
    color: #69b3e7;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .bullet-icon svg {
    width: 13px;
    height: 13px;
  }

  .bullet-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 15px;
    line-height: 1.42;
  }

  .bullet-text strong {
    color: #eff4f9;
    font-weight: 600;
  }

  .bullet-text span {
    color: #9cb0c5;
    font-size: 14px;
  }

  .stage {
    position: relative;
    flex: 1;
    height: 100%;
  }

  ${stageStyles}
</style>
</head>
<body>
  <div class="studio">
    <div class="layout">
      <div class="copy">
        <div class="eyebrow">
          <img class="eyebrow-icon" src="${images.icon128}" alt="Masquerade" />
          <span class="eyebrow-text">${escapeHtml(eyebrow)}</span>
        </div>
        <h1 class="headline">${escapeHtml(headline)}</h1>
        <ul class="bullets">${bulletsMarkup}</ul>
      </div>
      <div class="stage">
        ${stageHtml}
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildScreenshot1Html(images) {
  return buildCwsSplitHtml({
    images,
    eyebrow: "Masquerade for Fastmail",
    headline: "Manage every Fastmail Masked Email in one place",
    bullets: [
      {
        title: "Multi-account switching",
        detail: "Connect Personal, Work, or custom accounts and search them all together.",
      },
      {
        title: "Instant current-site matching",
        detail: "Surfaces matching masked emails automatically as you switch tabs.",
      },
      {
        title: "0 ms local caching",
        detail: "Opens instantaneously from device cache while syncing fresh changes.",
      },
    ],
    stageStyles: `
      .card-front {
        position: absolute;
        left: 0;
        top: 10px;
        width: 344px;
        height: 670px;
        z-index: 2;
      }

      .card-back {
        position: absolute;
        right: 0;
        top: 56px;
        width: 320px;
        height: 624px;
        z-index: 1;
        opacity: 0.96;
      }
    `,
    stageHtml: `
      <div class="frame card-back">
        <img src="${images.sidepanelDarkCreate}" alt="Create new masked email" />
      </div>
      <div class="frame card-front">
        <img src="${images.sidepanelDarkMatched}" alt="Matched masked emails" />
      </div>
    `,
  });
}

function buildScreenshot2Html(images) {
  return buildCwsSplitHtml({
    images,
    eyebrow: "Inline Email Field Helper",
    headline: "Create or fill right on any email field",
    bullets: [
      {
        title: "Opt-in site access",
        detail: "Zero content scripts registered until you enable the helper in Settings.",
      },
      {
        title: "1-click existing address fill",
        detail: "Fill an existing masked email for the site without leaving the form.",
      },
      {
        title: "Auto-prefilled descriptions",
        detail: "Detects the site domain and label automatically when creating new masks.",
      },
    ],
    stageStyles: `
      .popover-window {
        position: absolute;
        left: 0;
        top: 18px;
        width: 410px;
        height: 536px;
        z-index: 1;
      }

      .popover-window .browser-body img {
        object-fit: cover;
        object-position: 50% 50%;
      }

      .pill-callout {
        position: absolute;
        right: 0;
        bottom: 20px;
        width: 332px;
        height: 288px;
        z-index: 2;
        border-color: rgba(105, 179, 231, 0.34);
        box-shadow:
          0 28px 64px rgba(0, 0, 0, 0.72),
          0 6px 20px rgba(0, 0, 0, 0.45);
      }

      .pill-callout .browser-body img {
        object-fit: cover;
        object-position: 50% 24%;
      }
    `,
    stageHtml: `
      <div class="frame popover-window">
        <div class="browser-chrome">
          <div class="browser-dots"><span></span><span></span><span></span></div>
          <div class="browser-url">github.com/signup</div>
        </div>
        <div class="browser-body">
          <img src="${images.inlineDarkPopover}" alt="Inline Create Masked Email popover" />
        </div>
      </div>

      <div class="frame pill-callout">
        <div class="browser-chrome">
          <div class="browser-dots"><span></span><span></span><span></span></div>
          <div class="browser-url">github.com/signup</div>
        </div>
        <div class="browser-body">
          <img src="${images.inlineDarkPill}" alt="1-click existing masked email picker and create option" />
        </div>
      </div>
    `,
  });
}

function buildScreenshot3Html(images) {
  return buildCwsSplitHtml({
    images,
    eyebrow: "Native Fastmail Look",
    headline: "Designed to feel native to Fastmail",
    bullets: [
      {
        title: "Auto, Light & Dark themes",
        detail: "Matches your system appearance automatically or pins Light or Dark.",
      },
      {
        title: "Side panel or floating popup",
        detail: "Keep Masquerade docked while browsing or switch to a classic popup anytime.",
      },
      {
        title: "On-device favicons",
        detail: "Renders crisp site icons from Chrome's local cache with zero tracking.",
      },
    ],
    stageStyles: `
      .light-card {
        position: absolute;
        left: 0;
        top: 12px;
        width: 328px;
        height: 640px;
      }

      .dark-card {
        position: absolute;
        right: 0;
        top: 44px;
        width: 328px;
        height: 640px;
      }
    `,
    stageHtml: `
      <div class="frame frame--light light-card">
        <img src="${images.sidepanelLightMatched}" alt="Masquerade light theme" />
      </div>
      <div class="frame dark-card">
        <img src="${images.sidepanelDarkMatched}" alt="Masquerade dark theme" />
      </div>
    `,
  });
}

function buildScreenshot4Html(images) {
  return buildCwsSplitHtml({
    images,
    eyebrow: "Privacy First · Open Source",
    headline: "Private by default. Built to audit.",
    bullets: [
      {
        title: "Device-only token storage",
        detail: "API tokens stay in chrome.storage.local and never sync to the cloud.",
      },
      {
        title: "Custom keyboard shortcut",
        detail: "Assign a browser shortcut to open and close Masquerade from any tab.",
      },
      {
        title: "GPLv3 open source",
        detail: "Minimal runtime dependencies; inspect every line of code on GitHub.",
      },
    ],
    stageStyles: `
      .settings-card {
        position: absolute;
        left: 0;
        top: 8px;
        width: 332px;
        height: 672px;
      }

      .privacy-card {
        position: absolute;
        right: 0;
        top: 34px;
        width: 324px;
        height: 646px;
      }
    `,
    stageHtml: `
      <div class="frame settings-card">
        <img src="${images.sidepanelDarkSettings}" alt="Settings and accounts" />
      </div>
      <div class="frame privacy-card">
        <img src="${images.sidepanelDarkPrivacyOpen}" alt="Privacy and security disclosure" />
      </div>
    `,
  });
}

function buildSmallPromoTileHtml(images) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .tile {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: 28px 32px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    background:
      radial-gradient(320px 210px at 50% 24%, rgba(0, 103, 185, 0.34), transparent 70%),
      radial-gradient(240px 160px at 80% 90%, rgba(105, 179, 231, 0.16), transparent 65%),
      linear-gradient(160deg, #121416 0%, #161d26 58%, #1a2431 100%);
  }

  .tile-ring {
    width: 84px;
    height: 84px;
    border-radius: 50%;
    display: flex;
    align-items: center;
    justify-content: center;
    background: rgba(105, 179, 231, 0.08);
    border: 1px solid rgba(105, 179, 231, 0.24);
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
    margin-bottom: 16px;
  }

  .tile-icon {
    width: 72px;
    height: 72px;
    border-radius: 50%;
    display: block;
  }

  .tile-title {
    font-size: 32px;
    font-weight: 700;
    letter-spacing: -0.025em;
    line-height: 1.1;
    color: #f5f8fb;
  }

  .tile-tagline {
    margin-top: 8px;
    font-size: 15px;
    font-weight: 500;
    color: #a7bacd;
    letter-spacing: -0.005em;
  }
</style>
</head>
<body>
  <div class="tile">
    <div class="tile-ring">
      <img class="tile-icon" src="${images.icon128}" alt="Masquerade" />
    </div>
    <div class="tile-title">Masquerade</div>
    <div class="tile-tagline">Masked Emails for Fastmail</div>
  </div>
</body>
</html>`;
}

async function renderAsset(browser, { outputPath, width, height, html }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
  });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({ path: outputPath, type: "png" });
    const sizeKb = (statSync(outputPath).size / 1024).toFixed(1);
    console.log(
      `Generated ${path.relative(repoRoot, outputPath)} (${width}x${height}, ${sizeKb} KB)`,
    );
  } finally {
    await context.close();
  }
}

async function main() {
  for (const filename of REQUIRED_SCREENSHOTS) {
    const absPath = path.join(screenshotsDir, filename);
    if (!existsSync(absPath)) {
      throw new Error(
        `Missing required screenshot .screenshots/${filename}. Run "pnpm run screenshots" first.`,
      );
    }
  }

  const images = {
    icon128: toDataUri(icon128Path),
    sidepanelDarkMatched: toDataUri(path.join(screenshotsDir, "sidepanel-dark-matched.png")),
    sidepanelLightMatched: toDataUri(path.join(screenshotsDir, "sidepanel-light-matched.png")),
    inlineDarkPill: toDataUri(path.join(screenshotsDir, "inline-dark-pill.png")),
    inlineDarkPopover: toDataUri(path.join(screenshotsDir, "inline-dark-popover.png")),
    inlineDarkPillUnmatched: toDataUri(path.join(screenshotsDir, "inline-dark-pill-unmatched.png")),
    sidepanelDarkSettings: toDataUri(path.join(screenshotsDir, "sidepanel-dark-settings.png")),
    sidepanelDarkCreate: toDataUri(path.join(screenshotsDir, "sidepanel-dark-create.png")),
    sidepanelDarkPrivacyOpen: toDataUri(
      path.join(screenshotsDir, "sidepanel-dark-privacy-open.png"),
    ),
  };

  mkdirSync(docsDir, { recursive: true });
  mkdirSync(storeAssetsDir, { recursive: true });

  const assets = [
    {
      outputPath: path.join(docsDir, "showcase.png"),
      width: 1600,
      height: 850,
      html: buildReadmeShowcaseHtml(images),
    },
    {
      outputPath: path.join(storeAssetsDir, "screenshot-1-sidepanel.png"),
      width: 1280,
      height: 800,
      html: buildScreenshot1Html(images),
    },
    {
      outputPath: path.join(storeAssetsDir, "screenshot-2-inline-popover.png"),
      width: 1280,
      height: 800,
      html: buildScreenshot2Html(images),
    },
    {
      outputPath: path.join(storeAssetsDir, "screenshot-3-light-dark.png"),
      width: 1280,
      height: 800,
      html: buildScreenshot3Html(images),
    },
    {
      outputPath: path.join(storeAssetsDir, "screenshot-4-settings.png"),
      width: 1280,
      height: 800,
      html: buildScreenshot4Html(images),
    },
    {
      outputPath: path.join(storeAssetsDir, "promo-tile-small-440x280.png"),
      width: 440,
      height: 280,
      html: buildSmallPromoTileHtml(images),
    },
  ];

  const browser = await chromium.launch({ headless: true });
  try {
    for (const asset of assets) {
      await renderAsset(browser, asset);
    }
  } finally {
    await browser.close();
  }

  const iconDest = path.join(storeAssetsDir, "icon-128.png");
  copyFileSync(icon128Path, iconDest);
  console.log(`Copied    ${path.relative(repoRoot, iconDest)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
