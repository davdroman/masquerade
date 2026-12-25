import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { buildFirefoxManifest } from "./scripts/manifest.mjs";

const isVitest = Boolean(process.env.VITEST);
const browserTarget = process.env.BROWSER_TARGET === "firefox" ? "firefox" : "chrome";
const outDir = browserTarget === "firefox" ? "dist-firefox" : "dist-chrome";

function targetManifestPlugin(): Plugin {
  return {
    name: "masquerade-target-manifest",
    closeBundle() {
      if (browserTarget !== "firefox") return;
      const srcManifestPath = path.resolve(__dirname, "public", "manifest.json");
      const outManifestPath = path.resolve(__dirname, outDir, "manifest.json");
      const chromeManifest = JSON.parse(readFileSync(srcManifestPath, "utf8"));
      const firefoxManifest = buildFirefoxManifest(chromeManifest);
      writeFileSync(outManifestPath, `${JSON.stringify(firefoxManifest, null, 2)}\n`, "utf8");
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [react(), targetManifestPlugin()],
  define: isVitest
    ? undefined
    : {
        __BROWSER_TARGET__: JSON.stringify(browserTarget),
      },
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        popup: "popup.html",
        background: "src/background/index.ts",
      },
      output: {
        entryFileNames: (chunkInfo) => {
          if (chunkInfo.name === "background") {
            return "background.js";
          }
          return "assets/[name]-[hash].js";
        },
        chunkFileNames: "assets/[name]-[hash].js",
        assetFileNames: "assets/[name]-[hash][extname]",
      },
    },
  },
});
