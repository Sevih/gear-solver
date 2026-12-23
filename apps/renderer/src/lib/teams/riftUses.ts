/**
 * How many waves of the Rift in progress each hero has won: two at most, then
 * they can't enter again until the next Rift (the client's
 * `GetRemainingCharacterUseCount`; a wave lost doesn't count).
 *
 * The capture's own counts date from the login, so the waves won since come
 * from the teams the plugin saw enter (`RiftWins`, 0.9.0+). They serve only
 * when the Rift began before the file does; when they don't add up to full
 * teams, or a wave was won with a team nobody saw, the counts are at least
 * what is shown.
 *
 * Pure.
 */
import type { Character, RiftWins } from "@gear-solver/core";
import { TEAM_MAX_MEMBERS, type Team } from "./teams.js";

export interface HeroUses {
  /** Waves a hero may win in one Rift. */
  max: number;
  /** False: every count is a minimum. */
  complete: boolean;
  of: (uid: string) => number;
}

export function heroUsesOf(run: RiftWins | null, characters: readonly Character[], max: number): HeroUses | null {
  if (!run) return null;
  const won = new Map<string, number>();
  for (const heroes of run.won) for (const u of heroes) won.set(u, (won.get(u) ?? 0) + 1);
  const captured = new Map(run.before > 0 ? characters.flatMap((c) => (c.riftUses ? [[c.uid, c.riftUses] as const] : [])) : []);
  // More than full teams: some hero was read again since, their count already
  // has the waves won since. Fewer: waves won between the login and the file.
  const whole = [...captured.values()].reduce((a, b) => a + b, 0) === run.before * TEAM_MAX_MEMBERS;
  return {
    max,
    complete: whole && run.unknown === 0,
    of: (uid) => {
      const before = captured.get(uid) ?? 0, since = won.get(uid) ?? 0;
      return whole ? before + since : Math.max(before, since);
    },
  };
}

/** « 1/2 »; « 1+/2 » and « ?/2 » when the count is a minimum. */
export function usesText(uses: HeroUses, uid: string): string {
  const n = uses.of(uid);
  return `${uses.complete || n >= uses.max ? n : n > 0 ? `${n}+` : "?"}/${uses.max}`;
}

/** The members of `team` who can't enter a wave any more. */
export const spentIn = (team: Pick<Team, "members">, uses: HeroUses | null): string[] =>
  uses ? team.members.map((m) => m.heroUid).filter((u) => uses.of(u) >= uses.max) : [];
