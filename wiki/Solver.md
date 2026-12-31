# Solver — internals & UI

*Mirror of `docs/solver.md` (translated to English) — see the repo for the authoritative source.*

This doc describes the **gear-solver** (Optimizer tab), its UI panels,
its internal pipeline, and the architectural choices behind it.

> General repo architecture: [Architecture](Architecture).
> All the formulas (compose, CP, ratings, score, gems, reforge, top-%,
> heap) + their validations: [Engine Reference](Engine-Reference).

---

## 1. Bird's-eye view

```
BuilderScreen.tsx (React, main thread)
  │
  ├─ useReducer(SolverFilters)   ← 19 actions, 10 panels + sidebar/footer controlled
  │
  ├─ SolverOrchestrator           ← Web Worker pool (hardwareConcurrency-1, or the allowed cores minus one with « Processor cores »; override gs.solver.workerCount)
  │     │
  │     │  phases 1-3 : precomputeContext (main thread, 1×)
  │     │               hero precompute + pools + budget prune
  │     │  fan-out (postMessage, precompute broadcast via req.precomputed)
  │     ▼
  │  ┌─────────────────────────────────────────────┐
  │  │ solver.worker.ts × W   (parallel, no IPC)   │
  │  │   └─ engine.ts                              │
  │  │       phase 4   : cartesian + set-prune    │
  │  │       phase 5   : compose + ratings + heap │
  │  │       phase 6   : finalize CP (top-N)      │
  │  └─────────────────────────────────────────────┘
  │     │  fan-in  (result + progress)
  │     ▼
  └─ results table + bottom gear band + footer (P/S/Results)
```

A single **orchestrator** lives for the entire lifetime of the screen. The **workers**
are created on the first solve and kept between runs (starting a Worker
costs ~30 ms + transferring the inventory + gameData, which is worth amortizing).

---

## 2. Modes: SOLVE vs SOLVE CP

| Mode (Score \| CP, then Solve) | Goal                    | Sort key                          | Hot-path cost |
|-----------|-------------------------|-----------------------------------|---------------|
| **SOLVE**    | Maximizes a **Score** weighted by the user priorities (`Σ priority × final / norm`). Useful when you know which stat profile to target. | `score`             | `compose + cheap ratings` |
| **SOLVE CP** | Maximizes the in-game **Combat Power** (`CalcBattlePower` reverse-engineered). Single-objective. | `cp` (computed in the loop) | `compose + cheap ratings + cp` |

CP is expensive: by default it is computed **only for the top-N** in SOLVE
(lazily, in `finalizeBuilds`, just for display) and **for every combo**
in SOLVE CP (the sort key requires it).

Two optimizations cut the per-combo cost in SOLVE CP: (1) a **prepared CP
evaluator** (`makeCpEvaluator`) captures the constant bonuses (star/skill/EE/fusion)
once → no per-combo `CpArgs` allocation and no constant re-derivation, **bit-identical**
to `calcBattlePower`; (2) the **cheap ratings are deferred** to `finalizeBuilds` (top-N
only) when no rating-band filter **other than Score** is set (a Score band does not
disable the deferral — Score derives from `FinalStats`, not the ratings) — symmetric
to SOLVE's lazy CP, since the heap is sorted by CP, not by the ratings.

The user CP filter (`cp min/max`) is applied **in the loop** as soon as it
is active — including in SOLVE mode, where CP is then computed per combo. This is required
for correctness: deferring the filter to `finalizeBuilds` let the heap fill up
with the top-K **by score** and then removed out-of-CP builds after the fact, evicting
valid builds ranked just outside the top-K (recall loss / under-return). Same for the
`upg` filter (resolved upfront from the equipped loadout, applied in-loop). The re-checks
at finalize become idempotent no-ops.

---

## 3. Detailed pipeline

Phases 1-3 (`precomputeContext`) run **once on the main thread** (orchestrator)
and the result is broadcast to the workers via `SolveRequestMsg.precomputed` — a
worker never redoes them.
Phases 4-6 run **inside each worker, on its chunk**.

### Phase 1 — Hero precompute
- `composeCharStats(hero)` → `baseline` (no-gear stats) + `scaling` (per-axis CalcFinalStat ingredients for ATK/DEF/HP/EFF/RES). Reused for every combo.
- Retrieves the EE equipped on the hero (fixed — the solver does not enumerate it).
- The character's skills (first/second/ultimate/chainPassive) for CP.

### Phase 2 — Pools per slot
For each slot ∈ {weapon, helmet, armor, gloves, boots, accessory, ooparts}:
filters the inventory pieces:
- `g.slot === slot`
- excluded per `equippedScope` (`none`/`lower`/`all`) if equipped on **another** hero — `lower` gated via `isLowerPriority(heroPriority, …)` (cf. § 4, Options popover, Equipped items). The "owner" is the **worklist claim if any, else `equippedBy`**: a piece reserved by another hero's queued build (`worklistClaims`, uid → claiming hero, unapplied changes only) is treated as equipped on that hero — the scope + rank rules apply to reservations exactly like to real equipment
- excluded if `g.equippedBy ∈ excludedHeroes` (likewise via the effective owner)
- excluded if below the **"Maxed only" investment floor** (`meetsMaxedFloor`): the toggle = **zero extrapolation** — each piece's ceiling in the reforge mode (`pieceReforgePlan`, the projection's) becomes its floor (only pieces **already** at their ceiling or better, scored on their real rolls, projection skipped). Off → no gate; 6★ `unique`: +10R6 → enhance ≥ 10 & reforges ≥ 6; +10R9 → ≥ 10 & ≥ 9; +15R9 → ≥ 15 & ≥ 9; a piece that can't ascend (under 6★, or a non-`unique` 6★): +10 & its own budget (its star, 6 for a 6★) whatever the mode; a piece with no star (absent from the contract): the mode's floor. Talisman: enhance floor only (gems replace reforge), capped at its +10 ceiling (`enhance.maxEnhanceLevel`: no Singularity — a +15 floor emptied the pool)
- excluded if `classLimit` ≠ the hero's class
- excluded if under the **`minQuality` gate** (Options › Min quality): the piece's quality tier (`QUALITY_TIERS`) is below the chosen tier; Talisman / EE (no quality, null tier) are never dropped; `minQuality` null = no gate
- excluded if one of its option mains (not `combatOnly`) is an **excluded main** for the slot (`mainExcludes`), before the acceptables are checked; the number of pieces dropped this way is reported in `poolSizes[slot].mainExcluded`
- excluded if **main pick** is active for this slot and none of its option mains is among the picks
- excluded if **effect chip** (weapon/accessory) marked `excluded`; or marked `required` and the piece's `setId` (the `UniqueOptionID` effect identity) does not match — the comparison is **deliberately** on `setId`, not `effectIcon` (distinct effects can share an icon, e.g. the Recklessness family)
- excluded by the **+15 passives** (`passivePicks`, per group: weapon, accessory, the four armor pieces — `passiveGroupOf`): the family of the passive the piece already carries (its `source === "singularity"` main, the Singularity option's name; grade = the letter its `desc` opens with, `C < B < A < S < S+`) is `excluded` in its group, at any grade; or the group has at least one `required` and the piece carries none of them at its `minGrade` or better (OR between the `required`; a piece without a passive, below +15, or with an unreadable grade is dropped). The passive the +15 mode projects (`addProjectedSingularity`) is added after this filter and doesn't count; the number of pieces dropped this way is reported in `poolSizes[slot].passiveExcluded`. **Requested passive counted** (G116): after the pool projection (and under Only maxed or Off too, the passive being a real roll), a piece whose conditional passive (`combatOnly`: vs an element, within Dimensional Singularity, Ultimate Skill) is a `required` family of its group enters the pool as a **clone** whose `singularity` entry turns `combatOnly: false` (`withRequestedPassiveCounted`, `lib/singularityPassives.ts`; the inventory is never mutated): `composeBuild` routes it through `fromBuff` to `dmgUp` (weapons, accessories) or `dmgReduce` (armor), hence into the column, the ratings, the Stat filters and the prune ranking — asking for "DS DMG+ ≥ A" is building for the Singularity. The 15 families of `singularity-options.json` all resolve to `ST_DMG_BOOST` or `ST_DMG_REDUCE_RATE` (`OAT_ADD`); an `excluded`, off or unconditional family (already on the sheet) is left alone
- excluded if `armorSetId ∈ excludedSets`

**`keepCurrent`** toggle: if the piece currently equipped by the hero exists for this slot, the pool is restricted to `[currentPiece]` (the solver does not touch the slot). Such locked slots are **exempt** from the set-prune below.

**Armor pool set-prune** (`armorSetWhitelist`, pure): when the set requirements
**fully** constrain the armor (a plan `2pc A + 2pc B` or `4pc A` → `Σcount === 4`, no
free slot), the helmet/armor/gloves/boots pools are **pruned** to admissible sets only
**before** the cartesian — a huge reduction on set-constrained searches. A **single**
required set (`2pc A`, free slots) prunes nothing by default: you must keep filler to
complete the build. The **Allow broken sets** toggle (cf. § 4, Options popover) flips this: when
*false*, the free slots must also form a complete set → the whitelist narrows to required
+ *formable* sets (present in ≥2 armor slots) and a leaf check rejects singleton builds (cf. phase 4).

### Phase 3 — Combo-budget prune (heuristic)
Runs whenever `topPct < 100`. **Key point**: the cap is an **ABSOLUTE combo
budget**, not a per-slot percentage — a % does not bound the **product** (30% of
seven ~40-50-piece pools is still ~`7e8`; measured: **703M / 142s** in Score mode
with a priority set). `allocateComboBudget` distributes (water-filling) a keep
count **per slot** so that `∏ keep ≤ budget` (small slots kept whole, the surplus
flows to the big armor slots). Reference budget `COMBO_BUDGET = 8M` at Top% 30 (≈ 1-2 s of
solve — Score is more expensive per combo than CP), **scaled by the Top% slider**
(`budget = 8M × topPct/30`, ~16M at the default 60; `topPct = 100` short-circuits back to exhaustive).
Talisman included, the **EE never** (no EE pool — single equipped piece, always
exempt); `keepCurrent` slots exempt.

The budget applies to **every** branch; only the **per-slot ranking key** (the
objective) differs. Every branch calls
`keepTopUnion(pool, objective, floorScorers, keep, requiredSetIds, pin)`:

**Min retention** (`floorScorers`): a stat filter with a **min** bound is a hard constraint; ranking by the
objective alone could prune the pieces the bound needs, and the solve returned 0 builds though a feasible build
existed (reproduced: priority spd + chc + eff, min eff 570). Hence one scorer per min-bounded stat
(`priorityScoreOf({ [stat]: 1 })`, the magnitude of its own rolls), and `keepTopUnion` keeps the **union** of the
objective's slice and one slice per scorer, the slot's budget split evenly (`⌈keep / (k + 1)⌉` each), so the union
stays ≤ `keep` and the ∏ budget holds. A **max** bound doesn't enter (the in-loop filter holds it). With no min
bound, `keepTopUnion` = `keepTopN` by the objective.

A scorer is **engaged only when it is needed** (G145): it takes its share of the budget off the objective, and engaged
for a Min the objective's builds already met, it cut those, its strongest pieces overshooting a Max on the same stat
(Max SPD 164 alone → builds at 162; Min 162 + Max 164 → none). The prune first keeps the objective's slice alone, then
bounds the sheet over that slice (`sheetUpperBound`: each bucket entry at its per-slot maximum, summed; the Talisman +
EE gem part at the best of their socketed gems or the pool's `gemSlots` strongest; the best set bonus, a 4-pc or two
2-pc, over the sets and levels of the armor pools, the lost-HP sets never counted; the team buffs
whole); a Min under that bound engages its scorer,
the slots are split again and the other Mins re-checked, until stable. A Min the objective's slice reaches therefore
leaves the pools as without it.

**a) Explicit priority (SOLVE or SOLVE CP)** — `priorityScoreOf`:
```
score(piece) = Σ_rolls priority[STAT_TO_PRIORITY[roll.stat]] × (value / ROLL_NORMS[roll.stat])
```
**Normalization is crucial**: `ROLL_NORMS` (*per-roll* magnitude) — not
`STAT_NORMS` (endgame final magnitude); the two scales differ ~100×. Without it,
high-magnitude flat rolls always crush % rolls at equal priority. The roll → axis
mapping (`STAT_TO_PRIORITY`, derived from `lib/statRegistry.ts`) makes `atkPct` rolls and `atk` flats share the
same priority key `atk`; the other keys are the engine names themselves (`critRate`, `critDmg`, `effRes`…). *Combat-only* main options (conditional +15 singularity)
are ignored (not on the targeted stat sheet), and so is a % main on an axis with no
% variant (Phantasm's −30 % SPD: no roll norm, `isPctRollWithoutNorm` in
`statRegistry.ts`, instead of counting as −1.5 rolls like −30 flat SPD). Same rule in (c).

**b) SOLVE CP without priority** — `cpEval`: each candidate is ranked by **the CP
it yields dropped into the hero's current build** (other slots = the equipped
pieces), so the crit/pen/spd chain that scales ATK is realistic. **A *soft* form
of the dominance prune.** The equipped piece is **pinned** → the solve never
returns a CP below the equipped one. **Known limitation**: pieces are scored
*standalone* — a member that only shines by completing a set can be under-ranked;
raise Top% or require the set.

**c) SOLVE (Score) without priority** — `magnitudeScoreOf` (raw roll magnitude):
no objective (the score would be 0 everywhere), but the product **must** stay
bounded (else full cartesian) → we keep the fullest-rolled pieces per slot. The
Optimizer's Solve button no longer leads here (the reco's priority, else CP, § 4, toolbar row 1);
the branch remains the pre-solve estimate's and the engine's when called without weights.

**d) Second search of a SOLVE (Score)** — `SolveRequest.columnRef`: when the budget left pieces out
(`PrecomputedSolveContext.pruned`), the orchestrator searches again with the pieces ranked on what the hero is built
for: the **rule** of the team member, of the preset aimed at, else of the class (`SolveInputs.rule`; Score, so healers
by default, has none). Each piece is worth that column's rating once it replaces its slot's piece in the **best build
the first search found for the column** (sets, CHC cap and gems counted; the equipped gear when it found none). On a
large stock with no required set, the pieces that make the most damage weren't tried (10 to 12 per slot out of 66 to
146; +35 % damage found on one hero). Skipped in SOLVE CP, at Top % 100, when nothing was cut or when it would add no
piece. Cost: about one more search; the P / S counters add up.

**e) Gems for the column** (`SolveRequest.column`, `columnGems.ts`): the loop allocates gems by priority. Each
worker then takes its best builds of the column (`columnGemsKept`: 8,000 shared between the workers, at least 400 each) and swaps their gems one by one, each
time the swap that raises the column the most, while the build stays within the filters. The result carries
`gemsFor` and is listed besides the same pieces with the priority's gems (`buildSig`). DMG RED gems are left out
unless the priority asks for them: the EHP ratings read it on normal hits only.

Required-set protection: for each required set (a plan's 2pc / 4pc) not already represented
in the budget slice, `keepTopN` re-adds **its single top-scoring member** outside
the budget — identically for all three keys and for each slice of `keepTopUnion`. Re-adding *all* members (the old
behavior) blew the budget back up. The equipped-piece **pin** applies to every
SOLVE CP, branch (a) with a priority as well as branch (b): the ranking differs,
not the "never below the equipped CP" guarantee. SOLVE (Score) pins nothing.

**CP dominance prune** (`pruneDominatedForCp`, SOLVE CP only, after the budget — whether it ran or not, Top % 100
included — and every other step, on the exact pools the cartesian iterates): CP is monotone in every gear stat, so
a piece whose contribution (`aggregatePrefixBuckets([piece])`, on the axes the compose reads only) is ≤ another's
on every axis and < on one can never give a better CP — it leaves before the cartesian. Compared **within one
group**: same effect (`setId`) for weapon and accessory, same armor set for helmet / armor / gloves / boots;
Talisman and EE are never pruned (their gems come from the global allocation, and the per-combo crit-cap reroute
breaks monotonicity). Disabled as soon as a constraint could make a weaker build the only feasible one: a stat
**max** bound, or **any** rating / CP / Swaps (`upg`) bound. Stat min bounds stay compatible (the dominator holds
them whenever the dominated does). `keepCurrent` slots are exempt.

### Phase 4 — Cartesian + set-prune
Nested-loop enumeration: `weapon × helmet × armor × gloves × boots × accessory × ooparts`.
- **Partition**: the flattened index of the outer loops — weapon × helmet, one level deeper (armor, gloves,
  boots) while it has fewer than 4 units per chunk (`partitionDepthOf`) — is spread over the `chunkCount` chunks,
  unit `u` to chunk `u % chunkCount`; each worker walks disjoint subtrees → embarrassingly parallel, no
  inter-worker communication, nothing done twice below the partition level.
- **Set tracking**: at each armor slot, `incSet(armorSetId)` at the start of the piece, `decSet` after the inner loop.
- **Mid-tree pruning**: at each depth `D` (D armor slots iterated, `4-D` remaining), for each required set (2pc or 4pc) we verify that enough slots remain to reach the threshold. Otherwise, `continue` to the next sibling.
- **Leaf no-broken-set**: when **Allow broken sets** is *off*, at boots depth (`remaining === 0`) we also reject any build whose `setCount` tally isn't "complete" (`allSetsComplete`: every present set ≥2 AND all 4 armor pieces set-tracked → a 4pc or two 2pc). Leaf-only: a mid-tree singleton may still pair up deeper.

### Phase 5 — Per-combo: compose + ratings + filters + heap
For each combo that passes phase 4:

1. **Compose** on **typed buckets** (`composeBuild.ts`'s `BucketArray`: one `Float64Array`, the four buckets at
   fixed category × stat indices — a clone is a `.set`, an absent stat reads 0, no object changes shape).
   - Each pool piece is resolved **once per chunk** into index / value pairs (`pieceBucketAdds`; talisman and EE
     in two variants, with and without their socketed gems), a gem delta at its first use (`gemOverrideBucketAdds`),
     the set bonuses **once per boots node** (`setBonusBucketAdds(computeSetBonuses(helmet..boots))`: only the four
     armor pieces carry an `armorSetId`).
   - One running bucket per depth: a node's is its parent's plus its piece, so an accessory node adds one piece
     instead of re-summing six.
   - Per combo: a clone of the accessory bucket, then the talisman, the EE, the gems and the set bonuses — the order
     of `computeFinalStatsFromPrefix`, hence the same sheet **bit for bit** as the full re-sum (`computeFinalStats`,
     which stays the compose of the out-of-loop paths: heroes, cards, presets). `finalStatsFromBucketArray` is the
     formula itself; the record path goes through it too.
   - **Lost-HP sets** (Revenge, Patience, Swiftness): never in the loop's sheets (bounds, Score, ratings,
     filters, CP), as the game out of combat. Their buffs at 50 % HP (`lostHpBucketAdds`, resolved once per boots
     node) give a build the heap admits its `halfHp` (`halfHpOf`): the table's "@50%" columns. The formula and the
     routing (buff rate, SPD into `spdRate`) are in
     [Engine Reference §2.6](Engine-Reference#26-set-bonuses-composebuildtscomputesetbonuses). The set effect's
     tooltip ("combat" pill) adds the value at 50 % HP ("counted at 50% HP: ATK +160%").
   - `pieces` is a hoisted array (mutated in place) to avoid 10M+ allocations.
   - `gemDelta` is pre-aggregated (cf. § Gems). The pre-gem CHC is read on the buckets filled with the default gems
     (`critRateUncappedOf`, CHC is additive) and the sheet is composed **once**, with the allocation that wins (crit
     cap, anti-overshoot); only SOLVE CP without a priority (the CP of both allocations compared) and the stat-min
     serving compose a second sheet.
2. **Stat filter**: if a `FinalStats[key]` is outside the user `[min, max]`, `continue`.
3. **Cheap ratings**: 8 simple products (HpS, Ehp, EhpS, Dmg, DmgS, Mcd, McdS, DmgH).
   Dmg/Mcd are multiplied by the hero's **best-skill factor**
   (`meta.bestSkill` → `ctx.skillFactor`, ×1 when missing), DmgS/McdS by the **average
   factor per turn of its rotation** (`meta.rotation` → `ctx.turnFactor`, best skill when
   missing) — constants per solve, the ranking does not change (cf. Engine-Reference § 2.3).
   For a **`noCrit`** hero (`meta.noCrit`, propagated into the context), `computeCheapRatings`
   gets `noCrit=true` → `pCrit=0` (the CHD term drops out) and `mcd` falls back to the
   non-crit hit: CHC/CHD no longer inflate its ratings. In SOLVE CP with no rating-band
   filter other than Score, the 8 products are **deferred** to `finalizeBuilds` (top-N
   only) — the heap sorts by CP. CP itself stays a faithful in-game mirror (the sheet's CHC, bounded at 100%).
4. **Score**: `Σ priority × (final / STAT_NORMS) × 100`, **unrounded** (it is the sort key; the
   table rounds it for display only — rounded, two close builds used to tie).
5. **Rating filter**: same as the stat filter, on ratings + score.
6. **CP / upg**: CP is computed in SOLVE CP, OR in SOLVE as soon as a CP filter is set
   (the filter then rejects early). If an `upg` filter is set, it is also evaluated here
   (from the pre-resolved equipped loadout). Both filter **before** the push, so the
   heap contains only valid builds.
7. **Push** into a fixed-size min-heap (`TopKHeap`, K=1000 by default) keyed by `score` or `cp` depending on the mode,
   ties broken by `pieceUids` (`compareBuilds`, the same order as the merge: one result whatever the
   split across workers). The heap also caps **talisman variants**: at most 3 builds per 6-gear
   signature (`TALISMAN_VARIANTS_KEPT`); a build whose signature is full only replaces the worst of its
   variants — otherwise a worker's top-K filled up with one gear × talismans and lost distinct
   candidates before the merge. In SOLVE (Score), five more heaps keep the 100 best (`COLUMN_KEPT`) of each rating
   column of the table (`RATING_COLUMNS`: hps, ehp, ehps, dmg, dmgs; `columnBuilds`): sorting on Dmg shows the most
   damage met, not that of the 1000 best Scores, which a Min beat by pushing those out. With **Allow broken sets** off, the worker also counts the armor
   loadouts that rule alone rejected (`brokenSetsRejected`).

### Phase 6 — Finalize (worker side)
- SOLVE CP: the top-K is already sorted on CP, returned as-is.
- SOLVE: CP is computed for each build of the top-K **for display** (lazy) when no
  CP filter was active; otherwise CP is already carried by the build. `upg` is (re)computed for
  the column. Since the CP/upg filters were already applied in-loop, the re-checks here are
  idempotent no-ops.

### Orchestrator side
- Receives `{builds, columnBuilds, permutations, searched, brokenSetsRejected}` from each worker; once the first search
  is done, starts the second if there is one (`startSecond`, phase 3 d) and puts both together (`mergeResults`, a build
  found twice counted once).
- Merges the top-Ks into a global buffer, final sort (`compareBuilds`), **collapses talisman variants**
  (`collapseTalismanVariants`: at most 3 builds per 6-gear signature — gems are a global
  allocation, so same-gear talismans differ almost only by their main and used to drown the
  top-N; each heap already applies the same cap and a signature never spans two chunks, the partition
  stopping at boots; this pass keeps the merge right whatever the split), slices the top-N (1000 by
  default), plus the 100 best of each rating column, all in Score order; forwards to React.
- A complete solve that is empty, with no combo reached (`permutations` 0) and loadouts rejected by
  "Allow broken sets" off → `onResult` carries the cause `"brokenSets"` (`SolveEmptyCause`), shown by
  the table (cf. § 4, results table).
- **A worker error** (`error` message or `onerror` crash): every worker is stopped and the builds of
  the workers that already finished are **dropped** — they only cover their slices and would show as
  the result of the whole search. `onError` only, no `onResult`: the table stays empty under the error.
- Aggregates `permutations` + `searched` for the footer (sum of the per-worker counters).

---

## 4. The UI panels

Same plan as the Optimizer section of the manual ([Using the App](Using-the-App#optimizer--optimize-a-hero)):
the toolbar (two rows, with the priority banner between them), the filter popovers, the table, the right
column, the selected build, its cards, the footer. Every filter control sends an action to the `SolverFilters`
reducer (`solverFiltersReducer`, `apps/renderer/src/lib/solver/builderFilters.ts`, 21 actions), held by the
`useReducer` of `apps/renderer/src/screens/builder/BuilderScreen.tsx`; the controls that aren't filters (mode,
solve, build selection) live in the screen's state or in `useSolverSession.ts`. The files named below are under
`apps/renderer/src/`.

**Per-hero filter memory** (durable): every change to the open hero's filters is written to
`gs.solver.heroFilters` (`lib/storage/heroFilters.ts`, localStorage, owned by App and passed to the Optimizer and
to Presets), and opening a hero **restores** their kept set (`loadPreset`) instead of resetting everything — on a
hero switch as on a relaunch; distinct from the named **Filter sets**. A hero with no kept set starts from
`filterDefaults` (the default reforge mode and Transistone of Settings › Solver) with the priority from
`priorityOf` (`lib/heroPriority/weights.ts`: their most recent saved build's, if any), the same one Presets
scores them with. The *results* start empty on each hero switch. A preset and a team member have filters and a
priority of their own: a preset's ("Optimize preset →") live in `gs.solver.presetFilters`
(`lib/storage/presetFilters.ts`, keyed by number + reference hero), written at the first change or solve made on it,
reopened as they are, and read by the Re-optimize pass and by the reference hero's score in Presets. A preset never
tuned starts from the hero's filters with `presetOptimizePatch`'s patch; **Start over** goes back to that. Moving from
one context to another (`sourceKey`) empties the results.

### Toolbar, row 1 — hero and Solve (`screens/builder/BuilderToolbar.tsx`)

- **Hero** — portrait (the fusion's for a fused hero, `effectiveCharacter`) and a `HeroPicker` in
  `mode="single"` (`design/HeroPicker.tsx`: "Search hero…" on the name shown, the nickname, the base name or the
  id — `lib/heroes/heroName.ts` —, Heroes rank order then capture order — `lib/heroes/heroListOrder.ts` —,
  ↑/↓ + Enter). No reducer action: a hero switch cancels the running solve, empties the results and loads the
  incoming hero's filters (`loadPreset`, then `mergePreset` when an "Optimize preset →" patch is waiting).
- **Score | CP** (`SolveModeControl`) — a segmented control that picks the mode (the screen's `solveMode`, Score
  at each launch) without solving.
- **Solve** (`SolveButton`) — runs the current mode (disabled with no hero); labeled "Solve" in both modes.
  **Default priority**: in Score with no weight at all (`hasPriority` false), Solve fetches the hero's outerpedia
  reco (`fetchRecoForHero`, the Load reco path; the button reads "Loading reco…") and sets only the priority of
  its **first** build (`recoPriorityOf`, `lib/reco/recoPriority.ts`: `SubstatPrio` as 3/2/1, no mains, effects,
  sets nor picker), through the hero's filters (so kept, and read by Presets), then solves with it. Without a
  reco (network failure, hero with no reco, reco with no weights) the solve goes **by CP this once** (the mode
  doesn't change) and a toast says so. The decision is the pure helper `solveDecision` (`"cp"` / `"score"` /
  `"score-with-reco"` / `"cp-fallback"`). A hero without a reco is remembered for the session (no new call); a
  network failure is retried on the next Solve.
- **Cancel** — while a solve runs, the Solve button **becomes** Cancel (same spot): it aborts the solve (a
  cancelled worker exits without posting; the orchestrator merges the results of workers that already finished).
- **Filter / ✕** — post-solve client filter: re-applies the Stat filters and Ratings bands to the kept results
  without re-solving (`applyClientFilter` → the screen's `displayFilter`; enabled once there are results and a
  band, amber while it filters; the selection moves to the top filtered row); **✕** removes it, the selected build
  staying selected (the session holds the build itself, the table's index is derived from it). No reducer action.

### Priority banner (`screens/builder/PriorityBanner.tsx`)

Under row 1, visible with the popovers closed, while the hero has no weights of their own
(`PriorityBannerState`):
- `none`: "No priority set — Solve will use the outerpedia reco's weights" with **Load reco** (the whole reco,
  as in the Library: `mergePreset`), **Set priority** (opens the Priority popover) and **Use CP** (switches to CP
  and solves, `solveByCp`); in CP mode the text says CP needs none and Use CP disappears;
- `no-reco`: "No priority set and no outerpedia reco for this hero — Solve will use Combat Power", Set priority
  and Use CP;
- `from-reco`: "Priority from outerpedia reco · Edit · Clear" as long as the weights Solve set aren't edited;
  Edit opens the popover, Clear sends `clearPriority` (every weight to 0).

### Toolbar, row 2 — reforge and quick toggles (`BuilderToolbar.tsx`, `lib/solver/reforge.ts`)

At the head of the row, the **Options** popover (see Filter popovers; its panel opens under the row from its left
edge), then:

- **Reforge** (`ReforgeModeControl`, `reforgeMode`, **4 states**, action `setReforgeMode`, **default +10R6**, set
  in Settings › Solver — `gs.solver.reforgeMode`, +10R6 out of the box; the choice made for a hero stays with
  their filters; labels and tooltips: `REFORGE_MODES`) — projects every pool piece to an endgame ceiling
  **before** the combo-budget prune (phase 3) (`projectPieceForReforge`). Default `classic` (+10R6) because it's
  the endgame norm; `Off` would score the captured gear (+0/+9), misleading. Labels = enhancement + number of
  reforges (R):
  - **Off**: gear as captured.
  - **+10R6** (`classic`): projects to **+10 non-ascended** (main re-scaled via `projectMainToCeiling`,
    + substats max-rolled at **6 ticks**).
  - **+10R9** (`ascended10`): **exactly the same +10 ceiling as +10R6** but **9 ticks** — ascension (50 chips)
    gives the **+3 reforges** and unlocks +15, nothing else. **No passive**, main stat unchanged. The
    cost-effective tier: skip the expensive +10→+15 (chips at 90/80/70/60/40 %).
  - **+15R9** (`ascended`): projects to **+15 ascended** (overrides the real flag; **9 ticks**) **+ the
    unconditional singularity passive** (`addProjectedSingularity`: DMG+ 50 % weapon/accessory, DMG- 25 % armor
    — the table's best value). **Passive and the +11→+15 main steps = +15 only.** An already-ascended piece keeps
    its **real roll**. Never *downgrades* a piece already above the ceiling.
  **Each piece stops at its own ceiling** (`pieceReforgePlan`, min of the mode and the piece): only a **6★
  `unique`** ascends (`CItem.IsSingularityActivate`); a piece **under 6★, or a non-`unique` 6★**, stops at
  **+10**, at **its own number of reforges** (`maxReforgesOf`: the star under 6★, 6 for a 6★ — 9 only for a
  `unique` 6★ in an ascending mode), **with no passive**, whatever the mode. So a 5★ under +15R9 stays +10 R5.
  The mode labels are a `unique` 6★'s ceiling. Ticks: by the priority; **with no priority, by CP weight**
  (`reforgeTickWeights`, evaluated on the hero's equipped build) — returned with the context (`onResult`) and
  saved with the build, so the gear cards re-project the same ticks.

  The main re-scale starts from the table's +0 value (`rawBase`, set by the parser) and replays the game's
  float32 chain (`scaleMain`) — the same numbers as in-game (test `projectMainToCeiling`: 240 → 1380); a piece
  without `rawBase` falls back to the multiplier ratio.
- **Maxed only** (`onlyMaxed`, `setOption`) — **zero extrapolation**: each piece's ceiling in the reforge mode
  becomes its **investment floor** and the projection is **skipped** (pieces scored on their real rolls, gear
  cards included — the display context is snapshotted as `disable`). Floors (`maxedFloorOf`/`meetsMaxedFloor`,
  on `pieceReforgePlan`): Off → none (pieces as-is, whatever the level) · `unique` 6★: +10R6 → enhance ≥ 10 & ≥ 6
  reforges · +10R9 → ≥ 10 & ≥ 9 · +15R9 → +15 & ≥ 9 · a piece that doesn't ascend (under 6★, or a non-`unique`
  6★): +10 & its own budget (a 5★ +10 R5 is maxed), whatever the mode · a piece with no star (missing from the
  contract): the mode's floor, an unknown piece isn't maxed by default. "Or better" keeps its best rolls (a
  +15R9 piece in a +10R6 solve isn't brought back down to the +10 ceiling). Talisman: enhance only, +10 at most
  (its ceiling); the hero's EE is never filtered. (Replaces the old flat `enhanceLevel < 15` cut, blind to the
  mode.)
- **Transistone potential** (`rerollPotential`, `setOption`, **default off**, set in Settings › Solver —
  `gs.solver.rerollPotential`, off out of the box; the choice made for a hero stays with their filters) —
  projects the Transistone reroll potential (`lib/solver/reroll.ts`, rule read from the client at the top of the
  module): a 4-substat 6★ Legendary **with no tier-4 line** raises ONE line up to base tier 4 (+1 to +3 ticks,
  reforges kept, value capped at LV6); a piece that **already** has a tier-4 line gets no second one but raises a
  line up to tier 3 (4/4/3/2 → 4/4/3/3; 4/3/3/3 and 4/4/3/3 have nothing to gain). The line: the hero's
  highest-priority substat (never a negative priority), with no priority or on a tie the largest normalized
  value (`ROLL_NORMS`). Applied by `projectPieceForReforge` **before** the reforges, with or without a reforge
  mode, **never under Maxed only**; snapshotted in the display context and saved with the build, the gear cards
  mark the line (`T+n`, title "Transistone"). It's a ceiling: in-game tier 4 is a 5 % draw.

### Filter popovers (`BuilderToolbar.tsx`, `PopoverButton`)

Six buttons on one line on the right of row 1 (an `ml-auto flex-wrap` group: in a window too narrow for it, it
drops below the hero, still flush right), in the bar's order: Stat filters, Ratings, Priority, Sets, Unique gear,
+15 passives, then Chaos; **Options** opens row 2, ahead of Reforge (all at `h-6`, 10.5 px text, like Reforge and
the toggles of row 2). Unique gear, +15 passives and Chaos open their panel from their right edge
(`align="right"`) so it stays inside the toolbar's width; the others, and Options, from their left edge. One
popover open at a time (outside click or Esc closes it); a button's badge counts the constraints it holds
(Options: those off the defaults, plus the heroes ticked in Don't take from…). Each popover is a `Panel` component
(`screens/builder/Panel.tsx`), described here in the manual's order.

#### Priority (`screens/builder/SubstatPriorityPanel.tsx`)
- A slider per stat (the 12 of `SOLVER_STATS`, `statColumns.ts`): integer value `-1..3`, action `setPriority`.
  Stored in `priority`, keyed by the registry's **engine names** (`critRate`, `critDmg`, `effRes`, `dmgReduce`,
  `critDmgReduce`… — `lib/statRegistry.ts`, the single source of the stat vocabulary); the old keys (`crc`,
  `chd`, `res`, `dmgRed`, `critDmgRed`) of blobs saved before the unification are rewritten on read
  (`LEGACY_STAT_KEY_RENAME`, `renameLegacyStatKeys`).
- **Top %** slider (`setTopPct`): `5..100`, **default 60** (field feedback: at 30 the true best build regularly
  sat just past the pruned slice — a ~16 M-combo budget at 60, a few seconds). Drives the phase 3 prune; `100` =
  exhaustive. With no priority it still bites in **both** modes: CP-weighted auto-prune in SOLVE CP (phase 3b),
  raw roll magnitude (`magnitudeScoreOf`) in SOLVE Score (phase 3c). Past `CARTESIAN_WARN` estimated
  combinations, an amber banner under the toolbar suggests lowering Top %, setting a priority or requiring a set.
- **(clear)** button: `clearPriority`. With no weight, a line points to the priority banner.

When priority is uniformly 0: the pool is **still pruned** (phases 3b/3c, same combo budget). Gems: in SOLVE CP
they **are re-allocated** by marginal CP contribution on the equipped build (`allocateGemsByCp` — cf. § Gems);
only SOLVE Score keeps the currently socketed gems (no re-allocation).

#### Sets (`screens/builder/SetsPanel.tsx`)
A **Require / Exclude** switch at the top of the panel (the panel's local state), over the same grid of armor-set
chips (`SetIconChip`, gated by feasibility: `has2pc` / `has4pc` / `canForm2pc` / `canForm4pc` computed from the
inventory; sets with no reachable 2pc / 4pc bonus aren't shown; tooltip name + (N owned) / 2pc desc / 4pc desc /
state).
- **Require** — edits the **active plan** of `setPlans`: a row of tabs "Plan 1", "Plan 2"…; a plan is an AND group
  (e.g. 2pc A + 2pc B), a build passes if **any** plan holds. Clicking a set = `cycleSetInPlan`
  (`nextPlanCount`):
  ```
  off → 2pc → 4pc → off
  ```
  per plan, skipping the steps the inventory can't form and those that would exceed the plan's 4 armor slots (the
  tooltip then says "plan full" instead of a click doing nothing). **+ OR** = `addPlan` (one more alternative,
  which becomes the active plan), a tab's ✕ = `removePlan` (when more than one is left). A "Match:" line sums up
  the whole constraint (`A ×2 + B ×2  OR  C ×4`); a plan over 4 pieces (arrived through a filter set or a reco)
  is flagged in red, it can never match.
- **Exclude** — a click = `toggleExcludedSet`: the global `excludedSets` list, orthogonal to the plans (an
  excluded set enters no build).

#### Unique gear (`screens/builder/UniqueGearPanel.tsx`, `uniqueGear.ts`)
One panel for the three slots whose main is chosen in-game, **Weapon**, **Accessory** and **Talisman** (it replaced
the Mains, Weapons, Accessories and Talismans panels, demand 8, mock-up validated by sevih 16/12 14:03). Per column:
- **Main stat**: the mains seen on that slot in the inventory, any class (`mainStatCatalogFromInventory`; a stat
  every piece has, flat ATK on weapons, is left out), text chips. A click cycles off → **wanted** (cyan,
  `toggleMainPick`; several = any of them: a piece is dropped if none of its mains match) → **excluded** (rose,
  struck through, `toggleMainExclude`: a piece carrying it never enters the pool, tested before the wanted ones)
  → off; a main is never both. A main no piece the hero can wear has is greyed; one still picked shows amber so it
  can be dropped. Use case: the Talisman, whose mains are shared by the team and don't stack.
- **Unique pieces**: every unique weapon, accessory or talisman of the hero's class, owned or not
  (`uniqueGearCatalog`: `equipment.json`, `grade` `unique`, `classLimit` empty or the hero's), in the game's order
  (`setId`), named and drawn after its top star on its rarity plate. A weapon or accessory is one `setId` (the same
  at every star); a talisman is its family, the talismans of the same `name` (one `setId` per star, as
  `talismanFamilyKeys`), whose keys move together (`cycleUniquePick`). A click: `off → required → excluded → off`
  (`nextChipState`). The pieces come in three groups (`uniqueGearView`), each in the game's order: **usable** (an
  owned copy passes the column's main-stat picks, `fitsMains`, the engine's rule), then greyed under « Owned, not
  with ‹stat› » (owned only with other mains), then greyed under « Not owned ». A greyed piece isn't clickable; one
  required or excluded shows amber and a click drops it (`clearUniquePick`). A piece of another class stays listed
  while a pick holds it. Tooltip: name, the other names of its lower stars (same effect, `otherNames`), T4 text,
  state (with the usable count). A family's state over its stars is `familyState`
  (`lib/solver/talismanFamily.ts`): a pick on one star counts for the family, required over excluded over
  preferred (R-148); the engine reads the talisman picks the same way (`spreadFamilyPicks` over
  `talismanFamilies`), so a filter preset saved before the panel, with one star picked, solves as it shows.
  A main stat picked that no wearable piece has shows amber and a click drops it (R-147).
The title names the hero's class; **Clear** drops the mains and pieces of the three slots (`clearUniqueGear`).
The badge counts the mains wanted or excluded and the pieces picked, a talisman family once (`uniqueGearPickCount`).
A talisman advised by **Load reco** (`Talisman` of `/api/reco`, `translateReco.ts`) arrives, with its whole
family (the talismans of the same `name` in `equipment.json`: the advice names the 6★, the 4★/5★ have their own
`setId`, `talismanFamilyKeys`), in the **`preferred`** state (dashed outline, `~` badge): if at least one piece
of the talisman pool — after every `allow()` filter — carries one of the preferred `setId`s, the pool is narrowed
to those; otherwise it stays open, as with no advice (never 0 builds because of a preferred talisman, unlike
`required`); in the panel it shows violet (used if owned), never greyed out. Under "keep current", the worn
talisman stays locked. A click turns it into `required`. The Load
reco status says when no member of the advised families is owned.

#### +15 passives (`screens/builder/PassivesPanel.tsx`)
Three groups, **Weapon**, **Accessory** and **Armor** (the four armor pieces): one text chip per Singularity
passive family the inventory carries on that group (`passiveCatalogFromInventory`, in the order of the 15
families of `singularity-options.json`, labelled by `singularityShortLabel`), plus any picked family no piece
carries any more; "no +15 passive" when a group has none. A click = `cyclePassivePick`: `off → required (grade C)
→ excluded → off`; a `required` chip carries the minimum grade picker on its right (`setPassiveMinGrade`):
`GradePicker` (`design/GradePicker.tsx`, `role="radiogroup"`), the five letters C B A S S+ in bold, each in the
color a piece's card shows it in (`singularityGradeColor`, the `<color=#…>` of the table's first option with that
grade, else the table's five constants), the chosen letter filled (`white/10` background, border in its color),
the others at 55 % and clickable. The same component serves Gear › Filter › +15 passive
(`aria-label="Minimum passive grade"`, disabled with no pill ticked). State `passivePicks` (per group, family →
`{ state, minGrade }`), handed as-is to the engine (`allow()`, above); the +15 passives button's badge counts these
picks (`passivePickCount`).

#### Stat filters (`screens/builder/StatFiltersPanel.tsx`)
Min/max per final stat (the 12 of `SOLVER_STATS`), action `setStatFilter`. Applied after compose, the combo is
rejected if a stat leaves the band. Empty inputs = no bound; min > max in red. A min bound also retains pieces at
the prune (`floorScorers`, phase 3) and is served by the gems before the priority (§ 5).

#### Ratings (`screens/builder/RatingFiltersPanel.tsx`)
Min/max on the derived ratings (`SOLVER_RATINGS`: Cp, HpS, Ehp, EhpS, Dmg, DmgS, Mcd, McdS, DmgH) + **Score** +
**Swaps** (key `upg`), action `setRatingFilter`. `cp` and `upg` are handled specially (applied in-loop when set,
cf. § 2 / phase 5) — not through the compiled `FilterSpec[]`, since they depend on the equipped loadout / an
expensive computation not available at compile time.

#### Options (`screens/builder/OptionsPanel.tsx`)
- **Equipped items** (`equippedScope`, action `setEquippedScope`, **default ≤ Lower**) — which pieces equipped on
  **other** heroes the solver may draw from. Default `lower`: only heroes ranked **strictly lower** (the ranks come
  from the presets: `heroRanksOf`, App, each preset's reference hero at their best preset's place, the others
  unranked) → never strips an equal/higher hero.
  Without a ranking it degrades to own+free (`isLowerPriority` ∞>∞ = false). `None` = own + free, `All` = any
  equipped piece (the old default, silent stealing possible). The scope applies to the **effective owner** =
  worklist claim ?? `equippedBy`: a piece reserved by another hero's queued build counts as equipped on that hero
  (an applied/removed entry frees its claims — derived live by `worklistClaims`). The **gem pool**
  (`buildGemPool`) follows the same rule. In team context (a member's "Optimize →", Teams tab), the scope is
  pinned to `All` and greyed out with the reason, and the gems of the pieces retained by the other members
  leave the gem pool (cf. "Teams tab"). The **in-game presets** add to it, whatever the scope (`presetHolds`,
  cf. Engine Reference §1.6): "Optimize preset →" doesn't take the pieces of a preset of equal or better rank.
  The gems too: aimed at a preset, the gem pool is every gem but those the presets above it hold (`heldGemsAgainst`). The Optimizer says so in the line above the results ("Optimizing preset ‹name› (rank N) — …", its (?);
  lost on a hero switch) and the gear cards name the preset a piece comes from ("preset ‹name›" under their Never use).
- **Keep current** (`keepCurrent`, `setOption`) — locks the already-equipped slots to their current piece (gems
  are still re-allocated).
- **Allow broken sets** (`allowBrokenSets`, `setOption`, default **true**) — *true*: a partial required set
  (e.g. a single `2pc`) lets any piece fill the free armor slots (legacy behavior). *false*: every armor piece
  must complete a set (2pc/4pc) → the solver also prunes set-less/non-formable pieces from the pool and rejects
  singleton builds at the leaf.
- **Min quality** (`minQuality`, `setMinQuality`, "Any" by default) — drops the pieces below a quality tier from
  the pool (the phase 2 gate); Talisman / EE, with no quality, are always kept.
- **Don't take from…** — a `HeroPicker` in `mode="multi"` (`design/HeroPicker.tsx`, the same picker as the hero
  one, with portraits, ↑/↓ + Enter to tick, "N selected") writes `excludedHeroes` through `toggleHeroExcluded` /
  `clearExcludedHeroes`.

#### Reset filters
The link at the end of row 2 (shown with **More**) sends `resetAll` with `to: filterDefaults(defaultReforgeMode,
defaultRerollPotential)`: it **restores the defaults** — `INITIAL_FILTERS` with the default reforge mode and
Transistone of Settings › Solver — and doesn't empty the reducer (Top % back to 60, Equipped items to ≤ Lower,
Allow broken sets to true). The "Never use" pieces (`excludedPieceUids`, global) and the preset ranks aren't
filters: it leaves them alone.

### Results table (`screens/builder/ResultsTable.tsx`)
Red-green heatmap per column (min/max relative to the current result set, `computeColumnRanges`; turned off by
Settings › Display, `gs.builder.heatmap`). Columns: sets (`wpn` / `acc` effects), the stats, ratings
(`TABLE_RATINGS`), **Score**, **Swaps** (key `upg` = the number of slots that change vs the current loadout — not
upgrades to do; sortable + filterable), **to do** (G116, key `todo`, sortable, hidden with reforge `Off`: the gear
pieces — talisman and EE apart — still to enhance, reforge or ascend to reach the build, `buildTodoOf` of
`screens/builder/buildTodo.ts` over `pieceReforgePlan` in the **solve's** mode; a piece counts when
`enhanceLevel < ceiling.enhanceLevel`, `reforgeCount < budget` or, not `ascended`, when its plan goes through the
ascension — `ceiling.ascended` or `budget > maxReforgesOf(piece, false, rules)` (G121: in +10R9 the ceiling keeps
`ascended: false`, but a 6★ `unique`'s 3 reforges past R6 take the ascension bonus, so it's listed too; a piece
that can't ascend never is); tooltip "3 pieces — 2 to enhance (+10 → +15), 5 reforges, 1 to ascend", 0 = reached
as is). The **DMG UP%** and **DMG RED%** cells of a
build where a piece carries a counted requested passive (above) carry a cyan "+15" exponent, tooltip
"+120% DS DMG+ (A) · …" (`countedPassivesOfBuild` over the **solve's** `passivePicks`, kept in the results' and the
saved builds' `ReforgeContext`). Sort by clicking the header (null → desc → asc → null). **columns** menu
(show/hide columns, persisted `gs.builder.cols`, controlled `ColumnsMenu`) opened by the table bar's button **or
by right-clicking any header** (`onContextMenu` on the header `<tr>`). The **height** slider of the same bar sets
`resultRows` (5 to 15 rows, 5 by default since 16/12 — a stored 12, the old default, moved to 5 once by
`lib/storage/resultRowsDefault.ts`; `gs.builder.resultRows`, the value of Settings › Display › Result rows); the table is
virtualized and scrolls past it. **Right-clicking a cell** of a stat, a rating or CP → a "Min ≥ v" / "Max ≤ v"
menu (v as displayed): sets the bound (`setStatFilter` / `setRatingFilter`, the other bound kept), which the
popovers show, and re-runs the solve in the last solve's mode (SOLVE before any solve), once per gesture, the
same bound included (`CellMenu`, `onThreshold`, `BuilderScreen`'s `thresholdSolve` request). The bound set is v
when v keeps the row, else the neighbouring value at the same precision on the row's side
(`cellThresholdBound`: 1,234.6 shown 1235 sets Min ≥ 1234; crit compares the sheet's value, bounded at 100, as
the cell does). That solve, and only that one, pins the row's pieces through the combo-budget prune and the CP
dominance prune (`pinPieceUids`, `keepTopN`'s `pinUids`): at Top % < 100 a Min out of the objective's slice's reach re-splits the budget
(`keepTopUnion`) and used to cut a piece of the row; a SOLVE re-run by hand with the same bound may lose it
again. No threshold on score, swaps, effects. **Pin for compare** (G128): the same menu, opened from any cell of a row (the `<tr>`'s
`onContextMenu`, skipped when a value cell already handled the event), carries a "Pin for compare" entry
(`menuitemcheckbox`; on the pinned row "📌 Unpin compare"); the pinned row shows a 📌 in its first cell while it
survives the table's filters. The pin lives in `BuilderScreen` (`pin`, a `SolveBuild` ref plus the `solveResults`
array it came from: a new solve brings a new array and drops it), session only. **Compare** panel
(`screens/builder/ComparePanel.tsx`) above the piece cards, in their scroll area: the pinned build (left) vs the
selected row, or the current loadout ("vs loadout" toggle, forced when no row is selected or on the pinned row
itself — the loadout's stats are `composition.current` as captured, its ratings `computeCheapRatings` with the
hero's damage profile, its score `computeScore` in the solve's priority, its CP `currentCp`). Logic in
`lib/solver/compareBuilds.ts`: `compareBuilds(a, b, pieceByUid)` → per axis (`SOLVER_STATS`, crit on its raw
sum; `TABLE_RATINGS` but CP; score; CP) both values and `b − a` (null when a side is unknown), and per slot (engine
order) both pieces, `differs` by uid (an empty slot on one side differs). Each side shows its ten slots in
the game's narrow layout (`GearGrid layout="narrow"`, `HERO_GRID_NARROW`: Weapon, Helmet, Armor / Accessory,
Gloves, Boots / EE, Reactor / Talisman, Module, the last two rows centered; `SlotMini` tiles, 48 px, 36 px under
Compact result cards), the differing ones
outlined in amber, the others dimmed; the header line reads "N pieces differ, M swaps vs loadout" (M = the
right-hand build's live swaps, `diffBuildVsLoadout`; the pinned one's against the loadout). × closes and unpins.
**Crit past 100**: the CHC cell shows the sheet's value ("100%") followed by an amber "+42"
exponent (`critCellParts`: `critRateUncapped − critRate`, `round1`), tooltip "Crit rate 142% raw — capped at 100%
in-game, 40% wasted over the 102% tolerance" (rule `overcapOf`; between 100 and 102, "within the 2% buffer"); the
column's heatmap and sort read the raw sum (`critRawOf`), which the header tooltip says (`statHeaderTooltip`);
the threshold menu keeps the sheet's value. Clicking a row → the selected build (the first row is selected after
a solve). `solving…` / error / **explicit empty state** (an `emptyReason` derived from `poolSizes` lists the
slots that dropped to 0 pieces after filtering, EE excepted: a hero without an EE solves without it; a slot
emptied (also) by an excluded main says so, "(N dropped: main stat excluded)", by the +15 passive filter too,
"(N dropped: +15 passive filter)"; a client "Filter" that keeps no
build shows "No build passes the current filter."; no empty slot but "Allow broken sets" off rejected every armor
loadout (the orchestrator's `"brokenSets"` cause) → the table says so and offers to turn it back on or raise
Top %).

### Right column (`StatsPanel.tsx`, `BuildEffectsPanel.tsx`, `SubValuePanel.tsx`, `DmgPer1PctPanel.tsx`, `RightSidebar.tsx`)
Full height, next to the table and the cards, in this order. Each panel folds onto its title (a chevron before
it, `Panel`'s `foldId`, read from `SidePanelsContext`; "Fold all" / "Unfold all" above them), and "Hide ›" hides
the column behind a 28 px "Panels" strip, the results taking its width (sevih, 16/12 14:45). Both kept across
launches in one map, `gs.builder.side` (`screens/builder/sidePanels.ts`: a panel's id → folded, `column` → the
column hidden; backed up with the Optimizer layout). A `Panel` outside the column (toolbar popovers) doesn't fold. "Fold all" reads only the panels on screen (each
registers while mounted: Effects, Sub tick and Damage hide without a build or a hero). With the Library folded or
the column hidden, the last Load reco result and the "Optimize preset →" note show under the toolbar
(`RecoStatusLines`; Load reco also runs from the priority banner and the Chaos panel) — the panel isn't reopened
(R-154).
- **Current → Projected** (`screens/builder/StatsPanel.tsx`) — `FinalStats` and CP of the hero's current loadout
  (left column) vs the selected build's (right column, em-dash until a row is clicked). Read-only. The projected
  column carries a **signed numeric Δ** per axis (`proj − current`, rounded) on top of the green/red tint — the
  "by how much", not just the direction. The crit row reads the raw sum (`critRawOf` = `critRateUncapped ??
  critRate`, `screens/builder/critCell.ts`) for the Δ and the tint, and past the 100 bound shows "100% ⁺42"
  (amber exponent, `critCellParts`) on both sides, with the raw value and the waste in the tooltip
  (`critCellTitle`, see **Overcap** below).
- **Effects** (`screens/builder/BuildEffectsPanel.tsx`) — the selected build's weapon / accessory passives and
  set bonuses, taken off the piece cards.
- **Sub tick value** and **Damage / +1%** — two read-only help boxes, recomputed on hero / level / awakening
  change:
  - **Sub tick value** (`SubValuePanel.tsx`, `lib/subValue.ts`) — for ATK/DEF/HP, the value of a 6★ sub tick as
    **flat** vs as **%** (≈ flat equivalent), the winner in cyan. A % tick scales on `base+evo+awak`
    (gear-independent — gear flat is added after the ×%, the `(1+buffRate)` cancels out) → the verdict depends only
    on the hero's base. Per-tick values from `sub-ticks.json` (derived from outerpedia's `subStatPools`).
  - **Damage / +1%** (`DmgPer1PctPanel.tsx`, `lib/dmgValue.ts`) — expected damage gain for **+1%** of each
    relevant stat: the hero's scaling stat(s) (ATK/DEF/HP/**SPD** via `dmgStat` + secondary `dmgSec`, SPD/EFF/CHC
    included) vs **CHD** vs **DMG inc**, ranked, best in cyan. **Computed at 100% crit** (crit cap = endgame
    baseline). Reuses `computeCheapRatings` (RE 1.4.9 damage model). **No-crit** heroes (`noCrit`, e.g.
    2000086/2000091/2000008) force `critRate = 0` and hide CHD.
- **Library** (`screens/builder/RightSidebar.tsx`, localStorage, per hero):
  - **Load reco** — the hero's outerpedia reco (`fetchRecoForHero`, `/api/reco`) translated into a filter patch
    (`translateReco.ts`: mains, sets, effects, priority) and merged by `mergePreset`; several builds →
    `RecoBuildPicker`; the status line gives the outcome (nothing for this hero, network failure, warnings).
  - **Save build + filter set** — a `PromptDialog` for the name, then bookmarks the selected build
    (`lib/storage/savedBuilds.ts`; it carries its reforge context to re-project its substats on restore) **and**
    the filter set that produced it under the same name (`lib/storage/filterPresets.ts`).
  - **Save as local preset…** — an inline field (12 characters, `LOCAL_PRESET_NAME_MAX`): the build's 7 pieces,
    without the EE, become a local preset (`lib/storage/localPresets.ts`), the hero as reference.
  - **Saved builds** — a click = `restoreBuild` (the build comes back in the table and on the cards; a solve still
    running is cancelled first, so its results can't replace it); ✕ deletes it.
  - **Filter sets** — a click = `loadPreset` of the named set; ✕ deletes it.

### Selected build (`BuilderScreen.tsx`, `EquipBuildButton.tsx`)
The line above the cards: "Selected build" (or "No build selected"), **N slots change** and **ΔCP**, then two
actions.
- **N slots change** is read off the current inventory (`buildDiff`, `diffBuildVsLoadout` of `lib/buildDiff.ts`),
  not off the solve's `upg`: after Apply to snapshot it drops to 0. The Swaps column (cell and sort) and the `upg`
  of the "+ Worklist" entry read the same live rule (the column counts it on the build's own pieces,
  `changedSlotCount`, without scanning the inventory).
- **ΔCP ±X** (`build.cp − currentCp`, `currentCp` = `calcBattlePower` of the equipped loadout, computed in
  `composition`). The build is counted in the results' reforge mode, the equipped gear as it is: outside `Off` the
  label names the base (`ΔCP +X vs equipped (build at +10R6)`, one-sentence tooltip — `deltaCpLabel`,
  `lib/deltaCp.ts`), since a build identical to the loadout shows a positive ΔCP there.
- **+ Worklist** — pushes the **per-slot diff** (changed slots only) **and the gems to socket** on the build's
  Talisman / EE (`gemAllocation` vs the build piece's `gemSlots`, `lib/worklist/changes.ts`) to the **Worklist**
  tab (`screens/WorklistScreen.tsx`, storage `lib/storage/worklist.ts`): a cross-hero queue, **one entry per hero**
  (a new build **replaces** the hero's entry, `upsertWorklistEntry`; the button then reads "Replace in worklist"),
  where each change is a checkable line + an **Apply to snapshot** (same `equipPieces`; gems aren't socketed by the
  app, they're socketed in-game). *applied / stale / conflict* states **derived live** from the inventory (nothing
  frozen: the piece's name and main read from the current snapshot, `worklistTarget`, the stored `toName` /
  `toMain` being only a fallback for a vanished piece; a *stale* line — a piece eaten, sold or dissolved in-game —
  says "piece gone" in amber, counts neither in the badge nor in the reservations, and a toast says so on the
  snapshot that loses it; a gem line is *applied* once its piece is on the hero and holds enough copies of the gem,
  whatever the socket — `toCount`, set when queued: copies the build keeps + the line's rank among those of that
  id, the game socketing into the first free slot); **auto-prune on every recapture** and on every move followed
  in-game (`reconcileWorklist` removes done changes + emptied entries, a toast says so). Disabled when nothing
  changes (neither piece nor gem).
- **Apply to snapshot** (`screens/builder/EquipBuildButton.tsx`) — applies the pieces to the hero by rewriting
  the captured snapshot (`equipPieces`, an "Apply this build to the snapshot?" confirmation that counts the pieces
  moved and those taken off another hero, never a write to the game); greyed out ahead, the reason as its `title`,
  while the plugin runs in the game (`applyBlockedReason`, `equip.ts`), the 409 refusal staying the safety net.
  After success, App re-imports ("Applied to snapshot").

Equip / Unequip **to the game** remain absent (they'd need a game API that doesn't exist). The **Optimize →**
button lives on the Heroes tab (opens the Optimizer on the hero); **Optimize preset →** (Presets tab) adds a
filter patch (`initialPatch`, see the Presets tab). The same links lead back to the Optimizer from the Worklist
(a card's hero portrait and name, a line's "on ‹hero›" = the piece's current wearer) and from Gear's piece card
(the wearer's portrait, "Optimize wearer →"): `optimizeHero` in `App.tsx`, no patch. A Worklist line's "in Gear"
opens Gear on the piece (`InventoryDrill.pieceUid`). The Worklist states what it reserves at the top of the list
(`RESERVATION_NOTE`, the `worklistClaims` behavior above).

### Piece cards (`screens/builder/BottomGearBand.tsx`, `design/GearCard.tsx`)
10 cards — one per slot, in the reading order of the game's equipment screen (`HERO_GRID`, shared with Heroes,
Presets and Teams; Compare takes the game's narrow layout, `HERO_GRID_NARROW`; sevih 16/12): a fluid grid (`repeat(auto-fit, minmax(…, 1fr))`) of five columns at
most, 5 × 2 Weapon | EE | Reactor | Helmet | Armor / Accessory | Talisman | Module | Gloves | Boots when the band
allows it, each column at least 320 px wide (and at least a fifth of the band less its four 8 px gutters), each card as wide as its column (`GearCardPanel`'s `fluid`:
`w-full`); narrower, the same order wraps. Outside the band (Gear › Pieces, tooltips, presets) the card keeps its
fixed width (`w-80`, `w-56` compact). The name runs on two lines at most (`line-clamp-2`) and the slot and the
class ("Striker Exclusive") are two `span`s that wrap under each other rather than under the wearer's portrait
(Gear's card: the band's has neither line, see `dense` below).
Each card shows name (with **Never use** at the
top right of its row), enhance level, slot icon, then beside the icon the main stat(s)
(12 px, a long name cut with its `title`, so a weapon's two mains fit the icon's height), subs (with ticks). It's Gear's piece card (`design/GearCard.tsx`: `GearCardPanel` around
`GearCardBody`, `effects="none"`) in its denser form (`dense`, passed by `BottomGearBand` only, full and compact):
no rarity / slot / "‹Class› Exclusive" text beside the icon, the main stats right beside it (the frame and the
name's color carry the rarity, the icon and the place in the band the slot), "preset ‹names›" right-aligned under Never
use (instead of "from preset ‹names›" under the header, cut with the names in full in its `title`), and quality +
Singularity effects on ONE line in their compact form (`14/20 →17 Exc.` at the left, `compactEffect` at the right,
details in the `title`s), no quality bar, no "Active Effect at +15 Enhancement" title — Gear › Pieces, the piece
detail and the tooltips keep the full card; the weapon / accessory passive and the set bonuses aren't there (the right
column's "Effects" panel shows them), the EE shows only its image and gems, and the projection marks its ticks
(`+n` cyan, `T+n` violet) on a substat column as wide as Gear's. An empty card says "No weapon in this build" (or
"No weapon yet" before any selection, "Solve, then pick a build in the table."). On top:
- **Compact mode** (Settings › Display › Compact result cards, `gs.builder.compactCards`, off by default):
  columns at least 224 px wide, the same ten cards in the same order (one card each since 16/12: no more
  EE + Talisman and Reactor + Module pairs), all ten cards as tall
  as the tallest (as in full mode: `gridAutoRows: 1fr`, each card `h-full` in the band, O1 16/12); no piece icon; header =
  `compactName` ("EE", the set name for an armor piece, the piece name otherwise, without "- [Singularity]" but with
  the gradient, on two lines when the column is narrow), with on its right two right-aligned lines: the stars and
  the breakthrough (`6★ | T2`, `6★` alone without breakthrough) then the enhance (`+15`), and under it, aligned
  right, "preset ‹names›" (`dense`);
  main(s) as icon + value on one line; subs in a 2 × 2 grid, icon + value only (LV, base + reforges and the
  Transistone mark in the `title`; value in cyan when projected ticks enter it, violet when it's the Transistone,
  amber at the cap); gems as one row of five icons (detail in the `title`); quality on one line (`14/20 →17 Exc.`);
  Singularity effects on one line (icon + signed value; the +15 bonus as colored grade + icon + short label +
  value, `S+ DS DMG+ +12%`, through `singularityShortLabel` / `singularityGrade`; or short name); the talisman's
  multi-tier passive not rendered, its text (visible tiers, active first, separated by "·") in the name's
  `title`; the exclude / include icon (`CardActions`) at the top right, after the portrait (`headerAction`), no footer. Gear and the tooltips (the
  same `GearCardBody`, never compact) don't change.
- **Talisman / EE**: the build's recommended gem allocation (stat + value, **swap** badge if it differs from the
  socketed gems).
- **Projected stats**: if the Reforge mode ≠ Off, the main + subs shown are the projection
  (`projectPieceForReforge` re-simulated on the main thread) + a **+10R6** / **+10R9** / **+15R9** badge. The card
  also shows the projected enhance since the projected piece carries its target `enhanceLevel`/`ascended`, the
  projected **singularity passive** (**+15R9 only**), and a cyan **`+N`** badge per sub with the reforge ticks the
  projection added (delta vs the captured piece).
- **Equip state**: a badge per card — 🟠 portrait + name if the piece is equipped on **another hero** (applying
  takes it off them), 🟢 `equipped` if already on the current hero, `free` otherwise; "preset ‹name›" under
  Never use when another in-game preset holds it (`presetHoldersOf`, best-ranked first).
- **Per-slot diff**: a card whose piece **differs from the equipped loadout** (same definition as `upg`) gets a
  **cyan border** + a `← <replaced piece>` line (or `+ new slot` if the slot was empty). Proposed piece, worn piece
  and "slot changed" come from a single function, `diffBuildVsLoadout` (`lib/buildDiff.ts`), which Apply to
  snapshot and + Worklist read too.
- **Never use** (`onToggleExclude` → App's `toggleExclude`, `gs.solver.excludedPieces`) — keeps the piece out of
  every solve, like a right-click on its tile in Gear; not a reducer action. A small ⊘ button at the card's top
  right, in the name's row (`GearCardBody`'s `headerAction`, given by `GearCardPanel`), rose and pressed once
  excluded ("Never used — click to allow"); the card has no footer in the Optimizer (Gear's keeps "Optimize
  wearer →").
- **"Why this piece?"** (`lib/solver/pieceDelta.ts`, `screens/builder/PieceDeltaTooltip.tsx`): hovering a card (or
  one half of the compact pair card), after 400 ms, or keyboard focus on the card, opens a `HoverCard` (`delayMs`,
  no `?` cursor) explaining what the build's piece brings **over the piece worn** in that slot (`SlotDiff.worn`).
  `pieceDelta(candidate, worn | null, priority, ctx)` values each piece ALONE on the hero's sheet
  (`computeFinalStats(noGearStats, scaling, [piece])` minus the gearless sheet, `SelectedComposition.sheet`) on
  every axis of `FINAL_STAT_KEYS` (= `SOLVER_STATS`, same order): a % counts in final-stat units, as the composer
  folds it. Both pieces are projected as the solve scored them (`projectPieceForReforge`, same mode, ticks and
  Transistone), the candidate Talisman / EE with the build's gem allocation (`gemAllocationOverride`; the worn one
  with its socketed gems; an empty allocation = its own gems, the engine's fallback). The delta is weighted by
  `computeScore` itself (one axis at a time: Δ / `STAT_NORMS` × weight × 100), in the solve's priority
  (`resultsReforge.priority`). The sheet being linear in the gear buckets, the sum equals the difference of the
  `computeScore` of the two builds that differ only by this slot, up to the composer's truncations (±1 per
  compound axis) and outside the 100 % caps of CHC / PEN (the test checks it). Set bonuses aren't counted (they
  depend on the other pieces): a "Set bonus: see the Effects panel" line when the piece changes the slot's
  `armorSetId`. Render: a lead sentence ("+12.4 score vs the worn piece", "vs the empty slot" on an empty slot,
  "−3.1 score — kept for its set / effect" in amber when the total is negative: the solver took it for a set, a
  required effect, a main stat; "No stat is weighted in this solve's priority." without a priority), a "Stat ·
  Worn → this · Δ · Weight · Δ×w" table of the weighted stats either piece carries only, the others folded into
  "+N stats not weighted", the total in bold. Same piece as the worn one → "Already equipped — the build keeps
  this piece.". Compact and full size: the same hover.

### Pinned footer (`screens/builder/FilterFooter.tsx`)
- Per-slot chips with **hit/total (%)** — fed by `poolSizes` of the precompute (`precomputeContext`, main thread).
- **N possible**: total permutations explored (sum across workers); its tooltip gives how many passed every filter (scored).
- **Results**: size of the returned top-N (or of what the client Filter keeps).
- A `solving…` indicator (cyan, animated) during a run; once done, the last solve's **⏱ duration** (wall-clock of
  the whole `solve()`, precompute included, `< 1 s` in ms otherwise in s) — the orchestrator reports `durationMs`
  through `onResult`. A glance at the solver's speed.
- **⚙ N workers**: the resolved search pool size (Settings › Solver › Worker threads).
- **Copy debug info** (Settings › Advanced, no longer in the footer; `lib/solver/lastDebug.ts`) — copies the
  last solve's diagnostic (precompute vs search, pool sizes, P/S, top vs current CP) as JSON.

### Presets tab
A tab between Optimizer and Teams (`screens/presets/PresetsScreen.tsx`), one card per in-game equipment
preset (`Inventory.presets`, up to 30): number, name, favorite ★, the 7 pieces (weapon, accessory, helmet,
armor, gloves, boots, talisman — the EE is **never** part of it, the EE slot of `ItemUIDList` is skipped)
with the inventory's tile and hover detail, and the **current wearers**: heroes whose gear, EE aside, is
exactly the preset (`presetSignature`, the same rule as the preset name on the Heroes cards). The model is
pure and tested (`lib/presets/presetRows.ts` → `presetRows(inventory)`): a piece missing from the inventory
(slot taken from its wire position) and a piece held by **two** presets ("shared with <preset>" — two
presets may play the same fight) are flagged on the tile and in a banner. An empty preset is listed
collapsed.

**Layout.** The pieces follow the 5 × 2 grid of the game's equipment screen with the Chaos pieces (`HERO_GRID`
from `design/tokens.ts`, drawn by `design/GearGrid.tsx`, the grid Heroes, Teams and the Empty slots popover share
too; sevih 16/12): Weapon, EE, Reactor, Helmet, Armor / Accessory, Talisman, Module, Gloves, Boots; `PRESET_SLOTS` keeps its 7 slots (signature,
worklist, tests), only the display grid changes, and a piece of unknown slot follows the grid. The EE cell
shows the EE the card's reference hero wears today (`referenceUid`, or the proposed unique wearer, `eeOf`),
dimmed, tooltip "EE isn't part of a preset — each hero keeps their own"; without a reference (or an EE), an
empty dashed cell. Nothing under the tiles (sevih, 16/12: the main stat and the set name under them went;
the tile's hover detail has both). Between the grid and the hero lines, a column of three lines: **Quality** `X / 138`, the
rolled ticks of the six pieces weapon, accessory, helmet, armor, gloves, boots (`gearPieceQuality`) against a
fixed 6 × 23 cap (ascended + fully reforged), the cap for the current investment in the tooltip;
**Offensive** `S / A`, the +15 (Singularity) roll grades of the weapon and accessory (`singularityGrade`);
**Defensive** `A / B / C / S`, those of helmet, armor, gloves, boots — by slot, a "–" for a piece that isn't
ascended or is absent, each letter in the game's color. Past 1280 px (`xl`), an open card goes into columns: the grid on the left (fixed width), the
quality column, then the Reference / Associated lines on the right; below that, stacked in that order. A hero line's metrics have a minimum width
(aligned from one line to the next) and spread over the room available. The Worklist tab has no maximum
width anymore: the transaction header full width, then the cards on a two-column grid past 1280 px, each at
its own height.

**Order, class filter and sort.** The cards follow the in-game preset editor's order: `comparePresets`
(core, `parse.ts`) mirrors the client's `CEquipPresetData.SortPreset` — type ascending (Master League
presets after the others), favorites first, then the player's order (`Preset.sortOrder`, read from
`PresetOrderList` by `Num`, 0 without an entry) descending, then `num`. The `#num` stays on the card. The
top bar carries the five class chips (`CLASSES` from `lib/gear/overviewStats.ts`, multi-select), a
"Sort: In-game · Class · Rank" selector and "Clear". A preset's class (`presetClasses`) comes from its pieces (a
weapon or accessory restricted to a class, `GearPiece.classLimit`; two different classes are both kept),
else from the reference hero, the wearers, then the associated heroes; otherwise it is unknown. A filter
keeps a card with one of its classes ticked and hides empty or unknown-class cards (`filterPresets`); the
cards stay in the game's order, the only order shown (16/12: no "Class" or "Rank" sort any more). The
class icon shows next to the name. The chips, the last
"Expand all / Collapse all" and each card's open state are view state: kept across a tab switch
(sessionStorage, `gs.presets.classFilter`, `gs.presets.forced`, `gs.presets.open`), not across a relaunch.

**Rank.** Each in-game preset has a **rank** (`gs.presets.rank`, `lib/storage/presetPriority.ts`, a
positional 1..N model like the heroes'), the order presets are processed in, not shown on the cards: it is
edited in **Settings › Presets & heroes** (`PresetsPane`, the **Re-optimize order** list `ReoptimizeOrderPanel`, `lib/presets/reoptimizeOrder.ts`: the
in-game presets by rank, unranked last; ⠿ drag, ↑ / ↓ on the handle, ✕ unranks, `rankAfterDrop` /
`rankAfterStep` over `reorderRank`). By default (`gs.presets.rankFollowsOrder`, the panel's "Same order as the
presets" switch) the rank **is** the in-game order, read again at every import (`effectivePresetRank`); turned
off, the stored ranks count, and the pane and the pass window say so when the two orders differ (`orderDiffers`); no lock since 16/12 (`gs.presets.locked` stays stored, unread). The hero
ranks come from them (`lib/presets/heroRankFromPresets.ts`). The
default ranks are no longer set when the screen mounts: App sets them **on every import**
(`hooks/useRankDefaults.ts` → `rankDefaults` of `lib/storage/rankDefaults.ts`, in the game's order, below the
ranks already set; a preset whose rank was cleared stays unranked) — so the Optimizer reads
ranked presets without the tab ever being opened. The solver reads them through `presetHolds`
(`lib/presets/presetHolds.ts`, cf. § 4, Options popover): "Optimize preset →" takes no piece from a preset of
equal or better rank. The gems follow the same ranks, counted copy by copy (`lib/presets/presetGemHolds.ts`), in the Optimizer, the pass and the EE gems proposed here.

**Local presets.** Under the in-game presets, a "Local presets" section (`lib/storage/localPresets.ts`): a name
(12 characters, the game's limit) + 7 pieces, no EE, made by the Optimizer's "Save as local preset…" or an in-game
card's "Copy as local preset". Same card with a **Local** badge, the reference hero's line (score, Optimize →); no
rank, lock, associated heroes, Worklist nor "Optimize preset →"; **Rename** in place, **Delete** in two clicks
("Delete?"). They hold no piece away from a solve.

A preset = the loadout of **one reference hero**, worn as-is by **associated heroes** who tune themselves
through their own EE gems. Groups are made by hand (hero picker; a unique current wearer is proposed as the
reference), stored app-local in `gs.presetHeroes` (`lib/storage/presetHeroes.ts`, per preset number
`{ referenceUid, associatedUids }`, a uid that left the roster ignored on read; the blob is part of the backup
export / import, a preset that already has heroes here keeping its own). For the reference and each
associated hero, `evaluatePresetFor` (`lib/presets/evaluate.ts`) composes the hero with the preset's pieces
+ **their own** current EE through `computeFinalStats`, then `computeCheapRatings` (the hero's skill
factors) and `computeScore` with their priority; the card shows Score, Damage and DPS, each with its tooltip
(the final stats weighted by the Optimizer priority; the strongest hit vs DEF 2000, crit and PEN included;
Dmg × SPD at the rotation's average factor). On an in-game preset's card the reference's line shows the
portrait only: the name is already in the Reference picker right above (a local preset's card, without a
picker, keeps it).

**EE gems per hero.** The Talisman and its gems are part of the preset (shared, never tuned per hero); what
each hero tunes is the gems of **their own** EE. `bestEeGemsFor` (`lib/presets/eeGems.ts`) picks them like
the engine does, pieces fixed: `buildGemPool` with every gem but those the presets ranked above hold, the
preset's own Talisman's and its other heroes' EE ones (`presetGemHolds.ts`; an EE a better-ranked preset holds gets no
proposal), `scoreGemPool` with the hero's priority
(fillers by `dmg` gain on the preset, `gemDmgGains`), `allocateGemsCapped` on the EE's slots alone
(`gemSlotsOf`, CHC without the EE gems for the cap). A gem already socketed keeps its socket
(`alignToSockets`, the fewest Worklist lines) and a socket the pick leaves empty keeps its gem (the game
never removes one by itself). No proposal (null) without an EE or a gem, without a priority (a reference), or when the pick scores
no higher than the gems as socketed. `evaluatePresetFor(…, eeGems)` then composes the EE with those gems
through the composer's `gemOverride` (`eeGemOverride`: it skips the subs of both gem-bearing pieces, the
Talisman's are put back in). An **associated** hero's EE first serves what the preset asks (`associatedEeGems`, `presetNeeds.ts`):
the CHC its reference reaches (100 at most; not when either never crits), as near as it gets, then as many of the
stat minimums of the preset's kept filters as it can reach, then the score. It gets a proposal even without a priority. Its empty sockets are
filled before a gem in place is replaced; what stays short is said on the card. The line shows "EE gems: <list>", the score and the loss **with** those gems,
and in brackets the score as socketed when it differs.

**+ Worklist**, on the reference's line and each associated hero's: the hero's entry (`presetWorklistFor`,
`lib/presets/presetWorklist.ts`) = the preset's pieces they don't wear (`diffBuildVsLoadout`, the Optimizer's
rule) + the gem lines of their EE (`worklistChangesFor`, `gemAllocation = { talisman: [], ee }`),
`mode: "preset"` ("Preset" on the Worklist card, no CP); `upsertWorklistEntry` replaces the hero's entry,
toast "Added to / Replaced in worklist — <Name>". A piece missing from the inventory is left out, and the
toast says so. The button is greyed out when there is nothing to change. **Optimize →**, next to it on an
associated hero's line: opens the Optimizer on the hero, like a Heroes card.

**Optimize preset →**, on the reference's line: opens the Optimizer on the hero with a filter patch
(`presetOptimizePatch`, `lib/presets/optimize.ts`, pure) overlaid on their remembered filters by
`mergePreset` (bands and options kept). Effects: the `setId` of the preset's weapon, accessory and
talisman, `required` (the talisman widened to its family by `talismanFamilyKeys`, every key `required` —
the same effects, not "preferred"); a piece missing from the preset or without a `setId` → slot left open,
a note. Substats: at most 5 priority keys, weight = max(reco, preset) — the reco (`fetchRecoForHero`,
first build, `SubstatPrio` as 3/2/1 like "Load reco"), the preset by the number of pieces (talisman and EE
aside) rolling the key as a substat (4+ → 3, 3 → 2, 2 → 1); ordered by weight, then presence in the reco,
then piece count; other keys left out of the patch. Mains: the reco's for the weapon and accessory. Sets: the
player's choice (`setChoices`) — the plan the preset forms (`outfitSetPlan`, at the tiers the set has, `setTiersOf`: 4
pieces → its 4pc, else its 2pc; 2 or 3 pieces → its 2pc, else nothing — Swiftness has a 2pc only, Revenge a
4pc only) checked, the reco build's plans offered unchecked, a plan both share listed
once; before opening the Optimizer, the reference's line shows these boxes ("Sets to require", Cancel /
Optimize →) when there is at least one; a new reference or a changed outfit (new snapshot) closes them
(`pendingSetChoice`). The checked plans go to `setPlans` (OR, `withSetChoices`); none
checked → `setPlans: []` → one empty plan, sets open. Without
a reco (404, error, offline): the preset alone. The Optimizer receives the patch with `initialHeroUid`
(`initialPatch`) and merges it once the hero's filters are loaded — never onto the outgoing hero's; the
line above the results says "Optimizing preset #<num> <name> (rank N) — same rules applied" and its (?) the
detail (`presetOptimizeNote`, one line each): the same weapon / accessory / talisman effects required; the
number of priority substats and their source — the preset's pieces plus the named outerpedia reco build, or the
pieces alone —; the sets ("Sets: ‹plan› or ‹plan›." or "Sets open."); the notes; the pieces of better-ranked
presets left out.

**The line above the results (sevih, 18/12).** One short line, the detail in its (?) (`RuleHelp`,
`lib/optimizerHeadline.ts`): the hero alone ("Optimizing ‹hero› — your filters": their filters, the pieces'
scope, the sets), a preset ("— same rules applied" after "Optimize preset →", "— your last filters" on its kept
filters, `PRESET_KEPT_NOTE`), a team member (the violet banner: "Team ‹name› · member p of n: ‹hero› — team
rules", the (?) holding the All scope, the Talisman mains taken and the team Talisman buffs counted), a
Re-optimize presets step (the (?) after its rule).

**Priority.** `priorityOf` (`lib/heroPriority/weights.ts`, the same source as the Optimizer) reads, in order,
the priority the Optimizer keeps for the hero (`gs.solver.heroFilters`, localStorage, written at every change
and read live from App: a weight changed in the Optimizer counts at the next render), then `reforge.priority`
of the hero's most recent saved build, then nothing; a priority without any weight falls through to the next
source (`hasPriority`, the one "at least one non-zero weight" predicate). The line says "priority from saved
build" in the second case. A hero with no saved build and no priority in the Optimizer has no score. An associated hero is compared to their **best known build** (`bestKnownFor`:
their most recent saved build, re-scored with the **current** priority, else their loadout), **in real
rolls on both sides**: the saved build is recomposed from its pieces (`build.pieceUids`) as captured today
(actual rolls and enhance — never its stored `finalStats`, projected to +10R6 / +15R9 / Transistone by the
solve), with the gems it allocated on the Talisman and the EE (`gemAllocationOverride`; an allocation without
a gem keeps the socketed gems, as the solve did); if one of its pieces left the inventory (sold, dissolved),
it no longer counts and the comparison is against their loadout ("vs loadout"):
`loss = 1 − score(preset) / score(best)`, shown in % "vs saved build" / "vs loadout"; past the
threshold (15 % by default, set by the stepper at the top of the Presets screen,
`gs.solver.presetLossWarn`) the line turns orange with
"<Name> loses 23 % vs their saved build". Without a priority: "no priority set for <Name> — set one in the
Optimizer", no score. Nothing is written to the game.

**Overcap.** The sheet bounds `critRate` at 100 (`computeFinalStats`) and keeps the raw sum in
`critRateUncapped`; `pen` isn't bounded. The wasted-cap rule lives in `lib/overcap.ts` (pure, shared with
`buildAdvice`'s rule 4 and the Optimizer's crit tooltip, `critCellTitle`): `overcapOf(finalStats)` → `{ key, label, value, cap, waste }` per axis over its cap —
crit read on `critRateUncapped ?? critRate` against 102 (a buffer against crit resistance), penetration
against 100, `waste = round1(value − cap)` kept when > 0; `overcapText` writes "Crit rate 142% — 40% wasted
over the 102% cap". `presetOvercap(evalPreset, asSocketed)` (`lib/presets/evaluate.ts`) applies it to the
displayed evaluation (proposed EE gems), on the reference as on the associated heroes: one badge per axis,
orange with the line in the warning tone (the loss's) from `OVERCAP_WARN_PTS = 10` points wasted (a
constant, not a setting), amber alone below; when the overflow is larger than with the gems as socketed, the
badge's tooltip says it comes from the proposed EE gems.

### Teams tab
A tab between Presets and Worklist (`screens/teams/TeamsScreen.tsx`): one team per fight (World Boss,
Dimensional Singularity, guild raid…), to build its members **regardless of the rest of the roster**. Pure
model `lib/teams/teams.ts`: a team = a name (1 to 40 characters, trimmed), 1 to 4 heroes of the roster
(`TEAM_MAX_MEMBERS`, the in-game team size) in an **order** the user sets (⠿ drag, ▲ / ▼: `moveMember`),
never the same one twice (`addMember` refuses the duplicate and the fifth); a hero can be in several teams.
Each member holds **their own** Optimizer filters for that fight (the full `SolverFilters`), started from
blank settings (`filterDefaults(defaultReforgeMode, defaultRerollPotential)`), never read from nor written to
`gs.solver.heroFilters`, and their **retained build** (`TeamBuild`: the uids of the result's 8 slots, EE
included, the gem allocation, the mode, the CP and the date). Stored under `gs.teams` (`lib/storage/teams.ts`,
localStorage, backed up, merged by `id` on import; tolerant read, filters serialized like `heroFilters.ts`).

**Piece rule.** A member may take **the whole inventory** — pieces worn by a hero outside the team, held by an
in-game preset or reserved by the Worklist included — but the pieces excluded by hand (`excludedPieces`) and
those of the builds retained by the members **placed before them**: `memberExclusion(team, hero,
excludedPieces)` = `excludedPieces` ∪ the pieces of members 1..N-1's builds (never of the next ones). The
hero ranks (`gs.priority.*`) play no part. The **gems** follow the same rule, widened to every other member:
the gems socketed in a piece of a build retained by **another** member, placed before or after (a member's
retained build is theirs), leave their gem pool, whoever wears the piece, the member included
(`reservedGemPieces(team, hero)` → `buildGemPool`'s `GemPoolOptions.reservedPieceUids`); those on the
Talisman or EE of any other hero, outside the team, stay in (scope `all`). The **Talisman's main stat**
applies to the whole team and doesn't stack: a member's Talisman pool leaves out those whose main stat is the
one of the Talisman retained by a member **placed before them** (`reservedTalismanMains(team, hero, pieces)`,
on the Optimizer's main-stat key, `mainStatKeysOf`: ATK and ATK% are two keys there, but the game's Talismans
only roll ATK%); member 1 chooses freely, a Talisman gone from the inventory reserves nothing, and nothing is
written to the member's `mainExcludes`. In return, a member's sheet **counts** the main stat of the Talismans
retained by the **other** members, before as after (`teamTalismanBuffs(team, hero, pieces)`, the main stat's
value read on the piece, so at its enhance level): a `BT_STAT_PREMIUM` buff with `TargetType: MY_TEAM` that
doesn't stack (one `PriorityGroup` per main stat, `CBuff` keeps the highest `PriorityLevel`, which rises with
the value), so per stat the strongest of the team, the member's own Talisman included (`teamBuffTopUp`:
max(team, their own), in CalcFinalStat's buff buckets). It is a fixed input of the solve
(`SolveRequest.teamTalismanBuffs`): it moves their stats, bounds and Score, not their pool nor their **CP**
(the game's `CalcBattlePower` reads the hero's own sheet, without the other members' buffs: the engine
recomposes the combo without them for the CP, so SOLVE CP ignores them). A build is **stale** (`buildStaleness`) when one of its pieces left
the inventory, when a member placed before (after a reorder or a new build) retained one of its pieces, or
when its Talisman has the main stat of the Talisman of a member placed before ("same talisman main stat as
‹hero› (member n)", the Talisman ringed in amber): it stays shown, marked "Stale" with its reason, and doesn't
go to "+ Worklist".

**The Optimizer in team context.** A member's "Optimize →" opens the Optimizer on that hero (App:
`builderTeam` → `teamContextOf`, which recomputes the exclusion at every change of the teams): a "Team:
‹name› · ‹hero› (2/4)" banner and "← Back to Teams"; the filters loaded are the member's and every change is
written there (`onTeamFiltersChange`; `BuilderScreen`'s filter source goes from `hero:<uid>` to
`team:<id>:<uid>`); the solve and the estimate go through `teamSolveScope` (`lib/teams/teamContext.ts`):
`equippedScope` forced to `all`, `excludedPieceUids` = the member's exclusion, `gemReservedPieceUids` = the
pieces whose gems the solve's gem pool leaves out (`reservedGemPieces`), `reservedTalismanMains` = the
earlier members' Talisman main stats (`precomputeContext`'s `allow` drops them from the Talisman pool and
counts them with the excluded mains of `poolSizes`), no `presetHolds`, no `worklistClaims`, no hero rank, no
target preset, and the solve alone gets `teamTalismanBuffs` (the main stats of the other members'
Talismans; the estimate doesn't need them). The banner names the reserved main stats when there are some
("Talisman main stat taken by ‹hero›: ATK%") and the team buffs counted ("Team talismans: ATK% +15%
(‹hero›)", `talismanBuffsNotice`); the results' stats and the Current column (`computeFinalStatsInTeam`)
include them, the CP doesn't. The "Equipped items" control is greyed out on All with the reason. "Use for team" (next to "+ Worklist", and in a row's right-click menu) retains the result for the
member and goes back to the Teams tab. Switching heroes in the Optimizer leaves the context (`onLeaveTeam`),
as does opening it from another screen (the other tabs' "Optimize →"); merely switching tabs keeps it (the
Optimizer stays mounted, its results too).

**+ Worklist.** `teamWorklistFor` (`lib/teams/teamWorklist.ts`) makes one entry per member with a build that
isn't stale, as the Optimizer's "+ Worklist" does (`diffBuildVsLoadout` + `worklistChangesFor`, gems
included), and leaves out — naming them on the card — the stale ones, the members without a build, those
already wearing theirs and those gone from the roster. The entries go through `upsertWorklistEntries` (each
replaces its hero's, the team on top of the list, member 1 first) with one toast: "Added to worklist —
‹team› (n heroes, m replaced)". Nothing is written to the game.

**Build team.** The card's button rebuilds **every** member at once, in team order (`runTeamBuild`,
`lib/teams/buildTeam.ts`, pure, the solve injected): member 1, then 2, 3, 4, each with **their own** filters
and **their own** mode (the one of their retained build, Score without one), under the piece rule above
applied to the pass's copy of the team — member N's exclusion thus counts the builds this very pass just
retained for 1..N-1, and their gem pool leaves out the gems of the builds the other members hold at that
point (those the pass just retained before them, the previous builds of those after), and their Talisman
pool the main stats of the Talismans the pass just retained for 1..N-1; their sheet counts the main stats of
the Talismans the other members hold at that point (those the pass just retained for 1..N-1, the current
retained ones of N+1..4). No second pass: a member doesn't see the Talisman a member after them gets later
in the same pass (only their previous one), which only changes their Score ranking and bounds, never their
retained CP. The best result (the first in the mode's sort order) becomes the retained build. SOLVE's
rule applies as in the Optimizer (`solveDecision`): in Score without a priority, the weights of the hero's
reco become their priority (written to the member's filters), and without reco weights the member is solved
by CP for this pass (their retained build then carries the CP mode). A member without a result goes back to
"no build" (their previous build is dropped) and their line gives the solver's reason (`emptySolveReason`,
`lib/solver/emptyReason.ts`, the same as the Optimizer's empty table: a slot emptied by the filters, broken
sets, else the bands); they take nothing, the next members' exclusion doesn't change. During the pass, the
line of the member being solved says "Solving…" and "Cancel" replaces the button: it stops **after** the
solve in progress (what was retained stays, the members not reached keep their previous build, marked stale
if it is). At the end, a toast (`teamBuildNotice`): "‹team› built — n/4 members", then the members without a
build, those solved by CP and those a Cancel left as they were. One pass at a time in the app, and none while
the Optimizer solves (`BuilderScreen` tells App through `onSolvingChange`): the button is then greyed out,
the reason on hover (`buildTeamBlockedReason`). The pass lives in App (`screens/teams/useTeamBuild.ts`), it
goes on when another tab is opened. The solves go through the same `SolverOrchestrator` as the Optimizer
(`lib/teams/teamSolver.ts`, loaded with the first pass), with the same request (`solveArgsOf`,
`lib/solver/solveArgs.ts`, shared with `useSolverSession`), the same worker count (`resolveWorkerCount`) and
the same `topN` / `topK`; one instance per pass, created at its start and released at its end (the
Optimizer's belongs to its screen).

---

## 5. Gems — greedy sub-solver

**Level 6 only** (Settings › Solver, "Level 6 gems only", on by default): a lower gem is never proposed; those already on the build's Talisman or the hero's EE may stay there, on that piece, when no better level 6 gem is left (`lowGemsOn`, `ctx.keptGems`).

**Pool**: the gems free in the bag (`Inventory.looseGems`), plus the multiset of the non-null `gemSlots[]` of the **eligible** Talismans + EE in the inventory (gems are swappable in-game). Eligibility (`buildGemPool`) mirrors the piece-pool rule: the current hero's gear is always in; gear equipped on another hero is gated by `equippedScope` (`none`/`lower`/`all`); gear on an excluded hero is never counted. Aimed at a preset, the scope is `all` and the gems the better-ranked presets hold are taken off, one id per copy (`presetGemHolds.ts`): their Talisman's and their heroes' EE ones, as kept by the app (`gs.presets.gems`), else as socketed. Without this gate, the solver would propose gems that require unequipping the Talisman/EE of an out-of-scope hero.

**Scoring**: for each gem, `score = priority × (value / ROLL_NORMS)`. Normalized to allow cross-stat comparison. Sorted desc. **In SOLVE CP without a user priority**, the "priority" passed is not empty but the **CP weights** (`cpStatWeights`: ΔCP of a ROLL_NORM-sized bump of each stat, evaluated at the current build). Otherwise (raw `value/norm` ranking), the allocator preferred dmg-reduce/flat gems (big magnitude, ~0 CP) over atk/crit/pen gems → a CP solve could return **less** CP than the equipped build. A stat already at its CP cap (e.g. CRC ~100%) gets a ~0 weight. These weights are linear (one bump per stat, ATK% weighed on a flat ATK bump): they order the pool, but the SOLVE CP allocation itself goes by marginal CP (below).

**Allocation (default, fast path)**: greedy, K = `talismanSlots + eeSlots` (4 or 5 depending on `enhanceLevel`). We take the K first gems with `score > 0`, then, if slots are left, the **filler gems**. A single allocator, `allocateGems`, returns the displayed split **and** the composed delta. Pre-computed **once per talismanSlots variant** (4 or 5) in `prepareContext` — no re-computation in the hot loop.

**SOLVE CP without a priority — by marginal CP** (`allocateGemsByCp`): CP is not linear in the stats (ATK compounds, CHC caps at 100%), so the CP-weight order got it wrong (five DMG-reduce gems, 34,643 CP, vs 3 ATK% + 2 DMG-reduce, 35,044, on Ame). The gems are placed one at a time: each slot takes the gem that raises most the CP of the **equipped build** (the reference composition of `cpStatWeights`) with the gems already placed — re-weighed after each gem, crit cap included. Candidates: those of `pickOrder` (no negative priority, no filler under a `max`); copies of one id are weighed once per step; a tie keeps the `pickOrder` one. A gem that adds no CP is placed only once the useful gems are exhausted, in `pickOrder`. Cost: (slots × distinct ids) composes, once per variant per solve — not per combo. An explicit priority in SOLVE CP keeps the priority allocation.

**Filling by the hero's useful stat**: with a partial priority (e.g. `{ critDmg: 3 }`), the gems of a stat without priority score `0`; they're no longer dropped but fill the free slots — a socketed gem takes nothing off the sheet, an empty slot does. Only gems scoring **exactly 0** fill (a negatively-prioritized stat is never socketed, nor a stat carrying a `max` in `statFilters`: it would push the build out of its band). Order: the relative `dmg` gain the gem brings (`gemDmgGains`, the `computeCheapRatings` model with `dmgStat` / `dmgSec` / `noCrit` — the one behind the "DMG per 1 %" panel), **weighed once per solve on the equipped build**; at zero gain (stat outside the model, CHC at the cap, CHC/CHD for a `noCrit` hero), by raw magnitude `value / ROLL_NORMS`. Carried by `ScoredGem.fill`, set by `scoreGemPool` and read by all four allocators (`pickOrder`: the priority gems in their order, then the fillers) — the displayed split and the composed delta can't diverge. Unchanged: SOLVE Score with no priority at all (`null` fallback below) and the build score (`computeScore` only reads the priority); in SOLVE CP without a priority, the gems with a zero CP weight fill by the same rule.

**Cap-reaching CHC (slow path, per combo)**: when the user prioritizes `critRate` **and** the pool has crit gems (`wantCritCap`), the allocation is **staged** (`allocateGemsReachingCap`):
1. **Stage 1** — spend crit gems to **reach** the 100% CHC cap (as a priority, even if atk scores higher), overshoot ≤ one 3% gem.
2. **Stage 2** — fill the rest **by priority, then by filler** (skipping any crit gem once the cap is reached, now wasted — a filler crit gem follows the same skip).

The combo's pre-gem CHC is `critRateUncapped − defaultCrcGem` (crit rate is purely additive; the unbounded sum, the sheet's CHC being bounded at 100), read on the combo's buckets filled with the default gems (`critRateUncappedOf`, the sheet's own expression) without composing the sheet. The sheet is then composed once, with the cap-aware delta when it differs from the default greedy (`gemDeltaEquals`), else with the default already in place — with a `critRate` priority nearly every combo used to be composed twice (100 %, 99.9 %, 94.7 % measured over 2.65 M combos). The case without a `critRate` priority (e.g. SOLVE CP fallback, or filler crit gems) keeps the old anti-overshoot (`allocateGemsCapped`, triggered only if `fs.critRateUncapped > 102`). In SOLVE CP without a priority, the default allocation is the marginal-CP one (`allocateGemsByCp`) while `allocateGemsCapped` walks the linear CP-weight order: the reallocation could lose CP (Astei, up to 14,324 on one build, 162 builds of the top 1,000 below their CP with the default gems). So the CP of both compositions is compared and the higher one kept (a tie keeps the default); that CP then serves as the heap key without being recomputed.

**Stat filter minimums (slow path, per combo)**: a filter is a hard constraint, a priority an order of preference — so the gems serve the `min` bounds of `statFilters` **before** the priority. The default (or cap-aware) allocation only looks at the priority: with `atk ≥ 12,000` and a priority elsewhere, the hero's socketed ATK gems gave way and every combo fell under the bound. Only when `passesSpecs` fails, a `min` bound is missed and a gem delta was applied (`serveMinFilters` in `solveChunk`): shortfall per stat measured on the sheet **without gems** (`min − fs[key]` composed with an empty `gemOverride`, rounded up to 10 on ATK / DEF / HP, 0.1 on the percent stats, 1 elsewhere), for every `min` bound that sheet misses — the served allocation starts from zero gem, a shortfall measured with the applied gems forgot the ones of the same stat it takes off (one ATK gem in the default allocation, a bound needing four: three placed, bound missed); the gemless sheet is composed only when the applied delta touches a `min` bound's axis, else it is `fs` —, the largest in proportion of its bound first; `allocateGemsServingMins` places each missed stat's gems (the whole pool, even score 0 or negative, largest gain first) until the shortfall is covered — gain estimated by `rollGainOnSheet` (`composeMultStat` with the gem alone minus without it on ATK / DEF / HP / EFF / RES, the value elsewhere) — then the rest by the usual rule (CHC cap if `wantCritCap`, else `pickOrder` without overshooting the cap); recompose if the allocation differs, retest. On failure (or an unchanged allocation): retest with the **socketed** gems (compose without `gemOverride`); if that passes, the build is kept with an empty allocation ("keep the piece's gems", as without a priority), else dropped. SOLVE CP without a priority keeps its CP allocation and only gets that fallback. Memo as a trie of integer keys (`(talismanSlots, preGemCrc)` then `spec index × 2^21 + rounded shortfall` per bound missed on the gemless sheet): one allocation per distinct value, not per combo; combos that pass first time pay nothing.

**Minimums out of reach**: at each boots node, then at each accessory, one sheet is composed with the most every bucket can still get below it (accessory, Talisman, team buffs, and the best gems of each stat in every slot, `outOfReach`). When it misses a `min` bound, no combo below can meet it, whatever its gems: they are counted without being composed. The builds are the same; a solve whose minimums nothing meets no longer tries gems on every combo.

**Pre-aggregation**: the gem contribution is converted into `{flat: {atk: 5, ...}, pct: {atkPct: 24, ...}}`, returned by the allocator along with the split (`GemAllocation`). The compose just adds these deltas to the buckets after the piece aggregation. Avoids `resolveStat` × 10 gems × N combos.

**`null` fallback**: in **SOLVE Score without a priority**, the priority is empty
(no gem has a `score > 0`) → the delta is `null` → no `gemOverride` → the compose
uses the **gems currently socketed on the Talisman + EE** (via `piece.subs`).
This is intentional: without user intent, we respect the player's state.
(SOLVE CP no longer falls into this: it allocates by marginal CP, above.)

---

## 6. Top-% heuristic — why it's there

A typical inventory: 150 pieces per slot × 7 slots = `150^7 ≈ 10^15` permutations. Inaccessible.

The Top% slider drives an **absolute combo budget** (phase 3): `budget = 8M × topPct/30`,
water-filled per slot (`allocateComboBudget`) so that `∏ keep ≤ budget`:
- 100% → exhaustive (short-circuit, no prune)
- 60% (default) → ~16M combos
- 30% → 8M combos (~1-2 s; the former default, the normalization reference)
- 10% → ~2.7M
- 5% → ~1.3M (very fast, but may skip the optimal build)

The panel hint says so explicitly: *"Top % scales an absolute combo budget (100 = exhaustive) […] Heuristic — too low a Top % drops optimal builds"*. It's a pure recall vs speed trade-off. **Caution**: a *per-slot percentage* Top% would not bound the **product** — on a real account, 30%/slot still leaves ~`10^10` combos (measured: 1.25G post-30%-prune, still >100 s). That's why the budget bounds `∏` directly, **whatever the mode** → a ~1-2 s solve on any account.

With empty `priority`, the budget still bites: in **SOLVE Score** the ranking
falls back to raw roll magnitude (`magnitudeScoreOf`, phase 3c) — results are
arbitrary without an objective, but the solve doesn't hang. In **SOLVE CP**, the
CP-weighted auto-prune (phase 3b) makes "max CP" playable with nothing tuned.

---

## 7. Key optimizations (and why)

1. **Pure engine, no React** (`engine.ts`, `gems.ts`, `ratings.ts`, `cp.ts`) — importable from any worker or test, no DOM or Suspense to drag around.

2. **Worker pool = `hardwareConcurrency − 1`** (`resolveWorkerCount`, override
   `gs.solver.workerCount` brought to [1, min(cores, 64)] by `clampWorkerCount`, the same
   rule as the Settings input) — one core left to the UI, the rest to
   the search. The old fixed cap of 8 left many-core machines
   under-employed (8 workers / 32 threads = 25% CPU); the postMessage clone
   of inventory/game per worker is a *fixed* cost per solve, amortized over a solve
   of several seconds — so scaling with the machine is the right default. The
   `solver` debug log (`pool`) shows the resolved count + `hardwareConcurrency`.

3. **Embarrassingly parallel partition** — the flattened **weapon × helmet**
   index (~110 units at Top % 60) is spread over the workers, unit `u` to chunk
   `u % W` (strided: the costly units spread out); one level deeper (× armor,
   × gloves, × boots) while it has fewer than 4 units per worker
   (`partitionDepthOf`, ⌈U/W⌉ vs ⌊U/W⌋ within 25 %). Each unit is a disjoint
   subtree walked by one worker only: nothing is redone below the partition level
   (running buckets, set bonuses per boots node), and the counters
   (`permutations`, `searched`, `brokenSetsRejected`) sum to the mono-chunk ones.
   The former split of the largest pool capped the useful workers at its size
   (10 to 12 pieces at Top % 60: never more than 12 workers, ~25 % extra wall time
   on 16 threads, ×2.6 on 32) and, on the talisman axis, made every worker re-walk
   the whole weapon..accessory tree. No inter-worker communication, final merge
   O(W × K). The number of workers actually used is capped to the units of the
   deepest partition (`chunkCount = clamp(1, W, maxPartitionChunks)`, weapon × … ×
   boots). Union-of-chunks == mono-chunk equivalence tests in `solveChunk.test.ts`
   and `solveChunkFastPath.test.ts` (2 to 64 chunks, builds and counters).

4. **Hoisted `pieces` array + mutated in place** — avoids 10M+ allocations in
   the inner loop. Safe because the compose keeps no reference to it.

4b. **Typed buckets, running per depth** — a `Float64Array` at fixed per-stat
    indices (`BucketArray`), one per depth: a node clones its parent's (`.set`)
    and adds its piece, resolved once per chunk into index / value pairs
    (`BucketAdds`). The accessory node thus adds one piece instead of re-summing
    six, and `computeSetBonuses` moves up to the boots node; the talisman loop
    clones the accessory bucket and only adds talisman + EE + gems + sets. No more
    four-object spread clone, shape changes of the talisman's objects, `?? 0` on
    an absent key, nor per-combo `setBonusStatKey` / `PERCENT_STATS.has`. On a
    single-thread bench (9 to 18 M combos), the four G133 changes together divide
    the time by 3.9 to 5.4. **Bit-identical** to the full re-sum: the same additions
    in the same order (the `forEachPieceAdd` / `forEachGemOverrideAdd` /
    `forEachSetBonusAdd` visitors are shared with the record path), validated by
    `solveChunkFastPath.test.ts` + the existing equivalence tests + the end-to-end
    0-diff test.

5. **Pre-aggregated gem delta** — the gem contribution is computed only **once
   per talismanSlots variant** instead of N combos × 10 gems × resolveStat.
   Massive gain on the hot path.

6. **Mid-tree set pruning** — `req-4pc Sharp` with 1 Sharp helmet: we prune
   without descending into armor × gloves × boots. Huge on set-restricted
   searches.

7. **Lazy CP in SOLVE** — CP is ~20× more expensive than a cheap rating. Computed
   only for the final top-N (~1000 vs millions). In **SOLVE CP** (CP is the sort key,
   computed per combo), two mitigations: (a) a **prepared CP evaluator**
   (`makeCpEvaluator`) — constant bonuses captured once, no per-combo `CpArgs`
   allocation nor constant re-derivation (bit-identical); (b) **deferred cheap ratings**
   to finalize (top-N) when no rating-band filter other than Score is set (a Score band
   doesn't count — it derives from `FinalStats`) — the heap sorts by CP, so the 8
   ratings products only feed the display.

8. **Responsive cancel via MessageChannel** — `solveChunk` is async, yields at each
   tick (~4096 combos) via a `MessageChannel.postMessage` round-trip (<1ms vs 4ms
   for `setTimeout(0)` throttled in workers). A mid-solve cancel propagates
   in ≤ tickEvery × t_combo ≈ 20-50ms.

9. **Compiled `FilterSpec[]`** — `Object.keys` + `for...in` replaced by a flat
   array iterated by index. Minor but accumulated over millions of combos.

10. **Hoisted set bonuses** — `computeSetBonuses` (Map rebuild + lookups) is computed
    1× per boots node, on the four armor pieces, and resolved into `BucketAdds`
    (`setBonusBucketAdds`), not recomputed per accessory nor per talisman. Bit-identical
    (only armor pieces carry an `armorSetId`, same piece order).

11. **Top-K min-heap** — `O(N log K)` instead of `O(N log N)` if we sorted
    the whole set. K=1000 → log K ≈ 10.

12. **`init` send-once** — `game` + inventory (constant, heavy graphs) are
    sent to each worker **once** (`init` message, cached worker-side) instead
    of being re-cloned on each fan-out. Re-broadcast only when the ref changes (re-capture).
    The solve only sends the lightened payload (`SolveRequestMsg` = `SolveRequest`
    minus game/inventory) + the pool precompute. The worker re-merges the cached
    constants → full `SolveRequest`, so **the engine is unchanged**. Essential for
    worker-count scaling (§7.2): without it, N clones of `game` per solve would dominate.

---

## 8. Known limitations

(nothing blocking today — see the backlog.)
- **Equip / Unequip to the game**: absent — they require a non-existent game API
  (the capture pipeline is read-only for now).
- **Hot-path perf**: set bonuses are computed per boots node (§7.10), the buckets
  are typed and running per depth (bit-identical, §7.4b), the sheet is composed once
  per combo (additive CHC read on the buckets, § Gems), the weapon × helmet partition
  keeps every worker busy (§7.3), and the results table is virtualized
  (`@tanstack/react-virtual`). What remains is structural: cutting the **number** of
  combos that reach compose/CP (pool pre-filter, CP upper-bound).
- **Worker init = W × game/inventory**: `game` + inventory are structured-cloned
  to each worker **only once** (`init` message, cached worker-side;
  re-broadcast only on a re-capture). Each solve only sends the lightened payload
  (filters + pool precompute), not the big constant graphs — which makes
  scaling to many workers viable (otherwise N clones of `game` per solve would dominate
  the fan-out). The initial W× copy remains: for huge inventories (>50 MB), the next
  step is SharedArrayBuffer (needs COOP/COEP + binary flatten of the data).

---

## 9. File map

```
apps/renderer/src/
├── workers/
│   └── solver.worker.ts          ← thin adapter IPC ↔ engine
├── lib/
│   ├── settings.ts                ← settings registry (key, default, bounds, label, help): Settings, App and the non-React readers
│   ├── statRegistry.ts            ← the one stat vocabulary (engine names): ROLL_NORMS, STAT_NORMS, STAT_TO_PRIORITY, LEGACY_STAT_KEY_RENAME
│   ├── composeBuild.ts            ← computeFinalStats(+FromPrefix) + aggregate(Gear/Prefix)Buckets (+ GemOverride) + BucketArray (the solver's typed buckets)
│   ├── overcap.ts                 ← overcapOf + overcapText (wasted CRC 102 / PEN 100 caps, Heroes and Presets)
│   ├── deltaCp.ts                 ← deltaCpLabel: the selected build's "ΔCP … vs equipped (build at +10R6)"
│   ├── buildDiff.ts               ← diffBuildVsLoadout: changed slots, read by N slots change, Apply to snapshot, + Worklist; changedSlotCount (same rule) for Swaps
│   ├── heroPriority/
│   │   └── weights.ts              ← hasPriority + effectivePriority + priorityOf: a hero's priority, one source (Optimizer, Presets, solver)
│   ├── heroes/
│   │   ├── heroName.ts             ← a hero's display name + search (nickname, base name, id, "fusion")
│   │   └── heroListOrder.ts        ← the one hero-list order (rank, CP when asked, capture): HeroPicker, Heroes
│   ├── gear/
│   │   └── overviewStats.ts        ← Gear › Overview statistics (quality, breakdown, classes, CLASSES)
│   ├── reco/
│   │   ├── fetchReco.ts            ← fetchRecoForHero (/api/reco)
│   │   ├── translateReco.ts        ← reco → filter patch (Load reco)
│   │   └── recoPriority.ts         ← recoPriorityOf: the priority alone, set by Solve with no weights
│   ├── presets/
│   │   ├── presetRows.ts           ← in-game presets: pieces, wearers (presetSignature), missing / shared pieces, class, filter / sort
│   │   ├── presetHolds.ts          ← preset ranks → held pieces (solver, "from preset ‹name›")
│   │   ├── evaluate.ts             ← evaluatePresetFor + bestKnownFor + presetLoss + heroBases + presetOvercap (Presets tab)
│   │   ├── eeGems.ts               ← bestEeGemsFor: per-hero EE gems, the preset's pieces fixed
│   │   ├── presetWorklist.ts       ← presetWorklistFor: the Worklist entry of a preset's hero
│   │   └── optimize.ts             ← presetOptimizePatch + presetOptimizeNote: "Optimize preset →" (required effects, priority substats, sets to choose)
│   ├── teams/
│   │   ├── teams.ts                ← the teams model: ordered members (1 to 4), filters and retained build per member, memberExclusion, reservedGemPieces, reservedTalismanMains, teamTalismanBuffs, buildStaleness, teamWorklistPlan
│   │   ├── teamContext.ts          ← teamContextOf + teamSolveScope: the Optimizer in team context (scope all, the member's exclusion, the other members' Talisman buffs)
│   │   ├── buildTeam.ts            ← runTeamBuild + teamBuildNotice + buildTeamBlockedReason: "Build team", each member in order
│   │   ├── teamSolver.ts           ← createTeamSolver: a pass's solves on the SolverOrchestrator (the team's rule)
│   │   └── teamWorklist.ts         ← teamWorklistFor + upsertWorklistEntries + teamWorklistNotice: a team's "+ Worklist"
│   ├── storage/
│   │   ├── keys.ts                 ← registry of the gs.* keys (store, backup, merge on import): Backup's Export / Import
│   │   ├── savedBuilds.ts          ← per-hero build bookmarks (localStorage)
│   │   ├── presetHeroes.ts         ← reference + associated heroes per preset (localStorage)
│   │   ├── presetPriority.ts       ← preset ranks (localStorage)
│   │   ├── rankDefaults.ts         ← default preset ranks, set by App on every import
│   │   ├── localPresets.ts         ← local presets (localStorage)
│   │   ├── heroFilters.ts          ← per-hero kept filters (localStorage, written on every change)
│   │   ├── teams.ts                ← the teams (gs.teams, localStorage)
│   │   └── filterPresets.ts        ← per-hero filter sets (localStorage)
│   └── solver/
│       ├── types.ts                ← SolveRequest / SolveBuild / WorkerOutput / SolveFilters
│       ├── builderFilters.ts       ← SolverFilters + the Optimizer reducer (21 actions) + INITIAL_FILTERS + filterDefaults + buildSolveFilters
│       ├── reforge.ts              ← REFORGE_MODES (labels, tooltips) + the useReforged → reforgeMode migration
│       ├── reroll.ts               ← Transistone potential (rerollPotential)
│       ├── orchestrator.ts         ← Web Worker pool, fan-out/fan-in, top-N merge
│       ├── solveArgs.ts            ← solveArgsOf + estimateArgsOf: one hero's request (Optimizer and Build team)
│       ├── emptyReason.ts          ← deadSlotsReason + emptySolveReason: why a solve came back without a build
│       ├── engine.ts               ← prepareContext + solveChunk + finalizeBuilds + TopKHeap + keepTopUnion + pruneDominatedForCp + simulateReforges
│       ├── gems.ts                 ← buildGemPool + scoreGemPool + allocateGems + allocateGemsByCp
│       ├── ratings.ts              ← computeCheapRatings + computeScore
│       └── cp.ts                   ← calcBattlePower (reverse-engineered)
├── design/
│   ├── Shell.tsx                   ← header: tabs, capture pill, action button, Reload, update badge, Settings
│   ├── GearCard.tsx                ← the one piece card (Gear, Heroes, Presets, Optimizer results, compact or not)
│   ├── HeroPicker.tsx              ← the one hero picker, single (Optimizer, Reference, Teams' + Add hero with the members greyed out) or multi (Don't take from…, Associated)
│   └── settings/                   ← SettingsModal + the six panes (SteamSetupPane, DataPane + UpdateCard, SolverPane, DisplayPane, BackupPane, AdvancedPane + LogsPane)
└── screens/
    ├── BuildsScreen.tsx            ← Heroes tab: equipped/composed roster, rank, notes, computeAdvice, Optimize →
    ├── FirstCapture.tsx            ← first-install empty state (Heroes and Gear)
    ├── builder/                    ← Optimizer tab
    │   ├── BuilderScreen.tsx       ← useReducer(SolverFilters) + layout + hero switch + builds/presets/reco + selected build
    │   ├── useSolverSession.ts     ← orchestrator wiring: solve/cancel, pre-solve estimate, progress, results
    │   ├── BuilderToolbar.tsx      ← row 1 (hero, Score | CP, Solve / Cancel, Filter, the seven filter popovers on the right (Chaos last), on one line) + row 2 (Options, Reforge, toggles, reset filters)
    │   ├── PriorityBanner.tsx      ← the "No priority set" / "Priority from outerpedia reco" banner
    │   ├── SubstatPriorityPanel.tsx · SetsPanel.tsx · UniqueGearPanel.tsx (uniqueGear.ts) · PassivesPanel.tsx
    │   ├── StatFiltersPanel.tsx · RatingFiltersPanel.tsx · OptionsPanel.tsx   ← the ten popovers
    │   ├── ResultsTable.tsx        ← virtualized table, sort, heatmap, columns menu, height, threshold, pin and Use for team menu
    │   ├── ComparePanel.tsx        ← Compare panel: pinned build vs selected or loadout (lib/solver/compareBuilds.ts)
    │   ├── StatsPanel.tsx · BuildEffectsPanel.tsx · SubValuePanel.tsx · DmgPer1PctPanel.tsx · RightSidebar.tsx   ← right column (folds: sidePanels.ts)
    │   ├── EquipBuildButton.tsx    ← Apply to snapshot (confirmation, greyed-out reason)
    │   ├── BottomGearBand.tsx · FilterFooter.tsx   ← the selected build's cards, pinned footer
    │   ├── PieceDeltaTooltip.tsx   ← "why this piece?" on a card's hover (lib/solver/pieceDelta.ts)
    │   └── catalogs.ts · statColumns.ts ← catalogs from the inventory, stats/ratings tables
    ├── presets/PresetsScreen.tsx   ← Presets tab: per-preset cards (game order, class or rank filter / sort), game grid, reference, associated, EE gems, loss, overcap, local presets, + Worklist, Optimize → / Optimize preset →
    ├── teams/TeamsScreen.tsx       ← Teams tab: one card per team, ordered members (⠿, ▲ / ▼), retained build (tiles, CP, Stale), Optimize →, + Add hero, + Worklist, Build team / Cancel
    ├── teams/useTeamBuild.ts       ← the "Build team" pass held by App (one at a time, reasons of the members without a build, toast)
    ├── WorklistScreen.tsx          ← Worklist tab: per-hero cards, reservations, Apply to snapshot / Apply all, Remove
    ├── gear/                       ← Gear tab (formerly the Inventory and Home tabs): GearScreen.tsx (Overview / Pieces / Scrap sub-tabs), OverviewView.tsx + overview/
    └── inventory/                  ← the grid of Gear › Pieces and › Scrap: InventoryScreen, FilterModal, ScrapCard, ItemDetail, VirtualGearGrid
```

Bonus:
- `data/stat-locks.json`: stat-regression snapshots to validate the compose
  formula (cf. `project-gear-solver-stat-locks` memory).

---

## 10. How to test end-to-end

1. Launch the app (`npm run dev`).
2. Optimizer tab → choose an equipped hero.
3. Click **SOLVE** with no filter/priority → the table should fill, P/S increment.
4. Click a row → the bottom band shows the 8 pieces.
5. Set CHC min = 90 (Stat filters popover) then re-SOLVE → all returned builds satisfy the bound.
6. Enable `Sharp 4pc required` → the builds' helmet/armor/gloves/boots are all Sharp.
7. **Regression comparison**: SOLVE with empty priority + Top 100% + Keep current + **Reforge Off**
   (the default +10R6 projects to +10 → would not match the card) → the top-1 must have the same
   `FinalStats` as the card of the same hero in the Heroes tab (modulo gem reallocation, which in
   empty-priority mode falls back on the current gems, so ✓ strict equivalence is expected).
8. SOLVE CP → the top-1 must have the highest CP displayed. Compare against a separate brute-force solve on a small slice.
