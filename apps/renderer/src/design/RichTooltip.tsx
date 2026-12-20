/**
 * Hover tooltip that renders arbitrary React content (vs `title="…"` which
 * is plain-text only). Used wherever the tooltip needs in-game colored
 * effect descriptions via `GameText`.
 *
 * Portal-mounted on document.body via fixed positioning so the tooltip
 * always clears parent `overflow: hidden` containers (e.g. the Builder's
 * top panel band). Placed by `popoverPlace.ts`, whole inside the viewport.
 */
import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cx } from "./cx.js";
import { usePopoverPlace } from "./popoverPlace.js";

interface Props {
  /** Rich tooltip body — rendered as-is inside the floating panel. */
  content: ReactNode;
  /** Trigger — wrapped in an inline-flex span so the hover area matches
   *  the child exactly. Wrap the chip / button you want the tooltip on. */
  children: ReactNode;
  /** Optional extra classes for the trigger wrapper. */
  className?: string;
  /** Where the popover sits relative to the trigger. `"top"` (default) centers
   *  it above (below when there is no room above); `"right"` puts it to the right (flipping to the left if it would
   *  overflow). Use `"right"` inside dense vertical lists where an above/below
   *  popover would cover the neighbouring rows. */
  placement?: "top" | "right";
}

const TOOLTIP_MAX_W = 320;
const ANCHOR_GAP = 6;

export function RichTooltip({ content, children, className, placement = "top" }: Props) {
  const [open, setOpen] = useState(false);
  const { triggerRef, popRef, style } = usePopoverPlace(open, TOOLTIP_MAX_W, ANCHOR_GAP, placement);

  return (
    <>
      <span
        ref={triggerRef}
        className={cx("inline-flex", className)}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
      >
        {children}
      </span>
      {open && createPortal(
        <div
          ref={popRef}
          role="tooltip"
          style={style}
          className="pointer-events-none z-9999 whitespace-normal rounded-md border border-white/10 bg-zinc-900 px-3 py-2 text-[11px] font-normal leading-snug tracking-normal text-white normal-case shadow-lg shadow-black/40"
        >
          {content}
        </div>,
        document.body,
      )}
    </>
  );
}
