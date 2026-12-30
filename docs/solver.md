# Solver — fonctionnement & UI

Ce doc décrit le **gear-solver** (onglet Optimizer), ses panneaux d'interface,
son pipeline interne, et les choix d'architecture qui le sous-tendent.

> Architecture générale du repo : [architecture.md](architecture.md).
> Toutes les formules (compose, CP, ratings, score, gems, reforge, top-%,
> heap) + leurs validations : [reference.md](reference.md).

---

## 1. Vue d'avion

```
BuilderScreen.tsx (React, main thread)
  │
  ├─ useReducer(SolverFilters)   ← panneaux + sidebar/footer contrôlés
  │
  ├─ SolverOrchestrator           ← pool de Web Workers (hardwareConcurrency-1, ou les cœurs permis moins un avec « Processor cores » ; override gs.solver.workerCount)
  │     │
  │     │  phases 1-3 : precomputeContext (main thread, 1×)
  │     │               précompute héros + pools + prune budget
  │     │  fan-out (postMessage, précalcul broadcast via req.precomputed)
  │     ▼
  │  ┌─────────────────────────────────────────────┐
  │  │ solver.worker.ts × W   (parallèle, sans IPC)│
  │  │   └─ engine.ts                              │
  │  │       phase 4   : cartesian + set-prune    │
  │  │       phase 5   : compose + ratings + heap │
  │  │       phase 6   : finalize CP (top-N)      │
  │  └─────────────────────────────────────────────┘
  │     │  fan-in  (result + progress)
  │     ▼
  └─ table résultats + bottom gear band + footer (P/S/Results)
```

Un seul **orchestrator** vit pour toute la durée de l'écran. Les **workers**
sont créés à la première solve et conservés entre runs (le démarrage d'un
Worker coûte ~30 ms + transfert de l'inventaire + gameData, à amortir).

---

## 2. Modes : SOLVE vs SOLVE CP

| Mode (Score \| CP, puis Solve) | Objectif                | Sort key                          | Coût hot-path |
|-----------|-------------------------|-----------------------------------|---------------|
| **SOLVE**    | Maximise un **Score** pondéré par les priorités utilisateur (`Σ priority × final / norm`). Utile quand on sait quel profil de stats viser. | `score`             | `compose + cheap ratings` |
| **SOLVE CP** | Maximise le **Combat Power** in-game (`CalcBattlePower` reverse-engineered). Mono-objectif. | `cp` (calculé dans la boucle) | `compose + cheap ratings + cp` |

CP est cher : par défaut il est calculé **uniquement pour le top-N** en SOLVE
(paresseux, dans `finalizeBuilds`, juste pour l'affichage) et **pour chaque combo**
en SOLVE CP (sort key oblige).

Deux optimisations réduisent le coût par combo en SOLVE CP : (1) un **évaluateur CP
préparé** (`makeCpEvaluator`) capture les bonus constants (star/skill/EE/fusion) une
fois → plus d'allocation d'objet `CpArgs` ni de re-dérivation par combo, **bit-identique**
à `calcBattlePower` ; (2) les **cheap ratings sont différés** au `finalizeBuilds` (top-N
seulement) quand aucun filtre de rating **hors Score** n'est posé (un band Score ne
désactive pas le différé — le Score dérive des `FinalStats`, pas des ratings) —
symétrique au CP-lazy de SOLVE, puisque le heap est trié par CP, pas par les ratings.

Le filtre CP utilisateur (`cp min/max`) est appliqué **dans la boucle** dès qu'il
est actif — y compris en mode SOLVE, où CP est alors calculé par combo. C'est requis
pour la justesse : différer le filtre à `finalizeBuilds` laissait le heap se remplir
du top-K **par score** puis retirait a posteriori les builds hors-CP, évinçant des
builds valides classés juste hors top-K (perte de recall / sous-retour). Idem pour le
filtre `upg` (résolu en amont depuis le loadout équipé, appliqué in-loop). Les re-checks
au finalize deviennent des no-op idempotents.

---

## 3. Pipeline détaillé

Les phases 1-3 (`precomputeContext`) tournent **une fois sur le main thread**
(orchestrator) et le résultat est broadcast aux workers via
`SolveRequestMsg.precomputed` — un worker ne les refait jamais. Les phases 4-6 tournent **dans chaque worker,
sur son chunk**.

### Phase 1 — Précompute hero
- `composeCharStats(hero)` → `baseline` (no-gear stats) + `scaling` (per-axis CalcFinalStat ingredients pour ATK/DEF/HP/EFF/RES). Réutilisé pour chaque combo.
- Récupère l'EE équipé sur le héros (fixe — le solver ne l'énumère pas).
- Skills du perso (first/second/ultimate/chainPassive) pour CP.

### Phase 2 — Pools par slot
Pour chaque slot ∈ {weapon, helmet, armor, gloves, boots, accessory, ooparts} :
filtre les pièces de l'inventaire :
- `g.slot === slot`
- exclu selon `equippedScope` (`none`/`lower`/`all`) si équipé sur un **autre** héros — `lower` gate via `isLowerPriority(heroPriority, …)` (cf. § 4, popover Options, Equipped items). Le « propriétaire » est le **claim worklist s'il existe, sinon `equippedBy`** : une pièce réservée par le build en attente d'un autre héros (`worklistClaims`, uid → héros réclamant, changes non appliqués seulement) est traitée comme équipée sur lui — le scope + rank s'appliquent aux réservations comme au gear réel
- exclu si `g.uid ∈ excludedPieceUids` (exclusion **globale** account-wide, clic-droit Gear — vérifié en premier)
- exclu si `g.equippedBy ∈ excludedHeroes` (idem via le propriétaire effectif)
- exclu si sous le **plancher « Maxed only »** (`meetsMaxedFloor`) : le toggle = **zéro extrapolation** — le plafond de chaque pièce dans le mode reforge (`pieceReforgePlan`, celui de la projection) devient son plancher d'investissement (pièces **déjà** à leur plafond ou mieux, notées sur leurs vrais rolls, projection sautée). Off → aucun gate ; 6★ `unique` : +10R6 → enhance ≥ 10 & reforges ≥ 6 ; +10R9 → ≥ 10 & ≥ 9 ; +15R9 → ≥ 15 & ≥ 9 ; pièce qui ne s'élève pas (sous 6★, ou 6★ non `unique`) : +10 & son propre budget (son étoile, 6 pour une 6★) quel que soit le mode ; pièce sans étoile (absente du contrat) : plancher du mode. Talisman : plancher enhance seul (pas de reforge sur gemmes), borné à son plafond +10 (`enhance.maxEnhanceLevel` : pas de singularité, un plancher +15 vidait le pool)
- exclu si `classLimit` ≠ classe du héros
- exclu si sous le **gate `minQuality`** (Options › Min quality) : le palier de qualité de la pièce (`QUALITY_TIERS`) est sous le palier choisi ; Talisman / EE (sans qualité, palier null) ne sont jamais écartés ; `minQuality` null = pas de gate
- exclu si l'une de ses mains d'option (hors `combatOnly`) est une **main exclue** du slot (`mainExcludes`), avant le test des acceptables ; le nombre de pièces ainsi écartées remonte dans `poolSizes[slot].mainExcluded`
- exclu si **main pick** actif pour ce slot et qu'aucune de ses mains d'option n'est dans les picks
- exclu si **effect chip** (weapon/accessory) marqué `excluded` ; ou marqué `required` et le `setId` de la pièce (identité d'effet `UniqueOptionID`) ne match pas — la comparaison est **délibérément** sur `setId`, pas sur `effectIcon` (des effets distincts partagent une icône, ex. la famille Recklessness)
- exclu par les **passifs +15** (`passivePicks`, par groupe : weapon, accessory, les quatre pièces d'armure — `passiveGroupOf`) : la famille du passif que la pièce porte déjà (son main `source === "singularity"`, nom de l'option Singularity ; grade = la lettre qui ouvre son `desc`, `C < B < A < S < S+`) est `excluded` dans son groupe, à n'importe quel grade ; ou le groupe a au moins un `required` et la pièce n'en porte aucun à son `minGrade` ou mieux (OU entre les `required` ; une pièce sans passif, sous +15, ou à grade illisible est écartée). Le passif projeté par le mode +15 (`addProjectedSingularity`) est ajouté après ce filtre et n'y compte pas ; le nombre de pièces ainsi écartées remonte dans `poolSizes[slot].passiveExcluded`. **Passif demandé compté** (G116) : après la projection du pool (et aussi sous Only maxed ou Off, le passif étant un vrai roll), une pièce dont le passif conditionnel (`combatOnly` : vs élément, dans la Singularité dimensionnelle, Ultimate Skill) est d'une famille `required` de son groupe entre au pool en **clone** dont l'entrée `singularity` passe à `combatOnly: false` (`withRequestedPassiveCounted`, `lib/singularityPassives.ts` ; l'inventaire n'est jamais muté) : `composeBuild` la route par `fromBuff` vers `dmgUp` (armes, accessoires) ou `dmgReduce` (armures), donc dans la colonne, les ratings, les Stat filters et le classement du prune — demander « DS DMG+ ≥ A », c'est bâtir pour la Singularité. Les 15 familles de `singularity-options.json` se résolvent toutes en `ST_DMG_BOOST` ou `ST_DMG_REDUCE_RATE` (`OAT_ADD`) ; une famille `excluded`, off ou inconditionnelle (déjà sur la fiche) n'est pas touchée
- exclu si `armorSetId ∈ excludedSets`

Toggle **`keepCurrent`** : si la pièce actuellement équipée par le héros existe pour ce slot, le pool est restreint à `[currentPiece]` (le solver ne touche pas au slot). Les slots ainsi verrouillés sont **exemptés** du set-prune ci-dessous.

**Set-prune du pool armor** (`armorSetWhitelist`, pur) : quand les sets contraignent
**entièrement** l'armor (un plan `2pc A + 2pc B` ou `4pc A` → `Σcount === 4`, aucun slot
libre), les pools helmet/armor/gloves/boots sont **élagués** aux seuls sets admissibles
**avant** le cartésien — énorme réduction sur les recherches sets-contraintes. Un set requis
**seul** (`2pc A`, slots libres) n'élague rien par défaut : il faut garder de quoi compléter.
Le toggle **Allow broken sets** (cf. § 4, popover Options) renverse ça : à *false*, les slots libres
doivent eux aussi former un set complet → la whitelist se restreint aux sets requis + *formables*
(présents dans ≥2 slots armor) et un check leaf rejette les builds à singleton (cf. phase 4).

### Phase 3 — Prune par budget de combos (heuristique)
Tourne dès que `topPct < 100`. **Point clé** : le cap est un **budget de combos
ABSOLU**, pas un pourcentage par slot — un % ne borne pas le **produit** (30 % de
sept pools de ~40-50 = encore ~`7e8` ; mesuré : **703 M / 142 s** en mode Score
avec priorité). `allocateComboBudget` répartit (water-filling) un nombre de pièces
à garder **par slot** pour que `∏ keep ≤ budget` (slots petits gardés entiers, le
surplus va aux gros slots armor). Budget de référence `COMBO_BUDGET = 8 M` à Top% 30 (≈ 1-2 s de
solve — Score est plus coûteux par combo que CP), **scalé par le slider Top%**
(`budget = 8M × topPct/30`, ~16 M au défaut 60 ; `topPct = 100` rebascule en exhaustif). Talisman
inclus, l'**EE jamais** (pas de pool EE — pièce équipée unique, toujours
exempte) ; slots `keepCurrent` exemptés.

Le budget s'applique à **toutes** les branches ; seule la **clé de ranking par
slot** (l'objectif) diffère. Chaque branche appelle
`keepTopUnion(pool, objectif, floorScorers, keep, requiredSetIds, pin)` :

**Rétention des mins** (`floorScorers`) : un filtre de stat avec une borne **min** est une contrainte dure ;
classer par le seul objectif pouvait élaguer les pièces dont la borne a besoin, et le solve rendait 0 build alors
qu'un build faisable existait (reproduit : priorité spd + chc + eff, min eff 570). D'où un scorer par stat bornée
en min (`priorityScoreOf({ [stat]: 1 })`, la magnitude de ses propres jets), et `keepTopUnion` garde l'**union**
de la tranche de l'objectif et d'une tranche par scorer, le budget du slot partagé à parts égales
(`⌈keep / (k + 1)⌉` chacun), donc l'union reste ≤ `keep` et le budget ∏ tient. Une borne **max** n'y entre pas
(le filtre in-loop la tient). Sans borne min, `keepTopUnion` = `keepTopN` par l'objectif.

Un scorer n'est **engagé que s'il sert** (G145) : il retire à l'objectif sa part du budget, et engagé pour un Min que
les builds de l'objectif atteignaient déjà, il coupait ceux-là, ses pièces les plus fortes faisant dépasser un Max sur
la même stat (Max SPD 164 seul → des builds à 162 ; Min 162 + Max 164 → aucun). Le prune garde d'abord la seule tranche
de l'objectif, puis majore la fiche sur cette tranche (`sheetUpperBound` : chaque entrée de bucket à son maximum par
slot, sommée ; la part gemmes Talisman + EE au mieux de leurs gemmes serties ou des `gemSlots` plus fortes du pool ; le
meilleur bonus de set, un 4-pc ou deux 2-pc, sur les sets et niveaux des pools armor, sets à PV perdus jamais
comptés ; les buffs de team entiers) ; un
Min sous cette borne engage son scorer, le slot est recoupé et les autres Min revérifiés, jusqu'à stabilité. Un Min que
la tranche de l'objectif atteint laisse donc les pools tels que sans lui.

**a) Priorité explicite (SOLVE)** — `priorityScoreOf` :
```
score(piece) = Σ_rolls priority[STAT_TO_PRIORITY[roll.stat]] × (value / ROLL_NORMS[roll.stat])
```
**Normalisation cruciale** : `ROLL_NORMS` (magnitude *par-roll*) — pas `STAT_NORMS`
(magnitude finale endgame) ; les deux échelles diffèrent ~100×. Sans elle, les
rolls flat à grosse magnitude écrasent les rolls % à priorité égale. Le mapping
jet → axe (`STAT_TO_PRIORITY`, dérivé de `lib/statRegistry.ts`) fait partager à `atkPct` et `atk` flat la même
clé de priorité `atk` ; les autres clés sont les noms moteur eux-mêmes (`critRate`, `critDmg`, `effRes`…). Les main-options *combat-only* (+15 singularité conditionnels)
sont ignorées (pas sur la feuille de stats visée), comme un main en % sur un axe sans
variante % (le −30 % SPD de Phantasm : pas de norme de roll, `isPctRollWithoutNorm` de
`statRegistry.ts`, au lieu d'être compté −1,5 jet comme −30 SPD plats). Même règle en (c).

**b) SOLVE CP** — les priorités de stats n'y jouent pas (sevih, 24/12 : `steeringPriority`), ni pour les pièces, ni pour les
ticks de reforge, ni pour les gemmes ; elles ne servent qu'à la colonne Score. `cpRankings` (`cpRanking.ts`) : chaque candidat vaut **le CP de la meilleure tenue dont
il peut faire partie**. Une tenue de référence est montée depuis ce que le héros porte (meilleure pièce de chaque slot tour
à tour, puis meilleure disposition de sets : un 4 pièces ou deux paires) ; une pièce d'armure prend le meilleur de cette
tenue et de la meilleure disposition qui contient son set. Une tenue au-delà d'un **max** de stat vaut moins, à
proportion du dépassement. **Pin** de la pièce équipée → le solve ne rend jamais un CP <
l'équipé. Avant le 22/12, chaque pièce était notée dans la tenue portée : sur un héros peu équipé, les bonnes pièces
sortaient (K : 93 945 → 116 521 CP). Mesuré sur 20 héros : un budget 4 à 8 fois plus large ne trouve rien de mieux.

**c) SOLVE (Score) sans priorité** — `magnitudeScoreOf` (magnitude brute des rolls) :
pas d'objectif (le score serait 0 partout), mais le produit **doit** rester borné
(sinon cartésien complet) → on garde les pièces les mieux rollées par slot. Le
bouton Solve de l'Optimizer n'y mène plus (priorité de la reco, sinon CP, § 4, barre d'outils ligne 1) ;
la branche reste celle de l'estimation pré-solve et du moteur appelé sans poids.

**d) Seconde recherche d'un SOLVE (Score)** (sevih, 20/12) — `SolveRequest.columnRef` : quand le budget a laissé des
pièces de côté (`PrecomputedSolveContext.pruned`), l'orchestrateur relance une recherche dont les pièces sont classées
sur ce pour quoi le héros est bâti : la **règle** du membre d'équipe, du preset visé, sinon de la classe
(`SolveInputs.rule` ; Score, donc les soigneurs par défaut, n'en a pas). Chaque pièce vaut le rating de cette colonne
quand elle remplace celle de son slot dans le **meilleur build que la première recherche a trouvé pour la colonne**
(sets, plafond CHC et gemmes comptés ; la tenue portée s'il n'y en a aucun). Sur un grand stock sans set imposé, les
pièces des plus gros dégâts n'étaient pas essayées (Dahlia : 10 à 12 par slot sur 66 à 146, +35 % de dégâts trouvés).
SOLVE CP a la sienne (d bis). Sautée à Top % 100, quand rien n'est coupé ou quand elle n'ajouterait aucune pièce. Coût : à peu près
une recherche de plus ; les compteurs P / S s'additionnent.

**d bis) Seconde recherche de SOLVE CP** (sevih, 24/12) — `SolveRequest.cpRef` : les gemmes (`allocateGemsByCp`) et les
pièces Chaos (`pickChaos`) sont choisies une fois, avant la recherche, sur la tenue **portée** ; sur le résultat, bien
différent, ce n'étaient plus les meilleures. L'orchestrateur relance donc une recherche dont la référence est le
**meilleur build de la première** (ses pièces, son Chaos, ses gemmes), y compris pour classer et épingler les pièces, et
fusionne les deux listes : à pièces égales, le plus haut CP (`mergeResults`). Une seule relance. `upg` et les droits sur
les pièces restent ceux de la vraie tenue ; les poids des ticks de reforge aussi, pour que les cartes montrent ceux des
deux recherches. Toujours tentée, sauf sans résultat ou quand pièces, Chaos et gemmes seraient les mêmes ; après une
relance pour les Mins, elle garde les mêmes pièces (`minRescue`). Une annulation pendant la seconde rend la première. Un
build de la seconde porte `cpRef` : relu après un import (`reevaluateBuilds`), il est repesé sur la même référence.
Mesuré sur 15 héros équipés, l'écart au meilleur CP connu passe de 1,1 % à 0 (médiane) et de 9,9 % à 0,9 % (pire) ; avec
des priorités posées, de 5,3 % à 0 et de 27,3 % à 0,9 %. Coût : à peu près une recherche de plus.

**d ter) Relance avec un autre réacteur** (GS-4, 27/12) — `SolveRequest.minReactor` : le réacteur est choisi avant la recherche, sans
regarder les Mins. Sans aucun build sous un Min de stat, après la relance des pièces (`minRescue`), l'orchestrateur essaie le réacteur
**porté**, puis celui qui laisse le moins de Mins manquants sur la tenue de référence (`reactorForMins`) ; un réacteur déjà essayé, ou qui
ne donne plus d'aucune des stats demandées, est sauté. La seconde recherche garde le réacteur trouvé et le build le porte (`minReactor`),
pour `reevaluateBuilds`. Une recherche qui trouve quelque chose n'est jamais relancée pour ça : ses résultats ne changent pas.
Pendant ces relances (`minRescue` comprise), `onProgress` porte `retry` et l'écran le dit (R-528).

**e) Gemmes de la colonne** (sevih, 20/12) — `SolveRequest.column`, `columnGems.ts` : la boucle pose les gemmes selon
la priorité. Chaque processus reprend ensuite ses meilleurs builds de la colonne (`columnGemsKept` : 8 000 répartis entre les processus, 400 chacun au moins ; 20 avant le 30/12 : le résultat dépendait du nombre de processus) et échange
leurs gemmes une à une, chaque fois l'échange qui monte le plus la colonne, tant que le build reste dans les filtres.
Le résultat porte `gemsFor` et s'ajoute aux mêmes pièces avec les gemmes de la priorité (`buildSig`). Pas de gemme
DMG RED sans priorité dessus : les EHP ne la comptent que sur des coups normaux.

Protection des sets requis : pour chaque set requis (2pc / 4pc d'un plan) non représenté
dans la slice budget, `keepTopN` ré-ajoute hors budget **son seul meilleur
membre** (au score) — identique pour les trois clés et pour chaque tranche de `keepTopUnion`. Ré-ajouter *tous* les
membres (ancien comportement) refaisait exploser le budget. Le **pin** de la
pièce équipée vaut pour tout SOLVE CP (« jamais sous le CP équipé » ; sa seconde recherche épingle sa référence).
SOLVE (Score) n'épingle rien.

**Prune de dominance CP** (`pruneDominatedForCp`, SOLVE CP seulement, après le budget — qu'il ait tourné ou
non, Top % 100 compris — et toutes les autres étapes, sur les pools exacts que le cartésien itère) : le CP est monotone dans chaque stat de gear, donc une pièce
dont la contribution (`aggregatePrefixBuckets([pièce])`, sur les seuls axes que lit la compose) est ≤ à celle
d'une autre sur tous les axes et < sur un ne peut jamais donner un meilleur CP — elle sort avant le cartésien.
Comparaison **dans un même groupe** : même effet (`setId`) pour arme et accessoire, même set d'armure pour
tête / torse / gants / bottes ; Talisman et EE jamais élagués (leurs gemmes viennent de l'allocation globale, et le
reroute crit-cap par combo casse la monotonie). Désactivé dès qu'une contrainte pourrait rendre seul faisable un
build plus faible : une borne **max** de stat, ou **n'importe quelle** borne de rating / CP / Swaps (`upg`). Les
bornes min de stat restent compatibles (le dominant les tient dès que le dominé les tient). Les slots
`keepCurrent` sont exemptés.

### Phase 4 — Cartesian + set-prune
Énumération nested loop : `weapon × helmet × armor × gloves × boots × accessory × ooparts`.
- **Partition** : l'index aplati des boucles externes — weapon × helmet, un niveau plus bas (armor, gloves, boots)
  tant qu'il fait moins de 4 unités par chunk (`partitionDepthOf`) — est réparti entre les `chunkCount` chunks, l'unité
  `u` au chunk `u % chunkCount` ; chaque worker parcourt des sous-arbres disjoints → embarrassingly parallel, aucune comm
  inter-worker, rien de refait deux fois sous le niveau de partition.
- **Set tracking** : à chaque slot armor, `incSet(armorSetId)` au début de la pièce, `decSet` après l'inner loop.
- **Mid-tree pruning** : à chaque depth `D` (D armor slots itérés, `4-D` restants), pour chaque set requis (2pc ou 4pc) on vérifie qu'il reste assez de slots pour atteindre le seuil. Sinon, `continue` au prochain frère.
- **Leaf no-broken-set** : si **Allow broken sets** est *off*, à la profondeur boots (`remaining === 0`) on rejette aussi tout build dont le tally `setCount` n'est pas « complet » (`allSetsComplete` : tout set présent ≥2 ET 4 pièces armor toutes set-trackées → soit un 4pc, soit deux 2pc). Check leaf-only : un singleton mid-tree peut encore s'apparier plus bas.

### Phase 5 — Per-combo : compose + ratings + filtres + heap
Pour chaque combo qui passe phase 4 :

1. **Compose** sur des **buckets typés** (`BucketArray` de `composeBuild.ts` : un `Float64Array`, les quatre
   buckets à index fixes catégorie × stat — un clone est un `.set`, une stat absente lit 0, aucun objet ne change
   de forme).
   - Chaque pièce des pools est résolue **une fois par chunk** en couples index / valeur (`pieceBucketAdds` ;
     talisman et EE en deux variantes, avec et sans leurs gemmes serties), un delta de gemmes à son premier usage
     (`gemOverrideBucketAdds`), les bonus de set **une fois par nœud boots**
     (`setBonusBucketAdds(computeSetBonuses(helmet..boots))` : seules les quatre armures portent un `armorSetId`).
   - Un bucket cumulé par profondeur : celui d'un nœud est celui du parent plus sa pièce, un nœud accessory n'ajoute
     donc qu'une pièce au lieu de re-sommer les six.
   - Par combo : clone du bucket accessory, puis talisman, EE, gemmes et bonus de set — l'ordre de
     `computeFinalStatsFromPrefix`, donc la même fiche **bit pour bit** que le re-sum complet (`computeFinalStats`,
     qui reste la compose des chemins hors boucle : héros, cartes, presets). `finalStatsFromBucketArray` est la
     formule elle-même, le chemin en records y passe aussi.
   - **Sets à PV perdus** (Revenge, Patience, Swiftness) : jamais dans les fiches de la boucle (bornes, Score,
     ratings, filtres, CP), comme le jeu hors combat. Leurs buffs à 50 % de PV (`lostHpBucketAdds`, résolus une
     fois par nœud boots) donnent à un build admis au tas son `halfHp` (`halfHpOf`) : les colonnes « @50% » de
     la table. La formule et le routage (taux de buff, SPD en `spdRate`) sont dans
     [reference.md §2.6](reference.md#26-set-bonuses-composebuildtscomputesetbonuses). L'infobulle de l'effet de set
     (pastille « combat ») ajoute la valeur à 50 % de PV (« counted at 50% HP: ATK +160% »).
   - `pieces` est un array hoisted (mutée en place) pour éviter 10M+ allocations.
   - `gemDelta` est pré-agrégé (cf. § Gems). Le CHC avant gemmes se lit sur les buckets remplis avec les gemmes
     par défaut (`critRateUncappedOf`, le CHC est additif) et la fiche n'est composée **qu'une fois**, avec
     l'allocation retenue (cap crit, anti-dépassement) ; seuls SOLVE CP (CP des deux allocations
     comparés) et le service des mins de stat composent une seconde fiche.
2. **Stat filter** : si une `FinalStats[key]` est hors `[min, max]` user, `continue`.
3. **Cheap ratings** : 8 produits simples (HpS, Ehp, EhpS, Dmg, DmgS, Mcd, McdS, DmgH).
   Dmg/Mcd sont multipliés par le **facteur du meilleur skill** du héros
   (`meta.bestSkill` → `ctx.skillFactor`, ×1 si absent), DmgS/McdS par le **facteur moyen
   par tour de sa rotation** (`meta.rotation` → `ctx.turnFactor`, meilleur skill si absente)
   — constantes par solve, le classement ne change pas (cf. reference.md § 2.3).
   Pour un héros **`noCrit`** (`meta.noCrit`, propagé dans le contexte), `computeCheapRatings`
   reçoit `noCrit=true` → `pCrit=0` (le terme CHD disparaît) et `mcd` retombe sur le hit
   non-crit : la CHC/CHD ne gonfle plus ses ratings. CP reste inchangé (miroir in-game fidèle).
4. **Score** : `Σ priority × (final / STAT_NORMS) × 100`, **non arrondi** (clé de tri ; la table
   l'arrondit à l'affichage seulement — arrondi, deux builds proches tombaient ex aequo).
5. **Rating filter** : pareil que stat filter, sur ratings + score.
6. **CP / upg** : CP est calculé en SOLVE CP, OU en SOLVE dès qu'un filtre CP est posé
   (le filtre rejette alors tôt). Si un filtre `upg` est posé, il est aussi évalué ici
   (depuis le loadout équipé pré-résolu). Les deux filtrent **avant** le push, donc le
   heap ne contient que des builds valides.
7. **Push** dans un min-heap fixed-size (`TopKHeap`, K=1000 par défaut) keyed par `score` ou `cp` selon mode,
   ex aequo départagés par `pieceUids` (`compareBuilds`, le même ordre qu'au merge : un même résultat
   quel que soit le découpage entre workers). Le heap plafonne aussi les **variantes de talisman** :
   au plus 3 builds par signature 6-gear (`TALISMAN_VARIANTS_KEPT`), un build dont la signature est
   pleine ne remplace que la pire de ses variantes — sinon le top-K d'un worker se remplissait d'un
   même gear × talismans et perdait des candidats distincts avant le merge.
   En SOLVE (Score), cinq autres heaps gardent les 100 meilleurs (`COLUMN_KEPT`) de chaque colonne de rating du
   tableau (`RATING_COLUMNS` : hps, ehp, ehps, dmg, dmgs ; `columnBuilds`) : trier sur Dmg montre le plus de dégâts
   rencontré, pas celui des 1000 meilleurs Scores, qu'un Min faisait dépasser en écartant ceux-là (sevih, 20/12).
   Si **Allow broken sets** est off, le worker compte aussi les loadouts armor rejetés par cette
   seule règle (`brokenSetsRejected`).

### Phase 6 — Finalize (worker side)
- SOLVE CP : top-K déjà trié sur CP, on retourne tel quel.
- SOLVE : on calcule CP pour chaque build du top-K **pour l'affichage** (lazy) quand aucun
  filtre CP n'était actif ; sinon CP est déjà porté par le build. `upg` est (re)calculé pour
  la colonne. Les filtres CP/upg ayant déjà été appliqués in-loop, les re-checks ici sont
  des no-op idempotents.

### Côté orchestrator
- Reçoit `{builds, columnBuilds, permutations, searched, brokenSetsRejected}` de chaque worker ; la première recherche
  finie, lance la seconde s'il y en a une (`startSecond`, phase 3 d) et réunit les deux (`mergeResults`, un build trouvé
  deux fois compté une).
- Merge des top-K en un buffer global, sort final (`compareBuilds`), **collapse des variantes talisman**
  (`collapseTalismanVariants` : max 3 builds par signature 6-gear — les gemmes étant une allocation
  globale, les talismans d'un même gear ne diffèrent quasi que par leur main et noyaient le top-N ;
  chaque heap applique déjà le même plafond et une signature ne s'étend jamais sur deux chunks, la partition
  s'arrêtant à boots ; ce passage garde le merge juste quel que soit le découpage), slice top-N (1000 par
  défaut), plus les 100 meilleurs de chaque colonne de rating, le tout dans l'ordre du Score ; forward à React.
- Solve complet vide, aucune combinaison atteinte (`permutations` 0) et des loadouts rejetés par
  « Allow broken sets » off → `onResult` porte la cause `"brokenSets"` (`SolveEmptyCause`), que la table
  affiche (cf. § 4, tableau des résultats).
- **Erreur d'un worker** (message `error` ou crash `onerror`) : tous les workers sont stoppés et les
  builds des workers déjà finis **jetés** — ils ne couvrent que leurs slices et s'afficheraient comme
  le résultat de toute la recherche. `onError` seul, pas d'`onResult` : la table reste vide sous l'erreur.
- Aggregate `permutations` + `searched` pour le footer (somme des compteurs per-worker).
- Les événements progress sont **throttlés globalement (~10 Hz)** avant `onProgress` — chaque worker
  poste ~toutes les 100 ms, donc un pool de 30 workers poussait jusqu'à ~300 setState/s. Les compteurs
  sont cumulatifs (rien n'est perdu en sautant des émissions) et le flush final émet les totaux exacts.
- Porte aussi un **worker d'estimation dédié** (hors pool) pour le garde-fou pré-solve — cf. § Top-%.

---

## 4. Les panneaux de l'UI

Même plan que l'onglet Optimizer du manuel ([wiki/Using-the-App.md](../wiki/Using-the-App.md)) : la barre
d'outils (deux lignes et le bandeau de priorité entre elles), les popovers de filtres, le tableau, la colonne de
droite, le build sélectionné, ses cartes, le pied. Chaque contrôle de filtre envoie une action au reducer
`SolverFilters` (`solverFiltersReducer`, [builderFilters.ts](../apps/renderer/src/lib/solver/builderFilters.ts), 21
actions), tenu par le `useReducer` de [BuilderScreen.tsx](../apps/renderer/src/screens/builder/BuilderScreen.tsx) ;
les contrôles qui ne sont pas des filtres (mode, solve, sélection d'un build) vivent dans l'état de l'écran ou de
`useSolverSession.ts`. Les fichiers cités ci-dessous sont sous `apps/renderer/src/`.

**Mémoire de filtres par héros** (durable) : chaque changement des filtres du héros ouvert est écrit dans
`gs.solver.heroFilters` (`lib/storage/heroFilters.ts`, localStorage, possédé par App et passé à l'Optimizer et à
Presets), et ouvrir un héros **restaure** son jeu gardé (`loadPreset`) au lieu de tout remettre à zéro — au
changement de héros comme au relancement ; distinct des **Filter sets** nommés. Un héros sans jeu gardé part de
`filterDefaults` (le mode de reforge et la Transistone par défaut de Settings › Solver) avec la priorité de
`priorityOf` (`lib/heroPriority/weights.ts` : celle de sa build sauvegardée la plus récente, s'il en a une), la
même que celle avec laquelle Presets le note. Les *résultats* repartent vides à chaque changement de héros.
Un preset et un membre de team ont leurs propres filtres et priorité : ceux d'un preset (« Optimize preset → ») sont
dans `gs.solver.presetFilters` (`lib/storage/presetFilters.ts`, clé numéro + héros de référence), écrits au premier
changement ou au premier solve fait dessus, rouverts tels quels, et lus par la passe Re-optimize et par la note du héros
de référence dans Presets. Un preset jamais réglé part des filtres du héros avec le patch de `presetOptimizePatch` ;
**Start over** y revient. Passer d'un contexte à l'autre (`sourceKey`) vide les résultats.

### Barre d'outils, ligne 1 — héros et Solve (`screens/builder/BuilderToolbar.tsx`)

- **Héros** — portrait (celui de la fusion pour un héros fusionné, `effectiveCharacter`) et `HeroPicker` en
  `mode="single"` (`design/HeroPicker.tsx` : recherche « Search hero… » sur le nom affiché, le surnom, le nom de
  base ou l'id — `lib/heroes/heroName.ts` —, ordre des rangs de Heroes puis de la capture —
  `lib/heroes/heroListOrder.ts` —, ↑/↓ + Entrée). Pas d'action de reducer : le changement de héros annule le
  solve en cours, vide les résultats et charge les filtres du héros entrant (`loadPreset`, puis `mergePreset`
  quand un patch d'« Optimize preset → » l'attend).
- **Score | CP** (`SolveModeControl`) — contrôle segmenté qui choisit le mode (`solveMode` de l'écran, Score à
  chaque lancement) sans lancer de solve.
- **Solve** (`SolveButton`) — lance le mode courant (désactivé sans héros) ; libellé « Solve » dans les deux
  modes. **Priorité par défaut** : en Score, sans aucun poids (`hasPriority` faux), Solve récupère la reco
  outerpedia du héros (`fetchRecoForHero`, le chemin de Load reco ; le bouton dit « Loading reco… ») et n'en pose
  que la priorité de la **première** build (`recoPriorityOf`, `lib/reco/recoPriority.ts` : `SubstatPrio` en
  3/2/1, ni mains, ni effets, ni sets, pas de picker), par les filtres du héros (donc gardée et lue par Presets),
  puis lance le solve avec. Sans reco (réseau en échec, héros sans reco, reco sans poids), le solve part **en CP
  pour cette fois** (le mode ne change pas) et un toast le dit. La décision est le helper pur `solveDecision`
  (`"cp"` / `"score"` / `"score-with-reco"` / `"cp-fallback"`). Un héros sans reco est retenu pour la session (pas
  de nouvel appel) ; un échec réseau est retenté au Solve suivant.
- **Cancel** — pendant un solve, le bouton Solve **devient** Cancel (même place) : il interrompt la solve (un
  worker annulé sort sans rien poster ; l'orchestrator merge les résultats des workers déjà finis).
- **Filter / ✕** — filtre client après solve : réapplique les bandes de Stat filters et de Ratings aux résultats
  gardés sans relancer de solve (`applyClientFilter` → `displayFilter` de l'écran ; actif dès qu'il y a des
  résultats et une bande, ambre quand il filtre ; la sélection passe sur la première ligne filtrée) ; **✕** le retire,
  le build sélectionné le restant (la session garde le build lui-même, l'index du tableau en est déduit). Pas
  d'action de reducer.

### Bandeau de priorité (`screens/builder/PriorityBanner.tsx`)

Sous la ligne 1, visible popovers fermés, tant que le héros n'a pas de poids à lui (`PriorityBannerState`) :
- `none` : « No priority set — Solve will use the outerpedia reco's weights » avec **Load reco** (la reco entière,
  comme la Library : `mergePreset`), **Set priority** (ouvre le popover Priority) et **Use CP** (passe en CP et
  lance, `solveByCp`) ; en mode CP le texte dit que CP n'en a pas besoin et Use CP disparaît ;
- `no-reco` : « No priority set and no outerpedia reco for this hero — Solve will use Combat Power », Set priority
  et Use CP ;
- `from-reco` : « Priority from outerpedia reco · Edit · Clear » tant que les poids posés par Solve ne sont pas
  modifiés ; Edit ouvre le popover, Clear envoie `clearPriority` (tous les poids à 0).

### Barre d'outils, ligne 2 — reforge et bascules rapides (`BuilderToolbar.tsx`, `lib/solver/reforge.ts`)

En tête de la ligne, le popover **Options** (cf. § Popovers de filtres, panneau ouvert sous la ligne depuis son
bord gauche), puis :

- **Reforge** (`ReforgeModeControl`, `reforgeMode`, **4 états**, action `setReforgeMode`, **défaut +10R6**, réglable
  dans Settings › Solver — `gs.solver.reforgeMode`, +10R6 à l'installation ; le choix fait pour un héros reste
  avec ses filtres ; libellés et infobulles : `REFORGE_MODES`) — projette chaque pièce du pool vers un plafond
  endgame **avant** le prune par budget de combos (phase 3) (`projectPieceForReforge`). Défaut `classic` (+10R6)
  car c'est la norme endgame ; `Off` noterait le gear capturé (+0/+9), trompeur. Libellés = enhancement + nombre
  de reforges (R) :
  - **Off** : gear tel que capturé.
  - **+10R6** (`classic`) : projette à **+10 non-ascended** (main re-scalé via `projectMainToCeiling`,
    + substats max-rollés à **6 ticks**).
  - **+10R9** (`ascended10`) : **exactement le même plafond +10 que +10R6** mais **9 ticks** — l'ascension
    (50 chips) donne les **+3 reforges** et débloque le +15, sans rien d'autre. **Pas de passif**, main stat
    inchangé. Le palier rentable : on saute le coûteux +10→+15 (chips à 90/80/70/60/40 %).
  - **+15R9** (`ascended`) : projette à **+15 ascended** (override le flag réel ; **9 ticks**) **+ le passif
    de singularité inconditionnel** (`addProjectedSingularity` : DMG+ 50 % arme/accessoire, DMG- 25 %
    armures — meilleure valeur de la table). **Passif et steps de main +11→+15 = +15 uniquement.** Une pièce
    déjà ascended garde son **vrai roll**. Ne *downgrade* jamais une pièce déjà au-dessus du plafond.
  **Chaque pièce s'arrête à son propre plafond** (`pieceReforgePlan`, min du mode et de la pièce) : seule
  une **6★ `unique`** ascende (`CItem.IsSingularityActivate`) ; une pièce **sous 6★, ou une 6★ non
  `unique`**, s'arrête à **+10**, à **son nombre de reforges** (`maxReforgesOf` : l'étoile sous 6★, 6 pour
  une 6★ — 9 seulement pour une 6★ `unique` dans un mode qui ascende), **sans passif**, quel que soit le
  mode. Une 5★ en +15R9 reste donc +10 R5. Les labels des modes sont le plafond d'une 6★ `unique`.
  Ticks : par la priorité ; **sans priorité ou en SOLVE CP, par poids CP** (`reforgeTickWeights`, évalué sur le build
  équipé du héros) — renvoyés avec le contexte (`onResult`) et sauvés avec le build, pour que les gear
  cards reprojettent les mêmes ticks.

  Le re-scale du main repart de la valeur +0 de la table (`rawBase`, posée par le parseur) et
  refait la chaîne float32 du jeu (`scaleMain`) — mêmes chiffres qu'en jeu (test `projectMainToCeiling` :
  240 → 1380) ; une pièce sans `rawBase` retombe sur le ratio des multiplicateurs.
- **Maxed only** (`onlyMaxed`, `setOption`) — **zéro extrapolation** : le plafond de chaque pièce dans le mode
  reforge devient son **plancher d'investissement** et la projection est **sautée** (pièces notées
  sur leurs vrais rolls, y compris sur les gear cards — le contexte d'affichage est snapshoté en
  `disable`). Planchers (`maxedFloorOf`/`meetsMaxedFloor`, sur `pieceReforgePlan`) : Off → aucun
  (pièces telles quelles, peu importe le niveau) · 6★ `unique` : +10R6 → enhance ≥ 10 & ≥ 6
  reforges · +10R9 → ≥ 10 & ≥ 9 · +15R9 → +15 & ≥ 9 · pièce qui ne s'élève pas (sous 6★, ou 6★ non
  `unique`) : +10 & son propre budget (une 5★ +10 R5 est maxée), quel que soit le mode · pièce sans
  étoile (absente du contrat) : plancher du mode, une pièce inconnue n'est pas maxée par défaut. « Ou mieux » garde
  ses meilleurs rolls (une +15R9 dans un solve +10R6 n'est pas redescendue au plafond +10). Talisman :
  enhance seul, +10 au plus (son plafond) ; l'EE du héros n'est jamais filtré. (Remplace l'ancien cut plat `enhanceLevel < 15`,
  aveugle au mode.)
- **Transistone potential** (`rerollPotential`, `setOption`, **défaut off**, réglable dans Settings › Solver —
  `gs.solver.rerollPotential`, off à l'installation ; le choix fait pour un héros reste avec ses filtres) —
  projette le potentiel de reroll Transistone (`lib/solver/reroll.ts`, règle lue dans le
  client en tête du module) : une 6★ Légendaire à 4 sous-stats **sans ligne au palier 4** monte UNE
  ligne jusqu'au palier de base 4 (+1 à +3 ticks, reforges conservées, valeur plafonnée à LV6) ; une
  pièce qui a **déjà** une ligne au palier 4 n'en reçoit pas de deuxième mais monte une ligne jusqu'au
  palier 3 (4/4/3/2 → 4/4/3/3 ; 4/3/3/3 et 4/4/3/3 n'ont rien à gagner). La
  ligne : la sous-stat de plus forte priorité du héros (jamais une priorité négative), sans priorité
  ou à égalité la plus grande valeur normalisée (`ROLL_NORMS`). Appliqué par
  `projectPieceForReforge` **avant** les reforges, avec ou sans mode reforge, **jamais sous Maxed
  only** ; snapshoté dans le contexte d'affichage et sauvé avec le build, les gear cards marquent
  la ligne (`T+n`, titre « Transistone »). C'est un plafond : en jeu le palier 4 est un tirage à 5 %.

#### Target et Context (`screens/builder/TargetPanel.tsx`, `ContextPanel.tsx`, `lib/solver/target.ts`)
Deux boutons (sevih, 27/12 : un seul panneau dépassait des petits écrans). **Target** : le boss, le combat, le rang, l'EX Buff, les geas.
**Context** : ce qui est vrai dans le combat ; « Buffs in force » toujours, et avec un boss la forme notée, « In this fight » et les effets
des armes et accessoires. Son compteur (`contextCount`) dit combien de choses y sont déclarées et comptées. Les deux panneaux sont
tenus dans la fenêtre (`heldInWindow` : hauteur jusqu'au pied de page avec défilement interne, décalés à gauche au bord droit),
vérifié sur tous les boss en 1366×768 et à la taille minimale de l'app (1100×720).

Le boss visé (Dimensional Singularity et son EX Buff, World Boss, Guild Raid ; `SolverFilters.target`). **Tout le modèle est dans
`target.ts` et `boss-targets.json`** ; le moteur et les notes ne lisent que des nombres résolus (`DamageTarget`).
- Formule du calculateur du site : taux d'un coup = 1 (CHD en critique) + DMG+ + EX Buff − réduction (boss et rang),
  30 % au moins **par coup** ; puis élément (1,2 / 1 / 0,8) et ×0,3 sans avantage. DEF du boss au lieu de 2000.
  Sans EX : rang SSS ; avec : rang EX.
- `undefined` = le boss de la place de l'équipe, `null` = aucun exprès. `choice.ex` absent = l'EX du boss, `null` = sans.
- Conditions : une composition se lit dans l'équipe (compte exact), le reste se coche ; même `state` = une case.
- Les passifs +15 en vigueur et les lignes Chaos contre l'élément vont dans `FinalStats.vsDmg` / `vsUltDmg`
  (`withTargetCounted`, sur un clone), lus par les notes de dégâts seules : DMG UP%, CP, Score et bornes de stats
  inchangés. Les dégâts contre les boss des passifs d'équipe (`dmg_boss`) aussi.
- Avec une cible choisie à la main, la deuxième recherche vise les dégâts (sauf « Pick » explicite), et le tableau
  s'ouvre trié dessus (`ReforgeContext.target` / `sortBy`). Un min sur une note de dégâts se compare à la note contre le boss
  (une ligne du panneau le dit quand il y en a un).
- Un passif +15 exigé contre un autre élément que le boss choisit toujours les pièces, mais ne compte plus (R-255) ;
  un champ de piles que l'équipe rend impossible est désactivé, avec la raison (R-256).
- **Stats de combat** (`FinalStats.fight`, calculées seulement quand `ScalingMap.fight` est là) : la fiche, plus l'affinité
  (`CharacterDef.trust`, un plat que les taux de buff du héros multiplient) et les Astral Prisms du mode (`GearPiece.prisms`,
  `BT_STAT_SINGULARITY`). Lues par les notes de dégâts seules ; fiche, CP, Score, bornes et EHP inchangés.
- **Taux de dégâts du compte** (`damage-nodes.json`, `heroFightOf`) : nœuds de Geas et de Personal Gift, selon l'élément,
  l'avantage et le break (case « Boss broken »). Geas inconnues = au maximum, comme sur la fiche ; cadeau inconnu = rien.
- **Quirk Infusion** (`giftInfusion` ‰, un héros par jour) : une case « In this fight » (`TargetChoice.gift`). Non touchée, elle
  suit la capture, seulement si `DailyGiftCharUIDList` est du jour de jeu en cours (reset 00:00 UTC ; l'heure vient de
  `user_info.json › UserInfo.ServerLocalTime`, même connexion). Donnée après la connexion : à cocher.
  Cochée, elle compte aussi deux fois, pour le héros seul et en combat seulement, les bonus de stats qu'il donne à l'équipe : stat
  principale de son talisman et bonus d'équipe de sa transcendance. Mesuré en jeu sur les PV (62 042 → 67 353 avec un talisman à
  17,5 %), étendu aux autres stats ; sans doute un bug du jeu. Tout est dans `lib/solver/infusedTeamBonus.ts`, à supprimer s'il est corrigé.
  Pas en forme transformée (`twiceCounted`) : le changement de forme retire ces bonus en double ; les dégâts de l'infusion restent.
- **Ce que l'attaque porte elle-même** (`lib/launchBonus.ts`) : PEN (`kitPen`, `eePen`) et dégâts (`kitDmg`, `eeDmg`), par
  compétence et par burst, compté aussi sans cible contre l'ennemi de référence (un boss sans élément). Une moyenne de
  tour fait la moyenne des coups, pas un coup à la PEN moyenne. `minFusion` : niveau de Core Fusion requis (0 = inconnu :
  le plus haut, comme la fiche). Une valeur négative est un malus et baisse le taux. Un
  champ ou une condition que l'app ne connaît pas écarte l'entrée.
- **États que le kit demande** (`state`, ex. Rush) : une case par état sous « In this fight » (`statesOf`), dans `TargetChoice.on`
  par id de buff ; gardée quand on change de boss. Pas de case quand une entrée du même id, sans état, couvre déjà ces attaques
  (Dahlia dès 9★). Non cochée, ou sans cible : rien. `irregular` n'est jamais un boss du mode.
- **Avantage d'élément forcé** (`advantage`, `eeAdvantage`) : ×1,2 et pas de ×0,3, plus les nœuds d'avantage et les bonus
  `weak`, pour les attaques que l'entrée nomme ; rien de plus si l'élément a déjà l'avantage (`DamageTarget.forced`).
- **Réacteur et module** (`lib/chaos/chaosPick.ts`) : quand la colonne du solve est Dmg ou DmgS, le réacteur est celui qui fait
  le plus de dégâts contre ce boss sur l'équipement porté (prismes et lignes ELEM comprises) ; le module aussi, quel que soit son
  niveau, dès qu'un des candidats ajoute des dégâts, sinon entre ceux du meilleur niveau. La reco passe toujours avant.
- **Dégâts du Chaos Module** (`ChaosEffect.dmg`, contre une cible seulement) : sur les attaques qu'il nomme, sur celles qui touchent
  tous les ennemis ou un seul (`attackRange`), ou si l'ATK / l'Effectiveness du héros atteint celle du boss (`BossTargetTier.atk`,
  `eff`, sans ses hausses temporaires). Jamais comptés, et dit dans le panneau : les dégâts fixes (Ranger) et la Dual Attack.
- **Alliés manquants** (`per: "missing_ally"` sur `kitDmg`, Luna en Polar Night) : `value` par allié manquant, places vides comprises,
  0 à 3 saisis dans « In this fight » (`countsOf`, `TargetChoice.on` par id de buff, 0 par défaut), gardé d'un boss à l'autre.
  Mesuré en jeu : +1 500 ‰ pour Luna seule. **Ennemis manquants** (`per: "missing_enemy"`) : sur les attaques `ALL` seulement,
  `value × (4 − enemies)` (`BossTarget.enemies`, absent = rien), ajouté au taux **après** son plancher (`Launch.late`), comme le
  client, coups normaux, critiques et ratés. **Cumuls propres** (`per: "own_stack"`, `max`, 10 par défaut) : à saisir.
  **Par buff ou débuff** (`per: "hero_buffs"`, `hero_debuffs`, `team_buffs`, `target_buffs`, `target_debuffs`) : un nombre par
  sorte dans Target (`countKeys`, 0 à 20, 0 par défaut), partagé par toutes les entrées de cette sorte et par l'accessoire 2036 ;
  s'y ajoutent, pour la cible, les buffs qu'elle porte toujours (`BossTarget.buffs` : `Singularity_check` des boss de DS) et les
  débuffs que l'attaque pose avant de frapper (`CharacterDef.ownDebuffs`, types par attaque, aussi sans cible), sauf ceux
  auxquels le boss est immunisé (`BossTarget.immune`). Target dit combien de buffs du boss sont déjà comptés. `cap` borne ce que
  l'entrée ajoute (familles plafonnées du jeu). **Par buff de l'équipe** : s'y ajoutent les buffs que le héros se pose au
  lancement, que le jeu compte sans infobulle : les bonus +15 de l'arme et de l'accessoire du build qui jouent contre le boss
  (celui d'Ultimate de DS au S3 seulement ; un même buff porté deux fois compte deux fois, il se cumule, R-274). Ils dépendent
  du build : une ligne par pièce de `launchBuffLines` (`target.ts`), compte `FinalStats.vsSelfBuffs` / `vsSelfUltBuffs`, appliqué par
  `selfBuffRate` dans les notes. Et les quirks pris (`geas`, GiftList de la capture) qui posent un buff au lancement
  (`DamageNodesTable.launch`, par GiftID : `buff`, `hero`, `when: "advantage"`) : `HeroFight.launch`, compté par
  `DamageTarget.launch` (`always` ; `forced` seulement sur une attaque à avantage forcé), un buff par nœud pris, même quand deux
  nœuds portent le même (il se cumule, R-273). Mesuré : les sept
  coups de H. Dianne du site (Harshna et VI=E-11-A) exacts à 0,007 % près ; sans le quirk, son S3 contre VI=E-11-A tombe à −1,3 %. Même somme que le moteur du site (`findBuffAdditionalDamage`) : 2 000 cas tirés,
  aucun écart. Une autre valeur de `per` écarte l'entrée. **Passif d'équipe par débuff** (`teamPassives`, `per: "target_debuffs"`,
  `isDebuffDmg`) : il passe par la composition de l'équipe (`TargetHero.debuffDmg`) et compte pour chaque membre, porteur
  compris, contre une cible, avec le même nombre de débuffs ; hors équipe, pour le porteur seul. Les données ne le servent donc jamais aussi dans le `kitDmg` du porteur : il compterait deux fois. Un passif d'équipe avec un
  autre `per`, ou celui-ci avec une condition, n'est pas compté.
- **Effets uniques des armes et accessoires** (`gear-effects.json`, par `setId`, valeur à la percée de la pièce ;
  `lib/solver/gearEffects.ts`, lignes ajoutées par `withTargetCounted`, contre une cible seulement) :
  - toujours actifs, comptés : DMG (sur les attaques nommées ou d'une portée : part du coup et du tour, comme le module), DMG
    sur les coups non critiques (`vsNoCritHit` / `vsNoCritTurn`, lus par le coup normal seul), baisse de la réduction de dégâts
    du boss (`vsDmg`), DMG proportionnel aux PV max (`tiers.hp`), à l'ATK ou à l'Effectiveness du boss : ⌊stat × valeur / 1000⌋ ‰,
    plafonné (`scale.cap`, 1 000 ‰). Thumping Odyssey mesuré en jeu sur Luna : +446 / 460 / 489 ‰ aux niveaux 100 / 103 / 109.
  - selon Target (`TargetChoice.on`, clés `gearKeys`) : un état (`gear:state:<texte>`), un boss brisé (case Broken), un cumul ou
    un déclencheur (`gear:<setId>`, jusqu'à `stacks`), les PV perdus (`gear:lostHp`, %), les buffs du héros (`gear:heroBuffs`),
    un effet nommé du jeu (`gear:tt<tooltipId>` : Increased Attack / Defense / Effectiveness / Speed / CHC / CHD / PEN, Marked
    ×1,15, Decreased Defense du boss). Un effet nommé ne se cumule pas : l'arme et l'accessoire ont chacun leur seau
    (`namedSlotOf`, `<seau>Acc`), le compositeur garde le plus fort des deux (deux pièces à 20 % et 10 % : 20 %) ou celui de
    « Buffs in force » (ci-dessous). Ne compte que dans les builds qui portent la pièce.
  - jamais : contre un boss Irregular, sur la stat du porteur (`scale.of: "wearer"`), ce qui va aux seuls alliés (`to: "others"`,
    dit dans le panneau). Champ ou valeur inconnus : l'entrée est écartée.
  - le panneau pose les questions des armes et accessoires que la recherche peut prendre sous les filtres (`targetGearOf` :
    `poolAdmission` et `openPoolOf`, ceux du moteur, avant les coupes), une ligne par clé (`gearConditionsOf`). Une ligne masquée
    garde sa coche dans `TargetChoice.on`, aussi en changeant de boss : aucune pièce de la recherche ne la lit.
- **Buffs in force** (`lib/solver/givenBuffs.ts`, sevih 27/12) : les effets nommés que le joueur dit présents, `SolverFilters.buffs` (clé
  `buff:…` → valeur), hors du Target : gardés sans boss, d'un boss à l'autre et quand une équipe change de place. Comptés dans **tous** les builds, d'où qu'ils viennent (allié, compétence du héros). Valeurs standard des tables
  du jeu : ATK, PEN, SPD +30 %, CHC, CHD, DEF +50 %, EFF +100 %, DEF du boss −50 %, Marked ×1,15 ; un test les compare à
  `gear-effects.json`. DEF et EFF ne s'affichent que si les dégâts du héros les lisent (stat de dégâts, `dmgSec`, module de sa
  classe ou boss qui compare l'EFF), ou si elles sont cochées.
  - **Le CHC compte aussi sur la fiche** (`sheetBuffsOf`) : un `TeamBuff` ajouté en entier (`stacks`) aux buffs d'équipe du solve, donc dans
    les bornes, le Score, les gemmes et l'élagage, pas dans le CP. La recherche vise ainsi 100 % buff compris et ne paie pas de CHC
    au-delà. Il remplace « CHC from team » de l'onglet Teams (retiré le 27/12). Le CHC nommé d'une pièce n'ajoute alors que ce qu'il a de plus.
    Une valeur saisie autrefois dans Teams (`teamCritRate`) devient ce buff à sa valeur (`readMember`), dite dans le panneau ; décocher
    puis recocher remet 50. Aucune compétence de héros ne donne autre chose que +50 % à l'équipe (tables du jeu, 27/12).
  - Sans boss : `ScalingMap.fight` ne porte que ces buffs et les notes passent par `targetRatings` contre l'ennemi de référence
    (`REFERENCE`, DEF 2000). Sans buff, le calcul d'avant.
  - Portés par `DamageTarget.given`, puis `ScalingMap.fight.given` : le compositeur garde le plus fort de l'arme, de l'accessoire
    et de celui-ci. L'Increased Penetration que l'attaque porte elle-même (`shared`, sept kits) ne s'y ajoute pas non plus, ni à
    celle d'une pièce (`FinalStats.vsSharedPen`, `Launch.sharedPen`) : avant le 27/12, celle d'une pièce s'y ajoutait.
  - Boss immunisé (`BossTarget.statImmune` contient `ST_DEF`, `immune` contient `BT_MARKING`) : case grisée, rien de compté, l'effet
    d'une pièce compris. `statImmune` absent = compté.
  - **Buff Enhancement** (`ENHANCE_BUFF`, sevih 30/12) : double les buffs de stats nommés du héros : ceux cochés ici (CHC de la fiche
    compris, +100), ceux de l'arme et de l'accessoire (`GearFight.enhanced`), l'Increased Penetration que l'attaque porte
    (`Launch.enhanced`, sauf Skadi : son buff n'a pas d'infobulle, `UNSEEN`). Jamais la DEF du boss, Marked, ce qui s'empile, ni les
    PEN et dégâts propres au kit. Le jeu fixe la valeur à la pose : seuls les buffs posés après lui sont doublés. L'ultime de
    Demiurge Saeran (2000129) le pose en premier, sa DEF et son CHD sont donc doublés. Comparé au calculateur du site
    (`applyStatEnhance`, 30/12). Celui que Bell Cranel (2000095) a en permanence au palier 8 n'est pas compté tout seul : à cocher.
  - Les nombres « per buff on the hero / team / boss » restent
    à saisir, buffs cochés compris (l'infobulle le dit).
- **Forme transformée** (`CharacterDef.form`, Saeran et Luna) : `TargetChoice.form` note le héros avec le kit de la forme
  (`lib/heroKit.ts`), sinon avec le sien ; jamais un mélange. La forme notée est écrite sur les colonnes de dégâts.
- **World Boss et Guild Raid** (22/12) : un boss de l'onglet Teams y est plusieurs combats (`fightsOf`, par `BossTarget.place` :
  ligue et phase, boss principal ou sous-boss). `TargetChoice.fight` / `tier` / `geas` ; absents = le boss principal, sinon le
  dernier combat (dernière phase de la ligue la plus dure), au dernier rang. Pas d'EX Buff ni de ×0,3.
  - Stats données ou prises par le boss (ATK, HP, DEF, EFF, PEN) : `DamageTarget.bonus`, ajouté au `bonus` de `ScalingMap.fight`.
  - Dégâts limités à des attaques (`skills`, `range`) ou par débuff du boss : `DamageTarget.attacks`, ajoutés aux `dmg` du kit
    dans `launchOf`, donc comptés par attaque. Le nombre de débuffs est le même champ que celui des kits.
  - `each` : une fois par membre, héros compris ; sans équipe connue, saisi (au moins le héros s'il en est).
  - `when` : selon l'élément ; une attaque à avantage forcé échange le malus contre le bonus (`forced.rate`). `advantage` : le
    boss donne l'avantage à tous.
  - Geas : des passifs de plus ; deux geas du même buff comptent une fois. Un état partagé avec le boss reste une seule case.
  - Passifs +15 « Dimensional Singularity » et `target.singularity` des kits : sans effet ici, même exigés dans les filtres.
    Prismes : `BT_STAT_WORLD_BOSS` en World Boss, aucun en Guild Raid.
  - États lus à leur texte : « Boss broken » (l'id du passif change d'un boss à l'autre), « All heroes share the same element »
    (calculé quand l'équipe est connue), « Effectiveness no higher than the target's » (`effShort` : comparé build par build à
    l'EFF du boss dans `targetRatings`). Un texte changé redevient une case à cocher.
  - Comparé au moteur du site : `test/targetRaidSite.test.ts`, 335 cas sur les 51 combats, identiques à l'arrondi de la DEF près.
  - `uncounted` d'un boss : ce que la forme ne sait pas dire (renfort des buffs chez Drakhan, plafond de Dahlia), affiché au joueur.
  - Pas compté : SPD, jauge, chain et Dual Attack, plafond de dégâts par tour (Dahlia). Rien n'est mesuré en jeu.
- Champ ou table absents : rien de compté.
- Pas compté, et dit dans le panneau : ce que les armes et accessoires donnent aux seuls alliés ; sans `gear-effects.json`, aucun effet unique.
- Pas compté : dégâts subis, SPD et dégâts de break du boss, attaques duo, buffs et débuffs en cours, ce
  qui dépend d'un compte (cumuls, kills).
- **DoT** (`lib/dots.ts`, avec ou sans Target) : chaque DoT posé tique à part, au début des tours de la cible ; un lancer vaut
  donc Σ stat × taux × tours × chance × (1 + Σ `dotBoost`).
  - Jamais de crit, de DMG+ ni d'élément. Burn et le DoT de Gnosis Beth ignorent la DEF ; les autres prennent la DEF, la PEN
    de la fiche (pas celle qu'une attaque ajoute) et la réduction du boss, 90 % au plus (`DamageTarget.dmgRed`).
  - Dans l'échelle des notes, un coup sur 2000 DEF vaut 1 : un DoT qui ignore la DEF y vaut × 3.
  - Sans cible, l'ennemi est un boss seul, sans élément. Avec une cible : immunités, ennemis de la vague, avantage d'élément,
    états à cocher.
  - Pas compté : Curse (part des PV de la cible, la même pour tous les builds), DoT sans fin, détonations, DoT des passifs, de
    l'EE et des chains, résistance de la cible. Un DoT qui se remplace compte entier à chaque lancer.
- Mesuré en jeu (20/12) : 10 coups de Caren (DEF), 4 de Saeran et 6 de Skadi (PV, avantage forcé, avec et sans Quirk Infusion), tous à 0,004 % près une
  fois les cumuls du combat saisis et, pour Caren, la DEF et la réduction de son rang.

### Popovers de filtres (`BuilderToolbar.tsx`, `PopoverButton`)

Six boutons sur une ligne à droite de la ligne 1 (groupe `ml-auto flex-wrap` : dans une fenêtre trop étroite, il
passe sous le héros, toujours collé à droite), dans l'ordre de la barre : Stat filters, Ratings, Priority, Sets,
Unique gear, +15 passives, puis Chaos ; **Options** ouvre la ligne 2, devant Reforge (tous en `h-6`, texte à
10,5 px, comme Reforge et les bascules de la ligne 2). Unique gear, +15 passives et Chaos ouvrent leur panneau
depuis leur bord droit (`align="right"`), pour qu'il reste dans la largeur de la barre ; les autres, et Options,
depuis leur bord gauche. Un seul popover ouvert à la fois (clic dehors ou Échap le ferment) ; le badge d'un bouton
compte les contraintes qu'il porte (Options : celles qui s'écartent des défauts, plus les héros cochés dans Don't
take from…). Chaque popover est un composant `Panel` (`screens/builder/Panel.tsx`), décrit ici dans l'ordre du
manuel.

#### Priority (`screens/builder/SubstatPriorityPanel.tsx`)
- Slider par stat (les 12 de `SOLVER_STATS`, `statColumns.ts`) : valeur entière `-1..3`, action `setPriority`.
  Stockée dans `priority`, clés = **noms moteur** du registre (`critRate`, `critDmg`, `effRes`, `dmgReduce`,
  `critDmgReduce`… — `lib/statRegistry.ts`, la seule source du vocabulaire des stats) ; les anciennes clés
  (`crc`, `chd`, `res`, `dmgRed`, `critDmgRed`) des blobs sauvés avant l'unification sont réécrites à la lecture
  (`LEGACY_STAT_KEY_RENAME`, `renameLegacyStatKeys`).
- Slider **Top %** (`setTopPct`) : `5..100`, **défaut 60** (retour terrain : à 30 le vrai meilleur build se trouvait
  régulièrement juste au-delà de la tranche élaguée — budget ~16 M combos à 60, quelques secondes).
  Pilote le prune de la phase 3 ; `100` = exhaustif. Sans priorité, il mord quand même dans les **deux**
  modes : auto-prune CP-pondéré en SOLVE CP (phase 3b), magnitude brute des rolls (`magnitudeScoreOf`) en
  SOLVE Score (phase 3c). Au-delà de `CARTESIAN_WARN` combinaisons estimées, un bandeau ambre sous la barre
  propose de baisser Top %, de poser une priorité ou d'exiger un set.
- Bouton **(clear)** : `clearPriority`. Sans poids, une ligne renvoie au bandeau de priorité.

Quand priority est uniformément 0 : le pool est **quand même pruné** (phases 3b/3c, même budget de combos).
Côté gems : en SOLVE CP ils **sont réalloués** par apport de CP marginal sur le build équipé
(`allocateGemsByCp` — cf. § Gems) ; seul SOLVE Score garde les gems actuellement socketés (pas de
réallocation).

#### Sets (`screens/builder/SetsPanel.tsx`)
Bascule **Require / Exclude** en tête du panneau (état local du panneau), sur la même grille de chips d'armor-set
(`SetIconChip`, gatées par feasibility : `has2pc` / `has4pc` / `canForm2pc` / `canForm4pc` calculés depuis
l'inventaire ; les sets sans bonus 2pc / 4pc atteignable ne s'affichent pas ; infobulle nom + (N owned) /
desc 2pc / desc 4pc / état).
- **Require** — édite le **plan actif** de `setPlans` : une liste d'onglets « Plan 1 », « Plan 2 »… ; un plan est
  un groupe ET (ex. 2pc A + 2pc B), un build passe si **un** plan tient. Clic sur un set = `cycleSetInPlan`
  (`nextPlanCount`) :
  ```
  off → 2pc → 4pc → off
  ```
  par plan, en sautant les paliers que l'inventaire ne peut former et ceux qui dépasseraient les 4 slots armor
  du plan (l'infobulle annonce alors « plan full » au lieu d'un clic sans effet). **+ OR** = `addPlan` (une
  alternative de plus, qui devient le plan actif), le ✕ d'un onglet = `removePlan` (s'il en reste plus d'un).
  Une ligne « Match: » résume la contrainte entière (`A ×2 + B ×2  OR  C ×4`) ; un plan à plus de 4 pièces
  (arrivé par un filter set ou une reco) est signalé en rouge, il ne peut jamais matcher.
- **Exclude** — clic = `toggleExcludedSet` : la liste globale `excludedSets`, orthogonale aux plans (un set
  exclu ne rentre dans aucun build).

#### Unique gear (`screens/builder/UniqueGearPanel.tsx`, `uniqueGear.ts`)
Un panneau pour les trois emplacements dont la stat principale se choisit en jeu, **Weapon**, **Accessory** et
**Talisman** (il remplace les panneaux Mains, Weapons, Accessories et Talismans ; demande 8, maquette validée par
sevih le 16/12 à 14:03). Par colonne :
- **Main stat** : les stats principales vues sur cet emplacement dans l'inventaire, toutes classes
  (`mainStatCatalogFromInventory` ; une stat que toutes les pièces ont, l'ATK fixe des armes, est écartée), en
  puces texte. Un clic : off → **wanted** (cyan, `toggleMainPick` ; plusieurs = l'une d'elles : une pièce sans
  aucune ne passe pas) → **excluded** (rose, barrée, `toggleMainExclude` : une pièce qui la porte n'entre jamais
  dans le pool, testé avant les voulues) → off ; jamais les deux. Une stat qu'aucune pièce portable par le héros
  n'a est grisée ; une stat encore choisie passe en ambre pour pouvoir l'enlever. Cas d'usage : le Talisman, dont
  les stats principales sont partagées dans l'équipe et ne se cumulent pas.
- **Unique pieces** : toutes les armes, accessoires ou talismans uniques de la classe du héros, possédés ou non
  (`uniqueGearCatalog` : `equipment.json`, `grade` `unique`, `classLimit` vide ou celui du héros), dans l'ordre du
  jeu (`setId`), avec le nom et l'image de leur plus haute étoile sur sa plaque de rareté. Une arme ou un
  accessoire = un `setId` (le même à toutes les étoiles) ; un talisman = sa famille, les talismans de même `name`
  (un `setId` par étoile, comme `talismanFamilyKeys`), dont les clés bougent ensemble (`cycleUniquePick`). Un
  clic : `off → required → excluded → off` (`nextChipState`). Trois groupes (`uniqueGearView`), chacun dans l'ordre
  du jeu : **utilisables** (un exemplaire possédé passe les choix de stat principale de la colonne, `fitsMains`, la
  règle du moteur), puis grisées sous « Owned, not with ‹stat› » (possédées seulement avec d'autres stats), puis
  grisées sous « Not owned ». Une pièce grisée n'est pas cliquable ; une pièce requise ou exclue passe en ambre et
  un clic l'enlève (`clearUniquePick`). Une pièce d'une autre classe reste listée tant qu'un choix la tient.
  Infobulle : nom, les autres noms de ses étoiles inférieures (même effet, `otherNames`), texte T4, état (avec le
  nombre d'exemplaires utilisables). L'état d'une famille sur ses étoiles est `familyState`
  (`lib/solver/talismanFamily.ts`) : un choix sur une étoile vaut pour la famille, requis l'emporte sur exclu, exclu
  sur préféré (R-148) ; le moteur lit les choix de talisman de la même façon (`spreadFamilyPicks` sur
  `talismanFamilies`), donc un preset de filtres d'avant le panneau, avec une seule étoile choisie, se résout comme
  il s'affiche. Une stat principale choisie qu'aucune pièce portable n'a passe en ambre, un clic l'enlève (R-147).
Le titre nomme la classe du héros ; **Clear** enlève les stats principales et les pièces des trois emplacements
(`clearUniqueGear`). Le badge compte les stats voulues ou exclues et les pièces choisies, une famille de talismans
une fois (`uniqueGearPickCount`).
Un talisman conseillé par **Load reco** (`Talisman` de `/api/reco`, `translateReco.ts`) arrive, avec toute sa
famille (les talismans de même `name` dans `equipment.json` : le conseil désigne le 6★, les 4★/5★ ont leur propre
`setId`, `talismanFamilyKeys`), en état **`preferred`** (contour pointillé, badge `~`) : si au moins une pièce du pool talisman — après tous les filtres
d'`allow()` — porte l'un des `setId` préférés, le pool est restreint à celles-là ; sinon il reste ouvert, comme sans
conseil (jamais 0 build à cause d'un talisman préféré, contrairement à `required`). En « keep current », le talisman
porté reste verrouillé ; dans le panneau il est violet (utilisé s'il est possédé), jamais grisé. Un clic le fait
passer en `required`. Le statut de Load reco signale quand aucun membre
des familles conseillées n'est possédé.

#### +15 passives (`screens/builder/PassivesPanel.tsx`)
Trois groupes, **Weapon**, **Accessory** et **Armor** (les quatre pièces d'armure) : une chip texte par famille de
passif Singularity que l'inventaire porte sur ce groupe (`passiveCatalogFromInventory`, ordre des 15 familles de
`singularity-options.json`, libellé `singularityShortLabel`), plus une famille cochée que plus aucune pièce ne
porte ; « no +15 passive » quand un groupe n'a rien. Click = `cyclePassivePick` : `off → required (grade C) →
excluded → off` ; une chip `required` porte à sa droite le sélecteur de grade minimum (`setPassiveMinGrade`) :
`GradePicker` (`design/GradePicker.tsx`, `role="radiogroup"`), les cinq lettres C B A S S+ en gras, chacune dans la
couleur que la carte d'une pièce affiche (`singularityGradeColor`, la couleur `<color=#…>` de la première option de
la table portant ce grade, à défaut les cinq constantes de la table), la lettre choisie pleine (fond `white/10`,
bordure de sa couleur), les autres à 55 % et cliquables. Le même composant sert dans Gear › Filter › +15 passive
(`aria-label="Minimum passive grade"`, désactivé sans pilule cochée). État `passivePicks` (par groupe, famille →
`{ state, minGrade }`), transmis tel quel au moteur (`allow()`, ci-dessus) ; le badge du bouton +15 passives compte
ces picks (`passivePickCount`).

#### Stat filters (`screens/builder/StatFiltersPanel.tsx`)
Min/max par stat finale (les 12 de `SOLVER_STATS`), action `setStatFilter`. Appliqué après compose, rejet du
combo si une stat sort de la bande. Inputs vides = pas de borne ; min > max en rouge. Une borne min retient
aussi des pièces au prune (`floorScorers`, phase 3) et sert les gemmes avant la priorité (§ 5).

#### Ratings (`screens/builder/RatingFiltersPanel.tsx`)
Min/max sur les ratings dérivés (`SOLVER_RATINGS` : Cp, HpS, Ehp, EhpS, Dmg, DmgS, Mcd, McdS, DmgH) + **Score** +
**Swaps** (clé `upg`), action `setRatingFilter`. `cp` et `upg` sont traités spécialement
(appliqués in-loop quand posés, cf. § 2 / phase 5) — pas via le `FilterSpec[]` compilé
car ils dépendent du loadout équipé / d'un calcul coûteux non disponible à la compile.

#### Options (`screens/builder/OptionsPanel.tsx`)
- **Equipped items** (`equippedScope`, action `setEquippedScope`, **défaut ≤ Lower**) — quelles pièces équipées sur
  d'**autres** héros le solver peut piocher. Défaut `lower` : seulement les héros **strictement
  moins** prioritaires (les rangs viennent des presets : `heroRanksOf`, App, le héros référence d'un
  preset à la place de son meilleur preset, les autres non classés) → ne déshabille jamais un héros
  égal/supérieur. Sans ranking, dégrade en own+free (`isLowerPriority` ∞>∞ = false). `None` = own
  + free, `All` = n'importe quelle pièce équipée (l'ancien défaut, vol silencieux possible).
  Le scope s'applique au **propriétaire effectif** = claim worklist ?? `equippedBy` : une pièce
  réservée par le build en attente d'un autre héros compte comme équipée sur lui (une entrée
  appliquée/retirée libère ses claims — dérivés live par `worklistClaims`). Le **gem pool**
  (`buildGemPool`) ne propose que des gemmes de niveau 6, sauf réglage `gs.solver.level6Gems` décoché (une gemme plus basse peut rester sur sa pièce, `ctx.keptGems`), compte les gemmes libres du sac (`Inventory.looseGems`) et suit la même règle pour les autres, et les gemmes d'une pièce « Never use » n'y entrent pas, sauf celles de l'EE
  du héros : tous ses builds la gardent. En contexte de team (« Optimize → » d'un membre, onglet Teams), le scope
  est figé sur `All` et grisé avec sa raison, et les gemmes des pièces retenues par les autres membres sortent
  du gem pool (cf. « Onglet Teams »).
  Les **presets du jeu** s'y ajoutent, quel que soit le scope (`presetHolds`, cf. reference.md §1.6) :
  « Optimize preset → » ne prend pas les pièces d'un preset de rang égal ou meilleur. Les gemmes
  aussi : pour un preset visé, le gem pool est tout sauf les gemmes que tiennent les presets au-dessus (`heldGemsAgainst`). L'Optimizer le dit
  dans la ligne au-dessus des résultats (« Optimizing preset ‹nom› (rank N) — … », son (?) ; perdue au changement de héros) et les gear
  cards nomment le preset d'où vient une pièce (« preset ‹nom› » sous leur Never use).
- **Keep current** (`keepCurrent`, `setOption`) — verrouille les slots déjà équipés à leur pièce actuelle (les
  gemmes restent réallouées).
- **Allow broken sets** (`allowBrokenSets`, `setOption`, défaut **true**) — *true* : un set requis partiel
  (ex. un seul `2pc`) laisse n'importe quelle pièce remplir les slots armor libres (comportement
  legacy). *false* : chaque pièce d'armor doit compléter un set (2pc/4pc) → le solver élague en
  plus les pièces set-less/non-formables du pool et rejette les builds à singleton au leaf.
- **Min quality** (`minQuality`, `setMinQuality`, « Any » par défaut) — écarte du pool les pièces sous un palier
  de qualité (le gate de la phase 2) ; Talisman / EE, sans qualité, sont toujours gardés.
- **Don't take from…** — `HeroPicker` en `mode="multi"` (`design/HeroPicker.tsx`, le même
  sélecteur que celui du héros, avec portraits, ↑/↓ + Entrée pour cocher, « N selected ») écrit dans
  `excludedHeroes` via `toggleHeroExcluded` / `clearExcludedHeroes`.

#### reset filters
Le lien en bout de ligne 2 envoie `resetAll` avec `to: filterDefaults(defaultReforgeMode, defaultRerollPotential)` :
il **rétablit les défauts** — `INITIAL_FILTERS` avec le mode de reforge et la Transistone par défaut de
Settings › Solver — et ne vide pas le reducer (Top % revient à 60, Equipped items à ≤ Lower, Allow broken sets à
true). Les pièces « Never use » (`excludedPieceUids`, globales) et les rangs des presets ne sont pas des filtres :
il n'y touche pas.

### Tableau des résultats (`screens/builder/ResultsTable.tsx`)
Heatmap rouge-vert par colonne (min/max relatifs au result set actuel, `computeColumnRanges` ; coupée par
Settings › Display, `gs.builder.heatmap`). Colonnes : sets (effets `wpn` / `acc`), les stats, ratings
(`TABLE_RATINGS`), **Score**, **Swaps** (clé `upg` = nb de slots qui changent par rapport au loadout actuel — pas
des améliorations à faire ; triable + filtrable), **to do** (G116, clé `todo`, triable, cachée en reforge `Off` : les
pièces d'équipement — talisman et EE à part — encore à monter, reforger ou ascender pour atteindre le build,
`buildTodoOf` de `screens/builder/buildTodo.ts` sur `pieceReforgePlan` dans le mode **du solve** ; une pièce compte
si `enhanceLevel < ceiling.enhanceLevel`, `reforgeCount < budget` ou, non `ascended`, quand son plan passe par
l'ascension — `ceiling.ascended` ou `budget > maxReforgesOf(piece, false, rules)` (G121 : en +10R9 le plafond garde
`ascended: false`, mais les 3 reforges d'une 6★ `unique` au-delà de R6 prennent le bonus d'ascension, elle est donc
listée aussi ; une pièce qui ne peut pas ascender ne l'est jamais) ; tooltip « 3 pieces — 2 to enhance (+10 → +15),
5 reforges, 1 to ascend », 0 = atteint tel quel). Les cellules **DMG UP%** et
**DMG RED%** d'un build dont une pièce porte un passif demandé compté (ci-dessus) portent un exposant cyan
« +15 », tooltip « +120% DS DMG+ (A) · … » (`countedPassivesOfBuild` sur les `passivePicks` **du solve**, gardés
dans le `ReforgeContext` des résultats et des builds sauvegardés). Tri par clic sur l'en-tête (null → desc → asc → null). Menu
**columns** (show/hide colonnes, persisté `gs.builder.cols`, `ColumnsMenu` contrôlé) ouvrable par le bouton de la
barre du tableau **ou par clic-droit sur n'importe quel en-tête** (`onContextMenu` sur le `<tr>` d'en-tête). Le
curseur **height** de la même barre règle `resultRows` (5 à 15 lignes, 5 par défaut depuis le 16/12 — un 12 enregistré, l'ancien défaut, passé à 5 une
fois par `lib/storage/resultRowsDefault.ts` ; `gs.builder.resultRows`, la valeur de
Settings › Display › Result rows) ; le tableau est virtualisé et défile au-delà. **Clic-droit sur une cellule** de
stat, de rating ou de CP → menu « Min ≥ v » / « Max ≤ v » (v telle qu'affichée) : pose la borne
(`setStatFilter` / `setRatingFilter`, l'autre borne gardée), que les popovers montrent, et relance le solve dans
le mode du dernier solve (SOLVE avant tout solve), une fois par geste, même borne comprise (`CellMenu`,
`onThreshold`, la requête `thresholdSolve` de `BuilderScreen`). La borne posée est v quand v garde la ligne, sinon
la valeur voisine à la même précision du côté de la ligne (`cellThresholdBound` : 1 234,6 affiché 1235 pose
Min ≥ 1234 ; le crit compare la valeur de la fiche, bornée à 100, comme la cellule). Ce solve-là, et lui seul,
épingle les pièces de la ligne à travers l'élagage par budget et la dominance CP (`pinPieceUids`, les `pinUids`
de `keepTopN`) : à Top % < 100 un Min hors de portée de la tranche de l'objectif recoupe le budget (`keepTopUnion`) et coupait une pièce de la ligne ; un
SOLVE relancé à la main avec la même borne peut de nouveau la perdre. Pas de seuil sur score, swaps, effets. **Pin for
compare** (G128) : le même menu, ouvert depuis n'importe quelle cellule d'une ligne (`onContextMenu` du `<tr>`,
sauté quand une cellule de valeur a déjà traité l'événement), porte une entrée « Pin for compare »
(`menuitemcheckbox` ; sur la ligne épinglée « 📌 Unpin compare ») ; la ligne épinglée montre un 📌 dans sa
première cellule tant qu'elle survit aux filtres de la table. L'épingle (`usePinnedBuild`, en session seulement) tient au
héros, pas au solve (sevih, 27/12) : après chaque solve elle devient la ligne du même build s'il est listé, sinon elle est
notée comme ce solve note les siens (`rateBuild` : priorité, cible, buffs, projection ; ses 7 pièces gardées, gemmes et pièces
Chaos choisies comme pour les lignes). Le panneau dit si elle n'est pas dans les résultats, ou si les filtres l'écartent : elle est
alors notée sans eux. Une notation qui échoue ou ne rend rien garde les anciens chiffres et le dit (`unscored`, R-534). Elle tombe au changement de héros, sur « unpin », ou quand une de ses pièces a disparu (un message le dit). Un
build sauvegardé rouvert, ou un autre preset du même héros, la cache jusqu'au solve suivant. Panneau **Compare** (`screens/builder/ComparePanel.tsx`)
au-dessus des cartes de pièces, dans leur zone de défilement : le build épinglé (à gauche) contre la ligne
sélectionnée, ou le loadout actuel (bascule « vs loadout », forcée quand aucune ligne n'est sélectionnée ou sur la
ligne épinglée elle-même — les stats du loadout sont `composition.current` tel que capturé, ses ratings
`computeCheapRatings` avec le profil de dégâts du héros, son score `computeScore` dans la priorité du solve, son CP
`currentCp`). Logique dans `lib/solver/compareBuilds.ts` : `compareBuilds(a, b, pieceByUid)` → par axe
(`SOLVER_STATS`, le crit sur sa somme brute ; `TABLE_RATINGS` hors CP ; score ; CP) les deux valeurs et `b − a`
(null quand un côté est inconnu), et par slot (ordre du moteur) les deux pièces, `differs` par uid (un slot vide
d'un seul côté diffère). Chaque côté montre ses dix slots dans la disposition étroite du jeu (`GearGrid layout="narrow"`,
`HERO_GRID_NARROW` : Arme, Tête, Torse / Accessoire, Gants, Bottes / EE, Réacteur / Talisman, Module, les deux
dernières rangées centrées ; tuiles `SlotMini`, 48 px, 36 px sous Compact result cards), les différents cerclés d'ambre, les autres estompés ; la
ligne d'en-tête dit « N pieces differ, M swaps vs loadout » (M = les swaps vivants du build de droite,
`diffBuildVsLoadout` ; ceux de l'épinglé face au loadout). × ferme et désépingle. **Crit au-delà de
100** : la cellule CHC affiche la valeur de la fiche (« 100% ») suivie d'un exposant ambre « +42 »
(`critCellParts` : `critRateUncapped − critRate`, `round1`), tooltip « Crit rate 142% raw — capped at 100%
in-game, 40% wasted over the 102% tolerance » (règle `overcapOf` ; entre 100 et 102, « within the 2% buffer ») ;
la heatmap et le tri de la colonne lisent la somme brute (`critRawOf`), ce que dit le tooltip d'en-tête
(`statHeaderTooltip`) ; le menu de seuil garde la valeur de la fiche. Click sur une ligne → le build sélectionné
(première ligne sélectionnée après un solve). État `solving…` / erreur / **état vide explicite** (un
`emptyReason` dérivé de `poolSizes` liste les slots tombés à 0 pièce après filtres, EE exceptée : un héros sans EE
solve sans elle ; un slot vidé (aussi) par une main exclue le dit, « (N dropped: main stat excluded) », par le
filtre de passif +15 aussi, « (N dropped: +15 passive filter) » ; un
« Filter » client qui ne garde aucun build affiche « No build passes the current filter. » ; aucun slot vide mais
« Allow broken sets » off a rejeté chaque loadout armor (cause `"brokenSets"` de l'orchestrateur) → la table le
dit et propose de le rallumer ou de monter le Top %).

### Colonne de droite (`StatsPanel.tsx`, `BuildEffectsPanel.tsx`, `SubValuePanel.tsx`, `DmgPer1PctPanel.tsx`, `RightSidebar.tsx`)
Toute la hauteur, à côté du tableau et des cartes, dans cet ordre. Chaque panneau se replie sur son titre (un
chevron devant, `foldId` de `Panel`, lu dans `SidePanelsContext` ; « Fold all » / « Unfold all » au-dessus), et
« Hide › » masque la colonne derrière une bande « Panels » de 28 px, les résultats prenant sa largeur (sevih,
16/12 14:45). Les deux sont gardés d'un lancement à l'autre dans une seule table, `gs.builder.side`
(`screens/builder/sidePanels.ts` : l'id d'un panneau → replié, `column` → colonne masquée ; sauvegardée avec la
disposition de l'Optimizer). Un `Panel` hors de la colonne (popovers de la barre d'outils) ne se replie pas. « Fold all » ne lit que les
panneaux à l'écran (chacun s'inscrit tant qu'il est monté : Effects, Sub tick et Damage se cachent sans build ou
sans héros). Library replié ou colonne masquée, le dernier résultat de Load reco et la note d'« Optimize preset → »
s'affichent sous la barre d'outils (`RecoStatusLines` ; Load reco se lance aussi du bandeau de priorité et du
panneau Chaos), sans rouvrir le panneau (R-154).
- **Current → Projected** (`screens/builder/StatsPanel.tsx`) — `FinalStats` et CP du loadout actuel du héros
  (col gauche) vs ceux du build sélectionné (col droite, em-dash tant qu'aucune ligne n'est cliquée). Lecture
  pure, jamais éditable. La colonne projetée porte un **Δ numérique signé** par axe (`proj − current`, arrondi)
  en plus du tint vert/rouge — le « de combien », pas juste le sens. La ligne crit lit la somme brute
  (`critRawOf` = `critRateUncapped ?? critRate`, `screens/builder/critCell.ts`) pour le Δ et le tint, et au-delà
  de la borne de 100 affiche « 100% ⁺42 » (exposant ambre, `critCellParts`) de chaque côté, avec en tooltip la
  valeur brute et le gaspillage (`critCellTitle`, voir **Overcap** plus bas).
- **Effects** (`screens/builder/BuildEffectsPanel.tsx`) — passifs d'arme / d'accessoire et bonus de set du build
  sélectionné, retirés des cartes de pièces.
- **Sub tick value** et **Damage / +1%** — deux encadrés d'aide en lecture seule, recalculés au changement de
  héros / niveau / awakening :
  - **Sub tick value** (`SubValuePanel.tsx`, `lib/subValue.ts`) — pour ATK/DEF/HP, la valeur d'un tick de
    sub 6★ en **flat** vs en **%** (≈ équivalent flat), gagnant en cyan. Un tick % scale
    sur `base+evo+awak` (gear-indépendant — le flat gear est ajouté après le ×%, le
    `(1+buffRate)` s'annule) → le verdict ne dépend que de la base du héros. Valeurs par
    tick depuis `sub-ticks.json` (dérivé de `subStatPools` outerpedia).
  - **Damage / +1%** (`DmgPer1PctPanel.tsx`, `lib/dmgValue.ts`) — gain de dégâts attendu pour **+1%** de chaque
    stat pertinente : la/les stat(s) de scaling du héros (ATK/DEF/HP/**SPD** via `dmgStat` +
    secondaires `dmgSec`, SPD/EFF/CHC inclus) vs **CHD** vs **DMG inc**, classé, meilleur en
    cyan. **Calculé à 100% crit** (crit cap = baseline endgame). Réutilise `computeCheapRatings`
    (modèle dégâts RE 1.4.9). Les héros **no-crit** (`noCrit`, ex. 2000086/2000091/2000008)
    forcent `critRate = 0` et masquent CHD.
- **Library** (`screens/builder/RightSidebar.tsx`, localStorage, par héros) :
  - **Load reco** — la reco outerpedia du héros (`fetchRecoForHero`, `/api/reco`) traduite en patch de filtres
    (`translateReco.ts` : mains, sets, effets, priorité) et fusionnée par `mergePreset` ; plusieurs builds →
    `RecoBuildPicker` ; la ligne de statut dit le résultat (rien pour ce héros, échec réseau, avertissements).
  - **Save build + filter set** — `PromptDialog` pour le nom, puis bookmark du build sélectionné
    (`lib/storage/savedBuilds.ts` ; il porte son contexte reforge pour reprojeter ses substats à la
    restauration) **et** du jeu de filtres qui l'a produit sous le même nom (`lib/storage/filterPresets.ts`).
  - **Save as local preset…** — champ inline (12 caractères, `LOCAL_PRESET_NAME_MAX`) : les 7 pièces du build,
    sans l'EE, deviennent un preset local (`lib/storage/localPresets.ts`), le héros en référence.
  - **Saved builds** — clic = `restoreBuild` (le build revient dans le tableau et sur les cartes ; une solve encore
    en cours est d'abord annulée, ses résultats ne peuvent plus le remplacer) ; ✕ le supprime.
  - **Filter sets** — clic = `loadPreset` du jeu nommé ; ✕ le supprime.

### Build sélectionné (`BuilderScreen.tsx`, `EquipBuildButton.tsx`)
La ligne au-dessus des cartes : « Selected build » (ou « No build selected »), **N slots change** et **ΔCP**, puis
deux actions.
- **N slots change** est relu sur l'inventaire courant (`buildDiff`, `diffBuildVsLoadout` de `lib/buildDiff.ts`),
  pas sur l'`upg` du solve : après Apply to snapshot il tombe à 0. La colonne Swaps (cellule et tri) et l'`upg` de
  l'entrée « + Worklist » lisent la même règle vivante (la colonne la compte sur les seules pièces du build,
  `changedSlotCount`, sans parcourir l'inventaire).
- **ΔCP ±X** (`build.cp − currentCp`, `currentCp` = `calcBattlePower` du loadout équipé, calculé dans
  `composition`). Le build est compté dans le mode de reforge des résultats, l'équipement tel qu'il est : hors
  `Off`, le libellé dit la base (`ΔCP +X vs equipped (build at +10R6)`, infobulle d'une phrase — `deltaCpLabel`,
  `lib/deltaCp.ts`), puisqu'un build identique à l'équipement y affiche un ΔCP positif.
- **+ Worklist** — pousse le **diff par slot** (slots changés only) **et les gemmes à sertir** sur le
  Talisman / EE du build (`gemAllocation` vs `gemSlots` de la pièce du build, `lib/worklist/changes.ts`) sur
  l'onglet **Worklist** (`screens/WorklistScreen.tsx`, storage `lib/storage/worklist.ts`) : une file
  inter-héros, **une entrée par héros** (un nouveau build **remplace** l'entrée du héros,
  `upsertWorklistEntry` ; le bouton dit alors « Replace in worklist »), où chaque changement est une ligne
  cochable + un **Apply to snapshot** (même `equipPieces` ; les gemmes ne sont pas serties par l'app, elles se
  sertissent en jeu). États *applied / stale / conflict* **dérivés live** de l'inventaire (rien n'est figé :
  nom et main de la pièce lus dans le snapshot courant, `worklistTarget`, les `toName` / `toMain` stockés
  n'étant qu'un repli pour une pièce disparue ; une ligne *stale* — pièce mangée, vendue ou dissoute en jeu —
  dit « piece gone » en ambre, ne compte ni dans le badge ni dans les réservations, et un toast le dit au
  snapshot qui la perd ;
  une ligne gemme est *applied* quand sa pièce est sur le héros et porte assez d'exemplaires de la gemme,
  quel que soit l'emplacement — `toCount`, posé à la mise en Worklist : exemplaires gardés par la build + rang
  de la ligne parmi celles de cet id, le jeu sertissant dans le premier emplacement libre) ;
  **auto-prune à chaque recapture** et à chaque déplacement suivi en jeu (`reconcileWorklist` retire les
  changements faits + entrées vidées, un toast le dit). Désactivé quand rien ne change (ni pièce ni gemme).
- **Apply to snapshot** (`screens/builder/EquipBuildButton.tsx`) — applique les pièces au héros en réécrivant le
  snapshot capturé (`equipPieces`, popup de confirmation « Apply this build to the snapshot? » qui compte les
  pièces déplacées et celles retirées à un autre héros, jamais d'écriture vers le jeu) ; grisé d'avance, la raison
  en `title`, tant que le plugin tourne dans le jeu (`applyBlockedReason`, `equip.ts`), le refus 409 restant le
  filet. Après succès, App réimporte (« Applied to snapshot »).

Equip / Unequip **vers le jeu** restent absents (nécessitent une API jeu inexistante).
Le bouton **Optimize →** vit côté onglet Heroes (ouvre l'Optimizer sur le héros) ; **Optimize preset →**
(onglet Presets) y ajoute un patch de filtres (`initialPatch`, voir l'onglet Presets). Les mêmes liens
ramènent à l'Optimizer depuis la Worklist (portrait et nom du héros d'une carte, « on ‹héros› » d'une ligne =
le porteur actuel de la pièce) et depuis la carte de pièce de Gear (portrait du porteur, « Optimize
wearer → ») : `optimizeHero` d'`App.tsx`, sans patch. « in Gear » d'une ligne de Worklist ouvre
Gear sur la pièce (`InventoryDrill.pieceUid`). La Worklist dit en tête de liste ce qu'elle réserve
(`RESERVATION_NOTE`, le comportement de `worklistClaims` ci-dessus).

### Cartes de pièces (`screens/builder/BottomGearBand.tsx`, `design/GearCard.tsx`)
10 cartes — une par slot, dans l'ordre de lecture de l'écran d'équipement du jeu
(`HERO_GRID`, partagé avec Heroes, Presets et Teams ; Compare prend la disposition étroite du jeu, `HERO_GRID_NARROW` ; sevih 16/12) : grille fluide
(`repeat(auto-fit, minmax(…, 1fr))`) de cinq colonnes au plus, 5 × 2 Arme | EE | Réacteur | Tête | Torse /
Accessoire | Talisman | Module | Gants | Bottes quand la bande le permet, chaque colonne d'au moins 320 px (et
d'au moins un cinquième de la bande moins ses quatre gouttières de 8 px), chaque
carte à la largeur de sa colonne (`fluid` de `GearCardPanel` : `w-full`) ; plus étroit, le même ordre passe à la
ligne. Hors de la bande (Gear › Pieces, infobulles, presets) la carte garde sa largeur fixe (`w-80`, `w-56` en
compact). Le nom passe sur deux lignes au plus (`line-clamp-2`) et le slot et la classe (« Striker Exclusive »)
sont deux `span` qui passent l'un sous l'autre plutôt que sous le portrait du porteur (carte de Gear : celle
de la bande n'a aucune de ces lignes, voir `dense` plus bas). Chaque carte montre nom (avec
**Never use** en haut à droite de sa rangée), enhance level, icône slot, puis à côté de l'icône la ou les main
stats (12 px, un nom long coupé avec son `title`, pour que les deux mains d'une arme
tiennent dans la hauteur de l'icône), subs (avec ticks). C'est la carte de pièce de Gear
(`design/GearCard.tsx` : `GearCardPanel` autour de `GearCardBody`, `effects="none"`) en version dense (`dense`,
passé par `BottomGearBand` seulement, pleine et compacte) : plus de texte rareté / slot / « ‹Classe› Exclusive »
à côté de l'icône, les main stats directement à côté d'elle (la couleur du cadre et du nom porte la rareté,
l'icône et la place dans la bande le slot), « preset ‹noms› » aligné à droite sous Never use (au lieu de « from preset ‹noms› »
sous l'en-tête, tronqué avec les noms complets dans son `title`), et qualité + effets Singularity sur UNE ligne en
forme compacte (`14/20 →17 Exc.` à gauche, `compactEffect` à droite, détails en `title`), sans barre de qualité ni
titre « Active Effect at +15 Enhancement » — Gear › Pieces, le détail d'une pièce et les infobulles gardent la
carte pleine ; le passif
d'arme / d'accessoire et les bonus de set n'y sont pas (le panneau « Effects » de la colonne de droite les
montre), l'EE n'y montre que son image et ses gemmes, et la projection marque ses ticks (`+n` cyan, `T+n`
violet) sur une colonne de sous-stats aussi large que celle de Gear. Une carte vide dit « No weapon in this
build » (ou « No weapon yet » avant toute sélection, « Solve, then pick a build in the table. »). En plus :
- **Mode compact** (Settings › Display › Compact result cards, `gs.builder.compactCards`, éteint par défaut) :
  colonnes d'au moins 224 px, les mêmes dix cartes dans le même ordre (une carte chacune depuis le 16/12 : plus de
  paires EE + Talisman et Réacteur + Module), les dix cartes aussi hautes que la plus haute (comme en mode
  plein : `gridAutoRows: 1fr`, chaque carte `h-full` dans la bande, O1 16/12) ; sans icône de pièce ; en-tête = `compactName` (« EE », le nom du set pour une armure, le nom de la pièce sinon, sans
  « - [Singularity] » mais avec le dégradé, sur deux lignes si la colonne est étroite), à sa droite deux lignes
  alignées à droite : les étoiles et le breakthrough (`6★ | T2`, `6★` seul sans breakthrough) puis l'enhance
  (`+15`), et dessous, aligné à droite, « preset ‹noms› » (`dense`) ; main(s) en icône + valeur sur une ligne ; subs en grille 2 × 2, icône + valeur
  seulement (LV, base + reforges et marque Transistone en `title` ; valeur en cyan si des ticks projetés y
  entrent, en violet si c'est la Transistone, en ambre au cap) ; gemmes en une ligne de cinq icônes (détail
  en `title`) ; qualité sur une ligne (`14/20 →17 Exc.`) ; effets Singularity sur une ligne (icône + valeur
  signée ; le bonus +15 en grade coloré + icône + libellé court + valeur, `S+ DS DMG+ +12%`, par
  `singularityShortLabel` / `singularityGrade` ; ou nom court) ; passif multi-paliers du talisman non rendu,
  son texte (paliers visibles, actifs d'abord, séparés par « · ») dans le `title` du nom ; l'icône exclure / inclure (`CardActions`) en haut à droite, après le portrait (`headerAction`), une par moitié
  dans la carte double, plus de pied.
  Gear et les tooltips (le même `GearCardBody`, jamais compact) ne bougent pas.
- **Talisman / EE** : l'allocation de gemmes recommandée par le build (stat + valeur,
  badge **swap** si elle diffère des gemmes socketées).
- **Stats projetées** : si le mode Reforge ≠ Off, main + subs affichés sont la projection
  (`projectPieceForReforge` re-simulé côté main thread) + badge **+10R6** / **+10R9** / **+15R9**.
  La carte montre aussi l'enhance projeté puisque la pièce projetée porte son `enhanceLevel`/`ascended`
  cible, le **passif de singularité** projeté (**+15R9 uniquement**), et un badge cyan **`+N`** par sub
  indiquant les ticks de reforge ajoutés par la projection (delta vs la pièce capturée).
- **État d'équipement** : badge par carte — 🟠 portrait + nom si la pièce est équipée sur un
  **autre héros** (l'appliquer la lui retire), 🟢 `equipped` si déjà sur le héros courant, `free` sinon ;
  « preset ‹nom› » sous Never use quand un autre preset du jeu la tient (`presetHoldersOf`, mieux classé d'abord).
- **Diff par slot** : une carte dont la pièce **diffère du loadout équipé** (même définition que
  `upg`) porte un **liseré cyan** + une ligne `← <pièce remplacée>` (ou `+ new slot` si le slot
  était vide). Pièce proposée, pièce portée et « slot changé » viennent d'une seule fonction,
  `diffBuildVsLoadout` (`lib/buildDiff.ts`), que lisent aussi Apply to snapshot et + Worklist.
- **Never use** (`onToggleExclude` → `toggleExclude` d'App, `gs.solver.excludedPieces`) — écarte la pièce de tous les
  solves, gemmes serties dedans comprises (sauf l'EE du héros, que tous ses builds gardent), comme le clic droit sur sa
  tuile dans Gear ; pas une action du reducer. Un petit bouton ⊘ en haut à droite
  de la carte, dans la rangée du nom (`headerAction` de `GearCardBody`, fourni par `GearCardPanel`), rose et pressé
  une fois exclue (« Never used — click to allow ») ; la carte n'a plus de pied dans l'Optimizer (celle de Gear
  garde « Optimize wearer → »).
- **« Pourquoi cette pièce ? »** (`lib/solver/pieceDelta.ts`, `screens/builder/PieceDeltaTooltip.tsx`) : au survol
  d'une carte (ou d'une moitié de la carte double compacte), après 400 ms, ou au focus clavier sur la carte, un
  `HoverCard` (`delayMs`, sans curseur `?`) explique ce que la pièce du build apporte **par rapport à la pièce
  portée** dans ce slot (`SlotDiff.worn`). `pieceDelta(candidat, porté | null, priorité, ctx)` valorise chaque
  pièce SEULE sur la fiche du héros (`computeFinalStats(noGearStats, scaling, [pièce])` moins la fiche sans
  gear, `SelectedComposition.sheet`) sur chaque axe de `FINAL_STAT_KEYS` (= `SOLVER_STATS`, même ordre) : un %
  compte en unités de stat finale, comme le compose. Les deux pièces sont projetées comme le solve les a notées
  (`projectPieceForReforge`, même mode, ticks et Transistone), le Talisman / l'EE candidat avec l'allocation de
  gemmes du build (`gemAllocationOverride`, la pièce portée avec ses gemmes socketées ; allocation vide = ses
  propres gemmes, le repli du moteur). Le delta est pondéré par `computeScore` lui-même (un axe à la fois :
  Δ / `STAT_NORMS` × poids × 100), dans la priorité du solve (`resultsReforge.priority`). La fiche étant
  linéaire dans les buckets de gear, la somme égale la différence des `computeScore` des deux builds qui ne
  diffèrent que par ce slot, aux troncatures du compose près (±1 par axe composé) et hors caps 100 % de CHC / PEN
  (le test le vérifie). Les bonus de set ne sont pas comptés (ils dépendent des autres pièces) : une ligne
  « Set bonus: see the Effects panel » quand la pièce change l'`armorSetId` du slot. Rendu : une phrase de tête
  (« +12.4 score vs the worn piece », « vs the empty slot » sur un slot vide, « −3.1 score — kept for its set /
  effect » en ambre quand le total est négatif : le solver l'a prise pour un set, un effet requis, une main
  stat ; « No stat is weighted in this solve's priority. » sans priorité), un tableau « Stat · Worn → this · Δ ·
  Weight · Δ×w » des seules stats pondérées que l'une des deux pièces porte, les autres repliées en « +N stats
  not weighted », le total en gras. Même pièce que la portée → « Already equipped — the build keeps this
  piece. ». Compact et pleine taille : le même survol.

### Pied fixe (`screens/builder/FilterFooter.tsx`)
- Chips par slot avec **hit/total (%)** — alimentés par `poolSizes` du précalcul (`precomputeContext`, thread principal).
- **P** : permutations totales explorées (somme across workers).
- **S** : permutations qui ont passé tous les filtres (scoring).
- **Results** : taille du top-N retourné (ou de ce que garde le Filter client).
- Indicateur `solving…` (cyan, animé) pendant un run ; une fois fini, **⏱ durée**
  du dernier solve (wall-clock de tout le `solve()`, précalcul compris, `< 1 s` en ms sinon en s) — l'orchestrator
  remonte `durationMs` via `onResult`. Sert à jauger la vitesse du solver d'un coup d'œil.
- **⚙ N workers** : taille du pool de recherche résolu (Settings › Solver › Worker threads).
- **Copy Debug Info** : seulement avec Settings › Advanced › Solver fan-out logging (`gs.debug.solver`) — copie le
  diagnostic du dernier solve (précalcul vs recherche, tailles de pools, P/S, CP top vs actuel) en JSON.

### Onglet Presets
Onglet entre Optimizer et Teams (`screens/presets/PresetsScreen.tsx`), une carte par preset d'équipement du
jeu (`Inventory.presets`, jusqu'à 30) : numéro, nom, favori ★, les 7 pièces (weapon, accessory, helmet,
armor, gloves, boots, talisman — l'EE n'en fait **jamais** partie, le slot EE de `ItemUIDList` est ignoré)
avec la tuile et le détail au survol de l'inventaire, et les **porteurs actuels** : héros dont l'équipement
hors EE est exactement le preset (`presetSignature`, la même règle que le nom de preset des cartes Heroes).
Le modèle est pur et testé (`lib/presets/presetRows.ts` → `presetRows(inventory)`) : pièce absente de
l'inventaire (slot repris de la position sur le fil) et pièce présente dans **deux** presets (« shared with
<preset> » — deux presets peuvent jouer le même combat) sont marquées sur la tuile et dans un bandeau. Un
preset vide est listé replié.

**Disposition.** Les pièces suivent la grille 5 × 2 de l'écran d'équipement du jeu avec les pièces Chaos
(`HERO_GRID` de `design/tokens.ts`, dessinée par `design/GearGrid.tsx`, la grille que partagent aussi Heroes, Teams
et le popover Empty slots ; sevih 16/12) : Arme, EE, Réacteur, Tête, Torse / Accessoire, Talisman, Module, Gants,
Bottes ; `PRESET_SLOTS` garde ses 7 slots (signature,
worklist, tests), seule la grille d'affichage change, et une pièce de slot inconnu suit la grille. La case EE
montre l'EE que porte aujourd'hui le héros de référence de la carte (`referenceUid`, ou le porteur unique
proposé, `eeOf`), atténuée, tooltip « EE isn't part of a preset — each hero keeps their own » ; sans
référence (ou sans EE), une case vide en pointillé. Rien sous les tuiles (sevih, 16/12 : la main et le nom du
set sous les tuiles sont partis ; le détail au survol de la tuile donne les deux). Entre la grille et les lignes de héros, une colonne de trois lignes :
**Quality** `X / 138`, somme des ticks des six pièces arme, accessoire, tête, torse, gants, bottes
(`gearPieceQuality`) contre le cap fixe 6 × 23 (pièce ascendée + reforgée à fond), le cap de l'investissement
actuel dans le tooltip ; **Offensive** `S / A`, les grades du roll +15 (Singularity, `singularityGrade`) de
l'arme et de l'accessoire ; **Defensive** `A / B / C / S`, ceux de tête, torse, gants, bottes — classés par
slot, un « – » par pièce non ascendée ou absente, chaque lettre à la couleur du jeu. Au-delà de 1280 px (`xl`), une carte ouverte passe en
colonnes : la grille à gauche (largeur fixe), la colonne qualité, puis les lignes Reference / Associated à
droite ; en dessous, empilées dans cet ordre. Les métriques d'une ligne de héros ont une largeur minimale (alignées d'une ligne à l'autre) et
s'étalent sur la place disponible. L'onglet Worklist n'a plus de largeur maximale : en-tête de transaction
pleine largeur, puis les cartes en grille à deux colonnes au-delà de 1280 px, chacune à sa hauteur.

**Ordre, filtre et tri par classe.** Les cartes suivent l'ordre de l'éditeur de presets du jeu :
`comparePresets` (core, `parse.ts`) reproduit le `CEquipPresetData.SortPreset` du client — type croissant
(les presets Master League après les autres), favoris d'abord, puis l'ordre du joueur
(`Preset.sortOrder`, lu dans `PresetOrderList` par `Num`, 0 sans entrée) décroissant, puis `num`. Le
`#num` reste affiché. La barre du haut porte les cinq chips de classe (`CLASSES` de `lib/gear/overviewStats.ts`,
multi-sélection), un sélecteur « Sort: In-game · Class · Rank » et « Clear ». La classe d'un preset
(`presetClasses`) vient de ses pièces (arme ou accessoire restreint à une classe, `GearPiece.classLimit` ;
deux classes différentes sont gardées toutes deux), à défaut du héros de référence, des porteurs, puis des
associés ; sinon elle est inconnue. Un filtre garde une carte dont l'une des classes est cochée et masque
les cartes vides ou de classe inconnue (`filterPresets`) ; les cartes restent dans l'ordre du jeu, seul ordre
affiché (16/12 : plus de tri « Class » ni « Rank »). L'icône de classe s'affiche à côté du nom ; la
pastille ajoute « · K shown » quand des cartes sont masquées. Les chips, le dernier « Expand all / Collapse
all » et l'ouverture de chaque carte sont un état de vue : gardés au changement d'onglet (sessionStorage,
`gs.presets.classFilter`, `gs.presets.forced`, `gs.presets.open`), pas au relancement.

**Rang.** Chaque preset du jeu a un **rang** (`gs.presets.rank`, `lib/storage/presetPriority.ts`, modèle
positionnel 1..N comme les héros), l'ordre de traitement des presets, absent des cartes : il se règle dans
**Settings › Presets** (`PresetsPane`, liste `ReoptimizeOrderPanel`, `lib/presets/reoptimizeOrder.ts` : les presets du jeu
par rang, sans rang à la fin ; glisser la poignée ⠿, ↑ / ↓ dessus, ✕ retire le rang, `rankAfterDrop` /
`rankAfterStep` sur `reorderRank`). Par défaut (`gs.presets.rankFollowsOrder`, interrupteur « Same order as the
presets » du panneau) le rang **est** l'ordre du jeu, relu à chaque import (`effectivePresetRank`) ; éteint, ce sont
les rangs stockés, et la section comme la fenêtre de la passe disent quand les deux ordres diffèrent (`orderDiffers`) ; plus de verrou depuis le 16/12 (`gs.presets.locked` reste stocké, plus lu).
Les rangs des héros en découlent (`lib/presets/heroRankFromPresets.ts`). Les rangs par défaut ne sont
plus posés au montage de l'écran : App les pose **à chaque import** (`hooks/useRankDefaults.ts` →
`rankDefaults` de `lib/storage/rankDefaults.ts`, dans l'ordre du jeu, sous les rangs déjà posés ; un preset dont
on a effacé le rang reste sans rang) — l'Optimizer lit donc des presets classés sans que
l'onglet ait été ouvert. Le solveur les lit par `presetHolds` (`lib/presets/presetHolds.ts`, cf. § 4, popover
Options) : « Optimize preset → » ne prend aucune pièce d'un preset de rang égal ou meilleur. **Un rang retient les pièces, jamais les gemmes** :
ni le pool de gemmes de l'Optimizer ni les gemmes d'EE proposées ici n'en tiennent compte (voir plus bas).

**Presets locaux.** Sous les presets du jeu, une section « Local presets » (`lib/storage/localPresets.ts`) : nom
(12 caractères, la limite du jeu) + 7 pièces, sans EE, créés par « Save as local preset… » de l'Optimizer ou
« Copy as local preset » d'une carte du jeu. Même carte avec un badge **Local**, la ligne du héros de référence
(score, Optimize →) ; ni rang, ni associés, ni Worklist, ni « Optimize preset → » ; **Rename** sur place,
**Delete** en deux clics (« Delete? »). Ils ne retiennent aucune pièce d'un solve.

Un preset = la tenue d'**un perso de référence**, portée telle quelle par des **persos associés** qui se
règlent par les gemmes de leur propre EE. Les groupes se font à la main (sélecteur de héros ; un porteur
actuel unique est proposé comme référence), stockés app-local dans `gs.presetHeroes`
(`lib/storage/presetHeroes.ts`, par numéro de preset `{ referenceUid, associatedUids }`, un uid sorti du
roster ignoré à la lecture ; le blob entre dans l'export / import de sauvegarde, un preset qui a déjà des
héros ici gardant les siens). Pour la référence et chaque associé, `evaluatePresetFor`
(`lib/presets/evaluate.ts`) compose le héros avec les pièces du preset + **son** EE actuelle par
`computeFinalStats`, puis `computeCheapRatings` (facteurs de skill du héros) et `computeScore` avec sa
priorité ; la carte montre Score, Dmg et DmgS, chacun avec son infobulle (somme des stats finales pondérée
par la priorité de l'Optimizer ; coup le plus fort contre DEF 2000, crit et PEN compris ; Dmg × SPD au facteur
moyen de la rotation). Sur une carte de preset du jeu, la ligne de la référence ne montre que le portrait :
son nom est déjà dans le sélecteur Reference juste au-dessus (une carte de preset local, sans sélecteur,
le garde).

**Gemmes d'EE par héros.** Le Talisman et ses gemmes font partie du preset (partagés, jamais réglés par
héros) ; ce que chaque héros règle, ce sont les gemmes de **son** EE. `bestEeGemsFor`
(`lib/presets/eeGems.ts`) les choisit comme le moteur, pièces fixées : `buildGemPool` avec toutes les gemmes sauf
celles que tiennent les presets au-dessus, le Talisman du preset et l'EE de ses autres héros (`presetGemHolds.ts` ; un EE
tenu par un preset mieux classé n'a pas de proposition), `scoreGemPool` avec la priorité du héros (remplissage par gain de `dmg` sur la tenue,
`gemDmgGains`), `allocateGemsCapped` sur les seuls emplacements de l'EE (`gemSlotsOf`, CHC sans les gemmes
d'EE pour le plafond). Une gemme déjà sertie garde son emplacement (`alignToSockets`, le moins de lignes de
Worklist) et un emplacement laissé vide garde sa gemme (le jeu n'en retire pas seul). Pas de proposition
(null) sans priorité, sans EE ou sans gemme, ou quand le choix ne note pas plus haut que les gemmes telles
que serties. `evaluatePresetFor(…, eeGems)` compose alors l'EE avec ces gemmes par le `gemOverride` du
composeur (`eeGemOverride` : il saute les subs des deux pièces à gemmes, celles du Talisman y sont
replacées) ; la ligne dit « EE gems: <liste> », le score et la perte **avec** ces gemmes, et entre
parenthèses le score tel que serti quand il diffère.

**+ Worklist**, sur la ligne de la référence et de chaque associé : l'entrée du héros
(`presetWorklistFor`, `lib/presets/presetWorklist.ts`) = les pièces du preset qu'il ne porte pas
(`diffBuildVsLoadout`, la règle de l'Optimizer) + les lignes de gemmes de son EE (`worklistChangesFor`,
`gemAllocation = { talisman: [], ee }`), `mode: "preset"` (« Preset » sur la carte de la Worklist, sans
CP) ; `upsertWorklistEntry` remplace l'entrée du héros, toast « Added to / Replaced in worklist — <Nom> ».
Une pièce absente de l'inventaire est exclue, et le toast le dit. Bouton grisé quand il n'y a rien à
changer. **Optimize →**, à côté, sur la ligne d'un associé : ouvre l'Optimizer sur le héros, comme une
carte de Heroes.

**Optimize preset →**, sur la ligne de la référence : ouvre l'Optimizer sur le héros avec un patch de filtres
(`presetOptimizePatch`, `lib/presets/optimize.ts`, pur) superposé à ses filtres mémorisés par
`mergePreset` (bornes et options gardées). Effets : le `setId` de l'arme, de l'accessoire et du talisman
de la tenue, en `required` (le talisman élargi à sa famille par `talismanFamilyKeys`, chaque clé
`required` — les mêmes effets, pas « preferred ») ; pièce absente de la tenue ou sans `setId` → slot
ouvert, une note. Sous-stats : au plus 5 clés de priorité, poids = max(reco, tenue) — la reco
(`fetchRecoForHero`, première build, `SubstatPrio` en 3/2/1 comme « Load reco »), la tenue par le nombre
de pièces (talisman et EE à part) qui portent la clé en sous-stat (4+ → 3, 3 → 2, 2 → 1) ; ordre poids,
puis présence dans la reco, puis nombre de pièces ; les autres clés hors du patch. Mains : celles de la
reco pour l'arme et l'accessoire. Sets : au choix du joueur (`setChoices`, sevih 13/12) — le plan que forme
la tenue (`outfitSetPlan`, aux paliers qu'a le set, `setTiersOf` : 4 pièces → son 4pc, sinon son 2pc ; 2 ou 3
pièces → son 2pc, sinon rien — Swiftness n'a que le 2pc, Revenge que le 4pc) coché, les
plans de la build de reco proposés décochés, un plan commun aux deux listé une fois ; avant d'ouvrir
l'Optimizer, la ligne de la référence montre ces cases (« Sets to require », Cancel / Optimize →) quand il y
en a au moins une ; un changement de référence ou de tenue (nouveau snapshot) la ferme (`pendingSetChoice`). Les plans cochés vont dans `setPlans` (OU, `withSetChoices`) ; aucun coché →
`setPlans: []` → un plan vide, sets ouverts. Sans reco (404, erreur, hors ligne) : la tenue seule. L'Optimizer
reçoit le patch avec `initialHeroUid` (`initialPatch`) et le fusionne après avoir chargé les
filtres du héros — jamais sur ceux du héros sortant ; la ligne au-dessus des résultats dit « Optimizing preset #<num> <name> (rank N) —
same rules applied » et son (?) le détail (`presetOptimizeNote`, une ligne chacun) : mêmes effets d'arme,
d'accessoire et de talisman requis ; N sous-stats prioritaires « from the preset + outerpedia's "<build>"
reco » (ou « from the preset ») ; « Sets: ‹plan› or ‹plan›. » ou « Sets open. » ; les notes ; les pièces des
presets mieux classés écartées.

**Ligne au-dessus des résultats (sevih, 18/12).** Une ligne courte, le détail dans son (?) (`RuleHelp`,
`lib/optimizerHeadline.ts`) : le héros seul (« Optimizing ‹héros› — your filters » : ses filtres, la portée des
pièces, les sets), un preset (« — same rules applied » après « Optimize preset → », « — your last filters » sur
ses filtres gardés, `PRESET_KEPT_NOTE`), un membre d'équipe (le bandeau violet : « Team ‹nom› · member p of n:
‹héros› — team rules », le (?) portant la portée All, les mains de Talisman pris et les buffs de Talisman
comptés), une étape de Re-optimize presets (le (?) après sa règle).

**Priorité.** `priorityOf` (`lib/heroPriority/weights.ts`, la même source que l'Optimizer) lit, dans
l'ordre, la priorité gardée par l'Optimizer pour le héros (`gs.solver.heroFilters`, localStorage, écrite à
chaque changement et lue en direct depuis App : un poids changé dans l'Optimizer compte au rendu suivant),
puis `reforge.priority` de la build sauvegardée la plus récente du héros, puis rien ; une priorité sans
poids passe à la source suivante (`hasPriority`, le seul prédicat « au moins un poids non nul »). La
ligne dit « priority from saved build » dans le second cas. Un héros sans build sauvegardée ni priorité
dans l'Optimizer n'a pas de score.
Un associé est comparé à sa **meilleure tenue connue** (`bestKnownFor` : sa build sauvegardée la plus
récente, re-notée avec la priorité **courante**, sinon son équipement actuel), **en jets réels des deux
côtés** : la build sauvegardée est recomposée depuis ses pièces (`build.pieceUids`) telles que capturées
aujourd'hui (jets et enhance réels — jamais ses `finalStats` stockées, projetées en +10R6 / +15R9 /
Transistone par le solve), avec les gemmes qu'elle avait allouées au Talisman et à l'EE
(`gemAllocationOverride` ; une allocation sans gemme garde les gemmes serties, comme le solve) ; si une de
ses pièces a quitté l'inventaire (vendue, dissoute), elle ne compte plus et la comparaison se fait à
l'équipement actuel (« vs loadout »). `loss = 1 − score(preset) /
score(best)`, affichée en % « vs saved build » / « vs loadout » ; au-delà du seuil (15 % par défaut,
réglé par le stepper en tête de l'écran Presets, `gs.solver.presetLossWarn`) la ligne passe en orange avec « <Nom> loses 23 % vs their
saved build ». Sans priorité : « no priority set for <Nom> — set one in the Optimizer », pas de score. Rien
n'est écrit vers le jeu.

**Overcap.** La feuille borne `critRate` à 100 (`computeFinalStats`) et garde la somme brute dans
`critRateUncapped` ; `pen` n'est pas borné. La règle des caps gaspillés vit dans `lib/overcap.ts` (pure,
partagée avec la règle 4 de `buildAdvice` et le tooltip crit de l'Optimizer, `critCellTitle`) : `overcapOf(finalStats)` → `{ key, label, value, cap, waste }`
par axe en dépassement — crit lu sur `critRateUncapped ?? critRate` contre 102 (tolérance contre la
résistance aux critiques), pénétration contre 100, `waste = round1(value − cap)` gardé si > 0 ;
`overcapText` écrit « Crit rate 142% — 40% wasted over the 102% cap ». `presetOvercap(evalPreset,
asSocketed)` (`lib/presets/evaluate.ts`) l'applique à l'évaluation affichée (gemmes d'EE proposées), sur la
référence comme sur les associés : un badge par axe, orange avec la ligne au ton d'avertissement (le même
que la perte) dès `OVERCAP_WARN_PTS = 10` points gaspillés (constante, pas un réglage), ambre seul en
dessous ; quand le dépassement est plus fort qu'avec les gemmes telles que serties, le tooltip du badge dit
qu'il vient des gemmes d'EE proposées.

### Onglet Teams
Onglet entre Presets et Worklist (`screens/teams/TeamsScreen.tsx`) : une team par combat (World Boss,
Dimensional Singularity, guild raid…), pour builder ses membres **sans tenir compte du reste du roster**.
Modèle pur `lib/teams/teams.ts` : une team = un nom (1 à 40 caractères, rogné), 1 à 4 héros du roster
(`TEAM_MAX_MEMBERS`, la taille d'une équipe en jeu) dans un **ordre** réglable (⠿ glisser, ▲ / ▼ :
`moveMember`), jamais deux fois le même (`addMember` refuse le doublon et le cinquième) ; un héros peut être
dans plusieurs teams. Chaque membre porte **ses** filtres de l'Optimizer pour ce combat (le `SolverFilters`
complet), partis de réglages vierges (`filterDefaults(defaultReforgeMode, defaultRerollPotential)`), jamais
lus ni écrits dans `gs.solver.heroFilters`, et son **build retenu** (`TeamBuild` : les uids des 8 emplacements
du résultat, EE comprise, l'allocation de gemmes, le mode, le CP et la date). Stockage `gs.teams`
(`lib/storage/teams.ts`, localStorage, sauvegardé, fusion par `id` à l'import ; lecture tolérante, filtres
sérialisés comme `heroFilters.ts`).

**Règle des pièces.** Un membre peut prendre **tout l'inventaire** — pièces portées par un héros hors team,
tenues par un preset du jeu ou réservées par la Worklist comprises — sauf les pièces exclues à la main
(`excludedPieces`) et celles des builds retenus par les membres **placés avant lui** : `memberExclusion(team,
hero, excludedPieces)` = `excludedPieces` ∪ pièces des builds des membres 1..N-1 (jamais des suivants). La
priorité des héros (`gs.priority.*`) ne joue aucun rôle. Les **gemmes** suivent la même règle, étendue à
tous les autres membres : les gemmes serties dans une pièce d'un build retenu par un **autre** membre, placé
avant ou après (le build retenu d'un membre est à lui), sortent de son gem pool, quel que soit le porteur de
la pièce, lui compris (`reservedGemPieces(team, hero)` → `GemPoolOptions.reservedPieceUids` de
`buildGemPool`) ; celles du Talisman ou de l'EE de tout autre héros, hors team, restent (scope `all`). La
**main stat du Talisman** s'applique à toute la team et ne se cumule pas : le pool de Talismans d'un membre
écarte ceux dont la main stat est celle du Talisman retenu par un membre **placé avant lui**
(`reservedTalismanMains(team, hero, pièces)`, sur la clé des main stats de l'Optimizer, `mainStatKeysOf` :
ATK et ATK% y sont deux clés, mais les Talismans du jeu n'ont que l'ATK%) ; le membre 1 a le choix libre, un
Talisman sorti de l'inventaire ne réserve rien, et rien n'est écrit dans les `mainExcludes` du membre. En
retour, la fiche d'un membre **compte** la main stat des Talismans retenus par les **autres** membres, avant
comme après (`teamTalismanBuffs(team, hero, pièces)`, valeur de la main stat lue sur la pièce, donc à son
niveau d'enchantement) : buff `BT_STAT_PREMIUM` en `TargetType: MY_TEAM`, non cumulable (un `PriorityGroup`
par main stat, `CBuff` garde le plus haut `PriorityLevel`, qui croît avec la valeur), donc par stat le plus
fort de la team, son propre Talisman compris (`teamBuffTopUp` : max(team, le sien), dans les seaux de buff de
CalcFinalStat). C'est une entrée fixe du solve (`SolveRequest.teamTalismanBuffs`) : elle change ses stats, ses
bornes et son Score, pas son pool ni son **CP** (le `CalcBattlePower` du jeu lit la fiche du héros seul, sans
les buffs des autres membres : le moteur recompose la combinaison sans eux pour le CP, SOLVE CP les ignore
donc). Les **passifs d'équipe** des membres (`characters.json › teamPassives`, `teamPassivesReader`) suivent le même
chemin, à la suite des Talismans (`teamBuffsOf`), mais s'ajoutent en entier (`stacks`). Un build
est **périmé** (`buildStaleness`) quand une de ses pièces n'est plus dans l'inventaire, qu'un membre placé
avant lui (après un réordonnancement ou un nouveau build) a retenu une de ses pièces, ou que son Talisman a la
main stat du Talisman d'un membre placé avant lui (« same talisman main stat as ‹héros› (member n) », le
Talisman cerclé d'ambre), ou qu'il ne reste pas assez d'exemplaires d'une de ses gemmes une fois servis les héros placés
avant lui. Les exemplaires comptés sont ceux sertis et ceux **libres dans l'inventaire** (`stock.items` d'App, relu à
chaque import, argument `loose`), chacun pour un seul build ; stock illisible : les sertis seuls. Le solveur suit la même
règle : une gemme qu'un autre build prend hors de ses pièces est couverte d'abord par un exemplaire libre, un serti ne sort du
pool qu'ensuite (`reservedGemIds`) ; il ne propose toujours que des gemmes serties. Un build périmé reste affiché, marqué « Stale » avec sa raison, et ne part pas dans « + Worklist ».

**Import d'une équipe du jeu** (sevih, 24/12, `teamOfGameTeam`, `wornBuildOf`). Le build de chaque héros est ce qu'il porte au
moment du clic, pièces Chaos comprises (`TeamBuild.worn`, « Worn at import ») ; un héros nu n'a pas de
build. Un emplacement vide à l'import n'est pas touché (R-435) : ce que le héros y met depuis reste en place, à l'inverse d'un build
calculé avec « Empty slots », qui le retire (`emptySlots`). Pas d'allocation de gemmes : le build compte celles que ses pièces portent, n'en prend nulle
part ailleurs, et « + Worklist » n'en déplace aucune. Deux tenues importées avec la même main stat de Talisman ne se rendent pas
périmées entre elles : c'est l'équipe telle qu'elle est en jeu. Un build calculé, placé avant, garde la règle.
« Saved lineups » reste à part (`fromLineup`) : ses emplacements vides peuvent venir d'une sauvegarde incomplète.

**Optimizer en contexte de team.** « Optimize → » d'un membre ouvre l'Optimizer sur ce héros (App :
`builderTeam` → `teamContextOf`, qui recalcule l'exclusion à chaque changement des teams) : bannière « Team:
‹nom› · ‹héros› (2/4) » et « ← Back to Teams » ; les filtres chargés sont ceux du membre et chaque changement
y est écrit (`onTeamFiltersChange`, la source des filtres de `BuilderScreen` passe de `hero:<uid>` à
`team:<id>:<uid>`) ; le solve et l'estimation passent par `teamSolveScope` (`lib/teams/teamContext.ts`) :
`equippedScope` forcé à `all`, `excludedPieceUids` = l'exclusion du membre, `gemReservedPieceUids` = les
pièces dont le gem pool du solve écarte les gemmes (`reservedGemPieces`), `reservedTalismanMains` = les main
stats de Talisman des membres précédents (`allow` de `precomputeContext` les écarte du pool de Talismans et les
compte avec les main stats exclues de `poolSizes`), ni `presetHolds`, ni `worklistClaims`, ni rang de héros,
ni preset visé, et le solve seul reçoit `teamTalismanBuffs` (les main stats des Talismans des autres
membres, l'estimation n'en a pas besoin). La bannière dit, quand il y en a, les main stats réservées
(« Talisman main stat taken by ‹héros›: ATK% ») et les buffs de team comptés (« Team talismans: ATK% +15%
(‹héros›) », `talismanBuffsNotice`) ; les stats des résultats et la colonne Current (`computeFinalStatsInTeam`)
les incluent, le CP non. Le contrôle « Equipped items » est grisé sur All avec sa raison. « Use for team » (à côté de « + Worklist », et dans le menu du clic droit d'une ligne) retient le
résultat pour le membre et revient à l'onglet Teams. Changer de héros dans l'Optimizer quitte le contexte
(`onLeaveTeam`), comme l'ouvrir depuis un autre écran (les « Optimize → » des autres onglets) ; le simple
passage d'un onglet à l'autre le garde (l'Optimizer reste monté, ses résultats aussi).

**+ Worklist.** `teamWorklistFor` (`lib/teams/teamWorklist.ts`) fait une entrée par membre au build non périmé
comme le « + Worklist » de l'Optimizer (`diffBuildVsLoadout` + `worklistChangesFor`, gemmes comprises), et
écarte en les nommant sur la carte les périmés, les membres sans build, ceux qui portent déjà leur build et
ceux sortis du roster. Les entrées passent par `upsertWorklistEntries` (chacune remplace celle de son héros,
la team en tête de liste, membre 1 d'abord) et un seul toast : « Added to worklist — ‹team› (n heroes, m
replaced) ». Rien n'est écrit dans le jeu.

**Build team.** Le bouton de la carte rebuilde **tous** les membres d'un coup, dans l'ordre de la team
(`runTeamBuild`, `lib/teams/buildTeam.ts`, pur, solve injecté) : membre 1, puis 2, 3, 4, chacun avec **ses**
filtres et **son** mode (celui de son build retenu, Score sans build), sous la règle des pièces ci-dessus
appliquée à la copie de la team que tient le passage — l'exclusion du membre N compte donc les builds que ce
même passage vient de retenir pour 1..N-1, et son gem pool écarte les gemmes des builds que tiennent alors
les autres membres (ceux que le passage vient de retenir avant lui, les builds précédents de ceux qui
suivent), et son pool de Talismans les main stats des Talismans que le passage vient de retenir pour 1..N-1 ;
sa fiche compte les main stats des Talismans que tiennent alors les autres membres (ceux que le passage vient
de retenir pour 1..N-1, les Talismans retenus actuels de N+1..4). Pas de second passage : un membre ne voit
pas le Talisman qu'un suivant reçoit plus loin dans le même passage (seulement son ancien), ce qui ne change
que son classement en Score et ses bornes, jamais son CP retenu.
Le meilleur résultat (le premier dans l'ordre de tri du mode)
devient le build retenu. La règle de SOLVE s'applique comme dans l'Optimizer (`solveDecision`) : en Score
sans priorité, les poids de la reco du héros deviennent sa priorité (écrite dans les filtres du membre), et
sans poids de reco le membre est résolu au CP pour ce passage (son build retenu porte alors le mode CP). Un
membre sans résultat repasse à « no build » (son ancien build est retiré) et sa ligne dit la raison du
solveur (`emptySolveReason`, `lib/solver/emptyReason.ts`, la même que la table vide de l'Optimizer :
emplacement vidé par les filtres, sets cassés, sinon bornes) ; il ne prend rien, l'exclusion des suivants ne
change pas. Pendant le passage, la ligne du membre en cours dit « Solving… » et « Cancel » remplace le bouton :
il arrête **aussitôt** (`abort` du solveur de la team : ce qui est retenu reste retenu, le membre en cours et les
membres non atteints gardent leur ancien build, marqué périmé s'il l'est). À la fin, un toast (`teamBuildNotice`) : « ‹team› built — n/4
members », puis les membres sans build, ceux passés au CP et ceux qu'un Cancel a laissés. Un seul passage à la
fois dans l'app, et aucun pendant un solve de l'Optimizer (`BuilderScreen` le signale à App par
`onSolvingChange`) : le bouton est alors grisé, la raison au survol (`buildTeamBlockedReason`). Le passage
vit dans App (`screens/teams/useTeamBuild.ts`), il continue si l'on change d'onglet. Les solves passent par le
même `SolverOrchestrator` que l'Optimizer (`lib/teams/teamSolver.ts`, chargé au premier passage), avec la même
requête (`solveArgsOf`, `lib/solver/solveArgs.ts`, partagé avec `useSolverSession`), le même nombre de
workers (`resolveWorkerCount`) et les mêmes `topN` / `topK` ; une instance par passage, créée à son début et
libérée à sa fin (celle de l'Optimizer appartient à son écran).

**Une gemme une seule fois** (toute team, R-373). En plus des gemmes posées sur les pièces des autres builds
(`reservedGemPieces`), le pool d'un membre perd celles que ces builds prennent ailleurs, sur le Talisman ou l'EE d'un
héros hors team (`reservedGemIds` → `gemReservedIds` de la requête, un id par exemplaire). Un build dont les membres placés
avant utilisent maintenant les gemmes est périmé (`gemsTaken`). Dans un plan World Boss, la règle couvre les douze héros ;
« Build all » ne réserve pas les gemmes des parties qu'il va refaire.

**World Boss plan** (`lib/teams/worldBossPlan.ts`, pur ; `screens/teams/WorldBossPlan.tsx`, sevih 23/12). Sur la page
du mode World Boss, la saison qui se combat (sinon la suivante, sinon la dernière : `seasonAt`), et sur la page d'un
boss la sienne. Douze héros : deux équipes qui se relaient et quatre supporters qui ne combattent pas. Chaque groupe est
une team ordinaire de `gs.teams`, marquée par `Team.plan` (`team1`, `team2`, `supporters`) et rangée sous le boss ; elle
n'apparaît ni dans les listes ni dans les comptes de l'onglet. Chaque membre porte sa position (`TeamMember.slot`,
`positionsOf`), distincte de l'ordre de build d'une équipe.
- **Affichage** (sevih, 23/12) : celui des « In-game teams » (`Positions` de `GameTeams.tsx`), les deux équipes et la carte des supporters
  sur une seule ligne, serrées sur leur contenu ; dans la troisième, K (portrait, dégâts, CP total) au-dessus des quatre supporters en ligne,
  chaque place avec son bonus, vide comprise. La suggestion se place sous cette carte, sans l'élargir (`FOLLOW`). Sous chaque héros son CP, porté puis avec le build. Un clic ouvre sa
  ligne (celle d'un supporter sous les cartes, celle d'un combattant dans « Build order ») ou le sélecteur sur une place vide ; glisser un portrait échange deux places.
- **Build order** (sevih, 23/12, `planOrder`, `moveInOrder`) : une seule liste pour les héros des deux équipes, sous les cartes et en pleine largeur,
  avec les lignes des équipes ordinaires (`MemberRow`) et le nom de l'équipe. Le rang est gardé sur le membre (`TeamMember.order`) et `members` suit le même
  ordre ; sans rang, Team 1 puis Team 2, comme avant. « Build » d'une équipe suit l'ordre relatif ; talismans et passifs restent ceux de sa propre équipe.
  Un import ou « Ranked team » repart de leur ordre, un héros ajouté passe dernier. Ligue à une équipe : l'autre attend et ne retient aucune pièce (`played`).
- **Une pièce et un héros une seule fois sur les douze** : `planOutside` ajoute à l'exclusion d'un membre les pièces de
  tous ceux placés avant lui, leur build ou, sans build, ce qu'ils portent. Porter une pièce hors du plan ne la protège
  pas. Une pièce reprise par une autre partie rend le build périmé. Gemmes : « Une gemme une seule fois », ci-dessous.
- **Supporters** : toujours résolus au Combat Power, sans buff d'équipe ni règle des Talismans ; ils n'en donnent pas.
- **Ranked team** (sevih, 23/12, `lib/teams/rankedTeam.ts`) : l'équipe d'un joueur du classement (plugin 0.10.0, `parseRankedTeams`)
  remplace Team 1 et Team 2, chaque héros réglé d'après le sien. Repris tels quels : sets, stat principale et effet
  de l'arme et de l'accessoire, effet du Talisman. Minimums tirés de ses stats finales (`composeSelected` sur son compte) : vitesse, CHC et EFF si
  le build les cherche. Poids : la reco, complétée à 1 par ce que ses pièces roulent. Ne compte que ce qui a été lu pendant la saison en cours
  (les réponses ne nomment pas le boss), dans la ligue affichée. L'ordre des places est déduit des équipes enregistrées, au même format.
  - **Choix** (`lib/teams/rankedList.ts`, `RankedPanel.tsx`) : les 10 premiers, mondial ou serveur, avec leur score ; l'équipe n'est connue qu'une fois
    le joueur ouvert en jeu. « Hide » écarte un joueur pour de bon, le suivant prend sa place ; plus bas, les autres équipes ouvertes. Aucun nom ni
    identifiant : un code fait par le plugin avec une clé propre à l'installation (`RankingKey`). La liste des joueurs écartés n'est pas dans la sauvegarde.
  - **Repère** (`lib/teams/rankedUnusual.ts`) : une ligne douteuse sort des 10 et passe en bas, avec sa raison ; elle reste utilisable, « Show
    normally » la remet et « Mark again » le défait. Ligue la plus haute seulement. Score : au moins 3 fois la médiane des 10 suivants. Équipe : la moitié des héros, et au moins 3, sous 6★, sous le niveau 100
    ou avec trois pièces sous +5 (une pièce absente ne dit rien, les équipes enregistrées par le jeu en perdent), ou aucun héros commun avec les autres équipes ouvertes (au moins 3).
  - **Vitesse** : au moins celle du joueur, dans son ordre de passage. Le plus rapide est construit d'abord, chacun reste sous les plus rapides (`speedRange`).
    Dans un autre ordre de build, un héros lent construit d'abord laisse la place aux plus rapides ; si l'un d'eux ne peut pas suivre, le lent est refait
    derrière lui, sur ce que tous les héros déjà construits laissent (`runTeamBuild`). « turn order » n'est signalé que si même cela échoue.
  - **Relâche** (`solveRanked`), dans cet ordre : effets (arme, accessoire, Talisman), sets, CHC, EFF, stats principales, vitesse, ordre ; ce qui n'était pas en cause est redemandé ensuite, et une
    vitesse relâchée remonte aussi haut que possible (`SPEED_TRIES`). Le build garde la liste (`TeamBuild.ranked`) : « ! » et une ligne sur le héros.
- **Import** : `parseWorldBossDeck` lit l'équipe de `/worldBoss/info` (places 0 à 3, 4 à 7, 8 à 11). Un
  héros déjà dans le plan garde ses filtres, sa règle et sa crit d'équipe ; son build devient ce qu'il porte, comme pour une équipe du jeu (ci-dessus). « Build all » refait tout.
- **Dégâts de K au Break** : CP de chaque supporter, × (1 + rate / 1000) si sa classe ou son élément est celui de la
  position (`countedCp`), puis (somme + 500) × (1 + étoiles × starRate / 10000), en simple précision et tronqué, jamais
  sous `minDamage` (`kDamage`). Étoiles : transcendance de tous les héros 3★ de base possédés, placés ou non. Une ligue
  sans supporters donne `minDamage`. Vérifié sur l'écran du jeu le 23/12 : 1 033 154.
- **Build all** : un seul passage sur les héros de la ligue, dans l'ordre de `planOrder` (`useTeamBuild.start` avec plusieurs teams),
  chacun sur l'état que le précédent laisse. La ligne de progression dit le héros, son rang et les combinaisons
  essayées (store externe, pour ne pas redessiner App). Un héros sans résultat dit pourquoi et le passage continue.
- **Suggest supporters** (`lib/teams/suggestSupporters.ts`, `useTeamBuild.suggest`) : tous les héros de base 3★ hors Team 1 et Team 2
  (sevih, 23/12), plus les 12 plus prometteurs par genre de position parmi tout le roster, donc les 1★ et 2★ qui en valent la peine.
  Chacun est résolu seul au CP sur ce que les deux équipes laissent, en une seule recherche (`SolveArgs.oneSearch`) : assez pour les classer. Ceux dont les quatuors sont tirés sont repris avec les deux recherches, comme les quatuors et les ordres : leur CP seul est le plafond des coupes de `bestFour`, il doit venir de la même recherche (R-439). Puis les quatuors sont essayés par somme décroissante
  (`bestFour`), les pièces partagées, ceux qui ont leur bonus d'abord ; arrêt quand la somme suivante ne peut plus battre le meilleur, ou à
  `MAX_TRIES`. Le gagnant est enfin essayé dans tous les ordres de build. Rien n'est placé avant « Use these » ; un passage annulé
  ne propose rien. Pas un optimum prouvé : les quatuors viennent des 8 meilleurs par genre de position. Compte de sevih (23/12, 1 534 objets,
  7 cœurs) : 86 héros, 109 à 142 s ; les autres quatuors n'ont rien gagné, les autres ordres 0,1 et 0,4 %.
- Le jeu ne refuse qu'un couple de héros dans une même équipe, Ryu Lion et Delta : l'app ne le signale pas (sevih, 24/12).

---

## 5. Gems — sous-solver greedy

**Pool** : multiset des `gemSlots[]` non-nuls des Talismans + EE **éligibles** de l'inventaire (les gems sont swappables in-game). L'éligibilité (`buildGemPool`) reflète la règle des pools de pièces : gear du héros courant toujours inclus ; gear équipé sur un autre héros gated par `equippedScope` (`none`/`lower`/`all`) ; héros exclus jamais comptés ; pièces « Never use » non plus, sauf l'EE du héros courant. Pour un preset visé, le scope est `all` et les gemmes tenues par les presets mieux classés sortent, une par exemplaire (`presetGemHolds.ts`) : celles de leur Talisman et de l'EE de leurs héros, gardées par l'app (`gs.presets.gems`) sinon posées. Sans ce gate, le solver proposerait des gems qui exigent de déséquiper le Talisman/EE d'un héros hors périmètre.

**Scoring** : pour chaque gem, `score = priority × (value / ROLL_NORMS)`. Normalisé pour la comparaison cross-stat. Triés desc. **En SOLVE CP**, la « priority » passée n'est pas celle du héros mais les **poids CP** (`cpStatWeights` : ΔCP d'un bump ROLL_NORM de chaque stat, évalué au build courant). Sinon (rank par `value/norm` brut), l'allocateur préférait des gemmes dmg-reduce/flat (grosse magnitude, ~0 CP) aux gemmes atk/crit/pen → un solve CP pouvait rendre **moins** de CP que le build équipé. Une stat déjà à son cap CP (ex. CRC ~100 %) reçoit un poids ~0. Ces poids sont linéaires (un bump par stat, l'ATK % pesé sur un bump d'ATK plat) : ils ordonnent le pool, mais l'allocation SOLVE CP elle-même passe par le CP marginal (ci-dessous).

**Allocation (défaut, fast path)** : greedy, K = `talismanSlots + eeSlots` (4 ou 5 selon `enhanceLevel`). On prend les K premiers gems avec `score > 0`, puis, s'il reste des emplacements, les **gemmes de remplissage**. Un seul allocateur, `allocateGems`, rend la répartition affichée **et** le delta composé. Pré-calculé **une fois par variant talismanSlots** (4 ou 5) dans `prepareContext` — pas de re-calcul dans la hot loop.

**SOLVE CP — par CP marginal** (`allocateGemsByCp`) : le CP n'est pas linéaire dans les stats (l'ATK compose, le CHC plafonne à 100 %), donc l'ordre des poids CP se trompait (cinq gemmes de réduction de dégâts, 34 643 CP, contre 3 ATK % + 2 réduction, 35 044, sur Ame). Les gemmes sont posées une à une : à chaque emplacement, celle qui monte le plus le CP du **build équipé**, puis du meilleur build de la première recherche (la composition de référence de `cpStatWeights`, phase 3 d bis) avec les gemmes déjà posées — réévalué après chaque gemme, plafonds crit compris. Candidates : celles de `pickOrder` (pas de priorité négative, pas de remplissage sous un `max`) ; les copies d'un même id ne sont pesées qu'une fois par étape ; à égalité, l'ordre de `pickOrder`. Une gemme sans apport de CP n'est posée qu'une fois les gemmes utiles épuisées, dans l'ordre de `pickOrder`. Coût : (emplacements × ids distincts) compositions, une fois par variant et par recherche — pas par combo.

**Remplissage par la stat utile du héros** : avec une priorité partielle (ex. `{ critDmg: 3 }`), les gemmes d'une stat sans priorité valent `score = 0` ; elles ne sont plus jetées mais complètent les emplacements libres — une gemme posée n'enlève rien à la fiche, un emplacement vide si. Seules les gemmes de score **exactement 0** remplissent (une stat à priorité négative n'est jamais posée, ni une stat qui porte un `max` dans `statFilters` : elle ferait sortir le build de la bande). Ordre : le gain relatif de `dmg` qu'apporte la gemme (`gemDmgGains`, modèle de `computeCheapRatings` avec `dmgStat` / `dmgSec` / `noCrit` — celui du panneau « DMG per 1 % »), **pesé une fois par solve sur le build équipé** ; à gain nul (stat hors du modèle, CHC au cap, CHC/CHD d'un héros `noCrit`), par magnitude brute `value / ROLL_NORMS`. Porté par `ScoredGem.fill`, posé par `scoreGemPool` et lu par les quatre allocateurs (`pickOrder` : les priorités dans leur ordre, puis les remplissages) — la répartition affichée et le delta composé ne divergent pas. Inchangé : SOLVE Score sans aucune priorité (fallback `null` ci-dessous) et le score du build (`computeScore` ne lit que la priorité) ; en SOLVE CP, les gemmes à poids CP nul remplissent par la même règle.

**Cap-reaching CHC (slow path, par combo)** : quand l'utilisateur priorise `critRate` **et** le pool a des gems crit (`wantCritCap`), l'allocation est **étagée** (`allocateGemsReachingCap`) :
1. **Étage 1** — dépenser des gems crit pour **atteindre** le cap CHC à 100 % (en priorité, même si l'atk score plus haut), overshoot ≤ un gem 3 %.
2. **Étage 2** — remplir le reste **par priorité puis par remplissage** (en sautant tout gem crit une fois le cap atteint, désormais gaspillé — une gemme crit de remplissage suit le même saut).

Le pré-gem CHC du combo est `critRateUncapped − defaultCrcGem` (le crit rate est purement additif ; la somme non bornée, la CHC de la fiche étant bornée à 100), lu sur les buckets du combo remplis avec les gemmes par défaut (`critRateUncappedOf`, l'expression même de la fiche) sans composer la fiche. Celle-ci n'est composée qu'une fois, avec le delta cap-aware s'il diffère du greedy par défaut (`gemDeltaEquals`), sinon avec le défaut déjà en place — avec une priorité `critRate`, la quasi-totalité des combos composaient deux fois (100 %, 99,9 %, 94,7 % mesurés sur 2,65 M de combos). Le cas sans priorité `critRate` (ex. fallback SOLVE CP, ou des gemmes crit de remplissage) garde l'ancien anti-overshoot (`allocateGemsCapped`, déclenché seulement si `fs.critRateUncapped > 102`) — lui aussi gated par `gemDeltaEquals` avant recompose. En SOLVE CP, l'allocation par défaut est celle du CP marginal (`allocateGemsByCp`) alors que `allocateGemsCapped` suit l'ordre linéaire des poids CP : la réallocation pouvait faire perdre du CP (Astei, jusqu'à 14 324 sur un build, 162 builds du top 1 000 sous leur CP avec les gemmes par défaut). Le CP des deux compositions est donc comparé et la plus haute gardée (à égalité, celle par défaut) ; ce CP sert ensuite de clé de tas sans être recalculé.

Les deux allocateurs sont **mémoïsés par `(talismanSlots, preGemCrc)`** (`capAllocCache`, par run
`solveChunk`) : purs en (pool, slots, preGemCrc) avec pool + slots EE constants par solve, et le CHC
pré-gemme (compose `round1` moins une constante par variant) ne prend qu'une poignée de valeurs
distinctes sur des millions de combos — le slow path ne re-parcourt donc plus le pool par combo.

**Bornes minimales des filtres de stats (slow path, par combo)** : un filtre est une contrainte dure, une
priorité un ordre de préférence — les gemmes servent donc les `min` de `statFilters` **avant** la priorité.
L'allocation par défaut (ou cap-aware) ne regarde que la priorité : avec `atk ≥ 12 000` et une priorité
ailleurs, les gemmes ATK serties du héros cédaient la place et tous les combos tombaient sous la borne.
Seulement quand `passesSpecs` échoue, qu'une borne `min` est manquée et qu'un delta de gemmes a été
appliqué (`serveMinFilters` dans `solveChunk`) : manque par stat mesuré sur la fiche **sans gemmes**
(`min − fs[key]` composé avec un `gemOverride` vide, arrondi vers le haut à 10 sur ATK / DEF / HP, 0,1
sur les stats en %, 1 ailleurs), pour chaque borne `min` que cette fiche manque — l'allocation servie part
de zéro gemme, un manque mesuré avec les gemmes appliquées oubliait celles de la même stat qu'elle retire
(une gemme ATK dans l'allocation par défaut, une borne qui en demande quatre : trois posées, borne
manquée) ; la fiche sans gemmes n'est composée que si le delta appliqué touche l'axe d'une borne `min`,
sinon c'est `fs` —, le plus grand en proportion de sa borne d'abord ; `allocateGemsServingMins` pose les gemmes de chaque stat manquée (tout le pool, même de score 0
ou négatif, plus gros gain d'abord) jusqu'à couvrir le manque — gain estimé par `rollGainOnSheet`
(`composeMultStat` avec la gemme seule moins sans elle sur ATK / DEF / HP / EFF / RES, la valeur ailleurs)
— puis le reste par la règle courante (cap CHC si `wantCritCap`, sinon `pickOrder` sans dépasser le cap) ;
recompose si l'allocation diffère, reteste. Échec (ou allocation inchangée) : reteste avec les gemmes
**serties** (compose sans `gemOverride`) ; si ça passe, le build est gardé avec une allocation vide
(« garde les gemmes de la pièce », comme sans priorité), sinon écarté. SOLVE CP essaie les deux
(gemmes servies, gemmes serties) et garde celle du plus haut CP. Mémo en trie de clés entières (`(talismanSlots, preGemCrc)` puis
`indice de spec × 2^21 + manque arrondi` par borne manquée sur la fiche sans gemmes) : une allocation par valeur distincte, pas par
combo ; les combos qui passent du premier coup ne paient rien.

**Emplacement** (`placeGems`, une fois par build dans `finalizeBuilds`, après le classement) : les allocateurs choisissent
*quelles* gemmes, pas *où* ; une gemme vaut autant sur le Talisman que sur l'EE, donc stats, score et CP n'en dépendent
pas. Les gemmes crit (`critRate`, `critDmg`) vont au Talisman, puis à l'EE, celles déjà serties sur l'EE comprises ; les
autres se partagent les places restantes. À ce regroupement près, tous les partages sont essayés (dix gemmes au plus) et
le moins cher en or est gardé (`splitCost`) : d'abord les gemmes à retirer pour faire de la place, puis, à égalité, celles
qui changent de pièce. Une gemme qui reste garde son emplacement. Le solveur ne connaît pas les gemmes libres : l'ordre
est exact quand une copie de chaque gemme déplacée est en stock, pas toujours sinon.

**Pré-agrégation** : la contribution gem est convertie en `{flat: {atk: 5, ...}, pct: {atkPct: 24, ...}}`, rendue par l'allocateur avec la répartition (`GemAllocation`). La compose ajoute juste ces deltas aux buckets après l'agrégation des pièces. Évite `resolveStat` × 10 gems × N combos.

**Fallback `null`** : en **SOLVE Score sans priorité**, la priority est vide (aucun gem n'a
un `score > 0`) → delta `null` → pas de `gemOverride` → la compose utilise les **gems
actuellement socketés** (via `piece.subs`). Sans intention utilisateur on respecte l'état du
joueur. (SOLVE CP n'y tombe plus : il alloue par CP marginal, ci-dessus.)

---

## 6. Heuristique Top-% — pourquoi c'est là

Inventaire typique : 150 pieces par slot × 7 slots = `150^7 ≈ 10^15` permutations. Inacessible.

Le slider Top% pilote un **budget de combos absolu** (phase 3) : `budget = 8M × topPct/30`,
water-fillé par slot (`allocateComboBudget`) pour que `∏ keep ≤ budget` :
- 100% → exhaustif (short-circuit, aucun prune)
- 60% (défaut) → ~16 M de combos
- 30% → 8 M de combos (~1-2 s ; l'ancien défaut, référence de la normalisation)
- 10% → ~2,7 M
- 5% → ~1,3 M (très rapide, mais peut zapper le build optimal)

Le hint du panneau le dit explicitement : *"Top % scales an absolute combo budget (100 = exhaustive) […] Heuristic — too low a Top % drops optimal builds"*. C'est un trade-off pure recall vs vitesse. **Attention** : un Top% en *pourcentage par slot* ne bornerait pas le **produit** — sur un vrai compte, 30 %/slot laisse encore ~`10^10` combos (mesuré : 1,25 G post-prune-30 %, toujours >100 s). C'est pourquoi le budget borne `∏` directement, **quel que soit le mode** → solve en ~1-2 s quel que soit le compte.

Avec `priority` vide, le budget mord quand même : en **SOLVE Score** le ranking retombe sur la magnitude brute des rolls (`magnitudeScoreOf`, phase 3c) — résultats arbitraires faute d'objectif, mais le solve ne pend pas. En **SOLVE CP**, l'auto-prune CP-pondéré (phase 3b) rend « max CP » jouable sans rien tuner.

**Garde-fou** : la BuilderScreen estime le cartésien (`∏ poolSizes`, post-prune). L'estimation est
calculée **avant le clic** : un `precomputeContext` **debounced (250 ms)** tourne sur le **worker
d'estimation dédié de l'orchestrateur** (message `estimate`, hors cycle de solve, réponses périmées
droppées par id ; un échec rend `null` → bandeau masqué, jamais d'erreur pour un calcul de fond — sur
gros inventaire le précompute CP coûte 100 ms+, ce qui jankait le main thread à chaque édition de
filtre) quand héros/filtres/mode changent (`estimatePools`), **pour le mode du bouton SOLVE qui partira**
(le prune diffère Score/CP — d'où le `solveMode` remonté du split button). Pendant un solve, les
`poolSizes` **live** priment. Au-dessus de `CARTESIAN_WARN` (50 M), un bandeau avertit que le solve sera
lent et propose de baisser Top% / poser une priorité / exiger un set. Non-bloquant.

---

## 7. Optimisations clés (et pourquoi)

1. **Engine pur, sans React** (`engine.ts`, `gems.ts`, `ratings.ts`, `cp.ts`) — importable depuis n'importe quel worker ou test, pas de DOM ni de Suspense à se trimballer.

2. **Worker pool = `hardwareConcurrency − 1`** (`resolveWorkerCount`, override
   `gs.solver.workerCount` ramené à [1, min(cœurs, 64)] par `clampWorkerCount`, la même
   règle que la saisie de Settings) — un cœur laissé à l'UI, le reste à
   la recherche. L'ancien plafond fixe à 8 laissait les machines many-core
   sous-employées (8 workers / 32 threads = 25 % CPU) ; le clone postMessage
   inventaire/game par worker est un coût *fixe* par solve, amorti sur un solve
   de plusieurs secondes — scaler avec la machine est donc le bon défaut. Le log
   debug `solver` (`pool`) affiche le nombre résolu + `hardwareConcurrency`.

3. **Partition embarrassingly parallel** — l'index aplati **weapon × helmet**
   (~110 unités à Top % 60) est réparti entre les workers, l'unité `u` au chunk
   `u % W` (en quinconce : les unités coûteuses se répartissent) ; un niveau plus
   bas (× armor, × gloves, × boots) tant qu'il fait moins de 4 unités par worker
   (`partitionDepthOf`, ⌈U/W⌉ vs ⌊U/W⌋ à ≤ 25 % près). Chaque unité est un
   sous-arbre disjoint parcouru par un seul worker : rien n'est refait sous le
   niveau de partition (buckets cumulés, bonus de set par boots), les compteurs
   (`permutations`, `searched`, `brokenSetsRejected`) se somment aux valeurs du
   mono-chunk. L'ancien découpage du plus gros pool plafonnait les workers utiles
   à sa taille (10 à 12 pièces à Top % 60 : jamais plus de 12 workers, ~25 % de
   temps réel en trop sur 16 threads, ×2,6 sur 32) et, sur l'axe talisman, faisait
   re-parcourir à chaque worker tout l'arbre weapon..accessory. Aucune comm
   inter-worker, merge final O(W × K). Le nombre de workers réellement sollicités
   est cappé aux unités de la partition la plus profonde (`chunkCount = clamp(1,
   W, maxPartitionChunks)`, weapon × … × boots). Tests d'équivalence
   union-des-chunks == mono-chunk dans `solveChunk.test.ts` et
   `solveChunkFastPath.test.ts` (2 à 64 chunks, builds et compteurs).

4. **`pieces` array hoisted + mutée en place** — évite 10M+ allocations dans
   la boucle inner. Sûr car la compose ne garde pas la référence.

4b. **Buckets typés, cumulés par profondeur** — un `Float64Array` à index fixes
    par stat (`BucketArray`), un par profondeur : un nœud clone celui de son
    parent (`.set`) et ajoute sa pièce, résolue une fois par chunk en couples
    index / valeur (`BucketAdds`). Le nœud accessory n'ajoute donc qu'une pièce
    au lieu de re-sommer les six, et `computeSetBonuses` remonte au nœud boots ;
    la boucle talisman clone le bucket accessory et n'ajoute que talisman + EE +
    gems + sets. Plus de clone de quatre objets par spread, de changement de
    forme des objets du talisman, de `?? 0` sur une clé absente, ni de
    `setBonusStatKey` / `PERCENT_STATS.has` par combo. Sur un banc mono-thread
    (9 à 18 M de combos), les quatre changements de G133 ensemble divisent le
    temps par 3,9 à 5,4.
    **Bit-identique** au re-sum complet : mêmes additions dans le même ordre
    (visiteurs `forEachPieceAdd` / `forEachGemOverrideAdd` / `forEachSetBonusAdd`
    partagés avec le chemin en records), validé par `solveChunkFastPath.test.ts`
    + les tests d'équivalence existants + le 0-diff end-to-end.

5. **Gem delta pré-agrégé** — la contribution gem ne se calcule qu'**une fois
   par variant talismanSlots** au lieu de N combos × 10 gems × resolveStat.
   Gain massif sur le hot path.

6. **Mid-tree set pruning** — `req-4pc Sharp` avec 1 helmet Sharp : on prune
   sans descendre dans armor × gloves × boots. Énorme sur les recherches
   sets-restreintes.

7. **CP paresseux en SOLVE** — CP est ~20× plus cher qu'un cheap rating. Calculé
   seulement pour le top-N final (~1000 vs des millions). En **SOLVE CP** (CP =
   sort key, calculé par combo), deux mitigations : (a) **évaluateur CP préparé**
   (`makeCpEvaluator`) — bonus constants capturés une fois, plus d'allocation
   `CpArgs` ni de re-dérivation par combo (bit-identique) ; (b) **cheap ratings
   différés** au finalize (top-N) quand aucun filtre de rating hors Score n'est
   posé (un band Score ne compte pas — il dérive des `FinalStats`) — le
   heap trie par CP, donc les 8 produits ratings ne servent qu'à l'affichage.

8. **Cancel responsive via MessageChannel** — `solveChunk` est async, yield à chaque
   tick (~4096 unités de travail : feuilles talisman **+ nœuds boots**, pour que les
   sous-arbres armor massivement élagués — qui n'atteignent jamais la feuille —
   drainent quand même la file de messages) via un `MessageChannel.postMessage`
   round-trip (<1ms vs 4ms pour `setTimeout(0)` throttlé dans les workers). Cancel
   mid-solve se propage en ≤ tickEvery × t_combo ≈ 20-50ms.

9. **`FilterSpec[]` compilé** — `Object.keys` + `for...in` remplacés par un
   tableau plat itéré par index. Mineur mais cumulé sur des millions de combos.

10. **Set bonuses hoistés** — `computeSetBonuses` (rebuild de Map + lookups) est calculé
    1× par nœud boots, sur les quatre armures, et résolu en `BucketAdds` (`setBonusBucketAdds`),
    pas recalculé par accessoire ni par talisman. Bit-identique (seules les armures portent un
    `armorSetId`, même ordre de pièces).

11. **Min-heap top-K** — `O(N log K)` au lieu de `O(N log N)` si on triait
    l'ensemble. K=1000 → log K ≈ 10.

12. **`init` send-once** — `game` + inventaire (graphes constants, lourds) sont
    envoyés à chaque worker **une fois** (message `init`, cachés worker-side) au lieu
    d'être re-clonés à chaque fan-out. Re-broadcast seulement quand la ref change (re-capture).
    Le solve n'envoie plus que le payload allégé (`SolveRequestMsg` = `SolveRequest`
    moins game/inventory) + le précalcul des pools. Le worker re-fusionne les constantes
    cachées → `SolveRequest` complet, donc **le moteur est inchangé**. Indispensable au
    scaling worker-count (§7.2) : sans ça, N clones de `game` par solve domineraient.

13. **Alloc gem cap-aware mémoïsée par `preGemCrc`** — cf. § Gems : le slow path
    crit-cap / anti-overshoot ne réalloue plus par combo, il lit un cache keyed
    par `(talismanSlots, preGemCrc)` (une poignée de valeurs distinctes sur des
    millions de combos).

14. **Clé de heap en cache** — `TopKHeap` calcule `heapKey` une fois au push et
    stocke `{key, build}` ; chaque comparaison de sift lit un nombre au lieu de
    re-brancher sur le mode × log K.

---

## 8. Limites connues

(rien de bloquant aujourd'hui — voir [todo.md](todo.md) pour le backlog.)
- **Equip / Unequip vers le jeu** : absents — nécessitent une API jeu inexistante
  (le pipeline de capture est read-only pour l'instant).
- **Perf hot-path** : les set bonuses sont calculés par nœud boots (§7.10), les
  buckets sont typés et cumulés par profondeur (bit-identique, §7.4b), la fiche n'est
  composée qu'une fois par combo (CHC additif lu sur les buckets, § Gems), la
  partition weapon × helmet occupe tous les workers (§7.3), et la table de résultats est virtualisée
  (`@tanstack/react-virtual`). Le **nombre de combos** est attaqué côté pool :
  défaut Top% 60 + auto-prune CP-pondéré (phase 3b) + dominance prune (§3) +
  set-prune (§armor). Pas de branch-and-bound exact : rien à gagner, mesure en § phase 3b.
- **Worker init = W × game/inventory** : `game` + inventaire sont structured-clonés
  vers chaque worker **une seule fois** (message `init`, mis en cache worker-side ;
  re-broadcast seulement à une re-capture). Chaque solve n'envoie plus que le payload
  allégé (filtres + précalcul des pools), pas les gros graphes constants — ce qui rend
  le scaling à beaucoup de workers viable (sinon N clones de `game` par solve domineraient
  le fan-out). Reste la copie initiale W× : pour des inventaires énormes (>50 MB), l'étape
  suivante est SharedArrayBuffer (besoin COOP/COEP + flatten binaire des données).

---

## 9. Carte des fichiers

```
apps/renderer/src/
├── workers/
│   └── solver.worker.ts          ← thin adapter IPC ↔ engine
├── lib/
│   ├── settings.ts                ← registre des réglages (clé, défaut, bornes, libellé, aide) : Settings, App et les lecteurs hors React
│   ├── statRegistry.ts            ← vocabulaire unique des stats (noms moteur) : ROLL_NORMS, STAT_NORMS, STAT_TO_PRIORITY, LEGACY_STAT_KEY_RENAME
│   ├── composeBuild.ts            ← computeFinalStats(+FromPrefix) + aggregate(Gear/Prefix)Buckets (+ GemOverride) + BucketArray (buckets typés du solver)
│   ├── overcap.ts                 ← overcapOf + overcapText (caps CRC 102 / PEN 100 gaspillés, Heroes et Presets)
│   ├── deltaCp.ts                 ← deltaCpLabel : le « ΔCP … vs equipped (build at +10R6) » du build sélectionné
│   ├── buildDiff.ts               ← diffBuildVsLoadout : slots changés, lu par N slots change, Apply to snapshot, + Worklist ; changedSlotCount (même règle) pour Swaps
│   ├── heroPriority/
│   │   └── weights.ts              ← hasPriority + effectivePriority + priorityOf : la priorité d'un héros, une source (Optimizer, Presets, solveur)
│   ├── heroes/
│   │   ├── heroName.ts             ← nom affiché d'un héros + recherche (surnom, nom de base, id, « fusion »)
│   │   └── heroListOrder.ts        ← l'ordre unique des listes de héros (rang, CP si demandé, capture) : HeroPicker, Heroes
│   ├── gear/
│   │   └── overviewStats.ts        ← statistiques de Gear › Overview (qualité, répartition, classes, CLASSES)
│   ├── reco/
│   │   ├── fetchReco.ts            ← fetchRecoForHero (/api/reco)
│   │   ├── translateReco.ts        ← reco → patch de filtres (Load reco)
│   │   └── recoPriority.ts         ← recoPriorityOf : la priorité seule, posée par Solve sans poids
│   ├── presets/
│   │   ├── presetRows.ts           ← presets du jeu : pièces, porteurs (presetSignature), pièces absentes / partagées, classe, filtre / tri
│   │   ├── presetHolds.ts          ← rangs des presets → pièces tenues (solveur, « from preset ‹nom› »)
│   │   ├── evaluate.ts             ← evaluatePresetFor + bestKnownFor + presetLoss + heroBases + presetOvercap (onglet Presets)
│   │   ├── eeGems.ts               ← bestEeGemsFor : gemmes d'EE par héros, pièces du preset fixées
│   │   ├── presetWorklist.ts       ← presetWorklistFor : l'entrée Worklist d'un héros du preset
│   │   └── optimize.ts             ← presetOptimizePatch + presetOptimizeNote : « Optimize preset → » (effets requis, sous-stats prioritaires, sets au choix)
│   ├── teams/
│   │   ├── teams.ts                ← modèle des teams : membres ordonnés (1 à 4), filtres et build retenu par membre, memberExclusion, reservedGemPieces, reservedTalismanMains, teamTalismanBuffs, buildStaleness, teamWorklistPlan
│   │   ├── teamPassives.ts         ← passifs que les membres se donnent (transcendance, compétences, EE) : paliers, receveurs, ligne de la bannière
│   │   ├── teamContext.ts          ← teamContextOf + teamSolveScope : l'Optimizer en contexte de team (scope all, exclusion du membre, buffs de Talisman des autres membres)
│   │   ├── buildTeam.ts            ← runTeamBuild + teamBuildNotice + buildTeamBlockedReason : « Build team », chaque membre dans l'ordre
│   │   ├── teamSolver.ts           ← createTeamSolver : les solves d'un passage sur le SolverOrchestrator (règle de la team)
│   │   └── teamWorklist.ts         ← teamWorklistFor + upsertWorklistEntries + teamWorklistNotice : le « + Worklist » d'une team
│   ├── storage/
│   │   ├── keys.ts                 ← registre des clés gs.* (store, sauvegarde, fusion à l'import) : Export / Import de Backup
│   │   ├── savedBuilds.ts          ← bookmark de builds par héros (localStorage)
│   │   ├── presetHeroes.ts         ← référence + associés par preset (localStorage)
│   │   ├── presetPriority.ts       ← rangs des presets (localStorage)
│   │   ├── rankDefaults.ts         ← rangs par défaut des presets, posés par App à chaque import
│   │   ├── localPresets.ts         ← presets locaux (localStorage)
│   │   ├── heroFilters.ts          ← filtres gardés par héros (localStorage, écrits à chaque changement)
│   │   ├── teams.ts                ← les teams (gs.teams, localStorage)
│   │   └── filterPresets.ts        ← filter sets par héros (localStorage)
│   └── solver/
│       ├── types.ts                ← SolveRequest / SolveBuild / WorkerOutput / SolveFilters
│       ├── builderFilters.ts       ← SolverFilters + reducer de l'Optimizer + INITIAL_FILTERS + filterDefaults + buildSolveFilters
│       ├── reforge.ts              ← REFORGE_MODES (libellés, infobulles) + migration useReforged → reforgeMode
│       ├── reroll.ts               ← potentiel Transistone (rerollPotential)
│       ├── orchestrator.ts         ← pool de Web Workers, fan-out/fan-in, top-N merge
│       ├── solveArgs.ts            ← solveArgsOf + estimateArgsOf : la requête d'un héros (Optimizer et Build team)
│       ├── emptyReason.ts          ← deadSlotsReason + emptySolveReason : pourquoi un solve revient sans build
│       ├── engine.ts               ← prepareContext + solveChunk + finalizeBuilds + TopKHeap + keepTopUnion + pruneDominatedForCp + simulateReforges
│       ├── gems.ts                 ← buildGemPool + scoreGemPool + allocateGems + allocateGemsByCp
│       ├── ratings.ts              ← computeCheapRatings + computeScore
│       └── cp.ts                   ← calcBattlePower (reverse-engineered)
├── design/
│   ├── Shell.tsx                   ← en-tête : onglets, pastille de capture, bouton d'action, Reload, badge de mise à jour, Settings
│   ├── GearCard.tsx                ← la carte de pièce unique (Gear, Heroes, Presets, résultats de l'Optimizer, compacte ou non)
│   ├── HeroPicker.tsx              ← le sélecteur de héros unique, simple (Optimizer, Reference, + Add hero de Teams, héros déjà présents grisés) ou multiple (Don't take from…, Associated)
│   └── settings/                   ← SettingsModal + les six panneaux (SteamSetupPane, DataPane + UpdateCard, SolverPane, DisplayPane, BackupPane, AdvancedPane + LogsPane)
└── screens/
    ├── BuildsScreen.tsx            ← onglet Heroes : roster équipé/composé, rang, notes, computeAdvice, Optimize →
    ├── FirstCapture.tsx            ← état vide de première installation (Heroes et Gear)
    ├── builder/                    ← onglet Optimizer
    │   ├── BuilderScreen.tsx       ← useReducer(SolverFilters) + mise en page + changement de héros + builds/presets/reco + build sélectionné
    │   ├── useSolverSession.ts     ← orchestrator wiring : solve/cancel, estimation pré-solve, progression, résultats
    │   ├── BuilderToolbar.tsx      ← ligne 1 (héros, Score | CP, Solve / Cancel, Filter, les sept popovers de filtres à droite, sur une ligne) + ligne 2 (Options, Reforge, bascules, Empty slots, Target, Context, reset filters)
    │   ├── PriorityBanner.tsx      ← bandeau « No priority set » / « Priority from outerpedia reco »
    │   ├── SubstatPriorityPanel.tsx · SetsPanel.tsx · UniqueGearPanel.tsx (uniqueGear.ts) · PassivesPanel.tsx
    │   ├── StatFiltersPanel.tsx · RatingFiltersPanel.tsx · OptionsPanel.tsx   ← les popovers de filtres
    │   ├── ResultsTable.tsx        ← table virtualisée, tri, heatmap, menu des colonnes, hauteur, menu de seuil, d'épingle et Use for team
    │   ├── ComparePanel.tsx        ← panneau Compare : build épinglé vs sélectionné ou loadout (lib/solver/compareBuilds.ts)
    │   ├── StatsPanel.tsx · BuildEffectsPanel.tsx · SubValuePanel.tsx · DmgPer1PctPanel.tsx · RightSidebar.tsx   ← colonne de droite (repli : sidePanels.ts)
    │   ├── EquipBuildButton.tsx    ← Apply to snapshot (confirmation, raison grisée)
    │   ├── BottomGearBand.tsx · FilterFooter.tsx   ← cartes du build sélectionné, pied fixe
    │   ├── PieceDeltaTooltip.tsx   ← « pourquoi cette pièce ? » au survol d'une carte (lib/solver/pieceDelta.ts)
    │   └── catalogs.ts · statColumns.ts ← catalogues tirés de l'inventaire, tables stats/ratings
    ├── presets/PresetsScreen.tsx   ← onglet Presets : cartes par preset (ordre du jeu, filtre / tri par classe ou rang), grille du jeu, référence, associés, gemmes d'EE, perte, overcap, presets locaux, + Worklist, Optimize → / Optimize preset →
    ├── teams/TeamsScreen.tsx       ← onglet Teams : une carte par team, membres ordonnés (⠿, ▲ / ▼), build retenu (tuiles, CP, Stale), Optimize →, + Add hero, + Worklist, Build team / Cancel
    ├── teams/useTeamBuild.ts       ← le passage « Build team » tenu par App (un à la fois, raisons des membres sans build, toast)
    ├── WorklistScreen.tsx          ← onglet Worklist : cartes par héros, réservations, Apply to snapshot / Apply all, Remove
    ├── gear/                       ← onglet Gear (ex-onglets Inventory et Home) : GearScreen.tsx (sous-onglets Overview / Pieces / Scrap), OverviewView.tsx + overview/
    └── inventory/                  ← la grille de Gear › Pieces et › Scrap : InventoryScreen, FilterModal, ScrapCard, ItemDetail, VirtualGearGrid
```

Bonus :
- `data/stat-locks.json` : snapshots stat-régression pour valider la compose
  formula (cf. [reference.md § 3.2](reference.md#32-locks-de-régression-datastat-locksjson)).

---

## 10. Comment tester end-to-end

1. Lancer l'app (`npm run dev`).
2. Onglet Optimizer → choisir un héros équipé.
3. Cliquer **SOLVE** sans aucun filtre/priority → la table doit se remplir, P/S incrémentent.
4. Cliquer une ligne → bottom band affiche les 8 pièces.
5. Mettre CHC min = 90 (popover Stat filters) puis re-SOLVE → tous les builds retournés satisfont la borne.
6. Activer `Sharp 4pc required` → helmet/armor/gloves/boots des builds sont tous Sharp.
7. **Comparaison régression** : SOLVE avec priority vide + Top 100% + Keep current + **Reforge Off**
   (le défaut +10R6 projette à +10 → ne matcherait pas la card) → le top-1 doit avoir les mêmes
   `FinalStats` que la card du même héros dans l'onglet Heroes (à la réallocation gems près, qui en
   mode priority vide est fallback sur les gems actuels donc ✓ équivalence stricte attendue).
8. SOLVE CP → top-1 doit avoir le plus gros CP affiché. Comparer à un solve brute-force séparé sur petite slice.
