// What the game is about, on one card over the city. It shows once per device; any tap or key
// skips it, and "How to play" in the menus brings it back.

export const SEEN_KEY = "islamabad-open-world/intro-seen";

type Store = Pick<Storage, "getItem" | "setItem">;

/** Whether the card has been closed on this device before. Storage that's blocked counts as no. */
export function introSeen(store: Store | undefined): boolean {
  try {
    return store?.getItem(SEEN_KEY) === "1";
  } catch {
    return false;
  }
}

export function markIntroSeen(store: Store | undefined): void {
  try {
    store?.setItem(SEEN_KEY, "1");
  } catch {
    // blocked or full: it shows again next time, which does no harm
  }
}

const element = (tag: "p" | "h1" | "strong" | "li" | "ul" | "section" | "div", className: string, text = "") => {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
};

export class Intro {
  private readonly screen = element("div", "intro");
  private readonly start = document.createElement("button");
  private readonly store: Store | undefined;

  constructor(app: HTMLElement, menus: HTMLElement, counts: { postcards: number; trials: number }, store: Store | undefined) {
    this.store = store;
    const card = element("section", "intro-card");
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-modal", "true");
    card.setAttribute("aria-labelledby", "intro-title");
    const title = element("h1", "", "Islamabad Open World");
    title.id = "intro-title";
    const goals = element("ul", "intro-goals");
    for (const [what, how] of [
      ["Explore", "Drive anywhere in central Islamabad, by day or night."],
      [`Find ${counts.postcards} postcards`, "Follow the arrow at the top to the nearest one."],
      [`Beat ${counts.trials} time trials`, "Pick one from the Time trials menu."],
    ] as const) {
      const item = element("li", "");
      item.append(element("strong", "", what), ` ${how}`);
      goals.append(item);
    }
    // the stylesheet shows the one that fits the device
    const touch = element("p", "intro-touch", "Steer with your left thumb, gas and brake with your right.");
    const keys = element("p", "intro-keys", "W and S drive and brake, A and D steer, Space is the handbrake.");
    this.start.type = "button";
    this.start.textContent = "Start driving";
    card.append(title, goals, touch, keys, this.start);
    this.screen.append(card);
    this.screen.hidden = true;
    this.screen.addEventListener("click", () => this.close());
    app.append(this.screen);
    window.addEventListener("keydown", (e) => {
      // Tab and the modifiers are for getting about the page, not for skipping
      if (this.isOpen && !["Tab", "Shift", "Control", "Alt", "Meta"].includes(e.key)) this.close();
    });

    const again = document.createElement("button");
    again.type = "button";
    again.className = "how-to-play";
    again.textContent = "How to play";
    again.addEventListener("click", () => this.open());
    menus.append(again);

    if (!introSeen(store)) this.open();
  }

  get isOpen(): boolean {
    return !this.screen.hidden;
  }

  open(): void {
    this.screen.hidden = false;
    this.start.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.start.blur(); // so the keys go back to driving
    this.screen.hidden = true;
    markIntroSeen(this.store);
  }
}
