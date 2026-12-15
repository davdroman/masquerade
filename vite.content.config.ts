import { defineConfig } from "vite";

export default defineConfig({
  publicDir: false,
  build: {
    outDir: "dist",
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
