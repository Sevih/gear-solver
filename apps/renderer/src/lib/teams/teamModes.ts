/**
 * Teams by game mode — the Teams tab's mode › boss › teams (sevih, 16/12).
 *
 * A team sits at a place (`Team.place`): a mode and, in it, a boss. The game
 * modes and their bosses come from `team-bosses.json` (`GameData.teamBosses`:
 * World Boss, Guild Raid, Chaos Rift, Dimensional Singularity); the user adds
 * custom modes (Arena, a tower floor…), with bosses of their own or none, the
 * teams then sitting in the mode itself. A team without a place (made before
 * modes), or whose place no longer resolves (a boss gone from the list, a
 * custom mode deleted), shows under "Unsorted" until moved; its stored place
 * is kept, so a table synced again brings it back.
 *
 * Pure module: no React, no storage.
 */
import type { TeamBoss, TeamBossesTable } from "@gear-solver/core";

/** Where a team sits: a mode id (a game mode's, or a custom mode's), and a
 *  boss id of that mode — absent for a team kept in a custom mode itself. */
export interface TeamPlace {
  mode: string;
  boss?: string;
}

/** A boss of a custom mode — a name the user typed. */
export interface CustomBoss {
  id: string;
  name: string;
}

/** A mode the user made, for a fight the game list doesn't have. */
export interface CustomMode {
  id: string;
  /** 1–40 characters, trimmed (`validModeName`). */
  name: string;
  bosses: CustomBoss[];
  createdAt: number;
}

/** Longest custom mode or boss name (trimmed). */
export const MODE_NAME_MAX = 40;

/** Trimmed name when it is 1–40 characters, else null. */
export function validModeName(name: string): string | null {
  const n = name.trim();
  return n.length > 0 && n.length <= MODE_NAME_MAX ? n : null;
}

/** A mode as the tab shows it — a game one or a custom one. */
export interface ModeView {
  id: string;
  name: string;
  /** Image path under the image root, without extension; null for a custom
   *  mode (its initials stand in). */
  icon: string | null;
  custom: boolean;
  bosses: BossView[];
}

/** A boss as the tab shows it. */
export interface BossView {
  id: string;
  name: string;
  element: string | null;
  /** Image path under the image root, without extension; null for a custom
   *  boss. */
  image: string | null;
  windows: TeamBoss["windows"];
}

/** How a place's art is drawn, by the game's image families (as the site's
 *  hubs do): the lobby banners of World Boss and Guild Raid (300 × 128), Chaos
 *  Rift's standing portraits (240 × 480); anything else (mode icons,
 *  Singularity's round icons, an image the list doesn't know yet) is an icon,
 *  drawn whole whatever its size. */
export type ArtShape = "banner" | "portrait" | "icon";

/** Width over height of each shape's art. */
export const ART_RATIO: Record<ArtShape, number> = { banner: 300 / 128, portrait: 240 / 480, icon: 1 };

/** The shape of an image path's art; "icon" when there is none. */
export function artShape(path: string | null): ArtShape {
  const file = path?.slice(path.lastIndexOf("/") + 1) ?? "";
  if (/^T_Banner_|^T_GuildRaid_/.test(file)) return "banner";
  if (/^T_Chaos_Lift_/.test(file)) return "portrait";
  return "icon";
}

/** The shape of a mode's boss cards: the one all its bosses' art shares, so
 *  the cards line up; "icon" when they differ or none has art. A boss without
 *  art doesn't count: its card shows its initials in any shape (R-287). */
export function bossCardShape(mode: Pick<ModeView, "bosses">): ArtShape {
  const shapes = new Set(mode.bosses.filter((b) => b.image).map((b) => artShape(b.image)));
  return shapes.size === 1 ? [...shapes][0]! : "icon";
}

/** Every mode, the game ones first (in the table's order), then the custom
 *  ones (oldest first). */
export function modesOf(table: TeamBossesTable | null | undefined, custom: readonly CustomMode[]): ModeView[] {
  const game: ModeView[] = (table?.modes ?? []).map((m) => ({
    id: m.id, name: m.name, icon: m.icon || null, custom: false,
    bosses: m.bosses.map((b) => ({ id: b.id, name: b.name, element: b.element ?? null, image: b.image || null, windows: b.windows ?? [] })),
  }));
  const own: ModeView[] = [...custom].sort((a, b) => a.createdAt - b.createdAt).map((m) => ({
    id: m.id, name: m.name, icon: null, custom: true,
    bosses: m.bosses.map((b) => ({ id: b.id, name: b.name, element: null, image: null, windows: [] })),
  }));
  return [...game, ...own];
}

/** The boss's window holding `now` (start ≤ now < end), null when none. */
export function liveWindow(boss: Pick<BossView, "windows">, now: number): TeamBoss["windows"][number] | null {
  for (const w of boss.windows) {
    const start = Date.parse(w.start), end = Date.parse(w.end);
    if (start <= now && now < end) return w;
  }
  return null;
}

/** The place a team resolves to among `modes`: its mode and boss views, or
 *  null when it has none or it no longer resolves (→ Unsorted). A custom
 *  mode's own teams resolve with `boss` null. */
export function resolvePlace(place: TeamPlace | undefined, modes: readonly ModeView[]): { mode: ModeView; boss: BossView | null } | null {
  if (!place) return null;
  const mode = modes.find((m) => m.id === place.mode);
  if (!mode) return null;
  if (place.boss == null) return mode.custom ? { mode, boss: null } : null;
  const boss = mode.bosses.find((b) => b.id === place.boss);
  return boss ? { mode, boss } : null;
}

/** Same place: same mode and boss (a custom mode's own teams: no boss). */
export function samePlace(a: TeamPlace | undefined, b: TeamPlace | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.mode === b.mode && (a.boss ?? null) === (b.boss ?? null);
}

/** A boss's display name, its element added when another boss of the mode
 *  has the same name (« Skuld (light) »). */
export function bossLabel(boss: BossView, mode: ModeView): string {
  const twin = boss.element && mode.bosses.some((b) => b !== boss && b.name === boss.name);
  return twin ? `${boss.name} (${boss.element})` : boss.name;
}

/** One "Move to…" destination: a boss, or a custom mode itself. */
export interface MoveTarget {
  place: TeamPlace;
  /** « World Boss › Drakhan », « Arena ». */
  label: string;
  /** The group of the picker: the mode's name. */
  group: string;
}

/** Every place a team can move to, by mode (the tab's order). */
export function moveTargets(modes: readonly ModeView[]): MoveTarget[] {
  const out: MoveTarget[] = [];
  for (const m of modes) {
    if (m.custom) out.push({ place: { mode: m.id }, label: m.name, group: m.name });
    for (const b of m.bosses) out.push({ place: { mode: m.id, boss: b.id }, label: `${m.name} › ${bossLabel(b, m)}`, group: m.name });
  }
  return out;
}

/** `custom` with a new mode named `name`; null when the name is refused or a
 *  mode (game or custom) already has it. */
export function addCustomMode(custom: readonly CustomMode[], name: string, taken: readonly ModeView[], id: string, now: number): CustomMode[] | null {
  const n = validModeName(name);
  if (!n || taken.some((m) => m.name.toLowerCase() === n.toLowerCase())) return null;
  return [...custom, { id, name: n, bosses: [], createdAt: now }];
}

/** `custom` with a boss named `name` added to the mode `modeId`; null when the
 *  name is refused or the mode already has it. */
export function addCustomBoss(custom: readonly CustomMode[], modeId: string, name: string, id: string): CustomMode[] | null {
  const n = validModeName(name);
  const mode = custom.find((m) => m.id === modeId);
  if (!n || !mode || mode.bosses.some((b) => b.name.toLowerCase() === n.toLowerCase())) return null;
  return custom.map((m) => (m.id === modeId ? { ...m, bosses: [...m.bosses, { id, name: n }] } : m));
}

/** `custom` without the mode `modeId` (its teams fall to Unsorted). */
export function removeCustomMode(custom: readonly CustomMode[], modeId: string): CustomMode[] {
  return custom.filter((m) => m.id !== modeId);
}

/** `custom` without the boss `bossId` of the mode `modeId` (its teams fall to
 *  Unsorted). */
export function removeCustomBoss(custom: readonly CustomMode[], modeId: string, bossId: string): CustomMode[] {
  return custom.map((m) => (m.id === modeId ? { ...m, bosses: m.bosses.filter((b) => b.id !== bossId) } : m));
}
