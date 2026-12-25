// The pointer at the top of the screen: an arrow, the nearest landmark still to find, and how far.

import { formatDistance, metresTo, turnTo } from "../game/guide.ts";
import type { Placed } from "../game/landmarks.ts";

export class Pointer {
  private readonly box = document.createElement("div");
  private readonly arrow = document.createElement("span");
  private readonly text = document.createElement("span");

  constructor(app: HTMLElement) {
    this.box.className = "guide";
    this.arrow.className = "guide-arrow";
    this.arrow.textContent = "▲";
    this.arrow.setAttribute("aria-hidden", "true");
    this.box.append(this.arrow, this.text);
    app.append(this.box);
  }

  /** Every frame. `target` is undefined once every postcard is found. */
  update(from: { east: number; north: number; yaw: number }, target: Placed | undefined): void {
    this.arrow.hidden = target === undefined;
    const text = target ? `${target.name} · ${formatDistance(metresTo(from, target))}` : "All postcards found. Try a time trial!";
    if (this.text.textContent !== text) this.text.textContent = text;
    if (!target) return;
    const turn = `rotate(${Math.round((turnTo(from, target) * 180) / Math.PI)}deg)`;
    if (this.arrow.style.transform !== turn) this.arrow.style.transform = turn;
  }
}
