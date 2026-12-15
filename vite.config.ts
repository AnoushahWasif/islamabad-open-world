import { defineConfig } from "vitest/config";

// GitHub Pages serves the site from /<repo>/; VITE_BASE overrides it for other hosts.
export default defineConfig({
  base: process.env.VITE_BASE ?? "/islamabad-open-world/",
  // three.js is most of the bundle (549 KB raw, 137 KB gzipped). The budget that matters is 400 KB
  // gzipped (docs/ARCHITECTURE.md), so Vite's 500 KB raw warning is set just above today's size.
  build: { target: "es2022", sourcemap: true, chunkSizeWarningLimit: 600 },
  // Some tests read the real map (26k walls, 214 tiles); a busy laptop can push them past the 5 s default.
  test: { include: ["tests/**/*.test.ts"], testTimeout: 20_000 },
});
