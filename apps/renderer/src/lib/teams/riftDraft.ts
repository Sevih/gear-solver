/**
 * Team drafts — Teams › Chaos Rift (sevih, 23/12): a team its boss refuses
 * (fewer heroes of an element than it asks for) is never saved. A new team, or
 * a saved one losing a hero the boss needs, waits as a draft until « Save
 * team »; the saved version doesn't move meanwhile. Every other place saves at
 * each change, as before.
 *
 * Pure module: no React, no storage.
 */
import type { ChaosRiftTable } from "@gear-solver/core";
import { addTeam, removeTeam, updateTeam, type Team } from "./teams.js";
import { samePlace } from "./teamModes.js";
import { CHAOS_RIFT_MODE, missingNeeds, needsText, type MissingNeed } from "./riftPlan.js";

/** What a team lacks to be saved where it is; [] when it can be. */
export type NeedsCheck = (team: Team) => MissingNeed[];

/** The check of the Chaos Rift bosses; without their table, nothing is refused. */
export function riftNeeds(table: ChaosRiftTable | null | undefined, elementOf: (uid: string) => string | null): NeedsCheck {
  return (team) => (table && team.place?.mode === CHAOS_RIFT_MODE && team.place.boss ? missingNeeds(table, team.place.boss, team, elementOf) : []);
}

export interface TeamStore { teams: Team[]; drafts: Team[] }

/** A draft as shown and saved: the filters and builds of the heroes the saved
 *  team still holds come from there (the Optimizer writes them to it). */
export function draftOver(draft: Team, saved: Team | undefined): Team {
  if (!saved) return draft;
  const of = new Map(saved.members.map((m) => [m.heroUid, m]));
  return { ...draft, members: draft.members.map((m) => { const s = of.get(m.heroUid); return s ? { ...m, filters: s.filters, build: s.build } : m; }) };
}

const put = (teams: Team[], team: Team): Team[] => (teams.some((t) => t.id === team.id) ? updateTeam(teams, team.id, () => team) : addTeam(teams, team));

/** A new team: saved at once, or a draft when its boss asks for heroes. */
export function createIn(store: TeamStore, team: Team, missing: NeedsCheck): TeamStore {
  return missing(team).length > 0 ? { ...store, drafts: put(store.drafts, team) } : { ...store, teams: put(store.teams, team) };
}

/** Team `id` (its draft when it has one) passed through `update`. The result
 *  is saved, or kept as a draft: when its boss refuses it, when it already was
 *  one, or when the saved team was refused. A move saves the team in its new
 *  place, or does nothing when that boss refuses it. */
export function editIn(store: TeamStore, id: string, update: (t: Team) => Team | null, missing: NeedsCheck): TeamStore {
  const saved = store.teams.find((t) => t.id === id), draft = store.drafts.find((t) => t.id === id);
  const current = draft ? draftOver(draft, saved) : saved;
  const next = current ? update(current) : null;
  if (!current || !next || next === current) return store;
  const refused = missing(next).length > 0;
  if (!samePlace(next.place, current.place)) return refused ? store : { teams: put(store.teams, next), drafts: removeTeam(store.drafts, id) };
  if (draft || refused || (saved && missing(saved).length > 0)) return { ...store, drafts: put(store.drafts, next) };
  return { ...store, teams: put(store.teams, next) };
}

/** « Save team »: the draft replaces the saved team; nothing while refused. */
export function saveDraft(store: TeamStore, id: string, missing: NeedsCheck): TeamStore {
  const draft = store.drafts.find((t) => t.id === id);
  if (!draft) return store;
  const team = draftOver(draft, store.teams.find((t) => t.id === id));
  return missing(team).length > 0 ? store : { teams: put(store.teams, team), drafts: removeTeam(store.drafts, id) };
}

/** Writes the two lists of a store that live apart. A change is worked out once,
 *  on what the change before it left, even when nothing was rendered between
 *  the two. The teams still go through their own updater: a pass may be
 *  writing builds. */
export function storeWriter(setTeams: (update: (teams: Team[]) => Team[]) => void, setDrafts: (drafts: Team[]) => void) {
  let latest: TeamStore = { teams: [], drafts: [] };
  return {
    /** What is on screen: called after each render. */
    sync: (store: TeamStore) => { latest = store; },
    apply: (step: (s: TeamStore) => TeamStore) => {
      const before = latest;
      latest = step(before);
      if (latest.drafts !== before.drafts) setDrafts(latest.drafts);
      if (latest.teams !== before.teams) setTeams((teams) => step({ teams, drafts: before.drafts }).teams);
    },
  };
}

/** Why the Optimizer, Build team and the Worklist wait; null when they don't. */
export function draftBlock(isDraft: boolean, missing: readonly MissingNeed[]): string | null {
  return missing.length > 0 ? `${needsText(missing)}: complete the team and save it first` : isDraft ? "Save the team first" : null;
}
