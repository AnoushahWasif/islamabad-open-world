import { expect, test, type Page } from "@playwright/test";

// Anything that goes wrong in the page fails the test: console errors and warnings, uncaught
// exceptions, failed or refused requests, and CSP violations.
let problems: string[] = [];

// One exception: with no GPU (CI), Chrome's software GL driver logs performance hints such as
// "GPU stall due to ReadPixels" when it reads frames back to show them. They come from the browser,
// not the game, and a real GPU doesn't log them. Only these, by their exact shape, are let through.
const DRIVER_HINT = /^\[\.WebGL-0x[0-9a-f]+\]GL Driver Message \(OpenGL, Performance, /;

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on("console", (m) => {
    if (m.type() === "warning" && DRIVER_HINT.test(m.text())) return;
    if (m.type() === "error" || m.type() === "warning") problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`page error: ${e.message}`));
  page.on("requestfailed", (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText ?? "?"})`));
  page.on("response", (r) => {
    if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => console.error(`CSP violation: ${e.violatedDirective} ${e.blockedURI}`));
  });
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

/** Opens the game and waits until it's drawing frames. */
async function play(page: Page): Promise<void> {
  const maps = ["map/city.json", "map/terrain.json", "map/lanes.json"].map((f) => page.waitForResponse((r) => r.url().endsWith(f) && r.status() === 200));
  await page.goto("./");
  await Promise.all(maps);
  const stats = page.locator(".overlay");
  await expect(stats).toHaveText(/\d+ draws/);
  // a frame with nothing drawn would mean WebGL started but the city didn't
  await expect.poll(async () => Number(/(\d+) draws/.exec((await stats.textContent()) ?? "")?.[1] ?? 0)).toBeGreaterThan(10);
}

test("loads the city and draws it with no errors", async ({ page }) => {
  await play(page);
  await expect(page.locator("#app > canvas:not(.minimap)")).toBeVisible();
  await expect(page.locator("canvas.minimap")).toBeVisible();
  await expect(page.locator(".credits")).toContainText("OpenStreetMap");
  await expect(page.locator(".speed")).toHaveText("0 km/h");
});

test("drives with the keyboard", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard driving is the desktop's");
  await play(page);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => Number.parseInt((await page.locator(".speed").textContent()) ?? "0", 10)).toBeGreaterThan(5);
  await page.keyboard.up("KeyW");
});

test("shows the touch pads on a phone, and no keyboard hint", async ({ page, isMobile }) => {
  test.skip(!isMobile, "phones only");
  await play(page);
  await expect(page.locator(".pads").first()).toBeVisible();
  await expect(page.locator(".pad-camera")).toBeVisible();
  await expect(page.locator(".hint")).toBeHidden();
});

test("starts a time trial with a countdown", async ({ page }) => {
  await play(page);
  await page.locator(".trials summary").click();
  await page.locator(".trials li").first().getByRole("button", { name: "Start" }).click();
  await expect(page.locator(".trial-hud")).toContainText("Jinnah Avenue");
  await expect(page.locator(".countdown")).toHaveText(/^(3|2|1|Go)$/);
  // the menus hide while a run is on, and Stop ends it
  await expect(page.locator(".menus")).toBeHidden();
  await page.locator(".trial-hud").getByRole("button", { name: "Stop" }).click();
  await expect(page.locator(".trial-hud")).toBeHidden();
});

test("changes the time and the weather from the menu", async ({ page }) => {
  await play(page);
  const menu = page.locator(".clock");
  await menu.locator("summary").click();
  await menu.getByRole("button", { name: "Night" }).click();
  await menu.getByRole("button", { name: "Rain" }).click();
  await expect(menu.locator("summary")).toContainText("rain");
  await expect(menu.getByRole("button", { name: "Rain" })).toHaveAttribute("aria-pressed", "true");
  const hour = Number.parseInt((await menu.locator("summary").textContent()) ?? "", 10);
  expect(hour >= 18 || hour < 5).toBe(true);
});
