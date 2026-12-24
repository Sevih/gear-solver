/**
 * A list's scroll position, kept while the app runs: a screen unmounted by a
 * tab switch comes back where it was. In memory only, like the session state
 * of `useSessionState`: a relaunch starts at the top.
 */
import { useCallback, useLayoutEffect, useRef, type RefObject, type UIEvent } from "react";

const positions = new Map<string, number>();

/** Where the list `key` was left — a virtualized one starts there
 *  (`initialOffset`), or it would scroll itself back to the top. */
export const rememberedScroll = (key: string): number => positions.get(key) ?? 0;

/** Spread on the scrolling element: `<div {...useScrollMemory("name")}>`. Its
 *  content must be rendered with it (not after a fetch), or there is nothing to
 *  scroll to yet. */
export function useScrollMemory(key: string): { ref: RefObject<HTMLDivElement | null>; onScroll: (e: UIEvent<HTMLDivElement>) => void } {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = rememberedScroll(key);
  }, [key]);
  const onScroll = useCallback((e: UIEvent<HTMLDivElement>) => {
    positions.set(key, e.currentTarget.scrollTop);
  }, [key]);
  return { ref, onScroll };
}
