// Enter starts the Optimizer's solve, never from a field or a button, nor with
// a window or a filter panel open.
import { describe, expect, it } from "vitest";
import { enterStartsSolve, type EnterEvent } from "../src/screens/builder/enterSolve.js";

const doc = (open = false) => ({ querySelector: () => (open ? {} : null) }) as unknown as Document;
const press = (over: Partial<EnterEvent> = {}): EnterEvent =>
  ({ key: "Enter", repeat: false, defaultPrevented: false, ctrlKey: false, altKey: false, metaKey: false, shiftKey: false, target: { closest: () => null }, ...over });

describe("enterStartsSolve", () => {
  it("on the bare screen", () => {
    expect(enterStartsSolve(press(), doc())).toBe(true);
    expect(enterStartsSolve(press({ target: null }), doc())).toBe(true);
  });
  it("not from a field or a button, a window open, another key, a held one or one already used", () => {
    expect(enterStartsSolve(press({ target: { closest: () => ({}) } }), doc())).toBe(false);
    expect(enterStartsSolve(press(), doc(true))).toBe(false);
    for (const over of [{ key: " " }, { repeat: true }, { defaultPrevented: true }, { ctrlKey: true }, { shiftKey: true }]) {
      expect(enterStartsSolve(press(over), doc())).toBe(false);
    }
  });
});
