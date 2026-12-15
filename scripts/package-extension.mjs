import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const distDir = path.join(repoRoot, "dist");
const publicManifestPath = path.join(repoRoot, "public", "manifest.json");

const REQUIRED_DIST_FILES = [
  "manifest.json",
  "popup.html",
  "background.js",
  "content.js",
];

function main() {
  if (!existsSync(publicManifestPath)) {
    throw new Error(`Missing ${publicManifestPath}`);
  }

  const publicManifest = JSON.parse(readFileSync(publicManifestPath, "utf8"));
  const version = publicManifest.version;
  if (typeof version !== "string" || version.trim().length === 0) {
    throw new Error(`Invalid or missing "version" in ${publicManifestPath}`);
  }

  for (const relFile of REQUIRED_DIST_FILES) {
    const absFile = path.join(distDir, relFile);
    if (!existsSync(absFile)) {
      throw new Error(
        `Missing required build artifact dist/${relFile}. Run "pnpm run build" first.`,
      );
    }
  }

  const distManifest = JSON.parse(
    readFileSync(path.join(distDir, "manifest.json"), "utf8"),
  );
  if (distManifest.version !== version) {
    throw new Error(
      `Version mismatch: public/manifest.json has "${version}" but dist/manifest.json has "${distManifest.version}". Run "pnpm run build" first.`,
    );
  }

  const releaseDir = path.join(repoRoot, "release");
  const storeAssetsDir = path.join(repoRoot, "store-assets");
  mkdirSync(releaseDir, { recursive: true });
  mkdirSync(storeAssetsDir, { recursive: true });

  const zipName = `masquerade-v${version}.zip`;
  const releaseZipPath = path.join(releaseDir, zipName);
  const storeZipPath = path.join(storeAssetsDir, zipName);

  // Remove any previous archive so stale files are never retained by zip -qr
  rmSync(releaseZipPath, { force: true });
  rmSync(storeZipPath, { force: true });

  execFileSync("zip", ["-qr", releaseZipPath, "."], {
    cwd: distDir,
    stdio: "inherit",
  });

  copyFileSync(releaseZipPath, storeZipPath);

  const sizeKb = (statSync(releaseZipPath).size / 1024).toFixed(1);
  console.log(`Packaged ${path.relative(repoRoot, releaseZipPath)} (${sizeKb} KB)`);
  console.log(`Copied   ${path.relative(repoRoot, storeZipPath)} (${sizeKb} KB)`);
}

main();
