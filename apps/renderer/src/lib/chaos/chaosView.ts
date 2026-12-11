/**
 * Chaos reactor / module as the UI words them (client 1.4.23). Pure: the
 * Inventory's Chaos tab and the hero's Chaos row both read these rows.
 *
 * A reactor shows its lines; a stat line counts on the sheet and the CP, an
 * ELEM line (`combatOnly`, against a target of one element) applies in battle
 * only. A module shows its Unique Effect in the game's words; only an effect
 * landing on the sheet (`BT_STAT_PREMIUM`, a `chaosModule` main) counts.
 * Astral Prisms follow, each in its content only (never counted).
 */
import { isChaosSlot, type GameData, type GearPiece } from "@gear-solver/core";
import { STAT } from "../../design/tokens.js";

/** One line of a Chaos piece. `text` is rich (`<color=#hex>…</color>`) for a
 *  module effect, plain otherwise. */
export interface ChaosLine {
  text: string;
  /** Applies in battle only: not counted in stats or CP. */
  combatOnly: boolean;
  /** An Astral Prism's content ("Singularity", "Chaos Rift"…): it applies
   *  there only (combat-only too). */
  content?: string;
}

export interface ChaosView {
  uid: string;
  kind: "reactor" | "module";
  name: string;
  /** Icon asset name (`/img/items/<icon>.webp`), null when unknown. */
  icon: string | null;
  rarity: GearPiece["rarity"];
  /** Module only: the class it serves (`Striker`, …), null on a reactor. */
  className: string | null;
  equippedBy: string | null;
  locked: boolean;
  lines: ChaosLine[];
}

/** `CCT_*` → the class name the game shows. */
export const CHAOS_CLASS_LABEL: Readonly<Record<string, string>> = {
  CCT_ATTACKER: "Striker",
  CCT_DEFENDER: "Defender",
  CCT_RANGER: "Ranger",
  CCT_MAGE: "Mage",
  CCT_PRIEST: "Healer",
};

/** Raw prism buff type → the content it applies in (`CBuff`, dungeon mode). */
export const PRISM_CONTENT_LABEL: Readonly<Record<string, string>> = {
  BT_STAT_SINGULARITY: "Singularity",
  BT_STAT_CHAOS_LIFT: "Chaos Rift",
  BT_STAT_WORLD_BOSS: "World Boss",
};

/** `+14% Attack`, `+4% Defense`; a named line (ELEM) keeps the game's name. */
function lineText(m: GearPiece["main"][number]): string {
  const value = `+${m.value}${m.percent ? "%" : ""}`;
  return m.name ? `${m.name} ${value}` : `${STAT[m.stat]?.longLabel ?? m.stat} ${value}`;
}

/** The display rows of a Chaos piece; null for any other piece. */
export function chaosViewOf(g: GearPiece, game: Pick<GameData, "items"> | null | undefined): ChaosView | null {
  if (!isChaosSlot(g.slot)) return null;
  const info = game?.items[String(g.itemId)];
  const kind = g.slot === "chaosReactor" ? "reactor" : "module";
  let lines: ChaosLine[];
  if (kind === "reactor") {
    lines = g.main.map((m) => ({ text: lineText(m), combatOnly: m.combatOnly ?? false }));
  } else if (g.chaosEffect) {
    lines = [{ text: g.chaosEffect.desc ?? g.chaosEffect.effect, combatOnly: g.chaosEffect.combatOnly }];
  } else {
    lines = [];
  }
  for (const p of g.prisms ?? []) {
    const prismName = game?.items[String(p.itemId)]?.name ?? `Prism #${p.itemId}`;
    const stat = `${STAT[p.stat]?.longLabel ?? p.stat} +${p.value}${p.percent ? "%" : ""}`;
    const content = p.content ? (PRISM_CONTENT_LABEL[p.content] ?? p.content) : "one content";
    lines.push({ text: `${prismName}: ${stat} (Lv ${p.level})`, combatOnly: true, content });
  }
  return {
    uid: g.uid,
    kind,
    name: g.name?.trim() || info?.name || `#${g.itemId}`,
    icon: info?.icon ?? null,
    rarity: g.rarity,
    className: g.classLimit ? (CHAOS_CLASS_LABEL[g.classLimit] ?? null) : null,
    equippedBy: g.equippedBy,
    locked: g.locked,
    lines,
  };
}

const RARITY_RANK: Record<string, number> = { unique: 0, rare: 1, magic: 2, normal: 3 };

/** Every Chaos piece of the inventory: reactors first, then modules; worn
 *  ones first, then by grade (unique first), then by name. */
export function chaosViews(gear: readonly GearPiece[], game: Pick<GameData, "items"> | null | undefined): ChaosView[] {
  const out: ChaosView[] = [];
  for (const g of gear) {
    const v = chaosViewOf(g, game);
    if (v) out.push(v);
  }
  return out.sort((a, b) =>
    (a.kind === b.kind ? 0 : a.kind === "reactor" ? -1 : 1)
    || Number(b.equippedBy != null) - Number(a.equippedBy != null)
    || (RARITY_RANK[a.rarity ?? ""] ?? 9) - (RARITY_RANK[b.rarity ?? ""] ?? 9)
    || a.name.localeCompare(b.name)
    || a.uid.localeCompare(b.uid));
}

/** The Chaos pieces a hero wears (reactor first). */
export function wornChaosOf(gear: readonly GearPiece[], heroUid: string, game: Pick<GameData, "items"> | null | undefined): ChaosView[] {
  return chaosViews(gear.filter((g) => g.equippedBy === heroUid), game);
}

/** Note under a combat-only line, as the set-effect tooltips word it. */
export const CHAOS_COMBAT_NOTE = "In battle only — not counted in stats or CP.";
