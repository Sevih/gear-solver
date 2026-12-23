/**
 * A hero's portrait in the Chaos Rift, with the waves they already won in the
 * Rift in progress (`lib/teams/riftUses.ts`): a red cross once they can't enter.
 */
import type { ComponentProps } from "react";
import { cx } from "../../design/cx.js";
import { CrossedOut } from "../../design/CrossedOut.js";
import { CharacterPortrait } from "../../design/EquipmentIcon.js";
import { usesText, type HeroUses } from "../../lib/teams/riftUses.js";

/** `tag={false}`: the count is written beside the portrait already. */
export function RiftHero({ uid, uses, tag = true, ...portrait }: { uid: string; uses: HeroUses | null; tag?: boolean } & ComponentProps<typeof CharacterPortrait>) {
  if (!uses) return <CharacterPortrait {...portrait} />;
  return (
    <span className="relative inline-flex shrink-0">
      <CrossedOut on={uses.of(uid) >= uses.max}><CharacterPortrait {...portrait} /></CrossedOut>
      {tag && <UsesTag uid={uid} uses={uses} className="absolute -bottom-1 left-1/2 -translate-x-1/2" />}
    </span>
  );
}

export function UsesTag({ uid, uses, className }: { uid: string; uses: HeroUses; className?: string }) {
  const n = uses.of(uid);
  return (
    <span
      title={`${usesText(uses, uid)} waves won in this Rift${n >= uses.max ? ": can't enter again before the next one" : uses.complete ? "" : ", maybe more: a wave was won with a team Gear Solver didn't see"}`}
      className={cx(
        "rounded border px-1 font-mono text-[10.5px] font-semibold leading-[14px] tabular-nums",
        n >= uses.max ? "border-rose-300/60 bg-rose-950 text-rose-100" : n > 0 || !uses.complete ? "border-amber-300/60 bg-amber-950 text-amber-100" : "border-white/20 bg-zinc-900 text-zinc-300",
        className,
      )}
    >{usesText(uses, uid)}</span>
  );
}
