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
    background: linear-gradient(180deg, #16191d 0%, #121416 100%);
  }

  .frame {
    position: relative;
    border-radius: 12px;
    overflow: hidden;
    background: #1b1e20;
    border: 1px solid rgba(255, 255, 255, 0.1);
    box-shadow:
      0 20px 48px rgba(0, 0, 0, 0.48),
      0 4px 12px rgba(0, 0, 0, 0.28);
  }

  .frame--light {
    background: #f4f5f5;
    border: 1px solid rgba(255, 255, 255, 0.22);
    box-shadow:
      0 20px 48px rgba(0, 0, 0, 0.44),
      0 4px 12px rgba(0, 0, 0, 0.24);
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
    width: 100%;
    height: 100%;
    padding: 24px;
    display: grid;
    grid-template-columns: 386px 1fr;
    gap: 20px;
    align-items: stretch;
  }

  .panel-frame {
    position: relative;
    min-height: 0;
    background: #1b1e20;
  }

  .panel-frame > img {
    width: 100%;
    height: auto;
    object-fit: unset;
    object-position: top center;
  }

  .right-stack {
    display: grid;
    grid-template-rows: 290px 1fr;
    gap: 18px;
    min-height: 0;
  }

  .inline-card {
    min-height: 0;
  }

  .inline-card .inline-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .inline-card .inline-img--picker {
    object-position: 50% 13%;
  }

  .inline-card .inline-img--popover {
    object-position: 50% 34%;
  }
</style>
</head>
<body>
  <div class="studio">
    <div class="canvas">
      <div class="frame panel-frame">
        <img src="${images.sidepanelDarkMatched}" alt="Masquerade side panel" />
      </div>

      <div class="right-stack">
        <div class="frame inline-card">
          <div class="browser-chrome">
            <div class="browser-dots"><span></span><span></span><span></span></div>
            <div class="browser-url">github.com/signup</div>
          </div>
          <div class="browser-body">
            <img class="inline-img inline-img--picker" src="${images.inlineDarkPill}" alt="In-page existing masked email picker" />
          </div>
        </div>

        <div class="frame inline-card">
          <div class="browser-chrome">
            <div class="browser-dots"><span></span><span></span><span></span></div>
            <div class="browser-url">github.com/signup</div>
          </div>
          <div class="browser-body">
            <img class="inline-img inline-img--popover" src="${images.inlineDarkPopover}" alt="In-page Create Masked Email popover" />
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildScreenshot1Html(images) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .s1-canvas {
    width: 100%;
    height: 100%;
    padding: 54px 64px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .s1-header {
    text-align: center;
    max-width: 760px;
    margin-bottom: 42px;
  }

  .s1-headline {
    font-size: 42px;
    font-weight: 700;
    line-height: 1.12;
    letter-spacing: -0.03em;
    color: #f3f6f9;
  }

  .s1-subline {
    margin: 14px auto 0;
    max-width: 600px;
    font-size: 18px;
    font-weight: 400;
    line-height: 1.48;
    color: #9aa5b1;
  }

  .s1-stage {
    width: 100%;
    flex: 1;
    min-height: 0;
    display: flex;
    justify-content: center;
    align-items: flex-start;
    gap: 36px;
  }

  .s1-panel {
    width: 396px;
    border-radius: 14px 14px 0 0;
    overflow: hidden;
    background: #1b1e20;
    border: 1px solid rgba(255, 255, 255, 0.11);
    border-bottom: 0;
    box-shadow:
      0 24px 60px rgba(0, 0, 0, 0.54),
      0 4px 14px rgba(0, 0, 0, 0.3);
  }

  .s1-panel--primary {
    height: 100%;
  }

  .s1-panel--secondary {
    margin-top: 26px;
    height: calc(100% - 26px);
  }

  .s1-panel img {
    display: block;
    width: 100%;
    height: auto;
  }
</style>
</head>
<body>
  <div class="studio">
    <div class="s1-canvas">
      <header class="s1-header">
        <h1 class="s1-headline">Fastmail Masked Emails<br />in your Chrome side panel</h1>
        <p class="s1-subline">Finds the address for the tab you're on and creates new ones across your Fastmail accounts.</p>
      </header>
      <div class="s1-stage">
        <div class="s1-panel s1-panel--primary">
          <img src="${images.sidepanelDarkMatched}" alt="Masquerade side panel highlighting the current site" />
        </div>
        <div class="s1-panel s1-panel--secondary">
          <img src="${images.sidepanelDarkCreate}" alt="Create new masked email form" />
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildScreenshot2Html(images) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .s2-canvas {
    width: 100%;
    height: 100%;
    padding: 52px 56px;
    display: grid;
    grid-template-columns: 556px 576px;
    gap: 36px;
    align-items: center;
  }

  .s2-left {
    height: 644px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }

  .s2-headline {
    font-size: 40px;
    font-weight: 700;
    line-height: 1.12;
    letter-spacing: -0.03em;
    color: #f3f6f9;
  }

  .s2-subline {
    margin-top: 14px;
    max-width: 500px;
    font-size: 17px;
    font-weight: 400;
    line-height: 1.5;
    color: #9aa5b1;
  }

  .s2-browser {
    border-radius: 14px;
    overflow: hidden;
    background: #1b1e20;
    border: 1px solid rgba(255, 255, 255, 0.11);
    box-shadow:
      0 24px 60px rgba(0, 0, 0, 0.54),
      0 4px 14px rgba(0, 0, 0, 0.3);
  }

  .s2-browser .browser-chrome {
    height: 32px;
  }

  .s2-browser .browser-body {
    height: calc(100% - 32px);
  }

  .s2-browser .browser-body img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .s2-pill-frame {
    width: 556px;
    height: 448px;
  }

  .s2-pill-frame .browser-body img {
    object-position: 50% 4%;
  }

  .s2-popover-frame {
    width: 576px;
    height: 644px;
  }

  .s2-popover-frame .browser-body img {
    object-position: 50% 0%;
  }
</style>
</head>
<body>
  <div class="studio">
    <div class="s2-canvas">
      <div class="s2-left">
        <div class="s2-copy">
          <h1 class="s2-headline">Fill or create right<br />in the email field</h1>
          <p class="s2-subline">Turn on the optional Email Field Helper to pick a saved address for the site or generate a new one on the spot.</p>
        </div>
        <div class="s2-browser s2-pill-frame">
          <div class="browser-chrome">
            <div class="browser-dots"><span></span><span></span><span></span></div>
            <div class="browser-url">github.com/signup</div>
          </div>
          <div class="browser-body">
            <img src="${images.inlineDarkPill}" alt="Pick an existing masked email or create a new one" />
          </div>
        </div>
      </div>

      <div class="s2-browser s2-popover-frame">
        <div class="browser-chrome">
          <div class="browser-dots"><span></span><span></span><span></span></div>
          <div class="browser-url">github.com/signup</div>
        </div>
        <div class="browser-body">
          <img src="${images.inlineDarkPopover}" alt="Create and fill a new masked email inline" />
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildScreenshot3Html(images) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .s3-split {
    width: 100%;
    height: 100%;
    display: grid;
    grid-template-columns: 1fr 1fr;
  }

  .s3-half {
    height: 100%;
    padding: 54px 64px 0;
    display: flex;
    flex-direction: column;
    align-items: center;
  }

  .s3-half--light {
    background: linear-gradient(180deg, #f3f5f7 0%, #e8edf2 100%);
    border-right: 1px solid rgba(15, 23, 42, 0.08);
  }

  .s3-half--dark {
    background: linear-gradient(180deg, #16191d 0%, #111316 100%);
  }

  .s3-header {
    width: 400px;
    height: 124px;
    margin-bottom: 38px;
    display: flex;
    align-items: flex-start;
  }

  .s3-headline {
    font-size: 38px;
    font-weight: 700;
    line-height: 1.13;
    letter-spacing: -0.03em;
    color: #14191f;
  }

  .s3-subline {
    padding-top: 6px;
    font-size: 18px;
    font-weight: 400;
    line-height: 1.5;
    color: #a7b3c0;
  }

  .s3-panel {
    width: 400px;
    flex: 1;
    min-height: 0;
    border-radius: 14px 14px 0 0;
    overflow: hidden;
  }

  .s3-panel--light {
    background: #f4f5f5;
    border: 1px solid rgba(15, 23, 42, 0.12);
    border-bottom: 0;
    box-shadow:
      0 20px 50px rgba(15, 23, 42, 0.12),
      0 2px 8px rgba(15, 23, 42, 0.06);
  }

  .s3-panel--dark {
    background: #1b1e20;
    border: 1px solid rgba(255, 255, 255, 0.11);
    border-bottom: 0;
    box-shadow:
      0 24px 60px rgba(0, 0, 0, 0.54),
      0 4px 14px rgba(0, 0, 0, 0.3);
  }

  .s3-panel img {
    display: block;
    width: 100%;
    height: auto;
  }
</style>
</head>
<body>
  <div class="s3-split">
    <section class="s3-half s3-half--light">
      <div class="s3-header">
        <h1 class="s3-headline">Light and dark,<br />matched to Fastmail</h1>
      </div>
      <div class="s3-panel s3-panel--light">
        <img src="${images.sidepanelLightMatched}" alt="Masquerade light theme" />
      </div>
    </section>

    <section class="s3-half s3-half--dark">
      <div class="s3-header">
        <p class="s3-subline">Follows your system appearance automatically. Keep it docked as a side panel or switch to a floating popup.</p>
      </div>
      <div class="s3-panel s3-panel--dark">
        <img src="${images.sidepanelDarkMatched}" alt="Masquerade dark theme" />
      </div>
    </section>
  </div>
</body>
</html>`;
}

function buildScreenshot4Html(images) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  ${BASE_STYLES}

  .s4-canvas {
    width: 100%;
    height: 100%;
    padding: 52px 56px;
    display: flex;
    align-items: center;
    gap: 56px;
  }

  .s4-stage {
    display: flex;
    align-items: center;
    gap: 24px;
    flex-shrink: 0;
  }

  .s4-card {
    border-radius: 14px;
    overflow: hidden;
    background: #1b1e20;
    border: 1px solid rgba(255, 255, 255, 0.11);
    box-shadow:
      0 24px 60px rgba(0, 0, 0, 0.52),
      0 4px 14px rgba(0, 0, 0, 0.28);
  }

  .s4-card img {
    display: block;
    width: 100%;
    height: auto;
  }

  .s4-settings-card {
    width: 352px;
    height: 676px;
  }

  .s4-privacy-card {
    width: 344px;
    height: 540px;
  }

  .s4-copy {
    flex: 1;
    min-width: 0;
  }

  .s4-headline {
    font-size: 40px;
    font-weight: 700;
    line-height: 1.12;
    letter-spacing: -0.03em;
    color: #f3f6f9;
  }

  .s4-lead {
    margin-top: 20px;
    font-size: 17px;
    font-weight: 400;
    line-height: 1.55;
    color: #b5c0cc;
  }

  .s4-detail {
    margin-top: 16px;
    font-size: 16px;
    font-weight: 400;
    line-height: 1.55;
    color: #8c98a6;
  }
</style>
</head>
<body>
  <div class="studio">
    <div class="s4-canvas">
      <div class="s4-stage">
        <div class="s4-card s4-settings-card">
          <img src="${images.sidepanelDarkSettings}" alt="Settings and connected Fastmail accounts" />
        </div>
        <div class="s4-card s4-privacy-card">
          <img src="${images.sidepanelDarkPrivacyOpen}" alt="Fastmail API token setup and privacy details" />
        </div>
      </div>

      <div class="s4-copy">
        <h1 class="s4-headline">Your token stays<br />on your device</h1>
        <p class="s4-lead">Tokens stay in local Chrome storage and only talk to Fastmail. Scoped to Masked Email, the extension can't read or send your mail.</p>
        <p class="s4-detail">Manage multiple accounts, set a keyboard shortcut, or inspect the GPLv3 source code on GitHub.</p>
      </div>
    </div>
  </div>
</body>
</html>`;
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
    background: linear-gradient(180deg, #16191d 0%, #121416 100%);
  }

  .tile-icon {
    width: 76px;
    height: 76px;
    border-radius: 50%;
    display: block;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
    margin-bottom: 16px;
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
    color: #9ba5b0;
    letter-spacing: -0.005em;
  }
</style>
</head>
<body>
  <div class="tile">
    <img class="tile-icon" src="${images.icon128}" alt="Masquerade" />
    <div class="tile-title">Masquerade</div>
    <div class="tile-tagline">Masked Emails for Fastmail</div>
  </div>
</body>
</html>`;
}

async function renderAsset(browser, { outputPath, width, height, scale = 1, html }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
  });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    await page.screenshot({ path: outputPath, type: "png" });
    const sizeKb = (statSync(outputPath).size / 1024).toFixed(1);
    console.log(
      `Generated ${path.relative(repoRoot, outputPath)} (${width * scale}x${height * scale}, ${sizeKb} KB)`,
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
      width: 920,
      height: 784,
      scale: 2,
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
