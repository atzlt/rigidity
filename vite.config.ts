import { resolve } from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  resolve: {
    dedupe: ["pixi.js", "gsap"],
  },
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, "index.html"),
        advanced: resolve(import.meta.dirname, "advanced.html"),
      },
    },
  },
  server: {
    fs: {
      allow: [".."],
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
  },
});
