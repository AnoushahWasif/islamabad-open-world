// The clock's menu: the time in its summary, buttons to jump to a time of day, and pause.

import { formatClock } from "../game/clock.ts";

type Handlers = { set(hour: number): void; pause(paused: boolean): void };

export class ClockUi {
  private readonly menu = document.createElement("details");
  private readonly summary = document.createElement("summary");
  private readonly pause = document.createElement("button");
  private paused = false;

  /** `times` are the jump-to buttons, from presets() for today's date. */
  constructor(menus: HTMLElement, times: readonly [string, number][], handlers: Handlers) {
    this.menu.className = "clock";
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
    this.menu.append(this.summary, row, this.pause);
    menus.append(this.menu);
  }

  /** Every frame; only touches the page when the minute changes. */
  update(hour: number): void {
    const text = `Time ${formatClock(hour)}${this.paused ? " (paused)" : ""}`;
    if (this.summary.textContent !== text) this.summary.textContent = text;
  }
}
