/**
 * What a Chaos Rift team shows while it isn't saved (`lib/teams/riftDraft.ts`):
 * the bar of its card, with what the boss still asks for, and the reminder of
 * the drafts left on other screens.
 */
import { useState } from "react";
import { cx } from "../../design/cx.js";
import { needsText, type MissingNeed } from "../../lib/teams/riftPlan.js";
import { ElementIcon } from "./RiftPlan.js";

/** The heroes missing: « [icon] 1 missing ». */
function MissingHeroes({ missing }: { missing: readonly MissingNeed[] }) {
  return (
    <span role="img" aria-label={needsText(missing)} title={needsText(missing)} className="inline-flex items-center gap-2 text-[12.5px] font-semibold tabular-nums text-rose-200">
      {missing.map((n) => <span key={n.element} className="inline-flex items-center gap-1"><ElementIcon element={n.element} />{`${n.count} missing`}</span>)}
    </span>
  );
}

/** `state`: a new team, a saved team being changed, or a saved team its boss
 *  refuses (nothing changed yet). */
export function DraftBar({ state, missing, onSave, onDiscard }: {
  state: "new" | "changed" | "refused";
  missing: readonly MissingNeed[];
  onSave: () => void;
  onDiscard: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const refused = missing.length > 0;
  const what = state === "new" ? "Discard" : "Cancel changes";
  return (
    <div role="group" aria-label="Team not saved" className={cx("flex flex-wrap items-center gap-3 rounded-lg border px-2.5 py-1.5", refused ? "border-rose-400/40 bg-rose-500/8" : "border-amber-400/40 bg-amber-500/8")}>
      <span className="text-[12.5px] font-semibold text-white">{state === "refused" ? "Can't enter this fight" : "Not saved"}</span>
      {refused && <MissingHeroes missing={missing} />}
      {state === "changed" && <span className="text-[12px] text-zinc-300">The saved team hasn&apos;t changed.</span>}
      <span className="ml-auto flex items-center gap-1.5">
        {state !== "refused" && (
          <button
            type="button"
            onClick={() => { if (armed) onDiscard(); else setArmed(true); }}
            onBlur={() => setArmed(false)}
            title={state === "new" ? "Throw this team away" : "Go back to the saved team"}
            className={cx("inline-flex h-7 items-center rounded-md border px-2.5 text-[12.5px]", armed ? "border-rose-400/50 bg-rose-500/15 text-rose-200" : "border-white/8 bg-white/3 text-zinc-300 hover:bg-white/6")}
          >{armed ? `${what}?` : what}</button>
        )}
        <button
          type="button"
          onClick={onSave}
          disabled={refused}
          title={refused ? needsText(missing) : "Save this team"}
          className="inline-flex h-7 items-center rounded-md border border-cyan-400/40 bg-cyan-500/15 px-2.5 text-[12.5px] text-cyan-100 hover:bg-cyan-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        >Save team</button>
      </span>
    </div>
  );
}

/** The drafts not on screen, each one a way back to it. */
export function DraftsElsewhere({ drafts, onOpen }: { drafts: ReadonlyArray<{ id: string; label: string }>; onOpen: (id: string) => void }) {
  if (drafts.length === 0) return null;
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-400/40 bg-amber-500/8 px-2.5 py-1.5 text-[12.5px] text-amber-100">
      <span>{drafts.length === 1 ? "Team not saved:" : `${drafts.length} teams not saved:`}</span>
      {drafts.map((d) => (
        <button key={d.id} type="button" onClick={() => onOpen(d.id)} title="Open this team to complete or discard it" className="rounded-md border border-amber-400/40 px-2 py-0.5 font-semibold text-white hover:bg-white/6">{d.label}</button>
      ))}
    </div>
  );
}
