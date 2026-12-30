# Reference — traitements, calculs, sources

Doc dense unifiée pour quiconque doit reprendre le moteur à froid. Couvre :
1. **Le pipeline complet** (capture → parse → compose → solve), avec les
   fonctions et fichiers qui font chaque étape.
2. **Les formules** (compose final stat, CP, ratings, score, gems, reforge,
   prune par budget de combos) avec leur conventions d'unités et leur validation.
3. **Les sources** (tables jeu → tables dérivées → consommateurs, plus
   références aux dumps libil2cpp.so).

> Pour le pipeline UI du solver (panneaux, états, UX), voir [solver.md](solver.md).
> Pour le découpage des couches, voir [architecture.md](architecture.md).

---

## 1. Traitements

### 1.1 Capture (`tools/capture-steam/`)

Plugin BepInEx chargé par le client Steam (Unity Mono). Copie les réponses du serveur Outerplane
au moment où le jeu les a déchiffrées :
- Endpoints : `glb-game.outerplane.vagames.co.kr:38001` (compte/inventaire) +
  `glb-login…:38002`, via Unity BestHTTP/2.
- Encodage sur le fil : `{"msg":"<hex>"}` → hex → **XOR clé répétée
  `ASLDKGFJASPODIFJSOWEI`** → UTF-8 JSON. Le plugin n'a rien à déchiffrer : postfix sur
  `CWebManager.Log2InternalWeb` (JSON clair + path), fallback `DecryptMsg` par forme.
- Sortie : `<dossier de capture>/{user_item,user_character,…}.json` (`.cache/capture-out` en dev,
  `<userData>/capture-out` packagé). L'import manuel lit les mêmes fichiers.
- Changements faits en jeu (plugin 0.2.0 pour les déplacements, 0.3.0 pour les gemmes et les
  sous-stats, 0.4.0 pour les améliorations, 0.5.0 pour la vente et le verrou, 0.5.1 pour le
  désassemblage, 0.5.2 pour une équipe restaurée, 0.5.3 pour les pièces obtenues, 0.5.4 pour le
  custom craft et la fusion de gemmes) : le jeu ne renvoie
  `/user/item` qu'au lobby, mais chaque déplacement répond `/item/equip` ou `/item/equipAll`, une
  équipe restaurée (Lineup Record › Restore Team) `/singularity/loadDeck`, `/worldBoss/loadDeck`,
  `/guild/raid/loadDeck` ou `/irregular/chase/loadDeck` (un equipAll par héros dans
  `ItemEquipAllList`, chacun avec son `CharUID`), un
  sertissage, un retrait, un reroll de gemme ou un changement de sous-stats (reforge, Transistone)
  `/item/gemInsert`, `/item/gemRemove`,
  `/item/gemChangeOption` ou `/item/subOptionChange`, et une amélioration `/item/enchant`,
  `/item/enchantReset`, `/item/breakLimit`, `/item/smelting`, `/item/smeltingReset`, `/item/merge`
  ou `/item/craft`, un custom craft `/item/customCraft` (la pièce dans `ItemData`, sa `Quantity`
  forcée à 1 comme le fait le client), et une pièce obtenue arrive avec le geste qui la donne — drop de fin de stage
  `/dungeon/complete`, sweep `/dungeon/useSweepTicket`, invocation d'équipement
  `/recruit/equip/recruit`, courrier `/mail/getItem`, event boss `/event/boss/reward`, Monad Gate
  `/monadGate/route/complete`, boutique `/shop/buy` ; le plugin les ajoute à
  `equip-events.ndjson` (une ligne `{ seq, at, path, res }` par réponse, vidé à chaque `/user/item`)
  — une vente `/item/sell`, un désassemblage `/item/dissolve`, un verrou `/item/lock` et une fusion
  de gemmes `/item/gemMerge` y entrent
  avec la requête du client, que leur réponse ne redit pas (une ligne `{ seq, at, path, req, res }`
  par geste, écrite depuis `CWebRES_ItemSell.OnApply` / `CWebRES_ItemDissolve.OnApply` /
  `CWebRES_ItemLock.OnApply` / `CWebRES_ItemGemMerge.OnApply`, la réponse vue pour ce chemin en
  `res`) —,
  et l'app les plie dans `user_item.json` à chaque `GET /api/capture/status` (sondé toutes les 5 s)
  — `foldEquipEvents` d'[equip-events.ts](../apps/desktop/src/equip-events.ts), par uid : les
  déplacements réécrivent `CharUID` ; les autres portent, selon la table `ITEM_FIELDS` (par chemin),
  des items entiers (`WSItemData`, les champs de `RawItem`) qui remplacent l'entrée de même uid ou
  s'ajoutent en fin de liste (la gemme rendue à l'inventaire par `gemRemove`, les pièces créées par
  `breakLimit` ou `craft`, les pièces obtenues : les `ItemList` des entrées de `RewardList` — celle
  de `RewardType` `RT_TOTAL` (0) seule, ou toutes pour l'event boss et Monad Gate, comme
  `CItemInventory.CreateItems` dans le client —, et `GetItem` pour la boutique), et des entrées « simples » (uid + nouvelle `Quantity` : matériaux
  consommés ou rendus, le ticket de sweep `ItemData`, les objets d'invocation `UseItemList`, le
  `UseItem` de la boutique) qui ne réécrivent que `Quantity`, l'entrée étant retirée à 0 comme le fait
  `CItemInventory.UpdateItem` dans le client (la pièce mangée par un enchant n'existe plus) — et son uid
  passe à 0 dans le `ItemUIDList` de chaque preset qui la portait, comme `CItemInventory.RemoveItem`
  (`DeletePresetEquipUID`), sans attendre le lobby. La pile
  de gemmes que consomme `gemInsert` n'est pas dans sa réponse : elle reste telle quelle jusqu'au
  lobby suivant. Une vente ou un désassemblage plie chaque uid de `req.ItemList` comme une entrée
  simple à 0 (retirée, presets compris) — la réponse d'`item/dissolve` ne porte que les matériaux
  reçus (`RewardList`, `ItemUID` 0), qui ne sont pas des pièces et ne sont pas pliés —, un verrou
  met `IsLock` de l'entrée `req.ItemUID` à 1 ou 0 d'après `req.IsLock`, une fusion de gemmes suit
  l'ordre de `CWebRES_ItemGemMerge.OnApply` : chaque uid de `req.ItemUIDList` perd 1 si
  `req.IsSingle` (une pile listée deux fois perd 2), sinon la pile part entière, puis `UseItemList`
  (le nouvel état des piles utilisées) et l'`ItemList` de la première entrée `RT_NORMAL` (1) de
  `RewardList` (les gemmes obtenues) en items entiers, à la manière de `CItemInventory.CreateItem` (une
  entrée à `Quantity` 0 retire la pile tenue et ne crée rien) ; une telle ligne sans `req`
  est ignorée (un désassemblage journalisé par un plugin 0.5.0 attend donc le lobby).
  Une réponse de gain sans pièce (or seul, héros acheté) et une entrée de gain à uid 0 ne comptent
  pas comme ignorées. `item/sell/consumable` et le reste du Custom Gear (`/item/customUpdate*`) ne sont pas suivis. Ce que l'app a déjà plié est noté
  dans `.equip-events.applied`.

Fichiers : [Plugin.cs](../tools/capture-steam/src/Plugin.cs),
[steam-capture.ts](../apps/desktop/src/steam-capture.ts) (install + statut côté app).

### 1.2 Tables dérivées (datagen outerpedia → `data/derived/`)

La distillation vit dans le **repo outerpedia** (`datagen/generators/solver.ts`,
port fidèle de l'ancien `build.mjs` local) : elle lit les tables brutes du jeu et
émet les tables compactes consommables à `data/generated/solver/`, mirrorées ici
dans `data/derived/`. La colonne Source liste la table brute réellement chargée (plusieurs
cibles dérivent de la même table — `ItemSpecialOptionTemplet` notamment) :

| Source (table brute du jeu)          | Cible `data/derived/`     | Contenu                                                |
|--------------------------------------|---------------------------|--------------------------------------------------------|
| `ItemTemplet.json`                   | `equipment.json`          | ItemID → slot/grade/star/setId/armorSetId/name/image/effectIcon/class ; facultatifs (G73) : `canSell`, `sellPrice` (or), `canDissolve`, `dissolve` (`{ assets: [{type, min, max}], items: [{id, min, max}] }` ou null, `AT_GOLD` = l'or) |
| `ItemOptionTemplet.json`             | `options.json`            | OptionID → StatOption (`{st, ap, v}`) OU IOT_BUFF reference |
| `BuffTemplet.json`                   | `buffs.json`              | BuffID → array of StatOption (per enhanceLevel)        |
| `ItemSpecialOptionTemplet.json` + curated (outerpedia) | `sets.json` | setId → levels[] → {p2, p4, p2_desc, p4_desc, breakLimitCounts, ignoreLowSet, combatEffects}, name |
| `ItemTemplet.json` + `ItemSpecialOptionTemplet.json` | `equipment-passives.json` | ItemID → {name, textByTier[1..4], statsByTier?} |
| `ItemTemplet.json` + `ItemSpecialOptionTemplet.json` | `multi-tier-passives.json`| ItemID → list of tier passives               |
| `ItemOptionTemplet.json` (IDs 15001..15054) | `gems.json`        | OptionID → {type, level, st, ap, v}                    |
| `ItemSpecialOptionTemplet.json` (groups 30000/31000) | `singularity-options.json`| OptionID → {st, ap, v, name, desc, combatOnly} |
| `ItemSpecialOptionTemplet.json` (EE groups) | `ee-passives.json` | ItemID → list of {st, ap, v, levelThreshold}           |
| `CharacterTemplet.json` etc.         | `characters.json`         | charId → {ingredients, cls, element, star, …}          |
| `ItemEnchantTemplet.json` + `SingularityEquipEnchantTemplet.json` | `enhance.json` | enhanceFactor, tierFactor, expCurves, singularity, gemSlots, reforge (fichier standalone ; `gemSlots` / `reforge` lus par `gameRulesOf`, `packages/core/src/rules.ts`) |
| `CharacterEvolutionTemplet.json`     | `progression.json`        | `evoUnlockLevel` : EvolutionLevel → niveau de déblocage (`gameRulesOf`) |
| `ExpCharacterTemplet.json`           | `exp-character.json`      | array idx 1..120 → cumulative XP                       |
| `CharacterMaxLevelTemplet.json`      | `char-level-max.json`     | `${star}|${step}` → {maxLevel, statModifierAfter100}   |
| `ArchiveBonusTemplet.json`           | `archive-bonus.json`      | `CompleteCount` → codex level (1..11)                  |
| `CharacterArchiveStatTemplet.json` (via `computeCharacterIngredients`) | `codex-curve.json` | codex level idx 0..11 → {atkPct, defPct, hpPct} |
| `ExpCharacterTemplet.json` (col TrustExp) + `TrustBuffTemplet.json` | `trust-character.json`, `trust-buffs.json` | trust system data ; `trust-buffs.json` synchronisé avec le contrat mais jamais chargé par le renderer (buffs de combat, absents de la fiche) |
| `ItemTemplet.json` (objets hors équipement, outerpedia A83) | `items.json` | ItemID → {name, icon, itemType, itemSubType, grade, canSell, sellPrice} ; **facultative** (`solver-files-optional.json`) : sautée tant qu'outerpedia ne la publie pas, chargée en `game.items` (`{}` sinon), lue par `itemNameOf` / `itemLabel` (`data.ts`) pour nommer les objets |
| `datagen/lib/stat-keys.ts` (outerpedia ; règle `CUtilUI.IsPercentStat` / `GetStatValue` du client) | `stat-keys.json` | `ST_*` → `OAT_*` → {key (vocabulaire du contrat : `atk`, `atkPct`, `chc`, `resRate`…), percent, abbr} ; lu par un test seulement (`packages/core/test/stat-keys.test.ts`), `GAME_STAT` reste la table d'exécution |

Rafraîchir après un patch jeu : `npm run data:sync` (une fois le
`datagen:build` + `promote` d'outerpedia passés).

Le generator écrit aussi `data/derived/version.json` `{ schema, resVersion, hash, builtAt }` : `hash` est un
`sha256` du contenu de **tous** les fichiers dérivés (nom + corps, ordre d'émission fixe),
donc **stable tant que la donnée est inchangée** (un rebuild no-op ne le bouge pas). Lu côté
renderer par `loadDataVersion()` ([data.ts](../apps/renderer/src/data.ts)) et affiché en
lecture seule dans Settings › Data & updates, précédé de `resVersion` (« game 1.11.408 · … », la version
des tables chargées ; absent d'un cache ancien). Le `hash` ne couvre pas `resVersion` : à
`hash` égal, la sync réécrit le seul `version.json` quand son corps diffère. Au changement de
`hash`, `reconcileDataHash` (`lib/storage/dataHash.ts`) élague des clés que le registre `lib/storage/keys.ts` marque
`prune: true` (filter sets et filtres par héros) les sets et
effets que la donnée ne connaît plus, et les clés de main (acceptées `mainPicks` ou exclues `mainExcludes`) hors du
vocabulaire `StatType` du moteur (cf. [data-schema.md](data-schema.md#cycle-de-re-capture-après-patch-jeu)).


### 1.3 Parse (`packages/core/src/parse.ts`)

`parseInventory(rawUserItem, rawUserChar, game)` consomme les JSON capturés
et produit un `Inventory` typé. Chaque `GearPiece` :
- Identité : `uid, itemId, slot, setId, armorSetId, rarity, star, name, classLimit`.
- État : `breakthrough, reforgeCount, enhanceLevel, singularityLevel, ascended, locked, equippedBy`.
- Stats résolues : `main: RolledStat[]` (option + singularity + eePassive + uniquePassive)
  et `subs: RolledStat[]` (substats, OU pour Talisman/EE les **gems socketés** —
  même `SubOptionList` côté API).
- `gemSlots?: number[]` (Talisman/EE uniquement) — array de 5 OptionIDs
  conservé brut pour l'affichage.

Conventions clés :
- Sub `Level = totalTicks - 1` (les ticks affichés en jeu sont `Level + 1`).
- Reforge ticks = `Level - BaseLevel` (les ticks orange).
- Sub OptionID 0 = padding, skippé.
- Talisman main passe par `BuffTemplet` (`resolveBuffMain`) — IOT_BUFF.
- Singularity option : `BT_STAT_PREMIUM` permanent unconditional, `fromBuff: true`.
- EE level-gated passives : ajoutés à `main` quand `enhanceLevel >= levelThreshold`.
- Passif unique d'arme / d'accessoire sur la fiche (`equipmentPassives[id].statsByTier`,
  palier `min(breakthrough, longueur − 1)`) : `fromBuff: true, source: "uniquePassive"`,
  écarté de l'UI comme `eePassive` (Phantasm Necrosis SPD −30 %, Briareos's Ambition
  RES +20 → +40 %).
- Combat-only options (`BuffConditionType ≠ NONE`) gardées mais `combatOnly: true`
  → ignorées par les aggregators de stats mais affichées dans l'UI.

Fichiers : [parse.ts](../packages/core/src/parse.ts),
[stats.ts](../packages/core/src/stats.ts) (résolution OptionID → stat).

### 1.4 Compose no-gear (`packages/core/src/compose-stats.ts`)

`composeCharStats(ingredients, codexCurve, options)` calcule les stats du
héros **sans** son gear. Couvre les couches :

1. **Base** (per-level interpolation depuis `CharacterTemplet`).
2. **Évolutions** (sum des rows `EvolutionLevel ≤ min(transStar, 6+lbStep)`).
3. **Class passive** (Skill_22).
4. **Skill_8** (transcend passive — passe via `BuffValueRate`).
5. **Geas** (par node, split IOT_STAT [white] vs IOT_BUFF [yellow]).
6. **Codex** (archive bonus, +N% sur baseValue uniquement).
7. **Skill passives** user-leveled (S1/S2/S3) + Core Fusion (Skill_23), pris
   au palier de fusion capturé (`fusionLevel`) dans `corePassiveByFusion` ;
   palier inconnu (absent ou 0) → le plus haut, comme les niveaux de skill ;
   cache sans ce champ → l'ancien `corePassive` (un bloc au max, vitesse cuite
   en plat), repli des seuls caches d'avant le 22/10/2026 (le format 2 du
   contrat ne l'émet plus). Sa vitesse en taux (`spdPct`, Snow / Lisha fusionnées +4,3 %)
   multiplie la vitesse totale, en dernier : `trunc(total × (1000 + taux‰) / 1000)`.
8. **Limit Break** modifier (CharacterMaxLevelTemplet, amplifie l'interp lv>100).

Output : `{noGearStats, intrinsicStats, scaling}` où `scaling` carry les
ingrédients per-axe (ATK/DEF/HP/EFF/RES) pour permettre l'ajout de gear
plus tard via `composeMultStat`, et `scaling.spd` = `{ value, rateBase, buffPct }`,
la vitesse avant son taux, la part qu'un taux d'équipement multiplie (base + évo +
éveil IOT_STAT, sans les buffs OAT_ADD) et le taux (`noGearStats.spd` l'a déjà
appliqué).

### 1.5 Compose final stats (`apps/renderer/src/lib/composeBuild.ts`)

`computeFinalStats(baseline, scaling, pieces, game, gemOverride?)` ajoute
le gear par-dessus le no-gear baseline. Couvre :

1. `aggregateGearBuckets(pieces, game, gemOverride?)` — agrège mains/subs/sets
   en quatre buckets : `flat`, `pct`, puis les `fromBuff` en taux (`buffPct`) et
   en plat (`buffFlat`) — séparation in-game CalcFinalStat (`BuffValueRate`,
   `BuffValue`).
2. Per-axe compound via `composeMultStat(scaling, gearFlat, gearPct, gearBuffPct,
   gearBuffFlat)` pour ATK/DEF/HP/EFF/RES : un appel au `calcFinalStat` du core
   (une seule copie de la formule), `gearBuffFlat` ajouté au `buffValue`.
3. Additive simple pour CHC/CHD/PEN/DMG±/CritDmgRed ; CHC bornée à [0, 100] comme
   la fiche du client (`CStatValue.SetFinalValue`, [0, 1000] brut), la somme non
   bornée gardée dans `critRateUncapped` pour la réallocation crit-cap des gemmes
   (`CRC_OVERSHOOT_CEIL`) et le conseil « wasted over the cap ». SPD : vitesse avant
   taux (`scaling.spd.value`) + gear plat + plat de buff (`buffFlat.spd`, mains
   d'EE) + set % (`floor(scaling.spd.rateBase × pct / 100)` : le taux d'objet
   multiplie base + évo + éveil, pas le +10 SPD du Skill_8), puis le taux de buff
   appliqué une fois à ce total (`applySpdRate`, même règle que le no-gear) :
   `scaling.spd.buffPct` (héros) + `buffPct.spdRate` (vitesse en taux d'un
   `fromBuff` d'équipement, Phantasm Necrosis −30 %), soit
   `trunc(total × (1000 + héros‰ + équipement‰) / 1000)` ; additive simple quand
   le taux est nul. La RES en taux d'un `fromBuff` (Briareos's Ambition) arrive
   dans `buffPct.effRes`, lu en `gearBuffPct` ; un `fromBuff` plat (ATK, EFF en
   OAT_ADD) dans `buffFlat`, lu en `gearBuffFlat`.
4. **Gem override** (solver uniquement) : skip les subs des Talisman/EE et
   ajoute les deltas `{flat, pct}` pré-agrégés à la place. Voir §2.4.

Fichier : [composeBuild.ts](../apps/renderer/src/lib/composeBuild.ts).

### 1.6 Solver (`apps/renderer/src/lib/solver/`)

Pipeline détaillé dans [solver.md](solver.md). Résumé :

- **Orchestrator** (main thread) — pool de Web Workers, partition, fan-out/in.
- **Worker** — instance d'engine, calcul d'un chunk.
- **Engine** — `prepareContext + solveChunk + finalizeBuilds`. Phases 1-6 :
  précompute → pools → prune budget → cartesian + set-prune → compose + ratings + heap → CP.
- **Règles de pool** (`allow()` dans `precomputeContext`, cumulées) : pièces exclues à la main
  (`excludedPieceUids`), **presets du jeu** (ci-dessous), puis propriétaire effectif (réservation de la
  Worklist ?? `equippedBy`) gaté par `equippedScope` + rang des héros et `excludedHeroes`, puis
  plancher *Maxed only*, qualité, classe, mains, effets, sets.
- **Presets du jeu** (`lib/presets/presetHolds.ts`, `SolveRequest.presetHolds` + `targetPresetNum`) :
  chaque preset a un **rang unique** (`gs.presets.rank`, clé = `num`, 1 = le plus important, non classé =
  le plus bas, mêmes opérations que les héros via `lib/storage/rankPriority.ts`, rang par défaut = ordre
  en jeu `comparePresets`) ; plus de verrou depuis le 16/12 (`gs.presets.locked` reste stocké, plus lu).
  Une pièce tenue par un preset P (réacteur et module Chaos compris, EE et slots vides exclus) sort du pool quand un preset Q
  est visé (« Optimize preset → ») et que P n'est pas **strictement** moins prioritaire que Q
  (`isLowerPriority`, P ≠ Q), y compris pour les pièces que porte le héros lui-même. Sans preset visé
  (solve d'un héros), rien n'est retenu. Pièce tenue par plusieurs presets : le mieux classé hors Q compte.
  Table calculée une fois par solve (`presetBlockedUids`), pour le pool de pièces seulement : le pool de
  gemmes l'ignore (§2.7 ; un preset retient des pièces, pas des gemmes). Les presets locaux (`gs.presets.local`, gardés dans GS) n'y entrent pas : ils ne
  retiennent aucune pièce.
- **Teams** (`lib/teams/teamContext.ts`, `teamSolveScope`) : le solve d'un membre de team passe
  `equippedScope: "all"`, ni `presetHolds`, ni `worklistClaims`, ni rang de héros, ni preset visé, et
  `excludedPieceUids` = pièces exclues à la main ∪ pièces des builds retenus par les membres placés avant
  lui (`memberExclusion`), et `reservedTalismanMains` = les main stats des Talismans retenus par ces mêmes
  membres (`reservedTalismanMains`, clé `mainStatKeysOf` des `mainPicks` / `mainExcludes`) : `allow` écarte
  du pool de Talismans ceux qui en portent une (comptés dans `poolSizes.talisman.mainExcluded`), sans toucher
  aux `mainExcludes` du membre — la main stat d'un Talisman vaut pour toute la team et ne se cumule pas. « Build
  team » (`lib/teams/buildTeam.ts`) enchaîne ces solves dans l'ordre de la team, l'exclusion et les main stats
  réservées de chacun comptant les builds que le passage vient de retenir pour les précédents. Le solve reçoit
  aussi `teamTalismanBuffs` = les main stats des Talismans retenus par les **autres** membres, avant comme après
  (`teamTalismanBuffs`, valeur lue sur la pièce, au niveau d'enchantement résolu par `resolveBuffMain`), une par
  stat, la plus forte : dans la donnée du jeu, une main de Talisman est un `BuffTemplet` `BT_STAT_PREMIUM`,
  `TargetType: MY_TEAM`, `IsEquipBuff`, `BuffCreateType: PASSIVE`, avec un `PriorityGroup` propre à sa stat (1
  ATK% … 9 RES, aucun autre buff ne les utilise) et un `PriorityLevel` croissant avec la valeur (4★ 1, 5★ 2, 6★
  +0..+10 3..13) ; `CBuff` refuse un buff du même groupe de niveau inférieur ou égal et remplace un plus faible.
  Chaque combinaison prend donc, par stat, max(team, son propre Talisman) (`teamBuffTopUp` / `teamBuffBucketAdds`,
  ajoutés après les bonus de set dans les seaux de buff, `BuffValue` / `BuffValueRate`, comme la main de son
  Talisman) ; stats, bornes et Score les comptent. Le CP non : `CalcBattlePower` lit `CCharacterData`, dont les
  buffs premium viennent du `SkillManager` du héros seul (`InitStatPremiumBuff`), et le CP d'un deck est la somme
  de ceux des membres ; le moteur recompose la combinaison sans les buffs de team pour le CP (`cpOf`), et le
  calcule dans la boucle pour tout build qui peut entrer dans le tas (`TopKHeap.admits`), `finalizeBuilds` ne
  pouvant plus le refaire depuis la fiche stockée.
- **Colonnes « @50% »** (choix A de sevih, 18/12 ; ont remplacé le réglage « Simulate 50% HP », dont la clé
  `gs.solver.simulateHalfHp` est retirée au démarrage, `RETIRED_KEYS` / `dropRetiredKeys` de `storage/keys.ts`) :
  la fiche de la boucle, ses bornes (`sheetUpperBound`), le Score, les filtres et le CP ne comptent jamais les
  sets à PV perdus (Revenge, Patience, Swiftness, § 2.6), comme le jeu hors combat. `solveChunk` résout leurs
  buffs à 50 % de PV (`lostHpSetBuffs` / `lostHpBucketAdds` à `SIMULATED_HP_FRACTION`) une fois par nœud de
  boots ; pour un build admis au tas, `halfHpOf` recompose sa fiche avec eux et garde dans `SolveBuild.halfHp`
  les seules stats qu'ils changent (`atk`, `def`, `spd`). La table des résultats montre « ATK @50% »,
  « DEF @50% », « SPD @50% » à côté de leur stat quand un résultat en porte (`halfHpKeysOf`), « — » sur les
  lignes sans le set ; le tri d'une de ces colonnes lit la stat normale pour ces lignes.

### 1.7 Édition d'équipement (`packages/core/src/equip.ts`)

L'app ne parle jamais au jeu : déplacer une pièce = **réécrire le JSON capturé**. Le owner
d'une pièce est `RawItem.CharUID` (`"0"` = libre, même convention qu'au parse).

- `equipItem(raw, game, itemUid, charUid)` — pose `CharUID = charUid` sur la pièce et **déplace**
  vers `"0"` celle qui occupait le même slot du perso (un slot = une pièce ; slot résolu via
  `game.equipment[ItemID].slot`). No-op (clone inchangé) si item inconnu / non-gear / déjà sur ce
  perso ; `charUid "0"` délègue à `unequipItem`. **Immuable** — l'entrée n'est jamais mutée.
- `unequipItem(raw, itemUid)` — `CharUID = "0"` ; no-op clone si absent / déjà libre.

Persistance : le **renderer** applique le transform (il a core + la game data chargée), puis POST
le snapshot complet à `POST /api/captured/user-item` (writer bête : valide `{ ItemList[] }` +
`writeFileSync` du `user_item.json` capturé, refus 409 si le plugin Steam est actif dans le jeu : l'app
suit alors seule les déplacements faits en jeu, cf. §1.1). Client :
[apps/renderer/src/equip.ts](../apps/renderer/src/equip.ts) (`equipPieces` pour l'« Apply to snapshot » de
l'Optimizer et l'Apply locally de la Worklist, `equipAssignments` pour son Apply all).

---

## 2. Calculs

### 2.1 CalcFinalStat (`composeMultStat` + `composeCharStats::calcStat`)

Reverse-engineered de `CFormula::CalcFinalStat` (libil2cpp.so 1.4.9, RVA
`0x2C59E48`). Validé 0-diff sur 11/11 ATK/DEF/HP stats × 5 chars + EFF/RES
sur G.Beth/Notia (core fusion +50% EFF baseline 120 → 255 in-game).
Re-vérifié sur le dump 1.4.14 (2026-08-21) : même signature, même taille de
fonction (0x9C), RVA déplacée à `0x2CB1C6C`.

La signature binaire porte 13 paramètres, dont deux couches **absentes du
modèle** (toujours 0 côté app) : `_nSpawnAdvantageRate` (bonus de spawn des
monstres de donjon, jamais côté joueur) et `_nMonadEnchantValue` /
`_nMonadEnchantValueRate` (nœuds "Monad Enhancement" du mode Monad Gate,
`MonadGateEnchantNodeTemplet` — bonus %/flat ATK/DEF/HP/CRC/CHD/… portés par
`CCharacterData.MonadGateEnchantNodeList`, présumés actifs uniquement dans ce
mode ; à re-valider contre une fiche in-game si un lock dérive).

**Formule** (rates en per-mille, flats en entiers) :
```
sum_flat = baseValue + evoValue + awakValue
sum_rate = awakPct + transcendPct + gearPct           (per-mille)
part1    = trunc(sum_flat × (1000 + sum_rate) / 1000)
combined = part1 + gearFlat + buffValue
part2    = trunc(combined × (1000 + buffPct) / 1000)
codex    = trunc(baseValue × codexPct / 1000)
final    = max(0, part2 + codex)
```

`Math.trunc` (pas `floor`) — mirror le signed-magic-divide-by-1000 ARM64,
diverge de floor sur intermédiaires négatifs (rares mais réels sur debuffs).

**Allocation des couches** (per `scaling.{atk,def,hp,eff,res}`) :
| Couche       | Sur quoi             | Source                                                  |
|--------------|----------------------|---------------------------------------------------------|
| baseValue    | sum_flat             | per-level base interpolation                            |
| evoValue     | sum_flat             | sum des evolution rows                                  |
| awakValue    | sum_flat             | geas IOT_STAT flat adds (seule source d'éveil, tous axes) |
| awakPct      | sum_rate             | geas IOT_STAT % bonuses                                 |
| transcendPct | sum_rate             | TranscendByStar.{atkPct,defPct,hpPct} row matching star |
| gearPct      | sum_rate             | aggregated `pct.{atkPct,defPct,hpPct}` from gear        |
| gearFlat     | combined             | aggregated `flat.{atk,def,hp}` from gear                |
| buffValue    | combined             | OAT_ADD buffs (classe, skill_8, geas IOT_BUFF, passifs de skill / noyau : +EFF de classe, geas [141] +50 EFF ; 0 en ATK/DEF/HP dans la donnée actuelle) + gear `buffFlat.*` |
| buffPct      | part2 (outermost)    | classPassive + skill_8 + geas IOT_BUFF + skill passives + gear `buffPct.*` |
| codexPct    | codex term, baseValue| archive bonus                                           |

**SPD** (`scaling.spd`) : le taux d'objet (set Vitesse, OAT_RATE) multiplie
`rateBase` = base + évo + éveil IOT_STAT, le `sum_flat` du client — les buffs
OAT_ADD (Skill_8 +10 SPD de Claire, Faenan, Delta…) restent dans `combined` :
Claire en 4P Vitesse = `trunc(99 × 1,25)` + 10 = 133, pas `trunc(109 × 1,25)` = 136.
Puis l'étage externe —
`final = trunc((vitesse avant taux + gear) × (1000 + buffPct) / 1000)`, où
`buffPct` est la somme des taux de vitesse de la fiche (le passif de noyau au palier
de fusion, Snow / Lisha fusionnées 43 ‰, plus l'équipement `buffPct.spdRate`,
Phantasm Necrosis −300 ‰ : Snow fusionnée l'arme en main = `trunc(total × 0,743)`). Snow lv1 = `trunc(133 × 1,043)`
= 138, pas 133 + 6 ; avec +40 SPD plats à lv100, `trunc(189 × 1,043)` = 197.

Fichier : [compose-stats.ts](../packages/core/src/compose-stats.ts) +
[composeBuild.ts](../apps/renderer/src/lib/composeBuild.ts) (gear-side).

### 2.2 CalcBattlePower (CP)

Reverse-engineered de `CalcBattlePower` (libil2cpp.so 1.4.9, RVA `0x2C59EE4` ;
`0x2CB1D08` en 1.4.14, signature inchangée), validé 0-diff
sur 5 chars (LB0/1/2/3). Implémentation : [cp.ts](../apps/renderer/src/lib/solver/cp.ts).

**Float32** : le client calcule en `float` ; chaque opération est portée telle
quelle, dans son ordre, sous `Math.fround`, constantes comprises (`1.7f`, `1.05f`,
`0.15f`, `0.25f`, `0.001f`), comme `calcNoGearBattlePower` d'outerpedia (0 écart
avec lui sur 200 000 fiches tirées). Les entrées brutes (affiché × 10) sont
arrondies à l'entier, comme côté client. En double, ±1 sur ~0,5 % des fiches.

**Hot path SOLVE CP** : `makeCpEvaluator(consts)` pré-capture les bonus additifs
constants par solve (`starBonus`, `skillSum`, `eeBp`, `fusionBp` — tous entiers
exacts) et retourne une closure `(stats, talisman) → cp`. Évite l'allocation d'un
objet `CpArgs` et la re-dérivation des constantes à chaque combo. **Bit-identique**
à `calcBattlePower` : même `cpFrom`, les constantes hoistées sont des entiers
(exacts en float32). Test d'identité dédié.

**Conventions critiques** :
- **CRC capped at 100%** AVANT entrée dans la formule.
- CRC/CHD/PEN/DMGup/DMGRed/ECDR : valeurs RAW (× 10 du % affiché).
  Le code reçoit le display value et multiplie par 10 en interne.
- EFF/RES : entier display direct.

**Formule** (chaque pas arrondi en float32, voir plus haut) :
```
critF =  sumCd < 2001 ? sumCd / 1000
                      : 2.0 × (1 − (1 − x)²) + 2.5  where x = min((sumCd-2000)/2500, 1)
  with sumCd = dmgupRaw + chdRaw

crcF   = (crcRaw + 1000) / 1000
penF   = (penRaw × 1.5 + 1000) / 1000
spdF   = 1 + SPD / 50
effF   = 1.7 × EFF / (EFF + 130)
hdF    = 44000 / (HP + DEF + 44000)
defF   = hdF × 0.15 + 1.05
resR   = 1 + 0.25 × RES / (RES + 200)
defR   = 1 + 0.25 × (ecdrRaw + dmgredRaw) / ((ecdrRaw + dmgredRaw) + 200)

chain   = (1 + effF) × crcF × critF × penF × spdF
atkPart = 0.125 × ATK × (1 + chain)
defPart = (HP + DEF) × defF × defR × resR
starBonus = showUIStar × 500 + starPlus × 120
skillSum  = Σ max(0, level − 1) over {first, second, ultimate, chainPassive}
eeBp      = ee ? ee.enhanceLevel × 100 + 300 : 0
ooBp      = ooparts ? ooparts.enhanceLevel × 100 + (ooparts.star ?? 0) × 50 : 0
fusionBp  = fused ? 5000 : 0

CP = floor(((((atkPart + defPart) + (starBonus + skillSum × 100)) + eeBp) + ooBp) + fusionBp)
```

**`max(0, level − 1)` par skill** : les 4 skills débutent à Lv1 in-game (max
Lv5), donc chacun compte `(niveau − 1) × 100` et un perso tout-Lv1 ajoute 0.
Vérifié sur Flamberge (6★ lv5) : S1 Lv1/2/3 → CP in-game 6085/6185/6285, et sa
fiche tout-Lv1 ne retombe sur 6085 que si `skillSum = 0`. Le clamp ≥0 protège
d'une capture partielle (niveau 0). (Ancienne formule `max(0, first − 4)` :
supposait à tort un baseline Lv4 pour S1 — le cas tout-Lv1 n'était jamais testé.)

**ECDR (`critDmgRed`)** : exposé dans `FinalStats.critDmgRed` (sommé depuis
les substats / mains `critDmgReduce` via `composeBuild`). Convention ×10
(comme les autres rate inputs), additionné à `dmgredRaw` dans `defR`. Un
build qui stacke de la CDR voyait sa CP sous-estimée avant le fix (defR
ignorait la contribution ECDR).

### 2.3 Cheap ratings (`ratings.ts::computeCheapRatings`)

Produits purs de `FinalStats`, ~10 ns/call. Aucune dépendance externe.
**Formules alignées sur la math reverse-engineered de
[`docs/damage-calc/binary-formulas-1.4.9.md`](../../legacy/outerpedia/docs/damage-calc/binary-formulas-1.4.9.md)**
(checkout legacy d'outerpedia, `dev/legacy/outerpedia`)
(adresses `CFormula.<CalcDamage>g__CalcDamage|17_0` + `CheckDamageRate`),
réduites à un contexte build-trait (pas de defender connu côté solveur).

**Pipeline damage (extrait du doc §1 + §3) appliqué aux ratings offensifs** :

```
pCrit    = min(CRC, 100) / 100
chdMult  = CHD / 100
dmgUpMod = dmgUp / 100                     ← rate += attacker.DMGBoost (§3.2)
statMod  = Σ min(stat × ratio, 1000) / 1000 ← rate += chaque buff « dégâts selon une stat » (kit, EE portée : lib/dmgRate.ts)
drFactor = max(0.3, 1 + pCrit × (chdMult − 1) + dmgUpMod + statMod)   ← E[DR]/1000, floor 30% (§3.2 cap)
mcdFactor= max(0.3, chdMult + dmgUpMod + statMod)                     ← suppose pCrit = 1
penPct   = min(PEN, 100) / 100             ← PPR cappe à 100% (§1.2)
effDef   = TARGET_DEF × (1 − penPct)
penMult  = (TARGET_DEF + 1000) / (effDef + 1000)            ← ratio mitigation
skillFactor = bestSkill.factor / 1000      ← meilleur skill du perso (S1/S2/S3 niveau max, bursts inclus) ; 1 si donnée absente
turnFactor  = rotation.factorPerTurn / 1000 ← facteur moyen par tour de la rotation par cooldowns ; skillFactor si absente
```

**Côté défensif** (`ehp`) — `dmgRed` est une stat **defender** (`rate -=
defender.DMGReduceRate` §3.2), pas attaquant. Elle réduit le damage que MON
build SUBIT, pas celui qu'il INFLIGE :

```
dmgTaken = max(0.3, 1 − dmgRed/100)        ← inverse du DR rate, floor 30%
ehp      = HP × (1 + DEF/1000) / dmgTaken  ← combine mit DEF + dmgRed defender
```

**`TARGET_DEF = 2000`** — constante. Référence DEF cible : PvE midgame
boss. Avec cette valeur PEN 50% → ×1.5, PEN 100% → ×3.0. Le choix shifte
seulement le poids relatif du PEN vs autres stats ; un build sans PEN
ranke pareil pour n'importe quel `TARGET_DEF`.

| Rating | Formula                                | Sémantique                              |
|--------|----------------------------------------|-----------------------------------------|
| `hps`  | `HP × SPD`                             | Bulky-and-fast composite (proxy)        |
| `ehp`  | `HP × (1 + DEF/1000) / dmgTaken`       | Effective HP — mit DEF + dmgRed defender |
| `ehps` | `EHP × SPD`                            | Tanky-and-fast                          |
| `dmg`  | `ATK × drFactor × penMult × skillFactor` | Hit attendu du MEILLEUR skill vs DEF=2000 |
| `dmgs` | `ATK × drFactor × penMult × turnFactor × SPD` | DPS sur la rotation par cooldowns (S3/S2/S1) |
| `mcd`  | `ATK × mcdFactor × penMult × skillFactor` | Max crit du meilleur skill (assume 100% CHC) |
| `mcds` | `ATK × mcdFactor × penMult × turnFactor × SPD` | Max DPS sur la rotation par cooldowns |
| `dmgh` | `HP × drFactor × penMult`              | Damage HP-scaling (Aer S3, Caren, …) — SANS skillFactor (référence 100 %) |

Conventions :
- `CRC` et `CHD` sont en **DISPLAY percent** (35 = 35%) ; le diviseur /100 les
  rend décimaux pour les produits.
- **CRC cappée à 100%** in-game — overflow wasted. `FinalStats.critRate` est
  déjà bornée à [0, 100] (fiche, affichage, filtres, scaling secondaire `crc` de
  Regina) ; la somme brute est dans `critRateUncapped` (crit-cap des gemmes,
  conseil « wasted over the cap »).
- **PEN cappée à 100%** — `PPR` (PiercePowerRate) cappe à 1000‰ in-game (§1.2).
  Le `PiercePower` flat n'est pas modélisé (rare sur les builds).
- **Plancher 30% du DR** — `CheckDamageRate` clampe `rate = Max(rate, 300)`
  (§3.2), empêche les ratings dmg/dmgh de descendre à 0 sur stacks
  de defender DMGReduce extrêmes.

**Héros `noCrit`** (Rhona / K.Tamamo / G.Nella — leurs skills ne peuvent jamais
crit) : `computeCheapRatings(fs, dmgStat, dmgSec, noCrit=true)` force `pCrit = 0`
→ le terme crit disparaît de tous les ratings offensifs, et `mcd` (« assume 100%
CHC ») retombe sur le hit non-crit (`mcdFactor === drFactor`) puisqu'il n'y a pas
de plafond crit à atteindre. Sans ça le solveur récompensait de la CHC/CHD qu'un
no-crit ne peut jamais encaisser. `noCrit` vient de `meta.noCrit`, propagé via le
contexte de solve comme `dmgStat`/`dmgSec`. **CP non affecté** : `calcBattlePower`
reste un miroir fidèle de l'in-game (CHC de la fiche, bornée à 100 %), donc SOLVE CP
optimise bien le nombre CP réel du jeu.

**Pas inclus** dans les ratings (defender-dependent, hors scope build-trait) :
Element (×0.8/×1.0/×1.2), Mark (×1.15), EnemyCriticalDamageReduce, MISS
multiplier, `FinalDamageReduce` buff chain. Le PEN est l'exception : modélisé
contre un `TARGET_DEF` constant pour permettre le ranking PEN-vs-autres-stats.

**Facteur de skill (`skillFactor`, 2026-09-05)** — la colonne Dmg n'est plus « un hit à
facteur 100 % » mais **le hit attendu du skill le plus puissant du perso** : `dmg`,
`dmgs`, `mcd`, `mcds` sont multipliés par `bestSkill.factor / 1000` (`characters.json`,
émis par le générateur solver d'outerpedia depuis son moteur damage : max sur S1/S2/S3
**au niveau max**, états burst 1..3 inclus quand ils remplacent le skill burstable, d'un
facteur = `DamageFactor` du niveau × facteur total de l'état — Σ des events des clips
résolus, sinon Σ tables comblée à 1000 ‰ sous 990 ; **multi-hit = somme des hits**).
Le facteur est une **constante par perso** : le classement d'un solve mono-perso ne bouge
pas d'un iota — la valeur ajoutée est le nombre affiché et la comparaison inter-persos.
Il s'applique APRÈS `dmgStat`/`dmgSec`/`noCrit` (il multiplie toute la base) ; `dmgh` reste
la référence HP à facteur 100 %. Repli EXPLICITE : perso sans `bestSkill` (donnée
absente / snapshot antérieur au champ) → ×1,00 **et** tooltip + badge ambre « ×1 » dans
l'en-tête de colonne (`lib/dmgSkill.ts`) — jamais un 0 silencieux. Le gagnant (S1/S2/S3,
« B1..B3 » = burst) est affiché en badge dans l'en-tête Dmg/DmgS et dans les tooltips
(`ratingTitle`), avec la mention « approximate » si sa chaîne de hits est irrésolue
(`unresolvedHits`). Les DoT s'ajoutent à part ([solver.md](solver.md), § DoT). **Assumé, non
modélisé** : les buffs et chaînes. Validé contre le
damage calculator d'outerpedia (`buildSkillReport`, mêmes stats, DEF 2000, crit 0 %) :
Rhona S3 ×1,67, K S2-burst 1 ×2,39, Primine S1 ×0,86 — exacts.

**Rotation par cooldowns (`turnFactor`, 2026-10-22)** — les colonnes PAR TOUR `dmgs` et
`mcds` (dégât × SPD) ne prennent plus le meilleur hit mais `rotation.factorPerTurn / 1000`
(`characters.json`, émis par outerpedia à côté de `bestSkill`) : le facteur moyen par tour
quand le perso lance à chaque tour le skill prêt le plus fort (S3 > S2 > S1, cooldowns
`Cool`/`StartCool` du jeu, sans burst ni AP), sur un cycle de `cycle` tours. Les
colonnes PAR HIT `dmg` et `mcd` gardent `skillFactor`. Appliqué au même endroit que
`skillFactor` (`computeCheapRatings(…, skillFactor, turnFactor)`, `turnFactor` vaut
`skillFactor` par défaut) ; constante par perso, le classement mono-perso ne bouge pas.
Repli : snapshot sans `rotation` → le facteur du meilleur skill (`turnSkillFactor`,
`lib/dmgSkill.ts`), signalé dans l'infobulle. L'infobulle DmgS/McdS donne la séquence
(« S3 ×1, S2 ×2, S1 ×1 over 4 turns ») et « approx » quand `rotation.approx` ; le badge
d'en-tête reste le skill gagnant. Ex. Tamamo-no-Mae : ×1,735 par tour contre ×2,004 pour
son meilleur hit (S2).

### 2.4 Score (`ratings.ts::computeScore`)

```
Score = Σ over priority[key] × (effective(finalStats[key]) / STAT_NORMS[key]) × 100
  where effective(v) = key === "critRate" ? min(v, 100) : v
```

- `priority` : keyed par clés engine (`atk`, `critRate`, `critDmg`, …), valeurs `-1..3`.
- `STAT_NORMS` : valeurs de référence endgame (atk=4000, hp=30000, critRate=100, …).
- Normalisation rend les stats de magnitude différentes (HP en milliers vs
  CHC en pourcents) comparables.
- Échelle ×100 pour rendre les Scores lisibles (~50-500 typique).
- **Non arrondi** : c'est la clé de tri (heap + merge, ex aequo départagés par
  `pieceUids`) ; la table et la bibliothèque l'arrondissent à l'affichage seulement.
- Score négatif possible (priority -1 sur stat élevée).
- **CRC clampée à 100%** : l'overflow ne compte pas dans le score (cohérent
  avec le cap in-game et avec le clamp dans `computeCheapRatings`).

### 2.5 Per-roll scoring (`ROLL_NORMS`)

**Constante séparée** de `STAT_NORMS` (qui sert à Score sur final stats).
Utilisée par `priorityScoreOf`/`magnitudeScoreOf` (prune par budget de combos)
et `scoreGemPool` qui scorent des **rolls individuels**, pas des totaux endgame.

```
roll_score = priority[user_key] × (roll.value / ROLL_NORMS[roll.engine_key])
```

Sized pour un max-roll sur un sub de +15 T4 :
- Flats : `atk=300, def=100, hp=1500, spd=20, eff=50, res=50`
- Percents : `atkPct=40, defPct=40, hpPct=40, critRate=20, critDmg=40, …`

Sans cette séparation, scorer un roll d'ATK% (24% raw → ~2.4 display) avec
`STAT_NORMS.atk=4000` donnerait un score 50× plus petit qu'un roll de CHC
+3% scoré avec `STAT_NORMS.critRate=100`. Bug réel attrapé par les tests.

**Source de vérité unique** : `ROLL_NORMS`/`STAT_NORMS`/`STAT_TO_PRIORITY` sont
**dérivés** d'un registre unique [`statRegistry.ts`](../apps/renderer/src/lib/statRegistry.ts)
(`STAT_AXES`, typé contre `StatType`), `ratings.ts` ne fait que les ré-exporter. Les clés
sont désormais **unifiées** sur les noms ENGINE (plus de `crc`/`chd`/`res`/`dmgRed`/`critDmgRed`
côté `FinalStats`/`priority` — c'est `critRate`/`critDmg`/`effRes`/`dmgReduce`/`critDmgReduce`),
donc `STAT_TO_PRIORITY` ne fait plus que le **repli flat/%→axe** (`atkPct → atk`, `defPct → def`,
`hpPct → hp`) ; tout le reste est identité. Un test (`statRegistry.test.ts`) verrouille la
couverture + la parité numérique.

### 2.6 Set bonuses (`composeBuild.ts::computeSetBonuses`)

Pour chaque armorSetId présent ≥ 2× dans les pieces, les lignes lues viennent de
`wornSetRows` (`packages/core/src/set-level.ts`, la seule fonction de niveau de set,
aussi lue par le panneau Effects de l'Optimizer et par la clé de dominance). La règle est
celle du contrat (outerpedia en est la source, en-tête de son `datagen/generators/solver.ts` ;
client `CStatValue.SetSetItemValue`, `CItem.SetOptionLevel`) :
- Niveau d'une pièce (`pieceSetLevel`) = la ligne de `levels[]` dont `breakLimitCounts`
  contient son breakthrough (aujourd'hui niveau 1 = BT0-3, niveau 2 = BT4).
- Le 2pc (count ≥ 2) lit la ligne du niveau **minimum des 2 meilleures** pièces, le 4pc
  (count ≥ 4) celle du **minimum des 4 meilleures** : `[4,4,3]` → 2pc niveau 2 ;
  `[4,4,3,3]` → 2pc niveau 2 + 4pc niveau 1.
- `ignoreLowSet` : si la ligne du 4pc le porte, le 2pc est retiré quand il porte la même
  stat (le client compare stat par stat), ou, pour un effet de combat sans stat, quand le
  4pc de cette ligne en est un aussi (`combatEffects.p4`, `p4_desc` pour un cache sans). Aujourd'hui Pénétration, Vitesse et Explosion au
  niveau 1 (2pc vide, le 4pc vaut tout le bonus), Fortification au niveau 2 (4pc vide,
  rien n'est retiré). Vitesse `[4,4,3,3]` → 25 %, pas 13 + 25.
- Skip si `p2`/`p4` est nul ou `ST_NONE` (effet de combat, ex. Counterattack qui stocke
  son effet en `desc` plutôt qu'en stat) : rien ne compte sans `st`.
- **Repli** (cache synchronisé avant que le contrat porte `breakLimitCounts` /
  `ignoreLowSet`, ou breakthrough qu'aucune ligne ne liste) : l'ancienne règle exacte,
  niveau 2 seulement si toutes les pièces du set sont BT4, pour le 2pc comme le 4pc, sans
  `ignoreLowSet`. Jamais la règle par pièce sans `ignoreLowSet` : Vitesse `[4,4,3,3]`
  vaudrait 38 %.

Valeurs routées vers `flat` ou `pct` via `setBonusStatKey(st, isRate)`.

**Sets à PV perdus (colonnes « @50% »).** Revenge (15, ATK), Patience (16, DEF) et Swiftness (19, SPD)
n'ont pas de `p2`/`p4` : leur palier est un effet de combat (`combatEffects`), un `BT_STAT` en `OAT_RATE` dont
la valeur dépend des PV perdus du porteur (client `CBuff.OnCreate`, `CCharacterBattle.GetLostHPRateValue`) :
niveau 1 (`BT_STAT_OWNER_LOST_HP_RATE`) `trunc((MaxHP − HP) · v / MaxHP)` ‰, niveau 2 (`…_HALF`) la même
formule sur `clamp(2·HP − MaxHP, 0, MaxHP)`, au maximum dès 50 % de PV. La fiche ne les compte jamais ;
pour les colonnes « @50% » de l'Optimizer (§ 1.6), `lostHpSetBuffs` (`composeBuild.ts`) lit les mêmes paliers que `computeSetBonuses`
(`wornSetRows`, un 2pc retiré par `ignoreLowSet` écarté) et les vaut à la fraction donnée
(`lostHpRateValue`, formule entière sur 1000 PV) : à 50 %, niveau 1 = `v / 2` (Revenge / Patience +80 %,
Swiftness +50 %), niveau 2 = `v` (+160 %, +100 %). Le buff entre dans le `BuffValueRate` de CalcFinalStat
comme une main de buff (`forEachMainAdd`) : ATK / DEF dans `buffPct`, la SPD dans le taux de buff de vitesse
(`spdRate`, appliqué une fois sur le total, `applySpdRate`), jamais dans les taux propres de l'équipement
(ce que fait le set Speed). Jamais dans le CP.

**Accumulateur incrémental (hot path solver)** : `aggregateGearBuckets` re-somme
les 8 pièces à chaque combo. Le solver évite le re-sum des 6 pièces invariantes
(weapon..accessory) par talisman : `aggregatePrefixBuckets` les agrège **1× par
itération accessory**, puis `computeFinalStatsFromPrefix` clone ce prefix et n'ajoute
que talisman → EE → gemOverride → setBonuses. **Bit-identique** au full-array :
l'addition flottante est associative à gauche, le prefix cloné est la même somme
partielle, et l'ordre de slot est préservé (l'EE, à l'index 7 après le talisman,
est ré-ajouté par talisman plutôt que pré-sommé — sinon l'ordre casserait). Les
visiteurs `forEachPieceAdd`/`forEachGemOverrideAdd`/`forEachSetBonusAdd` sont partagés
entre les deux chemins → identité par construction. Critique car `Math.trunc` dans
`composeMultStat` ne pardonne pas une dérive ULP ; couvert par un test d'équivalence
dédié + le test solveChunk 0-diff end-to-end.

**Buckets typés (boucle du solver)** : `solveChunk` tient les quatre buckets dans un
`Float64Array` à index fixes catégorie × stat (`BucketArray`), un par profondeur de la
boucle (un nœud clone celui du parent et ajoute sa pièce), chaque contribution résolue
une fois en couples index / valeur (`pieceBucketAdds`, `gemOverrideBucketAdds`,
`setBonusBucketAdds`) par les mêmes visiteurs. Mêmes additions dans le même ordre que
`computeFinalStatsFromPrefix` → fiche bit-identique ; `finalStatsFromBucketArray` est la
formule unique (le chemin en records y convertit ses buckets). Seules les stats que lit
la formule ont un index, une autre clé n'atteint jamais la fiche
(`solveChunkFastPath.test.ts`).

### 2.7 Gem sub-solver (`gems.ts`)

**Pool** : multiset des OptionIDs (15001..15054) socketés sur les Talisman
+ EE éligibles de l'inventaire. **Éligibilité miroir de la sélection des
pièces** (`allow()` côté engine) : le gear du héros courant est toujours
inclus ; le gear équipé sur un autre héros est gaté par `equippedScope`
(`none` = exclu, `lower` = seulement si le porteur est strictement plus bas
dans le ranking de priorité via `isLowerPriority`, `all` = inclus) ; le gear
sur un héros exclu n'est jamais compté. Les presets du jeu n'y jouent pas : le Talisman qu'un preset
mieux classé garde hors du pool de pièces (`presetBlocked`, §1.6) laisse ses gemmes dans le
pool (un preset retient des pièces, pas des gemmes). Sans ce gating, le solver pouvait
proposer des gemmes qui exigent physiquement de désé­quiper le Talisman/EE
d'un héros que l'utilisateur venait juste d'exclure.

**Scoring** : `score = priority[user_key] × (value / ROLL_NORMS[engine_key])`.
Trié desc.

**Allocation greedy** : top-K pour `K = talismanSlots + eeSlots` (4 ou 5 selon
`enhanceLevel ≥ 5`). D'abord les gemmes de `score > 0` dans leur ordre, puis
les **remplissages** : les gemmes de score **exactement 0** (stat hors priorité ;
jamais une priorité négative, jamais une stat sous un `max` de `statFilters`),
triées par le gain relatif de `dmg` qu'elles apportent au build équipé
(`gemDmgGains`, `computeCheapRatings` avec `dmgStat`/`dmgSec`/`noCrit`, pesé une
fois par solve), puis par `value / ROLL_NORMS`. Clé portée par `ScoredGem.fill`,
même parcours (`pickOrder`) dans les quatre allocateurs ; une gemme crit de
remplissage suit le même saut au cap CHC. Pas de remplissage sans aucune
priorité (fallback ci-dessous).

**Pré-agrégation** : `allocateGems(scored, ts, ee)` retourne la répartition
affichée et son `{flat, pct}`, directement consommable par `aggregateGearBuckets`. Évite N×10
appels `resolveStat` dans le hot loop.

**Fallback selon le mode** :
- **SOLVE** + priority vide → tous les scores collapsent à 0 →
  `allocateGems` retourne un delta `null` → `computeFinalStats` sans override →
  fallback sur les `subs` des pieces (= gems actuellement socketés).
  Préserve la stat in-game-équivalente quand le joueur n'a pas exprimé d'intention.
- **SOLVE CP** (la priorité du héros n'y joue pas) → l'engine passe à `scoreGemPool` le vecteur
  de poids CP `cpStatWeights(...)` (ΔCP pour un bump d'un ROLL_NORM de chaque
  stat, évalué sur le build courant, puis sur le meilleur de la première recherche) en guise de priorité, qui ordonne le pool ;
  l'allocation passe ensuite par `allocateGemsByCp` : gemme par gemme, celle
  qui monte le plus le CP du build équipé avec les gemmes déjà posées
  (réévalué à chaque pas, plafond CHC compris ; une gemme sans apport de CP
  seulement une fois les utiles épuisées), une fois par variant et par recherche. Nécessaire parce que "max CP"
  sous-entend "use the best gems available" — préserver les gems actuels désactiverait silencieusement
  l'optimisation gem pour le cas d'usage typique du mode CP.
- **N'importe quel mode** + priority non-vide → `priority × value / norm`
  pour les deux modes (la priorité utilisateur domine, les poids CP ne servent pas).

### 2.8 Prune par budget de combos (`engine.ts`, dans `precomputeContext`)

Heuristique pour borner la search space. **Crucial** : un prune *en pourcentage*
par slot ne borne PAS le produit (30 % de sept pools ~40-50 = encore ~7e8 combos,
mesuré : 703 M / 142 s en mode Score avec priorité). On utilise donc un **budget
de combos absolu** : `allocateComboBudget` water-fill les keep-counts par slot pour
que `∏ keep ≤ COMBO_BUDGET × topPct/30` (petits slots gardés entiers, le surplus
coule vers les gros slots d'armure). Le slider Top% scale le budget ; à 100 % on
court-circuite vers exhaustif.

Le budget s'applique à **toutes** les branches ; seul le **classement par slot**
diffère (un `scoreOf` passé à `keepTopN`) :
1. **Score avec priorité** → `priorityScoreOf` : `Σ priority × value /
   ROLL_NORMS` sur les rolls non combat-only (et hors mains en % d'un axe sans variante %,
   `isPctRollWithoutNorm` ; idem en 3).
2. **CP** → CP de la meilleure tenue avec la pièce (`cpRanking.ts`), priorité ou non, et **pin** de la pièce équipée (le solve ne peut
   jamais rendre un CP < l'équipé).
3. **Score sans priorité** → `magnitudeScoreOf` (magnitude brute des rolls) : pas
   d'objectif, mais le produit doit rester borné.

**Protection des sets requis** + **pin** : `keepTopN` rajoute le **meilleur membre**
(top-score) de chaque set `req-2pc`/`req-4pc` manquant à la slice, plus les UID pinnés
(SOLVE CP uniquement), même hors budget. Rajouter TOUS les membres (l'ancien
comportement) explosait le budget de combos. Sans cette protection, une pièce
low-score membre d'un set requis serait éliminée → `checkSetsFeasible` tuerait
silencieusement chaque combo ("no builds" sans indice). Le pool effectif peut
donc dépasser la part du budget d'au plus une pièce par set requis — intentionnel.

### 2.9 Reforge simulation (`engine.ts::simulateReforges`)

Budget de reforges par pièce :
- 1★→6★ non ascended : `star` reforges (1..6).
- **6★ ascended (Singularity)** : `star + 3 = 9` reforges. Le +3 est
  exclusif aux 6★ Singularity ; les autres rangs n'ont pas d'ascension.

Pour chaque pièce avec `remaining = maxReforges - reforgeCount > 0`,
distribue les reforges restantes greedy par `poids × per-tick value`.
Le poids est la priorité de la stat ; sans priorité, le poids CP par unité du sub
(`reforgeTickWeights` : ΔCP d'un roll de taille `ROLL_NORMS` ajouté au build équipé du
héros, divisé par cette norme), ou à défaut `1 / ROLL_NORMS`. Jamais la valeur brute
entre stats (180 PV plats contre 4 % gagnaient tous les ticks).
Cap à **LV6 ticks par sub** (observé en réel). Tie-break sur le tick normalisé
(`per-tick / ROLL_NORMS`).

Mutations contenues sur un clone — l'inventaire original n'est jamais
modifié.

**Projection de mode reforge (`projectPieceForReforge`)** — le preview Optimizer
projette chaque pièce vers un plafond endgame : rescale du main
(`projectMainToCeiling`) + ticks de reforge (`simulateReforges`). Le plafond est
celui de la **pièce dans le mode** (`pieceReforgePlan`, min des deux) : seule une
**6★ `unique`** ascende (`CItem.IsSingularityActivate`) et va au plafond du mode
(+10 R6 classic, +10 R9 ascended10, +15 R9 ascended) ; une pièce **sous 6★, ou
une 6★ non `unique`**, s'arrête à **+10**, à **son nombre de reforges**
(`maxReforgesOf` : l'étoile sous 6★, 6 pour une 6★), **sans passif**, quel que
soit le mode. En mode **ascended uniquement** (et sur une pièce qui ascende), on ajoute aussi le
**passif de singularité inconditionnel** (`addProjectedSingularity`) — DMG+
sur arme/accessoire (`ST_DMG_BOOST`), DMG- sur les 4 armures
(`ST_DMG_REDUCE_RATE`) — à la **meilleure valeur** de `singularity-options.json`
(DMG+ 50 %, DMG- 25 %, cohérence verrouillée par test). Route via
`fromBuff` → `buffPct.dmgUp`/`dmgReduce`, donc compte dans le score ET la CP, pas
juste l'affichage. Une pièce **déjà ascended** garde son **vrai roll** (jamais
écrasé par le plafond). Talisman/EE intouchés (pas d'ascension).
Avec l'option **Transistone potential** (`reroll = true`), le potentiel de reroll
(`applyRerollPotential`, `lib/solver/reroll.ts` : une ligne d'une 6★ `unique` à 4
sous-stats montée au palier de base 4 — au palier 3 si la pièce a déjà une ligne au
palier 4 —, reforges conservées, plafond LV6)
passe **avant** les reforges ; il s'applique aussi en mode `disable`.

**Slot Talisman (ooparts) et EE (exclusive) explicitement exclus** : leur
`subs` est en réalité la liste des gems socketés (le parser stocke
`SubOptionList[i]` résolu en gem dans `subs`). Les gems ne sont pas
"reforgeable" in-game — on les swap via le gem allocator, on n'ajoute pas
de ticks dessus. Si on appliquait `simulateReforges` à un talisman, on
gonflerait les valeurs des gems → CP/stats faux quand le gemOverride est
null (cas SOLVE + priority vide). Double garde-fou : le caller
(`prepareContext`) filtre la liste des slots, ET `simulateReforges`
rejette ooparts/exclusive en early-return.

### 2.10 Mid-tree set pruning (`engine.ts::solveChunk`)

À chaque depth `D` de la boucle armor (helmet=1, armor=2, gloves=3, boots=4) :
- `remainingSlots = 4 - D`
- Pour chaque set requis (req-2pc ou req-4pc), si
  `(need = target - setCount[id]) > remainingSlots` → infeasible, skip ce
  sous-arbre.

Énorme gain sur les recherches `req-4pc Sharp` quand peu de helmets Sharp.

**Pré-filtrage du pool armor** (`armorSetWhitelist`, `precomputeContext`) — complémentaire
au mid-tree. Quand les plans contraignent **entièrement** l'armor (`Σcount === ARMOR_SLOTS`
sur un plan → 0 slot libre, ex. `2pc A + 2pc B` ou `4pc A`), les pools helmet/armor/gloves/boots
sont élagués aux seuls sets admissibles (union des conds des plans pleins) **avant** d'entrer
dans le cartésien. Un plan partiel (slots libres) sous `allowBrokenSets=true` n'élague rien
(un filler peut être n'importe quoi → `null` = pas de prune). Sous `allowBrokenSets=false`, les
slots libres doivent compléter un set → la whitelist = sets requis ∪ *sets formables* (présents
dans ≥2 slots armor, `computeFormableSets`), et un check leaf `allSetsComplete(setCount)`
(profondeur boots, `remaining===0`) rejette les builds à singleton/pièce set-less (formes valides :
un 4pc OU deux 2pc). Slots **Keep current** verrouillés exemptés. Helpers purs testés isolément.

### 2.11 Combat Power + Swaps (`upg`) filters (appliqués in-loop quand posés)

CP est cher (~20× cheap rating) et `upg` dépend du current loadout du héros,
donc aucun des deux ne peut être un `FilterSpec` compilé du hot loop. MAIS
quand un filtre `cp`/`upg` est **posé**, il est appliqué **dans la boucle**,
y compris en SOLVE — sinon le heap se remplit du top-K **par score** puis
`finalizeBuilds` retire a posteriori les builds hors-filtre, évinçant des
builds valides classés juste hors top-K (perte de recall / sous-retour ; c'était
le bug corrigé en `a6aa67b`, cf. solver.md §2/§5).

- **CP / SOLVE CP** : CP calculé in-loop (sort key), filtre `ratingFilters.cp`
  appliqué tout de suite.
- **CP / SOLVE** : si `cpFilter` est posé, CP est calculé in-loop et le filtre
  rejette tôt ; sinon CP reste lazy (calculé pour le top-N à l'affichage seulement).
- **Upg** : `equippedUids` est résolu en amont ; quand `upgFilter` est posé,
  `upg` est calculé in-loop et filtré avant le push.
- **Finalize** : `finalizeBuilds` (re)calcule CP/upg pour l'affichage et
  ré-applique les filtres — devenus des **no-op idempotents** puisque déjà
  appliqués in-loop. `compileFilterSpecs` skip `cp`/`upg` (gérés à part).

### 2.12 Top-K min-heap (`engine.ts::TopKHeap`)

Fixed-capacity min-heap keyed par `score` (SOLVE) ou `cp` (SOLVE CP).
`push()` drop le min si full+meilleur. `toSorted()` retourne un sorted desc.
`null cp` ranke comme `-Infinity` → jamais dans le top.

### 2.13 Generation tracking (`solver.worker.ts` + `orchestrator.ts`)

Évite la corruption à la re-soumission d'un solve (utilisateur reclique
SOLVE, ou passe SOLVE → SOLVE CP pendant qu'un calcul tourne).

- **Orchestrator** : `solveId` monotone incrémenté à chaque `solve()`,
  embarqué dans `SolveRequest` puis échoé par tous les `WorkerOutput`
  (`progress`/`result`/`error`). `handle()` drop tout event dont
  `solveId !== currentSolveId`.
- **Worker** : `currentGen` monotone, incrémenté à chaque message
  `solve`/`cancel`. Chaque `runSolve(req, myGen)` capture `myGen`,
  vérifie `myGen === currentGen` avant chaque post (progress / result /
  error). Si stale, bail sans poster.
- **MessageChannel par run** : chaque `runSolve` crée son propre
  MessageChannel + `pendingResolve` local. Empêche deux runs concurrents
  de s'écraser mutuellement le resolver (sinon : OLD's resolver perdu →
  await jamais résolu → coroutine + son `solveCtx` leak).

Sans ces 3 garde-fous, OLD's stale `result` arrivait après que
l'orchestrator ait remis `active = true` pour NEW → builds mélangés
dans `buf`, `workersDone` incrémenté à tort, flush prématuré.

---

## 3. Sources & validation

### 3.1 Tables in-game référencées

Les tables brutes vivent dans le datamine d'outerpedia ; l'app ne voit que les
22 artefacts dérivés, dont un facultatif (`items.json`, voir plus bas). Rafraîchis **au lancement** par `data-sync.ts`
(`apps/desktop/src`) en deux modes :
- **checkout** (dev / machine mainteneur) — copie depuis un checkout local
  d'outerpedia (`data/generated/solver/`), gardé par le hash de version.json
  (à hash égal, seul un version.json différent est recopié), zéro réseau ;
  les 22 fichiers sont lus avant toute écriture : un artefact absent ou
  illisible refuse la synchro et garde le cache, comme `data/sync.mjs` (même
  liste, `apps/desktop/src/solver-files.json`) ;
- **repo** (build packagé) — télécharge les 22 artefacts depuis le repo public
  `Sevih/outerpedia` via le CDN jsDelivr, gaté sur le SHA du dernier commit
  (`api.github.com/.../commits/main`). Permet de suivre les patchs **sans
  publier de nouveau build**. Chaque artefact téléchargé doit se parser en
  JSON, sinon rien n'est écrit. Dégrade proprement hors-ligne (utilise le
  `data/derived` déjà en cache, s'il est complet).

Dans les deux modes, un cache ne compte que si les 21 fichiers obligatoires y sont ;
l'écriture se fait en deux temps (tous les `.tmp`, puis les renommages,
version.json en dernier) et un échec d'écriture rend un statut `error` qui
nomme le fichier ; une seule synchro à la fois (un appel pendant qu'une
synchro tourne reçoit sa promesse).

Exception : les artefacts **facultatifs** (`solver-files-optional.json`,
aujourd'hui `items.json`), listés avant qu'outerpedia les publie. Absents de la
source (fichier manquant au checkout, 404 en repo — tout autre échec refuse la
synchro comme pour une table obligatoire), ils sont sautés : les autres tables
sont livrées, le message de synchro (et donc le log `data sync:`) ajoute
« items.json not published yet, skipped », une copie déjà en cache reste en
place ; `data/sync.mjs` fait de même avec une ligne de log. Présents, ils sont
livrés et refusés (JSON cassé) comme les autres.

`sub-ticks.json` (dérivé) : valeurs par tick des subs ATK/DEF/HP flat+% par étoile
(5★/6★), recomposées par le generator solver d'outerpedia depuis `ItemOptionTemplet`
(les **subs**, à ne pas confondre avec les mains de `statRanges.json`). Alimente
l'encadré Optimizer "Sub tick value" (rentabilité flat vs %, `lib/subValue.ts`). Le 2ᵉ
encadré "Damage / +1%" (`lib/dmgValue.ts`) compare le gain de dégâts de +1% des stats
de scaling/CHD/DMG inc via `computeCheapRatings` (modèle dégâts RE binaire 1.4.9).

**Tables critiques pour la math** :
- `CharacterTemplet.json` — base stats, skill blocks, class passive
- `CharacterEvolutionStatTemplet.json` — evolution rows
- `CharacterTranscendentTemplet.json` — transcend % bonuses
- `CharacterMaxLevelTemplet.json` — LB modifiers
- `ArchiveBonusTemplet.json` — codex bonuses
- `CharacterAwakeningNodeTemplet.json` + `CharacterAwakeningLevelTemplet.json` — geas (nœuds + paliers)
- `ItemEnchantTemplet.json` — enhance/tier/singularity scaling factors
- `ItemOptionTemplet.json` — base values for substats + gems
- `BuffTemplet.json` — Talisman main scaling per enhanceLevel

### 3.2 Locks de régression (`data/stat-locks.json`)

Snapshots per-character (charId × level × LB) avec final stats validés
in-game. Fichier committable — la maintenance des formules doit garder
ces locks verts. 9 héros couverts aujourd'hui :
- Flamberge (2000050)
- Aer (2000055) lv100, no LB
- Core Fusion Notia (2000056) lv100
- Gnosis Beth (2000092) lv120 LB3
- Caren (2000089) lv120
- Gnosis Dahlia (2000090) lv120
- Demiurge Luna (2000119) lv120
- Mystic Sage Ame (2000110) lv105 LB1
- Midnight Rush Skadi (2000114) lv110 LB2

Le toggle `gs.debug.statLocks` dans Settings › Advanced (déclaré dans `lib/settings.ts`, comme tous les réglages de Settings › Solver, › Display et › Advanced) affiche les locks vs computed
sur l'onglet Heroes, avec un badge "drift" quand un stat diverge.

### 3.3 Tests automatisés

| Fichier | Couverture |
|---------|------------|
| `packages/core/test/parse.test.ts` | 19 tests — parser substats/main/talisman/EFF flat, scaling enchant, singularity ; presets : `PresetOrderList` lu par `Num` (absent, champs manquants → 0), `comparePresets` (type, favoris, ordre décroissant, numéro) |
| `packages/core/test/equip.test.ts` | 11 tests — `equipItem`/`unequipItem` : pose sur slot vide, **déplacement** du slot occupé (même perso), no-op (déjà équipé / item inconnu / non-gear), `charUid "0"` = unequip, scope du déplacement (autre perso/autre slot intacts), **immutabilité** de l'entrée |
| `packages/core/test/ee-passive.test.ts` | 4 tests — passifs d'EE sur le vrai `ee-passives.json` : Eclipse de Fatal (2000078) sans main `eePassive` à +0, CHD +30 % `fromBuff` à +10 ; entrée `levelThreshold: 1` d'Edelweiss (2000072, PV +35 %) dès +0 ; garde-fou de contrat (chaque clé = item `exclusive` d'`equipment.json`, entrées `st`/`ap`/`v`/`levelThreshold` typées) |
| `apps/renderer/test/solver.test.ts`     | 125 tests — gem pool/score/alloc/delta (+ eligibility filter, pièces réservées d'une team), gem override equivalence, **set-bonus hoist equivalence**, cheap ratings (+ CRC clamp, **damage-stat scaling atk/def/hp + secondary additive**, **noCrit heroes**), score normalization (+ CRC clamp, **PEN clamp 100 %**), reforge sim (+ 6★ ascended budget, Talisman/EE rejection), **projection ascended du passif de singularité** (DMG+/DMG- par slot, classic = absent, non-écrasement d'un vrai roll, Talisman/EE intouchés), top-K heap, STAT_TO_PRIORITY mapping, CP clamps (skills.first, ECDR), **`makeCpEvaluator` bit-identity vs `calcBattlePower`**, **incremental bucket accumulator equivalence** (`computeFinalStatsFromPrefix` vs full-array), **worklist claims** (pièce FREE réclamée par un héros mieux classé = exclue, réclamée par le héros lui-même = conservée), **plancher "Maxed only"** (`maxedFloorOf` / `meetsMaxedFloor` : off / +10R6 / +10R9 / +15R9, plafond de la pièce — 5★ à +10 R5, 6★ non `unique` à +10 R6, sans étoile = plancher du mode —, talisman gaté sur l'enhance seul), **`collapseTalismanVariants`** (≤ k builds par signature 6-gear, ordre trié, k ≤ 0 = off) |
| `apps/renderer/test/gemsCapped.test.ts` | 16 tests — `allocateGemsCapped` : parité sans gemme crit, accept jusqu'à CHC 100 (overshoot ≤102), stop pile à 100, skip total au cap, split talisman/EE, delta null si rien d'utile, score ≤0 jamais pris |
| `apps/renderer/test/workerCount.test.ts` | 12 tests — `resolveWorkerCount` : défaut `hardwareConcurrency-1`, override `gs.solver.workerCount` (lu par `readSetting`) ramené aux cœurs, clamp ≥1, plafond dur 64 ; `clampWorkerCount` (la règle partagée avec Settings) |
| `apps/renderer/test/settings.test.ts` | 19 tests — registre `lib/settings.ts` (une déclaration par réglage de Settings › Solver, › Display et › Advanced, plus le seuil de perte de Presets et `gs.settings.pane`) : clés uniques et défauts actuels, drapeau `appliesNextSolve` (workers, topN et topK seulement) ; `clampSetting` (bornes, arrondi au pas, workers bornés par les cœurs et 64, lignes de résultats 5–15, ancien panneau traduit par `legacy`) ; `readSetting` (défaut si absent, invalide ou localStorage inaccessible, valeur stockée sinon ; lu par `lib/log.ts`) ; Reset de Settings › Solver par le registre (ses cinq réglages) ; rendu statique : le panneau Solver porte les réglages « applies next solve » et aucun groupe Display, Display la heatmap, les compact cards et les lignes de résultats, Settings rouvre le dernier panneau (un Debug rangé sur Advanced) sauf avant la fin de l'onboarding |
| `apps/renderer/test/settingsPanes.test.ts` | 9 tests — les six panneaux de Settings (U12) : migration de `gs.settings.pane` (« debug » / « logs » → Advanced, « data » gardé, inconnu → Setup) ; rendu statique de `SettingsModal` : le rail dans l'ordre Setup, Data & updates, Solver, Display, Backup, Advanced ; Solver sans réglage d'affichage ni seuil de perte ; Display avec heatmap, compact cards, lignes de résultats ; Advanced avec les deux interrupteurs de debug, Reset onboarding prompt et le journal ; Data & updates avec la carte de mise à jour et la version des données ; `resetSolverSettings` / `resetDisplaySettings` (six et trois setters) ; Gear › Overview (`OverviewView`, ex-Home) sans carte de mise à jour |
| `apps/renderer/test/reforgeDefaults.test.ts` | 9 tests — défauts héros de Settings › Solver (D5) : `gs.solver.reforgeMode` / `gs.solver.rerollPotential`, `classic` / `false` à l'installation, les modes de `REFORGE_MODES`, une valeur hors liste ramenée à `classic` ; le Reset du panneau remet six réglages ; `legacyReforgeMode` (la seule migration `useReforged` → `reforgeMode`, builds sauvés et filter presets) ; `filterDefaults` ne change que le mode et Transistone d'`INITIAL_FILTERS` ; `filtersForHero` sert les défauts à un héros sans filtres gardés, les siens à un héros qui en a ; `resetAll` revient aux défauts donnés ; rendu statique de `SolverPane` : « Hero defaults », Off / +10R6 / +10R9 / +15R9, « Transistone potential by default » |
| `apps/renderer/test/transfer.test.ts`   | 33 tests — sauvegarde v2 : aller-retour export → import d'un localStorage qui porte toutes les clés `backup: true` (l'état de l'app reste sur place), clé jamais écrite absente, réimport du même fichier sans écriture ; fichier v1 (cinq blocs sous leurs clés, blocs optionnels absents) ; chaque règle de fusion (listes par héros : l'existant gagne ; filter sets Gear sur id ou nom ; presets locaux ; preset heroes ; maps par id : l'importé remplace — notes, filtres par héros, colonnes ; rangs renumérotés 1..N ; listes d'identifiants en union ; worklist par héros ; réglages bornés, mauvais type ignoré ; Scrap default, fusionné après les filter sets Gear (ordre du registre) : la liste d'ids du fichier remplace la mienne, réduite aux ids de l'intégré et des sets fusionnés, un id dont le set a été écarté pour son nom remplacé par celui de mon set homonyme, les autres écartés comme les entrées non-chaînes ou vides, rien de restant → la mienne gardée ; sans conflit de nom, les ids du fichier tels quels ; un id seul — l'ancien format — lu comme une liste d'un, un nombre ou une liste vide ignorés) ; clé inconnue ignorée ; validation (kind, version, blocs v1, conteneur v2 avant toute écriture) ; écran monté rechargé après import (y compris quand une écriture échoue à mi-chemin) ; rendu statique de Settings › Backup (liste de ce qui part, jamais la capture) et statut d'import par libellé |
| `apps/renderer/test/settingsSync.test.ts` | 11 tests — sortie de l'attente sur un fichier égal ou vide, Restore sans publication synchro coupée ; référence ou attente à l'activation, offre sans « newer » avec ce qu'elle change, comparaison après règles d'import et sur les clés connues des deux apps, installation neuve jamais proposée, copies restaurables, même nom de PC signalé ; premier choix d'un PC sans fichier (rien d'écrit avant Import ou « Keep this PC's », le fixe d'abord puis le portable qui importe : le fixe ne se voit rien proposer) ; synchro des réglages entre PC : ce PC écrit les siens une fois puis à chaque changement ; les réglages plus récents et différents d'un autre PC sont proposés, l'import les remplace (suppressions comprises), garde ceux de ce PC dans `.previous`, garde le nombre de workers ; « Not now » les écarte jusqu'au prochain export, les mêmes ne sont jamais proposés ; `replaceFromBackup` retire une clé absente du fichier, un fichier refusé n'écrit rien |
| `apps/renderer/test/keys.test.ts`       | 8 tests — registre `lib/storage/keys.ts` : clés uniques, chaque littéral `"gs.` du code dans le registre et réciproquement, module propriétaire existant, réglages composés depuis `SETTINGS`, exceptions `backup: false` en localStorage limitées à `gs.tab`, `gs.onboarding.done`, `gs.settings.pane`, `gs.data.hash`, `gs.*.seen` et aucune clé de session sauvegardée, clés élaguées = filter sets + filtres par héros, chacune avec son élagueur, libellés de la liste uniques ; clés retirées (`RETIRED_KEYS`, « Simulate 50% HP ») hors registre, ôtées au démarrage par `dropRetiredKeys`, qui ne lève jamais |
| `apps/renderer/test/solveChunk.test.ts` | 4 tests — end-to-end `solveChunk` (hand-built `SolveContext`, no hero fixture) : **mid-tree set prune** (req-4pc → 1 combo scoré vs 16 brute-force ; insatisfiable → 0), **solver↔Heroes 0-diff** (`finalizeBuilds` builds vs independent `computeFinalStats` + `calcBattlePower`, + deferred-ratings recompute), **équivalence de partition** (union de N chunks = run mono-chunk, aucun combo perdu/dupliqué) |
| `apps/renderer/test/solveChunkFastPath.test.ts` | 9 tests — chemin rapide de `solveChunk` sur un inventaire synthétique (graine fixe) : buckets typés = chemin en records bit pour bit (400 combos × deltas de gemmes × bonus de set × avec / sans EE) ; builds = référence par combo écrite à l'ancienne (fiche avec les gemmes par défaut, CHC lu dessus, seconde fiche si l'allocation diffère) sur cinq cas (cap crit Score / CP, anti-dépassement, SOLVE CP sans priorité) ; `partitionDepthOf` / `maxPartitionChunks` ; 2 à 64 chunks = mono-chunk (builds, `permutations`, `searched`, `brokenSetsRejected`) |
| `apps/renderer/test/solveChunkCritCap.test.ts` | 3 tests — chemin crit-cap de `solveChunk` (priorité `critRate` + gemmes crit) : chaque build a les gemmes d'`allocateGemsReachingCap` sur son CHC avant gemmes, fiche + CP = recomposition indépendante, allocation par défaut gardée (même objet) quand le delta est égal, sous / sur / au-dessus du plafond, talismans 4 et 5 slots ; union de 2 chunks = mono-chunk |
| `apps/renderer/test/orchestratorFlow.test.ts` | 10 tests — `SolverOrchestrator` avec un faux `Worker` (`vi.mock` du `?worker`) : un seul `onResult` quand tous les chunks dispatchés ont répondu (moins de chunks que de workers compris), sortie périmée d'un solve remplacé ignorée (`solveId`), `cancel`, crash `onerror` (pendant un solve / au repos), estimation (réponse périmée ignorée, `null` sur précompute en échec, crash sans bannière, annulée par un solve) |
| `apps/renderer/test/setPlans.test.ts`   | 26 tests — expansion des chips (`setPicksToPlans`), `planSetIds`, `planSlots`, `planFeasible` (somme multi-cond), `setsFeasible` OR + leaf-validation à `remaining 0`, parité mono-plan req-4pc, **`armorSetWhitelist`** (prune plein vs partiel × broken on/off, OR union, plan infaisable), **`allSetsComplete`** (4pc / 2×2pc / singleton / filler set-less) |
| `apps/renderer/test/translateReco.test.ts` | 16 tests — reco→patch : mains (OR-union, clé hors registre skip+warn), effets (icônes required, null skip+warn), talismans (`preferred`, non résolu skip+warn, toute la famille sur le vrai `equipment.json`), sets (combo→plan 1:1, combo non-résolu droppé entier), priorité substats (tiers→poids, collision de bucket, clé inconnue) |
| `apps/renderer/test/subValue.test.ts` | 5 tests — `flatVsPctTick` : verdict des deux côtés de la bascule, équivalent-flat exact, égalité pile à la bascule, garde tick %=0 |
| `apps/renderer/test/dmgValue.test.ts` | 4 tests — `dmgTickGains` : tri décroissant, monotonie delta→gain, CHC nul si crit-cap, base 0 → vide |
| `apps/renderer/test/buildAdvice.test.ts` | `computeAdvice` (Heroes) : no-gear silencieux, missing quasi-complet (≤2) vs WIP silencieux (early-return), sets (singleton / 3-of-4 ; pièce libre du set en inventaire vs portée par un autre vs absente vs réservée par la Worklist pour un autre héros / pour lui), qualité `poor` listée en une ligne, caps gaspillés — crit toléré ≤102 / PEN >100 (seuil arrondi >0), gem slots vides Talisman/EE + tip +5, upgrade agrégé (reforges non utilisés / 6★ non ascensionné / sous cap d'enhance), singularier/pluraliser, stat principale en % (arme, accessoire) |
| `apps/renderer/test/cpPrune.test.ts` | 23 tests — budget-combos & scorers : `keepTopN`/`keepTopPct` (top-N, préservation set requis, pin de la pièce équipée), `priorityScoreOf`/`magnitudeScoreOf` (pondération, exclusion combat-only), `allocateComboBudget` (produit borné, petits slots entiers, ordre d'entrée), proxy CP qui classe le gear fort, `cpStatWeights` (offensif ≫ dmg-reduce, poids ≥ 0) |
| `apps/renderer/test/heroPriority.test.ts` | 18 tests — store priorité par héros : `rankOrder` / `isLowerPriority` (non-classé < classé, unicité, strict), `reorderRank` (insertion positionnelle contiguë 1..N, clamp, immutabilité), `fillUnrankedByOrder` (préserve les rangs manuels, complète les non-classés par CP, compacte les trous, ignore les uid périmés) |
| `apps/renderer/test/weights.test.ts` | 6 tests — poids de priorité d'un héros (`lib/heroPriority/weights.ts`) : `hasPriority` / `effectivePriority` (vide, absente, que des zéros → aucune ; un poids → la priorité elle-même) ; `priorityOf` (filtres gardés avec poids → `"filters"`, filtres gardés sans poids ou absents + build sauvegardée → la plus récente, `"saved"`, rien → null) |
| `apps/renderer/test/rankDefaults.test.ts` | 7 tests — rangs par défaut des presets posés par App à l'import (`useRankDefaults`) : `rankDefaults` (inventaire neuf classé dans l'ordre donné, second passage sans nouveauté → `changed` faux et mêmes objets, nouveau venu au rang suivant sans toucher aux autres, clé vue mais sans rang jamais reclassée), `presetRankOrder` (= `presetGameOrder`) ; sources de `BuildsScreen` / `PresetsScreen` sans `gs.priority.seen` / `gs.presets.seen` ni `fillUnrankedByOrder` |
| `apps/renderer/test/sheetMinors.test.ts` | 14 tests — mineurs de fiche (revue 2026-10) : set Vitesse sur base + évo + éveil (Claire 133, Faenan 137, Delta 146), CHC bornée et `critRateUncapped` (Regina `crc`, conseil, réallocation crit-cap de `solveChunk`), CP float32 (trois fiches à ±1 en double), plats de `fromBuff` en `buffFlat` (ATK, EFF OAT_ADD, dominance), `composeMultStat` = `calcFinalStat` exact (héros × codex × valeurs) |
| `apps/renderer/test/dominance.test.ts` | 10 tests — `pruneDominatedForCp` : drop strict, ties/Pareto/groupes gardés, projection reforge, équivalence top-CP end-to-end via `solveChunk` |
| `apps/renderer/test/statRegistry.test.ts` | 13 tests — registre de stats : `PCT_ROLL_KEYS` = les variantes `pct`, `magnitudeScoreOf` ignore un main en % sur un axe plat seulement (Phantasm), `FINAL_STAT_KEYS` ↔ champs `FinalStats` (aucune clé legacy crc/chd/res…), pont `STAT_TO_PRIORITY` (couvre chaque variante `ROLL_NORMS`, cibles = vrais axes, identité hors collapses flat/%), tokens design complets, snapshot numérique `ROLL_NORMS`/`STAT_NORMS`, migration des clés legacy (idempotente, ordre préservé, entrée nullish) |
| `apps/renderer/test/worklist.test.ts` | 40 tests — `upsertWorklistEntry` (remplace par `heroUid`, garde l'ordre des autres, coches comprises), `loadWorklist` (entrée stockée sans `kind` lue comme pièce, deux entrées d'un héros → la première), lignes gemme (`worklistChangesFor` : build qui ne change qu'une gemme, `fromGem`, 0 ignorés, pièces puis gemmes, `toCount` = exemplaires gardés + rang ; appliquée = pièce sur le héros + assez d'exemplaires de la gemme, quel que soit l'emplacement — exemplaire déjà gardé qui ne coche pas la ligne du second, deux lignes d'un id dont la seconde attend son exemplaire après le retrait de la première, repli par rang dans l'entrée sans `toCount` ; `remainingChangeCount`, `worklistClaims` et `planWorklist` les ignorent, `reconcileWorklist` + `appliedNotice`), cible lue dans le snapshot courant (`worklistTarget` : nom et main de la pièce présente, repli sur `toName` / `toMain` stockés quand elle manque, rendu de l'écran), pièce disparue (ligne *stale*, hors du compte de `remainingChangeCount` et des réservations de `worklistClaims`, `reconcileWorklist` la garde et la signale une fois, au snapshot qui la perd, `goneNotice` compte les pièces et non les lignes, l'écran la dit « piece gone » sans dire la carte appliquée), issue d'Apply par cause (`equipAssignments` / `equipPieces`, `EQUIP_FAILURE`), toasts (store à timers factices, rendu de la pile), liens sortants de l'écran (héros d'une carte et porteur d'une ligne → « Optimize → », « in Gear » → Gear, avec leurs `aria-label` ; texte simple sans les callbacks) et ligne de réservation (`RESERVATION_NOTE`, présente file non vide, absente sinon) |
| `apps/renderer/test/worklistPlan.test.ts` | 20 tests — `planWorklist` (planification de transaction) : plan vide sans inventaire/entrées, entrées indépendantes (pas de deps), ordre **free-before-use** (l'entrée qui libère une pièce passe d'abord), **contention** (une copie voulue par deux héros) flaggée — même héros ×2 ≠ contention, plus de `superseded` (une entrée par héros), le repli `equipAssignments` rend `"ok"` et donne la pièce au héros, cycles free/need marqués mais applicables atomiquement (seuls les membres du cycle ; une entrée qui en dépend s'ordonne après), exclusion des changes applied (déjà équipé) / stale (disparu de l'inventaire) ; `worklistClaims` (réservations solveur) : cible de chaque change non appliqué → héros réclamant, changes déjà appliqués ignorés, double-claim = l'entrée la plus récente gagne, map vide sans inventaire |
| `apps/renderer/test/presets.test.ts` | 28 tests — onglet Presets : `presetRows` (ordre de l'éditeur du jeu : favoris, ordre du joueur, numéro, Master League après ; numéro à défaut, EE jamais dans le preset, porteur exact malgré une autre EE / une pièce de différence → pas porteur, pièce absente avec son slot du fil, pièce partagée flaggée des deux côtés, preset vide), `presetSignature` ; `presetClasses` (arme restreinte, accessoire restreint, deux classes gardées, repli référence → porteurs → associés, inconnue) ; `filterPresets` (filtre dans l'ordre du jeu, cartes vides / inconnues masquées) ; `evaluatePresetFor` (pièces du preset + l'EE du héros, pas celle du preset : −200 ATK d'une arme connue), `loss` 0 quand preset = meilleure tenue, null sans priorité ; `bestKnownFor` (build sauvegardée la plus récente > tenue actuelle, recomposée depuis ses pièces malgré des `finalStats` stockées fausses, avec les gemmes d'EE qu'elle avait allouées, re-notée avec la priorité courante ; une pièce absente de l'inventaire → tenue actuelle) ; store `gs.presetHeroes` (aller-retour, uid hors roster ignoré, un rôle par héros, stockage illisible) |
| `apps/renderer/test/presetHolds.test.ts` | 18 tests — presets du jeu dans le pool : `presetHolds` (pièces de chaque preset, EE et slots vides exclus), `presetBlockedUids` (preset visé rang 3 sans les rangs 1 et 2 mais avec le 4 et les non classés, rang 1 prend tout, visé non classé ne prend rien d'un autre, sans preset visé rien, pièce tenue par deux presets → le mieux classé), `presetHoldersOf` (tenants hors preset visé, mieux classé d'abord), rang par défaut = ordre du jeu (`presetGameOrder` + `fillUnrankedByOrder`, rang effacé gardé effacé) ; `allow()` sur le vrai contrat (`precomputeContext`) : sans preset visé / visé, requête sans table, cumul avec `excludedPieceUids` et `worklistClaims`, pièce portée par le héros lui-même ; pool de gemmes sans effet (`buildGemPool` garde les gemmes d'un Talisman tenu ; par `precomputeContext`, le Talisman d'un preset mieux classé sort du pool de pièces, ses gemmes restent dans `scoredGems`) |
| `apps/renderer/test/presetsGems.test.ts` | 13 tests — onglet Presets, réglage : `bestEeGemsFor` sur la table de gemmes réelle (jamais les gemmes du Talisman du preset, même libre, ni de l'EE d'un autre héros, ni du Talisman du héros ; EE libre réservée par la Worklist pour un autre héros hors pool, pour ce héros dans le pool ; gemme sertie gardée à sa place ; null sans priorité ou quand l'EE a déjà le meilleur ; score avec les gemmes proposées > tel que serti ; `eeGems` = gemmes serties compose comme l'EE), `alignToSockets` ; `presetWorklistFor` (pièces qui diffèrent puis lignes gemme de l'EE seules, pièce absente exclue, porteur sans rien à régler → rien, remplacement de l'entrée du héros) ; `priorityOf` (filtres gardés de l'Optimizer > build sauvegardée la plus récente > null, priorité sans poids ignorée) ; `gs.presetHeroes` dans la sauvegarde (aller-retour, l'entrée locale gagne, sauvegarde sans le champ) |
| `apps/renderer/test/presetLossRealRolls.test.ts` | 6 tests — perte de Presets en jets réels des deux côtés : un preset fait des pièces mêmes du build sauvé perd 0 (± 1e-9) malgré des `finalStats` stockées fausses, une pièce plus faible fait perdre, une pièce du build sauvé absente → `source: "current"`, les gemmes allouées remplacent les serties (allocation vide = gemmes serties gardées), `gemAllocationOverride` sur Talisman + EE (buckets, slot omis = gemmes serties, `eeGemOverride` = cas EE seul), `buildGemPool` sans option de preset (`@ts-expect-error` sur `presetBlocked`) garde les gemmes d'un Talisman verrouillé |
| `apps/renderer/test/presetCardOpen.test.ts` | 17 tests — onglet Presets, « Expand all » / « Collapse all » : `cardOpen` (sans commande ni clic → défaut ; commande sans clic ; clic de la même génération gagne ; clic d'une génération passée cède à la nouvelle commande ; clic sans commande, génération 0, gagne sur le défaut), `forceCards` (génération suivante) ; codecs de session `FORCED_CODEC` (aller-retour avec la génération, `cardOpen` arbitre comme avant ; valeur malformée → aucune commande) et `CHOICES_CODEC` (aller-retour num / id local, non-booléens écartés, non-objet → aucun clic), `cardChoice` (clic gardé tamponné de la commande courante) ; rendu statique de `PresetsScreen` sur un preset garni et un vide, commande semée par `initialCardCommand` (les deux boutons et leurs `title`, un seul `aria-expanded="true"` sans commande, deux après Expand all, aucun après Collapse all ; état relu de sessionStorage par `useSessionState` : Collapse all puis la carte vide ouverte à la main → elle seule ouverte, chip de classe et tri « Rank » relus, tri inconnu → In-game) |
| `apps/renderer/test/sessionViewState.test.ts` | 7 tests — états de vue gardés au changement d'onglet : codecs `jsonStringSet` (aller-retour d'une liste d'uids, entrées non-chaînes écartées, non-liste refusée) et `jsonOneOf` (valeur connue lue, inconnue refusée → défaut du hook) ; sources de `GearScreen` (`gs.gear.view`), d'`InventoryScreen` (`gs.inv.selected` / `.selection` / `.selectMode`, `gs.gear.scrap.filters` / `.specialFilters` / `.rule` / `.specialRule` / `.category` / `.selectMode`), `PresetsScreen` (`gs.presets.classFilter` / `.sort` / `.forced` / `.open`) et `OverviewView` (`gs.gear.breakdownView`) lues par `useSessionState` |
| `apps/renderer/test/recoPriority.test.ts` | 12 tests — priorité par défaut depuis la reco (U6) : `recoPriorityOf` (reco à un build → tiers 3/2/1, à plusieurs → la première, priorité seule sans mains ni sets, sans reco / sans build / priorité vide ou clé inconnue → null) ; `solveDecision` (`score` avec la priorité du héros, `score-with-reco`, `cp-fallback`, `cp` en mode CP) ; `samePriority` (stat absente = 0, poids modifié ou stat ajoutée/retirée → différent) ; `fetchReco` stubé (première build lue depuis `/api/reco/:id`, 404 et échec réseau → repli CP) |
| `apps/renderer/test/priorityBanner.test.ts` | 9 tests — rendu statique de la barre d'outils de l'Optimizer (segment Score \| CP puis un seul « Solve », plus de menu ▾ ni de « Solve CP », segment du mode courant pressé, « Loading reco… » désactivé, Cancel pendant un solve, bandeau sous la ligne du héros popovers fermés) et de `PriorityBanner` (aucune priorité : Load reco / Set priority / Use CP ; sans reco : Set priority / Use CP ; mode CP sans Use CP ; priorité de la reco : Edit / Clear) |
| `apps/renderer/test/gearCard.test.ts` | 13 tests — carte de pièce unique (U10b) : rendu statique de `GearCardBody`, la même pièce non projetée donne le même corps pour Gear et pour l'Optimizer (projection nulle comprise), seule la ligne du porteur diffère ; ligne rareté / slot, cadenas, dégradé horizontal, titre +15 et colonne `w-30` des deux côtés ; en-tête plein (G107) : nom sur deux lignes au plus (`line-clamp-2`, plus de `truncate`), slot et classe en deux `span` ; bloc Qualité (titre, aide, score, reachable, palier, barre) des deux côtés ; `effects="card"` rend le passif d'arme et les bonus de set 2 / 4 pièces, `effects="none"` ni l'un ni les autres, et l'EE en image + gemmes ; projection : ticks cyan et `T+n`, sans elle `LV n (base + reforges)` ; main stats dans la colonne de l'icône, sous rareté et slot, avant le portrait et les subs, en 12 px (G124) ; `headerAction` au bout de la rangée du nom (plein) ou après le portrait (compact) ; `compact` garde la carte compacte |
| `apps/renderer/test/pieceDelta.test.ts` | 9 tests — « pourquoi cette pièce ? » (G127) sur le vrai contrat (fiche d'un héros réel par `precomputeContext`) : `FINAL_STAT_KEYS` = `SOLVER_STATS` dans le même ordre ; arme vs arme portée, deltas par stat et total égaux à la différence des `computeScore` des deux builds qui ne diffèrent que par ce slot (aux troncatures du compose près, borne calculée et petite devant l'écart), pondération = Δ / `STAT_NORMS` × poids × 100 ; slot vide (côté porté nul) ; pièce identique (tout à zéro, « already equipped ») ; talisman avec l'allocation de gemmes du build contre le porté et ses gemmes socketées, allocation vide = ses propres gemmes ; changement d'`armorSetId` ; rendu statique de `PieceDeltaTooltip` (ordre des lignes, stats non pondérées repliées, total en gras, phrase négative, ligne de set, sans priorité) |
| `apps/renderer/test/gearDetailWearer.test.ts` | 6 tests — rendu statique de la carte de pièce : portrait du porteur en bouton « Optimize ‹héros› → » avec `onOptimizeWearer`, simple portrait sans lui et dans une infobulle (`inTooltip`), rien sans porteur ; `ItemDetail` : « Optimize wearer → » seul dans le pied, « Never use » en haut à droite (G124), grisé sur une pièce libre, absent sans le lien (et le pied avec lui) |
| `apps/renderer/test/headerU8.test.ts` | 8 tests — en-tête unique (U8) : `captureBadge` (chaque état Steam → libellé et ton, un seul vocabulaire, jamais « Steam · » ; `title` avec le dossier du jeu et la version du plugin vivant), `updateBadge` (« vX ready » une fois téléchargée, « vX available » en téléchargement ou à la main, rien à jour / en vérification / hors ligne), `dataVersionLabel` (version du jeu · hash · date de build, sans version du jeu sur un vieux tampon, « — » sans tampon) ; rendu statique de `GsHeader` (une seule pastille de capture, badge de mise à jour présent ou absent, son `title` renvoyant à Settings › Data & updates) et des étapes de première capture `FirstCapture` (renvoient au bouton de l'en-tête et à Setup, aucun bouton d'action) |
| `apps/renderer/test/heroPicker.test.ts` | 12 tests — sélecteur de héros unique (U10a) : rendu statique de `HeroPicker` en `single` (nom affiché du héros choisi, fermé ; ouvert, une ligne par héros avec portrait, le portrait fusionné d'un Core Fusion, le choisi `aria-selected`) et en `multi` (libellé, « N selected » et ✕ seulement si coché ; ouvert, cases à cocher cochées pour les héros choisis, portraits) ; `heroSearchHaystack` / `heroMatches` (un fusionné trouvé sous son nom affiché et sous le surnom de sa fiche de base, « fusion », requête vide, sans données) ; `heroListOrder` (rang puis CP puis capture, sans rang après les rangés, sans CP après ceux qui en ont, égalités stables, CP seul, entrée non modifiée) |
| `apps/renderer/test/tabs.test.ts` | 5 tests — noms d'onglets (U11, U13) : `parseTab` (un `gs.tab` rangé « Builds » / « Builder » / « Inventory » / « Home » → Heroes / Optimizer / Gear / Heroes, un onglet actuel inchangé, `null` / « nope » / « Debug » / `42` / « toString » → Heroes) ; rendu statique de `GsHeader` : les six libellés dans l'ordre Heroes, Optimizer, Presets, Teams, Worklist, Gear, aucun des anciens ni « Home » |
| `apps/renderer/test/gearScreen.test.ts` | 14 tests — onglet Gear (U13), rendu statique de `GearScreen` : sans inventaire les étapes de première capture (« No account captured yet ») quelle que soit la vue ; avec un inventaire de deux pièces, la barre Overview, Pieces, Scrap dans l'ordre, Overview avec « Gear quality distribution », Roster et Gear breakdown mais ni « Account snapshot », ni « Library », ni « System health » ; Pieces avec All / Gear / Special Gear ; Scrap avec le lien « Scrap 5★ + Scrap 6★ » et la phrase des tables sans prix de rebut ; `defaultRules("gear")` égale à `[filtres de SCRAP_5, filtres de SCRAP_6]`, ou aux filtres du set choisi par Use for Scrap (`gs.gear.scrap.default`) dont le lien porte alors le nom, deux sets → deux règles et le lien `Scrap 6★ + <nom>`, `title` du lien (« Back to the filters Gear › Scrap opens on », plus la description de chaque intégré) ; les puces de règles (`1 · <libellé>`, `+ Rule`, `×` et « Pieces matching any rule » à partir de deux règles seulement, rien sur Pieces) ; `BuildsScreen` sans inventaire montre `FirstCapture` |
| `apps/renderer/test/pieceUses.test.ts` | 5 tests — ce qui garde une pièce (`lib/inventory/pieceUses.ts`) : presets du jeu, presets locaux, builds enregistrés, équipes, Worklist ; source illisible → rien ne passe « Not in a preset » ; compte parmi les gardées |
| `apps/renderer/test/sortOut.test.ts` | Gear › Pieces › Sort out (`lib/inventory/sortOut.ts`) : groupe, raison et meilleures pièces de chaque réacteur et module, pièces protégées, rien de trié tant que les usages ne sont pas lus, cases de l'onglet. |
| `apps/renderer/test/scrapRules.test.ts` | 26 tests — règles de Gear › Scrap (`lib/inventory/scrapRules.ts`) : `matchesScrap` (chaque liste ne juge que sa catégorie, liste ou règle vide → rien, jamais un EE), les règles d'office de Special Gear, `withCopies` (`lib/inventory/copies.ts` : doublons par identifiant, comptés sur tout l'inventaire), `matchesAnyRule` (une 6★ 3/3/2/0 et une 5★ 2/2/1/0 passent « 6★, not ≥ 3/3/3/X » ou « 5★ », une 6★ 3/3/3/0 ou 4/4/4/4 ne passe ni l'une ni l'autre ; une seule règle = `matchesFilters`), `rulesCodec` (aller-retour d'un tableau, un objet seul — l'ancien format — lu comme une règle, `[]` reste vide, illisible ou sans objet → les règles du Scrap default), `ruleLabel` (les filtres de `SCRAP_CANDIDATES` → `5★ 6★ · not ≥ 3/3/3/X · unequipped · +0 · T0 · not reforged`, vide → `New rule`, un stat par son nom, plusieurs par leur nombre, la recherche en dernier ; les passifs +15 par libellé court joints par ` / `, puis ` ≥ <grade>` hors C — `DS DMG+ ≥ A`), `setRule` / `addRule` / `removeRule` (la dernière règle retirée → `[]`), `clampRuleIndex` |
| `apps/renderer/test/overviewSets.test.ts` | 2 tests — Gear › Overview (`computeStats` de `lib/gear/overviewStats.ts`) : les top sets et le catalogue portent l'`armorSetId` numérique (le clic vers Pieces filtre dessus), avec ou sans données du jeu |
| `apps/renderer/test/overviewQualityBar.test.ts` | 3 tests — barre de qualité de Gear › Overview (G107, `QualityBar`) : cinq `button` aux proportions, couleurs et `title` des boutons de palier, inertes à `count === 0`, un clic appelle `onDrill({ quality })` de sa tranche ; sans `onDrill` toutes inertes, le `title` réduit à l'aide |
| `apps/renderer/test/builderToolbar.test.ts` | 4 tests — lignes de la barre de l'Optimizer (G107) : ligne 1 en `flex-wrap`, Score \| CP, Solve, Filter (et ✕) puis les sept popovers de filtres sur une ligne, dans un groupe `ml-auto flex-wrap` (Unique gear à la suite de Sets, à la place de Mains, Weapons, Accessories et Talismans, demande 8 ; une ligne, G118), boutons en `h-6` (G117) ; ligne 2 Options en tête (G118), puis Reforge, Maxed only, Transistone potential et reset filters ; chaque badge compte les picks de son groupe, celui de +15 passives les picks de passifs des trois groupes (G114, G115) |
| `apps/renderer/test/builderScreenState.test.ts` | 6 tests — état de l'Optimizer autour des résultats (G134), `BuilderScreen` appelé en fonction sur un runtime de hooks minimal (effets de layout avant les passifs) et un faux orchestrator (`cancel` qui flushe tout de suite, sortie d'une solve annulée jetée) : la 3e ligne filtrée reste sélectionnée après le ✕ du Filter (index 13 dans la liste complète, même build sur la bande de cartes), l'épingle de Compare garde son build, Filter remet la sélection sur la première ligne filtrée ; Restore pendant une solve l'annule (build restauré affiché, sélectionné, `solving` à faux, résultats tardifs jetés) ; après la reco (fetch stubé, 404), la solve lit une bande ou une priorité posées pendant la récupération |
| `apps/renderer/test/presetOptimize.test.ts` | 20 tests — « Optimize preset → » : `presetOptimizePatch` (effets de l'arme, de l'accessoire et du talisman en `required`, talisman élargi à sa famille ; pièce absente ou sans effet → slot ouvert et note ; sous-stats de la tenue seule 4+/3/2 pièces → 3/2/1, talisman et EE à part ; fusion avec la reco, max des poids, ordre reco puis nombre de pièces, coupe à 5 ; tenue vide sans reco → aucune priorité ; mains de la reco seulement, sets de la reco seulement proposés ; fusion par `mergePreset` : bornes gardées, sets ouverts sans set) ; `outfitSetPlan` (4pc, 2pc + 2pc, 3 pièces → 2pc, aucun set ; vrais sets : 4 pièces d'un set à 2pc seul → 2pc, 2 ou 3 pièces d'un set à 4pc seul → rien) ; choix des sets (tenue cochée, reco décochée, plan commun listé une fois avec ses deux sources, aucun choix sans set, `withSetChoices` en OU ou aucun, fusion par `mergePreset` qui retire le set requis des exclus) ; `presetOptimizeNote` (avec et sans reco, sets nommés) ; `pendingSetChoice` (choix gardé pour le même héros et la même tenue seulement) |
| `apps/renderer/test/presetsOvercap.test.ts` | 9 tests — caps gaspillés : `overcapOf` (règle partagée Heroes / Presets : rien sous les caps, rien à 102 de crit pile ni à 100 de PEN, crit brut 142 avec `critRate` borné à 100 → 40 gaspillés et le texte de Heroes, repli sur `critRate` sans somme brute, PEN 120 → 20, deux axes crit d'abord) ; `presetOvercap` (ton d'avertissement à partir de `OVERCAP_WARN_PTS`, sans évaluation → rien, part des gemmes d'EE proposées vs telles que serties) |
| `apps/renderer/test/critCell.test.ts` | 7 tests — crit brut au-delà de 100 dans l'Optimizer : `critCellParts` (142 brut → `{ shown: 100, over: 42 }`, 100 pile et sous la borne → `over` 0, arrondi à 0,1, repli sur `critRate` sans somme brute) ; `critCellTitle` (142 → 40 gaspillés sur la tolérance de 102, 101,5 → dans le tampon, rien sous 100) ; `computeColumnRanges` (plage de heatmap crit lue sur la somme brute : 80 → 142) |
| `apps/renderer/test/deltaCp.test.ts` | 2 tests — `deltaCpLabel` : reforge `Off` → `ΔCP ±X` nu sans infobulle ; mode actif → `vs equipped (build at <mode>)` + infobulle |
| `apps/renderer/test/talismanPreferred.test.ts` | 8 tests — `talismanEffectPicks` sur le vrai contrat (`precomputeContext`) : préféré possédé → pool réduit à lui (variantes comprises ; famille du conseil : seul un 5★ possédé → lui, aucun membre → pool entier), non possédé ou écarté par un autre filtre (classe, portée « equipped ») → pool entier, `required` non possédé → pool vide, `excluded`, keep current verrouillé, champ absent → pool entier |
| `apps/renderer/test/singularityPassives.test.ts` | 10 tests — passifs +15 (`lib/singularityPassives.ts`, G114) : grades `C < B < A < S < S+` et `gradeAtLeast`, `passiveOf` sur une option réelle (300137 → famille DS, grade A ; 300147 → S+), famille rognée (« DMG Increase to target » de la table finit par une espace), desc sans lettre → grade null, sans nom → null ; `passiveOfGearPiece` / `passiveOfUiPiece` (rien sous +15) ; `passiveGroupOf` (armure = quatre pièces, talisman et EE → null) ; les 15 familles de la table dans son ordre, chacune avec un libellé court et les cinq grades ; `singularityGradeColor` (G115) : les cinq couleurs de la vraie table (C `#27D054` … S+ `#ff00ff`), une autre couleur dans la table l'emporte, sans table les cinq constantes |
| `apps/renderer/test/passivePicks.test.ts` | 7 tests — `passivePicks` sur le vrai contrat (`precomputeContext`, G114) : trois armes DS DMG+ A, DS DMG+ B et sans passif — `required` minGrade A → la première seule, C → les deux premières, jamais celle sans passif ; `excluded` → la troisième seule ; deux `required` = OU, chacun à son grade ; un `required` sur Armor laisse les armes et vide les casques sans passif ; pas « counted » (G116) : les pièces gardées par un `required` sont des clones au passif `combatOnly: false`, l'inventaire intact ; champ absent → pool entier ; `poolSizes[slot].passiveExcluded` compté |
| `apps/renderer/test/requestedPassives.test.ts` | 7 tests — passifs +15 demandés comptés (G116) sur le vrai contrat : arme DS DMG+ A (300137, 120 %) `required` → clone, `dmgUp` de la fiche (`computeFinalStats` sur le pool) + 120, la pièce d'inventaire intacte ; famille off → même référence, `excluded` → pièce écartée ; famille inconditionnelle (300116, 35 %) sur la fiche avec ou sans pick, jamais clonée ; armure vs Fire DMG- `required` → `dmgReduce`, aussi sous Only maxed ; les 15 familles de la table résolues en `dmgUp` / `dmgReduce` ; marque « +15 » : `countedPassivesOfBuild` / `countedPassivesTitle` (« +120% DS DMG+ (A) »), rendu statique de `ResultRow` (exposant cyan dans DMG UP% seul, tooltip, rien sans passif compté) |
| `apps/renderer/test/buildTodo.test.ts` | 9 tests — colonne « to do » (G116, G121, `buildTodoOf` sur les règles réelles d'`enhance.json`) : +15 R9 ascended en +15R9 → 0 ; +10 R6 6★ `unique` en +15R9 → à monter (+10 → +15), 3 reforges, à ascender, talisman non compté ; même pièce en +10R9 → 3 reforges + 1 à ascender ; déjà ascendue à +10 R6 en +10R9 → 3 reforges, pas d'ascension ; 6★ `rare` et 5★ `unique` en +10R9 → rien à ascender ; pièce qui n'ascende pas → 0 à son plafond +10 ; `disable` → null ; rendu statique : en-tête triable après swaps en +15R9, absent en `disable`, cellule = nombre + tooltip détaillé |
| `apps/renderer/test/inventoryCriteria.test.ts` | critères de Gear › Filter par catégorie (`CRITERIA`) : emplacements de chacun, critères sans section, `matchesFilters` entre Talisman, EE, Reactor et Module, sections de la fenêtre |
| `apps/renderer/test/inventoryPassives.test.ts` | 6 tests — section « +15 passive » de Gear › Filter (`matchesFilters`, G114) : famille cochée à C → tous ses grades, jamais une pièce sans passif ; grade minimum A → A et mieux ; OU entre familles ; sans pilule inactive, grade compris (`activeFilterCount` 0, 1 pour la section) ; `FILTER_CODEC` (aller-retour, champs absents → aucun à C, grade inconnu → C) |
| `apps/renderer/test/passivesPanel.test.ts` | 6 tests — Optimizer › +15 passives (G114, panneau à part depuis G115, ex-`effectsPassivePanel.test.ts`) : `passiveCatalogFromInventory` (par groupe, seules les familles portées, ordre de la table, compte possédé) ; rendu statique de `PassivesPanel` : une chip par famille, groupes Weapon / Accessory / Armor dans cet ordre, « no +15 passive » dans chaque groupe vide, `GradePicker` `Minimum grade for <label>` sur une chip `required` seulement (cinq lettres en gras aux couleurs des cartes, la choisie `aria-pressed` encadrée de sa couleur, les autres à 55 % et actives), `excluded` barrée, famille cochée que plus rien ne porte gardée |
| `apps/renderer/test/sidePanels.test.ts` | 8 tests — colonne de droite de l'Optimizer (sevih 16/12) : `toggleFold` ne garde que les entrées repliées, Fold all / Unfold all gardent la colonne, chaque id de `SIDE_PANELS` branché en `foldId`, un `Panel` replié ne montre que son titre (ni corps ni action), un `Panel` hors de la colonne inchangé, Library / Saved builds / Filter sets se replient un par un ; R-154 « Fold all » sur les seuls panneaux à l'écran, le résultat de reco hors de Library replié (`RecoStatusLines`) |
| `apps/renderer/test/uniqueGear.test.ts` | 17 tests — Optimizer › Unique gear (demande 8) : `uniqueGearCatalog` (toutes les pièces uniques de la classe du héros dans l'ordre des `setId`, nom de la plus haute étoile ; une famille de talismans sur ses étoiles ; stats principales vues sur l'emplacement, possédées = portables ; une pièce choisie d'une autre classe gardée), `uniqueGearView` (utilisables, puis « Owned, not with ‹stat› », puis « Not owned » ; `fitsMains` ; orphelin ambre ; `preferred` jamais désactivé ; une stat choisie qui n'est plus vue gardée), `uniqueGearPickCount` (une famille une fois), `cycleUniquePick` / `clearUniquePick` / `clearUniqueGear`, le rendu du panneau ; R-147 une stat choisie qu'aucune pièce n'a en ambre ; R-148 un choix sur une étoile de talisman vaut pour la famille, requis avant exclu (`familyState`, `spreadFamilyPicks`) ; R-150 `otherNames` |
| `apps/renderer/test/chaosPanel.test.ts` | 14 tests — Optimizer › Chaos (demande 8) : `availableChaos` (les pièces que le calcul peut prendre : portée, rangs, héros et pièces exclus, Worklist, classe), `chaosBestRanks` (meilleur rang par ligne de réacteur, ELEM à part, et par effet de module), `chaosPanelRows` (voulus et disponibles d'abord dans l'ordre, puis disponibles, puis non disponibles ; la lettre du meilleur rang disponible, le meilleur possédé à part ; une ligne voulue non disponible et l'effet d'une autre classe en ambre ; sans héros, chaque effet nomme sa classe), `orderAfterDrop` (réordonne ; une ligne non cochée lâchée parmi les voulues est cochée à cette place ; pas de dépôt sur une ligne non cochée ou non possédée), `orderAfterStep` (↑ / ↓), le rendu du panneau ; R-149 les lignes d'un même palier ont le même numéro, une ligne non possédée ne prend pas de place ; R-150 `dropsBelow` |
| `apps/renderer/test/mainExcludes.test.ts` | 5 tests — `mainExcludes` sur le vrai contrat (`precomputeContext`) : talisman ATK% exclu → hors du pool, HP% reste, champ absent → pool entier, exclusion + acceptables combinés, exclusion par slot (celle de l'arme laisse les talismans), slot vidé → `poolSizes.talisman.mainExcluded` |
| `apps/renderer/test/heroTracker.test.ts` | 11 tests — `buildHeroTrackerExport` (export hero-tracker outerpedia) : enveloppe versionnée clé = id héros de base, niveau/affinité résolus depuis les courbes XP (plancher lv5 / aff 1), niveau d'EE pris sur l'EE possédé (meilleure copie, gear non-EE ignoré), héros fusionné sous son id de base + bloc `core_fusion` (absent si non fusionné, tier 1 si niveau manquant), clamp `transcend_star` à la rareté de base et des valeurs hors domaine, héros inconnu de la game data exporté quand même |
| `apps/renderer/test/teams.test.ts` | 39 tests — teams (G139, `lib/teams/`) : nom de 1 à 40 caractères rogné (création, renommage, `defaultTeamName`), cinquième membre et doublon refusés, nouveau membre sur les filtres donnés sans build, réordonnancement (haut, bas, borné, héros inconnu inchangé), retrait et filtres d'un membre sans toucher aux autres, liste (nouvelle team en tête, suppression, mise à jour refusée ou inconnue = même liste) ; règle des pièces : exclusion d'un membre = pièces exclues ∪ builds des membres précédents (pas des suivants), slot vide sans effet, membre sans build ; pièces aux gemmes réservées (`reservedGemPieces`, G142) : builds des autres membres, avant comme après, jamais le sien, slot vide et membre sans build sans effet ; péremption : sans build → null, pièce disparue, pièce reprise par un membre précédent après réordonnancement (pas par un suivant), « + Worklist » écarte les périmés et les membres sans build ; entrées Worklist (`teamWorklistFor` : une par membre au build frais qui change quelque chose, dans l'ordre, déjà porté / hors roster écartés), `upsertWorklistEntries` (remplace l'entrée du héros, la team en tête, membre 1 d'abord), toast unique ; contexte de l'Optimizer (`teamContextOf` : place, taille, filtres, exclusion, pièces aux gemmes réservées, null quand disparu ; `teamSolveScope` : scope all, exclusion, gemmes réservées, main stats de Talisman réservées hors des `mainExcludes`, ni rang ni claim ni hold ni preset visé, tel quel sans team) ; main stat de Talisman unique dans une team (G143) : `reservedTalismanMains` (membres précédents seulement, jamais les suivants ni le sien, le premier qui la porte gagne, membre sans build / slot vide / Talisman sorti de l'inventaire sans effet), péremption par main stat avec le membre, réordonnancement qui rend périmé le nouveau second, Talisman lui-même repris compté une fois (pièce reprise), « + Worklist » l'écarte, `teamContextOf` porte les main stats et `talismanMainsNotice` (la ligne de la bannière) ; main stats des Talismans des autres membres (G144) : `teamTalismanBuffs` (autres membres, avant comme après, jamais le sien, valeur et drapeaux de la pièce ; non cumul : une par stat, la plus forte, le premier à égalité ; membre sans build, slot vide, Talisman disparu, main combat-only sans effet), `teamBuffTopUp` sur le Talisman du membre (ATK% 12 sous les 15 de la team → +3, 15 ou plus → rien, autre main ou sans Talisman → tout), `teamContextOf` les porte et `talismanBuffsNotice` (« Team talismans: ATK% +15% (A), CHD +12% (C) »), `teamSolveScope` les pose sans le membre ; stockage `gs.teams` (aller-retour avec `excludedHeroes` en Set et gemmes, team malformée sautée, membre malformé sauté, doublon et cinquième écartés, build malformé lu comme aucun, stockage illisible, clé au registre et dans la sauvegarde) |
| `apps/renderer/test/buildTeam.test.ts` | 15 tests — « Build team » (G140, `lib/teams/buildTeam.ts`) avec un solve factice : solves dans l'ordre de la team, meilleur résultat retenu, exclusion cumulée (le membre 3 ne reçoit ni les pièces du 1 ni celles du 2 tout juste retenues, ni les anciens builds ; gemmes réservées = builds des autres membres tels que les tient le passage, G142 ; main stats de Talisman réservées = celles des Talismans que le passage vient de retenir pour les précédents, jamais l'ancien build d'un suivant, G143 ; buffs de Talisman de team = le Talisman que le passage vient de retenir pour chaque précédent et le Talisman retenu actuel de chaque suivant, G144), membre sans résultat repassé sans build avec la raison et qui ne prend rien, Cancel pendant le membre 2 (1 et 2 retenus, 3 et 4 inchangés), mode de chaque membre (celui de son build retenu, Score sans) et ses propres filtres, règle de la reco de SOLVE (poids de la reco écrits en priorité, sinon CP pour ce passage) ; le toast (`teamBuildNotice`), la raison du bouton grisé (`buildTeamBlockedReason`), `deadSlotsReason` / `emptySolveReason` ; la carte Teams au repos, pendant un passage (Solving… sur le membre en cours, Cancel, Stopping), grisée (Optimizer en solve, autre team) et après (No build et la raison) |
| `apps/renderer/test/teamSolver.test.ts` | 2 tests — les solves des membres de « Build team » (G140, `lib/teams/teamSolver.ts`) sur un faux orchestrateur : la requête de l'Optimizer sous la règle de la team (scope all, l'exclusion, les gemmes réservées et les main stats de Talisman réservées, absentes quand il n'y en a pas, hors des `mainExcludes`, ni rang ni claim ni hold ni preset visé, topN / topK, sans épingle), le meilleur résultat rendu ; sans résultat → la raison du solveur (emplacement vidé), échec → son message, héros disparu → dit sans solve ; dispose |
| `apps/renderer/test/teamGemPool.test.ts` | 1 test — gem pool d'un membre en contexte de team (G142) sur le contrat réel (`data/derived/`), solve complet (`teamContextOf` → `teamSolveScope` → `solveArgsOf` → `precomputeContext` → `solveChunk` → `finalizeBuilds`) : une borne de CHD que seule la gemme du Talisman retenu par le membre 1 atteint → aucun build pour le membre 2 ; la même gemme sur le Talisman d'un héros hors team → sertie, borne tenue |
| `apps/renderer/test/teamTalismanMain.test.ts` | 1 test — main stat de Talisman unique dans une team (G143) sur le contrat réel (`data/derived/`), même solve complet que `teamGemPool.test.ts` : le membre 1 retient un Talisman CHD → le meilleur Talisman du membre 2 (CHD) sort de son pool, il reçoit le DEF% (`poolSizes.talisman` : 1 retenu, 1 compté en main stat exclue), ses `mainExcludes` vides ; Talisman DEF% au membre 1 → le membre 2 prend le CHD ; le membre 1 a le choix libre |
| `apps/renderer/test/teamTalismanBuff.test.ts` | 3 tests — main stats des Talismans des autres membres dans la fiche d'un membre (G144) sur le contrat réel (`data/derived/`), Talismans lus du fil (`parseGearPiece`, Executioner's Charm 6★) et même solve complet que `teamGemPool.test.ts` : main ATK% à 12 à +0 et 15 à +10, `teamContextOf` la porte à sa valeur ; une borne d'ATK que seul le Talisman ATK% du membre 2 fait atteindre au membre 1 → tenue en team, manquée hors team, même build, Score plus haut, CP identique (SOLVE et SOLVE CP) ; non cumul avec son propre Talisman : ATK% 12 sous les 15 de la team → fiche identique à celle d'un Talisman à 15 hors team, CP de sa propre fiche |
| `apps/renderer/test/lostHpSets.test.ts` | 14 tests — sets à PV perdus (G146, colonnes « @50% » depuis le 18/12) : `lostHpRateValue` (niveau 1 à 50 % → `v / 2`, `_HALF` → `v`, PV pleins → 0, 0 PV → `v`, `_HALF` au-dessus de 50 % sur 2·PV − PVmax, troncature entière et fraction arrondie au ‰ bornée à [0, 1], autre type → null) ; `combatEffectLines` à 50 % de PV (« counted at 50% HP: ATK +160% » après la ligne de Revenge niveau 2, +80 % au niveau 1, Swiftness SPD +50 %, Patience DEF +160 %), sans fraction ou autre effet inchangé ; fiche sur le catalogue de sets réel : Swiftness 2pc en taux de buff de vitesse sur le total base + équipement (140 → 210 au niveau 1, 280 à 6★ ; 2 pièces 150 / 200, [4,3] au niveau 1), Revenge 4pc en taux de buff d'ATK (+80 % niveau 1, +160 % à 6★, [4,4,4,3] niveau 1, 2 pièces rien), Patience sur la DEF seule, CP identique et fiche ordinaire sans fraction, `lostHpSetBuffs` (un buff par palier, aucun pour Weakness ni à PV pleins)  ; solve complet sur le contrat réel : chaque fiche est l'ordinaire, un build Swiftness porte `halfHp.spd` (= sa fiche avec `lostHpBucketAdds` à 0,5), les autres aucun ; un Min SPD que seule la SPD à 50 % atteint ne trouve rien ; `sheetUpperBound` majore les fiches ordinaires |
| `apps/renderer/test/halfHpColumns.test.ts` | 2 tests — colonnes « @50% » de la table : `halfHpKeysOf` (seules les stats qu'un set de résultat change), la cellule après sa stat, valeur avec le set, « — » sans, aucune sans colonne |
| `apps/renderer/test/optimizerHeadline.test.ts` | 3 tests — la ligne au-dessus des résultats : `presetHead` (nom et rang, ou « unranked »), `PRESET_KEPT_NOTE`, `heroRuleNote` (filtres du héros, portée des pièces, sets), le (?) de `RuleHelp` (règle et détail dans son `aria-label`) |
| `apps/renderer/test/teamSession.test.ts` | 10 tests — l'Optimizer en contexte de team (G139), `BuilderScreen` sur le runtime de hooks minimal de `builderScreenState.test.ts` et un faux orchestrateur : solve en contexte (`equippedScope` forcé à « all », ni `presetHolds` ni `worklistClaims` ni rang de héros ni preset visé, l'exclusion du membre passée), solve hors team inchangé, filtres du membre chargés et chaque changement écrit au membre seulement (jamais `heroFilters`), scope grisé, « Use for team » retient le résultat (pièces, mode, CP), absent hors team, changer de héros quitte le contexte (filtres du héros, règles du compte), contexte retiré sur le même héros → ses propres filtres ; l'état de solve signalé à App (`onSolvingChange`, garde de Build team, G140) ; main stats de Talisman des membres précédents (G143) : dans la requête, nommées dans la bannière, hors des filtres du membre, ni ligne ni champ sans elles ; main stats des Talismans des autres membres (G144) : `teamTalismanBuffs` dans la requête, « Team talismans: ATK% +15% (h2) » dans la bannière, ni ligne ni champ sans elles |
| `apps/renderer/test/teamsScreen.test.ts` | 6 tests — rendu statique de l'onglet Teams (G139) : état vide (à quoi sert l'onglet, « + New team »), sans capture, une team de 4 dans l'ordre avec un membre périmé (marque « Stale » et sa raison, team pleine sans sélecteur, « + Worklist (2) » et les membres écartés nommés), membre périmé par la main stat de son Talisman (G143 : « same talisman main stat as Akarie (member 1) », Talisman cerclé avec son infobulle, écarté de « + Worklist »), team avec de la place (sélecteur « + Add hero »), sélecteur avec les héros de la team grisés et non choisissables |

Run : `npm test --workspaces --if-present`. **Total : 300 tests** (core 22 : parse 11 + equip 11 · renderer 278 : solver 95, solveChunk 4, gemsCapped 16, setPlans 26, transfer 8, translateReco 10, workerCount 7, subValue 5, dmgValue 4, buildAdvice 16, cpPrune 23, heroPriority 21, dominance 10, statRegistry 11, worklistPlan 11, heroTracker 11).

### 3.4 Reverse engineering — libil2cpp.so

Formules clés viennent du dump libil2cpp.so (1.4.9 build, decompilé via
Ghidra/IDA). Adresses connues (1.4.9 → 1.4.14, dump du 2026-08-21 dans
`outerpedia-v3/.gamedata/apk/dumped/`) :
- `CFormula::CalcFinalStat` — RVA `0x2C59E48` → `0x2CB1C6C`
- `CFormula::CalcBattlePower` — RVA `0x2C59EE4` → `0x2CB1D08`

Les signatures C# (`dump.cs`) sont identiques entre les deux builds ; seules
les adresses bougent. Un nouveau dump se vérifie en cherchant
`static int CalcFinalStat(` dans `dump.cs`.

### 3.5 Sources externes

- **outerpedia** (repo public `Sevih/outerpedia`) — source des tables de jeu
  (artefacts `data/generated/solver/`). Les **images** viennent du bucket R2
  `img.outerpedia.com`. Le handler `/img/*` partagé (`img-cache.ts`, utilisé
  par le middleware Vite **et** le serveur Electron prod) résout en cascade :
  sprites bundlés (`apps/renderer/public/img`, les `ui/inven/*` absents de R2)
  → checkout local (dev, `.assets-staging/images` via `OUTERPEDIA_PATH`) →
  **cache disque** persistant → **R2** + écriture en cache → fallback
  `.png`→`.webp`. Alias de namespace : `ui/effect/*` → `equipment/*` (layout
  V2 → R2). Chaque asset n'est donc fetché qu'une fois. Cache :
  `.cache/outerpedia` en dev (gitignoré), `<userData>/outerpedia-cache` en
  prod. Le préfetch fond (prod) réchauffe les icônes d'équipement référencées
  par la donnée dérivée, une fois par hash de version. Coordonnées repo + SHA
  centralisés dans `repo-source.ts`.
- **Notes de RE historiques** — les dérivations détaillées (CalcFinalStat, CP,
  EE/Transcend inhérents, workflow des locks) vivaient dans la mémoire Claude du
  projet outerpedia-v2, aujourd'hui supprimée. Ce qui reste : le présent
  document (§2), les commentaires de tête de `compose-stats.ts` / `cp.ts` /
  `ratings.ts`, et le dossier `dev/legacy/outerpedia/docs/damage-calc/`
  (formules de dégâts 1.4.9).

### 3.6 Conventions de codage des stats

| Stat                | Stockage interne   | Display                  | Notes                              |
|---------------------|--------------------|--------------------------|------------------------------------|
| ATK / DEF / HP      | entier flat        | entier                   | `*Pct` variants pour les %         |
| SPD                 | entier             | entier                   | pas de variant percent              |
| CRC / CHD / DMGup / DMGRed / PEN | per-mille (×10) | percent display (÷10) | `ItemOptionValueRate` per-mille    |
| EFF / RES           | entier OU per-mille| **context-dependent**    | OAT_ADD flat sur acc/armor, OAT_RATE % sur EE/Talisman |
| CritDmgRed          | gear-only (pas baseline char) | percent       | E_CRI_DMG_REDUCE                   |

Pour les EE/Talisman : les passives in-game stockent en OAT_RATE → routées
en `buffPct.*` côté compose pour amplifier via `BuffValueRate` (vs un
prebake en flat qui ne match que si baseForRate ≈ 100).

---

## 4. Carte des modules engine

```
apps/renderer/src/
├── lib/
│   ├── composeBuild.ts            ← computeFinalStats(+FromPrefix) + aggregate(Gear/Prefix)Buckets (+ GemOverride)
│   ├── overcap.ts                 ← overcapOf + overcapText (caps CRC 102 / PEN 100 gaspillés, Heroes, Presets et tooltip crit de l'Optimizer)
│   ├── log/
│   │   └── appLog.ts               ← stampLine + appendBounded (journal borné de Settings › Advanced, APP_LOG_MAX = 500)
│   ├── heroPriority/
│   │   └── weights.ts              ← hasPriority + effectivePriority + priorityOf (poids de priorité d'un héros, une source : Optimizer, Presets, solveur)
│   ├── heroes/
│   │   ├── heroName.ts             ← displayNameOf + heroSearchHaystack + heroMatches (nom affiché et recherche de toutes les listes de héros, fiche fusionnée comprise)
│   │   └── heroListOrder.ts        ← heroListOrder (un seul tri des listes de héros : rang, CP, ordre de capture)
│   ├── presets/
│   │   ├── presetRows.ts           ← presets du jeu : pièces, porteurs, pièces absentes / partagées, classe, filtre / tri
│   │   ├── presetHolds.ts          ← presetHolds + presetBlockedUids (pièces des presets mieux classés hors du pool)
│   │   ├── cardOpen.ts             ← cardOpen + forceCards + cardChoice et codecs de session (cartes ouvertes / fermées sous « Expand all » / « Collapse all »)
│   │   ├── evaluate.ts             ← evaluatePresetFor + bestKnownFor + presetLoss + presetOvercap (preset noté sur un héros)
│   │   ├── eeGems.ts               ← bestEeGemsFor (gemmes d'EE par héros, pièces fixées)
│   │   ├── presetWorklist.ts       ← presetWorklistFor (entrée Worklist d'un héros du preset)
│   │   └── optimize.ts             ← presetOptimizePatch + presetOptimizeNote (« Optimize preset → » : effets requis, sous-stats prioritaires, sets au choix)
│   ├── storage/
│   │   ├── keys.ts                 ← registre des clés `gs.*` : stock, sauvegarde, élagage, libellé, module, règle de fusion à l'import
│   │   ├── transfer.ts             ← sauvegarde v2 (buildBackup / applyBackup, un fichier v1 s'importe toujours)
│   │   ├── importSignal.ts         ← onBackupImported (écrans et usePersistedState rechargent après un import)
│   │   ├── savedBuilds.ts          ← localStorage per-hero saved builds
│   │   ├── presetHeroes.ts         ← localStorage référence + associés par preset
│   │   ├── localPresets.ts         ← localStorage presets locaux (gardés dans GS, jamais envoyés au jeu)
│   │   ├── rankPriority.ts         ← modèle de rang partagé (héros, presets) : rankOrder, isLowerPriority, reorderRank, …
│   │   ├── presetPriority.ts       ← localStorage rang par preset
│   │   ├── rankDefaults.ts         ← rankDefaults + presetRankOrder (rangs par défaut des presets posés par App à l'import, `hooks/useRankDefaults.ts`)
│   │   ├── heroFilters.ts          ← localStorage filtres gardés par héros (possédés par App, écrits par l'Optimizer à chaque changement)
│   │   └── filterPresets.ts        ← localStorage per-hero filter snapshots
│   └── solver/
│       ├── types.ts                ← SolveRequest / SolveBuild / WorkerOutput / SolveFilters
│       ├── orchestrator.ts         ← pool de Web Workers, fan-out/in, merge top-N
│       ├── engine.ts               ← prepareContext + solveChunk + finalizeBuilds + simulateReforges + TopKHeap
│       ├── setPlans.ts             ← setsFeasible + armorSetWhitelist + allSetsComplete (set OR-of-AND model)
│       ├── builderFilters.ts       ← SolverFilters + reducer de l'Optimizer + INITIAL_FILTERS + filterDefaults (défauts héros de Settings › Solver) + buildSolveFilters
│       ├── reforge.ts              ← REFORGE_MODES (barre d'outils + Settings › Solver) + ReforgeContext + legacyReforgeMode / migrateReforge (la seule migration `useReforged`)
│       ├── gems.ts                 ← buildGemPool + scoreGemPool + allocateGems + allocateGemsByCp + gemSlotsOf
│       ├── ratings.ts              ← computeCheapRatings + computeScore + STAT_NORMS + ROLL_NORMS + STAT_TO_PRIORITY
│       └── cp.ts                   ← calcBattlePower + makeCpEvaluator
├── workers/
│   └── solver.worker.ts            ← IPC adapter, MessageChannel yield
├── design/
│   ├── GearCard.tsx                ← carte de pièce unique : `GearCardBody` (Gear, infobulles Heroes / Presets, Optimizer ; `effects`, `projection`, `compact`), `GearCardPanel`
│   ├── gearCardText.ts             ← aides pures de la carte : `statLong`, `pickSetLevel`, `QUALITY_TONE`, `QUALITY_HELP`, libellés compacts, `singularityGrade` / `singularityShortLabel`
│   └── HeroPicker.tsx              ← sélecteur de héros unique, `single` / `multi` (Optimizer, Don't take from…, Presets Reference / Associated)
└── screens/
    ├── FirstCapture.tsx            ← étapes de première capture (Heroes et Gear sans inventaire)
    ├── gear/                       ← GearScreen.tsx (sous-onglets Overview / Pieces / Scrap) + OverviewView.tsx (ex-Home) + overview/ (cartes, icônes, primitives)
    ├── inventory/                  ← InventoryScreen.tsx (Gear › Pieces et › Scrap, `mode`) + filters.ts, FilterModal, VirtualGearGrid, ItemDetail…
    ├── BuildsScreen.tsx            ← per-hero current build cards (uses calcBattlePower)
    ├── presets/PresetsScreen.tsx   ← onglet Presets : ordre du jeu, filtre / tri par classe ou priorité, rang par preset, Expand all / Collapse all, grille du jeu, preset noté sur la référence et les associés, gemmes d'EE, overcap, + Worklist, Optimize → / Optimize preset →
    └── builder/                    ← BuilderScreen.tsx (useReducer(SolverFilters) + mise en page) + useSolverSession.ts
                                      (orchestrator wiring) + un module par panneau, ResultsTable, RightSidebar (Library)…

packages/core/src/
├── types.ts                       ← GearPiece, Character, Inventory, StatType, RolledStat
├── raw.ts                         ← RawUserItem / RawUserCharacter / RawPreset (capture JSON shapes)
├── gamedata.ts                    ← GameData + tous les *Table types
├── stats.ts                       ← resolveStat (OptionID → ResolvedStat)
├── parse.ts                       ← parseInventory (raw → Inventory)
├── compose-stats.ts               ← composeCharStats (no-gear stats per hero)
├── rules.ts                       ← gameRulesOf / DEFAULT_RULES (gemmes, reforges, évolutions lues du contrat)
└── index.ts                       ← re-exports publics
```
