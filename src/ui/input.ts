// Keyboard and pointer state for the fly camera. Touch controls for driving come on day 5; for
// now a finger drag looks around, like a mouse drag.

import type { FlyInput } from "../world/fly.ts";

export type Input = { read(): FlyInput };

export function listen(target: HTMLElement): Input {
  const keys = new Set<string>();
  let lookX = 0;
  let lookY = 0;
  let dragging: number | undefined;

  window.addEventListener("keydown", (e) => keys.add(e.code));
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
      const input: FlyInput = {
        forward: axis(["KeyW", "ArrowUp"], ["KeyS", "ArrowDown"]),
        right: axis(["KeyD", "ArrowRight"], ["KeyA", "ArrowLeft"]),
        rise: axis(["KeyE"], ["KeyQ"]),
        fast: keys.has("ShiftLeft") || keys.has("ShiftRight"),
        lookX,
        lookY,
      };
      lookX = 0;
      lookY = 0;
      return input;
    },
  };
}
