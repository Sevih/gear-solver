/**
 * Chaos reactor / module as the UI words them (client 1.4.23). Pure: the
 * piece's card (`toUiPiece` → `ChaosLines`) reads these rows.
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
  /** The line's rank as the game shows it (a reactor line, a module effect);
   *  absent on a prism (a level, no rank) or when the table doesn't say. */
  rank?: ChaosRank;
  /** An Astral Prism's icon (`/img/items/<icon>.webp`): its element and its
   *  content in one picture, so the line says only the stat and its amount
   *  (sevih, 16/12: G1). */
  icon?: string;
  /** An Astral Prism's name and level, for the hover text. */
  detail?: string;
}

export interface ChaosRank { letter: string; color: string }

/** `OptionGrade` 1..10 → the letter and color of
 *  `SYS_SPECIAL_EQUIP_OPTION_GRADE_n` (TextSystem, the same in every language). */
const CHAOS_RANKS: readonly ChaosRank[] = [
  { letter: "SSS", color: "#b266ff" },
  { letter: "SS", color: "#b266ff" },
  { letter: "S", color: "#b266ff" },
  { letter: "AAA", color: "#F5340E" },
  { letter: "AA", color: "#F5340E" },
  { letter: "A", color: "#F5340E" },
  { letter: "B", color: "#0EA8F5" },
  { letter: "C", color: "#27D054" },
  { letter: "D", color: "#778899" },
  { letter: "E", color: "#778899" },
];

/** The rank of an `OptionGrade`, null outside 1..10. */
export function chaosRank(grade: number | undefined): ChaosRank | null {
  return grade !== undefined && Number.isInteger(grade) ? (CHAOS_RANKS[grade - 1] ?? null) : null;
}

function withRank(line: ChaosLine, grade: number | undefined): ChaosLine {
  const rank = chaosRank(grade);
  return rank ? { ...line, rank } : line;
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
    lines = g.main.map((m) => withRank({ text: lineText(m), combatOnly: m.combatOnly ?? false }, m.chaosGrade));
  } else if (g.chaosEffect) {
    lines = [withRank({ text: g.chaosEffect.desc ?? g.chaosEffect.effect, combatOnly: g.chaosEffect.combatOnly }, g.chaosEffect.grade)];
  } else {
    lines = [];
  }
  for (const p of g.prisms ?? []) {
    const item = game?.items[String(p.itemId)];
    const prismName = item?.name ?? `Prism #${p.itemId}`;
    const stat = `${STAT[p.stat]?.longLabel ?? p.stat} +${p.value}${p.percent ? "%" : ""}`;
    const content = p.content ? (PRISM_CONTENT_LABEL[p.content] ?? p.content) : "one content";
    // With its icon (element + content), the line is the stat and its amount;
    // without one, the name and level stay in the text.
    lines.push(item?.icon
      ? { text: stat, combatOnly: true, content, icon: item.icon, detail: `${prismName} (Lv ${p.level})` }
      : { text: `${prismName}: ${stat} (Lv ${p.level})`, combatOnly: true, content });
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

/** Note under a combat-only line, as the set-effect tooltips word it. */
export const CHAOS_COMBAT_NOTE = "In battle only — not counted in stats or CP.";
