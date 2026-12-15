import { describe, expect, it } from "vitest";

import type { Controls } from "../src/ui/input.ts";
import { combine, Presses } from "../src/ui/touch.ts";

const keys: Controls = {
  forward: 0,
  right: 0,
  rise: 0,
  fast: false,
  lookX: 0,
  lookY: 0,
  throttle: 0,
  steer: 0,
  handbrake: false,
  switchCamera: false,
};

describe("Presses", () => {
  it("tracks several fingers at once: gas while steering", () => {
    const p = new Presses();
    p.press(1, "gas");
    p.press(2, "left");
    expect(p.drive()).toEqual({ throttle: 1, steer: -1, handbrake: false });
    p.release(2);
    expect(p.drive()).toEqual({ throttle: 1, steer: 0, handbrake: false });
  });

  it("keeps a pad held while another finger on it is still down", () => {
    const p = new Presses();
    p.press(1, "gas");
    p.press(2, "gas");
    p.release(1);
    expect(p.held("gas")).toBe(true);
  });

  it("cancels out opposite pads", () => {
    const p = new Presses();
    p.press(1, "gas");
    p.press(2, "brake");
    p.press(3, "left");
    p.press(4, "right");
    expect(p.drive()).toEqual({ throttle: 0, steer: 0, handbrake: false });
  });

  it("ignores releasing a finger it never saw, and clear lets go of everything", () => {
    const p = new Presses();
    p.press(1, "handbrake");
    p.release(99);
    expect(p.drive().handbrake).toBe(true);
    p.clear();
    expect(p.drive()).toEqual({ throttle: 0, steer: 0, handbrake: false });
  });

  it("moves a pointer that lands on a new pad without a release (missed pointerup)", () => {
    const p = new Presses();
    p.press(1, "gas");
    p.press(1, "brake");
    expect(p.drive().throttle).toBe(-1);
  });
});

describe("combine", () => {
  it("passes keyboard input through when no pad is touched", () => {
    const k = { ...keys, throttle: 1, forward: 1, steer: -1, right: -1, fast: true };
    expect(combine(k, { throttle: 0, steer: 0, handbrake: false }, false)).toEqual(k);
  });

  it("drives from the pads alone, for the car and the free camera", () => {
    const c = combine(keys, { throttle: -1, steer: 1, handbrake: true }, true);
    expect(c).toMatchObject({ throttle: -1, steer: 1, forward: -1, right: 1, handbrake: true, switchCamera: true });
  });

  it("never goes past full when both press the same way, and cancels when they disagree", () => {
    const both = combine({ ...keys, throttle: 1, forward: 1 }, { throttle: 1, steer: 0, handbrake: false }, false);
    expect([both.throttle, both.forward]).toEqual([1, 1]);
    const against = combine({ ...keys, steer: 1, right: 1 }, { throttle: 0, steer: -1, handbrake: false }, false);
    expect([against.steer, against.right]).toEqual([0, 0]);
  });
});
