/**
 * Scrolling a list while dragging over its edges (`lib/ui/dragAutoScroll.ts`,
 * sevih 16/12 16:35): the Presets tab (the Heroes list has no drag since
 * the hero ranks come from the presets, 16/12 17:22).
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DRAG_SCROLL_MAX, dragScrollDelta, scrollOnDragOver } from "../src/lib/ui/dragAutoScroll.js";
import type { DragEvent } from "react";

describe("dragScrollDelta", () => {
  it("scrolls up near the top, down near the bottom, faster nearer the edge; not in between", () => {
    expect(dragScrollDelta(100, 100, 700)).toBe(-DRAG_SCROLL_MAX);
    expect(dragScrollDelta(132, 100, 700)).toBe(-12);
    expect(dragScrollDelta(164, 100, 700)).toBe(0);
    expect(dragScrollDelta(400, 100, 700)).toBe(0);
    expect(dragScrollDelta(668, 100, 700)).toBe(12);
    expect(dragScrollDelta(700, 100, 700)).toBe(DRAG_SCROLL_MAX);
    // Past the edge (the pointer left the box): full speed.
    expect(dragScrollDelta(40, 100, 700)).toBe(-DRAG_SCROLL_MAX);
  });
  it("a short box keeps a middle where nothing scrolls", () => {
    expect(dragScrollDelta(150, 100, 250)).toBe(0);
    expect(dragScrollDelta(110, 100, 250)).toBeLessThan(0);
    expect(dragScrollDelta(10, 10, 10)).toBe(0);
  });
  it("the list's dragover moves its scrollTop", () => {
    const el = { scrollTop: 300, getBoundingClientRect: () => ({ top: 0, bottom: 600 }) };
    scrollOnDragOver({ currentTarget: el, clientY: 590 } as unknown as DragEvent<HTMLElement>);
    expect(el.scrollTop).toBeGreaterThan(300);
    scrollOnDragOver({ currentTarget: el, clientY: 300 } as unknown as DragEvent<HTMLElement>);
    const mid = el.scrollTop;
    scrollOnDragOver({ currentTarget: el, clientY: 2 } as unknown as DragEvent<HTMLElement>);
    expect(el.scrollTop).toBeLessThan(mid);
  });
  it("wired on the Settings panes (Presets), no longer on the Heroes list", () => {
    const src = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");
    expect(src("../src/design/settings/SettingsModal.tsx")).toContain("overflow-y-auto px-4.5 py-4\" onDragOver={scrollOnDragOver}");
    expect(src("../src/screens/BuildsScreen.tsx")).not.toContain("scrollOnDragOver");
  });
});
