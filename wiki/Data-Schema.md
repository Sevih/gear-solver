# Data Schema (captured)

*Mirror of `docs/data-schema.md` (translated to English) — see the repo for the authoritative source.*

Decoding of the Outerplane server responses (`glb-game…:38001`).
Capture/decryption pipeline: [Capture Pipeline](Capture-Pipeline).
All responses: `{"msg":"<hex>"}` → hex → repeating-XOR
(`ASLDKGFJASPODIFJSOWEI`) → UTF-8 JSON.

For the **OptionID/ItemID/CharID → derived tables mapping** and the
**formulas** that consume this data: [Engine Reference](Engine-Reference).

---

## `/user/item` → `ItemList[]`

| Field | Semantics |
|-------|------------|
| `ItemUID` | unique instance id (string) |
| `CharUID` | UID of the equipped hero; `"0"` = free. Rewritten **locally** by the equipment-editing methods (`equipItem`/`unequipItem`, `packages/core/src/equip.ts` — see [Engine Reference §1.7](Engine-Reference#17-equipment-editing-packagescoresrcequipts)); nothing is sent to the game |
| `ItemID` | template id → `data/derived/equipment.json` (slot, setId, grade, image, effectIcon, classLimit, …) — the domain field `GearPiece.rarity` is mapped from `grade` by `parse.ts` |
| `BreakLimitLevel` | breakthrough T0–T4 |
| `SmeltingCount` | number of reforges already spent |
| `SingularityLevel` / `Step` | Singularity Ascension (+11→+15) |
| `SpecialOptionID` | singularity unique option (client 1.4.23; `SingularityOptionID` in older captures, read as a fallback). On a Chaos module it is the module's Unique Effect, never a singularity option |
| `SelectOptionNum`, `DurabilityUseCount` | client 1.4.23 (Chaos option change, a Chaos piece's durability): not read |
| `IsLock` | 1 = locked piece |
| `Exp` | accumulated XP — resolved into `enhanceLevel` via the `ItemEnchantTemplet` curve (`slot\|grade\|star` of `enhance.json`), each threshold scaled by the template's `enchantCostRate` when `equipment.json` carries one (see below) |
| `OptionList[]` | main stat OptionIDs (1-2 entries) |
| `SubOptionList[]` | substats: `{OptionID, Level, BaseLevel}` |

**Special enchant cost rate (`equipment.json › enchantCostRate`)**:
`ItemTemplet.ItemEnchantCostRate`, in ‰ of the curve, omitted when 0. The client
computes each threshold as `RequireExp(column, rate)` = `(int)((float)threshold ×
((float)rate × 0.001f))` (float32, truncated; the raw curve for a rate ≤ 0);
`levelFromExp` (`parse.ts`) does the same through `Math.fround`. 27 templates carry
it as of patch 1.11.601: Festival 5★ weapons and accessories (645-649, 1653-1657)
and "Settlement" 6★ pieces (9950001-9950016) at 300, the beginner weapon 650 at 500.
A Festival weapon at Exp 3,750 is +10 (raw curve: +6).

**Gear vs stackable item**: `isGear(item, game)` returns true iff
`game.equipment[ItemID]` exists under one of the engine's 8 slots (weapon …
boots, exclusive, ooparts), or the `ItemID` is a Chaos reactor or module of
`chaos-equipment.json` (`chaosSlotOf` → slot `chaosReactor` / `chaosModule`).
Stackables (orbs / materials) and Astral Prisms are dropped; without
`chaos-equipment.json` (a cache synced before the table, an optional file) the
Chaos equipment is too, as before. A Chaos piece `equipment.json` listed under
another slot stays out. Without game data, the fallback keeps any item with a
non-empty `SubOptionList`: the wire doesn't carry the item type, so a Chaos
piece with prism slots passes, of unknown slot like every other piece.

**Chaos equipment (client 1.4.23)**: no enhance, no breakthrough; a line is
worth its table value (`CItemMainOption.OptionValue` = `trunc(f32(1 + 0 + 0) × v
× f32(1 + 0))`), and `CStatValue.SetItemOptionsValue` adds a reactor's lines to
`ItemOptionValue` / `ItemOptionValueRate` like any main stat (except in PvP /
RTA, `IsChaosGrowthExcludedContent`, a context the tool doesn't have).
- Reactor: one main per `OptionList` id (one `MainOptionGroupID` group per slot,
  `chaos-equipment.json › reactors[id].slots`). Stat line → `options.json`; ELEM
  line (`IOT_BUFF`) → `buffs.json`, `combatOnly` (TARGET_ELEMENT condition,
  `targetElement`; never read the element from the `buffId`: the `…_DARK_…`
  buffs carry CET_LIGHT and vice versa).
- Module: `SpecialOptionID` → `chaos-module-options.json` (`effect`, `level`,
  1 = the strongest) in `GearPiece.chaosEffect`. Its `BT_STAT_PREMIUM` part
  (unconditional, on self: only UO_MODULE_DEFFENDER_02 at 1.11.802) is also a
  `fromBuff: true, source: "chaosModule"` main (the client feeds Chaos item buffs
  to `SetBuffPremiumValue`); the rest is a combat effect, described only.
- A Chaos piece's `SubOptionList` holds its Astral Prisms, in `GearPiece.prisms`
  (`chaos-equipment.json › prisms` → a `buffs.json` buff, level = the number of
  prisms of the same element on the piece, at least 1, `CItem.GetPrismBuffLevel`).
  Never on the sheet: BT_STAT_SINGULARITY / CHAOS_LIFT / WORLD_BOSS apply in their
  dungeon mode only (`CBuff`); shown "Singularity only"… No subs; the solver never
  touches them, they follow their piece.
- The solver picks one reactor and one module per solve (`lib/chaos/chaosPick.ts`,
  `PrecomputedSolveContext.chaos`) and puts them in every build, out of
  `pieceUids` (`SolveBuild.chaosUids`); a preset, read on its 8 slots, is
  evaluated with the ones the hero wears (`presets/evaluate.ts`).

### Substats / gems

- `Level` = number of procs **above** the initial tick; total ticks = `Level + 1`,
  displayed in-game as `LV (Level + 1)` (validated: Surefire +15 `L3` → `LV4` = 4 ticks;
  Fine Sword +0 `L0` → `LV1` = 1 tick — cf. `parse.ts` `totalTicks = Level + 1`).
- `BaseLevel` = initial yellow ticks. **Reforge ticks = `Level − BaseLevel`.**
- Resolved value = `(Level + 1) × per-tick value` (from `ItemOptionTemplet.v`,
  divided by 10 if percent display).
- `OptionID = 0` = padding (skipped).
- OptionID unknown to the game data: line left out, as the client does
  (`CItem.InitializeOptionData` skips a line without an `ItemOptionTemplet`).
  Without game data, every line stays a 0 placeholder that keeps its ticks.
- **For Talisman/EE**: `SubOptionList[i]` = OptionID of the gem socketed at
  slot `i`. Convention `gemSlots: number[]` length 5 (`0` = empty slot,
  5th gated by `enhanceLevel ≥ 5` in-game).
- **A gem line is worth its fixed value, whatever its `Level`** (1 tick, 0
  reforges). The client computes a line as `min(OptionValue + Level × OptionFactor,
  OptionMaxValue)` (`CItemSubOptionData`) and the gem templets (15001..15054) have
  no `OptionFactor`, with `OptionMaxValue` = `OptionValue`. The wire still carries
  a `Level` 0, 1 or 2 on those lines (copied from the gem stack): read as ticks, it
  counted a 2.5 % EFF gem as 7.5 %. A line is a gem when its OptionID is in
  `gems.json`.

### Main stat

`OptionList[]` carries 1-2 OptionIDs. Resolved via `resolveStat(optionId, 1, game.options)`:
- IOT_STAT (direct option) → flat or percent depending on `ap` (OAT_ADD vs OAT_RATE)
  and the stat (CRC/CHD/DMG are percent even in OAT_ADD).
- IOT_BUFF (Talisman) → indirection via `BuffTemplet[buffId][enhanceLevel]`
  to get the row matching the piece's level.
- Singularity (`SpecialOptionID`, or `SingularityOptionID` before client
  1.4.23) → added as `fromBuff: true, source: "singularity"`, on a piece of one
  of the 8 slots only (never on a Chaos module).
- EE level-gated passives (`game.eePassives[ItemID]`) → added when
  `levelThreshold <= 1 || enhanceLevel >= levelThreshold` (a threshold-1
  passive is always on once equipped, even at +0 — cf. `parse.ts`),
  `source: "eePassive"`.
- EE Hit AP / Kill AP line (the client's `m_ExclusiveStatOption`, set once
  `enhanceLevel > 0`) → the `options.json` row of the EE's main OptionID (its
  `MainOptionGroupID` is the EE's own id, one row per group) carries, beside its
  `buffId`, `st` (`ST_HIT_AP` or `ST_KILL_AP`), `ap` (`OAT_ADD`), `f`
  (`OptionFactor`) and `max` (`OptionMaxValue`); value `min(enhanceLevel × f, max)`
  (Hit AP ×1 cap 10, Kill AP ×2 cap 20; one Kill AP EE ×1 cap 10). Added as
  `source: "option", combatOnly: true`: shown on the EE card, off the sheet and
  the CP (the client counts neither). A table without these fields (before
  outerpedia A89) yields no line.
- Weapon / accessory unique passive that hits the sheet
  (`game.equipmentPassives[ItemID].statsByTier`) → the tier
  `min(breakthrough, length − 1)`, each entry resolved by `resolveOption`, added as
  `fromBuff: true, source: "uniquePassive"` (hidden from the display: the passive
  text already says it).

Main scaling for non-talisman pieces: see [Engine Reference §1.3](Engine-Reference#13-parse-packagescoresrcparsets).

---

## `/user/character` → `CharList[]`

Per character: `CharUID, CharID, TransStar (stars), CostumeID, LevelMaxStep,
IsLock, Exp, FusionCharID`. The skill levels are **flat top-level
fields**: `First, Second, Ultimate, ChainPassive` (no `Skills` wrapper,
cf. `parse.ts` which reads `c.First` … `c.ChainPassive`).

**Equipped slots**: `SlotList` exists in the payload but its **shape is TBD
(undated)** and is **never read** — "equipped-by" is derived directly
from each item's `CharUID` (`parse.ts`: `equippedBy = CharUID === "0" ? null : CharUID`).

**Presets**: `PresetList` lives in **`/user/item`** (not `/user/character`) —
an array of `{PresetType, Num, Name (base64), ItemUIDList[8 or 10], Favorites}` (full shape
in `raw.ts` `RawPreset`; the parser reads `Num` (→ `Preset.num`), `Name`, `ItemUIDList`, `Favorites`
(≠ 0 → `Preset.favorite`, the Presets tab's ★) and `PresetType` (→ `Preset.presetType`, 1 = Master League)).
`PresetOrderList`, next to it, carries the order the player gave in the game's editor:
`[{ PresetType, SortOrder: [{ Num, SortOrder }] }]` (`RawPresetOrder`, shape read from the decompiled client,
not seen in a capture yet) → `Preset.sortOrder` (0 without an entry), sorted by `comparePresets`.
Order of the 8 slots: Weapon, Accessory, Helmet, Armor, Gloves, Boots, EE, Talisman. Since client
1.4.23 the list holds 10, the Chaos reactor and module after the 8 (`CCharacterData.EquipSlotOrder`):
the parser keeps the first 8 (`PRESET_GEAR_SLOTS`), so `Preset.itemUids` always has 8 entries.
Names are base64-encoded UTF-8 (cf. `decodeBase64Utf8` in `parse.ts`).

---

## Other captured endpoints

`/user/asset` (currencies), `/user/info`, `/user/lobby`, `/user/etc`,
`/item/customInfo`, `/archive/info` (codex level), `/gift/info` (geas
node levels per account).

---

## Re-capture cycle after a game patch

1. Outerpedia side: `datagen:build` + `promote` regenerate `data/generated/solver/*.json`
   (the `solver` generator there carries the old local `build.mjs`/`calc-stats.mjs` distillation).
2. `npm run data:sync` copies those artifacts into `data/derived/*.json` (including
   `version.json` `{ schema, resVersion, hash, builtAt }` — the `hash` only changes if the
   data actually moved; `resVersion` is the game tables' version). Shown in Settings › Data & updates.
3. Re-capture the account if the version has changed (play to the lobby with the plugin).
4. Green tests (`npm test --workspaces`).
5. Re-validate the stat-locks via the app's debug toggle, refresh the
   snapshots in `data/stat-locks.json` if necessary.

**Core passive per tier (`characters.json`).** Each fused character's `ingredients`
carry `corePassiveByFusion` (added by outerpedia, `schema` still 1):
`{ "1": …, "5": … }`, all five keys always present, each block a `StatBlock` plus
`spdPct` (the `OAT_RATE` speed in raw % points, 4.3 = +4.3%; `spd` there is flat only),
zeroed when the tier has no sheet buff. `composeCharStats` takes the captured tier's key
(`Character.fusionLevel`), the highest when the tier is unknown, and applies `spdPct` as a
rate on the total speed (cf.
[Engine Reference §1.4](Engine-Reference#14-compose-no-gear-packagescoresrccompose-statsts)).
Typed optional in `CharacterIngredients`: an older cache lacks it and the composer then
falls back to the legacy `corePassive` (a single block at max level, speed pre-baked as
flat), which contract format 2 drops.

**Skill factors (`characters.json`).** `bestSkill` `{ slot, burst?, factor,
unresolvedHits? }`: the strongest skill hit (S1/S2/S3 at max level, bursts included),
`factor` in ‰ of the damage stat; it scales the per-hit ratings `dmg`/`mcd`. Next to it,
`rotation` `{ factorPerTurn, cycle, uses: { S1, S2, S3 }, approx? }` (added by outerpedia,
additive, `schema` unchanged): the per-turn average, in ‰, of the factor played when the
hero casts the strongest ready skill every turn (S3 > S2 > S1, the game's
`Cool`/`StartCool` cooldowns, no bursts, AP or DoTs), over a `cycle`-turn cycle in which
each skill is cast `uses[S]` times; `approx` when a hit chain is unresolved. It scales the
per-turn ratings `dmgs`/`mcds` (cf. [Engine Reference §2.3](Engine-Reference#23-cheap-ratings-ratingstscomputecheapratings)). Typed
optional in `CharacterDef`: an older cache lacks it and the app then falls back to
`bestSkill`. `rotation.factors` `{ S1, S2, S3 }` (optional) is each skill's own factor, in ‰.

**What attacks carry (`characters.json`).** `kitPen`, `kitDmg` `{ id, value, skills?, shared?, target?,
state?, minStars?, minFusion?, per? }[]` and `eePen`, `eeDmg` (with `levelThreshold` in place of `minStars`): PEN, or damage
added to the rate, in ‰, on the attacks of `skills` (`S1`–`S3`, `B1`–`B3`; absent = all). Two entries of
one `id`, or two `shared`, don't add up. `target` is what the enemy must be (`boss`, `element`, `class`,
`weak`, `singularity`, `irregular`, `broken`); an entry with a `state` counts once its box is ticked under
Target; `per: "missing_ally"` makes `value` count once per ally missing, a number given there (0 to 3);
`per: "missing_enemy"` once per enemy missing (4 − the boss's `enemies`), on the attacks that hit all, past the rate's floor;
`per: "own_stack"` once per stack the hero has, given there (up to `max`, 10 if absent); `per: "hero_buffs"`, `hero_debuffs`,
`team_buffs`, `target_buffs` or `target_debuffs` once per buff or debuff, a number given there, plus for the target the boss's
`buffs` (`boss-targets.json`) and the debuffs the attack puts on itself (`ownDebuffs` `{ S1…B3: type[] }` on the hero, and in
`form`), but for the types the boss is `immune` to;
`cap` bounds what such an entry adds, in ‰; « per buff on the team » also counts the buffs put on when the attack starts:
the build's +15 bonuses that work against the boss, and the Quirks of `damage-nodes.json` `launch` (by Gift id: `buff`, `hero?`,
`when?: advantage`) the account has taken;
`minFusion` is the Core Fusion level it needs. An entry with a field or a condition the app doesn't know is left out. `advantage` and `eeAdvantage` (same shape, no
`value`) are the attacks that always have the element advantage. `trust` `{ stat, steps: [level,
value][] }` is the hero's affinity stat, counted in a fight only. `giftInfusion` is the damage, in ‰, the
day's Quirk Infusion adds for this hero. `attackRange` says how many enemies each attack hits (`ALL`,
`SINGLE`, or two). `form` is the kit of a hero who transforms in a fight: it replaces `dmgSec`, `kitDmgSec`,
`kitPen`, `kitDmg`, `advantage`, `bestSkill`, `rotation` and `attackRange`, one it lacks counting as none. All
are optional. In `chaos-module-options.json`, a combat effect's `skills`, `dualOnly` and `condStat` say which
attacks it works on and which stat it compares; in `boss-targets.json`, `atk`, `eff` and `hp` are the boss's (`hp`: its Max HP in
the fight, the width of the rank's band), `enemies` how many there are in its wave, itself included.

**World Boss and Guild Raid (`boss-targets.json`).** `modes["world-boss"]` and `modes["guild-raid"]` hold one entry per
fight, not per boss: `place` is the boss of `team-bosses.json`, with `name`, `league` and `phase` (World Boss) or `role`
`main` / `sub` (Guild Raid); `tiers` go by rank or stage, the hardest last. `geas` `[{ id, desc: { en }, passives }]`: those
that can be taken. A passive may also have `effect` `chc_rate` (‰ of the hero's CHC), `pen`, `atk`, `hp`, `hero_def`, `eff` (‰), `eff_flat` (points) or
`advantage`, `each { class | element, max }` (once per member, for all), `skills`, `range` `all` / `single`, `when`
`advantage` / `equal` / `disadvantage`, `needs { class }`, `turns` (of the state), `per: "target_debuffs"`. `uncounted`
`[{ element?, class?, what: { en } }]` on a boss: shown to the player for these heroes, never counted. A passive with a field or a value the app
doesn't know is left out. `statImmune` (`ST_DEF`…, all modes) lists the stats no debuff lowers on the boss; absent, none.

**Chaos Rift (`chaos-rift.json`, optional).** `heroUses` (waves a hero can play in one Rift), `depthsGauge`, `entries { daily,
buy, price }`, `tiers[tier]` (rewards, ‰), `effects[id] { desc: { en }, icon }`, `bosses[id] { needs: [{ element, count }] }`
(at least that many) and `draws[number]`: the fights offered, `{ wave, boss, effects, gold, items: [{ id, count }], dropUp? }`,
amounts at 100 %. Bosses are those of the `chaos-rift` mode of `team-bosses.json`. Absent, there is no Rift plan.

**Unique effects (`gear-effects.json`, optional).** By a weapon's or an accessory's `setId`, a list of `{ buff, effect, apply,
values, skills?, range?, to?, scale?, per?, notCritical?, target?, state?, trigger?, turns?, chances?, cooldowns?, stacks?,
tooltipId? }`. `values` holds the value at each breakthrough (0 to 4), in ‰ (`mult`: ×1000). `effect` is `dmg`, `atk`, `def`,
`spd`, `chc`, `crit_dmg`, `pen`, `eff`, `dmg_red` or `marked`; `to` `team` (the wearer), `others` (the allies but the wearer,
never counted) or `target` (the boss); `scale { of: target, stat: hp / atk / eff, cap }` makes it ⌊stat × value / 1000⌋ ‰, at most
`cap`; `per` `lost_hp` or `hero_buffs`; `target { broken, irregular }` what the boss must be; `state { en }`, `trigger`, `stacks`
and `tooltipId` (the game's named effect, which doesn't add up with itself) are asked under Target. An entry with a field or a
value the app doesn't know is left out. Absent, no unique effect is counted.

**Stat-driven damage (`characters.json`).** `kitDmgSec` `{ stat, ratio, skills?, minStars? }[]`: the
kit's buffs that add min(stat × ratio, 1000) ‰ to the damage rate, one entry per buff, never summed
(the cap is per buff). `skills` (`S1`, `S2`, `S3`, `burst`): the only skills it applies to, absent =
all. `minStars`: the `transcendByStar` key it needs. `eeDmgSec` is the same for the hero's EE, plus
`levelThreshold` as in `ee-passives.json`. Both are optional: an older cache lacks them, and the app then
reads `dmgSec` `{ stat, ratio }[]` (the highest ratio per stat), kept for the versions up to 2.7.0 and
never read beside `kitDmgSec`.

**Set levels (`sets.json`).** Each `levels[]` entry carries, next to `p2` / `p4` /
`p2_desc` / `p4_desc`, two fields added by outerpedia (`schema` still 1):
`breakLimitCounts` (`number[]`, the breakthroughs that give a piece this level; today
`[0,1,2,3]` at level 1, `[4]` at level 2, `[]` on unique-option groups) and
`ignoreLowSet` (`boolean`, true when this row, read for the 4pc, drops the 2pc). Typed
optional in `SetLevel` (`core/gamedata.ts`): an older cache lacks them and `wornSetRows`
(`core/set-level.ts`) then falls back to the former rule (cf.
[Engine Reference §2.6](Engine-Reference#26-set-bonuses-composebuildtscomputesetbonuses)).

**Set combat effects (`sets.json`).** Each `levels[]` entry also carries
`combatEffects: { p2, p4 }` (added by outerpedia, `schema` still 1), always present:
`null` when the tier has no `IOT_BUFF` effect, otherwise a list of
`{ buffId, type, st?, ap?, v?, target, cond? }` in the game's raw enums (`v` raw and
signed, ‰ for a rate; absent on `BT_IMMUNE`). The client puts them in
`m_ItemSetBuffTempletList`, off the sheet: **display only**, never read by the sheet nor
the CP (Fortification, Revenge, Patience, Pulverization, Immunity, Swiftness, Weakness,
Augmentation). The lost-HP effects (`BT_STAT_OWNER_LOST_HP_RATE` / `_HALF` of Revenge,
Patience and Swiftness) also get their value at 50 % HP in the Optimizer's "@50%" columns,
outside the sheet, Score, filters and CP
([Engine Reference §2.6](Engine-Reference#26-set-bonuses-composebuildtscomputesetbonuses)). Typed `SetCombatEffect`, optional in `SetLevel` (`core/gamedata.ts`): an
older cache lacks it. The app shows it as a "combat" pill after the prose (Optimizer
Effects panel, piece detail), worded by `combatEffectLines`
(`renderer/src/lib/setCombatEffects.ts`); `wornSetRows` reads on it the combat-effect 4pc
of the `ignoreLowSet` rule (`p4_desc` as fallback without the field).

**Unique passive stats (`equipment-passives.json`).** Next to `textByTier`, a weapon or
accessory entry with a buff that hits the sheet (sheet buffs, hidden ones included)
carries `statsByTier` (added by outerpedia, `schema` still 1): indexed like `textByTier`
(index = breakthrough 0 to 4, the client takes the buff at level 1 + breakthrough), each
tier a list of raw `{ st, ap?, v }` (`OAT_RATE` in ‰, sign kept). Today 16 items:
Phantasm Necrosis (`ST_SPEED OAT_RATE −300` on all five tiers) and Briareos's Ambition
(`ST_BUFF_RESIST OAT_RATE` 200 → 400). Typed optional in `EquipmentPassive`
(`core/gamedata.ts`): when absent the piece keeps its mains; read by `parseGearPiece`
(cf. [Engine Reference §1.3](Engine-Reference#13-parse-packagescoresrcparsets)).

When the data loads (`refreshInventory`, `App.tsx`), the `version.json` `hash` is compared to the
last one seen (`gs.data.hash`, localStorage): on a change, `reconcileDataHash`
(`apps/renderer/src/lib/storage/dataHash.ts`) removes from the filter sets and the per-hero filters
the set ids and effect keys the new data no longer knows, deleting nothing else; saved builds are
left untouched. With the same `hash` as the previous import, the tables already loaded are kept
(`keptGameData`, `data.ts`): only the captured account is read again.

**Optional table `items.json`.** The non-gear items (materials, currencies, consumables…):
`{ "<ItemID>": { name, icon, itemType, itemSubType, grade, canSell, sellPrice } }` (`name` /
`icon` null when the game gives none, `itemType` / `itemSubType` / `grade` the raw game enums,
`sellPrice` in gold). Listed in `solver-files.json` and in `solver-files-optional.json`
(`apps/desktop/src/`): until outerpedia publishes it, the app's sync (checkout or repo, a 404
only) and `data/sync.mjs` skip it with a log line and deliver the other tables; once
published it is delivered, and refused, like the others (broken JSON, any other download
failure). A cache without it still counts as complete. The renderer loads it as `game.items`
(`ItemsTable`, `core/gamedata.ts`), `{}` on a 404; `itemNameOf(game, id)` /
`itemLabel(game, id)` (`apps/renderer/src/data.ts`) return the name, or null / `item <id>`.
