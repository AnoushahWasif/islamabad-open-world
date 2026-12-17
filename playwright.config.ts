import { defineConfig } from "@playwright/test";

// Smoke tests in a real browser, against the production build (so the CSP in index.html applies).
// E2E_CHANNEL=chrome runs them on the installed Chrome instead of a downloaded Chromium.
const port = 4173;

export default defineConfig({
  testDir: "e2e",
  // a CI machine has no GPU, so WebGL runs in software and the first frames are slow
  timeout: 90_000,
  expect: { timeout: 45_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${port}/islamabad-open-world/`,
    channel: process.env.E2E_CHANNEL,
    // Chrome only falls back to software WebGL (SwiftShader) when told it may
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 720 } } },
    { name: "phone", use: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true } },
  ],
  webServer: {
    command: `npm run build && npx vite preview --port ${port} --strictPort`,
    url: `http://localhost:${port}/islamabad-open-world/`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
