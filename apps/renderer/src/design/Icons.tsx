/**
 * The app's own small icons, drawn in the text's colour: one stroke, one size
 * (that of the text around, `1em` by default), instead of characters each font
 * draws its own way.
 */
import type { ReactNode } from "react";
import { cx } from "./cx.js";

interface IconProps {
  className?: string;
}

function Icon({ className, children, fill = "none" }: IconProps & { children: ReactNode; fill?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill={fill} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={cx("inline-block shrink-0", className ?? "h-[1em] w-[1em]")}>
      {children}
    </svg>
  );
}

export const CloseIcon = ({ className = "h-3.5 w-3.5" }: IconProps) => <Icon className={className}><path d="M4 4l8 8M12 4l-8 8" /></Icon>;
export const PencilIcon = ({ className = "h-3.5 w-3.5" }: IconProps) => <Icon className={className}><path d="M10.5 3l2.5 2.5L6 12.5l-3 .5.5-3z" /></Icon>;
export const TrashIcon = ({ className = "h-3.5 w-3.5" }: IconProps) => <Icon className={className}><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.5 8.5h6l.5-8.5M7 7v3.5M9 7v3.5" /></Icon>;
export const StarIcon = ({ className = "h-3.5 w-3.5", filled = false }: IconProps & { filled?: boolean }) => (
  <Icon className={className} fill={filled ? "currentColor" : "none"}><path d="M8 2.2l1.8 3.7 4 .6-2.9 2.8.7 4L8 11.4l-3.6 1.9.7-4L2.2 6.5l4-.6z" /></Icon>
);
/** Points right; `open` turns it down. */
export const ChevronIcon = ({ className = "h-3 w-3", open = false }: IconProps & { open?: boolean }) => (
  <Icon className={cx(className, "transition-transform", open && "rotate-90")}><path d="M6 3.5l4.5 4.5L6 12.5" /></Icon>
);
/** Points down; `open` turns it up (menus). */
export const CaretIcon = ({ className = "h-2.5 w-2.5", open = false }: IconProps & { open?: boolean }) => (
  <Icon className={cx(className, "transition-transform", open && "rotate-180")}><path d="M3.5 6L8 10.5 12.5 6" /></Icon>
);
export const GemIcon = ({ className = "h-3 w-3" }: IconProps) => <Icon className={className}><path d="M5 3h6l3 3.5L8 13.5 2 6.5zM2 6.5h12" /></Icon>;
export const PinIcon = ({ className = "h-3 w-3" }: IconProps) => <Icon className={className}><path d="M6 2.5h4M6.5 2.5v4L4.5 9h7l-2-2.5v-4M8 9v4.5" /></Icon>;
