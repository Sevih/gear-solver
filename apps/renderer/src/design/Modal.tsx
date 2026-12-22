/**
 * The backdrop of a modal window, and its keyboard focus: on opening the focus
 * goes into the window, Tab stays inside, and closing gives it back to what had
 * it. The window itself, how it closes (Escape, a click outside) and where it is
 * mounted stay each caller's. Render it only while the window is open.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx.js";

const FOCUSABLE = "a[href],button,input,select,textarea,summary,[tabindex]";

/** Open windows, the last one on top: only that one holds the focus. */
const stack: HTMLElement[] = [];

/** Where Tab goes from `at` (−1 = the focus is on no stop of the window) among
 *  `count` stops: an index, or null = the browser's own move is right. */
export function tabTarget(count: number, at: number, back: boolean): number | null {
  if (count === 0) return null;
  if (at < 0) return back ? count - 1 : 0;
  if (back) return at === 0 ? count - 1 : null;
  return at === count - 1 ? 0 : null;
}

export function Modal({ label, onBackdrop, tint = "bg-black/60", children }: {
  /** What a screen reader announces. */
  label: string;
  /** A click outside the window (its content stops its own clicks). */
  onBackdrop?: () => void;
  /** The backdrop's classes. */
  tint?: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Read while rendering, before an `autoFocus` field of the window takes it.
  const [opener] = useState(() => (typeof document === "undefined" ? null : document.activeElement));

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    stack.push(node);
    if (!node.contains(document.activeElement)) node.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || stack.at(-1) !== node) return;
      const stops = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0);
      const to = tabTarget(stops.length, stops.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (to === null && stops.length > 0) return;
      e.preventDefault();
      (to === null ? node : stops[to]!).focus();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      stack.splice(stack.indexOf(node), 1);
      // Once React has removed the window (StrictMode runs this with it still
      // there), unless something else took the focus meanwhile.
      queueMicrotask(() => {
        if (node.isConnected || (document.activeElement && document.activeElement !== document.body)) return;
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
      });
    };
  }, [opener]);

  return (
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} onClick={onBackdrop}
      className={cx("fixed inset-0 z-50 flex items-center justify-center p-4 outline-none", tint)}>
      {children}
    </div>
  );
}
