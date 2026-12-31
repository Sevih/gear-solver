/**
 * Cheap build ratings — pure products of `FinalStats`, no extra inputs.
 * Hot path for the solver: ~5–10ns each so we can call them on every
 * surviving combo without measurably moving the per-combo cost.
 *
 * The 8 ratings + Score are surfaced in the Builder's results table and as
 * filter axes in the Rating filters panel. CP lives in `./cp.ts` because
 * it needs hero skills + EE/Talisman piece metadata, so it's much heavier.
 *
 * **Damage formulas** follow `docs/damage-calc/binary-formulas-1.4.9.md`
 * (`CFormula.<CalcDamage>g__CalcDamage|17_0`) reduced to a build-trait
 * scoring context:
 *
 *   E[damage per hit] ∝ Stat × E[DR]/1000 × penMult × skillFactor
 *   E[DR]   = 1000 + pCrit × (CHD×10 − 1000) + DMGBoost − DMGReduce  (clamped ≥ 300)
 *   penMult = (TARGET_DEF + 1000) / (TARGET_DEF × (1 − PEN/100) + 1000)
 *   skillFactor = the hero's best-skill total factor (‰/1000, `bestSkill` in
 *                 characters.json; 1 = a 100 % skill) — the per-hit `dmg`/`mcd`.
 *   turnFactor  = the hero's average factor per turn over its cooldown
 *                 rotation (‰/1000, `rotation` in characters.json) — the
 *                 per-turn `dmgs`/`mcds`. Both constant per hero: they never
 *                 move ranking.
 *
 * The previous formula `ATK × CHC × CHD` had no physical meaning — it
 * implicitly assumed non-crits did zero damage, ranking a CHD=300 / CHC=0
 * build as "dmg = 0" instead of `ATK × 1.0`. PEN was ignored entirely.
 */
import { selfBuffRate, type Launch } from "../launchBonus.js";
import type { FinalStats } from "../composeBuild.js";
import type { DmgRate } from "../dmgRate.js";
import type { DamageTarget } from "./target.js";
import { ROLL_NORMS, SCORE_CAP_100, STAT_NORMS, STAT_TO_PRIORITY } from "../statRegistry.js";

export interface CheapRatings {
  /** HP × SPD — bulky-and-fast composite (proxy, not a damage formula). */
  hps: number;
  /** Effective HP — `HP × (1 + DEF/1000)`. Matches the in-game defense
   *  mitigation `1000/(DEF+1000)` exactly (defender side, no penetration). */
  ehp: number;
  /** EHP × SPD — tanky-and-fast composite. */
  ehps: number;
  /** Expected damage of the hero's STRONGEST skill hit (S1/S2/S3 at max
   *  level — `skillFactor`) vs a `TARGET_DEF` enemy. Includes crit weighting (pCrit × CHD term), `dmgUp − dmgRed`, and the
   *  penetration multiplier against TARGET_DEF=2000. */
  dmg: number;
  /** DPS — Dmg × SPD, at the rotation's average factor per turn
   *  (`turnFactor`) instead of the best hit. */
  dmgs: number;
  /** Max crit damage — assumes 100% CHC. Useful for setups with raid buffs
   *  that push CHC to 100% (the typical "crit cap" comparison). */
  mcd: number;
  /** Max DPS — Mcd × SPD, at the rotation's factor per turn (`turnFactor`). */
  mcds: number;
  /** Expected damage per HP-scaling hit (Aer's S3, Caren's heal-as-damage,
   *  etc.) vs a `TARGET_DEF` enemy. Same crit/PEN math as `dmg`, just HP
   *  instead of ATK — and NO skill factor (fixed 100 %-factor reference). */
  dmgh: number;
}

/** Reference enemy DEF the offensive ratings (`dmg`, `dmgs`, `mcd`, `mcds`,
 *  `dmgh`) score against. PvE midgame bosses sit in the 1500-3000 range;
 *  2000 is a pragmatic middle that makes the PEN multiplier behave
 *  intuitively (PEN 50% → ×1.5, PEN 100% → ×3.0).
 *
 *  Constant rather than configurable for now — change it in one place if
 *  ranking against very tanky / very squishy targets becomes a real need.
 *  Note that this only shifts the relative weight of PEN vs other stats;
 *  builds with no PEN see the same ranking across any TARGET_DEF. */
const TARGET_DEF = 2000;

/** Hit-rate floor mirrored from `CheckDamageRate` (§3.2: `rate = Max(rate, 300)`).
 *  Means a build can never score below 30% of its uncrit damage even with
 *  large defender DMGReduce stacks. */
const DR_FLOOR = 0.3;

/** What one stat-driven buff adds at most to the damage rate: +100 %. */
const RATE_BONUS_CAP = 1000;

/** What PEN makes of a hit on `def`, 1 = no PEN on the reference enemy. */
const penMultOf = (def: number, pen: number): number => (TARGET_DEF + 1000) / (def * (1 - Math.min(pen, 100) / 100) + 1000);

/** PEN × damage rate over a turn: each skill hits with its own. */
function turnRate(def: number, pen: number, launch: Launch, rateOf: (dmg: number, late: number) => number, self = 0, selfUlt = 0, sharedPen = 0, enhanced = 0): number {
  let m = 0;
  for (const t of launch.turn) m += t.share * t.mult * penMultOf(def, pen + ownPen(t, sharedPen, enhanced)) * rateOf(t.dmg + selfBuffRate(t, self, selfUlt), t.late ?? 0);
  return m;
}

/** The PEN an attack adds to a hero who has `on` points of Increased
 *  Penetration already: its own such buff doesn't add up, the strongest counts.
 *  With Buff Enhancement on the hero (`enhanced`), its own is doubled first. */
function ownPen(l: Pick<Launch, "pen" | "sharedPen" | "enhanced">, on: number, enhanced: number): number {
  const more = enhanced ? l.enhanced ?? 0 : 0;
  return l.pen + more - Math.min((l.sharedPen ?? 0) + more, on);
}

/** The stats a fight can change (`FinalStats.fight`). */
type FightStats = Pick<FinalStats, "atk" | "def" | "hp" | "spd" | "eff">;

/** What a tick takes off at most: the game's cap on the damage reduction. */
const DOT_REDUCTION_CAP = 0.9;

/** The damage over time on `on`, on the scale of a hit (1 = no PEN on the
 *  reference enemy) and per unit of skill factor. No crit, no DMG+, no element;
 *  the PEN is the sheet's. */
function dotDamage(s: FightStats, launch: Launch | undefined, on: "hit" | "turn", def: number, pen: number, reduction = 0): number {
  if (!launch?.dots) return 0;
  const read = penMultOf(def, pen) * (1 - Math.max(0, Math.min(reduction, DOT_REDUCTION_CAP)));
  let n = 0;
  for (const d of launch.dots) n += s[d.stat] * d[on] * (d.ignoresDef ? (TARGET_DEF + 1000) / 1000 : read);
  return n;
}

/** The damage rate the stats bring through `rates`, 1 = +100 %. Each buff is
 *  capped on its own. CHC is in ‰ in the game, the other stats as shown. */
function rateBonus(s: FightStats, rates: readonly DmgRate[], on: "hit" | "turn", critRate: number): number {
  let permille = 0;
  for (const r of rates) {
    const { stat } = r;
    const value = stat === "def" ? s.def : stat === "hp" ? s.hp : stat === "spd" ? s.spd : stat === "eff" ? s.eff
      : stat === "crc" ? Math.min(critRate, 100) * 10 : s.atk;
    permille += Math.min(value * r.ratio, RATE_BONUS_CAP) * (r[on] ?? 1);
  }
  return permille / 1000;
}

/** Compute every cheap rating in one pass. Inlined branches and no
 *  allocations besides the return object.
 *
 *  `dmgStat` is the character's main damage-scaling stat — "atk" for the
 *  majority, "def" (Caren) or "hp" (HP-scalers) for the exceptions: the
 *  offensive ratings `dmg`/`dmgs`/`mcd`/`mcds` score against it. `dmgSec` holds
 *  the buffs that turn another stat into damage (`dmgRatesOf`, e.g. D.Stella's
 *  HP×0.03): each adds to the damage rate, beside `dmgUp`, +100 % at most
 *  (`rateBonus`). `dmgh` stays the explicit HP-scaling reference column
 *  regardless.
 *
 *  `noCrit` heroes (Rhona / K.Tamamo / G.Nella — their damage skills can never
 *  crit) score with `pCrit = 0` so the crit term drops out entirely, and `mcd`
 *  (the "assume 100% CHC" column) collapses to the non-crit hit — they have no
 *  crit ceiling to reach. Without this the offensive ratings reward CHC/CHD a
 *  no-crit hero can never cash in, over-ranking crit gear for them.
 *
 *  `skillFactor` is the hero's best-skill total factor as a multiplier
 *  (`bestSkill.factor / 1000` — see `lib/dmgSkill.ts`, which also owns the
 *  ×1.00 fallback when the data is missing). It multiplies the damage base
 *  AFTER `dmgStat`/`dmgSec`/`noCrit` are applied, on the per-hit `dmg`/`mcd`.
 *  `turnFactor` is the rotation's average factor per turn (`turnSkillFactor`,
 *  same file — falls back to the best skill), applied at the same place on
 *  the per-turn `dmgs`/`mcds`; it defaults to `skillFactor`. `dmgh` stays the
 *  100 %-factor HP reference. Per-hero constants: the relative order of
 *  builds is identical for any positive values.
 *
 *  `target`: the offensive ratings score against that boss instead of the
 *  reference enemy (`targetRatings`).
 *
 *  `launch`: the PEN and damage the hero's attacks carry (`launchOf`, for the
 *  same target): the best skill's on the per-hit ratings and `dmgh`, the
 *  rotation's on the per-turn ones; and the damage over time they leave
 *  (`dots.ts`), not in `dmgh`. */
export function computeCheapRatings(
  s: FinalStats,
  dmgStat: "atk" | "def" | "hp" = "atk",
  dmgSec?: readonly DmgRate[],
  noCrit = false,
  skillFactor = 1,
  turnFactor = skillFactor,
  target?: DamageTarget | null,
  launch?: Launch,
): CheapRatings {
  const hps = s.hp * s.spd;
  // EHP — combines DEF mitigation with the defender's DMGReduceRate
  // contribution to the DR rate per §3.2 (`rate -= defender.DMGReduceRate;
  // rate = Max(rate, 300)`). Inverting the rate gives the EHP multiplier:
  // a defender with 50% dmgRed effectively doubles their EHP. The DR_FLOOR
  // mirror means dmgRed past ~70% stops contributing (rate clamps to 300).
  const dmgRedTaken = Math.max(DR_FLOOR, 1 - s.dmgReduce / 100);
  const ehp = s.hp * (1 + s.def / 1000) / dmgRedTaken;
  const ehps = ehp * s.spd;
  // Buffs declared without a boss: the fight's stats, against the reference enemy.
  const against = target ?? (s.fight ? REFERENCE : null);
  if (against) return { hps, ehp, ehps, ...targetRatings(s, dmgStat, dmgSec, noCrit, skillFactor, turnFactor, against, launch) };
  // CRC capped at 100% in-game — overflow is wasted. dmgUp (attacker's
  // DMGBoost) folds into the DR rate per §3.2 — dmgRed is the *defender's*
  // stat, so it doesn't reduce a build's own offensive output, only its
  // EHP intake (above). This was the subtle bug in the first pass.
  // No-crit heroes can never land a crit → pCrit collapses to 0, so the CHD
  // term drops out of every offensive rating.
  const pCrit = noCrit ? 0 : Math.min(s.critRate, 100) / 100;
  const chdMult = s.critDmg / 100;
  const dmgUpMod = s.dmgUp / 100;
  // E[DR] / 1000 — normal hit = 1.0, crit = CHD/100, weighted by pCrit.
  // Then +dmgUp/100 from the attacker's DMGBoost buff chain.
  // The stat-driven bonuses add to the same rate: one sum for the best skill,
  // one for the rotation's turn (a bonus can be limited to some skills).
  const expected = 1 + pCrit * (chdMult - 1) + dmgUpMod;
  const hitBonus = dmgSec ? rateBonus(s, dmgSec, "hit", s.critRate) : 0;
  const turnBonus = dmgSec ? rateBonus(s, dmgSec, "turn", s.critRate) : 0;
  const ownDmg = launch ? launch.dmg : 0;
  const drFactor = Math.max(DR_FLOOR, expected + hitBonus + ownDmg);
  // Same but assuming 100% CHC (the "I have raid crit buffs" comparison).
  // A no-crit hero has no crit ceiling to reach, so its "max crit" hit is just
  // the non-crit hit (== drFactor) — never a phantom CHD-scaled number.
  const mcdFactor = noCrit ? drFactor : Math.max(DR_FLOOR, chdMult + dmgUpMod + hitBonus + ownDmg);
  // Penetration multiplier vs the TARGET_DEF enemy. PPR caps at 100% per
  // §1.2: `min(PPR, 1000)`; we model PEN past 100% as "no extra credit"
  // (the flat PiercePower stat is rare on builds and ignored here).
  const penMult = penMultOf(TARGET_DEF, s.pen + (launch ? launch.pen : 0));
  // Offensive ratings scale off the hero's actual damage stat (ATK by default;
  // DEF / HP for the off-ATK exceptions). `dmgh` keeps using HP as a fixed
  // HP-scaling reference.
  const stat = dmgStat === "def" ? s.def : dmgStat === "hp" ? s.hp : s.atk;
  const dmgBase = stat * penMult;
  const perTurn = (rate: number) => (launch
    ? stat * turnRate(TARGET_DEF, s.pen, launch, (own) => Math.max(DR_FLOOR, rate + turnBonus + own))
    : dmgBase * Math.max(DR_FLOOR, rate + turnBonus));
  // Skill factors LAST: per-hero constants on top of the build-trait product
  // (base × crit/dmgUp rate × PEN) — the per-hit columns become "the hero's
  // strongest hit", the per-turn ones its cooldown rotation; the ranking stays
  // exactly the 100 %-factor one.
  const hitDot = dotDamage(s, launch, "hit", TARGET_DEF, s.pen), turnDot = dotDamage(s, launch, "turn", TARGET_DEF, s.pen);
  const dmg = (dmgBase * drFactor + hitDot) * skillFactor;
  const dmgs = (perTurn(expected) + turnDot) * turnFactor * s.spd;
  const mcd = (dmgBase * mcdFactor + hitDot) * skillFactor;
  const mcds = (perTurn(noCrit ? expected : chdMult + dmgUpMod) + turnDot) * turnFactor * s.spd;
  const dmgh = s.hp * drFactor * penMult;
  return { hps, ehp, ehps, dmg, dmgs, mcd, mcds, dmgh };
}

/** What `targetRatings` reads of a target. */
type Rated = Pick<DamageTarget, "def" | "baseDef" | "defDownOnce" | "dmgRed" | "atk" | "eff" | "rate" | "effShort" | "critDmg" | "critRate" | "critFactor" | "final" | "ultHit" | "ultTurn">;

/** The enemy scored against without a boss: `TARGET_DEF`, and nothing else. */
const REFERENCE: Rated = { def: TARGET_DEF, rate: 0, critDmg: 0, critRate: 0, final: 1, ultHit: 0, ultTurn: 0 };

/** The offensive ratings against a chosen boss. Same scale as without one (a
 *  hit on the 2000 DEF reference is worth 1), so a boss that takes less reads
 *  lower. The game floors the rate of EACH hit: a normal hit at the floor and a
 *  critical one above it average differently from a floored average, which a
 *  boss's reduction makes the common case. */
function targetRatings(
  s: FinalStats, dmgStat: "atk" | "def" | "hp", dmgSec: readonly DmgRate[] | undefined, noCrit: boolean,
  skillFactor: number, turnFactor: number, target: Rated, launch: Launch | undefined,
): Pick<CheapRatings, "dmg" | "dmgs" | "mcd" | "mcds" | "dmgh"> {
  const crits = 1 + (target.critFactor ?? 0);
  // The stats a fight changes; the others are the sheet's.
  const f: FightStats = s.fight ?? s;
  const chc = Math.max(0, Math.min(((s.critRateUncapped ?? s.critRate) + (s.vsCritRate ?? 0) + target.critRate) * crits, 100));
  const never = noCrit || crits <= 0;
  const pCrit = never ? 0 : chc / 100;
  const ult = (s.vsUltDmg ?? 0) / 100;
  const edge = (s.vsAtkDmg && f.atk >= (target.atk ?? Infinity) ? s.vsAtkDmg : 0) + (s.vsEffDmg && f.eff >= (target.eff ?? Infinity) ? s.vsEffDmg : 0);
  const common = (s.dmgUp + (s.vsDmg ?? 0) + edge) / 100 + target.rate + (target.effShort && f.eff <= (target.eff ?? 0) ? target.effShort : 0);
  const hit = common + (s.vsHitDmg ?? 0) / 100 + ult * target.ultHit + (dmgSec ? rateBonus(f, dmgSec, "hit", chc) : 0) + (launch ? launch.dmg + selfBuffRate(launch, s.vsSelfBuffs ?? 0, s.vsSelfUltBuffs ?? 0) : 0);
  const turn = common + (s.vsTurnDmg ?? 0) / 100 + ult * target.ultTurn + (dmgSec ? rateBonus(f, dmgSec, "turn", chc) : 0);
  // Some damage counts on the hits that don't crit only, some past the floor.
  const hitNc = (s.vsNoCritHit ?? 0) / 100, turnNc = (s.vsNoCritTurn ?? 0) / 100;
  const normal = (bonus: number, nc = 0, late = 0) => Math.max(DR_FLOOR, 1 + bonus + nc) + late;
  const crit = (bonus: number, _nc = 0, late = 0) => Math.max(DR_FLOOR, (s.critDmg + (s.vsCritDmg ?? 0)) / 100 + target.critDmg + bonus) + late;
  const mean = (bonus: number, nc = 0, late = 0) => pCrit * crit(bonus, nc, late) + (1 - pCrit) * normal(bonus, nc, late);
  const best = never ? normal : crit;
  const pen = s.pen + (s.vsPen ?? 0);
  // Marked: the game's ×1.15 on the final damage; Decreased Defense
  // adds up with the boss's own DEF rates (base × (1 + rates − it)),
  // but for one it has already that the game doesn't add to it: the stronger stays.
  const def = Math.max(0, target.def - (target.baseDef ?? target.def) * Math.max(0, (s.vsTargetDef ?? 0) / 100 - (target.defDownOnce ?? 0)));
  const marked = 1 + (s.vsMarked ?? 0) / 100;
  const mult = target.final * marked * (launch ? launch.mult : 1) * penMultOf(def, pen + (launch ? ownPen(launch, s.vsSharedPen ?? 0, s.vsEnhanced ?? 0) : 0));
  const stat = dmgStat === "def" ? f.def : dmgStat === "hp" ? f.hp : f.atk;
  const base = stat * mult;
  const late = launch?.late ?? 0;
  const perTurn = (rateOf: (bonus: number, nc: number, late: number) => number) => (launch
    ? stat * target.final * marked * turnRate(def, pen, launch, (own, l) => rateOf(turn + own, turnNc, l), s.vsSelfBuffs ?? 0, s.vsSelfUltBuffs ?? 0, s.vsSharedPen ?? 0, s.vsEnhanced ?? 0)
    : base * rateOf(turn, turnNc, 0));
  const hitDot = dotDamage(f, launch, "hit", def, pen, target.dmgRed), turnDot = dotDamage(f, launch, "turn", def, pen, target.dmgRed);
  return {
    dmg: (base * mean(hit, hitNc, late) + hitDot) * skillFactor,
    dmgs: (perTurn(mean) + turnDot) * turnFactor * f.spd,
    mcd: (base * best(hit, hitNc, late) + hitDot) * skillFactor,
    mcds: (perTurn(best) + turnDot) * turnFactor * f.spd,
    dmgh: f.hp * mean(hit, hitNc, late) * mult,
  };
}

// Stat normalization + the roll→axis bridge now live in the single source of
// truth `../statRegistry.ts` (derived from STAT_AXES). Imported (for local use
// in computeScore) AND re-exported so the many `from "./ratings.js"` importers
// (engine, gems, …) keep working unchanged. All keys are the canonical (engine)
// axis names — `crc`/`chd`/`res`/`dmgRed`/`critDmgRed` were unified to
// `critRate`/`critDmg`/`effRes`/`dmgReduce`/`critDmgReduce`; `STAT_TO_PRIORITY`
// now only collapses the flat/% variants.
export { ROLL_NORMS, STAT_NORMS, STAT_TO_PRIORITY };

/** Aggregate score driving the SOLVE-mode sort. Σ priority × (final / norm)
 *  scaled by 100 for readability (typical values land in 50–500). Negative
 *  priorities subtract — useful for "I want some of X but not too much".
 *  Builds with no stat in `priority` score 0. Unrounded: it is the sort key
 *  (rounding made near-equal builds ex aequo, ranked by heap arrival order);
 *  the UI rounds it for display. */
export function computeScore(s: FinalStats, priority: Record<string, number>): number {
  let total = 0;
  for (const key in priority) {
    const w = priority[key];
    if (!w) continue;
    const v = (s as unknown as Record<string, number>)[key];
    if (typeof v !== "number") continue;
    // CRC / PEN overflow past 100% is wasted in-game (both hard-cap in the
    // damage model — PPR clamps per §1.2) — don't reward builds stacking past
    // the cap. Driven by the registry's `capAt100` flag (SCORE_CAP_100) so the
    // score can never drift from the model again: a hardcoded `critRate` check
    // here used to miss PEN entirely.
    const effective = SCORE_CAP_100.has(key) ? Math.min(v, 100) : v;
    const norm = STAT_NORMS[key] ?? 100;
    total += (effective / norm) * w * 100;
  }
  return total;
}
