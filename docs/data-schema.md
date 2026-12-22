# Data schema (captured)

Décodage des réponses du serveur Outerplane (`glb-game…:38001`).
Capture : plugin BepInEx du client Steam, [tools/capture-steam/README.md](../tools/capture-steam/README.md).
Toutes les réponses : `{"msg":"<hex>"}` → hex → repeating-XOR
(`ASLDKGFJASPODIFJSOWEI`) → UTF-8 JSON.

Pour le **mapping OptionID/ItemID/CharID → tables dérivées** et les
**formules** qui consomment ces données : [reference.md](reference.md).

---

## `/user/item` → `ItemList[]`

| Champ | Sémantique |
|-------|------------|
| `ItemUID` | id d'instance unique (string) |
| `CharUID` | UID du héros équipé ; `"0"` = libre. Réécrit **localement** par les méthodes d'édition d'équipement (`equipItem`/`unequipItem`, `packages/core/src/equip.ts`) — voir [reference.md §1.7](reference.md#17-édition-déquipement-packagescoresrcequipts) ; rien n'est envoyé au jeu |
| `ItemID` | template id → `data/derived/equipment.json` (slot, setId, grade, image, effectIcon, classLimit, …) — le champ domaine `GearPiece.rarity` est mappé depuis `grade` par `parse.ts` |
| `BreakLimitLevel` | breakthrough T0–T4 |
| `SmeltingCount` | nombre de reforges déjà spent |
| `SingularityLevel` / `Step` | Singularity Ascension (+11→+15) |
| `SpecialOptionID` | option unique de singularité (client 1.4.23 ; `SingularityOptionID` dans les captures plus anciennes, lu en repli). Sur un module Chaos, c'est l'Unique Effect du module, jamais une option de singularité |
| `SelectOptionNum`, `DurabilityUseCount` | client 1.4.23 (changement d'option Chaos, durabilité d'une pièce Chaos) : non lus |
| `IsLock` | 1 = pièce verrouillée |
| `Exp` | XP cumulée — résolue en `enhanceLevel` via la courbe `ItemEnchantTemplet` (`slot\|grade\|star` d'`enhance.json`), chaque seuil mis à l'échelle par l'`enchantCostRate` du modèle quand `equipment.json` en porte un (voir ci-dessous) |
| `OptionList[]` | OptionIDs du main stat (1-2 entrées) |
| `SubOptionList[]` | substats : `{OptionID, Level, BaseLevel}` |

**Taux d'enchantement spécial (`equipment.json › enchantCostRate`)** :
`ItemTemplet.ItemEnchantCostRate`, en ‰ de la courbe, omis quand 0. Le client
calcule chaque seuil `RequireExp(colonne, taux)` = `(int)((float)seuil ×
((float)taux × 0,001f))` (float32, tronqué ; la courbe brute pour un taux ≤ 0) ;
`levelFromExp` (`parse.ts`) fait de même via `Math.fround`. 27 modèles le portent
au patch 1.11.601 : armes et accessoires Festival 5★ (645-649, 1653-1657) et
pièces « Settlement » 6★ (9950001-9950016) à 300, l'arme débutant 650 à 500.
Une arme Festival à Exp 3 750 est à +10 (courbe brute : +6).

**Gear vs item stackable** : `isGear(item, game)` retourne vrai ssi
`game.equipment[ItemID]` existe sous l'un des 8 slots du moteur (weapon … boots,
exclusive, ooparts), ou que l'`ItemID` est un réacteur ou un module Chaos de
`chaos-equipment.json` (`chaosSlotOf` → slot `chaosReactor` / `chaosModule`).
Les stackables (orbes / matériaux) et les Astral Prisms sont droppés ; sans
`chaos-equipment.json` (cache synchronisé avant la table, fichier optionnel),
l'équipement Chaos l'est aussi, comme avant. Une pièce Chaos qu'`equipment.json`
listerait sous un autre slot reste écartée. Sans données de jeu, le repli garde
tout item à `SubOptionList` non vide : le fil ne dit pas le type d'item, une
pièce Chaos à emplacements de prisme y passe alors, de slot inconnu comme toutes
les autres.

**Équipement Chaos (client 1.4.23)** : ni amélioration ni percée, une ligne vaut
la valeur de sa table (`CItemMainOption.OptionValue` = `trunc(f32(1 + 0 + 0) × v
× f32(1 + 0))`), et `CStatValue.SetItemOptionsValue` ajoute les lignes d'un
réacteur à `ItemOptionValue` / `ItemOptionValueRate` comme toute stat principale
(sauf en PvP / RTA, `IsChaosGrowthExcludedContent`, contexte que l'outil n'a pas).
- Réacteur : une main par id d'`OptionList` (un groupe `MainOptionGroupID` par
  emplacement, `chaos-equipment.json › reactors[id].slots`). Ligne de stat →
  `options.json` ; ligne ELEM (`IOT_BUFF`) → `buffs.json`, `combatOnly` (condition
  TARGET_ELEMENT, `targetElement` ; ne jamais lire l'élément dans le `buffId`, les
  buffs `…_DARK_…` portent CET_LIGHT et inversement).
- Module : `SpecialOptionID` → `chaos-module-options.json` (`effect`, `level`,
  1 = le plus fort) dans `GearPiece.chaosEffect`. Sa part `BT_STAT_PREMIUM` (sans
  condition, sur soi : seul UO_MODULE_DEFFENDER_02 au 1.11.802) est aussi une
  main `fromBuff: true, source: "chaosModule"` (le client verse les buffs des
  objets Chaos dans `SetBuffPremiumValue`) ; le reste est un effet de combat, décrit
  seulement.
- `SubOptionList` d'une pièce Chaos = ses Astral Prisms, dans `GearPiece.prisms`
  (`chaos-equipment.json › prisms` → buff de `buffs.json`, niveau = nombre de
  prismes du même élément sur la pièce, au moins 1, `CItem.GetPrismBuffLevel`).
  Jamais sur la fiche : BT_STAT_SINGULARITY / CHAOS_LIFT / WORLD_BOSS ne valent
  que dans leur mode de donjon (`CBuff`) ; affichés « Singularity only »… Pas de
  subs ; le solveur ne les touche pas, ils suivent leur pièce.
- Le solveur choisit un réacteur et un module par résolution (`lib/chaos/chaosPick.ts`,
  `PrecomputedSolveContext.chaos`) et les met dans chaque build, hors de `pieceUids`
  (`SolveBuild.chaosUids`) ; un preset, lu sur ses 8 emplacements, est évalué avec
  ceux que porte le héros (`presets/evaluate.ts`).

### Substats / gems

- `Level` = nombre de procs **au-dessus** du tick initial ; total ticks = `Level + 1`,
  affiché in-game `LV (Level + 1)` (validé : Surefire +15 `L3` → `LV4` = 4 ticks ;
  Fine Sword +0 `L0` → `LV1` = 1 tick — cf. `parse.ts` `totalTicks = Level + 1`).
- `BaseLevel` = initial yellow ticks. **Reforge ticks = `Level − BaseLevel`.**
- Valeur résolue = `(Level + 1) × per-tick value` (de `ItemOptionTemplet.v`,
  divisé par 10 si percent display).
- `OptionID = 0` = padding (skippé).
- OptionID inconnu des données de jeu : ligne écartée, comme le fait le client
  (`CItem.InitializeOptionData` saute une ligne sans `ItemOptionTemplet`). Sans
  données de jeu, chaque ligne reste un placeholder à 0 qui garde ses ticks.
- **Pour Talisman/EE** : `SubOptionList[i]` = OptionID du gem socketé au
  slot `i`. Convention `gemSlots: number[]` length 5 (`0` = empty slot,
  5e gated par `enhanceLevel ≥ 5` en jeu).
- **Une ligne de gemme vaut sa valeur fixe, quel que soit son `Level`** (ticks 1,
  reforge 0). Le client calcule une ligne `min(OptionValue + Level × OptionFactor,
  OptionMaxValue)` (`CItemSubOptionData`) et les templets de gemmes (15001..15054)
  n'ont pas de `OptionFactor`, avec `OptionMaxValue` = `OptionValue`. Le fil porte
  pourtant un `Level` 0, 1 ou 2 sur ces lignes (recopié de la pile de gemmes) :
  lu comme des ticks, il comptait une gemme 2,5 % EFF à 7,5 %. Une ligne est une
  gemme quand son OptionID est dans `gems.json`.

### Main stat

`OptionList[]` carries 1-2 OptionIDs. Résolu via `resolveStat(optionId, 1, game.options)` :
- IOT_STAT (option directe) → flat ou percent selon `ap` (OAT_ADD vs OAT_RATE)
  et la stat (CRC/CHD/DMG sont percent même en OAT_ADD).
- IOT_BUFF (Talisman) → indirection via `BuffTemplet[buffId][enhanceLevel]`
  pour avoir le row matching le niveau de la pièce.
- Singularity (`SpecialOptionID`, ou `SingularityOptionID` avant le client
  1.4.23) → ajouté en `fromBuff: true, source: "singularity"`, sur une pièce
  d'un des 8 slots seulement (jamais sur un module Chaos).
- EE level-gated passives (`game.eePassives[ItemID]`) → ajoutés quand
  `levelThreshold <= 1 || enhanceLevel >= levelThreshold` (un passif à seuil 1
  est toujours actif dès qu'équipé, même à +0 — cf. `parse.ts`),
  `source: "eePassive"`.
- Ligne Hit AP / Kill AP de l'EE (`m_ExclusiveStatOption` du client, posée dès
  `enhanceLevel > 0`) → la ligne d'`options.json` de l'OptionID main de l'EE
  (son `MainOptionGroupID` est l'id de l'EE, une ligne par groupe) porte, à côté
  de son `buffId`, `st` (`ST_HIT_AP` ou `ST_KILL_AP`), `ap` (`OAT_ADD`), `f`
  (`OptionFactor`) et `max` (`OptionMaxValue`) ; valeur `min(enhanceLevel × f,
  max)` (Hit AP ×1 plafond 10, Kill AP ×2 plafond 20 ; une EE Kill AP ×1 plafond
  10). Ajoutée en `source: "option", combatOnly: true` : affichée sur la carte de
  l'EE, hors fiche et hors CP (le client ne les y compte pas). Une table sans ces
  champs (avant outerpedia A89) ne produit pas de ligne.
- Passif unique d'arme / d'accessoire qui touche la fiche
  (`game.equipmentPassives[ItemID].statsByTier`) → le palier
  `min(breakthrough, longueur − 1)`, chaque entrée résolue par `resolveOption`,
  ajoutée en `fromBuff: true, source: "uniquePassive"` (écartée de l'affichage :
  le texte du passif le dit déjà).

Scaling main pour pièces non-talisman : voir [reference.md §1.3](reference.md#13-parse-packagescoresrcparsets).

---

## `/user/character` → `CharList[]`

Par character : `CharUID, CharID, TransStar (stars), CostumeID, LevelMaxStep,
IsLock, Exp, FusionCharID, FusionLevel`. Les niveaux de skill sont des **champs
plats au top-level** : `First, Second, Ultimate, ChainPassive` (pas de wrapper
`Skills`, cf. `parse.ts` qui lit `c.First` … `c.ChainPassive`).

**`TransStar` est bien la transcendance courante**, pas un plafond : c'est
l'étoile **interne** (`CharacterTranscendentTemplet`), qui démarre à la rareté de
base du héros (un 3★ non transcendé vaut 3, jamais 0) et monte à 9. Mapping vers
l'affichage in-game : `1..4 → 1★..4★`, `5 → 4★+1`, `6 → 5★`, `7 → 5★+1`,
`8 → 5★+2`, `9 → 6★` (dérivable de `showUIStar`/`starPlus` dans
`characters.json` → `ingredients.transcendByStar`). Un compte end-game peut
légitimement afficher 9 partout — vérifié sur une capture réelle où les decks
d'adversaires PvP du même payload portaient 3, 5 et 9.

**Une seule entrée par héros, toujours sous l'ID de base** : un héros core-fusé
n'a pas de ligne `27xxxxx` dans `CharList`, il porte `FusionCharID` (l'id de la
variante) et `FusionLevel` (palier 1..5). Les EE se retrouvent dans
`/user/item` par `ItemID` = l'id du personnage (base `20xxxxx`, fusionné
`27xxxxx`).

**Slots équipés** : `SlotList` existe dans le payload mais sa **shape est TBD
(non datae)** et n'est **jamais lue** — l'« équipé-par » est dérivé directement
du `CharUID` de chaque item (`parse.ts` : `equippedBy = CharUID === "0" ? null : CharUID`).

**Presets** : `PresetList` vit dans **`/user/item`** (pas `/user/character`) —
array de `{PresetType, Num, Name (base64), ItemUIDList[8 ou 10], Favorites}` (shape complète
dans `raw.ts` `RawPreset` ; le parser lit `Num` (→ `Preset.num`), `Name`, `ItemUIDList`, `Favorites`
(≠ 0 → `Preset.favorite`, le ★ de l'onglet Presets) et `PresetType` (→ `Preset.presetType`, 1 = Master League)).
`PresetOrderList`, à côté, porte l'ordre donné par le joueur dans l'éditeur du jeu :
`[{ PresetType, SortOrder: [{ Num, SortOrder }] }]` (`RawPresetOrder`, forme lue dans le client décompilé,
pas encore vue dans une capture) → `Preset.sortOrder` (0 sans entrée), trié par `comparePresets`.
Ordre des 8 slots : Weapon, Accessory, Helmet, Armor, Gloves, Boots, EE, Talisman. Depuis le client
1.4.23 la liste en compte 10, réacteur et module Chaos après les 8 (`CCharacterData.EquipSlotOrder`) :
le parser garde les 8 premiers (`PRESET_GEAR_SLOTS`), `Preset.itemUids` a donc toujours 8 entrées.
Les noms sont base64-encoded UTF-8 (Cf. `decodeBase64Utf8` dans parse.ts).

---

## Export « hero-tracker » (Gear › Overview → Roster → Export)

Document d'échange consommé par le planificateur externe. **Progression
uniquement** : ni gear, ni stats, ni awakening, ni inventaire — il chiffre un
*besoin*, pas un manque. Construit par `apps/renderer/src/lib/heroTracker.ts`.

```json
{ "format": "outerpedia:hero-tracker", "version": 1,
  "heroes": { "2000043": {
    "owned": true, "level": 100,
    "skills": { "s1": 5, "s2": 5, "s3": 4, "chain_passive": 3 },
    "affinity": 10, "transcend_star": 6, "ee": 10,
    "core_fusion": { "level": 5, "ee": 0 } } } }
```

| champ | plage | source capture |
|---|---|---|
| `owned` | `true` | seuls les héros possédés sont émis |
| `level` | 5..120 | `Exp` via `exp-character.json` |
| `skills.s1/s2/s3/chain_passive` | 1..5 | `First/Second/Ultimate/ChainPassive` |
| `affinity` | 1..100 | `TrustExp` via `trust-character.json` |
| `transcend_star` | rareté de base..9 | `TransStar` |
| `ee` | 0..10 | niveau d'enhance de l'EE `ItemID == CharID` (0 = pas d'EE) |
| `core_fusion` | absent ou objet | présent ssi `FusionCharID ≠ 0` |
| `core_fusion.level` | 1..5 | `FusionLevel` (posséder le fusionné = palier 1 payé) |
| `core_fusion.ee` | 0..10 | EE de la variante `27xxxxx` |

Clé = **l'ID de base**, jamais celui du fusionné. Chaque valeur est clampée dans
le domaine du jeu (`transcend_star` a pour plancher la rareté de base) pour
qu'une capture partielle ne puisse pas injecter une valeur hors-domaine chez
l'importateur. L'enveloppe `format` + `version` est obligatoire côté import.

---

## Autres endpoints captés

`/user/asset` (currencies), `/user/info`, `/user/lobby`, `/user/etc`,
`/item/customInfo`, `/archive/info` (codex level), `/gift/info` (geas
node levels par account).

**`/gift/info` › `PersonalGiftList[]`** (client 1.4.23) : `{ CharID, GiftID, Level }`,
niveaux du Personal Gift par héros (`GiftID` = NodeID des nœuds AwakeningType PERSONAL,
1001 à 1015 ; nœuds communs à tous, niveaux par héros, 1 à 5). `withPersonalGift`
(core) les range dans `Character.personalGift`, par `CharID`. La réponse de
`/gift/enchant` ne porte pas de niveau : il change à la capture suivante de
`/gift/info`. Le client met ces nœuds dans la même liste que les Geas
(`GetApplicableAwakeningNodes`, sauf en PvP / RTA, `IsChaosGrowthExcludedContent`) :
IOT_STAT → `AwakeningValue` / `AwakeningValueRate` (partie blanche), IOT_BUFF →
buffs de combat. `composeCharStats` les additionne donc aux Geas IOT_STAT, à partir
de `personal-gift.json` (optionnel, même forme que `geasByNode`, seuls les nœuds de
fiche : 1002 DMG, 1005 PEN, 1007 RES %, 1009 DR, 1012 SPD, 1014 EFF %). Les
nœuds principaux (plafond des sous-nœuds) et les six nœuds de combat ne sont pas
comptés. Héros absent de la liste, ou pas de table : rien (pas de repli au
niveau max, contrairement aux Geas).

---

## Cycle de re-capture après patch jeu

1. Côté outerpedia : `datagen:build` + `promote` régénèrent `data/generated/solver/*.json`
   (le generator `solver` y porte l'ancienne distillation locale `build.mjs`/`calc-stats.mjs`).
2. `npm run data:sync` copie ces artefacts dans `data/derived/*.json` (y compris
   `version.json` `{ schema, resVersion, hash, builtAt }` — le `hash` ne change que si la
   donnée a réellement bougé ; `resVersion` est la version des tables du jeu). Affiché dans
   Settings › Data & updates.
3. Re-capture le compte si la version a changé (lancer le jeu avec le plugin jusqu'au lobby).
4. Tests verts (`npm test --workspaces`).
5. Re-validate les stat-locks via le toggle debug de l'app, refresh des
   snapshots dans `data/stat-locks.json` si nécessaire.

**Schéma du contrat.** `schema` (entier ≥ 1 ; absent = 1, le contrat d'avant son ajout)
dit quelle forme ont les tables. L'app lit jusqu'à `SUPPORTED_SOLVER_SCHEMA`
(`apps/desktop/src/data-sync.ts`, jumeau `scripts/solver-schema.mjs` pour `data/sync.mjs`).
Un schéma plus récent, ou illisible (texte, décimal, 0, JSON cassé), est refusé avant tout
téléchargement ou copie : rien n'est écrit, le SHA n'est pas enregistré (l'app mise à jour
reprendra ces données au lancement suivant), le cache reste en place, statut `error` (ou
`unavailable` sans cache) avec « update gear-solver » dans le message ; `data:sync` sort en
erreur sans toucher `data/derived/`. outerpedia ne monte `schema` que pour un changement
qu'une ancienne version lirait mal, dans cet ordre : (a) le nouveau champ arrive à côté de
l'ancien, `schema` inchangé ; (b) une release de gear-solver lit le nouveau champ et monte
`SUPPORTED_SOLVER_SCHEMA` à `schema + 1` (constante et jumeau ensemble) ; (c) outerpedia
retire l'ancien champ et monte `schema`. Format 2, émis par outerpedia depuis le 22/10/2026
(B67) : `characters.json` perd `ingredients.corePassive`, `corePassiveByFusion` seul (lu
depuis la 1.11.0, qui accepte `schema` 2).

**Passif de cœur par palier (`characters.json`).** Les `ingredients` de chaque fusionné
portent `corePassiveByFusion` (B56 d'outerpedia, ajouté en `schema` 1, seul encodage du
noyau depuis le format 2) :
`{ "1": …, "5": … }`, les cinq clés toujours présentes, chaque bloc un `StatBlock` plus
`spdPct` (la vitesse `OAT_RATE` en points de % bruts, 4,3 = +4,3 % ; `spd` n'y porte que
du plat), à zéro quand le palier n'a pas de buff de fiche. `composeCharStats` prend la clé
du palier capturé (`Character.fusionLevel`), la plus haute si le palier est inconnu, et
applique `spdPct` en taux sur la vitesse totale (cf.
[reference.md §1.4](reference.md#14-compose-no-gear-packagescoresrccompose-statsts)).
Typé optionnel dans `CharacterIngredients` : un cache d'avant ne l'a pas, le compositeur
retombe alors sur l'ancien `corePassive` (un seul bloc au niveau max, vitesse cuite en
plat). Le format 2, émis depuis le 22/10/2026, ne porte plus `corePassive` : ce repli ne
sert plus qu'aux caches synchronisés avant cette date.

**Facteurs de skill (`characters.json`).** `bestSkill` `{ slot, burst?, factor,
unresolvedHits? }` : le hit du skill le plus fort (S1/S2/S3 niveau max, bursts inclus),
`factor` en ‰ de la stat de dégât ; il multiplie les ratings par hit `dmg`/`mcd`. À côté,
`rotation` `{ factorPerTurn, cycle, uses: { S1, S2, S3 }, approx? }` (C28 d'outerpedia,
additif, `schema` inchangé) : la moyenne par tour, en ‰, du facteur joué quand le perso
lance à chaque tour le skill prêt le plus fort (S3 > S2 > S1, cooldowns `Cool`/`StartCool`
du jeu, sans burst, AP ni DoT), sur un cycle de `cycle` tours où chaque skill est lancé
`uses[S]` fois ; `approx` quand une chaîne de hits est irrésolue. Il multiplie les ratings
par tour `dmgs`/`mcds` (cf. [reference.md §2.3](reference.md#23-cheap-ratings-ratingstscomputecheapratings)). Typé optionnel dans
`CharacterDef` : un cache d'avant ne l'a pas, l'app retombe alors sur `bestSkill`.

**DoT (`characters.json`).** `dots` : par attaque (S1 à S3, B1 à B3), une entrée par DoT posé (`SkillDot`). `dotBoost` : ce qui
augmente leurs ticks (`DotBoost`, en ‰, somme). Aussi dans `form`. Additifs, lus par `lib/dots.ts` ; absents = aucun DoT.
Un champ inconnu dans une entrée la fait ignorer.

**Paliers de set (`sets.json`).** Chaque entrée `levels[]` porte, à côté de `p2` / `p4` /
`p2_desc` / `p4_desc`, deux champs ajoutés par outerpedia (C20, `schema` resté à 1) :
`breakLimitCounts` (`number[]`, les breakthroughs qui donnent ce niveau à une pièce ;
aujourd'hui `[0,1,2,3]` au niveau 1, `[4]` au niveau 2, `[]` sur les groupes d'options
uniques) et `ignoreLowSet` (`boolean`, vrai quand cette ligne, retenue pour le 4pc, retire
le 2pc). Typés optionnels dans `SetLevel` (`core/gamedata.ts`) : un cache d'avant ne les a
pas, `wornSetRows` (`core/set-level.ts`) retombe alors sur l'ancienne règle (cf.
[reference.md §2.6](reference.md#26-set-bonuses-composebuildtscomputesetbonuses)).

**Effets de combat des sets (`sets.json`).** Chaque entrée `levels[]` porte aussi
`combatEffects: { p2, p4 }` (B53 d'outerpedia, `schema` resté à 1), toujours présent :
`null` quand le palier n'a pas d'effet `IOT_BUFF`, sinon une liste
`{ buffId, type, st?, ap?, v?, target, cond? }` en enums bruts du jeu (`v` brut et signé,
‰ pour un taux ; absent sur `BT_IMMUNE`). Le client les verse dans
`m_ItemSetBuffTempletList`, hors fiche : **affichage seulement**, jamais lus par la fiche
ni par la CP (Fortification, Revenge, Patience, Pulverization, Immunity, Swiftness,
Weakness, Augmentation). Les effets à PV perdus (`BT_STAT_OWNER_LOST_HP_RATE` / `_HALF` de
Revenge, Patience et Swiftness) ont en plus leur valeur à 50 % de PV dans les colonnes
« @50% » de l'Optimizer, hors fiche, Score, filtres et CP
([reference.md §2.6](reference.md#26-set-bonuses-composebuildtscomputesetbonuses)). Typé `SetCombatEffect` et optionnel dans `SetLevel`
(`core/gamedata.ts`) : un cache d'avant ne l'a pas. L'app le montre en pastille
« combat » après la prose (panneau Effects de l'Optimizer, détail de pièce), libellé par
`combatEffectLines` (`renderer/src/lib/setCombatEffects.ts`) ; `wornSetRows` y lit le
4pc d'effet de combat de la règle `ignoreLowSet` (`p4_desc` en repli sans le champ).

**Stats des passifs uniques (`equipment-passives.json`).** À côté de `textByTier`, une
entrée d'arme ou d'accessoire dont un buff touche la fiche (buffs de fiche, cachés
compris) porte `statsByTier` (C20 d'outerpedia, `schema` resté à 1) : indexé comme
`textByTier` (index = breakthrough 0 à 4, le client prend le buff au niveau
1 + breakthrough), chaque palier une liste de `{ st, ap?, v }` bruts (`OAT_RATE` en ‰,
signe gardé). Aujourd'hui 16 objets : Phantasm Necrosis (`ST_SPEED OAT_RATE −300` aux
cinq paliers) et Briareos's Ambition (`ST_BUFF_RESIST OAT_RATE` 200 → 400). Typé optionnel
dans `EquipmentPassive` (`core/gamedata.ts`) : absent, la pièce garde ses mains ; lu par
`parseGearPiece` (cf. [reference.md §1.3](reference.md#13-parse-packagescoresrcparsets)).

Au chargement de la donnée (`refreshInventory`, `App.tsx`), le `hash` de `version.json` est comparé
au dernier vu (`gs.data.hash`, localStorage) : au changement, `reconcileDataHash`
(`apps/renderer/src/lib/storage/dataHash.ts`) retire des filter sets et des filtres par héros les
ids de set et les clés d'effet que la nouvelle donnée ne connaît plus, sans rien effacer d'autre ; les
builds sauvés ne sont pas touchés. À `hash` égal au précédent import, les tables déjà chargées sont gardées
(`keptGameData`, `data.ts`) : seul le compte capturé est relu.

**Table facultative `items.json`.** Les objets hors équipement (matériaux, monnaies,
consommables…) : `{ "<ItemID>": { name, icon, itemType, itemSubType, grade, canSell,
sellPrice } }` (`name` / `icon` null quand le jeu n'en donne pas, `itemType` / `itemSubType` /
`grade` les enums bruts du jeu, `sellPrice` en or). Listée dans `solver-files.json` et dans
`solver-files-optional.json` (`apps/desktop/src/`) : tant qu'outerpedia ne la publie pas, la
synchro de l'app (checkout ou repo, un 404 seulement) et `data/sync.mjs` la sautent avec une
ligne de log et livrent les autres tables ; publiée, elle est livrée et refusée comme les
autres (JSON cassé, autre échec de téléchargement). Un cache sans elle reste complet. Le
renderer la charge en `game.items` (`ItemsTable`, `core/gamedata.ts`), `{}` sur 404 ;
`itemNameOf(game, id)` / `itemLabel(game, id)` (`apps/renderer/src/data.ts`) rendent le nom,
ou null / `item <id>`.
