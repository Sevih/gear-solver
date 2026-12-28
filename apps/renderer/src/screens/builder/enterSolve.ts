/**
 * Enter starts the Optimizer's solve — anywhere on the screen but where the key
 * already means something: a field, a button, a link, a list, or a window or
 * filter panel left open. Pure: `BuilderScreen` listens and asks here.
 */

/** Where Enter is the element's own. */
const OWN_ENTER = 'input, textarea, select, button, a, summary, [contenteditable="true"], [role="option"], [role="listbox"], [tabindex="0"]';

/** Windows (`Modal`) and the toolbar's filter panels (`PopoverButton`). */
const OPEN_WINDOW = '[role="dialog"], [data-popover]';

export interface EnterEvent {
  key: string;
  repeat: boolean;
  defaultPrevented: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  target: unknown;
}

export function enterStartsSolve(e: EnterEvent, doc: Pick<Document, "querySelector">): boolean {
  if (e.key !== "Enter" || e.repeat || e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return false;
  const at = e.target as { closest?: (selector: string) => unknown } | null;
  return !at?.closest?.(OWN_ENTER) && !doc.querySelector(OPEN_WINDOW);
}
