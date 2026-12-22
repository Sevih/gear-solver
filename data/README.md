# data/

Static game data the engine needs, independent of any account.

## Pipeline

The distillation pipeline lives in the **outerpedia repo** (`datagen/generators/solver.ts`,
a faithful port of the old local `build.mjs` + `calc-stats.mjs`): outerpedia reads the raw
game tables and emits the 21 compact solver artifacts at `data/generated/solver/*.json`
(committed there, promoted with the rest of `data/generated/`).

```
outerpedia datagen (solver generator)
  └─ <outerpedia>/data/generated/solver/*.json     20 ready-to-consume tables
      ├─ data/sync.mjs   →  data/derived/*.json    committed mirror (this repo),
      │                                            also run daily by data-sync.yml (PR)
      └─ data-sync.ts    →  app runtime cache      packaged app, via GitHub CDN
```

- **`sync.mjs`** — copies the artifacts from the local outerpedia checkout into
  `data/derived/` (`npm run data:sync`), re-serialized compact. Run after a game patch
  (once outerpedia's `datagen:build` + `promote` ran). The `data-sync.yml` workflow also
  runs it every day at 09:00 UTC against a fresh checkout of the public `Sevih/outerpedia`:
  when `data/derived/` or `apps/desktop/src/game-client.json` changed, it runs typecheck and
  tests, then opens a `data-sync/<resVersion>-<hash>` PR (never merged automatically).
  The release (`scripts/release.mjs`) still runs its own sync.
- **`data/derived/*.json`** — versioned and committed; consumed by `packages/core`
  via the `GameData` interface (`packages/core/src/gamedata.ts`). Ships in the
  installer as the first-launch seed; the packaged app then re-downloads the same
  artifacts from the public `Sevih/outerpedia` repo at launch (SHA-gated, see
  `apps/desktop/src/data-sync.ts`) so it follows game patches without a new build.
- **`version.json`** — `{ hash, builtAt }` stamped by the generator; the hash only
  changes when the derived content actually changed (cache-invalidation key,
  shown in Settings → Data).

## Key derived files

- **`equipment.json`** — `ItemID` → `{ slot, grade, star, classLimit, setId,
  armorSetId, name, mainGroup, subGroup, image, effectIcon, armorSetIcon, class }`.
  Main stats are **not** stored here — they're resolved at parse time from the
  item's `OptionList` via `options.json` / `buffs.json` / `enhance.json`.
- **`options.json`** — `OptionID` → stat type + per-tick value (IOT_STAT), or a
  `buffId` indirection (IOT_BUFF) resolved per enhance level through `buffs.json`.
- **`enhance.json`** — main-stat scaling constants + per-(slot, grade, star)
  cumulative Exp curves, plus the gem-slot (`gemSlots`) and reforge-budget
  (`reforge`) rules read by `gameRulesOf` (`packages/core/src/rules.ts`).
- **`progression.json`** — `evoUnlockLevel`: EvolutionLevel row → character level
  it unlocks at (`gameRulesOf`; optional, a cache without it falls back to the
  built-in rules).
- **`characters.json`** — per-hero identity, stat ingredients and the damage-model
  hints: `dmgStat` / `dmgSec` / `noCrit`, plus `bestSkill` = the strongest S1/S2/S3 hit's
  total factor (‰, max level, bursts included) that scales the Builder's Dmg columns.
- **`team-bosses.json`** (optional) — the Teams tab's game modes and their bosses:
  `modes[] { id, name, icon, bosses[] { id, name, element?, image, windows[] { start, end } } }`,
  `icon` / `image` paths under the image root without extension, `end` exclusive. Absent, the
  tab shows the custom modes and the unsorted teams only.
- **`chaos-rift.json`** (optional) — Chaos Rift's draws and rules, for the Rift plan of the Teams tab (wiki's Data Schema).
- **`boss-targets.json`** (optional) — what the Optimizer's Target reads, per mode (`modes["dimensional-singularity"]`, `"world-boss"`, `"guild-raid"`; the last two by fight, see the wiki's Data Schema):
  `exBuffs[id] { value, element?, class? }`, `bosses[id] { element, tiers.SSS / tiers.EX { def, dmgRed, offElement?, exBuff? },
  passives[] { id, effect: dmg / crit_dmg / chc / def, value, class?, element?, team?, state?, stacks?, per?, unless? } }`, all in
  ‰; `dmgRed` includes the rank's, `team.count` is exact and counts the hero. Tiers may carry the boss's `atk`, `eff` and `hp`,
  a boss `enemies` (its wave, itself included) and `buffs` (those it always has that the game counts), `immune` (the types it is immune to). Absent, there is no Target button.
- **`gear-effects.json`** (optional) — the unique effects of weapons and accessories by `setId`, counted against a Target
  (details in the wiki's Data-Schema). Absent, none is counted.
- **`damage-nodes.json`** (optional) — the damage of the Geas and Personal Gift nodes, off the sheet, read against a
  Target: `geas` / `personalGift` `[node] { values[] (‰ by level, from 1), hero? { element?, class? }, when?: advantage /
  boss / break }`. Absent, it isn't counted.
- **`hero-growth.json`** (optional) — what raising a hero costs, for Heroes › Progress: `limitBreak` by
  `<star>_<element>`, `skillUpgrade` by base star (one skill), `ee`, `transcend` (`overrides[id] ?? byStar[star]`),
  `fusion`, `xpFood`, `gifts` (matched to a hero's `gift`, `preferredGiftBonus`). Absent, no cost is shown.
- **`chests.json`** (optional) — inventory chests leading to those items: `mode` `choice` / `all` / `random`,
  `items`, `gold` (always given), `assets`, `draws`. A drawn content is never counted.
- Plus sets, gems, passives (equipment / multi-tier / EE / singularity),
  characters, and the exp / trust / codex curves.

Field semantics: [../docs/data-schema.md](../docs/data-schema.md).

## Wiki oracle

`npm run oracle:wiki -- --out <outerpedia>/src/lib/data/fixtures/gear-solver-oracle.json`
writes, for every character of `characters.json`, the no-gear sheet computed by
`composeCharStats` at the levels the wiki shows (1, the evolution rungs, 100, 105,
110, 120): `white` (base + evolution) and `full` (every permanent layer at max),
with this repo's commit and the data `version.json` as provenance. outerpedia
cannot import this code; its `gear-solver-oracle.test.ts` compares the wiki's
"Base Stats" sheet to that snapshot. Re-run it after a formula change here or a
data sync that touches characters.
