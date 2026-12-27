import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  resolve: {
    dedupe: ["pixi.js", "gsap"],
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
