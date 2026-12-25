import { defineConfig } from "vite";

const browserTarget = process.env.BROWSER_TARGET === "firefox" ? "firefox" : "chrome";
const outDir = browserTarget === "firefox" ? "dist-firefox" : "dist-chrome";

export default defineConfig({
  publicDir: false,
  define: {
    __BROWSER_TARGET__: JSON.stringify(browserTarget),
  },
  build: {
    outDir,
    emptyOutDir: false,
    sourcemap: false,
    rollupOptions: {
      input: "src/content/index.ts",
      output: {
        format: "iife",
        inlineDynamicImports: true,
        entryFileNames: "content.js",
      },
    },
  },
});
