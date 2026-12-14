import { defineConfig } from "vitest/config";

// GitHub Pages serves the site from /<repo>/; VITE_BASE overrides it for other hosts.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/islamabad-open-world/",
  build: { target: "es2022", sourcemap: true },
  test: { include: ["tests/**/*.test.ts"] },
});
