import { cx } from "../../design/cx.js";

/** A preset's number before its name; not `shown`, for screen readers only. */
export function PresetNumber({ num, shown, className }: { num: number; shown: boolean; className?: string }) {
  return <span className={shown ? cx("font-mono text-zinc-400", className) : "sr-only"}>#{num}</span>;
}

/** The hover text that always says the number. */
export const presetNumberTitle = (num: number): string => `Preset #${num} in the game`;
