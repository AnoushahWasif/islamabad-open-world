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

/** Opens the game, waits until it's drawing frames, and closes the intro. */
async function play(page: Page): Promise<void> {
  await open(page);
  await page.getByRole("button", { name: "Start driving" }).click();
  await expect(page.locator(".intro")).toBeHidden();
}

async function openMenu(page: Page): Promise<void> {
  await page.locator(".menus > summary").click();
  await expect(page.locator(".menu-list")).toBeVisible();
}

async function open(page: Page): Promise<void> {
  const maps = ["map/city.json", "map/terrain.json", "map/lanes.json"].map((f) => page.waitForResponse((r) => r.url().endsWith(f) && r.status() === 200));
  await page.goto("./");
  await Promise.all(maps);
  const stats = page.locator(".overlay"); // hidden, but kept up to date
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

test("says what the game is about on the first visit, then points to a postcard", async ({ page, isMobile }) => {
  await open(page);
  const intro = page.getByRole("dialog", { name: "Islamabad Open World" });
  await expect(intro).toContainText("Find 8 postcards");
  await expect(intro).toContainText("Beat 3 time trials");
  // all of the card is on screen, the button included
  const [card, size] = [await intro.boundingBox(), page.viewportSize()];
  expect(card && size && card.y >= 0 && card.y + card.height <= size.height).toBe(true);
  // a tap outside the card, or a key, skips it
  if (isMobile) await page.touchscreen.tap(20, 200);
  else await page.keyboard.press("KeyW");
  await expect(intro).toBeHidden();
  await expect(page.locator(".guide")).toHaveText(/▲.+ · [\d.]+ k?m$/);
  // not again on the next visit, unless asked for
  await open(page);
  await expect(intro).toBeHidden();
  await openMenu(page);
  await page.getByRole("button", { name: "How to play" }).click();
  await expect(intro).toBeVisible();
});

test("drives with the keyboard", async ({ page, isMobile }) => {
  test.skip(isMobile, "keyboard driving is the desktop's");
  await play(page);
  await page.keyboard.down("KeyW");
  await expect.poll(async () => Number.parseInt((await page.locator(".speed").textContent()) ?? "0", 10)).toBeGreaterThan(5);
  await page.keyboard.up("KeyW");
});

/** Which of these overlap each other or run off the screen. Every one has to be showing. */
async function clashes(page: Page, selectors: string[]): Promise<string[]> {
  const size = page.viewportSize();
  if (!size) throw new Error("no viewport");
  const boxes = await Promise.all(
    selectors.map(async (name) => {
      const box = await page.locator(name).boundingBox();
      if (!box) throw new Error(`${name} isn't showing`);
      return { name, ...box };
    }),
  );
  const bad: string[] = [];
  boxes.forEach((a, i) => {
    if (a.x < 0 || a.y < 0 || a.x + a.width > size.width || a.y + a.height > size.height) bad.push(`${a.name} off screen`);
    for (const b of boxes.slice(i + 1)) {
      if (a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) bad.push(`${a.name} on ${b.name}`);
    }
  });
  return bad;
}

for (const [name, width, height] of [
  ["sideways", 844, 390],
  ["sideways, small", 667, 331],
  ["upright", 390, 780],
  ["upright, small", 360, 640],
] as const) {
  test(`keeps everything apart on a phone held ${name}`, async ({ page, isMobile }) => {
    test.skip(!isMobile, "phones only");
    await page.setViewportSize({ width, height });
    await play(page);
    const always = [".minimap", ".pads-steer", ".pads-pedals", ".speed", ".credits", ".menus > summary"];
    await expect(page.locator(".overlay")).toBeHidden();
    expect(await clashes(page, [...always, ".guide"])).toEqual([]);
    // the stats, once asked for
    await openMenu(page);
    await page.getByRole("button", { name: "Show stats" }).click();
    await expect(page.locator(".menu-list")).toBeHidden();
    expect(await clashes(page, [...always, ".guide", ".overlay"])).toEqual([]);
    // the way back from the free camera
    await openMenu(page);
    await page.getByRole("button", { name: "Free camera" }).click();
    expect(await clashes(page, [...always.filter((s) => s !== ".speed"), ".guide", ".overlay", ".pad-camera"])).toEqual([]);
    await page.locator(".pad-camera").click();
    await expect(page.locator(".pad-camera")).toBeHidden();
    // the open menu can't cover the mini-map or the credit, and a tap on the game closes it
    await openMenu(page);
    await page.locator(".trials summary").click();
    expect(await clashes(page, [".minimap", ".credits", ".menu-list"])).toEqual([]);
    await page.touchscreen.tap(width - 40, height / 2);
    await expect(page.locator(".menu-list")).toBeHidden();
    // every trial, as a longer name makes a wider clock
    const running = [...always.filter((s) => !s.startsWith(".menus")), ".trial-hud", ".countdown", ".overlay"];
    for (const trial of [0, 1, 2]) {
      await openMenu(page);
      const start = page.locator(".trials li").nth(trial).getByRole("button", { name: "Start" });
      if (!(await start.isVisible())) await page.locator(".trials summary").click();
      await start.click();
      expect(await clashes(page, running)).toEqual([]);
      await page.locator(".trial-hud").getByRole("button", { name: "Stop" }).click();
    }
  });
}

test("starts a time trial with a countdown", async ({ page }) => {
  await play(page);
  await openMenu(page);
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
  await openMenu(page);
  const menu = page.locator(".clock");
  await menu.locator("summary").click();
  await menu.getByRole("button", { name: "Night" }).click();
  await menu.getByRole("button", { name: "Rain" }).click();
  await expect(menu.locator("summary")).toContainText("rain");
  await expect(menu.getByRole("button", { name: "Rain" })).toHaveAttribute("aria-pressed", "true");
  const hour = Number.parseInt((await menu.locator("summary").textContent()) ?? "", 10);
  expect(hour >= 18 || hour < 5).toBe(true);
});
