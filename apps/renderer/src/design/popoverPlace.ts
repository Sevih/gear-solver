/**
 * Where a hover popover goes: above its trigger, or below when there is no
 * room above (the Optimizer's team banner, against the top of the window), and
 * always whole inside the viewport. Shared by `HoverCard`, `HoverHint` and
 * `RichTooltip`.
 */
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

/** Gap kept from the viewport edges, px. */
export const EDGE_PADDING = 8;

export interface PopoverSize { width: number; height: number }

/** Top-left corner of a `pop`-sized popover for the trigger box `anchor`,
 *  brought back inside `viewport`. `"top"`: centered above it, below when it
 *  doesn't fit above — the side with the more room when it fits on neither.
 *  `"right"`: beside it, on the left when it would overflow on the right. */
export function placePopover(
  anchor: { top: number; bottom: number; left: number; width: number },
  pop: PopoverSize,
  viewport: PopoverSize,
  gap: number,
  placement: "top" | "right" = "top",
): { top: number; left: number } {
  const inside = (at: number, size: number, max: number) => Math.max(EDGE_PADDING, Math.min(at, max - EDGE_PADDING - size));
  if (placement === "right") {
    const right = anchor.left + anchor.width + gap;
    return {
      top: inside((anchor.top + anchor.bottom - pop.height) / 2, pop.height, viewport.height),
      left: inside(right + pop.width > viewport.width - EDGE_PADDING ? anchor.left - gap - pop.width : right, pop.width, viewport.width),
    };
  }
  const roomAbove = anchor.top - gap - EDGE_PADDING;
  const roomBelow = viewport.height - anchor.bottom - gap - EDGE_PADDING;
  const above = pop.height <= roomAbove || (pop.height > roomBelow && roomAbove >= roomBelow);
  return {
    top: inside(above ? anchor.top - gap - pop.height : anchor.bottom + gap, pop.height, viewport.height),
    left: inside(anchor.left + anchor.width / 2 - pop.width / 2, pop.width, viewport.width),
  };
}

/** Refs for the trigger and the portal-mounted popover, and the popover's
 *  style: hidden until measured (same frame), then placed, following scroll,
 *  resize and its own size (an image loading in it) while `open`. */
export function usePopoverPlace(open: boolean, maxWidth: number, gap: number, placement: "top" | "right" = "top"): {
  triggerRef: RefObject<HTMLSpanElement | null>; popRef: RefObject<HTMLDivElement | null>; style: CSSProperties;
} {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const recompute = useCallback(() => {
    const el = triggerRef.current;
    const pop = popRef.current;
    if (!el || !pop) return;
    setPos(placePopover(
      el.getBoundingClientRect(),
      { width: pop.offsetWidth, height: pop.offsetHeight },
      { width: window.innerWidth, height: window.innerHeight },
      gap,
      placement,
    ));
  }, [gap, placement]);
  useLayoutEffect(() => {
    if (!open) return;
    recompute();
    window.addEventListener("scroll", recompute, true);
    window.addEventListener("resize", recompute);
    const sized = new ResizeObserver(recompute);
    if (popRef.current) sized.observe(popRef.current);
    return () => {
      sized.disconnect();
      window.removeEventListener("scroll", recompute, true);
      window.removeEventListener("resize", recompute);
      setPos(null);
    };
  }, [open, recompute]);
  return {
    triggerRef,
    popRef,
    style: {
      position: "fixed", top: pos?.top ?? 0, left: pos?.left ?? 0,
      width: "max-content", maxWidth: `min(${maxWidth}px, calc(100vw - ${2 * EDGE_PADDING}px))`,
      ...(pos ? {} : { visibility: "hidden" as const }),
    },
  };
}
