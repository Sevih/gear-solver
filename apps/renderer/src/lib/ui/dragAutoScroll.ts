/**
 * Scrolling a list while dragging over its edges (sevih, 16/12 16:35: « drag
 * & drop ne fait pas défiler la liste »). A native drag only scrolls the
 * window, never a scrolling `div`: the list's `dragover` (fired over and over
 * while the pointer rests) scrolls it when the pointer is near its top or
 * bottom edge, faster the nearer it is.
 */
import type { DragEvent } from "react";

/** The band, at each edge, where a drag scrolls (px). */
export const DRAG_SCROLL_BAND = 64;
/** The most a `dragover` scrolls (px). */
export const DRAG_SCROLL_MAX = 24;

/** How far a `dragover` at `y` scrolls a box spanning `top`..`bottom`:
 *  negative up, positive down, 0 outside the edge bands. */
export function dragScrollDelta(y: number, top: number, bottom: number, band = DRAG_SCROLL_BAND, max = DRAG_SCROLL_MAX): number {
  const b = Math.min(band, (bottom - top) / 3);
  if (b <= 0) return 0;
  if (y < top + b) return -Math.ceil(max * Math.min(1, (top + b - y) / b));
  if (y > bottom - b) return Math.ceil(max * Math.min(1, (y - (bottom - b)) / b));
  return 0;
}

/** The list's `onDragOver`: scrolls it near its edges. */
export function scrollOnDragOver(e: DragEvent<HTMLElement>): void {
  const el = e.currentTarget;
  const box = el.getBoundingClientRect();
  const d = dragScrollDelta(e.clientY, box.top, box.bottom);
  if (d !== 0) el.scrollTop += d;
}
