/**
 * buildAdvice — auto-generated, high-confidence observations about a hero's
 * CURRENT equipped build, shown on the Builds-tab cards. Pure + deterministic
 * (no IO, no Date) so it lives here and is tested standalone, mirroring the
 * other lib helpers (`subValue`, `dmgValue`, `translateReco`).
 *
 * Every threshold here is a model constant, never a guess: the 100% CRC/PEN
 * caps mirror the damage model (`ratings.ts`), and the reforge budget reuses
 * the solver's `maxReforgesOf` rather than re-deriving it.
 */
import { DEFAULT_RULES, gameRulesOf, type CharacterDef, type GameData, type GearPiece } from "@gear-solver/core";
import type { FinalStats } from "./composeBuild.js";
import { overcapOf, overcapText } from "./overcap.js";
import { maxReforgesOf } from "./solver/engine.js";
import { defaultRuleOfClass } from "./solver/pickRule.js";
import { gemSlotsOf } from "./solver/gems.js";
import { gearPieceQualityTier } from "./quality.js";
import { toDesignSlot, type SlotId } from "../design/tokens.js";

/** One suggestion / observation about a build. `tone` drives the badge color
 *  (warn = orange, info = neutral, tip = cyan). */
export interface AdviceItem {
  tone: "warn" | "info" | "tip";
  text: string;
}

/** The composed-entry fields the advice rules read. Declared structurally so
 *  callers can pass a richer `ComposedEntry` without an adapter — and so the
 *  tests can build a minimal fixture. `equipped` only needs `size` + `has`,
 *  which a `Map<SlotId, …>` provides. */
export interface AdviceInput {
  equipped: ReadonlyMap<SlotId, unknown>;
  rawPieces: GearPiece[];
  stats: FinalStats | null;
  /** The WHOLE inventory (every hero's pieces plus the unequipped ones) — the
   *  3/4 rule looks for a free piece completing the 4pc. */
  inventoryPieces: readonly GearPiece[];
  /** The hero this build belongs to (`Character.uid`). */
  heroUid: string;
  /** Unapplied Worklist reservations, pieceUid → claiming heroUid. A piece
   *  claimed for ANOTHER hero is not free; absent = no reservation. */
  claimedBy?: Readonly<Record<string, string>>;
  /** The hero's kit (`game.characters`): what their damage reads. Null or
   *  absent = unknown, no off-scaling advice. */
  meta?: Pick<CharacterDef, "cls" | "dmgStat" | "kitDmgSec" | "dmgSec" | "eeDmgSec" | "dots"> | null;
}

/** The three main stats a hero's damage can scale on, as the pieces carry them. */
const SCALING_MAIN: Readonly<Record<string, { stat: "atk" | "def" | "hp"; label: string }>> = {
  atkPct: { stat: "atk", label: "ATK%" }, defPct: { stat: "def", label: "DEF%" }, hpPct: { stat: "hp", label: "HP%" },
};

/** The slots whose % main stat is the player's choice. The helmet and the boots
 *  always have HP%, the armor and the gloves no scaling %. The Talisman and the
 *  Chaos pieces are picked for their effect. */
const CHOSEN_MAIN_SLOTS: ReadonlyArray<GearPiece["slot"]> = ["weapon", "accessory"];

/** Rule 8 — see `computeAdvice`. */
function offScaling(entry: AdviceInput): AdviceItem[] {
  const { meta } = entry;
  if (!meta) return [];
  const main = meta.dmgStat ?? "atk";
  const read = new Set<string>([
    main,
    ...[...(meta.kitDmgSec ?? meta.dmgSec ?? []), ...(meta.eeDmgSec ?? [])].map((b) => b.stat),
    ...Object.values(meta.dots ?? {}).flat().map((d) => d.stat),
  ]);
  const forDamage = defaultRuleOfClass(meta.cls) === "dmg";
  const label = Object.values(SCALING_MAIN).find((m) => m.stat === main)!.label;
  return CHOSEN_MAIN_SLOTS.flatMap((slot) => entry.rawPieces.filter((p) => p.slot === slot).map((p) => ({ p, slot }))).flatMap(({ p, slot }) => {
    const off = p.main.filter((m) => m.source === "option").map((m) => SCALING_MAIN[m.stat])
      .find((m) => m && !read.has(m.stat) && (forDamage || m.stat === "atk"));
    return off ? [{ tone: "warn" as const, text: `${ADVICE_SLOT_LABEL[slot ?? ""]}: main stat is ${off.label}, this hero's damage scales on ${label}` }] : [];
  });
}

/** The four slots that carry an `armorSetId` — a 3/4 set's missing piece goes
 *  in the one of these its three pieces don't fill. */
const ARMOR_SET_SLOTS: ReadonlyArray<GearPiece["slot"]> = ["helmet", "armor", "gloves", "boots"];

/** Slots whose presence is required before any advice is meaningful. EE and
 *  Talisman are intentionally excluded from THIS list — they're optional
 *  bolt-ons (they still drive the gem-slot rule, just not the missing/upgrade
 *  rules). */
const ADVICE_REQUIRED_SLOTS: ReadonlyArray<SlotId> = [
  "weapon", "accessory", "helmet", "armor", "gloves", "boots",
];

/** "Missing slots" only fires as an actionable nudge when a hero is NEARLY
 *  complete (this many gaps or fewer). A hero missing more than that is a
 *  work-in-progress / bench unit — listing 4-5 empty slots is noise, not
 *  advice — so the rule stays silent (the rest is still deferred, the armor
 *  layout isn't settled). */
const MISSING_ADVICE_MAX = 2;

/** Display labels for the slots used in advice messages (design SlotId keys —
 *  resolve a core GearSlot through `toDesignSlot` first). Includes the two
 *  gem-bearing slots for the gem-slot rule. */
const ADVICE_SLOT_LABEL: Record<string, string> = {
  weapon: "Weapon", accessory: "Accessory", helmet: "Helmet",
  armor: "Armor", gloves: "Gloves", boots: "Boots",
  talisman: "Talisman", exclusive: "EE",
};

/** Auto-detect notable conditions on a build. Pure + deterministic in
 *  (`entry`, `game`). Rules are intentionally conservative: only
 *  high-confidence, data-driven observations (nothing that needs guessing
 *  intent, e.g. "off-stat main" on the variable slots).
 *
 *  Rules:
 *   1. Missing main-gear pieces — flag the empty slots on a NEARLY-complete
 *      hero (≤ MISSING_ADVICE_MAX gaps). Fully-unequipped heroes are already
 *      labeled "No gear", and a hero missing most of its gear is a WIP/bench
 *      unit whose long Missing list is noise — both stay silent. Any missing
 *      piece still stops the rest: the armor layout isn't settled, so set
 *      advice would be noise.
 *   2. Lone set piece — a single piece of an armor set grants no bonus (no
 *      1pc tier exists in-game), so it's a wasted slot.
 *   3. 3/4 of a 4pc-capable set — the 4th piece completes the 4pc bonus; when
 *      the inventory holds a free (unequipped) piece of that set in the armor
 *      slot the three don't fill, the advice says so.
 *   4. Wasted stat caps — CRC / PEN overflow is dead weight (both hard-cap at
 *      100% in the damage model; the overflow could be reallocated). CRC keeps
 *      a +2% tolerance (warn past 102%) as an anti-crit-resist buffer; PEN
 *      warns past 100%.
 *   5. Gem slots — empty gem slots on the Talisman / EE are free stats left on
 *      the table; the 5th slot stays locked until the piece reaches +5.
 *   6. Upgrade headroom — main-gear pieces with unused reforges, 6★ pieces not
 *      yet ascended, and pieces below their enhance cap (+10, or +15 once
 *      ascended), each aggregated into one line to avoid card spam.
 *   7. Low quality — equipped pieces whose quality tier (`lib/quality.ts`, the
 *      Inventory tab's rule) is `poor`, listed in one line.
 *
 *   8. Off-scaling main — the weapon's or accessory's % main stat (never the
 *      weapon's flat ATK) is ATK%, DEF% or HP% and the hero's damage reads
 *      another one (`meta.dmgStat`; a stat the kit, the EE or a DoT reads too is
 *      fine). For a Defender or a Healer, HP% and DEF% are what they live on:
 *      ATK% alone is flagged.
 *
 *  Rules 4-8 only run on a fully-main-equipped hero (rule 1 returns early
 *  otherwise) so they never fire on a half-built roster. Set tiers are read
 *  from `game.sets` (the T4 `level === 2` row, same derivation as the
 *  Builder's set catalog) — no assumed set sizes. */
export function computeAdvice(entry: AdviceInput, game: GameData | null): AdviceItem[] {
  const { equipped, rawPieces } = entry;
  // No gear at all → the card's "No gear" label covers it; stay silent.
  if (equipped.size === 0) return [];

  const out: AdviceItem[] = [];

  // Rule 1 — missing main-gear pieces. Only surface the "finish these" nudge
  // when the hero is nearly complete (≤ MISSING_ADVICE_MAX gaps); a roster
  // hero missing most of its gear is a WIP/bench unit and a long Missing list
  // is noise. Either way the rest is deferred — incomplete armor makes set/cap
  // advice meaningless.
  const missing = ADVICE_REQUIRED_SLOTS.filter((s) => !equipped.has(s));
  if (missing.length > 0) {
    if (missing.length <= MISSING_ADVICE_MAX) {
      out.push({ tone: "warn", text: `Missing: ${missing.map((s) => ADVICE_SLOT_LABEL[s] ?? s).join(", ")}` });
    }
    return out; // armor layout incomplete — defer the rest
  }

  // Rules 2 + 3 — armor-set composition. Each equipped slot holds at most one
  // piece, so the per-set count equals the distinct-slot count the in-game
  // 2pc/4pc gate uses.
  if (game?.sets) {
    const countBySet = new Map<string, number>();
    for (const p of rawPieces) {
      if (!p.armorSetId) continue;
      countBySet.set(p.armorSetId, (countBySet.get(p.armorSetId) ?? 0) + 1);
    }
    for (const [setId, n] of countBySet) {
      const def = game.sets[setId];
      const name = def?.name ?? `Set ${setId}`;
      const t4 = def?.levels.find((l) => l.level === 2);
      // A 4pc that is a combat effect (Pulverization…) has no sheet stat —
      // `p4` is null since the contract stopped counting those in the CP —
      // but its `p4_desc` still says the 4pc exists.
      const has4pc = !!((t4?.p4 && t4.p4.st !== "ST_NONE" && t4.p4.v != null) || t4?.p4_desc);
      if (n === 1) {
        out.push({ tone: "warn", text: `${name}: 1 piece — no set bonus active` });
      } else if (n === 3 && has4pc) {
        // The slot the three set pieces leave to another piece, and a free
        // (worn by nobody, not reserved by the Worklist for another hero —
        // a reservation for THIS hero is the plan) piece of this set for it.
        const missingSlot = ARMOR_SET_SLOTS.find((s) =>
          !rawPieces.some((p) => p.slot === s && p.armorSetId === setId));
        const claimer = (p: GearPiece) => entry.claimedBy?.[p.uid];
        const free = missingSlot != null && entry.inventoryPieces.some((p) =>
          p.slot === missingSlot && p.armorSetId === setId && p.equippedBy == null
          && (claimer(p) == null || claimer(p) === entry.heroUid));
        out.push(free
          ? { tone: "tip", text: `${name}: 3/4 — a free ${ADVICE_SLOT_LABEL[missingSlot] ?? missingSlot} of this set is in your inventory` }
          : { tone: "tip", text: `${name}: 3/4 — one more piece completes 4pc` });
      }
    }
  }

  // Rule 4 — wasted stat caps, the rule shared with the Presets tab
  // (`overcapOf`: crit tolerated up to 102% on its raw sum, PEN capped at 100%).
  if (entry.stats) {
    for (const o of overcapOf(entry.stats)) out.push({ tone: "warn", text: overcapText(o) });
  }

  // The contract's rules (gem slots, reforge budget) — DEFAULT_RULES without
  // game data.
  const rules = game ? gameRulesOf(game) : DEFAULT_RULES;

  // Rule 5 — gem slots on the gem-bearing pieces (Talisman / EE). `gemSlots` is
  // always length 5 with `0` = empty; the open count comes from the rules
  // (`gemSlotsOf`: 4, a 5th from +5). An empty usable slot is free stats left
  // on the table.
  for (const p of rawPieces) {
    if (!p.gemSlots) continue;
    const label = ADVICE_SLOT_LABEL[toDesignSlot(p.slot) ?? ""] ?? "Piece";
    const usable = gemSlotsOf(p, rules);
    const empty = usable - p.gemSlots.slice(0, usable).filter((g) => g !== 0).length;
    const unlock = p.slot === "ooparts" || p.slot === "exclusive" ? rules.gemSlots[p.slot] : null;
    if (empty > 0) {
      out.push({ tone: "warn", text: `${label}: ${empty} empty gem slot${empty > 1 ? "s" : ""}` });
    } else if (unlock && unlock.unlockSlots > 0 && p.enhanceLevel < unlock.unlockLevel) {
      const unlocked = unlock.unlockSlots === 1
        ? `a ${unlock.base + 1}th gem slot`
        : `${unlock.unlockSlots} more gem slots`;
      out.push({ tone: "tip", text: `${label}: reach +${unlock.unlockLevel} to unlock ${unlocked}` });
    }
  }

  // Rule 6 — upgrade headroom on the main-gear pieces, each kind aggregated
  // into one line so a roster of half-finished gear doesn't spam the card.
  // `maxReforgesOf` is the solver's own budget, from the contract `enhance.json ›
  // reforge` (fallback: DEFAULT_RULES) — no duplicated formula.
  // Gem pieces are skipped — gems aren't reforged/ascended like gear.
  // The enhance cap is +10 for a normal piece, +15 once ascended (Singularity
  // extends the bar past +10), mirroring `GearPiece.enhanceLevel`'s 0..10/10..15
  // contract — so a piece below its own cap still has main-stat headroom.
  let unusedReforges = 0;
  let unascended6 = 0;
  let underEnhanced = 0;
  for (const p of rawPieces) {
    if (p.gemSlots) continue;
    const ds = toDesignSlot(p.slot);
    if (!ds || !ADVICE_REQUIRED_SLOTS.includes(ds)) continue;
    if (p.reforgeCount < maxReforgesOf(p, p.ascended, rules)) unusedReforges++;
    if (p.star === 6 && !p.ascended) unascended6++;
    if (p.enhanceLevel < (p.ascended ? 15 : 10)) underEnhanced++;
  }
  if (unascended6 > 0) out.push({ tone: "info", text: `${unascended6} 6★ piece${unascended6 > 1 ? "s" : ""} not yet ascended` });
  if (underEnhanced > 0) out.push({ tone: "info", text: `${underEnhanced} piece${underEnhanced > 1 ? "s" : ""} below max enhance` });
  if (unusedReforges > 0) out.push({ tone: "info", text: `${unusedReforges} piece${unusedReforges > 1 ? "s" : ""} with unused reforges` });

  // Rule 7 — low-quality pieces, by the shared quality rule (Talisman / EE and
  // un-rolled pieces have no tier and are skipped by it), in slot order.
  const poor = ADVICE_REQUIRED_SLOTS
    .filter((s) => rawPieces.some((p) => toDesignSlot(p.slot) === s && gearPieceQualityTier(p) === "poor"))
    .map((s) => ADVICE_SLOT_LABEL[s] ?? s);
  if (poor.length > 0) out.push({ tone: "info", text: `Poor quality: ${poor.join(", ")}` });

  // Rule 8 — a % main stat the hero's damage doesn't read.
  out.push(...offScaling(entry));

  return out;
}
