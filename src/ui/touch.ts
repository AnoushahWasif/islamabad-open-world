// On-screen pads for phones. Each finger is tracked by its pointer id, so steering and gas work
// together. A touch keeps its pad until the finger lifts (the browser captures touch pointers to
// the element they started on), which forgives a thumb that drifts.

import type { Controls } from "./input.ts";

// Order on screen: the gas ends up at the right edge, under a resting right thumb.
export const PADS = ["left", "right", "handbrake", "brake", "gas"] as const;
export type Pad = (typeof PADS)[number];
export type TouchDrive = { throttle: number; steer: number; handbrake: boolean };

export class Presses {
  private readonly byPointer = new Map<number, Pad>();

  press(pointerId: number, pad: Pad): void {
    this.byPointer.set(pointerId, pad);
  }

  release(pointerId: number): void {
    this.byPointer.delete(pointerId);
  }

  clear(): void {
    this.byPointer.clear();
  }

  held(pad: Pad): boolean {
    for (const p of this.byPointer.values()) if (p === pad) return true;
    return false;
  }

  drive(): TouchDrive {
    const axis = (plus: Pad, minus: Pad) => (this.held(plus) ? 1 : 0) - (this.held(minus) ? 1 : 0);
    return { throttle: axis("gas", "brake"), steer: axis("right", "left"), handbrake: this.held("handbrake") };
  }
}

const clamp1 = (v: number) => Math.min(1, Math.max(-1, v));

/** Keyboard and touch together. The pads also move the free camera, like W/A/S/D do. */
export function combine(keys: Controls, touch: TouchDrive, switchCamera: boolean): Controls {
  const throttle = clamp1(keys.throttle + touch.throttle);
  const steer = clamp1(keys.steer + touch.steer);
  return {
    ...keys,
    throttle,
    steer,
    forward: clamp1(keys.forward + touch.throttle),
    right: clamp1(keys.right + touch.steer),
    handbrake: keys.handbrake || touch.handbrake,
    switchCamera: keys.switchCamera || switchCamera,
  };
}

const LABELS: Record<Pad, [text: string, name: string]> = {
  left: ["◀", "Steer left"],
  right: ["▶", "Steer right"],
  gas: ["Gas", "Accelerate"],
  brake: ["Brake", "Brake and reverse"],
  handbrake: ["Hand", "Handbrake"],
};

export type TouchPads = { read(): { drive: TouchDrive; switchCamera: boolean }; toggleCamera(): void };

/** Adds the pads. They're hidden by CSS until the device has a touch screen or a finger is seen. */
export function addTouchPads(app: HTMLElement): TouchPads {
  const presses = new Presses();
  let switchCamera = false;

  const showTouch = () => app.classList.add("touch");
  if (window.matchMedia("(pointer: coarse)").matches) showTouch();
  window.addEventListener("pointerdown", (e) => {
    if (e.pointerType === "touch") showTouch();
  });

  const button = (className: string, text: string, name: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = className;
    b.textContent = text;
    b.setAttribute("aria-label", name);
    b.addEventListener("contextmenu", (e) => e.preventDefault()); // long press opens a menu otherwise
    return b;
  };

  const groups = { steer: document.createElement("div"), pedals: document.createElement("div") };
  groups.steer.className = "pads pads-steer";
  groups.pedals.className = "pads pads-pedals";
  for (const pad of PADS) {
    const [text, name] = LABELS[pad];
    const b = button(`pad pad-${pad}`, text, name);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      presses.press(e.pointerId, pad);
    });
    for (const end of ["pointerup", "pointercancel", "lostpointercapture"] as const) {
      b.addEventListener(end, (e) => presses.release(e.pointerId));
    }
    (pad === "left" || pad === "right" ? groups.steer : groups.pedals).append(b);
  }

  const toggleCamera = () => {
    switchCamera = true;
  };
  // the menu turns the free camera on; this shows only while it is, so there's a quick way back
  const camera = button("pad-camera", "Back to car", "Leave the free camera and go back to the car");
  camera.addEventListener("click", toggleCamera);

  // Switching apps or locking the phone can swallow the pointerup, so the gas would stick.
  window.addEventListener("blur", () => presses.clear());
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) presses.clear();
  });

  app.append(groups.steer, groups.pedals, camera);
  return {
    toggleCamera,
    read() {
      const out = { drive: presses.drive(), switchCamera };
      switchCamera = false;
      return out;
    },
  };
}
