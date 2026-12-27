/**
 * The outerpedia reco in the Optimizer: "Load reco" puts it over the filters
 * (`useRecoLoad`), and SOLVE takes its weights for a hero without a priority
 * (`useRecoSolve`).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import type { Character, GameData, Inventory } from "@gear-solver/core";
import type { SolveMode } from "../../lib/solver/types.js";
import type { SolverAction, SolverFilters } from "../../lib/solver/builderFilters.js";
import { knownModuleEffects } from "../../lib/chaos/chaosPrefs.js";
import { talismanFamilyKeys, translateRecoBuild, type StructuredCharacterReco, type StructuredRecoBuild } from "../../lib/reco/translateReco.js";
import { fetchRecoForHero } from "../../lib/reco/fetchReco.js";
import type { Priority } from "../../lib/heroPriority/weights.js";
import { recoPriorityOf, samePriority, solveDecision } from "../../lib/reco/recoPriority.js";
import { displayNameOf } from "../../lib/heroes/heroName.js";
import type { PriorityBannerState } from "./PriorityBanner.js";
import { hasScorePriority, heroCannotCrit, scoreRecoPriority } from "../../lib/solver/noCrit.js";

interface RecoHero {
  selected: Character | null;
  /** Live selection — a fetch keeps the hero it started on. */
  selectedUidRef: { readonly current: string | null };
  game: GameData | null;
  inventory: Inventory | null;
  dispatch: Dispatch<SolverAction>;
}

export function useRecoLoad({ selected, selectedUidRef, game, inventory, dispatch }: RecoHero) {
  // "Load reco" — fetch this hero's outerpedia build reco and overlay it on
  // the current filters (mergePreset). Multiple named builds → a small picker.
  const [recoBusy, setRecoBusy] = useState(false);
  const [recoStatus, setRecoStatus] = useState<{ tone: "ok" | "warn" | "error"; text: string } | null>(null);
  const [recoPicker, setRecoPicker] = useState<StructuredCharacterReco | null>(null);
  // Stable — the picker's Escape listener is keyed on `onClose`.
  const closeRecoPicker = useCallback(() => setRecoPicker(null), []);
  /** Another hero, or another start for this one: the last reco says nothing of it. */
  const clearReco = useCallback(() => {
    setRecoStatus(null);
    setRecoPicker(null);
  }, []);

  // What the next reco applies: all of it (Library's Load reco), or its Chaos
  // part alone (the Chaos panel's) — kept until a build is picked.
  const recoScopeRef = useRef<"all" | "chaos">("all");
  const applyRecoBuild = (name: string, build: StructuredRecoBuild) => {
    // Resolve each recommended item to its unique effect key (setId) via the
    // loaded game data — the reco only carries effectIcon, which isn't unique.
    // A talisman widens to its whole family (4★/5★/6★ share a name, not a setId).
    const resolveEffectKey = (itemId: number | null) =>
      itemId != null && game ? game.equipment[String(itemId)]?.setId ?? null : null;
    const { patch, warnings } = translateRecoBuild(build, resolveEffectKey, game ? talismanFamilyKeys(game.equipment) : undefined, knownModuleEffects(game));
    setRecoPicker(null);
    if (recoScopeRef.current === "chaos") {
      dispatch({ type: "setChaos", chaos: patch.chaos });
      setRecoStatus(patch.chaos
        ? { tone: "ok", text: `Applied the Chaos picks of "${name}".` }
        : { tone: "warn", text: `"${name}" has no Chaos pick — the Chaos panel is now empty.` });
      return;
    }
    dispatch({ type: "mergePreset", patch });
    // No member of a preferred family owned leaves the pool open — say so.
    const preferredTalismans = Object.keys(patch.talismanEffectPicks);
    const talismanNote = preferredTalismans.length > 0 && game && inventory
      && !inventory.gear.some((g) => g.slot === "ooparts" && preferredTalismans.includes(game.equipment[String(g.itemId)]?.setId ?? ""))
      ? " None of the recommended talismans is owned — any talisman will be used."
      : "";
    setRecoStatus(
      warnings.length > 0
        ? { tone: "warn", text: `Applied "${name}" — ${warnings.length} note${warnings.length === 1 ? "" : "s"}: ${warnings[0]}${talismanNote}` }
        : { tone: "ok", text: `Applied "${name}".${talismanNote}` },
    );
  };

  const getPreset = async (scope: "all" | "chaos" = "all") => {
    if (!selected) return;
    recoScopeRef.current = scope;
    setRecoBusy(true);
    setRecoStatus(null);
    setRecoPicker(null);
    const r = await fetchRecoForHero(selected.uid, selected.charId, () => selectedUidRef.current);
    setRecoBusy(false);
    // Hero switched mid-fetch: this reco belongs to the previous hero — never
    // merge it into the new one's filters (the switch already cleared reco UI).
    if (r === null) return;
    if (r.status === "none") { setRecoStatus({ tone: "warn", text: "No build reco for this hero yet." }); return; }
    if (r.status === "error") { setRecoStatus({ tone: "error", text: `Reco fetch failed: ${r.message}` }); return; }
    const names = Object.keys(r.reco.builds);
    const only = names[0];
    if (names.length === 1 && only) { applyRecoBuild(only, r.reco.builds[only]!); return; }
    setRecoPicker(r.reco); // multiple builds → let the user pick which one
  };

  return { recoBusy, recoStatus, recoPicker, closeRecoPicker, clearReco, applyRecoBuild, getPreset };
}

interface RecoSolve extends RecoHero {
  filters: SolverFilters;
  /** The latest render's filters. */
  filtersRef: { readonly current: SolverFilters };
  startSolve: (mode: SolveMode) => void;
  setSolveMode: (mode: SolveMode) => void;
  onNotify?: (text: string) => void;
}

export function useRecoSolve({ selected, selectedUidRef, game, inventory, filters, filtersRef, dispatch, startSolve, setSolveMode, onNotify }: RecoSolve) {
  /** The latest render's `startSolve` — read by `solve` after its reco fetch:
   *  the click's own closure holds the filters, inventory, target preset and
   *  exclusions of the click, while they stay editable (and a re-import can
   *  land) during the fetch. Synced after each commit, like `filtersRef`. */
  const startSolveRef = useRef(startSolve);
  useLayoutEffect(() => { startSolveRef.current = startSolve; });

  /** SOLVE with the reco's priority (`solve`): the solve fires from the effect
   *  below, on the render that carries the reco's weights. */
  const pendingSolveRef = useRef<SolveMode | null>(null);
  useEffect(() => {
    const mode = pendingSolveRef.current;
    if (!mode) return;
    pendingSolveRef.current = null;
    startSolve(mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  // SOLVE. In Score mode without a priority it takes the weights of the hero's
  // reco (first build, nothing else of it) as their priority — through the
  // filters, so it is kept for the hero and read by Presets — and solves with
  // them; without reco weights it solves by Combat Power this once (the mode
  // stays) and says so. `recoPriorityFrom` remembers the weights it set, for
  // the banner's "Priority from outerpedia reco" until they're edited;
  // `noRecoHeroes` the heroes whose reco has no weights (not fetched again).
  const [recoLoading, setRecoLoading] = useState(false);
  /** Bumped by `cancelRecoSolve`: a SOLVE waiting for its reco then stops. */
  const waitRef = useRef(0);
  const cancelRecoSolve = () => { waitRef.current++; pendingSolveRef.current = null; setRecoLoading(false); };
  const [recoPriorityFrom, setRecoPriorityFrom] = useState<Record<string, Priority>>({});
  const [noRecoHeroes, setNoRecoHeroes] = useState<ReadonlySet<string>>(() => new Set());
  const solve = async (mode: SolveMode) => {
    const noCrit = heroCannotCrit(game, inventory?.characters, selected?.uid);
    if (!selected || mode === "cp" || hasScorePriority(filters.priority, noCrit)) { startSolve(mode); return; }
    let recoPriority: Priority | null = null;
    if (!noRecoHeroes.has(selected.uid)) {
      setRecoLoading(true);
      const wait = ++waitRef.current;
      const r = await fetchRecoForHero(selected.uid, selected.charId, () => selectedUidRef.current);
      if (wait !== waitRef.current) return;
      setRecoLoading(false);
      // Hero switched mid-fetch: neither solve nor touch the new hero's filters.
      if (r === null) return;
      // A hero that can't crit gets nothing from reco weights on crit alone.
      recoPriority = scoreRecoPriority(r.status === "ok" ? recoPriorityOf(r.reco) : null, noCrit);
      // No reco, or one without weights: known for the session. A failed
      // fetch is tried again at the next SOLVE.
      if (r.status !== "error" && !recoPriority) setNoRecoHeroes((s) => new Set(s).add(selected.uid));
    }
    const decision = solveDecision({ mode, hasPriority: hasScorePriority(filtersRef.current.priority, noCrit), recoPriority });
    if (decision === "score-with-reco" && recoPriority) {
      const weights = recoPriority;
      setRecoPriorityFrom((m) => ({ ...m, [selected.uid]: weights }));
      pendingSolveRef.current = "score";
      for (const [stat, value] of Object.entries(weights)) dispatch({ type: "setPriority", stat, value });
      return;
    }
    // After the await: the latest render's `startSolve`, not the click's.
    if (decision === "cp-fallback") {
      const meta = game?.characters[String(selected.charId)] ?? null;
      onNotify?.(`No priority and no reco for ${displayNameOf(selected, meta ? { nickname: meta.nickname ?? null } : null)} — solved by Combat Power`);
      startSolveRef.current("cp");
      return;
    }
    startSolveRef.current(decision === "cp" ? "cp" : "score");
  };
  const solveByCp = () => { setSolveMode("cp"); startSolve("cp"); };
  // The banner under the hero row: no weight (SOLVE will take the reco's, or
  // go by CP when the hero has none), or the reco's weights SOLVE set.
  const fromReco = selected ? recoPriorityFrom[selected.uid] : undefined;
  const priorityBanner: PriorityBannerState | null = !selected ? null
    : !hasScorePriority(filters.priority, heroCannotCrit(game, inventory?.characters, selected.uid)) ? (noRecoHeroes.has(selected.uid) ? "no-reco" : "none")
      : fromReco && samePriority(fromReco, filters.priority) ? "from-reco" : null;

  return { solve, solveByCp, cancelRecoSolve, recoLoading, priorityBanner };
}
