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
  /** Why they are: a wave was won with a team nobody saw. Otherwise the game's
   *  own counts were read again during the Rift. */
  unseen: boolean;
  of: (uid: string) => number;
}

export function heroUsesOf(run: RiftWins | null, characters: readonly Character[], max: number): HeroUses | null {
  if (!run) return null;
  const won = new Map<string, number>();
  for (const heroes of run.won) for (const u of heroes) won.set(u, (won.get(u) ?? 0) + 1);
  const captured = new Map(run.before > 0 ? characters.flatMap((c) => (c.riftUses ? [[c.uid, c.riftUses] as const] : [])) : []);
  // More than full teams: some hero was read again since, their count already
  // has the waves won since. Fewer: waves won between the login and the file.
  // Teams of three can hide one in a sum that adds up: a hero with more wins
  // than there were waves, or more than the game allows, was read again too.
  const total = [...captured.values()].reduce((a, b) => a + b, 0), full = run.before * TEAM_MAX_MEMBERS;
  const reread = total > full || [...captured].some(([uid, n]) => n > run.before || n + (won.get(uid) ?? 0) > max);
  const whole = total === full && !reread;
  return {
    max,
    complete: whole && run.unknown === 0,
    unseen: run.unknown > 0 || total < full,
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

/** Why the counts are minimums, for the screen. */
export const usesDoubt = (uses: HeroUses): string =>
  uses.unseen ? "a wave of this Rift was won with a team Gear Solver didn't see" : "a hero's count was read again during this Rift";

/** The members of `team` who can't enter a wave any more. */
export const spentIn = (team: Pick<Team, "members">, uses: HeroUses | null): string[] =>
  uses ? team.members.map((m) => m.heroUid).filter((u) => uses.of(u) >= uses.max) : [];
