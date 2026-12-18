/**
 * Personal Gift in Heroes › Progress: where each node of a hero stands, and
 * the level it aims for. The maximum is the three trees, every node at its
 * last level (sevih, 18/12: 75 levels); the player leaves trees or nodes out
 * (`heroGoals.ts › gift`). A secondary node can't pass its main node
 * (`limitedBy`): with the main node left out, it aims for the main node's
 * present level.
 */
import type { PersonalGiftNodeCost } from "@gear-solver/core";

export interface GiftNodeState {
  id: string;
  name: string;
  tree: string;
  main: boolean;
  now: number;
  /** The node's last level. */
  max: number;
  /** The level aimed for; `now` when left out. */
  goal: number;
  excluded: boolean;
}

/** `levels`: the hero's node levels (`Character.personalGift`, absent = 0);
 *  `out`: the trees and node ids left out. Table order. */
export function giftNodes(
  nodes: readonly PersonalGiftNodeCost[],
  levels: Readonly<Record<string, number>> | undefined,
  out: ReadonlySet<string>,
): GiftNodeState[] {
  const max = (n: PersonalGiftNodeCost) => n.levels.reduce((m, l) => Math.max(m, l.level), 0);
  const nowOf = (id: string) => levels?.[id] ?? 0;
  const off = (n: PersonalGiftNodeCost) => out.has(n.tree) || out.has(n.id);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const goalOf = (n: PersonalGiftNodeCost): number => {
    if (off(n)) return nowOf(n.id);
    const bound = n.limitedBy ? byId.get(n.limitedBy) : undefined;
    const cap = bound ? goalOf(bound) : Number.POSITIVE_INFINITY;
    return Math.max(nowOf(n.id), Math.min(max(n), cap));
  };
  return nodes.map((n) => ({
    id: n.id, name: n.name, tree: n.tree, main: n.main,
    now: nowOf(n.id), max: max(n), goal: goalOf(n), excluded: off(n),
  }));
}

/** The trees' names, as outerpedia's growth guide gives them. */
export const TREE_LABEL: Readonly<Record<string, string>> = { attack: "Offense", defense: "Defense", assistance: "Support" };
