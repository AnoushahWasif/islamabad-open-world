// The time and weather menu: the time and weather in its summary, buttons to jump to a time of day,
// pause, and the weather to have.

import { formatClock } from "../game/clock.ts";
import type { Kind, Mode } from "../game/weather.ts";

type Handlers = { set(hour: number): void; pause(paused: boolean): void; weather(mode: Mode): void };

const MODES: readonly [string, Mode][] = [
  ["Clear", "clear"],
  ["Haze", "haze"],
  ["Rain", "rain"],
  ["Changing", "changing"],
];
const NAMES: Record<Kind, string> = { clear: "clear", haze: "haze", rain: "rain" };

export class ClockUi {
  private readonly menu = document.createElement("details");
  private readonly summary = document.createElement("summary");
  private readonly pause = document.createElement("button");
  private paused = false;

  /** `times` are the jump-to buttons, from presets() for today's date. */
  constructor(menus: HTMLElement, times: readonly [string, number][], mode: Mode, handlers: Handlers) {
    this.menu.className = "clock";
    this.menu.name = "menu";
    const row = document.createElement("div");
    row.className = "clock-buttons";
    for (const [label, hour] of times) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.addEventListener("click", () => {
        b.blur();
        handlers.set(hour);
      });
      row.append(b);
    }
    this.pause.type = "button";
    this.pause.textContent = "Pause clock";
    this.pause.addEventListener("click", () => {
      this.pause.blur();
      this.paused = !this.paused;
      this.pause.textContent = this.paused ? "Run clock" : "Pause clock";
      handlers.pause(this.paused);
    });
    const weather = document.createElement("div");
    weather.className = "clock-buttons";
    weather.setAttribute("role", "group");
    weather.setAttribute("aria-label", "Weather");
    const choices = MODES.map(([label, m]) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = label;
      b.setAttribute("aria-pressed", String(m === mode));
      b.addEventListener("click", () => {
        b.blur();
        for (const c of choices) c.setAttribute("aria-pressed", String(c === b));
        handlers.weather(m);
      });
      return b;
    });
    weather.append(...choices);
    this.menu.append(this.summary, row, this.pause, weather);
    menus.append(this.menu);
  }

  /** Every frame, with the weather now (or on its way); only touches the page when the text changes. */
  update(hour: number, kind: Kind): void {
    const text = `${formatClock(hour)}${this.paused ? " (paused)" : ""} · ${NAMES[kind]}`;
    if (this.summary.textContent !== text) this.summary.textContent = text;
  }
}
