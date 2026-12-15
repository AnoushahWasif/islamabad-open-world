// Keyboard and pointer state. The same keys drive the car and move the free camera. Touch
// controls for driving come on day 5; for now a finger drag looks around, like a mouse drag.

import type { CarInput } from "../car/car.ts";
import type { FlyInput } from "../world/fly.ts";

export type Controls = FlyInput & CarInput & { switchCamera: boolean };
export type Input = { read(): Controls };

// Keys the page would otherwise use for scrolling or pressing a focused link.
const CLAIMED = new Set(["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export function listen(target: HTMLElement): Input {
  const keys = new Set<string>();
  let lookX = 0;
  let lookY = 0;
  let dragging: number | undefined;
  let switchCamera = false;

  window.addEventListener("keydown", (e) => {
    if (CLAIMED.has(e.code)) e.preventDefault();
    if (e.code === "KeyF" && !e.repeat) switchCamera = true;
    keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  target.addEventListener("pointerdown", (e) => {
    dragging = e.pointerId;
    target.setPointerCapture(e.pointerId);
  });
  target.addEventListener("pointermove", (e) => {
    if (e.pointerId !== dragging) return;
    lookX += e.movementX;
    lookY += e.movementY;
  });
  const stop = (e: PointerEvent) => {
    if (e.pointerId === dragging) dragging = undefined;
  };
  target.addEventListener("pointerup", stop);
  target.addEventListener("pointercancel", stop);

  const axis = (plus: string[], minus: string[]) =>
    (plus.some((k) => keys.has(k)) ? 1 : 0) - (minus.some((k) => keys.has(k)) ? 1 : 0);

  return {
    read() {
      const forward = axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]);
      const right = axis(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]);
      const controls: Controls = {
        forward,
        right,
        rise: axis(["KeyE"], ["KeyQ"]),
        fast: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        lookX,
        lookY,
        throttle: forward,
        steer: right,
        handbrake: keys.has("Space"),
        switchCamera,
      };
      lookX = 0;
      lookY = 0;
      switchCamera = false;
      return controls;
    },
  };
}
