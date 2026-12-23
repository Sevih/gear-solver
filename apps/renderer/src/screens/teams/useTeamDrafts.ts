/**
 * The teams of the tab and their drafts (`lib/teams/riftDraft.ts`). The drafts
 * live in the session: they outlast a change of boss, screen or tab, not the
 * app's closing.
 */
import type { Dispatch, SetStateAction } from "react";
import { useSessionState } from "../../hooks/usePersistedState.js";
import { parseTeams, serializeTeams } from "../../lib/storage/teams.js";
import { removeTeam, type Team } from "../../lib/teams/teams.js";
import { createIn, draftOver, editIn, saveDraft, type NeedsCheck, type TeamStore } from "../../lib/teams/riftDraft.js";

const CODEC = { serialize: serializeTeams, deserialize: parseTeams };

export function useTeamDrafts(teams: Team[], onTeamsChange: Dispatch<SetStateAction<Team[]>>, missing: NeedsCheck) {
  const [drafts, setDrafts] = useSessionState<Team[]>("gs.teams.drafts", [], CODEC);
  // Each half goes through its own updater: a pass may be writing builds.
  const apply = (step: (s: TeamStore) => TeamStore) => {
    onTeamsChange((ts) => step({ teams: ts, drafts }).teams);
    setDrafts((ds) => step({ teams, drafts: ds }).drafts);
  };
  const draftOf = (id: string) => drafts.find((d) => d.id === id);
  return {
    drafts,
    isDraft: (id: string) => !!draftOf(id),
    /** `list` with its drafts in place, the new teams of `isHere` first. */
    shown: (list: readonly Team[], isHere: (t: Team) => boolean): Team[] => [
      ...drafts.filter((d) => isHere(d) && !teams.some((t) => t.id === d.id)),
      ...list.map((t) => { const d = draftOf(t.id); return d ? draftOver(d, t) : t; }),
    ],
    create: (team: Team) => apply((s) => createIn(s, team, missing)),
    edit: (id: string, update: (t: Team) => Team | null) => apply((s) => editIn(s, id, update, missing)),
    save: (id: string) => apply((s) => saveDraft(s, id, missing)),
    discard: (id: string) => setDrafts((ds) => removeTeam(ds, id)),
  };
}
