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

function buildCwsSplitHtml({ images, eyebrow, headline, bullets, stageHtml, stageStyles = "" }) {
  const bulletsMarkup = bullets
    .map(
      ({ title, detail }) => `
        <li class="bullet">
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
    padding-left: 14px;
    border-left: 2px solid #69b3e7;
  }

  .bullet-text {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 15px;
    line-height: 1.42;
  }

  .bullet-text strong {
    color: #eff4f9;
    font-weight: 600;
  }

  .bullet-text span {
    color: #9ba5b0;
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
    headline: "Every Fastmail Masked Email, one click away",
    bullets: [
      {
        title: "Works with multiple accounts",
        detail: "Keep Personal, Work, or family Fastmail accounts together and search them all at once.",
      },
      {
        title: "Finds the right address for this site",
        detail: "Automatically highlights the masked email for whichever website you're visiting.",
      },
      {
        title: "Create and copy in seconds",
        detail: "Generate a fresh address with an optional custom prefix and copy it straight to your clipboard.",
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
    eyebrow: "Sign-Up Helper",
    headline: "Fill or create right on any email field",
    bullets: [
      {
        title: "One-click sign-in",
        detail: "Already have a masked email for this site? Pick it directly from the email field.",
      },
      {
        title: "Create without leaving the form",
        detail: "Generate a brand-new address and fill it in automatically while signing up.",
      },
      {
        title: "Always your choice",
        detail: "Turn the in-page helper on or off anytime in Settings.",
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
    eyebrow: "Built for Fastmail",
    headline: "Feels right at home in your browser",
    bullets: [
      {
        title: "Light & Dark themes",
        detail: "Matches Fastmail's look and adapts automatically to your system theme.",
      },
      {
        title: "Side panel or popup",
        detail: "Keep it docked on the side while you browse, or switch to a compact popup.",
      },
      {
        title: "Easy to scan",
        detail: "Recognize every service at a glance with website icons and clear labels.",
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
    eyebrow: "Private & Open Source",
    headline: "Private by default. Open for anyone to verify.",
    bullets: [
      {
        title: "No inbox access",
        detail: "Only asks for Masked Email permission, so it can never read or send your mail.",
      },
      {
        title: "Stays on your device",
        detail: "Your account token never leaves your computer and is only sent to Fastmail.",
      },
      {
        title: "Keyboard shortcut & open source",
        detail: "Toggle Masquerade from any tab, with every line of code public on GitHub.",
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
