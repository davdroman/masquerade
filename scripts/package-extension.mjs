import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const publicManifestPath = path.join(repoRoot, "public", "manifest.json");

const REQUIRED_DIST_FILES = [
  "manifest.json",
  "popup.html",
  "background.js",
  "content.js",
];

function assertDistValid(distDir, label, expectedVersion, validateManifest) {
  for (const relFile of REQUIRED_DIST_FILES) {
    const absFile = path.join(distDir, relFile);
    if (!existsSync(absFile)) {
      throw new Error(
        `Missing required ${label} build artifact ${path.relative(repoRoot, absFile)}. Run "pnpm run build" first.`,
      );
    }
  }

  const distManifest = JSON.parse(
    readFileSync(path.join(distDir, "manifest.json"), "utf8"),
  );
  if (distManifest.version !== expectedVersion) {
    throw new Error(
      `Version mismatch: public/manifest.json has "${expectedVersion}" but ${path.relative(repoRoot, path.join(distDir, "manifest.json"))} has "${distManifest.version}". Run "pnpm run build" first.`,
    );
  }
  validateManifest(distManifest);
}

function zipDirectory(sourceDir, releaseZipPath, storeZipPath) {
  rmSync(releaseZipPath, { force: true });
  rmSync(storeZipPath, { force: true });

  execFileSync("zip", ["-qr", releaseZipPath, "."], {
    cwd: sourceDir,
    stdio: "inherit",
  });

  copyFileSync(releaseZipPath, storeZipPath);

  const sizeKb = (statSync(releaseZipPath).size / 1024).toFixed(1);
  console.log(`Packaged ${path.relative(repoRoot, releaseZipPath)} (${sizeKb} KB)`);
  console.log(`Copied   ${path.relative(repoRoot, storeZipPath)} (${sizeKb} KB)`);
}

function packageSourceArchive(releaseZipPath) {
  rmSync(releaseZipPath, { force: true });

  execFileSync(
    "zip",
    [
      "-qr",
      releaseZipPath,
      ".",
      "-x",
      ".git/*",
      "node_modules/*",
      "dist-chrome/*",
      "dist-firefox/*",
      "release/*",
      "store-assets/*",
      ".screenshots/*",
      ".agents/*",
      ".claude/*",
      "*.DS_Store",
      "**/*.DS_Store",
      "*.log",
    ],
    {
      cwd: repoRoot,
      stdio: "inherit",
    },
  );

  // Include a clean npm package-lock.json inside the AMO source archive so
  // Mozilla reviewers can build reproducibly with stock Node + npm (`npm ci &&
  // npm run build:firefox`) without installing pnpm, while keeping the repo
  // pnpm-only.
  const tempDir = mkdtempSync(path.join(os.tmpdir(), "masquerade-amo-lock-"));
  try {
    copyFileSync(path.join(repoRoot, "package.json"), path.join(tempDir, "package.json"));
    execFileSync("npm", ["install", "--package-lock-only", "--no-audit", "--no-fund"], {
      cwd: tempDir,
      stdio: "inherit",
    });
    execFileSync("zip", ["-qj", releaseZipPath, path.join(tempDir, "package-lock.json")], {
      stdio: "inherit",
    });
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }

  const sizeKb = (statSync(releaseZipPath).size / 1024).toFixed(1);
  console.log(`Packaged ${path.relative(repoRoot, releaseZipPath)} (${sizeKb} KB)`);
}

function main() {
  if (!existsSync(publicManifestPath)) {
    throw new Error(`Missing ${publicManifestPath}`);
  }

  const publicManifest = JSON.parse(readFileSync(publicManifestPath, "utf8"));
  const version = publicManifest.version;
  if (typeof version !== "string" || version.trim().length === 0) {
    throw new Error(`Invalid or missing "version" in ${publicManifestPath}`);
  }

  const chromeDistDir = path.join(repoRoot, "dist-chrome");
  const firefoxDistDir = path.join(repoRoot, "dist-firefox");

  assertDistValid(chromeDistDir, "Chrome", version, (manifest) => {
    if (!manifest.background?.service_worker) {
      throw new Error("Chrome dist-chrome/manifest.json must declare background.service_worker.");
    }
    if (!manifest.side_panel?.default_path) {
      throw new Error("Chrome dist-chrome/manifest.json must declare side_panel.default_path.");
    }
  });

  assertDistValid(firefoxDistDir, "Firefox", version, (manifest) => {
    if (!Array.isArray(manifest.background?.scripts) || manifest.background.scripts.length === 0) {
      throw new Error("Firefox dist-firefox/manifest.json must declare background.scripts.");
    }
    if (manifest.background?.service_worker) {
      throw new Error("Firefox dist-firefox/manifest.json must not declare background.service_worker.");
    }
    if (!manifest.sidebar_action?.default_panel) {
      throw new Error("Firefox dist-firefox/manifest.json must declare sidebar_action.default_panel.");
    }
    if (manifest.side_panel) {
      throw new Error("Firefox dist-firefox/manifest.json must not declare side_panel.");
    }
    const perms = new Set(manifest.permissions ?? []);
    if (perms.has("sidePanel") || perms.has("favicon")) {
      throw new Error("Firefox dist-firefox/manifest.json must not request Chrome-only permissions.");
    }
    const gecko = manifest.browser_specific_settings?.gecko;
    if (!gecko?.id || !gecko?.data_collection_permissions?.required?.length) {
      throw new Error(
        "Firefox dist-firefox/manifest.json must declare browser_specific_settings.gecko.id and data_collection_permissions.",
      );
    }
  });

  const releaseDir = path.join(repoRoot, "release");
  const storeAssetsDir = path.join(repoRoot, "store-assets");
  mkdirSync(releaseDir, { recursive: true });
  mkdirSync(storeAssetsDir, { recursive: true });

  // Chrome Web Store package
  zipDirectory(
    chromeDistDir,
    path.join(releaseDir, `masquerade-v${version}-chrome.zip`),
    path.join(storeAssetsDir, `masquerade-v${version}-chrome.zip`),
  );

  // Firefox Add-ons (AMO) package
  zipDirectory(
    firefoxDistDir,
    path.join(releaseDir, `masquerade-v${version}-firefox.zip`),
    path.join(storeAssetsDir, `masquerade-v${version}-firefox.zip`),
  );

  // AMO reviewer source archive (required for Vite/TypeScript builds)
  packageSourceArchive(path.join(releaseDir, `masquerade-v${version}-source.zip`));
}

main();
