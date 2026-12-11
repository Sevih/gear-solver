/**
 * Gear › Pieces › Chaos — the Chaos reactors and modules (client 1.4.23), in
 * their own list: the grid's filters, sort and scrap don't apply to them.
 */
import type { Character } from "@gear-solver/core";
import { ChaosCard } from "../../design/ChaosCard.js";
import type { ChaosView } from "../../lib/chaos/chaosView.js";

export function ChaosList({
  views, charsByUid,
}: { views: readonly ChaosView[]; charsByUid: ReadonlyMap<string, Character> }) {
  if (views.length === 0) {
    return <p className="py-6 text-center text-[12px] text-white/60">No Chaos reactor or module in the last capture.</p>;
  }
  const reactors = views.filter((v) => v.kind === "reactor");
  const modules = views.filter((v) => v.kind === "module");
  const section = (title: string, list: readonly ChaosView[]) => list.length > 0 && (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[11px] font-semibold uppercase tracking-wider text-white/60">{title} · {list.length}</h3>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-1.5">
        {list.map((v) => (
          <ChaosCard key={v.uid} view={v} wearer={v.equippedBy ? charsByUid.get(v.equippedBy) ?? null : null} />
        ))}
      </div>
    </section>
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto py-2 pr-1">
      <p className="text-[11px] text-white/60">
        Reactor lines count in stats and CP, except the element lines (in battle only). A module effect counts only
        when it is a plain stat (the Defender&apos;s damage taken reduction); the others apply in battle only. An Astral
        Prism applies only in its content (Singularity, Chaos Rift…): shown, not counted, and the Optimizer
        never moves it.
      </p>
      {section("Reactors", reactors)}
      {section("Modules", modules)}
    </div>
  );
}
