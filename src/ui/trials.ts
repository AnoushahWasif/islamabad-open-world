// Time trials on screen: the menu to pick a route, the clock while it runs, the countdown, the
// finish card, and the speed. The rules live in src/game/trials.ts.

import { countdownLabel, formatTime, gateLabel, type PlacedRoute, type Trial } from "../game/trials.ts";
import { formatSpeed } from "./overlay.ts";

type Handlers = { start(route: PlacedRoute): void; stop(): void };

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = ""): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = text;
  return e;
}

function button(text: string, onClick: () => void): HTMLButtonElement {
  const b = el("button", "", text);
  b.type = "button";
  b.addEventListener("click", () => {
    b.blur(); // so Space and the arrows go back to driving
    onClick();
  });
  return b;
}

/** Sets text only when it changes: this runs every frame, and most frames nothing has. */
function setText(e: HTMLElement, text: string): void {
  if (e.textContent !== text) e.textContent = text;
}

export class TrialsUi {
  private readonly menu = el("details", "trials");
  private readonly list = el("ul", "");
  private readonly hud = el("div", "trial-hud");
  private readonly hudName = el("span", "trial-name");
  private readonly clock = el("span", "trial-clock");
  private readonly gates = el("span", "trial-gates");
  private readonly countdown = el("div", "countdown");
  private readonly card = el("section", "trial-finish");
  private readonly speed = el("div", "speed");

  private readonly app: HTMLElement;
  private readonly routes: readonly PlacedRoute[];
  private readonly best: (id: string) => number | undefined;
  private readonly handlers: Handlers;

  /** `menus` is the column the menu goes in, under the postcards counter. */
  constructor(app: HTMLElement, menus: HTMLElement, routes: readonly PlacedRoute[], best: (id: string) => number | undefined, handlers: Handlers) {
    this.app = app;
    this.routes = routes;
    this.best = best;
    this.handlers = handlers;
    this.menu.name = "menu";
    this.menu.append(el("summary", "", "Time trials"), this.list);
    menus.append(this.menu);
    this.hud.append(this.hudName, this.clock, this.gates, button("Stop", () => handlers.stop()));
    this.hud.hidden = true;
    this.countdown.hidden = true;
    this.countdown.setAttribute("aria-live", "assertive");
    this.card.hidden = true;
    this.card.setAttribute("aria-live", "polite");
    app.append(this.hud, this.countdown, this.card, this.speed);
    this.refreshMenu();
    window.addEventListener("keydown", (e) => {
      if (e.code === "Escape" && (!this.hud.hidden || !this.card.hidden)) handlers.stop();
    });
  }

  /** Rebuilds the route list, for the best times after a run. */
  refreshMenu(): void {
    this.list.replaceChildren(
      ...this.routes.map((r) => {
        const item = el("li", "");
        const best = this.best(r.id);
        const title = el("strong", "", r.name);
        const facts = el("span", "trial-facts", ` ${r.km} km · ${best === undefined ? "no time yet" : `best ${formatTime(best)}`}`);
        const start = button("Start", () => {
          this.menu.open = false;
          this.handlers.start(r);
        });
        item.append(title, facts, el("p", "", r.blurb), start);
        return item;
      }),
    );
  }

  /** Called every frame with the trial (or none) and the car's speed in m/s. */
  update(trial: Trial | undefined, speed: number): void {
    setText(this.speed, formatSpeed(speed));
    const running = trial !== undefined && !trial.finished;
    this.hud.hidden = !running;
    this.app.classList.toggle("in-trial", running);
    const label = running ? countdownLabel(trial.time) : undefined;
    this.countdown.hidden = label === undefined;
    if (label !== undefined) setText(this.countdown, label);
    if (!running) return;
    setText(this.hudName, trial.route.name);
    setText(this.clock, formatTime(trial.time));
    setText(this.gates, gateLabel(trial));
  }

  /** The finish card; `again` restarts the same route, closing ends the trial. */
  finish(trial: Trial, note: string, newBest: boolean): void {
    const again = button("Again", () => {
      this.closeCard();
      this.handlers.start(trial.route);
    });
    const close = button("Close", () => this.handlers.stop());
    const actions = el("div", "finish-actions");
    actions.append(again, close);
    this.card.classList.toggle("best", newBest);
    this.card.replaceChildren(el("h2", "", trial.route.name), el("p", "finish-time", formatTime(trial.time)), el("p", "finish-note", note), actions);
    this.card.hidden = false;
    this.refreshMenu();
  }

  closeCard(): void {
    this.card.hidden = true;
  }
}
