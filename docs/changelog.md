# Changelog — livraisons gear-solver

> **Journal de ce qui a été livré** (le « suivi »). Les tâches **ouvertes** vivent dans
> [todo.md](todo.md) ; le détail commit-par-commit est dans l'historique git, et les jalons
> dans [roadmap.md](roadmap.md).

---

## Items de backlog clôturés (index)

### 🧮 Dégâts tirés d'une seconde stat : au taux de dégâts, EE comprise (sevih, 20/12) (2026-12-20)

- ✅ **La formule.** Un buff « dégâts selon une stat » ajoute min(stat × ratio, 1000) ‰ au taux de dégâts, à côté de
  DMG Boost ; l'app l'ajoutait à l'ATK, sans plafond. 500 d'EFF × 1,2 valent donc +60 %, pas 600 d'ATK. La CHC compte
  en ‰ (Regina). Dmg, DmgS, Mcd, McdS, DmgH, le remplissage de gemmes et « Damage / +1% » la lisent.
- ✅ **L'EE.** Lecture de `eeDmgSec` (Tamamo-no-Mae, Laine, Veronica…) : compté quand l'EE est portée et à son niveau,
  pas avec l'EE dans « Empty slots » (`dmgRatesOf`, `lib/dmgRate.ts`).
- ✅ **`kitDmgSec`**, lu à la place de `dmgSec` quand il est là : une entrée par buff (plafond chacun), `minStars`, `skills` (meilleure compétence, et part de la
  rotation avec `rotation.factors`, sinon par lancers).
- Tests : `dmgRate` (nouveau, valeurs posées à la main).

### 👥 Teams : équipes du jeu et lineups sauvegardés, en lecture seule (sevih, 20/12) (2026-12-20)

- ✅ Sous les modes de l'onglet Teams : les 8 équipes de l'écran de préparation (`DeckList`, `Inventory.gameTeams`) avec
  nom, CP et héros à leur position (0 droite, 1 haut, 2 bas, 3 gauche), et les lineups sauvegardés par contenu et boss
  (`parseLineups`, core) : dégâts, date, ordre de chaîne, pièces portées, celles parties de l'inventaire ou portées par
  un autre héros. « Import » en fait une équipe de Gear Solver (deux pour un World Boss), rangée sous son boss, les
  pièces sauvegardées comme builds (`TeamBuild.fromLineup`). Rien n'est écrit dans le jeu.
- ✅ **Plugin 0.7.0** : `/user/deckUpdate` journalisé avec sa requête (réponse vide) et replié sur `DeckList` par `Num` ;
  les quatre réponses de lineups gardées dans `lineups_*.json`, seulement quand elles portent leur liste (hors saison, le
  World Boss ne la renvoie pas). Les équipes d'autres joueurs restent dans `_unknown/`.
- Les fichiers de lineups sont relus seuls (`useLineups`), sans réimporter le compte.
- Nom des boss : `team-bosses.json › lineups` (datagen, facultatif) ; sans lui, « Boss 9 ».
- Certaines sauvegardes du jeu n'ont qu'une partie des pièces (Singularity : 1 à 10 par héros) : la ligne le dit.
- ✅ R-242 : un lineup sauvegardé en partie le dit aussi une fois importé (« 3 slots missing » sur le membre, la ligne
  compacte et l'entrée Worklist, étiquetée « Saved lineup »).
- ✅ Pursuit Operation est un mode de Teams (sevih, 14:16), dès que `team-bosses.json` le porte ; avant, ses lineups vont
  dans Unsorted.
- Pas encore vu en vrai : lineups World Boss et Guild Raid (formes lues dans le client), `/user/deckUpdate` en jeu.

### 💎 Optimizer : les gemmes de la règle du héros (sevih, 20/12) (2026-12-20)

- ✅ Les gemmes suivaient la seule priorité : un Min de HP, qui fait poser des gemmes de HP, montrait plus d'EHP que le
  solve sans lui (Aisla +4,9 %). Les meilleurs builds de la colonne de la règle (20 par processus) voient maintenant leurs
  gemmes échangées une à une tant que la colonne monte, dans les filtres (`columnGems.ts`, `withGemsForColumn`). Les
  lignes au Score gardent les leurs : les mêmes pièces peuvent donc apparaître deux fois (`SolveBuild.gemsFor`), et la
  ligne le dit dans son coin (« gems: Ehp », R-241). Réévaluée, une ligne dont ces gemmes ne gagnent plus rien se
  confond avec celle de la priorité et ne sort qu'une fois (R-240).
- Pas de gemme DMG RED hors priorité : l'EHP la compte sur des coups normaux, où elle pèse le plus (Anarky passait de
  190 000 à 500 000 avec neuf).
- Tests : `columnGems` (nouveau).

### 🔎 Optimizer : de meilleurs builds manqués, Re-optimize presets, infobulles (sevih, 20/12) (2026-12-20)

- ✅ **Les meilleurs de chaque colonne sont gardés.** Le solveur ne rendait que les 1000 meilleurs Scores : trier sur
  Dmg réordonnait ceux-là, et poser un Min d'ATK « trouvait mieux ». Un SOLVE (Score) rend aussi les 100 meilleurs de
  HpS, Ehp, EhpS, Dmg et DmgS (`RATING_COLUMNS`, `mergeResults`). « Build team » et « Re-optimize presets » choisissent
  parmi eux.
- ✅ **Seconde recherche.** Quand le budget laisse des pièces de côté, le solve recommence avec les pièces classées sur
  la règle du membre, du preset, sinon de la classe (`columnRef`, `SolveArgs.column`, `startSecond`), autour du meilleur
  build trouvé, et réunit les deux. Environ une recherche de plus ; aucune pour la règle Score.
- ✅ **Re-optimize presets : minimums.** Un minimum que le preset n'atteint pas descend à sa valeur du jour
  (`lowerMins` ; pas pour un preset dont une pièce a disparu), sinon la passe refusait des tenues meilleures que lui.
  Sans mieux dans les minimums, la fenêtre montre la meilleure tenue sans eux et ce qu'on perd (`withoutMins`,
  `missed`), jamais recommandée. Le CHC ≥ 100 % gardé par la passe reste.
- ✅ **Re-optimize presets : Chaos porté seul**, comme la fenêtre compare : le solve comptait des pièces que le héros
  ne porte pas. Une pièce portée que la Worklist réserve à un autre héros reste dehors, comme une pièce normale (R-235).
- ✅ **Re-optimize presets : gemmes seules.** Sans pièce à changer mais avec de meilleures gemmes, Apply était bloqué
  (« Nothing changes »). Il envoie les seules gemmes dans la Worklist (`ReoptimizeLine.gems`, `gemsOnly`), avec le moins
  d'échanges (`alignToSockets`).
- ✅ **Infobulles** (HoverCard, HoverHint, RichTooltip) : sous l'ancre quand la place manque au-dessus, entières dans
  la fenêtre (`popoverPlace.ts`). Le (?) du bandeau d'équipe était rogné en haut.
- Tests : `ratingColumns`, `secondSearch` (contre l'exhaustif), `reoptimizeMins`, `popoverPlace` (nouveaux).

### 🐞 Talisman d'un résultat sans EE, « Wipe captured data » (2026-12-18)

- ✅ **Carte d'équipe** : le talisman d'un résultat sans EE (pas d'EE, ou EE dans « Empty slots ») s'affiche dans sa
  case, plus dans celle de l'EE. Le moteur rend alors 7 uids, talisman en dernier : `engineSlotUids` / `buildSlotUid`
  (`lib/solver/buildSlots.ts`) remettent tout résultat sur les 8 cases.
- ✅ **« Save as local preset »** garde le talisman d'un tel résultat. Les presets locaux déjà enregistrés depuis un
  résultat sans EE restent sans talisman : les réenregistrer (R-229).
- ✅ **« Wipe captured data »** ne retire que les fichiers de l'app et du plugin (`capture-wipe.ts`) et laisse ceux
  d'autres outils (`.stfolder`, `.stignore` de Syncthing).
- Tests : `buildSlots` et `capture-wipe` (nouveaux), `localPresets`, `api-handler`.

### 🔄 Settings › Backup : synchro des réglages entre PC (sevih, 18/12) (2026-12-18)

- ✅ **Un fichier par PC dans un dossier choisi.** Pas de dossier par défaut (R-223) : chemin complet, `~` accepté,
  tout autre chemin refusé avec la raison et le dossier utilisé toujours affiché (R-221, `resolveSyncFolder`).
  Toutes les 30 s, ce PC écrit sa sauvegarde (`buildBackup`, qui porte maintenant `keys`, les clés que l'app
  connaît, et `installId`) en `settings-<PC>.json` si elle a changé. Le desktop liste, lit et écrit le dossier
  (`settings-sync.ts`, `POST /api/settings-sync/list|read|write`, nom du PC = nom d'hôte), sans les copies de
  conflit de Syncthing (R-222).
- ✅ **Activation : référence ou attente.** « Turn on — this PC is the reference » écrit tout de suite ; « Turn on —
  wait for another PC » (`gs.sync` `waiting`) n'écrit rien tant que les réglages d'un autre PC ne sont pas arrivés et
  choisis (Import ou « Keep this PC's »). Un PC sans fichier à lui n'écrit rien non plus tant qu'une offre attend
  (sevih, 12:08 : « le portable doit prendre les réglages du fixe d'abord »).
- ✅ **Offre sans « newer » (R-219).** Le fichier d'un autre PC exporté après le dernier pris ou écarté
  (`gs.sync.seen`) est proposé si ses réglages diffèrent, comparés après les règles d'import des deux côtés (R-225 :
  une entrée vide de presetHeroes n'est plus une différence) et sur les seules clés connues des deux apps (R-220).
  Le bandeau dit ce que l'import change, par libellé (`syncChangesOf` : +ajoutés −disparus ~changés). Un fichier
  sans rien de fait par le joueur (installation neuve) n'est jamais proposé à un PC qui en a.
- ✅ **Import qui remplace, réversible.** `replaceFromBackup` (clés connues des deux) après une copie de ce PC en
  `settings-<PC>.previous-<heure>.json`, les cinq dernières gardées, chacune avec « Restore » (qui garde à son tour
  une copie) (R-224). Le nombre de workers reste propre au PC. Un autre poste qui écrit le même nom de fichier est
  signalé (`installId`, R-222).
- Tests : `settingsSync` (renderer, 9 : référence, offre et ce qu'elle change, restauration, Not now, installation
  neuve, version plus ancienne, attente, la soirée du 18/12 avec le portable activé en premier, même nom de PC),
  `settings-sync` (desktop, 4), `keys` (trois clés d'état).
- Revue R-226 : un PC en attente dont l'autre fichier, lu, porte les mêmes réglages ou rien de fait par le joueur
  sort de l'attente et écrit le sien (sinon il attendait pour toujours). R-227 : « Restore » ne publie le fichier
  de ce PC que synchro active et hors attente (la copie d'avant reste écrite).

### 💬 Optimizer : une ligne au-dessus des résultats, le détail dans le (?) (sevih, 18/12) (2026-12-18)

- ✅ **Une ligne, une règle.** « Optimizing ‹héros› — your filters », « Optimizing preset #18 Tank Hp (rank 21) —
  same rules applied » ou « — your last filters », « Team ‹nom› · member 2 of 4: ‹héros› — team rules ». Le
  détail (effets requis, sous-stats et leur source, sets, notes, pièces des presets mieux classés, portée, mains
  et buffs de Talisman de l'équipe) passe dans un (?) au survol ou au focus (`RuleHelp`,
  `lib/optimizerHeadline.ts`). La note de preset devient structurée (`RuleNote` : règle et détails,
  `presetOptimizeNote`, `PRESET_KEPT_NOTE`) ; elle quitte la Library, qui ne garde que le résultat de Load reco.
  Re-optimize presets a le même (?) après la règle de chaque étape.
- Tests : `optimizerHeadline` (nouveau), `presetOptimize` (note structurée), `teamSession` (détail lu dans le
  (?)), `sidePanels` (R-154 : la ligne au-dessus des résultats, Load reco seul dans la Library).

### 🩸 Optimizer : colonnes « @50% » à la place de « Simulate 50% HP » (choix A de sevih, 18/12) (2026-12-18)

- ✅ **Le Score et le tri sur les stats normales.** Le réglage Settings › Solver « Simulate 50% HP » disparaît
  partout (Optimizer, Teams, Re-optimize presets, ligne au-dessus des résultats, colonne Current) ; sa clé
  `gs.solver.simulateHalfHp` est ôtée au démarrage (`RETIRED_KEYS` / `dropRetiredKeys`), une sauvegarde qui la
  porte importe le reste. La fiche de la boucle, les bornes, le Score, les filtres et le CP ne comptent jamais
  Revenge, Patience ni Swiftness, comme la fiche du jeu.
- ✅ **Colonnes ATK @50% / DEF @50% / SPD @50%.** Le moteur garde pour chaque build admis au tas les stats que
  son set à PV perdus change à 50 % de PV (`SolveBuild.halfHp`, `halfHpOf`) ; la table les montre à côté de
  leur stat, seulement quand un résultat en porte (« — » sur les autres lignes), triables. L'infobulle
  « combat » d'un set montre toujours la valeur à 50 % de PV.
- Tests : `lostHpSets` (solve réécrit : fiches ordinaires, `halfHp`, Min SPD hors 50 %), `halfHpColumns`
  (nouveau), `keys` (clé retirée), réglages (cinq dans le volet Solver).
- Revue R-218 : commentaires restés sur le réglage retiré (App, SolverPane, settings, solveArgs,
  useSolverSession, composeBuild, setCombatEffects) réécrits ; `computeFinalStatsInTeam` perd son paramètre
  `lostHpFraction`, que plus rien ne passait (les tests recomposent la fiche à 50 % par `lostHpBucketAdds`, le chemin
  de `halfHpOf`).

### 🔁 Optimizer : résultats réévalués quand le jeu bouge (2026-12-18)
- ✅ sevih (11:20) : « b. ». Les lignes affichées gardaient stats, Score et CP du solve (seules pièces et `upg` étaient
  relues). Quand l'inventaire change (suivi Steam), chaque ligne est réévaluée par le moteur (`reevaluateBuilds` :
  même précalcul que le solve, pièces des lignes épinglées, une recherche par ligne), retriée ; une ligne qui a perdu
  une pièce part. Bandeau « Gear changed in game… » + « Solve again for new candidates ». Pas de solve automatique.

### 🛰️ Capture : plugin 0.6.0, le compte suivi en direct (2026-12-18)
- ✅ sevih (10:38) : « oui pour le plugin ». Le journal du plugin prend les gestes de héros (niveau, limite, compétences,
  transcendance, affinité, pièces transformées), `/gift/enchant` avec sa requête (le niveau n'est que là), l'enchantement
  spécial, Singularity, le changement d'option Chaos, les prismes, les boîtes ouvertes, la vente de consommables et les
  presets écrits ou supprimés en jeu (requête seule). Journal vidé dès `/user/info`.
- Côté app : equip-events.ts replie objets et presets dans `user_item.json` (verrou du preset compris) ;
  account-events.ts (nouveau) replie héros, pièces de héros, ressources (`Asset_N`, listes, récompense RT_TOTAL) et
  niveaux de geas et de Personal Gift dans `user_character.json`, `user_asset.json`, `user_gift.json`. `user_asset` est
  surveillé : l'or suit le jeu. L'ordre des presets n'a pas d'`OnApply` côté client : il attend le lobby.
- Achats en boutique (`/shop/packageBuy`) : la réponse ne porte que l'identifiant du produit, rien à replier.
- Revue R-214 : le repli compte et réécrit sur le contenu final, pas sur chaque valeur intermédiaire du journal (rejeu
  du journal du fixe du 17/12 : 0 changement). R-215 : `/gift/restore` journalisé ; il vide les geas, les `enchant`
  d'avant ne comptent plus, sa récompense RT_TOTAL est repliée.

### 🎯 Heroes › Progress : cibles sous le max (2026-12-18)
- ✅ sevih (10:42) : « ok pour les intermédiaires ». Dans le détail du héros, la case « Aim for max » devient une liste
  « Max / valeur / Not counted » sur chaque axe sauf le Personal Gift (réglé par arbre et par nœud).
- Crans : niveau 50 à 100 par 10, puis 105, 110, 115 ; une valeur pour les 4 skills (2 à 4) ; Core Fusion 1 à 4 ;
  affinité 10 à 90 ; transcendance aux crans du jeu (`TransStar`, affichés en étoiles) ; EE +1 à +9. Seuls les crans
  au-dessus du niveau tenu sont proposés.
- `gs.heroes.goals` : champ `targets` (par axe) à côté de `axes` ; un axe n'est jamais à la fois exclu et visé. L'axe
  porte `aim` (cible brute) et `max` (le max affiché, « +0 → +5 / +10 ») ; coûts, marques et « to raise » vont jusqu'à
  la cible (XP et affinité jusqu'au palier visé, percées dont le niveau de départ est sous la cible).
- Tests : `heroGoals.test.ts`, `heroCosts.test.ts`, `heroesScreen.test.ts`.

### 🎁 Heroes › Progress : axe Personal Gift (2026-12-18)
- ✅ sevih (10:33) : le maximum par défaut = les 3 arbres à fond (75 niveaux, 900 tokens, 4,5 M d'or) ; « on doit
  pouvoir dire quelque part j'exclus tel arbre ou tel node ».
- Table `hero-growth.json › personalGift` de datagen (outerpedia d89e84f3, facultative dans le contrat :
  `HeroGrowthTable.personalGift`, `PersonalGiftNodeCost`) ; niveaux du héros lus dans `/gift/info`
  (`Character.personalGift`). Sans la table, pas d'axe.
- `lib/heroes/personalGift.ts › giftNodes` : niveau et cible de chaque nœud. Un secondaire ne dépasse pas son
  principal (`limitedBy`) ; principal exclu, il vise le niveau actuel du principal. Coût = niveaux franchis
  (`personalAsset` à 0 aujourd'hui, non compté).
- Détail du héros : sous l'axe, les trois arbres (Offense, Defense, Support, noms du guide d'outerpedia), une case par
  arbre, un bouton par nœud. Picto de la planche B entre l'affinité et l'EE.
- Tests : `personalGift.test.ts` (7), `heroesScreen.test.ts` (+1).

### 🎯 Heroes › Progress : marques fixes sous chaque héros, planche B (2026-12-18)
- ✅ sevih (10:41) : « le B ». Sous chaque portrait, un picto par axe, toujours à la même place : niveau, skills (ou Core
  Fusion), affinité (cœur), EE (les deux d'un héros fusionné en un seul picto, le plus loin du max l'emporte),
  transcendance. Le Personal Gift prendra sa place après l'affinité avec son axe.
- États (`axisMarks`, `heroCosts.ts`) : vert plein = le stock le monte au max maintenant (héros d'avant servis
  d'abord) ; pointillé jaune = presque, chaque ligne du coût couverte à 80 % au moins (`NEAR`) ; vert éteint = au max ;
  gris = stock court, ou stock/coût inconnu ; barré = axe exclu dans le détail.
- Remplace les icônes d'objets « payable » de la veille. Tests : `axisMarks.test.ts` (3), `heroesScreen.test.ts`.

### 🎯 Heroes › Progress : exclure un axe du max, héros par héros (2026-12-18)
- ✅ sevih (10:33) : « il faut prévoir un endroit pour dire que tel ou tel EE je ne veux pas le max » ; (10:37) « autant
  mettre des réglages pour tout ».
- Dans le détail du héros, une case « Aim for max » sur chaque axe pas encore au max : décochée, l'axe reste affiché
  (grisé, « Not counted: no icon, no cost. ») mais sort de `left` : ni payé, ni marqué, ni compté dans « to raise ».
- Réglage `gs.heroes.goals` (`lib/storage/heroGoals.ts`), par `charId` de base comme les héros suivis, dans la
  sauvegarde (forme `map`). Il porte déjà la liste des arbres et nœuds de Personal Gift exclus, lue quand l'axe
  arrivera (table de coûts demandée à datagen).
- Tests : `heroGoals.test.ts` (5), `heroProgress.test.ts`, `heroCosts.test.ts`, `heroesScreen.test.ts` (+1 chacun),
  fixture de `transfer.test.ts`.

### 🎁 Heroes › Progress : XP et affinité payées au plus juste (2026-12-18)
- ✅ sevih (09:55) : « minimiser la perte d'affinity exemple si 10 cadeau max sont "trop" on test avec 9 + N max-1 […]
  histoire de utiliser le strict necessaire et de ne rien perdre ».
- `takePoints` prenait les plus gros d'abord puis un petit objet entier pour le reste : 1 500 × 3 pour 4 200. Il prend
  maintenant la plus petite somme qui couvre le besoin (`lib/heroes/leastOver.ts`) : sommes atteignables marquées
  dans un bitset, une sorte d'objet à la fois, en unités du PGCD des valeurs (50 dans le jeu), jamais au-delà de
  besoin + la plus grosse valeur ; quantités bornées par lots 1, 2, 4… ; relecture des plus grosses aux plus petites,
  chacune en prenant autant que la somme le permet (à coût égal, les gros partent, les petits restent).
- Mêmes règles qu'avant : cadeaux réservés au héros d'abord (R-195), bonus du préféré, coffres au choix en jokers,
  stock servi dans l'ordre de la liste. Un coffre au choix qui offre deux des objets compte pour chacun : ce qu'il ne
  peut pas donner est recherché sur le stock restant. L'XP passe par la même fonction, même traitement.
- Capture du 17/12 : chaque héros seul face au stock entier, gaspillage 9 356 → 1 356 points d'XP (79 héros payés) et
  100 → 50 d'affinité (38) ; servi dans l'ordre de la liste, le stock s'épuise avant la fin, XP 2 210 → 260, affinité
  inchangée. 19 ms pour les 126 héros.
- Tests : `leastOver.test.ts` (6, dont 400 tirages comparés à la recherche exhaustive), `heroCosts.test.ts` (+2).

### 💎 Optimizer : le placement des gemmes au moindre coût, emplacements vides compris (2026-12-17)
- ✅ R-207 : quand le résultat laissait des emplacements vides, une nouvelle gemme pouvait aller au talisman et en faire
  retirer une autre alors que l'EE avait de la place (20 000 gold au lieu de 2 000 sur le cas de la revue).
- `placeGems` essaie tous les partages et garde le moins cher en or, les gemmes crit toujours regroupées sur le talisman.
- 0 écart avec le meilleur partage sur 6 000 tirages quand une copie des gemmes est en stock. Sans aucune copie libre et
  avec des vides, il reste 196 écarts sur 3 000 : le solveur ne connaît pas les gemmes libres. Sur la capture du 17/12,
  chaque sorte de gemme a au moins une copie libre.

### 🏅 Heroes › Progress : une icône quand le stock suffit (2026-12-17)
- ✅ sevih (19:10) : « Peut etre poser des icones sur les heros quand ont peut max une categorie. »
- Sous chaque portrait, une icône par catégorie que le stock peut monter au maximum : niveau, skills ou Core Fusion,
  affinité, EE (`payableAxes`, `lib/heroes/heroCosts.ts`). Le détail du héros dit « enough in stock » à côté.
- Le stock est celui du reste de l'écran, servi dans l'ordre de la liste. Pris seul, sans ce partage, chaque catégorie de
  chaque héros serait payable sur la capture du 17/12 : les icônes ne diraient rien.
- Jamais pour la transcendance à payer en pièces de héros, dont le stock n'est pas lu.

### 🌀 Optimizer : le panneau Chaos montre le meilleur rang disponible (2026-12-17)
- ✅ sevih (19:02) : « pour le filtre chaos dans l'optimiser. actuellement il affiche le max posseder. ce serait mieux
  qu'il affiche le max disponible ».
- La lettre est le meilleur rang parmi les pièces que le calcul peut prendre : ni sur un héros à qui on ne prend pas, ni
  réservée, ni exclue. C'est la règle du solveur elle-même (`availableChaos`, `lib/chaos/chaosPick.ts`), lue par les deux.
- Une ligne ou un effet possédé mais pas disponible est grisé ; l'infobulle donne le meilleur rang possédé. Les numéros
  de place ne comptent plus que les lignes disponibles, comme le calcul le faisait déjà.

### 💎 Optimizer : les gemmes crit déjà sur l'EE passent aussi au talisman (2026-12-17)
- ✅ sevih (19:02), à la question de les déplacer malgré le coût : « ouai si possible ».
- `placeGems` met toutes les gemmes crit du résultat sur le talisman, puis l'EE pour le reste. À ce regroupement près, le
  moins de gemmes possible bouge, et celle qui doit quitter le talisman est la moins chère à retirer. Remplace la règle
  « une gemme déjà posée ne bouge pas » de l'entrée suivante.

### 💎 Optimizer : les gemmes crit vont d'abord sur le talisman (2026-12-17)
- ✅ sevih (18:52) : « pour les gems, essayer de rassembler les crit d'abord sur les talismans puis sur les EE ».
- `placeGems` (`lib/solver/gems.ts`), appliqué par `finalizeBuilds` une fois les résultats classés : mêmes gemmes, mêmes
  stats, même score, seul l'emplacement change. Les gemmes crit (taux et dégâts) à poser prennent les places libres du
  talisman, puis celles de l'EE ; les autres suivent.
- Une gemme voulue déjà posée sur l'une des deux pièces ne bouge pas, crit sur l'EE comprise : la déplacer coûte de l'or
  sans rien gagner. Mesuré sur la capture du 17/12 : tout regrouper demanderait 200 000 gold pour 4 héros sur 19.

### 🎛️ Optimizer : filtres et priorité propres à chaque preset (2026-12-17)
- ✅ sevih (18:00) : « si je prend perso X sur preset Y : j'optimise je met les filtre+prio / perso X dans team z […] le
  perso X (et donc le preset Y) perd ses reglages ». Un membre de team avait déjà les siens ; c'est le retour sur le
  preset qui effaçait tout : « Optimize preset → » reposait à chaque fois la priorité, les effets, les mains et les sets
  de la reco sur les filtres du héros, que tous ses presets partageaient.
- Chaque preset garde maintenant ses filtres et sa priorité, par héros de référence (`gs.solver.presetFilters`, dans la
  sauvegarde), écrits au premier changement ou solve. Rouvrir le preset les rend tels quels ; **Start over** repart de la
  tenue et de la reco. L'Optimizer ouvert sur le héros et les teams gardent les leurs.
- Re-optimize et la note du héros de référence lisent ces réglages quand le preset en a. Les filtres déjà stockés par
  héros ne bougent pas : un preset sans réglages en part, comme avant.
- R-200 : un simple solve garde aussi les effets et les sets exigés ce jour-là ; la fenêtre Re-optimize marque « Your
  filters » les presets résolus avec leurs réglages gardés, à l'étape et dans le bilan.
- Corrigé au passage : aller d'un membre de team au preset du même héros perdait le patch du preset.

### 🔗 Presets : « Re-optimize order » suit l'ordre des presets (2026-12-17)
- ✅ sevih (16:46) : « il faut un bouton pour dire que l'ordre des preset c'est l'ordre aussi pour les prio car la
  j'viens de me faire avoir ». Les rangs (`gs.presets.rank`) étaient copiés de l'ordre du jeu une seule fois, quand un
  preset apparaissait ; un déplacement fait ensuite en jeu ne les changeait plus.
- Interrupteur « Same order as the presets » dans le panneau (`gs.presets.rankFollowsOrder`, sauvegardé, allumé par
  défaut) : le rang est alors l'ordre du jeu, relu à chaque import (`effectivePresetRank`), et la liste ne se modifie
  plus. Tout ce qui lit le rang suit : la passe, « Optimize preset → », les rangs des héros.
- Éteint : les rangs stockés, jamais touchés entre-temps. Si leur ordre n'est pas celui des presets, le bouton passe en
  ambre (« ≠ preset order ») et le panneau le dit (`orderDiffers`). R-198 : un preset Master League au numéro d'un preset
  normal partage son rang ; chaque numéro ne compte qu'une fois, sinon le bouton restait ambre sans remède.

### 📈 Onglet Heroes : sous-onglets et progression des héros (2026-12-17)
- 🟡 sevih (13:32, 14:04) : suivre la progression des héros avec l'inventaire, sans rien saisir. Objectif : tout au max.
  Deux sous-onglets (`screens/heroes/HeroesScreen.tsx`) : **Progress** et **Stats and gear** (les cartes d'avant,
  `BuildsScreen`, inchangées). Progress : niveau, skills ou Core Fusion, affinité, transcendance, EE contre le maximum
  (`lib/heroes/heroProgress.ts`) ; héros des presets d'abord (référence de la carte, sinon propriétaire de l'EE du
  preset), puis les autres, les plus proches du max en tête.
- Settings › Heroes (`gs.heroes.tracked`, dans la sauvegarde) : héros suivis, un interrupteur par rareté d'origine, puis
  héros par héros ; tous suivis par défaut.
- `accountStock` (core) : quantités d'objets de `user_item` et gold de `user_asset`, lus à l'import
  (`LoadResult.stock`), pas encore affichés. Le suivi de capture n'observe pas `user_asset.json`.
- ✅ **Coûts et liste de farm.** Deux tables facultatives du contrat solver, `hero-growth.json` et `chests.json` (28
  fichiers), et le champ `gift` des héros. `lib/heroes/heroCosts.ts` chiffre chaque axe jusqu'au max (XP et affinité déjà
  gagnées déduites, limit breaks payés lus dans la capture), puis sert les héros dans l'ordre de la liste, presets
  d'abord : ce que l'un prend manque au suivant. `FarmPanel` : besoin, stock et manque, pour les presets ou pour tous.
- Coffres : contenu certain ouvert, coffre au choix gardé en joker, tirage jamais compté (aucun taux connu) mais cité ;
  son or garanti compte, part des coffres dite sous l'or (R-193). Cadeaux : les réservés au héros d'abord, personne
  d'autre ne peut les prendre (R-195), puis les préférés avec le bonus et l'universel, jamais un autre type. Un stock non
  lu s'affiche « ? » aussi dans le panneau du héros (R-194).
- Contrôlé sur la capture du fixe : mêmes totaux que l'étude faite avec les tables du site (or 1 057 515 000,
  XP 630 791 744, affinité 25 950 000, mémoires 27 150). Sans les tables, l'écran montre la progression seule.

### 🧹 Tests desktop : dossiers temporaires supprimés (2026-12-17)
- ✅ Les tests laissaient leurs dossiers `gs-*` dans `/tmp` (9,7 Go sur le portable). `apps/desktop/test/global-setup.ts` :
  une racine par passage, donnée à tous les tests par `TMPDIR` / `TEMP` / `TMP`, supprimée à la fin.

### 🪟 Fenêtre morte : console et « Reload » (2026-12-17)
- ✅ Le main n'écoutait pas la mort du renderer : fenêtre vide, aucun message, aucune trace.
  `apps/desktop/src/crash-watch.ts` : `render-process-gone` écrit la raison et le code de sortie dans la console (`dwarn`),
  puis propose « Reload » ou « Close » ; `child-process-gone` (GPU, réseau…) s'écrit seulement, Chromium relance ces
  processus. L'app installée ne garde pas cette console : seul le dialogue, qui donne la raison, s'y voit. Une fenêtre
  morte pendant le chargement passe par l'erreur de démarrage, sans « Reload ». Une sortie normale ne dit rien. Essai dans Electron sur un vrai manque de mémoire, réponse simulée : raison « crashed »
  (pas « oom »), la page rechargée répond. Tests : `crash-watch.test.ts`.

### 🧠 Solveur : mémoire bornée avec plusieurs Min (2026-12-17)
- ✅ sevih (13:22) : « j'ai lancer un calcul sur 3.2B permutation et l'affichage disparait ». `solveChunk` gardait sans
  limite une allocation de gemmes par combinaison de manques (`minsMemo`) et les apports de chaque allocation
  (`deltaAddsCache`, clé = l'objet). Les deux passent dans `lib/solver/servedGemMemo.ts` : vidés à la borne, un budget
  de 1 000 000 d'entrées partagé entre les workers (`gemMemoLimitOf`), 100 000 au plus par worker. Capture réelle, 5 Min,
  Top % 100 : un worker dépassait 1,5 Go à 13,5 M de permutations, il plafonne à 120 Mo (borne de 100 000). Electron,
  15 workers : l'ancien renderer meurt à 4,4 Go en moins d'une minute, le nouveau reste entre 2,3 et 2,8 Go pendant les
  90 s de l'essai. Builds identiques (1,86 M de permutations, 5 Min) ; coût de 0 à 20 % de temps selon la borne et les
  filtres. Tests : `servedGemMemo.test.ts`, `solveChunkFastPath.test.ts` (bornes 1, 7, défaut, infinie).

### 🏅 Rang des héros tiré des presets (2026-12-16)
- ✅ sevih (16:40) : « le rank des héros soit uniquement dû au rank des presets » ; 17:22 : « Référence seule »,
  et les héros sans preset non classés avec la règle « ≤ Lower » actuelle (« Oui, ça me va »). Le rang d'un héros
  est la place, parmi ces héros, de son meilleur preset classé dont il est la référence (celle que montre la carte :
  le héros choisi, sinon son seul porteur actuel de sa classe, `reoptimizeHeroOf`) ; les autres sont non classés
  (`lib/presets/heroRankFromPresets.ts`, `heroRanksOf`). App le calcule et le passe partout où `heroPriority` était
  lu (Optimizer « ≤ Lower », file de Re-optimize, Teams, tri de Heroes, ordre des sélecteurs de héros) ; les
  références des presets (`gs.presetHeroes`) montent de PresetsScreen dans App. `gs.priority.rank` reste stocké et
  dans la sauvegarde, plus lu. Heroes : plus d'Edit ranks, de champ ni de glisser (`RankInput.tsx` supprimé, ni le
  défilement au glisser de la liste ; celui de Presets reste), le rang s'affiche en lecture seule sous le portrait.
  Plus de rang par défaut au CP (`heroRankDefaults`, `heroRankOrder` retirés ; les presets gardent l'ordre du jeu).
  Tests : `heroRankFromPresets.test.ts`, `heroesRank.test.ts`, `rankDefaults.test.ts`, `dragAutoScroll.test.ts`.

### 🔓 Presets : plus de verrou (2026-12-16)
- ✅ sevih (17:23) : « le preset verouiller ne sert a rien enleve ça ». Le bouton Lock des cartes, l'état
  `presetLocked` d'App et ses lecteurs partent : `presetHolds` (plus de champ `locked`, sans preset ciblé rien n'est
  retenu), la file de Re-optimize, `reoptimizeHeroOf`, `reoptimizeEmptyReason`, `reoptimizeOrderRows` (le panneau
  liste tous les presets du jeu), `lockedPresetPieces`, les textes d'aide. `gs.presets.locked` reste connu du
  registre (une ancienne sauvegarde s'importe), plus lu. Le verrou des pièces lu du jeu (`IsLock`) ne bouge pas.
  Tests : `presetHolds.test.ts`, `reoptimize.test.ts`, `reoptimizeOrder.test.ts`, `localPresets.test.ts`.

### 🏷️ Fenêtre Re-optimize : icônes des stats (2026-12-16)
- ✅ sevih (16:35) : « ajouter les icônes des stats dans les tableaux de comparatif ». Chaque ligne de stat du tableau
  avant → après porte son icône (`StatIcon`, comme Compare) ; la règle et le CP gardent leur libellé seul. Tests :
  `reoptimize.test.ts`.

### 🔲 Fenêtre Re-optimize : grille 5 × 2 (2026-12-16)
- ✅ sevih (16:35) : « passer l'affichage des équipements sur le modèle 2 lignes plutôt que 4 ». Avant et après
  dans la grille du jeu en 5 × 2 (`GearGrid` par défaut : Weapon, EE, Reactor, Helmet, Armor / Accessory, Talisman,
  Module, Gloves, Boots) à la place du 3 · 3 · 2 · 2. Tests : `reoptimize.test.ts`.

### 📊 Fenêtre Re-optimize : PEN, CDMG RED, CP (2026-12-16)
- ✅ sevih (16:35) : « manque la stat de pen et de cdmg red et les CP ». Le tableau masquait les stats à 0 des deux
  côtés : il montre désormais toutes les stats, puis le CP juste sous la valeur de la règle. Le CP vient de
  l'évaluation de la tenue (`PresetEval.cp`, `calcBattlePower` sur ses stats, son EE et son Talisman) avec les
  termes constants du héros (étoiles, compétences, fusion : `HeroBase.cp`, lus comme `rankDefaults`). Tests :
  `presets.test.ts`, `reoptimize.test.ts`.

### 🖱️ Glisser-déposer : la liste défile aux bords (2026-12-16)
- ✅ sevih (16:35) : « drag & drop ne fait pas défiler la liste quand on essaye de déplacer un hero plus haut ou plus
  bas que ce que la fenêtre du GS affiche ». Un glisser natif ne fait défiler que la fenêtre, jamais une `div` qui
  défile : la liste de Heroes (et l'onglet Presets, pour Re-optimize order) fait défiler son contenu quand le
  pointeur est à moins de 64 px de son bord haut ou bas, plus vite près du bord (`lib/ui/dragAutoScroll.ts`).
  Tests : `dragAutoScroll.test.ts`.

### 🪜 Re-optimize presets pas à pas (2026-12-16)
- ✅ sevih (16:01) : « oui ça me va, il peut coder. Pour la présentation on fait la version des équipements en 4
  lignes (3 3 2 2) et les stats en dessous » ; maquette relue (16:06) : « rajouter le portrait du personnage de
  référence en haut à droite », « les 2 lignes 2 d'équipement centrer ». La passe ne résout plus tout d'un bloc
  avec un aperçu à cocher : `runPresetsReoptimize` attend la réponse du joueur sur chaque preset (`decide` :
  apply, skip, stop). Apply met la tenue dans la Worklist aussitôt (`reoptimizeEntry`) et retient ses pièces ;
  Skip garde le preset et retient ce qu'il en reste ; puis le preset suivant est résolu. Plus d'adoption
  automatique d'un preset qui a perdu une pièce (R-144) : la fenêtre le dit (« Lost its Weapon to … », pièce en
  rouge) et recommande Apply. Un second preset d'un héros déjà appliqué n'a que Skip (R-145). Retirés :
  `judge`, `previewPlan`, `reoptimizeWorklist`, l'aperçu à cases. Fenêtre `ReoptimizeWindow` : portrait de la
  référence en haut à droite, avant / après en `GearGrid` narrow (3 · 3 · 2 · 2, rangées de 2 centrées), pièces
  changées marquées, stats dessous (valeur de la règle d'abord), bouton recommandé en accent, résumé final
  (Applied, Already worn, Skipped, No outfit, Not reached). Plancher de CHC, ordre, règles, verrous et jets réels
  inchangés. Tests : `reoptimize.test.ts` (pas à pas, Stop, fenêtre).
- ✅ **Revue.** R-161 : Apply faisait l'entrée de Worklist sur l'inventaire du début de la passe ; une capture
  arrivée pendant l'attente (une pièce ôtée en jeu) n'y était pas. L'entrée se fait sur l'inventaire courant ; la
  fenêtre lit les presets et l'évaluation de la passe (`ReoptimizeState.rows` / `ctx`), ceux qu'elle a pesés.
  R-162 : infobulle du bouton à jour. Suggestion : le second preset d'un héros déjà appliqué n'est plus résolu
  (« Already in the Worklist for … »). Tests : `reoptimize.test.ts` (+1).
- ✅ **Revue.** R-163 : un héros appliqué sans rien mettre en file (tenue déjà portée) faisait dire à son second
  preset « is already in the Worklist » et au résumé « already queued ». Skip seul reste ; le texte dit alors
  « ‹héros› already wears the outfit applied for ‹preset› » (bannière, bouton, résumé). Tests : +1.
- ✅ **Revue** (note non bloquante) : le hook n'était pas couvert. L'attente entre la passe et la fenêtre sort du
  hook dans `lib/presets/reoptimizeGate.ts` (`createDecisionGate` : `ask`, `apply`, `skip`, `stop`) ; testée sans
  DOM avec la vraie passe (`reoptimizeGate.test.ts`, 5 tests : Apply met en file avant la suite, Skip non, Stop et
  démontage pendant l'attente arrêtent la passe, une seconde réponse est ignorée, branchement du hook).
- ✅ **Revue.** R-164 : l'attente était vidée avant la mise en file d'Apply ; une mise en file qui lève une erreur
  laissait la passe sans réponse et la fenêtre bloquée (Skip et Stop ne répondaient plus). La mise en file passe
  d'abord : en cas d'erreur le preset attend toujours, Skip et Stop y répondent, et un toast dit l'échec. Test : +1.

### 📏 Re-optimize presets en jets réels ; Associated de la classe du preset (2026-12-16)
- ✅ sevih (15:59) : Skadi passait de 701 k à 575 k de dégâts. Le solveur projetait chaque pièce à sa cible de
  reforge (mode « classic ») et la règle choisissait sur ces valeurs, quand l'aperçu juge en jets réels. « Oui, on
  compte les stats d'aujourd'hui » : la passe résout sans projection ni potentiel Transistone (`realRollsFilters`),
  et la règle choisit chaque build réévalué en jets réels comme l'aperçu (`pickInRealRolls`, `pick` d'une requête
  de `createTeamSolver` à la place de `pickByRule`). Reste : la règle ne voit que les builds gardés au Score ou au
  CP (Result count).
- ✅ **Revue.** R-160 : `pickInRealRolls` relisait l'inventaire à chaque build (0,24 s par preset à 1 000 résultats,
  1,1 s à 5 000 sur 2 500 pièces). Les pièces sont indexées une fois par passe (`withGearIndex` : par uid avec leur
  position, l'EE et les pièces Chaos portées de chaque héros ; mêmes pièces, même ordre que le parcours). Tests :
  `presets.test.ts` (index = parcours ; cas Skadi : la meilleure tenue en réel l'emporte sur la meilleure du solveur).
- ✅ sevih : « Associated : oui (sinon ça n'a aucun sens) » — le sélecteur Associated ne propose que les héros de la
  classe du preset ; un associé enregistré d'une autre classe est signalé. Tests : `reoptimize.test.ts` (+5).

### 🛡️ Presets : la référence de la classe du preset (2026-12-16)
- ✅ sevih (15:53, 15:54) : Striker 1 avait Demiurge Luna (Mage) pour référence, enregistrée (aucun porteur dans les
  captures ; les références sont rangées par numéro de preset), d'où « Weapon: 0 pieces after filters ». « Avec
  l'arme et l'accessoire on peut déduire la classe du preset et donc réduire les propositions dans le champ
  reference ». `presetGearClass` : la classe de l'arme et de l'accessoire réservés (aucune si aucun ne l'est ou
  s'ils se contredisent) ; le sélecteur Reference ne propose que les héros de cette classe ; le porteur unique n'est
  ni proposé ni pris s'il ne peut pas porter l'arme ou l'accessoire (`unwearablePieces`, `reoptimizeHeroOf`) ; une
  référence enregistrée d'une autre classe reste affichée, signalée sous le sélecteur, et sa ligne d'aperçu le dit
  sans lancer de résolution (`classMismatchReason` : « Demiurge Luna (Mage) can't wear this preset's Striker weapon
  and accessory »). Tests : `presets.test.ts` (+2), `reoptimize.test.ts` (+3).
- ✅ **Revue.** R-159 : une tenue résolue sans le plancher de CHC (`chcDropped`) n'est jamais cochée par défaut :
  la pièce perdue seule l'adopte ; si le preset qui l'a prise est décoché, elle se décoche et la note le dit. Un
  Cancel pendant la première résolution empêche la seconde. Tests : `reoptimize.test.ts` (+2).

### 🎯 Re-optimize presets : un preset à 100 % de CHC la garde (2026-12-16)
- ✅ sevih (15:44) : « la spd si on a mis un minimum faut la garder et pour la chc si on a 100 % faut le garder
  aussi ». SPD : le minimum des filtres du héros était déjà tenu (le patch du preset se fusionne par-dessus, test
  `presetOptimize.test.ts`). CHC : quand la tenue actuelle atteint 100 % en jets réels (comme l'aperçu), la passe
  ajoute CHC ≥ 100 aux filtres du héros (`chcFloorFilters` : un minimum plus bas est relevé, le reste intact ; pas
  pour un héros qui ne critique pas). L'aperçu dit « CHC kept at 100% » ; sans build à 100 %, le preset reste tel
  quel avec la raison (`chcFloorReason`) ; une nouvelle tenue sous 100 % en jets réels (le solveur peut lire des
  jets projetés) n'est pas cochée (`chcFallsShort`). Tests : `reoptimize.test.ts` (+4).
- ✅ **Revue.** R-157 : un preset à 100 % qui a perdu une pièce ne peut pas rester tel quel (R-144) ; sans tenue à
  100 %, la passe le résout à nouveau sans le plancher (`chcDropped`), et l'aperçu dit « CHC no longer at 100% »,
  jamais « stays as it is » pour une tenue adoptée. R-158 : lâché sur un preset sans rang, le repère s'affiche
  sous le dernier preset classé, là où la dépose le range (`dropMarker`). Tests : `reoptimize.test.ts` (+3),
  `reoptimizeOrder.test.ts` (+3).

### 🗂️ Presets : un seul ordre affiché, le rang dans « Re-optimize order » (2026-12-16)
- ✅ sevih : « avoir rank et ingame c'est stupide. On devrait juste avoir l'ordre ingame et le rank pour
  l'ordering » ; drag & drop plutôt que les flèches ; « oui pour l'ordre des presets dans un panneau à part »
  (15:42). Les cartes restent dans l'ordre du jeu : plus de tri Class ni Rank (`arrangePresets` →
  `filterPresets`, clé `gs.presets.sort` retirée), plus de champ de rang sur les cartes. Le bouton
  **Re-optimize order** de l'en-tête ouvre `ReoptimizeOrderPanel` : les presets du jeu non verrouillés par rang,
  sans rang à la fin dans l'ordre du jeu, avec le héros que Re-optimize prendrait ; poignée ⠿ à glisser,
  ↑ / ↓ dessus, ✕ retire le rang (`lib/presets/reoptimizeOrder.ts` : un preset verrouillé garde son rang entre
  eux). La passe suit toujours le rang des héros d'abord, puis celui-ci (le panneau le dit). Tests :
  `reoptimizeOrder.test.ts` (9), `presets.test.ts` et `presetCardOpen.test.ts` revus.
- Bug signalé « le preset change de place en jeu quand on l'écrase » : pas dans l'app, qui lit
  `PresetOrderList` sans jamais écrire de preset.

### 🔍 Gemmes et prismes plus grands (2026-12-16)
- ✅ sevih (15:40) : « faudrait augmenter un peu la taille des gems et prisme ». Gemmes 20 → 26 px partout où
  elles s'affichent (panneau de gemmes d'une carte pleine et de l'infobulle, rangée compacte, Worklist ; cases vides
  et verrouillées à la même taille) ; prismes 20 → 26 px sur une carte pleine, 16 → 20 px en compact. La rangée
  compacte de cinq gemmes fait 154 px, sous les 224 px d'une carte compacte ; la hauteur égale des cartes (O1)
  vient de la grille, inchangée. Test : `chaosView.test.ts`.

### 💠 Prismes : l'icône dit l'élément et le mode, la ligne dit la stat (G1, 2026-12-16)
- ✅ sevih : « utiliser l'image du prisme permet de connaître à la fois l'élément et le mode de jeu, ça permet aussi
  de raccourcir le libellé ». Une ligne de prisme (`chaosViewOf`) porte l'icône de l'objet (`items.json › icon`,
  `TI_Prism_<Élément>_<Mode>`, les dix présentes sur le bucket d'images, rien à demander à datagen) et ne dit plus
  que « Attack +6.2% » ; nom, niveau et mode passent au survol. Sans icône connue, l'ancien libellé reste.
  Test : `chaosView.test.ts` (+1).

### 🔢 Heroes : tri par rank par défaut, colonne rank en édition seulement (H1, 2026-12-16)
- ✅ sevih : « la colonne rank prend trop de place, surtout que par défaut il faudrait afficher l'ordre rank (et pas
  CP) et donc ne sert à rien en dehors de l'édition du rank ». Tri par rank par défaut (`byRank` absent = vrai) ;
  le champ de rank et la poignée ⠿ n'apparaissent qu'avec « Edit ranks » (`editRanks`, état de session comme le
  tri ; glisser seulement dans le tri par rank). Test : `heroesRank.test.ts` (2).

### 📏 Optimizer : cartes du résultat de même hauteur (O1, 2026-12-16)
- ✅ sevih : « vu qu'on n'a plus besoin de tricher : faire en sorte que les cartes d'équipement du résultat
  sélectionné aient la même hauteur ». La bande a des rangées égales (`gridAutoRows: 1fr`) et chaque carte la
  remplit, en plein comme en compact (`fill` de `GearCardPanel` suit `fluid` dans la bande ; hors de la bande, une
  carte compacte garde sa hauteur). Test : `compactCard.test.ts`.

### 📏 Optimizer : 5 lignes de résultats par défaut (O2, 2026-12-16)
- ✅ sevih : « hauteur du tableau de résultats à 5 résultats par défaut et conserver le réglage s'il a été changé ».
  `resultRows` passe de 12 à 5 par défaut. Chaque installation a écrit l'ancien défaut à son premier lancement :
  `resetOldResultRowsDefault` (au démarrage, `main.tsx`) passe une fois un 12 enregistré à 5, toute autre valeur
  reste ; drapeau `gs.builder.resultRowsReset` (état de l'app, hors sauvegarde). Tests : `resultRowsDefault.test.ts` (3).

### ✂️ Presets : rien sous les tuiles (2026-12-16)
- ✅ sevih : « la mention des mainstats / set sous chaque image d'équipement ne sert à rien ». Retirées de la carte de
  preset ; `presetTileMain` (et ses 4 tests) retiré avec. Le détail au survol garde mains et set.

### ✂️ Presets : plus de phrase sur ce qu'est un preset (2026-12-16)
- ✅ sevih : « pas besoin d'avoir une phrase qui explique ce qu'est un preset (c'est pas le rôle de l'app) ». L'en-tête
  ne garde que le seuil : « Orange past [−/+] % loss » ; la façon dont une ligne est notée passe en infobulle.

### 🐛 Re-optimize presets ne faisait rien (F1, 2026-12-16)
- ✅ **Cause.** La passe ne prenait que les héros de référence enregistrés (`gs.presetHeroes`) ; la carte, elle,
  montre le porteur unique actuel (« current wearer ») tant qu'aucun n'est choisi. Sans référence enregistrée
  (dev de sevih : autre origine, autre localStorage), la file était vide et la passe finissait sur un toast.
- ✅ **Fait.** `reoptimizeHeroOf` : la passe prend la référence de la carte (enregistrée, sinon le porteur unique) ;
  `reoptimizeEmptyReason` : sans preset à traiter, le bouton est grisé et dit pourquoi à côté de lui.
  Tests : `reoptimize.test.ts` (+2).
- ✅ **Revue.** R-155 : le sélecteur **Pick** de la carte s'affiche dès qu'elle a une référence (enregistrée ou
  porteur unique), avec la classe de ce héros par défaut ; avant, seulement avec une référence enregistrée, alors
  que la passe résolvait aussi ces presets. R-156 : Using-the-App (ordre des pièces avec Reactor et Module, phrase
  du bouton grisé), release notes (« sauf douze »), commentaire de `BuildCardProps`.

### 🗂️ Optimizer : panneaux de droite repliables, colonne masquable (2026-12-16)
- ✅ **Pourquoi.** Demande de sevih (16/12 14:44-14:45) : « masquer/collapse les panneaux à droite » pour avoir
  plus de place et les cartes du résultat en 2 × 5 ; « les deux, replier chaque panneau et masquer la colonne ».
- ✅ **Fait.** `screens/builder/sidePanels.ts` (liste des sept panneaux, `toggleFold`, `foldAll`, contexte) ;
  `Panel` prend un `foldId` : dans la colonne, un chevron replie le panneau sur son titre ; « Fold all » /
  « Unfold all » et « Hide › » en tête de colonne ; colonne masquée = une bande « Panels » de 28 px qui la rouvre.
  Gardé dans `gs.builder.side` (localStorage, sauvegardé comme « Optimizer layout »).
- ✅ **Tests.** `sidePanels.test.ts` (8) ; `transfer.test.ts` : la nouvelle clé dans la fixture et la fusion par id.
- ✅ **Revue.** R-154 : le résultat de Load reco (lancé aussi du bandeau de priorité et du panneau Chaos) et la
  note d'« Optimize preset → » ne vivaient que dans le corps de Library ; Library replié ou colonne masquée, ils
  s'affichent sous la barre d'outils (`RecoStatusLines`), sans rouvrir le panneau. « Fold all » ne compte que les
  panneaux à l'écran (chaque `Panel` repliable s'inscrit dans le contexte tant qu'il est monté).

### 🧩 Les dix emplacements disposés comme en jeu (2026-12-16)
- ✅ **Pourquoi.** Demande de sevih (16/12 14:30, capture du jeu) : « première ligne arme, ee, reactor, tête, torse ;
  seconde ligne acc, tali, module, gant, botte », dans Empty slots, Heroes, Presets et Teams.
- ✅ **Fait.** `HERO_GRID` (`design/tokens.ts`) passe à la grille 5 × 2 du jeu ; `design/GearGrid.tsx` la dessine
  (la case est fournie par l'appelant) : carte de héros (Heroes, 55 px), carte de preset, ligne de membre de Teams
  (36 px, deux lignes au lieu d'une), popover Empty slots (cases en grille, rouge quand l'emplacement reste vide).
  La bande de résultat et Compare de l'Optimizer gardent leur grille 4 × 2 + ligne Chaos (`GAME_GEAR_GRID` +
  `CHAOS_GRID`) : proposition à coord avant de les changer.
- ✅ **Tests.** `gameGearGrid.test.ts` : l'ordre 5 × 2, `GearGrid`, le popover Empty slots.
- ✅ **Optimizer (sevih, 16/12 14:38 : « oui, ordre du jeu »).** Les cartes de résultat suivent `HERO_GRID` : dix
  cartes, cinq colonnes au plus (une rangée de jeu quand la bande le permet), compact compris, sans les paires
  EE + Talisman et Réacteur + Module (`COMPACT_GEAR_GRID` retiré ; `ResultPairDetail` reste dans `GearCard.tsx`,
  plus utilisé par la bande). Compare prend la disposition étroite du jeu (sevih, 16/12 14:41 : « arme tête torse / acc gant botte / EE
  reactor / tali module ») : `GearGrid layout="narrow"` (`HERO_GRID_NARROW`, 3 + 3 puis 2 + 2 centrés, grille de six
  colonnes, chaque case sur deux). Tests : `compactCard.test.ts` (ordre des dix cartes, cinq colonnes),
  `gameGearGrid.test.ts` (disposition étroite), `compareBuilds.test.ts` (ordre d'une colonne de Compare).
- ✅ **Revue.** R-153 : code mort retiré, `ResultPairDetail`, `ResultPairCell`, `PairCell` et le paramètre `what` de
  `CompactExcludeAction` (`GearCard.tsx`), `GAME_GEAR_GRID` et `CHAOS_GRID` (`tokens.ts`), avec leurs tests ;
  textes périmés corrigés (Using-the-App : plus de carte partagée EE + talisman ; Compare en disposition étroite
  dans Solver ; commentaires).
- ✅ **Revue.** R-151 : la grille plus large (299 px au lieu de 238) comprimait le bloc de stats de la carte de héros
  jusqu'au chevauchement ; il garde 460 px au moins et passe à la ligne (la carte est en flex-wrap). Carte de preset
  ouverte : la colonne des héros garde 28rem au moins en xl et passe sous les pièces faute de place. R-152 :
  commentaires « 4 × 2 » et « third row » mis à jour ; `GearGrid` tire ses colonnes de `HERO_GRID_COLUMNS`.

### 🌀 Optimizer, panneau Chaos en listes ordonnées (2026-12-16)
- ✅ **Pourquoi.** Demande 8 de sevih, maquette validée le 16/12 à 14:03 : listes à glisser-déposer pour le réacteur
  et le module, case « je la veux », lettre du meilleur rang possédé, non possédés en fin de liste, grisés, non
  déplaçables, plus de paliers T1–T3.
- ✅ **Format.** Inchangé : `ChaosPrefs.reactor` reste en paliers. Une ligne cochée arrive en dernier, dans un palier
  à elle ; un réordonnancement écrit une ligne par palier, donc l'ordre donne le poids de `chaosPick` (3, 2, puis
  1). Les paliers groupés d'une reco restent tels quels tant qu'on ne les réordonne pas. `chaosPrefs.ts` :
  `wantedReactorLines`, `withReactorLineToggled`, `withReactorOrder`, `withModuleOrder` (`withReactorTier` et
  `reactorTierOf` retirés). Actions : `toggleChaosReactorLine`, `setChaosReactorOrder`, `setChaosModuleOrder`,
  `setChaos` (à la place de `setChaosReactorTier`).
- ✅ **Panneau.** `lib/chaos/chaosPanel.ts` (pur) : `chaosOwnedRanks` (meilleur `OptionGrade` possédé par ligne et
  par effet), `chaosPanelRows`, `orderAfterDrop` (une ligne non cochée lâchée parmi les voulues est cochée à cette
  place), `orderAfterStep` (↑ / ↓ sur la poignée, pour le clavier). `ChaosPanel.tsx` réécrit : glisser-déposer
  HTML5, lettre de rang aux couleurs du jeu, orphelins en ambre (voulu non possédé, effet d'une autre classe).
  « Load reco » dans l'en-tête : la partie Chaos seule de la reco (`getPreset("chaos")`, `setChaos`).
- ✅ **Tests.** `chaosPanel.test.ts` (8) ; `builderFilters.test.ts` et `chaosPanelEffects.test.ts` passés aux
  nouvelles actions.
- ✅ **Revue.** R-149 : les numéros affichés sont les places du calcul. Les lignes d'un même palier de reco ont le
  même numéro (même poids) ; une ligne que personne ne porte ne prend pas de place, à l'écran comme dans
  `reactorTierScores` (paliers comptés sur les lignes portées par un candidat ; avant, deux lignes non possédées
  en tête faisaient tomber les suivantes au poids 1). L'aide dit la même chose. R-150 : en descendant une ligne,
  le repère de dépôt se dessine sous la ligne visée, là où elle arrive (`dropsBelow`). Tests : `chaosPanel.test.ts`
  (11), `chaosPick.test.ts` (+1).

### 🗡️ Optimizer, panneau Unique gear (2026-12-16)
- ✅ **Pourquoi.** Demande 8 de sevih : un seul panneau pour l'arme, l'accessoire et le talisman, avec la stat
  principale ; maquette validée le 16/12 à 14:03 (« oui ça me va, il peut coder »), avec mes trois choix : le groupe
  grisé « Owned, not with ‹stat› » entre les utilisables et les non possédées ; une pièce choisie devenue
  inutilisable en ambre, un clic l'enlève ; une stat principale grisée quand aucune pièce de la colonne ne l'a.
- ✅ **Panneau.** `screens/builder/UniqueGearPanel.tsx` remplace Mains, Weapons, Accessories et Talismans
  (`AccessoryMainStatsPanel.tsx`, `EffectPanel.tsx`, `EffectIconChip`, `effectCatalogFromInventory` retirés). Trois
  colonnes : stats principales (vues sur l'emplacement dans l'inventaire), puis toutes les pièces uniques de la
  classe du héros, possédées ou non, dans l'ordre des `setId` ; un talisman = sa famille (même `name`, un `setId`
  par étoile). Modèle pur dans `uniqueGear.ts` : `uniqueGearCatalog`, `uniqueGearView` (utilisables, puis possédées
  avec une autre stat, puis non possédées ; `fitsMains` = la règle du moteur), `uniqueGearPickCount`.
- ✅ **Filtres.** Aucun changement de format : `mainPicks` / `mainExcludes` et les trois `*EffectPicks` restent.
  Actions ajoutées : `cycleUniquePick` / `clearUniquePick` (les clés d'une famille bougent ensemble), `clearUniqueGear`.
- ✅ **Tests.** `uniqueGear.test.ts` (13) remplace `effectPanels.test.ts` ; `builderToolbar.test.ts` : sept boutons,
  le badge Unique gear.
- ✅ **Revue.** R-147 : une stat principale choisie que plus aucune pièce portable n'a passe en ambre, un clic
  l'enlève (avant : cyan, alors qu'elle vidait l'emplacement). R-148 : un choix sur une seule étoile d'un talisman
  (filtre d'avant le panneau) vaut pour toute la famille, à l'écran et dans le moteur (`lib/solver/talismanFamily.ts` :
  `familyState`, requis > exclu > préféré, décision de coord ; `spreadFamilyPicks` dans `precomputeContext`) ; le
  clic suivant part de cet état. R-150 : l'infobulle cite les autres noms des étoiles inférieures (Grand Tour sous
  Adventurer's Necklace). Tests : `uniqueGear.test.ts` (17), `talismanPreferred.test.ts` (+2, sur le contrat réel).

### ♻️ Re-optimize presets, règle de choix par preset et par membre (2026-12-16)
- ✅ **Pourquoi.** Demande 6 de sevih (16/12, validée 12:58 via coord) : refaire tous les presets d'un coup, dans
  l'ordre des héros ; une règle de choix par rôle. Teams et presets restent séparés (« va pas écraser des presets
  avec des teams ») : pas d'« Update presets » dans Teams.
- ✅ **Règle.** `lib/solver/pickRule.ts` : Damage, DPS, EHP, EHP × SPD, Score ; défaut par classe (Striker,
  Ranger, Mage → Damage ; Defender → EHP ; Healer → Score) ; `pickByRule` trie après coup les résultats gardés par
  la résolution. `RulePicker` (design) sur la carte de preset et la ligne du membre.
- ✅ **Teams.** `TeamMember.rule` (lu tolérant), `setMemberRule` ; `MemberSolveRequest.rule`, `createTeamSolver`
  garde le résultat de la règle ; `runTeamBuild` prend la règle du membre, sinon le défaut de classe.
- ✅ **Presets.** `lib/presets/reoptimize.ts` : file (`reoptimizeQueue` : presets du jeu avec héros de référence,
  non verrouillés ; rang du héros puis rang du preset), exclusions (jamais-utiliser, presets verrouillés, pièces
  réservées dans la Worklist par un héros hors de la passe, ce que garde un preset déjà traité), filtres = ceux du
  héros + patch d'« Optimize preset → » (`mergePreset`), `runPresetsReoptimize` sur le solveur de Build team,
  ligne d'aperçu en jets réels (`evaluateOutfitFor` ajouté à `evaluate.ts`), entrées de Worklist (une par héros).
  Revue R-141 : la passe décide pendant le calcul si elle adopte la nouvelle tenue (`judge`, même base que
  l'aperçu : jets réels, valeur de la règle) ; sinon le preset garde sa tenue et ses pièces restent réservées.
  Les réservations Worklist des autres héros sont exclues, celles du héros lui-même non. `applyPlan` écarte à
  l'Apply une ligne cochée qui prend une pièce d'un preset laissé tel quel (point fixe). R-143 : l'aperçu dit de
  réenregistrer le preset en jeu. R-144 : l'ordre des héros décide (sevih) ; un preset laissé tel quel ne bloque
  que les lignes après lui, et un preset qui a perdu une pièce au profit d'un preset adopté avant lui adopte sa
  nouvelle tenue même moins bonne (« Lost its Weapon to ‹preset› »). R-145 : le verdict de `judge` est gardé à
  part (`judged`) ; un 2e preset d'un héros déjà adopté ne prend rien pendant la passe ; `previewPlan` (remplace
  `applyPlan`) rejoue les règles dans l'ordre de la passe sur les coches, clics compris : une perte ne coche
  d'office que si le preneur part vraiment dans la Worklist. R-146 : une pièce prise par un autre preset du même
  héros n'est pas comptée comme perdue (elle reste sur le héros).
  Hook `useReoptimizePresets` dans App (survit au changement d'onglet), `ReoptimizePanel`, bouton dans l'en-tête de
  Presets. Une passe à la fois : Build team et Re-optimize se bloquent l'un l'autre, et rien pendant une résolution
  de l'Optimizer. Clé `gs.presets.rules` (sauvegardée, fusion en map).
- ✅ **Tests.** `pickRule.test.ts`, `reoptimize.test.ts`, `teamSolver.test.ts`, `buildTeam.test.ts`,
  `teams.test.ts`, `teamsScreen.test.ts`, `presetCardOpen.test.ts`, fixture de `transfer.test.ts`.

### 🧩 Panneau des passifs +15 en matrice (2026-12-16)
- ✅ **Pourquoi.** Demande 8 de sevih (16/12) : tous les +15 connus, ceux qu'on n'a pas grisés, un alignement
  stable. Maquette Claude Design, variante A retenue et retouchée (12:50) : pas de compteur, infobulle sur un
  passif grisé, lettre de grade clic gauche +1 / clic droit −1.
- ✅ **Données.** `passiveMatrix` (`lib/singularityPassives.ts`) : les familles de `singularityOptions`, rangées
  par `passiveRowKey` (cible, Singularity, ultime, puis les éléments en dernier, sevih 16/12 13:07) ; le groupe vient de la stat (ST_DMG_BOOST → arme et
  accessoire, groupe 30000 du jeu ; ST_DMG_REDUCE_RATE → armures, 31000). Un choix hors table garde sa ligne.
- ✅ **Écran.** `PassivesPanel.tsx` réécrit (grille 4 colonnes) ; `stepGrade` ; action `clearPassivePick` pour un
  choix sur un passif plus possédé (ambre). `PassiveChip` retiré d'`IconChips.tsx`.
- ✅ **Tests.** `passivesPanel.test.ts` (matrice réelle, grisé, grade, ambre, réducteur).

### 🎯 Crit chance selon le héros et la compo (2026-12-16)
- ✅ **Pourquoi.** Demande 7 de sevih (16/12, via coord) : certains héros ne critiquent pas (Heavy Strike), et des
  compos apportent de la CC par buff (A : talisman CC, B : +50 % ; C n'a besoin que de 41 %).
- ✅ **Héros sans crit.** `lib/solver/noCrit.ts` : `heroCannotCrit` (donnée `noCrit` du héros), `scorePriority`
  retire `critRate` et `critDmg` de la priorité (celle de l'utilisateur ou de la reco) à l'entrée de
  l'orchestrateur, donc le score, le tri et la cible de 100 % des gemmes de crit (`wantCritCap`) les ignorent ;
  le score de la ligne Current et celui des presets aussi. Les filtres de stats restent. Panneau Priority : CHC et
  CHD grisés, mention « Can't crit ».
- ✅ **CC apportée par la team.** `TeamMember.teamCritRate` (saisi par membre, 1 à 100) ; `teamTalismanBuffs`
  l'ajoute au contexte du membre comme buff `stacks` : `teamBuffTopUp` le compte en entier, jamais en max avec
  son talisman. Il passe par le même chemin que les talismans des coéquipiers (moteur, colonne Current,
  Build team) : la CC plafonnée à 100 vise donc 100 − X, les dégâts comptent CC + X, le CP non. Bandeau :
  « CHC from the team +X% ». Champ « CHC from team + …% » sur la ligne du membre.
- ✅ **Revue R-142.** Un héros sans crit dont la priorité ne pèse que CHC ou CHD n'a, pour le score, aucune
  priorité : `hasScorePriority` (SOLVE, bandeau, Build team) le traite comme une priorité vide, donc reprend la
  reco ou passe au CP ; une reco qui ne pèse que le crit compte comme absente (`scoreRecoPriority`). Même règle
  dans Re-optimize presets (`cannotCrit` de la passe : un tel preset est résolu au CP).
- ✅ **Tests.** `noCrit.test.ts`, `teamTalismanBuff.test.ts` (résolution réelle avec 41 et 100), `teams.test.ts`
  (contexte, bandeau, bornes, aller-retour), `teamsScreen.test.ts`.

### 🗂️ Teams : mode › boss › teams (2026-12-16)
- ✅ **Pourquoi.** Demande 5 de sevih (16/12, via coord) : grouper les teams par mode de jeu, repli en Compact.
  Maquette Claude Design v2 validée par sevih (16/12 11:23) : hub des modes, boss en cartes, teams du boss,
  fil d'Ariane, modes custom, « Unsorted », « Move to… » dans la carte, icônes et images comme /guides du site.
- ✅ **Données.** `team-bosses.json` (contrat outerpedia, datagen 16/12) ajouté aux tables facultatives
  (`solver-files-optional.json`), lu dans `GameData.teamBosses`. Absent : le hub le dit, seuls les modes custom
  et Unsorted restent. Les images passent par le cache `/img/` (mêmes chemins que le site).
- ✅ **Modèle.** `lib/teams/teamModes.ts` : `Team.place {mode, boss?}`, `modesOf`, `liveWindow` (start ≤ t <
  end), `resolvePlace` (sinon Unsorted, la place stockée est gardée), `bossLabel` (élément quand deux boss
  partagent un nom), `moveTargets`, modes et boss custom. Stockage : `gs.teams.modes` (sauvegardé, fusion par id),
  `place` lu tolérant dans `gs.teams` ; vue en session (`gs.teams.view`).
- ✅ **Écran.** `TeamsModes.tsx` (fil d'Ariane, hub, boss, formulaires de nom) ; `TeamsScreen.tsx` (niveaux,
  Normal / Compact avec `TeamLine`, `MoveToPicker`, actions partagées `TeamActions`).
- ✅ **Tests.** `teamModes.test.ts`, `teamsScreen.test.ts` (hub, boss, Live now, Unsorted, Compact, Move to…,
  mode custom), `teams.test.ts` (aller-retour de `place`), `data-sync.test.ts` (26 tables).

### 🕳️ Optimizer : emplacements laissés vides (2026-12-16)
- ✅ **Pourquoi.** Demande de sevih (16/12, via coord) : un héros qui doit tomber tôt dans un combat n'a pas
  besoin de tout son équipement, mieux porté par les autres. Règles validées par sevih (16/12 11:20) : un bouton
  après Transistone potential, les 10 emplacements, un choix par héros (et par membre d'équipe), les sets comptent
  sur les pièces restantes, Equip build et la Worklist retirent la pièce portée.
- ✅ **Moteur.** `options.emptySlots` (noms d'emplacement du moteur). `precomputeContext` : la pool d'un emplacement
  vide est la seule pièce vide (`emptyPieceOf`, uid `""`, verrouillée comme un keep-current), pas de projection
  ni de passif +15 dessus ; EE et Chaos retirés ; variante de gemmes 0 pour un talisman vide.
  `allSetsComplete(setCount, filledSlots)` pour « no broken sets ». `pieceUids` garde ses positions (`""`).
  `finalizeBuilds` pose `SolveBuild.emptySlots` ; `upg` compte la pièce retirée (`emptiedWornCount`).
- ✅ **Application.** `takeOffsOf` (buildDiff.ts) : ce que le héros porte aux emplacements vides du build.
  `equipPieces(…, takeOffUids)` les déséquipe. Worklist : ligne « take off » (`toUid` `""`, `fromUid` la pièce,
  `isTakeOff`), appliquée quand la pièce n'est plus sur le héros, jamais périmée, ne réserve rien ; le plan la
  déséquipe (héros `"0"`) et elle libère la pièce pour une autre entrée. Teams : `TeamBuild.emptySlots`.
- ✅ **Interface.** Bouton « Empty slots » (`EmptySlotsPanel.tsx`), carte « Helmet left empty ».
- ✅ **Tests.** `emptySlots.test.ts` (pool, EE, sets, `pieceUids`, `upg`, take-off, plan, actions) ;
  `builderToolbar.test.ts` (ordre de la rangée 2).

### 🧩 Optimizer : pièces équivalentes comptées une fois (2026-12-16)
- ✅ **Pourquoi.** Demande de sevih (16/12, via coord) : un build forcé avec un talisman Rogue ATK sortait une
  fois par talisman Rogue ATK possédé, aux stats identiques (seules les gemmes changent).
- ✅ **Règle** (sevih, 16/12 11:19 et 11:23 : « 100 % match, à l'exception des gemmes »). `equivalenceKey`
  (`lib/solver/equivalents.ts`, seul endroit) : emplacement, objet (talisman et son passif, ou set et effet),
  étoile, rareté, niveau, percée, reforges, Singularity, stats principales et passif +15 à la même valeur, et hors
  talisman les sous-stats avec leurs ticks. Les `subs` d'un talisman sont ses gemmes : ignorées.
- ✅ **Moteur.** `collapseEquivalents` dans `precomputeContext`, sur les pièces réelles (avant la projection
  reforge / Transistone, l'élagage et le cartésien), hors verrou keep-current. Pièce gardée : épinglée (build
  courant en CP, pièces d'une ligne), portée par le héros, libre, puis celle du héros de rang le plus bas, et à
  égalité l'uid le plus bas. Les autres vont dans `ctx.alternatives`, puis `SolveBuild.alternatives` (par pièce du
  build, `finalizeBuilds`). Le stock de gemmes ne change pas (bâti sur l'inventaire).
- ✅ **Interface.** Badge « +N equivalent » sur la carte de la pièce (bande du bas, normale et compacte), qui
  liste au survol qui porte chacune des autres (`AlternativesBadge.tsx`).
- ✅ **Tests.** `equivalents.test.ts` (clé, représentant, épingles, moteur sur le vrai contrat) ;
  `presetHolds.test.ts` compte les équivalentes (ses talismans de test sont identiques).

### 🌀 Optimizer : filtre Chaos sans reco (2026-12-16)
- ✅ **Pourquoi.** Demande de sevih (16/12, via coord) : la section Chaos des filtres n'affichait rien sans reco
  chargée (« No Chaos pick from a reco »), elle était en lecture seule. Les filtres doivent marcher sans reco.
- ✅ **Panneau.** `ChaosPanel` devient un éditeur : les 11 lignes de réacteur (`REACTOR_TOKENS`, lignes ELEM
  comprises) avec des boutons de palier 1 à 3 (autant que les paliers d'une reco s'il y en a plus), un second clic
  retire la ligne ; les effets de module de la classe du héros (`moduleEffectsOfClass`, texte du niveau 1), dans
  l'ordre des clics (liste OU, comme la reco). Sans héros, les effets des cinq classes groupés ; un effet choisi
  d'une autre classe reste affiché pour pouvoir le retirer.
- ✅ **Réducteur.** Actions `setChaosReactorTier` et `toggleChaosModule` (`withReactorTier`,
  `withModuleEffectToggled`) : paliers vides retirés comme le solveur les lit, `chaos` absent quand plus rien
  n'est choisi. Une reco chargée puis retouchée garde le reste de ses choix. Badge du bouton : nombre de lignes et
  d'effets choisis (plus le nombre de paliers).
- ✅ **Tests.** `builderFilters.test.ts` (édition à la main, retouche d'une reco), `chaosPanelEffects.test.ts`.

### 💰 Scrap value : Reactors et Modules comptés quand les tables portent leur prix (2026-12-13)
- ✅ **Pourquoi.** R-130 : les pièces Chaos ne sont pas dans `equipment.json`, la carte « Scrap value » les
  comptait « without price data » alors que le jeu les vend (5000 Rare, 20000 Unique) et les dissout.
- ✅ **Contrat.** `ScrapFields` (`canSell`, `sellPrice`, `canDissolve`, `dissolve` d'`EquipmentDef`) ajoutés,
  facultatifs, aux `reactors` et `modules` de `ChaosEquipmentData` ; datagen les calcule comme pour
  `equipment.json` (ajout au contrat, `schema` inchangé).
- ✅ **Lecteur.** `scrapDef(itemId, equipment, chaos)` : l'entrée d'`equipment.json`, sinon celle du réacteur ou du
  module ; `scrapValue` prend `game.chaosEquipment` (appel d'`InventoryScreen`). Une table synchronisée avant
  l'ajout garde le comportement actuel (pièce comptée dans `unknown`).
- ✅ **Tests.** `scrapValue.test.ts` : réacteur et module chiffrés, module sans les champs inconnu, sans table Chaos
  les deux inconnus.

### 🎯 Presets : « Optimize preset → », sets au choix (2026-12-13)
- ✅ **Pourquoi.** TODO d'outerpedia, reste de G47 (« les sets »). sevih, 13/12 19:47 (via coord) : « Choix, tenue
  cochée ». La piste « figer des emplacements » est retirée (« Non, le verrou suffit », le verrou de G57).
- ✅ **Choix.** `presetOptimizePatch` rend `setChoices` : le plan que forme la tenue (`outfitSetPlan` : set d'armure
  porté sur 2 ou 3 pièces → 2pc, sur 4 → 4pc) coché, les plans de la première build de reco décochés, un plan
  commun listé une fois avec ses deux sources. `patch.setPlans` = les plans cochés, en OU (`withSetChoices`) ; aucun
  coché → sets ouverts comme avant. `mergePreset` inchangé (il retire déjà des exclus un set requis).
- ✅ **Écran.** Ligne de la référence (`PresetsScreen.tsx`, `SetChoicePanel`) : après la reco, s'il y a au moins un
  plan, « Sets to require » (cases, nom du set et source, Cancel / Optimize →) avant d'ouvrir l'Optimizer ; sinon
  l'Optimizer s'ouvre directement. La ligne de statut dit les sets (« Sets: Attack 4pc or … » / « Sets open. »).
- ✅ **R-125.** Le palier suit ceux du set (`setTiersOf`, dans `setPlans.ts`, partagé avec la palette du Builder) :
  4 pièces d'un set sans 4pc (Fortification, Swiftness, Weakness, Augmentation) → 2pc ; 2 ou 3 pièces d'un set sans
  2pc (Revenge, Patience) → aucun plan.
- ✅ **R-126.** La rangée garde le héros et la tenue (`row`) pour lesquels elle a été ouverte (`pendingSetChoice`) :
  un autre héros de référence ou un nouveau snapshot la ferme, au lieu d'envoyer au nouveau héros le patch de
  l'ancien ; `key={referenceUid}` sur la ligne de la référence.
- ✅ **Tests.** `presetOptimize.test.ts` 9 → 20 (dont les vrais sets de `data/derived/sets.json`).

### 🌀 Chaos : rangs, reco du Module par rang, filtre Chaos ; Scrap 5★ et Scrap 6★ (2026-12-13)
- ✅ **Pourquoi.** sevih, 13/12 11:46 (via coord) : pas de filtre pour les Réacteurs et les Modules ; Scrap par
  défaut = « (5★) ou (6★ pas ≥ 3/3/3/X) » ; le rang (AAA, S…) des lignes et effets Chaos invisible. Formes validées
  par sevih le 13/12 12:07.
- ✅ **Rangs.** `OptionGrade` 1..10 → SSS, SS, S, AAA, AA, A, B, C, D, E (`SYS_SPECIAL_EQUIP_OPTION_GRADE_n`, même
  texte et couleur dans toutes les langues). Réacteur : `RolledStat.chaosGrade`, lu dans `reactorGroups` (égal à
  `OptionGrade` pour toutes les options). Module : `ChaosEffect.grade`, champ `grade` facultatif de
  `chaos-module-options.json` (datagen 30df2d16) ; le niveau n'est pas le rang (Rares 34000-34400 : niveau 1-5 =
  rang 6-10 ; 335001 : 1 → 6 ; 33601-33605 : 2 → 7). Lettre devant la ligne dans `ChaosLines` (`chaosRank`).
- ✅ **Reco.** `chaosPick` classe les Modules par `grade ?? level` : un Rare niveau 1 (rang A) valait un Unique
  niveau 1 (SSS).
- ✅ **Scrap.** `SCRAP_CANDIDATES` remplacé par `SCRAP_5` (5★) et `SCRAP_6` (6★, pas ≥ 3/3/3/X), les deux non
  équipée, +0, T0, jamais reforgée et limités aux 6 emplacements de Gear (un Talisman 5★ existe) ; Gear › Scrap
  s'ouvre sur les deux (deux règles, « ou »). `builtin:scrap-candidates` lu comme les deux dans
  `gs.gear.scrap.default` et à l'import (`expandLegacyScrapIds`). `gs.gear.scrap.filters` est en sessionStorage.
- ✅ **Filtre Chaos.** Section « Chaos (Reactor / Module) » de la fenêtre des filtres, d'après le filtre Chaos du
  jeu (`SYS_FILTER_CHAOS_*`) : lignes de Réacteur (`dmgUp@CET_FIRE`…, OR / AND), effets de Module par classe,
  rang minimum A+ / S+ / SSS (`lib/chaos/chaosFilter.ts`, `UiPiece.chaos`). Les lignes choisissent les
  Réacteurs, les effets les Modules ; actif, la section ne garde que des pièces Chaos. Le cœur garde l'élément
  visé d'une ligne ELEM (`RolledStat.targetElement`).

### 🎁 Personal Gift lu et compté sur la fiche (2026-12-12)
- ✅ **Pourquoi.** sevih, 12/12 : les Personal Gift du patch 1.4.23 n'étaient pas pris en compte.
- ✅ **Client.** Nœuds AwakeningType PERSONAL (1001 à 1015, trois arbres), dans la même liste que les Geas
  (`GetApplicableAwakeningNodes`, hors PvP / RTA) : IOT_STAT à l'étage `AwakeningValue` / `AwakeningValueRate`,
  IOT_BUFF en buffs de combat (aucun BT_STAT_PREMIUM). Nœuds principaux sans effet.
- ✅ **Capture.** `PersonalGiftList` de `/gift/info` → `Character.personalGift` (`withPersonalGift`, par `CharID`).
- ✅ **Composition.** `ComposeOptions.personalGift` (`personalGiftOf(game, héros)`, aux cinq appels de
  `composeCharStats`) additionné aux totaux des Geas ; sans capture, 0 (pas de repli au niveau max).
- ✅ **Contrat.** `personal-gift.json` (`{ byNode }`, forme de `geasByNode`), optionnel ; produit par datagen.

### 🌀 Réacteur et Module en emplacements ordinaires, sync des tables facultatives (2026-12-12)
- ✅ **Pourquoi.** sevih, 12/12 08:59 : les pièces Chaos doivent être sous Special Gear comme en jeu, Réacteur et
  Module séparés avec les icônes du jeu ; ce sont des pièces « normales », comme le Talisman ou l'EE. Grille d'un
  héros : option (a), une troisième rangée sous la 4 × 2 (09:01).
- ✅ **Emplacements.** `SlotId` gagne `reactor` et `module` (`toDesignSlot` / `toEngineSlot`, `CHAOS_GRID`,
  `HERO_GRID`) ; icônes `CM_Inven_Tab_Reactor` / `CM_Inven_Tab_Module` tirées de `re_common`, 50 px en webp dans
  `public/img/ui/inven`. `toUiPiece` prend nom, art (`/img/items/`) et classe dans la vue Chaos ; `chaosLines`
  remplace principales, sous-stats et gemmes sur la fiche (`design/ChaosLines.tsx`).
- ✅ **Inventaire.** Plus d'onglet Chaos (`ChaosList` retiré) : Special Gear = EE, Talisman, Reactor, Module ;
  compteurs Gear et Overview avec les pièces Chaos. Un onglet `chaos` gardé en session retombe sur All.
- ✅ **Grilles.** Builds (3ᵉ rangée, `ChaosMinis` retiré), bande du Builder (`chaosDiff` à part de `buildDiff` :
  Equip, + Worklist et `upg` inchangés ; en compact une 8ᵉ cellule Réacteur + Module), Compare (`chaosUids` d'un
  côté, dix emplacements), Teams (`TeamBuild.chaosUids`, dans `buildPieces` : exclusions et péremption, pas
  + Worklist), Presets (`Preset.chaosUids`, entrées 8 et 9 du fil ; `PresetRow.chaosPieces` à part des 8
  emplacements). Carte Chaos retirée d'Effects (`ChaosCard` retiré).
- ✅ **Sync.** À hash inchangé, une table facultative absente du cache est téléchargée (REPO) ou copiée
  (CHECKOUT) ; l'état SHA garde la liste des tables de l'app qui l'a écrit (une table non publiée n'est redemandée
  qu'au SHA suivant). Un sync qui écrit des tables oublie celles gardées en mémoire par le renderer.
- ✅ **R-065.** Niveau d'un prisme borné au dernier niveau de son buff.

### 🌀 Pièces Chaos : Réacteur et Module lus et comptés (2026-12-11)
- ✅ **Pourquoi.** Demande du 11/12 : Gear Solver = « reco + stats » pour l'équipement Chaos du client 1.4.23,
  écarté depuis G147. Données d'outerpedia (datagen, ajouts au contrat, `schema` inchangé) : `chaos-equipment.json`
  (réacteurs et leurs groupes de lignes, modules, prismes), `chaos-module-options.json` (effets de module par
  `SpecialOptionID`), `buffs.json` + les buffs ELEM du réacteur (`targetElement`).
- ✅ **Ce que dit le client.** `CStatValue.SetItemOptionsValue` additionne les lignes d'un réacteur comme les stats
  principales des autres pièces, à leur valeur de table (pas de courbe d'amélioration), sauf en PvP / RTA. Les buffs
  du module et des prismes passent par `CSkillManager.InitializeItemChaosBuff` ; `BT_STAT_PREMIUM` seul touche la
  fiche (`GetStatPremiumBuffList`). `CalcBattlePower` lit la fiche : la CP suit.
- ✅ **Parser.** `chaosSlotOf` / `isGear` : réacteur et module entrent dans `inventory.gear` (slots `chaosReactor`,
  `chaosModule`) quand `chaos-equipment.json` est chargé ; sans lui, écartés comme avant. Réacteur : une main par
  ligne, les lignes ELEM `combatOnly`. Module : `chaosEffect` (effet, niveau, texte du jeu) et, pour
  UO_MODULE_DEFFENDER_02 (réduction de dégâts, seul effet de fiche), une main `fromBuff`. Prismes astraux : voir
  plus bas.
- ✅ **Compositions.** Tout ce qui compose « l'équipement porté » les compte d'office. Le solveur met un réacteur
  et un module dans chaque build (`PrecomputedSolveContext.chaos`, hors `pieceUids`, borne de feuille
  comprise) ; l'évaluation d'un preset (8 emplacements) les ajoute de même ; `presetSignature` les ignore, sinon
  un héros ne retrouvait plus son preset.
- ✅ **Contrat.** `solver-files.json` + les deux tables, optionnelles (`solver-files-optional.json`).
- ✅ **Affichage.** Gear › Pieces : onglet « Chaos » (réacteurs puis modules, portés d'abord), hors de la grille,
  de ses filtres et du Scrap ; les lignes de combat seul (ELEM, effets de module hors fiche) grisées et dites
  « battle only ». Builds : réacteur et module portés en icônes sous la grille, la carte en infobulle ; ils comptent
  dans la fiche et la CP du héros. Les compteurs (en-tête Gear, Overview) restent ceux des 8 emplacements.
  `toDesignSlot` renvoie null pour une pièce Chaos (`lib/chaos/chaosView.ts`, `design/ChaosCard.tsx`).
- ✅ **Reco.** `StructuredRecoBuild.Reactor` (paliers de lignes, `element` sur dmgUp / dmgReduce) et `Module`
  (effets `UO_MODULE_*`, liste ordonnée) traduits en `RecoFilterPatch.chaos` (`lib/chaos/chaosPrefs.ts` : jetons
  `atkPct`, `dmgUp@elem`…) ; une ligne ou un effet inconnu est écarté et signalé dans le statut « Load reco ».
  Builder : dixième popover « Chaos » (lecture seule, « (clear) ») ; le champ `chaos` des filtres suit la reco,
  les presets de filtres le gardent (jetons inconnus retirés au chargement).
- ✅ **Choix par le solveur** (`lib/chaos/chaosPick.ts`, une fois par résolution dans `precomputeContext`).
  Candidats : exclusions et règle de propriétaire de `allow`, classe du module ; pas de plancher « Maxed only »
  (pas d'amélioration) ; Keep current garde ceux portés. Réacteur : avec la reco, la somme poids de palier (3, 2,
  puis 1) × valeur de la ligne / meilleure valeur de cette ligne parmi les candidats, lignes ELEM comprises ;
  sans, l'objectif (score de priorité, ou CP) du build porté avec ce réacteur. Module (sevih, 11/12 21:19) : avec
  la reco, le premier effet possédé au meilleur niveau ; sans, le meilleur niveau. Égalité : la pièce portée.
  `SolveBuild.chaosUids` ; Builder › Effects les montre (« swap » quand le héros ne les porte pas). Hors
  `pieceUids` et `upg` : la Worklist et les presets ne les déplacent pas.
- ✅ **Prismes astraux** (demande de sevih, 11/12 21:37 et 21:39) : lus dans `GearPiece.prisms` (niveau = prismes
  du même élément sur la pièce, `CItem.GetPrismBuffLevel`), affichés « Singularity only » / « Chaos Rift only »,
  jamais comptés : `CBuff` n'applique BT_STAT_SINGULARITY / CHAOS_LIFT / WORLD_BOSS que dans leur mode de donjon.
  Hors `main`, le solveur ne les voit pas. Vraie capture : 8 prismes sur 5 pièces.
- ✅ **Notes de version** (`[Unreleased]`).
- ⏳ **Reste.** Contrôle en jeu par sevih (capture réelle : onglet Chaos, fiche et CP d'un héros équipé) ; la reco
  `Reactor` / `Module` attend les séries quick et site 1112b ; les tables Chaos arrivent par data-sync après le
  push d'outerpedia.

### 🎮 Référence du client Steam passée à 1.4.23 (2026-12-08)
- ✅ **Pourquoi.** La 2.3.1 embarquait `game-client.json` au client 1.4.22 : après la maintenance du 08/12,
  Settings › Setup affichait « This game build differs from the client outerpedia last read ».
- ✅ **Fait.** Synchro `data-sync.yml` lancée à la main après le push d'outerpedia (7ff1de9, tables 1.11.801) :
  bloc `client` = 1.4.23, build 27219326, dump du 2026-12-08. Aucun code changé.

### 🌀 Captures du jeu 1.4.23 : SpecialOptionID, équipement Chaos écarté, presets à 10 emplacements (G147) (2026-12-08)
- ✅ **Pourquoi.** Le patch du 08/12/2026 (client 1.4.23) change ce que le serveur renvoie dans `/user/item` ;
  la première capture après la maintenance doit encore donner un inventaire juste. Sans changement, les passifs
  de singularité disparaissaient sans erreur (champ renommé). L'équipement Chaos, les Astral Prisms et le
  Personal Gift ne sont pas modélisés ici : seulement ne rien casser et ne rien perdre en silence.
- ✅ **Ce que dit le client (vérifié dans le client décompilé 1.4.23).** `WSItemData.SingularityOptionID` est
  renommé `SpecialOptionID` ; deux champs nouveaux, `SelectOptionNum` (99 par défaut) et `DurabilityUseCount`.
  `CItem.InitializeOptionData` range `SpecialOptionID` dans `m_ChaosModuleOption` pour un
  `ITS_EQUIP_CHAOS_MODULE`, dans `m_SingularityOption` sinon. `CCharacterData.EquipSlotOrder` passe à 10 :
  Weapon, Accessory, Helmet, Armor, Gloves, Shoes, Exclusive, Ooparts (ordre des 8 premiers inchangé), puis
  `ITS_EQUIP_CHAOS_REACTOR` et `ITS_EQUIP_CHAOS_MODULE` ; `CEquipPresetData` copie `ItemUIDList` dans un tableau
  de cette taille. Une ligne de sous-option dont l'`ItemOptionTemplet` manque est sautée (`continue`).
- ✅ **Wire (`packages/core/src/raw.ts`).** `RawItem` : `SpecialOptionID` et `SingularityOptionID` tous deux
  optionnels, `SelectOptionNum` et `DurabilityUseCount` optionnels et non lus ; la doc de `RawPreset` dit 8 ou
  10 entrées.
- ✅ **Parser (`packages/core/src/parse.ts`).** Passif de singularité lu sur `SpecialOptionID ??
  SingularityOptionID`, et seulement pour une pièce d'un des 8 slots du moteur (`GEAR_SLOTS`) : jamais l'Unique
  Effect d'un module Chaos, même quand son id existe aussi dans `singularityOptions`. `isGear` exige désormais
  un slot du contrat parmi ces 8 : réacteur, module et prismes (absents d'`equipment.json`, que le générateur
  d'outerpedia restreint aux 8 slots) restent hors de l'inventaire, et le resteraient si un contrat les listait
  un jour sous un autre slot avant qu'ils soient modélisés. Tout ce qui lit l'inventaire (grille, comptages,
  Overview, vente / dissolution du journal, équiper / déséquiper) part de `parseInventory().gear` ou du `slot`
  du contrat : rien d'autre à changer ; le pli du journal (`equip-events.ts`) garde les pièces Chaos dans le
  `user_item.json` brut, par uid, sans les lire. Presets : `itemUids` = les 8 premières entrées
  (`PRESET_GEAR_SLOTS`, exporté) ; chaque lecteur du renderer (`presetRows.ts`, `localPresets.ts`,
  `presetHolds.ts`, signature des presets) reçoit donc toujours ses 8 emplacements et sa position de repli. Une
  sous-option inconnue des données de jeu n'était **pas** ignorée avant ce lot : elle devenait une ligne
  « ATK 0 » (sans exception, mais comptée comme ligne, et visible par un filtre de sous-stat ATK) ; elle est
  désormais écartée comme dans le client, mais seulement quand son id n'est ni dans `game.options` ni dans
  `game.gems` (le client n'écarte qu'une ligne dont l'`ItemOptionTemplet` est introuvable) ; une option connue
  que `toRolled` ne résout pas (ligne IOT_BUFF, 167 dans `options.json`, ou stat non mappée) reste un
  placeholder à 0, comme avant ; sans données de jeu, chaque ligne reste un placeholder à 0 qui garde ses ticks
  (inchangé). Défensif : `OptionList` / `SubOptionList` / `ItemUIDList` absents lus comme vides.
- ✅ **Sans contrat (repli d'`isGear`).** Le fil ne dit pas le type d'item : tout item à `SubOptionList` non
  vide passe, donc une pièce Chaos à emplacements de prisme aussi, de slot inconnu comme toutes les pièces dans
  ce mode, sans erreur et sans passif (le passif exige les données de jeu) ; un prisme empilé (liste vide) est
  écarté. Pas de meilleur critère sans `ItemTemplet`.
- ✅ **Docs.** `docs/data-schema.md` et son miroir `wiki/Data-Schema.md` (tableau des champs, gear vs
  stackable, sous-option inconnue, singularité, presets à 10) ; commentaires de `types.ts` (`Preset`) et
  `lib/singularityPassives.ts`.
- ✅ **Tests** (`packages/core/test/client-1-4-23.test.ts`, objets bruts construits à la main, aucune capture
  1.4.23 n'existe encore) : `SpecialOptionID` seul → passif présent ; `SingularityOptionID` seul → inchangé ; 0
  ou absent → rien ; module Chaos portant un `SpecialOptionID` présent dans `singularityOptions` → aucun
  passif, hors inventaire ; réacteur, module et prisme dans `ItemList` → écartés, l'arme voisine garde son
  passif ; contrat fictif listant le module sous `chaosModule` → toujours écarté ; sans données de jeu → pas
  d'erreur, prisme écarté ; preset à 10 emplacements → les 8 premiers ; preset à 8 → inchangé ; sous-option
  inconnue → écartée avec données de jeu, placeholder sans ; sous-option connue en IOT_BUFF → placeholder. `npm run typecheck` : `> tsc --noEmit` (code 0) ;
  `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)` (les 6 avertissements d'avant, renderer) ; `npm
  test` : core `Tests 195 passed (195)`, renderer `Tests 1385 passed (1385)`, desktop `Tests 1 failed | 272
  passed (273)` : l'échec est `game-client.test.ts`, qui compare `apps/desktop/src/game-client.json` au
  `data/curated/game-client.json` de la copie de travail d'outerpedia voisine, où la mise à jour 1.4.23 n'est
  pas encore commitée (la copie commitée d'outerpedia est identique à la nôtre ; test ignoré en CI, sans
  checkout). Hors périmètre : `npm run data:sync` l'alignera une fois la référence publiée.
- ⏳ **Sevih :** première capture après la maintenance : vérifier qu'une pièce ascendue montre toujours son
  passif de singularité (carte de la pièce, filtre « +15 passives »), que l'inventaire (compte de l'Overview,
  grille Pieces) ne compte ni réacteur ni module, et qu'un preset garde ses 7 pièces dans l'onglet Presets.

### 🩸 Solveur : réglage « Simulate 50% HP » pour Revenge, Patience et Swiftness (G146) (2026-11-26)
- ✅ **Pourquoi.** Demande de Sevih du 26/11. Depuis la session du 2026-06-27 (« sets conditionnels faussement
  aplatis »), les trois sets à PV perdus (`BT_STAT_OWNER_LOST_HP_RATE` / `_HALF`) ne comptent plus rien : ils
  étaient comptés à leur maximum en permanence (le build à 338 SPD). Rien ne permettait de les voir à une valeur
  réaliste. Décisions prises : un interrupteur, coupé par défaut ; actif, le bonus compte dans la fiche, les
  résultats, les filtres Min/Max et le Score, jamais dans le CP.
- ✅ **Formule (client).** `CBuff.OnCreate` + `CCharacterBattle.GetLostHPRateValue` : niveau 1 `trunc((MaxHP − HP) ·
  v / MaxHP)` ‰, niveau `_HALF` la même formule sur `clamp(2·HP − MaxHP, 0, MaxHP)`. À 50 % : niveau 1 = `v / 2`
  (Revenge / Patience +80 %, Swiftness +50 %), `_HALF` (6★, `breakLimitCounts: [4]`) = `v` (+160 %, +100 %). Le
  buff est un `BT_STAT` en `OAT_RATE`, versé par `AddStatBuff` dans le `BuffValueRate` de `CalcFinalStat`, et la
  SPD passe par la même `CalcFinalStat` (`SetFinalValue`, pas de cas à part) : vérifié, le taux de buff de vitesse
  (`spdRate`, appliqué une fois sur le total) et non le pourcentage propre de l'équipement (`ItemOptionValueRate`,
  celui du set Speed) — le routage que le code fait déjà pour un buff `fromBuff` de vitesse (Phantasm Necrosis).
- ✅ **Fonction pure** (`lib/composeBuild.ts`). `lostHpRateValue(type, v, hpFraction)` : la formule entière du
  client sur 1000 PV (fraction arrondie au ‰, bornée à [0, 1]) ; null pour un autre type. `lostHpEffectBuff` en fait
  un buff routé comme une main de buff (`TeamBuff` `fromBuff`, `forEachMainAdd` : ATK / DEF dans `buffPct`, SPD dans
  `spdRate`) ; `lostHpSetBuffs(pieces, sets, fraction)` lit les mêmes paliers que `computeSetBonuses` (`wornSetRows`,
  2pc retiré par `ignoreLowSet` écarté, regroupement partagé par un `forEachWornSet` privé, sortie de
  `computeSetBonuses` inchangée) ; `lostHpBucketAdds` en tire les additions de buckets. `SIMULATED_HP_FRACTION =
  0.5`, type `LostHpFraction` (null = pas compté).
- ✅ **Relais.** Réglage `simulateHalfHp` (`gs.solver.simulateHalfHp`, `lib/settings.ts`, bool, défaut off,
  `appliesNextSolve`, dans la sauvegarde comme les autres « Solver settings ») dans Settings › Solver sous *Solver
  tuning*, après Result count, avec la phrase d'aide demandée ; le Reset du panneau le remet à off. App le passe à
  l'Optimizer (`BuilderScreen` → `useSolverSession`) et à « Build team » (`useTeamBuild` → `createTeamSolver`) ;
  `solveArgsOf` le pose en `lostHpFraction` (dans `extra`, comme topN/topK ; absent réglage coupé ; pas dans
  l'estimation, il ne change aucun pool), l'orchestrateur le transmet aux workers. Moteur (`engine.ts`) : sur le
  modèle des buffs de team (G144), `curLostHpAdds` résolu avec les bonus de set une fois par nœud de boots, appliqué
  par `fillCombo` après les buffs de team, donc dans toutes les fiches de la boucle (filtres, Score, ratings,
  allocation de gemmes) ; le CP recompose la combinaison sans eux (`cpOf`, `cpBuckets` dès que l'un des deux est
  actif), le CP des builds admissibles au tas est calculé dans la boucle et `finalizeBuilds` ne le refait pas ;
  `sheetUpperBound` (G145) prend la fraction et compte ces buffs dans son meilleur bonus de set, sinon un Min que
  seul Swiftness atteint engagerait son floor scorer à tort. Colonne Current de l'Optimizer :
  `computeFinalStatsInTeam(…, lostHpFraction)` (mêmes additions, même ordre que la boucle), son CP sur la fiche
  propre. Les résultats, cartes, panneaux, Compare et builds retenus de Teams lisent `build.finalStats`, donc le
  comptent ; le CP affiché vient du `cp` du solve.
- ✅ **Affichage.** Réglage actif, une ligne au-dessus du tableau des résultats de l'Optimizer : « Revenge, Patience
  and Swiftness counted at 50% HP (Settings › Solver) — in stats, bounds and Score, not in CP. ». L'infobulle de la
  pastille « combat » (`combatEffectLines(effects, hpFraction)`, `SetCombatBadge` lisant le réglage par
  `readSetting` à l'ouverture) ajoute sous la ligne d'un effet à PV perdus « counted at 50% HP: ATK +160% » (la
  valeur du palier porté) ; réglage coupé, le texte est le même qu'avant.
- ✅ **Laissé tel quel (hors périmètre ou hors de la demande).** Les fiches hors Optimizer/Teams ne le comptent pas :
  onglet Heroes (`BuildsScreen`, comparé à la fiche du jeu par les stat-locks et la dérive), Presets, Advices,
  `pieceDelta` des cartes (une pièce seule, pas de set) ; la phrase fixe « Applies in battle only — not counted in
  stats or CP. » de l'infobulle reste en tête, la ligne « counted at » la nuance. L'élagage par budget note toujours
  les pièces seules : une pièce Swiftness sans SPD peut encore être coupée avant la cartésienne sous Top % (la
  limite connue des sets couplés, exiger le set la lève).
- ✅ **Docs.** `docs/reference.md` + `wiki/Engine-Reference.md` (§ 1.6 Solver, puce « Simulate 50% HP » après celle des Teams, § 2.6
  paragraphe des sets à PV perdus, lignes de tests), `docs/solver.md` + `wiki/Solver.md` (phase 5, borne de
  `sheetUpperBound`), `docs/data-schema.md` + `wiki/Data-Schema.md` (l'exception à « affichage seulement »),
  `wiki/Using-the-App.md` (Settings › Solver).
- ✅ **Tests.** Nouveau `lostHpSets.test.ts` (15) : `lostHpRateValue` (niveau 1 et `_HALF` à 50 %, PV pleins → 0,
  0 PV, `_HALF` au-dessus de 50 %, troncature et arrondi au ‰) ; `combatEffectLines` actif (Revenge niveau 2 « counted
  at 50% HP: ATK +160% », niveau 1 +80 %, Swiftness SPD +50 %, Patience DEF +160 %) et coupé inchangé ; fiche sur le
  catalogue de sets réel (`data/derived/sets.json`) : Swiftness 2pc de niveau 1 puis 6★ en taux de buff de vitesse
  sur le total base + équipement (140 → 210, 280 ; en pourcentage d'équipement ce serait 190), Revenge 4pc de niveau
  1 puis 6★ (+80 %, +160 %, `[4,4,4,3]` niveau 1), Patience sur la DEF seule, le CP identique, la fiche ordinaire
  réglage coupé ; solve complet sur le contrat réel (`precomputeContext` → `solveChunk` → `finalizeBuilds`, héros
  2000001, casque + armure Swiftness 6★ contre un casque sans set à +4 SPD) : vitesse 141 → 282 avec le réglage,
  un Min SPD que seul Swiftness atteint passe réglage actif et rend `[]` coupé, même CP pour le même build (SOLVE et
  SOLVE CP), Score plus haut, colonne Current = fiche du solve ; réglage coupé, chaque fiche = `computeFinalStats` ;
  actif, un build sans set à PV perdus garde fiche et CP ; `sheetUpperBound` avec et sans la fraction. Mis à jour :
  `settings.test.ts`, `settingsPanes.test.ts`, `reforgeDefaults.test.ts` (six réglages au Reset, `appliesNextSolve`),
  `transfer.test.ts` (la clé dans la sauvegarde). `stat-locks` verts (aucune fiche hors réglage ne bouge).
  `npm run typecheck` : `> tsc --noEmit` (renderer, dernier workspace, sans erreur) ; `npm test` : `Tests  1385
  passed (1385)` (renderer ; core 183, desktop 273). `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, les six
  d'avant.
- ⏳ Sevih : en jeu, un héros en Swiftness à 50 % de PV, comparer sa SPD de combat à celle de l'Optimizer réglage
  actif (vérifie au passage le routage par le taux de buff de vitesse) ; idem, si l'occasion se présente, l'ATK d'un
  porteur de Revenge.

### 🐛 Solveur : un Min et un Max sur la même stat ne vident plus les résultats sous Top % (G145) (2026-11-26)
- ✅ **Pourquoi.** Signalé par Sevih le 26/11 sur la 2.2.0 : Max SPD 164 seul → des builds à 162 ; Min SPD ≤ 162
  et Max 164 → aucun build ; la même recherche à Top % = 100 (sans élagage) en trouve. Le filtre final n'y est pour
  rien (`passesSpecs`, vitesse entière, comparaison exacte) : c'est l'élagage par budget de combinaisons. Dès qu'une
  stat portait un Min, `keepTopUnion` partageait le budget de chaque emplacement entre l'objectif et un floor scorer
  par stat bornée en Min, qui garde les pièces les plus fortes sur cette stat : l'objectif ne gardait plus que la
  moitié de ses pièces, les pièces les plus rapides faisaient dépasser le Max, et les combinaisons de la fourchette,
  venues de la seconde moitié de la tranche de l'objectif, étaient perdues.
- ✅ **Comment.** Un floor scorer n'est plus engagé que s'il sert (`precomputeContext`, `lib/solver/engine.ts`). Le
  prune garde d'abord la seule tranche de l'objectif (`keepTopUnion` sans scorer, donc `keepTopN`), puis majore la
  fiche sur cette tranche avec le nouveau `sheetUpperBound` (exporté) : chaque entrée de bucket (`pieceBucketAdds`)
  à son maximum par emplacement, sommée sur les emplacements ; la part Talisman + EE au mieux de leurs gemmes
  serties, ou de leurs mains plus les `gemSlots` plus fortes gemmes du pool sur chaque entrée (base et paliers du
  Talisman, plus les slots de l'EE : l'allocation, celle qui sert les Min comprise, choisit parmi elles) ; le
  meilleur bonus de set (un 4-pc, ou deux 2-pc de sets distincts, sur les sets et niveaux de set des pools armor,
  `computeSetBonuses` sur une breakthrough représentative par niveau et par emplacement) ; les buffs de team
  entiers. Toute stat de la fiche est croissante dans chaque entrée (l'argument de `pruneDominatedForCp`), donc
  aucun build de la tranche ne dépasse la borne. Un Min sous la borne (ou sur une clé que la fiche ne porte pas)
  engage son floor scorer ; la tranche de l'objectif rétrécit alors, et les Min restants sont revérifiés sur les
  pools recoupés, jusqu'à stabilité (au plus un tour par Min). Tous les Min hors de portée au premier tour → les
  pools exacts d'avant ; sans Min, rien ne change. Le budget tient : chaque passe est un `keepTopUnion` sur les
  mêmes `keeps`, ∏ ≤ `COMBO_BUDGET * (topPct / 30)`. Le gem pool (`buildGemPool`) est construit avant l'élagage au
  lieu d'après, sans autre changement ; le score CP par pièce est mémoïsé par slot (un slot peut être reclassé).
  Log `gs.debug.solver` : `min-floor-scorers` (les stats engagées).
- ✅ **Écart avec la piste du lot.** La borne compte les sets et les gemmes : sans eux ce n'est pas une borne haute
  (un build Speed 4-pc à 162 aurait une borne sans set sous 162, le floor scorer resterait engagé, et le bug avec).
- ✅ **Invariants.** Ajouter un Min que les résultats sans lui respectent laisse les pools tels que sans lui (un de
  ces résultats est dans la tranche, la borne atteint donc le Min). Un Min que la tranche n'atteint pas, même
  majorée, engage son scorer comme avant. Zone grise restante : borne atteinte sans qu'aucun build réel de la
  tranche n'atteigne le Min (deux entrées maximisées par des pièces différentes, un set qui ne se forme pas avec les
  meilleures pièces, des gemmes que deux Min se disputent) → le scorer n'est pas engagé et ce Min peut rester
  vide là où l'ancien partage l'aurait servi ; l'écart est celui de la majoration, faible sur les stats additives
  (SPD, EFF, PEN…), plus large sur ATK / DEF / HP (flat et % portés par des pièces différentes).
- ✅ **`pinPieceUids`.** Reste utile, pas touché : un Min posé depuis une cellule n'engage plus de scorer dans le
  cas courant (la ligne vient de la tranche de l'objectif), mais l'engage encore quand la ligne venait de pièces
  qu'un scorer avait gardées (un autre Min engagé, ou ce Min déjà hors de portée de l'objectif) ; le recoupage peut
  alors toujours couper une pièce de la ligne. Le commentaire « a Min halves the objective's slice » au-dessus de
  `pinOf` ne vaut plus que pour ces cas-là.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (rétention des mins, épinglage de la ligne d'une cellule).
- ✅ **Tests.** Nouveau `pruneMinMax.test.ts` (5), moteur réel sur le contrat réel (`precomputeContext` →
  `solveChunk` → `finalizeBuilds`) : inventaire synthétique (par slot A = la meilleure ATK sans SPD, B = un peu
  moins d'ATK + 3 SPD, F = peu d'ATK + 11 SPD ; Top % 0.00025 → 2 pièces par slot), en SOLVE avec priorité et en
  SOLVE CP : Max seul → all-B dans la fourchette ; Min = vitesse d'all-B + le même Max → les mêmes builds (rouge
  avant le correctif dans les deux modes : 0 build) ; Min que seul le floor scorer atteint (vitesse d'all-F), seul
  puis avec un Max → all-F trouvé et dans la fourchette ; `sheetUpperBound` sur des pools Speed 4-pc BT4 = la
  meilleure vitesse exacte (sans les sets, en dessous). `cpPrune.test.ts` (le min que seul le floor scorer garde)
  et `cellThreshold.test.ts` inchangés et verts. `npm run typecheck` : `> tsc --noEmit` (renderer, dernier
  workspace, sans erreur) ; `npm test` : `Tests  1370 passed (1370)` (renderer ; core 183, desktop 273).
  `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, les six d'avant.
- ⏳ Sevih : rejouer Min SPD 162 + Max 164 à son Top % habituel sur le héros du signalement (et Max 164 seul pour
  comparer : les builds à 162 ou plus doivent être les mêmes).

### ✨ Teams : la main stat des Talismans des autres membres comptée dans les stats d'un membre, non cumulable (G144) (2026-11-21)
- ✅ **Pourquoi.** Demande de Sevih du 21/11 : la main stat du Talisman s'applique à toute la team et n'est pas
  cumulable. G143 empêchait deux membres d'avoir la même ; la fiche d'un membre ignorait encore les Talismans des
  autres, donc ses stats, ses bornes et son Score en contexte de team sous-estimaient ce qu'il a en combat.
- ✅ **Vérifié dans la donnée du jeu (point 0).** Les mains de Talisman sont des `BuffTemplet`
  `BID_ITEM_STAT_OOPARTS_<stat>_<4|5|6>` (IOT_BUFF de `ItemOptionTemplet`, `resolveBuffMain`) : `Type:
  BT_STAT_PREMIUM`, **`TargetType: MY_TEAM`**, `IsEquip` / `IsEquipBuff: True`, `BuffCreateType: PASSIVE`,
  `TurnDuration: -1`, `StackCount: 1`, `IsIDOverlap: False`, et un **`PriorityGroup`** propre à la stat (1 ATK%,
  2 DEF%, 3 HP%, 4 CHC, 5 CHD, 6 DMG Reduction, 7 DMG Increase, 8 EFF, 9 RES ; aucun autre buff du jeu n'utilise
  ces groupes) avec un **`PriorityLevel`** qui croît avec la valeur (4★ 1, 5★ 2, 6★ de +0 à +10 : 3 à 13). Côté
  client, `CBuff` (création d'un buff) : quand `PriorityGroup != 0`, `FindBuffByPriorityGroup` cherche le buff du
  même groupe déjà porté ; si son `PriorityLevel` est **≥** à celui du nouveau, le nouveau est refusé
  (`FAIL_10`), sinon l'ancien est retiré. Donc : toute l'équipe, non cumulable, **le plus fort l'emporte** (à
  égalité de niveau, donc de valeur, le premier reste : même effet). En combat, `CCharacterBattle.Initialize`
  retire de la fiche du héros ses propres buffs premium `MY_TEAM` (`RemoveStatPremiumTeamBuff`) : ma lecture est
  qu'ils sont alors posés comme buffs passifs sur toute l'équipe, par ce même `CBuff` (création non suivie
  jusqu'au bout dans le dump), donc que son propre Talisman est soumis à la même règle (max). Les deux chemins
  nourrissent les mêmes seaux de CalcFinalStat (`SetBuffValue` / `SetBuffPremiumValue` : `BuffValue` en
  `OAT_ADD`, `BuffValueRate` en `OAT_RATE`), la même étape que la main de son propre Talisman.
- ✅ **CP (vérifié comme au point 0) : les buffs de team n'y sont pas.** `CFormula.CalcBattlePower` lit
  `CCharacterData` (`_Data.Atk`, …), dont les buffs premium viennent du seul `SkillManager` du héros
  (`InitStatPremiumBuff`, ses propres équipements et passifs), et le CP d'un deck
  (`CCharacterDeck.GetAvgLevelAndBattlePower`) est la somme des CP des membres, sans buff croisé (seul l'écran
  tactique du PvP temps réel ajoute un aperçu, `AddPreviewStatPremiumBuff`). Le mode SOLVE CP ne les compte donc
  pas : seules les stats, les bornes et le Score les comptent.
- ✅ **Règle.** En contexte de team (Optimizer ouvert sur un membre, Build team), la fiche calculée d'un membre
  ajoute la main stat du Talisman RETENU par chacun des AUTRES membres, avant comme après, à la valeur de la pièce
  (sa `main`, résolue par `resolveBuffMain` au niveau d'enchantement du Talisman : réutilisée, pas recalculée).
  Une par stat, la plus forte (le premier dans l'ordre de la team à égalité) ; puis, par combinaison, max(team,
  son propre Talisman) sur cette stat. C'est une entrée fixe du solve : elle change ses stats, ses bornes et son
  Score, pas son pool (ni l'élagage) ni son CP. Hors contexte de team, rien ne change (champ absent, mêmes
  additions dans le même ordre).
- ✅ **Comment.** `teamTalismanBuffs(team, heroUid, pieces)` (`lib/teams/teams.ts`, pur) : les mains (non
  combat-only, `source: "option"`, celles de `mainStatKeysOf`) des Talismans retenus par les autres membres
  (`talismanOf` de G143 : membre sans build, slot vide et Talisman sorti de l'inventaire n'apportent rien), une
  entrée par clé de stat avec le membre qui l'apporte. Côté fiche, `composeBuild.ts` : `teamBuffTopUp(buffs,
  talisman)` (ce que la team ajoute au-dessus du Talisman du membre : valeur − sa main sur la même clé, si
  positif), `teamBuffBucketAdds` (ces ajouts routés par `forEachMainAdd`, extrait tel quel de `forEachPieceAdd` :
  un buff en pourcentage va dans `buffPct`, un plat dans `buffFlat`, comme la main du Talisman) et
  `computeFinalStatsInTeam` (la même chose sur des pièces). Le fil, celui de G139 à G143 : `TeamContext.talismanBuffs`
  (`teamContextOf`) et `MemberSolveRequest.talismanBuffs` (`runTeamBuild`, sur la copie de la team du passage) →
  `teamSolveScope` (`SolveScope.teamTalismanBuffs`, sans le membre) → `solveArgsOf` (`SolveInputs.teamTalismanBuffs`,
  absent quand vide ; pas dans l'estimation, aucun pool n'en dépend) → `SolveArgs` / `SolveRequest` (relayé par
  l'orchestrateur au solve) → `solveChunk` (`engine.ts`) : un `BucketAdds` par Talisman du pool, appliqué en
  dernier par `fillCombo` (donc compté partout dans la boucle : bornes, Score, ratings, logique de cap de crit
  des gemmes) ; le CP passe par `cpOf`, qui recompose la combinaison sans eux (`fillOwn`, mêmes additions dans le
  même ordre que hors team, avec le delta de gemmes de la fiche retenue, suivi par `fsDelta` ; l'arbitrage CP de
  l'allocation de gemmes de SOLVE CP le prend aussi). `finalizeBuilds` ne peut plus refaire le CP depuis la fiche
  stockée (elle compte la team) : en SOLVE, la boucle le calcule pour tout build qui peut entrer dans le tas
  (`TopKHeap.admits`, la condition nécessaire de `push`), `finalizeBuilds` le saute alors. Coût : une
  recomposition par build admis en SOLVE, par combinaison en SOLVE CP, en contexte de team avec buffs seulement.
- ✅ **Affichage.** Bannière de l'Optimizer en contexte de team : « Team talismans: ATK% +15% (Akarie), CHD
  +12% (Maxie) » (`talismanBuffsNotice`, `lib/teams/teamContext.ts`, libellés par `statLabelFor`), l'infobulle dit
  la règle et que le CP ne les compte pas. Les stats des résultats (table, cartes, Compare, Current → Projected)
  viennent du moteur et les incluent ; la colonne Current de la fiche (« Current → Projected », Compare « Current
  loadout ») les inclut aussi en contexte de team (`computeFinalStatsInTeam`, sinon le delta aurait montré le
  buff comme un gain), son CP reste celui de sa propre fiche. Onglet Teams inchangé : une ligne par membre garde
  le CP retenu du solve (`TeamBuild.cp`, sans buff de team).
- ✅ **Build team.** Au solve du membre N : les Talismans que le passage vient de retenir pour 1..N-1 et les
  Talismans retenus actuels de N+1..4 (`teamTalismanBuffs` sur `working`). Pas de second passage : un membre ne
  voit pas le Talisman qu'un suivant reçoit plus loin dans le même passage, seulement l'ancien (ou rien si le
  suivant n'avait pas de build). Ce que ça change : seulement le classement en Score et les bornes de ce membre
  (sa fiche au moment du solve), jamais son CP retenu ni ses pièces au-delà de ce choix ; un passage relancé
  remet les membres précédents en phase avec les Talismans des suivants.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (règle de l'onglet Teams, Optimizer en contexte, Build team,
  carte des fichiers), `docs/reference.md` + `wiki/Engine-Reference.md` (§1.6 avec les champs du jeu, index des
  tests), `wiki/Using-the-App.md`.
- ✅ **Tests.** `teams.test.ts` (39, +5) : `teamTalismanBuffs` (autres membres seulement, avant comme après, jamais
  le sien ; non cumul, la plus forte, le premier à égalité ; sans build, slot vide, Talisman disparu, main
  combat-only sans effet), `teamBuffTopUp` (ATK% 12 sous 15 → +3, 15 ou plus → rien, autre main ou sans Talisman
  → tout), `teamContextOf` et `talismanBuffsNotice`, `teamSolveScope` qui les pose sans le membre. Nouveau
  `teamTalismanBuff.test.ts` (3), sur le contrat réel avec des Talismans lus du fil (`parseGearPiece`,
  Executioner's Charm 6★ : main ATK% 12 à +0, 15 à +10, valeur portée par `teamContextOf`) et le solve complet
  (`teamContextOf` → `teamSolveScope` → `solveArgsOf` → `precomputeContext` → `solveChunk` → `finalizeBuilds`) :
  une borne d'ATK que seul le Talisman ATK% du membre 2 fait atteindre au membre 1 → tenue en team, aucun build
  hors team, même build, Score plus haut, CP identique en SOLVE et en SOLVE CP ; non cumul avec son propre
  Talisman (ATK% 12 sous les 15 de la team → fiche identique à celle d'un Talisman à 15 hors team, CP de sa propre
  fiche). Vérifié rouge sans les ajouts de `fillCombo` (2 tests) et avec le CP lu sur la fiche de team (2 tests).
  `buildTeam.test.ts` (+1) : le membre 2 voit le Talisman tout juste retenu du 1, le 1 l'ancien du 2, le 4 ceux
  des trois autres. `teamSolver.test.ts` : `teamTalismanBuffs` dans la requête, sans le membre, absent quand vide.
  `teamSession.test.ts` (+1) : la ligne de la bannière (rendu), le champ dans le solve, filtres du membre intacts,
  ni ligne ni champ sans buff. `npm run typecheck` : `> tsc --noEmit` (renderer, dernier workspace, sans erreur) ;
  `npm test` : `Tests  1365 passed (1365)` (renderer ; core 183, desktop 273). `npm run lint` : `✖ 6 problems (0
  errors, 6 warnings)`, les six d'avant.
- ⏳ Sevih : sur une vraie team (par exemple un membre avec un Talisman ATK% et un autre avec un CHD), composer la
  team en jeu et comparer les stats d'un membre dans le combat (fiche en combat, team composée) à celles de
  l'Optimizer en contexte de team (bannière « Team talismans: … », colonne Projected du build porté) ; le CP de
  l'écran de team du jeu doit rester celui de l'Optimizer. Laissé, hors périmètre : l'élagage des pools (Top % <
  100) ne connaît pas les buffs de team (un Talisman ATK% plus faible que celui d'un autre membre y garde sa
  valeur hors team), pas plus que l'infobulle « pourquoi cette pièce ? » de la bande (fiche du héros seul) ; les
  autres effets de team (sets, EE, passifs) ne sont pas modélisés.

### 🔮 Teams : une main stat de Talisman par team, les membres précédents l'emportent (G143) (2026-11-21)
- ✅ **Pourquoi.** Demande de Sevih du 21/11 : « la mainstat du talisman s'applique à la team et n'est pas
  cumulable, donc il faut éviter d'avoir 2 persos dans la team avec un talisman qui a la même main stat ». Jusqu'ici
  rien ne l'empêchait : deux membres pouvaient retenir chacun un Talisman ATK%, dont un ne sert à rien.
- ✅ **Règle.** Même logique d'ordre que les pièces de G139 : en contexte de team, le pool de Talismans d'un membre
  écarte les Talismans dont la main stat est celle du Talisman RETENU par un membre placé AVANT lui ; le membre 1 a
  le choix libre, le 2 ne peut pas prendre la main stat du 1, etc. Build team applique la même règle avec les
  Talismans que le passage vient de retenir (jamais l'ancien build d'un suivant). Hors contexte de team, rien ne
  change.
- ✅ **La clé.** Celle de l'Optimizer pour le slot Talisman, sans seconde notion : `mainStatKeysOf`
  (`lib/solver/builderFilters.ts`, extrait tel quel du filtre `allow` de `precomputeContext`, qui l'utilise
  désormais) = les `stat` des mains `source: "option"` non combat-only, celles que `mainPicks` / `mainExcludes`
  comparent. Elle sépare la valeur fixe du pourcentage (`atk` / `atkPct`), mais les Talismans du jeu n'ont qu'une
  main parmi neuf, toutes en clés distinctes (contrat `data/derived/` : ATK%, DEF%, HP%, CHC, CHD, EFF, RES, DMG
  Increase, DMG Reduction ; aucune ATK fixe) : la clé ne confond ni ne sépare rien en pratique.
- ✅ **Comment.** `reservedTalismanMains(team, heroUid, pieces)` (`lib/teams/teams.ts`, pur) : stat → membre
  précédent dont le Talisman retenu la porte (le premier gagne) ; le Talisman d'un build est la pièce de slot
  `ooparts` lue dans la carte des pièces de l'inventaire (`TeamPieces`), donc slot vide, membre sans build et
  Talisman sorti de l'inventaire ne réservent rien. Le fil, celui de G139 / G142 : `TeamContext.talismanMains`
  (`teamContextOf`, qui prend la carte des pièces, App la tient en `useMemo` sur l'inventaire) et
  `MemberSolveRequest.talismanMains` (`runTeamBuild`, `TeamBuildPass.pieces` posé par `useTeamBuild`) →
  `teamSolveScope` (`SolveScope.reservedTalismanMains`, nouveau type `TeamSolveRule` pour la règle) →
  `solveArgsOf` / `estimateArgsOf` (`SolveInputs.reservedTalismanMains`, tableau, absent quand vide) → `SolveArgs` /
  `SolveRequest` / `EstimateRequestMsg` (relayé par l'orchestrateur au solve et à l'estimation : ici la taille du
  pool change, l'estimation en a besoin) → `allow` de `precomputeContext` (`engine.ts`), qui écarte le Talisman et le
  compte avec les main stats exclues (`poolSizes.talisman.mainExcluded`, donc « n dropped: main stat excluded »
  quand le slot se vide). Les `mainExcludes` du membre ne sont jamais touchés.
- ✅ **Péremption.** `buildStaleness` gagne `talismanMainTaken` (stat, membre) : un build dont le Talisman porte une
  main stat réservée est PÉRIMÉ, la ligne dit « same talisman main stat as ‹héros› (member n) » à côté des autres
  raisons et cercle le Talisman d'ambre (infobulle « Same main stat as ‹héros›'s Talisman ») ; il sort de
  « + Worklist » par `teamWorklistPlan`, comme tout build périmé. Un Talisman lui-même repris par un membre
  précédent n'est dit qu'une fois (pièce reprise). `buildStaleness` et `teamWorklistPlan` prennent désormais la
  carte des pièces au lieu de l'ensemble des uids présents (`TeamsScreen` et `teamWorklistFor` la tenaient déjà) ;
  un appelant qui passe encore un `Set` est refusé à la compilation.
- ✅ **Bannière.** En contexte de team, la bannière de l'Optimizer ajoute, quand il y en a, « Talisman main stat
  taken by Akarie: ATK% » (`talismanMainsNotice`, `lib/teams/teamContext.ts` ; une part par membre précédent, stats
  par `statLabelFor`), l'infobulle explique la règle.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (règle des pièces, Optimizer en contexte, Build team, carte des
  fichiers), `docs/reference.md` + `wiki/Engine-Reference.md` (§1.6 et index des tests), `wiki/Using-the-App.md`.
- ✅ **Tests.** `teams.test.ts` (34, +9) : main stats réservées (précédents seulement, jamais les suivants ni le
  sien, le premier gagne ; sans build, slot vide, Talisman disparu, build sans Talisman sans effet), péremption par
  main stat avec le membre, réordonnancement qui rend périmé le nouveau second et frais le nouveau premier, Talisman
  précédent disparu sans raison, Talisman repris compté une fois, « + Worklist » qui l'écarte, `teamContextOf` et
  `talismanMainsNotice`, `teamSolveScope` qui pose les main stats sans toucher aux `mainExcludes`. Nouveau
  `teamTalismanMain.test.ts`, solve complet sur le contrat réel (`teamContextOf` → `teamSolveScope` → `solveArgsOf`
  → `precomputeContext` → `solveChunk` → `finalizeBuilds`, comme `teamGemPool.test.ts`) : Talisman CHD retenu par le
  membre 1 → le meilleur Talisman du membre 2 (CHD, priorité CHD) sort, il reçoit le DEF%, `poolSizes.talisman`
  `{ hit: 1, mainExcluded: 1 }`, `mainExcludes` vides ; DEF% au membre 1 → le membre 2 prend le CHD ; le membre 1 a le
  choix (vérifié rouge sans la garde de `allow`). `buildTeam.test.ts` (+1) : le membre 2 ne reçoit pas la main stat
  que le passage vient de retenir pour le 1, l'ancien Talisman ATK% du 2 ne compte pas pour le 1. `teamSolver.test.ts`
  : `reservedTalismanMains` dans la requête, absent quand vide. `teamSession.test.ts` (+1) : la ligne de la bannière,
  le champ dans le solve, filtres du membre intacts. `teamsScreen.test.ts` (+1) : rendu statique de la ligne
  périmée (raison, Talisman cerclé, « + Worklist (1) »). `npm run typecheck` : `> tsc --noEmit` (renderer, dernier
  workspace, sans erreur) ; `npm test` : `Tests  1355 passed (1355)` (renderer ; core 183, desktop 273). `npm run
  lint` : `✖ 6 problems (0 errors, 6 warnings)`, les six d'avant.
- ⏳ Sevih : Build team sur une team dont deux membres prenaient le même Talisman ATK% → le second reçoit une autre
  main stat ; avant de relancer, sa ligne dit « Stale — same talisman main stat as ‹membre 1› (member 1) ».
  Laissé, comme pour l'exclusion de pièces de G139 : « Keep current » verrouille le Talisman porté sans passer par
  le filtre, il peut donc garder une main stat réservée (le build sortira alors périmé). Hors périmètre : modéliser
  l'effet de team du Talisman (la main stat d'un membre appliquée aux autres dans leurs stats calculées).

### 💎 Teams : les gemmes des pièces retenues par les autres membres sortent du gem pool d'un membre (G142) (2026-11-21)
- ✅ **Pourquoi.** Constat de relecture du 21/11 : en contexte de team, `teamSolveScope` passe `equippedScope: "all"` et
  `buildGemPool` (`lib/solver/gems.ts`) comptait les gemmes serties dans le Talisman et l'EE de n'importe quel héros, y
  compris dans les pièces RETENUES par un autre membre. Les pièces retenues par un membre précédent sortaient bien du
  pool de pièces (`memberExclusion`), pas leurs gemmes : le membre 2 pouvait se voir allouer une gemme du Talisman
  retenu par le membre 1, ce que la team ne peut pas tenir.
- ✅ **Règle.** Celle de Sevih pour les pièces, étendue aux gemmes : en contexte de team, les gemmes serties dans une
  pièce d'un build retenu par un AUTRE membre, précédent ou suivant (le build retenu d'un membre est à lui), ne
  comptent pas dans son gem pool, quel que soit le porteur de la pièce, le membre lui-même compris ; celles de tout
  autre héros, hors team, comptent (scope `all`). Hors contexte de team, rien ne change.
- ✅ **Comment.** `reservedGemPieces(team, heroUid)` (`lib/teams/teams.ts`, pur) : les pièces des builds retenus par
  les autres membres (`buildPieces`, slot vide ignoré), jamais celles du membre. `GemPoolOptions.reservedPieceUids`
  (nouvelle option, seul ajout à `gems.ts`) : `buildGemPool` saute ces pièces avant la règle du propriétaire. Le fil :
  `TeamContext.gemReserved` (`teamContextOf`) et `MemberSolveRequest.gemReserved` (`runTeamBuild`, sur la copie de la
  team que tient le passage) → `teamSolveScope` (`SolveScope.gemReservedPieceUids`) → `solveArgsOf`
  (`SolveInputs.gemReservedPieceUids`, sérialisé en tableau, absent quand vide) → `SolveArgs` / `SolveRequest` (champ
  `gemReservedPieceUids`, relayé par l'orchestrateur au solve et à l'estimation) → `precomputeContext`
  (`engine.ts`). L'Optimizer (`useSolverSession.ts`) le passe à son solve ; l'estimation pré-solve n'en a pas besoin
  (elle ne rend que la taille des pools de pièces) et reste inchangée.
- ✅ **Build team.** Lecture littérale de « précédent ou suivant » : au solve du membre N, le gem pool écarte les gemmes
  des builds que tiennent alors les autres membres, ceux que le passage vient de retenir pour 1..N-1 ET les builds
  précédents de N+1..4 (pas encore rebuildés). C'est plus prudent que nécessaire pour les suivants (leur ancien build
  sera remplacé), mais toujours tenable par la team.
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (scope du gem pool, règle des pièces de l'onglet Teams, Optimizer
  en contexte, Build team) ; index des tests de `docs/reference.md` et `wiki/Engine-Reference.md` (`solver.test.ts`
  125, `teams.test.ts` 25, `buildTeam.test.ts`, `teamSolver.test.ts`, nouveau `teamGemPool.test.ts`).
- ✅ **Tests.** `solver.test.ts` : `buildGemPool` avec et sans `reservedPieceUids` (gemmes d'un autre membre, de l'EE
  libre et du héros lui-même écartées, celles d'un héros hors team gardées, ensemble vide = sans l'option).
  `teams.test.ts` : `reservedGemPieces` (autres membres seulement, avant et après, jamais le membre lui-même ; slot
  vide `""` / `"0"` et membre sans build sans effet), `teamContextOf` porte `gemReserved`, `teamSolveScope` le pose
  (et ne touche pas le scope hors team). `buildTeam.test.ts` : les gemmes réservées de chaque membre au fil du passage.
  `teamSolver.test.ts` : `gemReservedPieceUids` dans la requête, absent quand vide. Nouveau `teamGemPool.test.ts`,
  solve complet sur le contrat réel (`teamContextOf` → `teamSolveScope` → `solveArgsOf` → `precomputeContext` →
  `solveChunk` → `finalizeBuilds`) : une borne de CHD que seule la gemme du Talisman retenu par le membre 1 atteint →
  aucun build pour le membre 2 ; la même gemme sur le Talisman d'un héros hors team → sertie, borne tenue (vérifié
  rouge sans la garde de `buildGemPool`). `npm run typecheck` : `> tsc --noEmit` (renderer, dernier workspace, sans
  erreur) ; `npm test` : `Tests  1342 passed (1342)` (renderer ; core 183, desktop 273).
- ⏳ Sevih : en jeu, une team dont le membre 1 retient un Talisman serti de gemmes utiles au membre 2 → « Optimize → »
  du membre 2 ne les lui propose plus (Build team pareil). Hors périmètre, non touché : le libellé du scope grisé
  (`TEAM_SCOPE_LOCK`) et la bannière de l'Optimizer ne parlent que des pièces ; une gemme allouée au membre 1 depuis
  le Talisman d'un héros hors team reste offerte au membre 2 (la règle porte sur les gemmes serties dans les pièces
  retenues, pas sur l'allocation de gemmes des builds).

### ⚡ Build team : chaque membre d'une team buildé dans l'ordre, avec ses filtres, annulable (G140) (2026-11-21)
- ✅ **Pourquoi.** Demande de Sevih du 21/11 : « build la team facilement et rapidement ». Après G139, chaque membre
  se buildait à la main (Optimize →, SOLVE, Use for team), quatre allers-retours par team, à refaire dans l'ordre dès
  que le build d'un membre changeait.
- ✅ **Le passage.** « Build team » sur la carte d'une team (`screens/teams/TeamsScreen.tsx`) lance `runTeamBuild`
  (`lib/teams/buildTeam.ts`, pur, solve et reco injectés) : membre 1, puis 2, 3, 4, chacun avec SES filtres et SON
  mode (celui de son build retenu, Score sans build), sous la règle de pièces de G139 appliquée à la copie de la team
  que tient le passage — `memberExclusion` y voit les builds que ce même passage vient de retenir, donc le membre 3 ne
  reçoit ni les pièces du 1 ni celles du 2 tout juste retenues. Le meilleur résultat (le premier dans l'ordre de tri
  du mode, celui de l'orchestrateur) devient le build retenu (`teamBuildOf`, extrait de « Use for team » qui passe
  désormais aussi par lui). Tous les membres sont rebuildés, dans l'ordre. Chaque résultat est appliqué à la liste
  vivante dès qu'il arrive (App : `updateTeam` + `retainBuild`), un Cancel garde donc ce qui est retenu.
- ✅ **Membre sans résultat.** Il repasse à « no build » (`clearBuild`, nouveau dans `teams.ts` : son ancien build
  éventuel est retiré, lecture de « garde no build » et de « il n'a rien pris ») et sa ligne dit « No build — ‹la
  raison› » tant qu'il n'a pas de build ; le passage continue, l'exclusion des suivants ne change pas. La raison est
  celle de la table vide de l'Optimizer, extraite sans changement (`lib/solver/emptyReason.ts` : `deadSlotsReason`,
  que `BuilderScreen` utilise maintenant à la place de son calcul en ligne, puis `emptySolveReason` : emplacement
  vidé par les filtres, « Allow broken sets », sinon « No build passes the filters ») ; un solve en échec donne
  « Solve failed: ‹message› », un héros sorti du roster « No longer in the roster ». Les raisons vivent dans la
  session (pas dans `gs.teams`) et repartent de zéro au passage suivant de la team.
- ✅ **Mode et priorité.** Choix d'interprétation : la règle de SOLVE de l'Optimizer s'applique (`solveDecision`,
  comme un « Optimize → » + SOLVE en contexte de team) — en Score sans priorité, les poids de la reco du héros
  (`fetchReco` + `recoPriorityOf`) deviennent sa priorité, écrite dans les filtres du membre ; sans poids de reco (ou
  sur un fetch en échec) le membre est résolu au CP pour ce passage, son build retenu porte le mode CP (comme « Use
  for team » après le repli de l'Optimizer, qui retient `lastSolveMode`), et le toast le dit. Sans cela, un membre
  neuf (filtres vierges) aurait été classé au hasard (score nul partout).
- ✅ **Pendant le passage.** La ligne du membre en cours dit « Solving… », « Cancel » remplace le bouton et arrête
  APRÈS le solve en cours (« Stopping after this member… » ensuite) : ce qui est retenu reste retenu, les membres non
  atteints gardent leur ancien build (marqué périmé par la règle habituelle s'il l'est). Un seul passage à la fois
  dans l'app, aucun pendant un solve de l'Optimizer : `BuilderScreen` signale son état de solve à App
  (`onSolvingChange`, remis à faux au démontage) ; le bouton est grisé, la raison au survol
  (`buildTeamBlockedReason` : « ‹team› is being built — one team at a time », « A solve is running in the Optimizer —
  wait for it or cancel it », données en chargement, team vide). Le passage est tenu par App
  (`screens/teams/useTeamBuild.ts`), il continue si l'on quitte l'onglet Teams (qui se démonte). À la fin, un toast
  (`teamBuildNotice`) : « GR PCU Ep1 built — 3/4 members · no build: Maxie », plus les membres passés au CP et, après
  un Cancel, « cancelled before Roxie, Vlada (previous builds kept) ».
- ✅ **Même orchestrateur, sans logique dupliquée.** `lib/teams/teamSolver.ts` (`createTeamSolver`) pose les solves
  d'un passage sur `SolverOrchestrator`, en promesses (meilleur résultat, ou raison) : même requête que l'Optimizer —
  `solveArgsOf` / `estimateArgsOf` (`lib/solver/solveArgs.ts`) sont extraits de `useSolverSession`, qui les utilise
  pour le solve et l'estimation sans changer ce qu'il envoie (mêmes champs, épingle seulement si non vide) —, sous
  `teamSolveScope` (scope all, exclusion du membre, ni rang ni claim ni hold ni preset visé), avec le `topN` / `topK`
  de Settings › Solver et le nombre de workers que l'orchestrateur lit lui-même (`resolveWorkerCount`). Une instance
  par passage, créée à son début et libérée à sa fin : celle de l'Optimizer appartient à son écran (créée au premier
  SOLVE, détruite avec lui ou au changement de nombre de workers), la partager aurait changé son cycle de vie ; la
  garde ci-dessus empêche qu'un passage démarre pendant qu'elle cherche. Le module est chargé au premier passage
  (`import()`), le moteur ne rejoint pas le chunk d'App.
- ✅ **Tests.** `apps/renderer/test/buildTeam.test.ts` (13) : ordre des solves et meilleur résultat retenu, exclusion
  cumulée (membre 3 sans les pièces du 1 ni du 2 tout juste retenues, ni les anciens builds), membre sans résultat
  repassé sans build avec sa raison et qui n'exclut rien (le suivant reprend son ancienne pièce), Cancel pendant le
  membre 2 (1 et 2 retenus, 3 et 4 inchangés, à l'identique), mode par membre et ses propres filtres, règle de la reco
  (poids écrits, sinon CP), toast, raison du bouton grisé, raisons de solve vide ; rendu statique de la carte au
  repos, pendant un passage (Solving… sur la ligne du membre en cours, Cancel, Stopping), grisée (Optimizer en solve,
  autre team) et après (« No build — ‹raison› », les autres membres sans build gardent leur invite).
  `teamSolver.test.ts` (2) : la requête passée au faux orchestrateur (scope all, exclusion, topN / topK, sans épingle,
  ni rang ni claim ni hold), meilleur résultat, raison sur un emplacement vidé, échec, héros disparu sans solve,
  dispose. `teamSession.test.ts` (+1) : l'Optimizer signale son état de solve. Les tests de l'Optimizer
  (`builderScreenState`, `teamSession`, `cellThreshold`, `orchestratorFlow`) passent inchangés sur l'extraction.
  `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer), sans erreur. `npm test` : core `Tests  183 passed
  (183)`, renderer `Tests  1338 passed (1338)`, desktop `Tests  1 failed | 272 passed (273)` — le même
  `game-client.test.ts` qu'à G139 et G141 (copie `apps/desktop/src/game-client.json` en retard sur outerpedia), hors
  lot. `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, les six d'avant. Docs : `docs/solver.md` +
  `wiki/Solver.md` (paragraphe « Build team », carte des fichiers), `wiki/Using-the-App.md`, `docs/reference.md` +
  `wiki/Engine-Reference.md` (§1.6, index des tests), `docs/architecture.md` + `wiki/Architecture.md`.
- ⏳ **À contrôler à l'écran par Sevih** (pas de banc graphique) : Build team sur « GR PCU Ep1 » → quatre builds sans
  pièce en commun, le 1er au moins aussi bon que son build seul (Optimize → + SOLVE, même mode) ; Cancel au milieu
  (le membre en cours finit, les suivants gardent leur build) ; puis « + Worklist ».
- ⏳ **Laissé.** Pendant un passage, le SOLVE de l'Optimizer n'est pas grisé (la consigne ne grise que « Build team ») :
  lancé quand même, il tourne sur son propre pool en même temps que le passage, plus lentement, sans mélange de
  résultats — à griser aussi si Sevih le veut. Les contrôles d'édition de la team (ordre, Remove, + Add hero) restent
  actifs pendant son passage : le passage suit l'ordre et les filtres du départ, et la règle de péremption signale
  ce qu'un réordonnancement en cours de route rendrait incohérent.

### 🎯 Min ≥ / Max ≤ depuis une cellule de résultat : la ligne reste, le solve repart à chaque geste (G141) (2026-11-21)
- ✅ **Pourquoi.** Signalé par Sevih le 21/11 : après un « Min ≥ » ou un « Max ≤ » posé par le clic droit d'une
  cellule de l'Optimizer, le nouveau solve ne rendait parfois plus aucun build, alors que le build de la ligne cliquée
  respecte forcément la borne ; et le solve ne semblait pas toujours repartir.
- ✅ **Cause 1, l'arrondi d'affichage.** `openCellMenu` (`screens/builder/ResultsTable.tsx`) posait la valeur imprimée
  (`roundDisplay` : entier dès 100, une décimale en dessous). Un build à 1 234,6 affiché 1235 donnait « Min ≥ 1235 »
  et s'excluait lui-même, un build à 1 234,4 affiché 1234 donnait « Max ≤ 1234 » (idem sous 100 : 54,26 → « Min ≥
  54,3 »). Sur le test du moteur réel ci-dessous : CHD 295,4 → « Max ≤ 295 », Dmg 26 236,7 → « Min ≥ 26 237 » (9
  résultats sans la ligne), et Min puis Max sur la même cellule donnait une bande vide (Dmg : 0 résultat). Correction :
  `cellThresholdBound(raw, bound)` pose la valeur imprimée quand elle garde la ligne (≤ brute pour un Min, ≥ brute pour
  un Max), sinon la valeur voisine à la même précision du côté de la ligne (1 234,6 → Min 1234, Max 1235 ; 54,26 → Min
  54,2) ; le menu continue d'afficher la valeur imprimée (`CellMenuCell.value`), la brute voyage dans `raw`. Choisi
  plutôt que la valeur brute : la borne reste lisible dans les popovers de filtres, à un cran d'affichage au plus de ce
  que le menu montrait. Le crit était déjà sur la même base : la cellule passe la valeur de la fiche (bornée à 100,
  l'excédent brut seulement en exposant), et le moteur compare `fs.critRate` de la fiche (`passesSpecs`,
  `serveMinFilters`) ; ratings et CP passent par le même arrondi.
- ✅ **Cause 2, l'élagage par budget (Top % < 100).** Sans aucun arrondi (ATK brute 3553, « Min ≥ 3553 »), la ligne
  disparaissait quand même : un Min ajoute un floor scorer, et `keepTopUnion` partage le budget du slot entre l'objectif
  et ce plancher, donc la tranche de l'objectif est coupée en deux et une pièce de la ligne tombait (helmet3 en SOLVE,
  helmet1 en SOLVE CP sur un Min de CHC). Décision de Sevih du 21/11 : épingler les pièces de la ligne cliquée pour le
  SEUL solve lancé depuis le menu Min/Max, par le mécanisme `pinUids` de `keepTopN` (celui de SOLVE CP pour
  l'équipement porté) ; les autres solves (bouton SOLVE, Filter…) restent inchangés, et un SOLVE relancé à la main plus
  tard avec la même borne peut de nouveau perdre la ligne. Mise en œuvre : `SolveRequest.pinPieceUids` (types.ts),
  relayé par `SolverOrchestrator.solve` (`SolveArgs.pinPieceUids`) et `startSolve(mode, pinPieceUids)`
  (`useSolverSession.ts`) ; dans `precomputeContext`, `pinOf(slot)` réunit ces pièces et la pièce portée de SOLVE CP,
  dans les trois branches de l'élagage (priorité, CP, magnitude, cette dernière n'épinglait rien jusqu'ici, et toujours
  rien hors de ce geste), et la dominance CP (`pruneDominatedForCp`) les rend si elle les a retirées (une pièce ajoutée
  par la tranche plancher pouvait dominer celle de la ligne). Coût : au plus une pièce de plus par slot, sur ce solve-là.
  Les autres chemins ont été écartés par le test : un Min ne change pas l'allocation de gemmes par défaut (la ligne passe
  `passesSpecs` sans `serveMinFilters`) et un Max (stat dans `noFill`) ne fait que baisser la stat bornée.
- ✅ **Relance.** Sur `HEAD`, dans le runtime de hooks de `builderScreenState.test.ts`, je n'ai reproduit aucun geste
  qui ne relance pas : le reducer rend toujours un nouvel objet, donc l'effet sur `filters` part même pour une borne
  identique. Mais la relance dépendait de l'identité de `filters` et d'un `pendingSolveRef` partagé avec le chemin de la
  reco ; et ce que Sevih voyait comme « ne repart pas » est le plus probablement le solve relancé qui revenait vide
  (cause 1). Rendue inconditionnelle : `setThresholdAndResolve` pose la borne et émet une requête `thresholdSolve`
  (`{ seq, mode, pins }`, `seq` incrémenté à chaque geste) ; l'effet sur cette requête lance `startSolve` dans le mode
  du dernier solve (SOLVE avant tout solve), une fois par geste, sur le rendu qui porte la nouvelle borne. Un changement
  de filtre ultérieur ne relance rien (plus rien n'est armé sur `filters`) ; `pendingSolveRef` ne sert plus qu'au SOLVE
  avec la priorité de la reco. Un geste pendant un solve le remplace (`orchestrator.solve` annule celui en cours).
- ✅ **Tests.** `apps/renderer/test/cellThreshold.test.ts`, sur le moteur réel (`precomputeContext` → `solveChunk` →
  `finalizeBuilds` → tri, `collapseTalismanVariants`, top-N comme l'orchestrateur) et le contrat réel (`data/derived/`) :
  inventaire déterministe de 5 pièces par slot, héros 2000001 ; SOLVE (avec une priorité) et SOLVE CP, à Top % 100 et
  élagués (Top % 0,2 sur ces petits pools, le rapport d'un vrai compte à Top % 60) ; lignes 2, 8 et 41 × ATK, CHD, CHC,
  Dmg, CP ; Min, puis Max sur la même ligne du nouveau tableau (le Min gardé), et Max seul → le build de la ligne est
  dans chaque re-solve ; plus les cas de `cellThresholdBound`. Il échoue avant la correction : avec la valeur imprimée,
  les cinq tests (dont « Dmg min+max → 0 résultat ») ; sans l'épingle, les deux cas élagués (ATK Min des lignes 8 et 41
  en SOLVE, CHC Min de la ligne 41 en SOLVE CP). `builderScreenState.test.ts` (« a cell's Min ≥ / Max ≤ re-solves once
  per gesture ») : relance dans le mode du dernier solve, bande et pièces de la ligne dans la requête, borne
  rating/CP par le même chemin, même borne deux fois → deux solves, aucun solve au changement de filtre suivant, un
  SOLVE manuel ensuite sans épingle, SOLVE avant tout solve, un geste pendant un solve → un seul solve de plus.
  `docs/solver.md`, `wiki/Solver.md` et `wiki/Using-the-App.md` mis à jour. `npm run typecheck` : dernière ligne
  `tsc --noEmit` (renderer), sans erreur. `npm test` : renderer `Tests 1322 passed (1322)`, core `183 passed` ;
  desktop `1 failed | 272 passed (273)`, déjà en échec sur `HEAD` et hors de ce lot : `game-client.test.ts` compare
  `apps/desktop/src/game-client.json` (client 1.4.19 du 20/10) à la copie locale d'outerpedia (1.4.22 du 20/11) ; la CI
  le saute (pas de checkout), `npm run data:sync` le réaligne.
- ⏳ Sevih : sur un vrai compte, clic droit Min puis Max sur une stat, le crit et le CP d'une ligne qui n'est pas la
  première → le solve repart seul et la ligne reste dans les résultats.
- ⏳ Hors lot : la copie `apps/desktop/src/game-client.json` en retard sur outerpedia (voir ci-dessus).

### 👥 Onglet Teams : une équipe par combat, membres ordonnés aux filtres propres, Optimizer en contexte de team, + Worklist (G139) (2026-11-21)
- ✅ **Pourquoi.** Demande du 21/11 : on ne buildait que globalement (le roster entier pris en compte : rangs des
  héros, pièces portées, presets du jeu, Worklist), alors que la composition et les builds changent pour presque
  chaque gros boss (World Boss, Dimensional Singularity, guild raid surtout ; deux compositions ce jour-là pour le
  guild raid, par exemple « GR planetary control unit epsilon 1 » avec Akarie, Maxie, Roxie et Vlada, chacune avec un
  build et des priorités propres à ce combat).
- ✅ **Modèle.** `lib/teams/teams.ts` (pur) : une team = un nom (1 à 40 caractères, rogné, `validTeamName`), 1 à 4
  membres (`TEAM_MAX_MEMBERS`) dans l'ordre, jamais deux fois le même héros (`addMember` rend `null` au cinquième et au
  doublon ; un héros peut être dans plusieurs teams), chacun avec son `SolverFilters` complet, parti de
  `filterDefaults(defaultReforgeMode, defaultRerollPotential)` et jamais lu ni écrit dans `gs.solver.heroFilters`, et son
  build retenu (`TeamBuild` : les 8 uids du résultat dans l'ordre du moteur, EE comprise s'il la porte, l'allocation de
  gemmes — pour que « + Worklist » liste les gemmes comme celui de l'Optimizer —, le mode, le CP et la date).
  Fonctions : `createTeam`, `renameTeam`, `defaultTeamName` (« Team N » libre), `addMember`, `removeMember`,
  `moveMember` (position bornée), `setMemberFilters`, `retainBuild`, `memberExclusion` (pièces exclues ∪ pièces des
  builds retenus des membres placés avant, jamais des suivants ; un slot vide n'exclut rien), `buildStaleness`
  (pièces disparues de l'inventaire, pièces reprises par un membre précédent, avec lui), `teamWorklistPlan`, et la
  liste (`addTeam` en tête, `removeTeam`, `updateTeam` qui rend la même liste sur un refus). Un build retenu par un
  membre précédent compte dans l'exclusion même s'il est lui-même périmé (lecture littérale de « les builds retenus
  des membres précédents »).
- ✅ **Stockage.** `lib/storage/teams.ts` sur `gs.teams` (localStorage), déclarée dans `lib/storage/keys.ts` :
  `backup: true`, fusion `list` par `id` où la team stockée gagne (comme les presets locaux), résumé « N teams », pas
  de prune au changement de données (le test du registre fixe les deux clés élaguées ; voir ⏳). Lecture tolérante :
  une team malformée est sautée ; dans une team, un membre malformé est sauté, un héros en double ou au-delà du
  quatrième écarté, un build malformé lu comme aucun. Filtres sérialisés comme `heroFilters.ts` : ses helpers sont
  exportés (`serializeFilters`, `deserializeFilters`, `SerializedFilters`), `cloneFilters` à la lecture. App recharge
  la liste après un import de sauvegarde (`onBackupImported`).
- ✅ **Onglet Teams.** `design/Shell.tsx` : `Tab` / `TABS` gagnent « Teams » entre Presets et Worklist (pas de compteur
  dans l'onglet : `counts.Teams` à `null`). `screens/teams/TeamsScreen.tsx`, chargé à la demande comme les autres
  écrans : en tête la phrase de l'onglet, le champ de nom et « + New team » (nom vide → « Team N ») ; état vide
  « No team yet » qui dit à quoi sert l'onglet ; une carte par team (la plus récente en tête) : nom et « Rename » en
  place, « n/4 », « + Worklist (n) » avec à côté (et dans son infobulle) les membres écartés et pourquoi (périmés,
  sans build, déjà équipés de leur build, sortis du roster), « Delete team » avec un second clic de confirmation
  (« Delete team? ») ; une ligne par membre : poignée ⠿ (glisser-déposer sur la ligne visée) et ▲ / ▼, position,
  portrait et nom, le build retenu (tuiles sur la grille du jeu avec la carte de pièce au survol comme Presets, une
  pièce disparue cerclée de rose, une pièce reprise cerclée d'ambre ; CP et « Solve Score / CP » ; badge « Stale —
  1 piece taken by Akarie (member 1) » ou « n pieces are no longer in your inventory »), « Optimize → » et « Remove » ;
  sous les membres « + Add hero » : le `HeroPicker` simple, héros déjà dans la team grisés et non choisissables
  (`design/HeroPicker.tsx` gagne `disabledUids` / `disabledTitle`, mode simple seulement), remplacé par « Team full
  (4 heroes) » à 4.
- ✅ **Optimizer en contexte de team.** App garde `builderTeam` (`{ teamId, heroUid }`) et le résout en
  `TeamContext` par `teamContextOf` (`lib/teams/teamContext.ts` : nom, place « 2/4 », filtres du membre, exclusion
  recalculée à chaque changement des teams ou des pièces exclues ; `null` si la team ou le membre a disparu).
  `BuilderScreen` : le contexte s'applique tant que le héros ouvert est le membre ; la source des filtres devient
  une clé (`hero:<uid>` ou `team:<id>:<uid>`, `prevSourceRef` remplace `prevHeroRef`) : entrer ou sortir du contexte,
  même sur le même héros, charge les filtres du membre (ou ceux du héros) et vide les résultats comme un changement
  de héros ; chaque changement de filtre va à `onTeamFiltersChange` (jamais à `heroFilters`). Bannière violette
  « Team: ‹nom› · ‹héros› (2/4) » et « ← Back to Teams ». `useSolverSession` passe solve et estimation par
  `teamSolveScope` : `equippedScope` forcé à `all`, `excludedPieceUids` = l'exclusion du membre, ni `presetHolds`,
  ni `worklistClaims`, ni rang de héros (`{}`), ni preset visé ; hors contexte, les entrées telles quelles. Options ›
  Equipped items : affiché sur All, grisé, la raison au survol (`scopeLock` de `BuilderToolbar` → `OptionsPanel`).
  « Use for team » à côté de « + Worklist » (build sélectionné) et dans le menu du clic droit d'une ligne
  (`ResultsTable` / `CellMenu` : `onUseForTeam`) retient le résultat pour le membre et ouvre l'onglet Teams. Changer
  de héros dans l'Optimizer quitte le contexte (`onLeaveTeam`) ; les « Optimize → » des autres écrans (Heroes,
  Presets, Gear, Worklist) le quittent aussi (`setBuilderTeam(null)`). Choix d'interprétation : passer simplement d'un
  onglet à l'autre puis revenir sur Optimizer le garde (l'Optimizer reste monté avec ses résultats), seul un lien
  « ouvrir l'Optimizer sur un héros » d'un autre écran le quitte. Hors contexte, l'Optimizer est inchangé.
- ✅ **+ Worklist.** `lib/teams/teamWorklist.ts` : `teamWorklistFor` fait une entrée par membre au build non périmé,
  comme le « + Worklist » de l'Optimizer (`diffBuildVsLoadout` + `worklistChangesFor`, gemmes comprises, nom et
  portrait du héros, `upg` vivant), et écarte les périmés, les sans-build, ceux qui portent déjà leur build et ceux
  sortis du roster ; App (`addTeamToWorklist`) les pousse par `upsertWorklistEntries` (chaque entrée remplace celle
  du héros ; la team arrive en tête de la Worklist, membre 1 d'abord) avec un seul toast,
  `teamWorklistNotice` : « Added to worklist — GR PCU Ep1 (4 heroes, 1 replaced) ». Rien n'est écrit dans le jeu.
- ✅ **Tests.** `apps/renderer/test/teams.test.ts` (23 : noms, ajout au-delà de 4 et doublon refusés,
  réordonnancement, exclusion = pièces exclues ∪ builds des précédents et pas des suivants, péremption par pièce
  disparue et par pièce reprise après réordonnancement, « + Worklist » qui écarte périmés et sans-build, entrées,
  ordre dans la Worklist, toast, `teamContextOf`, `teamSolveScope`, stockage : aller-retour avec `excludedHeroes` en
  Set, team et membre malformés sautés, clé au registre et dans la sauvegarde) ; `teamSession.test.ts` (7 : le
  `BuilderScreen` sur le runtime de hooks de `builderScreenState.test.ts` et un faux orchestrateur — en contexte,
  `equippedScope` « all », `presetHolds` et `worklistClaims` absents, rang vide, l'exclusion passée au solve ; hors
  team inchangé ; filtres du membre chargés, écrits au membre seulement ; scope grisé ; « Use for team » ; changer de
  héros quitte le contexte) ; `teamsScreen.test.ts` (5 : rendu statique vide, sans capture, une team de 4 avec un
  membre périmé, une team avec de la place, sélecteur aux héros grisés). Adaptés : `tabs.test.ts` (six onglets dans
  l'ordre, Teams compris), `headerU8.test.ts` (`counts.Teams`), `transfer.test.ts` (la clé `gs.teams` dans le jeu
  « toutes les clés sauvegardées »). `npm run typecheck` : sans erreur (dernière ligne `> tsc --noEmit`, renderer) ;
  `npm test` : core `Tests  183 passed (183)`, renderer `Tests  1313 passed (1313)`, desktop `Tests  1 failed | 272
  passed (273)` — l'échec est `test/game-client.test.ts` (« matches outerpedia's data/curated/game-client.json ») :
  le checkout outerpedia voisin porte un client plus récent (1.4.22, build 26798910, dump du 2026-11-20) que la copie
  `apps/desktop/src/game-client.json` (1.4.19), sans lien avec ce lot (aucun fichier desktop touché ; le test est
  sauté en CI faute de checkout, et `npm run data:sync` / le workflow quotidien recopie le fichier) ;
  `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, les six d'avant. Docs : `README.md`, `wiki/Home.md`,
  `wiki/Using-the-App.md` (six onglets, section « Teams — one team per fight », Equipped items figé, « Use for
  team », contenu de la sauvegarde), `wiki/FAQ.md` (sauvegarde), `docs/architecture.md` + `wiki/Architecture.md`
  (écrans), `docs/solver.md` + `wiki/Solver.md` (Options, Presets « entre Optimizer et Teams », section « Onglet
  Teams », carte des fichiers), `docs/reference.md` + `wiki/Engine-Reference.md` (§1.6 règle des pièces d'un
  membre, index des tests).
- ⏳ **À contrôler à l'écran par Sevih** (pas de banc graphique) : créer « GR PCU Ep1 » avec 4 héros, régler
  l'ordre (glisser et ▲ / ▼), « Optimize → » sur le 2e (bannière « Team: GR PCU Ep1 · ‹héros› (2/4) », Equipped items
  grisé sur All, pièces du build du 1er absentes des résultats, pièces d'un héros hors team proposées), « Use for
  team », retour sur Teams avec le build, puis « + Worklist » (un toast pour la team, entrées en tête de la Worklist).
- ⏳ **Laissé.** Les filtres des membres ne sont pas élagués à un changement de données (`gs.teams` hors
  `PRUNED_KEYS` ; le test du registre fixe la liste des clés élaguées) : un set ou un effet disparu d'un patch reste
  dans les filtres d'un membre jusqu'à son prochain chargement dans l'Optimizer (l'élagage des filtres vivants
  s'applique alors) — à ajouter si Sevih le veut. Le bouton qui builde toute la team d'un coup est G140.

### 🗂️ Sauvegarde : défaut Scrap normalisé après la fusion des filter sets Gear à l'import (G138) (2026-11-15)
- ✅ **Pourquoi.** Revue de code du 15/11 : à l'import d'une sauvegarde, un filter set Gear dont le nom existe déjà ici
  est écarté (`uniqueName` de la règle `list`), mais `gs.gear.scrap.default` (règle `value`) prenait sans condition
  les ids du fichier, ceux des sets écartés compris ; `scrapDefaultPresets` saute ces ids inconnus et Gear › Scrap
  retombait sur « Scrap candidates » sans message, alors que l'utilisateur a ici un set du même nom.
- ✅ **Comment.** `lib/storage/keys.ts` : le `normalize` d'une règle `value` reçoit un `MergeContext` (`merged(key)` :
  la valeur d'une clé telle que l'import la laisse pour une clé antérieure dans le registre, stockée sinon ;
  `incoming(key)` : celle du fichier), que les réglages ignorent. `normalizeScrapDefault` lit les filter sets Gear
  fusionnés (lisibles, `isReadableInventoryPreset`) et ceux du fichier : il garde l'id de l'intégré et ceux des sets
  fusionnés, remplace un id dont le set a été écarté pour son nom par l'id de mon set homonyme, écarte les autres ;
  rien de restant → `undefined`, donc la valeur stockée reste (compte 0, rien d'écrit). La clé suit déjà les filter
  sets Gear dans `STORAGE_KEYS` (commentaire mis à jour). `lib/storage/transfer.ts` : `applyBackup` tient la valeur
  fusionnée de chaque clé changée (`after`) et passe le contexte à `merge` → `mergeValue`. Effet assumé de la règle :
  un id du fichier qui ne nomme aucun set ici (fichier sans ses sets, set refusé à la lecture) n'est plus recopié ;
  il était de toute façon sauté à la lecture, et un défaut entièrement inconnu garde désormais le mien au lieu de
  ramener Scrap sur l'intégré.
- ✅ **Tests.** `apps/renderer/test/transfer.test.ts` (+3, 33) : l'ordre du registre (filter sets Gear avant le Scrap
  default) ; sets homonymes d'ids différents (`x`/`A`, `y`/`B` du fichier face à `a`/`A`, `b`/`B` ici, plus `c`/`C`
  nouveau) → défaut `["a", "c", "b"]`, et un id seul (`"y"`) → `["b"]` ; sans conflit de nom, les sets et le défaut du
  fichier tels quels (`[intégré, "q", "p"]`). Les deux tests existants du Scrap default sont gardés, leurs données
  adaptées à la règle : les ids du fichier remplacent les miens quand ils nomment un set ici (l'intégré, un set
  fusionné), les autres écartés, un fichier aux seuls ids inconnus garde le mien sans écriture ; l'id seul et les
  valeurs refusées inchangés, sur un set présent. Aucun test retiré. `npm run typecheck` : sans erreur (dernière ligne
  `> tsc --noEmit`, renderer) ; `npm test` : core `Tests  183 passed (183)`, desktop `Tests  273 passed (273)`,
  renderer `Tests  1278 passed (1278)` ; `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, comme avant. Docs :
  `wiki/Using-the-App.md` (Settings › Backup : le set homonyme écarté, le Scrap default qui pointe mon set de même
  nom ou reste le mien), `docs/reference.md` + `wiki/Engine-Reference.md` (ligne de `transfer.test.ts`, 33 tests).
- ⏳ **Laissé.** À voir sur une vraie sauvegarde : importer un fichier dont un set Gear porte le nom d'un des miens et
  sert de Scrap default → Gear › Scrap s'ouvre sur mon set de ce nom. Le reste de la sauvegarde n'est pas touché.

### 🧮 Parseur : seuils d'enchantement au taux du modèle (enchantCostRate), ligne Hit AP / Kill AP des EE à +1 et plus (G137) (2026-11-15)
- ✅ **Pourquoi.** Revue de code du 15/11, deux écarts de `packages/core/src/parse.ts` avec le client. (1) Le client
  calcule chaque seuil d'Exp d'une pièce comme `CItemEnchantTemplet.RequireExp(colonne, Templet.ItemEnchantCostRate)`
  = `(int)((float)seuil × ((float)taux × 0.001f))`, la courbe brute quand le taux vaut ≤ 0 (`CItemEnchantTemplet.cs`
  l.143-147, `CItem.GetEnchantLevel` l.425) ; `levelFromExp` prenait la courbe `slot|grade|star` brute. Une arme
  Festival à +10 (Exp 3 750, taux 300) était lue +6 : main ×3,4 au lieu de ×5, « +N », CP, « Maxed only » et
  emplacements de gemmes faux. Les modèles concernés sont 27 au patch 1.11.601 (et non 33, recompté par outerpedia
  A89) : armes et accessoires Festival 5★ 645-649 / 1653-1657 et pièces « Settlement » 6★ 9950001-9950016 à 300, l'arme
  débutant 650 à 500. (2) Dès que l'EnchantLevel d'une EE dépasse 0, le client lui pose `m_ExclusiveStatOption` =
  `CItemSubOptionData(<ligne du groupe de l'EE>, 0, EnchantLevel)` (`CItem.InitializeOptionData` l.310-314, lue par
  `CStatValue.cs` l.287), soit `min(OptionValue + Level × OptionFactor, OptionMaxValue)` sans `OptionValue` : Hit AP
  ×1 plafond 10, Kill AP ×2 plafond 20 (une EE Kill AP ×1 plafond 10). Le parseur ne la produisait pas.
- ✅ **Données.** Les deux champs sont livrés par outerpedia A89 (`9725afef`, commité, pas encore poussé) ; tables de
  `data/derived/` rafraîchies par le chemin habituel, `npm run data:sync` (copie du checkout local d'outerpedia, rien
  n'y est lancé) : `equipment.json` (+27 `enchantCostRate`), `options.json` (+`st` / `ap` / `f` / `max` sur les 130
  lignes main d'EE, `buffId` gardé), `stat-keys.json` (+`ST_HIT_AP` / `ST_KILL_AP` → `hitAp` / `killAp`),
  `version.json` au hash `8bcfe0d36418` ; `game-client.json` inchangé.
- ✅ **Comment.** `levelFromExp` (désormais exportée) lit `meta.enchantCostRate` : quand > 0, seuil =
  `Math.trunc(f32(courbe[i] × f32(taux × f32(0.001))))` (`Math.fround`, l'ordre du client), sinon la courbe brute,
  comme avant. Ligne d'AP : pour une EE à `enhanceLevel > 0`, chaque OptionID de `OptionList` dont la ligne
  d'`options.json` porte `buffId` + `st` / `ap` / `f` / `max` (la main de l'EE : son `MainOptionGroupID` est l'id de
  l'EE, une ligne par groupe, la même que le client lit) donne une main `hitAp` / `killAp` de valeur
  `min(enhanceLevel × f, max)`, `source: "option"`, `combatOnly: true` : tous les agrégateurs (fiche `composeBuild`,
  CP, scores du solver, catalogues du Builder) sautent déjà `combatOnly`, et l'adaptateur la range dans les mains de
  la carte, qui l'affiche (libellé « Hit AP » / « Kill AP » de `tokens.ts`). Une table sans ces champs (cache d'avant
  A89) ne produit aucune ligne. Conséquences forcées de la nouvelle forme : `gamedata.ts` (`EquipmentDef.enchantCostRate?`,
  `BuffOption.st? / ap? / f? / max?`), `stats.ts` (`isStatOption` discrimine par l'absence de `buffId` et non plus par
  `st`, sinon `resolveStat` aurait lu une ligne main d'EE comme un IOT_STAT sans `v` ; `CONTRACT_STAT_TO_ENGINE`
  gagne `hitAp` / `killAp`, sans quoi `stat-keys.test.ts` tombait), `parse.ts` (chemin IOT_STAT des mains par
  `!("buffId" in def)`), `test/main-stat-f32.test.ts` (même discriminant, typage seul).
- ✅ **Tests.** `packages/core/test/parse.test.ts` (+10) : contrat commité (645 à 300, 650 à 500) ; taux 300, Exp
  3 750 → +10, 3 749 → +9, 67 → +1 (225 × 0,3 = 67,5 tronqué), 66 → +0, sans taux → +6 ; taux 500, 6 250 → +10,
  6 249 → +9, 3 100 → +8, 112 → +1 ; sans taux ou à 0, la courbe brute ; `parseInventory` d'une 645 à Exp 3 750 →
  +10, main 200 → 1 000 ; EE (lignes commitées 20001 Hit AP, 20002 Kill AP) : +0 sans ligne, +3 « Kill AP +6 »
  combat-only, plafonds à +10 (Kill AP 20, Hit AP 10), Hit AP +4 à +4, ligne IOT_BUFF sans les champs → aucune ligne.
  Aucun test retiré. `npm run typecheck` : sans erreur (dernière ligne `> tsc --noEmit`, renderer) ; `npm test` :
  core `Tests  183 passed (183)` (+10), desktop `Tests  273 passed (273)`, renderer `Tests  1275 passed (1275)` ;
  `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, comme avant. Docs : `docs/data-schema.md` +
  `wiki/Data-Schema.md` (ligne `Exp`, paragraphe `enchantCostRate`, ligne Hit AP / Kill AP de l'EE).
- ⏳ **Laissé.** Le contrat n'arrive aux installations qu'au push d'outerpedia `main` (A89) : d'ici là l'app
  installée garde la courbe brute et aucune ligne d'AP, sans erreur. À voir sur la capture : une arme Festival +10
  lue +10, la carte d'une EE ≥ +1 avec sa ligne. Effets visibles attendus : le filtre « mains » de l'Inventory
  propose Hit AP / Kill AP dès qu'une EE ≥ +1 est dans le périmètre (comme il propose déjà les mains combat-only
  des EE) ; `hitAp` / `killAp` n'ont pas d'icône dans `tokens.ts`, `StatIcon` affiche leur libellé court à la place.

### 🔒 Desktop : garde d'origine host:port, Content-Type JSON sur les POST à body, journal d'équipement relu seulement s'il a bougé (G136) (2026-11-15)
- ✅ **Pourquoi, sécurité.** Revue de code du 15/11 : `isLocalRequest` (`apps/desktop/src/api-handler.ts`) ne comparait
  que le hostname de l'`Origin` à 127.0.0.1 / localhost, jamais son port ; une page servie par n'importe quel autre
  serveur local (`Origin: http://localhost:3000`) passait la garde. Et `readBody` n'exigeait aucun `Content-Type` : un
  `fetch(…, { mode: "no-cors", body })` en `text/plain` part sans preflight CORS, donc une telle page pouvait viser les
  POST du serveur local (`/api/capture/wipe`, `/api/steam/uninstall`, `/api/stat-locks`, `/api/captured/user-item`).
- ✅ **Comment, sécurité.** `isLocalRequest` garde le test du `Host` loopback et, quand un `Origin` est présent, exige
  `http:` et un `host:port` identique à celui du `Host` (normalisé par `hostKey`, comme `URL.host` : minuscules, port
  par défaut retiré) : le renderer est servi par le serveur qu'il appelle (Electron `127.0.0.1:<port>`, Vite
  `localhost:5173`), toute autre origine est étrangère, `Origin: null` compris. Sans `Origin` (curl local, GET
  même-origine), comportement d'avant. Nouveau `hasJsonBodyOrNone` : tout POST qui porte un body (`Content-Length` > 0
  ou `Transfer-Encoding`) doit le déclarer `application/json` (paramètre `charset` accepté), sinon 415
  `{ error: "Content-Type must be application/json" }` avant toute lecture du body ; les POST sans body (Sync, Wipe,
  Install, Launch, Check update…, qui n'envoient aucun en-tête) passent. Le test est générique, en tête du handler,
  juste après la garde d'origine : toute route POST, présente ou future, en hérite. Les trois appelants à body du
  renderer (`equip.ts` `writeUserItem`, `steam.ts` `uninstallSteamPlugin`, `BuildsScreen.tsx` stat-locks) envoyaient
  déjà `Content-Type: application/json` : rien à corriger côté renderer. Refus 403 (texte inchangé,
  `forbidden: non-local origin`) et 415 journalisés une fois par genre et par handler (`warnOnce`, `dwarn("server", …)`
  avec méthode, route, `Host` / `Origin` ou `Content-Type` reçus) : une page hostile qui réessaie ne remplit pas le
  journal.
- ✅ **Pourquoi, vitesse.** `sync()` du suiveur du journal d'équipement (`apps/desktop/src/equip-events.ts`), appelé à
  chaque `GET /api/capture/status` (toutes les 5 s), lisait et parsait tout `equip-events.ndjson` avant de comparer
  quoi que ce soit à sa marque, même quand rien n'avait bougé.
- ✅ **Comment, vitesse.** Le suiveur garde en mémoire `seen` : taille et mtime du journal, mtime de `user_item.json` à
  la dernière lecture complète. Tant que les trois tiennent, `sync()` rend 0 après deux `stat`, sans lire ni parser ;
  sinon il relit le journal et compare à la marque comme avant (l'instantané n'est parsé que si la marque diffère). Le
  `stat` du journal est pris avant sa lecture (une ligne ajoutée entre les deux le fait bouger, le `sync()` suivant
  relit), `seen` est posé à chaque sortie qui a tout vu (journal vidé, marque identique, instantané absent, pli écrit)
  et pas sur un `user_item.json` illisible (réessai au tick suivant, comme avant) ; `noteSnapshotWritten()` y reporte
  la mtime de l'écriture de l'app, si bien que le tick suivant ne relit rien non plus. Mémoire seulement : le premier
  `sync()` après un redémarrage lit une fois et compare à `.equip-events.applied`, format inchangé. Côté
  `apps/desktop/src/`, c'est la seule relecture périodique du journal ou de l'instantané, et aucune route ne parse de
  table dérivée (`main.ts` ne lit `equipment.json` qu'au démarrage, pour le préchargement d'images) : rien
  d'autre à mettre en cache.
- ✅ **Tests.** `apps/desktop/test/api-handler.test.ts` (+4) : `Origin` `http://localhost:3000`,
  `http://127.0.0.1:3000`, `http://localhost` (port 80), `https://localhost:<même port>` et `null` sous
  `Host: localhost:17891` → 403 sur `POST /api/capture/wipe`, `GET /api/capture/status` et `POST /api/stat-locks`,
  rien d'effacé ni d'écrit, un seul avertissement ; même `host:port` → 200 / 204 ; sans `Origin` → comme avant (GET,
  POST JSON, wipe sans body ni `Content-Type`) ; POST à body sans `Content-Type`, en `text/plain` ou en
  `application/x-www-form-urlencoded` sur `/api/stat-locks`, `/api/captured/user-item` et `/api/steam/uninstall` →
  415, `user_item.json` intact, un seul avertissement ; `application/json; charset=utf-8` → 204.
  `apps/desktop/test/equip-events.test.ts` (+2) : `readFileSync` de `node:fs` remplacé par un compteur de lectures par
  nom de fichier (`vi.mock`, la vraie lecture derrière) ; dix `sync()` sans changement → zéro lecture du journal et de
  l'instantané ; journal seulement touché (mtime) → une lecture du journal, instantané non parsé ; instantané remplacé →
  journal relu, instantané parsé et replié ; nouvelle ligne → relu et plié ; après `noteSnapshotWritten()` → zéro
  lecture. Les POST à body des tests existants (`api-handler.test.ts` stat-locks, `server-writeback.test.ts` ×2)
  envoient désormais `Content-Type: application/json`, comme le renderer. Aucun test retiré. `npm run typecheck` :
  `> tsc --noEmit` (dernière ligne, renderer, sans erreur) ; `npm test` : `Tests 1275 passed (1275)` (renderer ; 171
  dans core, 273 dans desktop, 267 avant) ; `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)`, comme avant. Pas
  de changement visuel. Aucun passage de `docs/` ni de `wiki/` ne décrivait la garde : rien d'autre à corriger.
- ⏳ À voir sur le fixe : l'app installée (Electron, `127.0.0.1:<port>`) et `npm run dev` (Vite, `localhost:5173`)
  doivent tout faire comme avant (Equip / Apply, stat-locks, Uninstall du plugin, Wipe), sans ligne
  `refused … non-local Host/Origin` ni `not application/json` dans `desktop.log`. Gain de vitesse non mesuré : deux
  `stat` au lieu d'une lecture et d'un parse du journal par tick de 5 s, partie de jeu ouverte.

### ⚡ Renderer : live upg en O(8), colonnes de stats stables, un seul import par écriture, GameData gardé à hash égal, rangs par défaut conditionnels, statut Steam sans re-rendu (G135) (2026-11-15)
- ✅ **Pourquoi.** Revue de code du 15/11 (inventaire ~1 500 pièces, topN 1 000), six travaux faits pour rien à chaque
  solve, frappe, import ou tick : (1) le `upg` vivant du tableau de résultats appelait `diffBuildVsLoadout` par build,
  qui parcourt tout `pieceByUid` : ~1,5 à 3 M d'itérations et 1 000 tableaux de `SlotDiff` par solve et par réimport ;
  (2) `statCols` dépendait de l'objet `statFilters`, recréé par le réducteur à chaque frappe dans un min / max : `ranges`
  recalculé et toutes les `ResultRow` re-rendues malgré `memo` ; (3) un ré-import explicite (Reload, Equip, Apply de la
  Worklist, Wipe, sync de données) ne posait pas la clé de mtimes du suiveur de capture : le tick suivant (≤ 5 s)
  refaisait le même import complet ; (4) chaque import rechargeait les 19 tables de `/gamedata/*` (fetch + parse,
  nouvelle référence `game` qui invalide tous les mémos) même à `version.hash` inchangé ; (5) `heroRankOrder`
  recomposait stats et CP de tout le roster à chaque import alors qu'il ne sert qu'à un héros jamais vu ; (6) chaque tick
  de 5 s posait un nouvel objet `steam` (et `capStatus`) même identique : toute l'application se re-rendait.
- ✅ **Comment, (1).** `lib/buildDiff.ts` : `changedSlotCount(pieceUids, heroUid, pieceByUid)`, la même règle que
  `diffBuildVsLoadout(…).filter((d) => d.changed).length` (pièce trouvée, slot présent, `equippedBy !== heroUid`) lue
  sur les seules pièces du build ; `liveUpg` de `screens/builder/ResultsTable.tsx` l'appelle. `docs/solver.md` et
  `wiki/Solver.md` (Swaps, arborescence) le disent.
- ✅ **Comment, (2).** `screens/builder/statColumns.ts` : `visibleStatKey(statFilters, colPrefs)` (même règle : bande
  min ou max posée → colonne forcée, sinon le pref, les 8 premières par défaut) rend une clé texte `keys.join(",")`, et
  `statColumnsOfKey(key)` les colonnes dans l'ordre du tableau ; `statCols` est mémoïsé sur la clé.
- ✅ **Comment, (3).** `lib/snapshotFollower.ts` : `reseed()` relit `getCaptureStatus` (qui plie d'abord le journal
  d'équipement, comme au tick), le remonte par `onCaptureStatus` et pose `lastKey`. `refreshInventory(label, seeded)`
  d'`App.tsx` l'appelle AVANT son import (en parallèle de `loadDataVersion`) : une écriture qui tombe après cette lecture
  ressort au tick suivant, comme à l'`init`. Les imports du suiveur lui-même (`init`, tick) passent `seeded = true`. La
  création du suiveur remonte au-dessus de `refreshInventory` (qui le lit), sans autre changement.
- ✅ **Comment, (4).** `data.ts` : `keptGameData(version, kept)` rend le `GameData` gardé quand le `hash` de
  `version.json` est celui sous lequel il a été chargé (pas de tampon = rechargement), et `autoImport(keptGame?)` saute
  alors les 19 tables ; `App.tsx` garde `{ hash, game }` dans un ref après chaque import. Une sync qui change les tables
  change le hash et recharge. `docs/data-schema.md` et `wiki/Data-Schema.md` le disent.
- ✅ **Comment, (5).** `lib/storage/rankDefaults.ts` : `heroRankDefaults({ rank, seen, inventory, order })` teste
  `inventory.characters.some((c) => !seen.has(c.uid))` avant d'appeler `order` (`heroRankOrder`) ; le mémo de
  `hooks/useRankDefaults.ts` disparaît, l'effet la lit (un import de sauvegarde qui change `seen` est toujours vu au
  prochain changement de rang, comme avant). Les presets ne bougent pas (leur ordre ne compose rien).
- ✅ **Comment, (6).** `keepIfSame(prev, next)` (`lib/snapshotFollower.ts`, comparaison JSON) : `onSteamStatus` et
  `onCaptureStatus` du suiveur posent `setSteam((prev) => keepIfSame(prev, st))` (idem `setCapStatus`) ; un statut
  inchangé garde sa référence, React n'en re-rend rien. Les autres `setSteam` (gestes ponctuels) sont inchangés.
- ✅ **Tests.** `apps/renderer/test/buildDiff.test.ts` (+1) : `changedSlotCount` égal à l'ancien compte sur 300 builds
  d'un inventaire synthétique de 1 200 pièces (uid disparu, pièce sans slot compris). Nouveau
  `apps/renderer/test/importKeep.test.ts` (6) : `visibleStatKey` stable quand seules les bornes changent, règle des 8 et
  des bandes, `statColumnsOfKey` ; `keptGameData` (hash égal / autre / sans tampon / rien de gardé), `autoImport(kept)`
  sans aucun fetch de `/gamedata/*` et même référence, `autoImport()` qui charge. `snapshotFollower.test.ts` (+5) :
  import explicite après une écriture (`reseed` puis ticks) sans réimport identique, écriture après le `reseed` suivie,
  statut remonté ; `keepIfSame` (référence gardée à égalité) et un updater façon React sans re-rendu à statut égal.
  `rankDefaults.test.ts` (+2) : roster entièrement vu → `order` jamais appelé, mêmes objets ; héros nouveau → `order`
  une fois, résultat de `rankDefaults`. `docs/reference.md` / `wiki/Engine-Reference.md` (ligne `rankDefaults.test.ts`
  9 → 11, arborescence) à jour. Aucun test retiré. `npm run typecheck` : `> tsc --noEmit` (dernière ligne, renderer,
  sans erreur) ; `npm test` : `Tests 1275 passed (1275)` (renderer, 1261 avant ; 171 et 267 dans les autres
  workspaces) ; `npm run lint` : `✖ 6 problems (0 errors, 6 warnings)` (7 avant : l'avertissement « Cannot access refs
  during render » d'`App.tsx` sur le `refreshRef` du suiveur a disparu avec son déplacement). Pas de changement visuel.
- ⏳ Rien de mesuré en vrai : les gains sont raisonnés (O(inventaire) → O(8) par build, une lecture de 19 tables et un
  import en moins par écriture, plus de re-rendu toutes les 5 s). À voir sur la capture : un Equip suivi de 10 s sans
  second import dans le journal, la frappe d'un min fluide sur 1 000 lignes.

### 🐛 Optimizer et Gear › Pieces : sélection par référence après Clear filter, Restore annule la solve, filtres lus au moment de la solve, auto-prune des passifs (G134) (2026-11-15)
- ✅ **Pourquoi.** Revue de code du 15/11, quatre bugs d'état : (1) `selectedBuildIdx` était un index dans
  `displayedResults` ; le ✕ du Filter remettait `displayFilter` à null sans le retoucher, l'index pointait alors dans
  la liste complète (3e ligne filtrée, n°17 du solve, puis ✕ → la ligne n°3) et la bande de cartes, Equip,
  + Worklist, Save build visaient un autre build sans rien dire ; (2) Restore d'un build sauvé restait cliquable pendant
  une solve sans l'annuler : le build restauré s'affichait sous « Solving… » puis l'`onResult` de la solve l'écrasait
  (sélection et `resultsReforge` compris) ; (3) dans `solve()`, après l'`await fetchRecoForHero`, les branches
  « cp-fallback » et « score » appelaient le `startSolve` du rendu du clic, donc les filtres, l'inventaire, le preset
  visé et les exclusions de ce rendu-là, alors qu'ils restent éditables pendant la récupération ; (4) l'auto-prune de
  Gear › Pieces (G125) élaguait tout sauf `f.passives`, pourtant compté dans `unavailableCount` : un passif +15 sans
  pièce dans la portée restait actif et vidait la grille.
- ✅ **Comment, (1).** `screens/builder/useSolverSession.ts` garde la sélection comme une référence `SolveBuild`
  (`selectedBuild`) ; l'index lu par le tableau en est déduit (`indexOf` dans `displayedResults`, null si le build
  n'est pas affiché) et `selectBuildAt(i)` (mémoïsé sur la liste affichée) remplace `setSelectedBuildIdx` comme
  `onSelect` de `ResultsTable` ; `onResult` sélectionne `builds[0]`, Filter (`applyClientFilter`) la première ligne
  filtrée comme avant (`applyDisplayFilter`, la même fonction que `displayedResults`), Restore le build restauré. Le
  `selectedBuild` exposé est null quand le build n'est pas dans la liste affichée, comme l'ancien `displayedResults[i]`.
  L'épingle de Compare (G128) n'avait pas le défaut : elle garde déjà le build lui-même (vérifié par un test).
  Commentaire de `ResultRow` mis à jour (`onSelect` n'est plus un setter de `useState`).
- ✅ **Comment, (2) : Restore annule la solve (le bouton n'est pas désactivé).** `restoreBuild` appelle
  `orchestratorRef.current?.cancel()` avant ses `set*`, comme le changement de héros : le flush synchrone du cancel
  (`onResult` des workers déjà finis, `solving` à faux) tombe dans le même lot de mises à jour, avant les `set*` du
  restore qui l'emportent, et la sortie tardive de la solve annulée est jetée par `solveId`. Pas de changement visuel.
- ✅ **Comment, (3).** `BuilderScreen.tsx` : `startSolveRef`, synchronisé à chaque commit par un `useLayoutEffect` comme
  `filtersRef` ; les deux appels qui suivent l'`await` passent par `startSolveRef.current(…)`, donc le `startSolve` du
  dernier rendu (filtres, inventaire réimporté, preset visé, exclusions et réservations du moment). La branche
  « score-with-reco » garde `pendingSolveRef` et l'effet sur `filters`.
- ✅ **Comment, (4).** `screens/inventory/InventoryScreen.tsx` : `passives` filtré par `availablePassives` dans
  l'élagage, la comparaison des tailles et les dépendances de l'effet.
- ✅ **Tests.** Nouveau `apps/renderer/test/builderScreenState.test.ts` (6) : `BuilderScreen` appelé en fonction sur un
  runtime de hooks minimal (`useReducer`, effets de layout avant les passifs) avec un faux orchestrator qui suit le
  contrat réel du cancel ; 3e ligne filtrée sélectionnée puis ✕ → index 13 dans la liste complète, même build sur la
  bande de cartes ; épingle de Compare conservée ; Filter remet la sélection en tête ; Restore pendant une solve → build
  restauré affiché et sélectionné, `solving` à faux, contexte de reforge restauré, résultats tardifs jetés ; reco en
  attente (`vi.stubGlobal("fetch", …)`, 404) → une bande posée pendant le fetch est dans la solve CP de repli, une
  priorité posée à la main fait partir Score avec elle. `apps/renderer/test/inventoryScreen.test.ts` (18 → 20) : une
  famille de passif sans pièce dans la portée est élaguée, celle qui est portée reste ; la portée réduite à un slot sans
  elle l'élague. Sur le code d'avant, 4 des 6 nouveaux tests de l'Optimizer et les 2 de Gear échouent (l'épingle et le
  recentrage de Filter passaient déjà). Aucun test retiré. `npm run typecheck` : `> tsc --noEmit` (dernière ligne,
  renderer, sans erreur) ; `npm test` : `Tests 1261 passed (1261)` (renderer ; 171 et 267 dans les autres workspaces) ;
  `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (Filter / ✕ : la sélection reste ; Saved builds : la solve en cours
  est annulée), `wiki/Using-the-App.md` (mêmes deux points), `docs/reference.md` / `wiki/Engine-Reference.md` (ligne
  `builderScreenState.test.ts` de la table des tests).
- ⏳ À vérifier par Sevih dans l'app : Filter, sélection d'une ligne, ✕ (la même ligne reste en surbrillance, les
  cartes ne changent pas) ; Restore pendant une longue solve (le build restauré reste, plus de « Solving… »).
- ⏳ Hors périmètre, repéré : un Restore pendant la récupération de la reco (« Loading reco… », `solving` encore à faux)
  n'annule rien, la solve part ensuite et remplace le build restauré (lot à part si c'est gênant).

### ⚡ Solver : composition unique au CHC additif, buckets cumulés, chunks weapon × helmet, seaux en tableau typé (G133) (2026-11-15)
- ✅ **Pourquoi.** Revue de code du 15/11, quatre coûts mesurés dans la boucle de `solveChunk` : (1) avec `critRate` en
  priorité, presque chaque combo était composé deux fois, la première fiche ne servant qu'à lire le CHC avant gemmes ;
  (2) chaque nœud accessory re-sommait les six pièces (`aggregatePrefixBuckets`) et refaisait `computeSetBonuses`, qui
  ne dépend que des quatre armures ; (3) `chunkCount` plafonné à la taille du plus grand pool (10 à 12 pièces à
  Top % 60), donc jamais plus de 12 workers, et un découpage déséquilibré ; (4) la compose sur des records (quatre
  clones par spread, objets du talisman qui changent de forme, `?? 0` sur des clés absentes, `setBonusStatKey` par
  combo).
- ✅ **Comment, (4) seaux typés.** `composeBuild.ts` : les quatre buckets dans un `Float64Array` à index fixes catégorie ×
  stat (`BucketArray`, 16 stats : celles que lit la formule, une autre clé n'atteint jamais la fiche) ; chaque
  contribution résolue une fois en couples index / valeur (`BucketAdds` : `pieceBucketAdds`, `gemOverrideBucketAdds`,
  `setBonusBucketAdds`, appliqués par `applyBucketAdds`) par les MÊMES visiteurs que le chemin en records
  (`forEachPieceAdd` / `forEachGemOverrideAdd` / `forEachSetBonusAdd`, d'où viennent désormais `addPieceToBuckets`,
  `addGemOverride`, `addSetBonuses`) : mêmes additions, même ordre, même fiche bit pour bit. `finalStatsFromBucketArray`
  est la formule unique, `finalStatsFromBuckets` y convertit ses records (`bucketArrayOf`) ; `critRateUncappedOf` est
  l'expression du CHC non borné que la fiche emploie. API publique inchangée (`FinalStats`, `GearBuckets`,
  `computeFinalStats`, `computeFinalStatsFromPrefix`, `aggregatePrefixBuckets` gardés pour les écrans et les tests).
- ✅ **Comment, (2) buckets cumulés.** `engine.ts` : un `BucketArray` par profondeur (weapon..accessory), celui d'un
  nœud = celui du parent (`.set`) + sa pièce, les pièces des pools résolues une fois par chunk (talisman et EE en deux
  variantes, avec et sans leurs gemmes serties) ; les bonus de set calculés et résolus une fois par nœud boots sur les
  quatre armures (seules elles portent un `armorSetId`, vérifié sur `equipment.json`) ; par combo `fillCombo` clone le
  bucket accessory puis ajoute talisman, EE, delta, sets — l'ordre de `computeFinalStatsFromPrefix`. Boucles par
  index, `serveMinFilters` compose par la même fermeture (`composeCombo`).
- ✅ **Comment, (1) composition unique.** Le combo est rempli avec les gemmes par défaut, le CHC lu sur les buckets
  (`critRateUncappedOf`), le cap crit ou l'anti-dépassement choisit l'allocation, et la fiche n'est composée qu'une
  fois : sur les buckets déjà en place si l'allocation reste celle par défaut, sinon avec l'autre delta. Seuls SOLVE CP
  sans priorité (comparaison de CP des deux allocations, G132) et le service des paliers composent deux fiches.
- ✅ **Comment, (3) partition.** `pickPartitionSlot` / `partition` remplacés par `partitionDepthOf` : l'index aplati
  weapon × helmet, un niveau plus bas (armor, gloves, boots) tant qu'il fait moins de 4 unités par chunk ; l'unité `u`
  va au chunk `u % chunkCount` (en quinconce), le test se fait avant `incSet` au niveau de partition. Chaque unité est
  un sous-arbre parcouru par un seul chunk : rien de dupliqué sous ce niveau, et `permutations`, `searched`,
  `brokenSetsRejected` (autrefois comptés plusieurs fois quand l'axe était l'accessoire ou le talisman) se somment aux
  valeurs mono-chunk. `orchestrator.ts` plafonne le fan-out à `maxPartitionChunks` (weapon × … × boots, un slot non
  rapporté ne plafonne rien) ; la clé `maxPoolHit` de « Copy Debug Info » garde son nom et porte ces unités.
- ✅ **Identité des résultats (script hors dépôt, capture du 15/11 copiée, `precomputeContext` + `solveChunk` +
  `finalizeBuilds`, six solves de 9,1 à 17,7 M de combos : Score crit, CP crit, Score ATK/SPD/CHD, CP sans priorité,
  Score avec palier SPD ≥ 160, Score avec plan de set et sets cassés refusés).** Top **200 000** comparé par empreinte
  SHA-256 du JSON complet (pièces, gemmes, fiche, ratings, score, CP) : identique avant / après mono-chunk / après en
  7 chunks fusionnés, sur les six ; même n°1, mêmes `permutations` / `searched`. Idem au top 1 000.
- ✅ **Mesures (même banc, mono-thread, top 1 000, meilleur de 2).** Avant → après : Score crit 22 343 → 4 103 ms ;
  CP crit 18 137 → 4 080 ; Score ATK/SPD 17 128 → 4 341 ; CP sans priorité 10 545 → 2 502 ; Score palier 10 559 →
  2 524 ; Score sets 19 263 → 4 520 (÷ 3,9 à ÷ 5,4). Une optimisation retirée à la fois : sans (1) 8 991 / 7 900 /
  7 462 / 4 499 / 4 449 / 7 944 ms ; sans (2) 7 172 / 6 734 / 8 657 / 5 152 / 5 127 / 9 436 ; sans (1) ni (2), soit
  (4) seule, 9 898 / 8 636 / 8 817 / 5 082 / 5 123 / 9 276. (4) seule fait ÷ 1,9 à ÷ 2,3 (la revue mesurait ×3 sur
  la compose seule) ; (2) vaut −39 à −52 % une fois (4) en place, plus que les −12 à −14 % annoncés (le re-sum pèse
  plus quand la compose ne coûte plus rien) ; (1) vaut −47 à −54 % sur les solves crit, mais retirer (1) ralentit
  aussi les solves sans priorité crit, où il ne change rien au calcul : effet d'optimisation du JIT, la part propre
  de (1) n'est pas isolable plus finement que « gain sur crit, rien de perdu ailleurs ». (3), temps réel simulé
  (chunks de l'orchestrateur chronométrés un à un, temps réel = le plus lent) : W = 7, déséquilibre 18 % / 17 % →
  6 % / 4 % ; W = 15 (16 threads), 12 chunks avant, temps réel 27 % au-dessus de l'idéal → 15 chunks, 10 % / 15 % ;
  W = 31, 12 chunks avant, ×2,6 l'idéal → 31 chunks, +20 % / +36 % (chunks de ~150 ms, le premier paie la compilation
  JIT). Score crit : 2 002 → 341 ms simulés à 15 workers, 2 004 → 185 ms à 31.
- ✅ **Tests.** Nouveau `apps/renderer/test/solveChunkFastPath.test.ts` (9), inventaire synthétique à graine fixe :
  buckets typés = `computeFinalStatsFromPrefix` = `computeFinalStats` bit pour bit (`Object.is` par axe, 400 combos ×
  quatre deltas dont une clé inconnue × bonus de set réels × avec / sans EE, mains `fromBuff` et `combatOnly`) ;
  `solveChunk` = une référence par combo écrite à l'ancienne (fiche avec les gemmes par défaut, CHC lu dessus,
  allocateur, seconde fiche si l'allocation diffère, CP comparés en SOLVE CP sans priorité) sur cinq cas, chacun avec
  des builds gardés sur l'allocation par défaut et des builds réalloués ; `partitionDepthOf` / `maxPartitionChunks` ;
  2, 3, 5, 7, 16, 32 et 64 chunks = mono-chunk (builds, `permutations`, `searched`, `brokenSetsRejected`, plan 2pc
  avec sets cassés refusés). Tests existants inchangés et verts, aucun retiré. `npm run typecheck` : `> tsc --noEmit`
  (dernière ligne, renderer, sans erreur) ; `npm test` : `Tests 1253 passed (1253)` (renderer ; 171 et 267 dans les
  autres workspaces) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (phase 4 partition, phase 5 compose, merge, § Gems pré-gem CHC,
  §7.3, 7.4, 7.4b, 7.10, § 8 perf, carte des fichiers), `docs/reference.md` / `wiki/Engine-Reference.md` (§ 2.6 buckets
  typés, table des tests), `docs/architecture.md` / `wiki/Architecture.md` (flux de données).
- ⏳ **À voir par Sevih.** Un solve réel dans l'app sur le fixe et sur le portable (temps du pied de page, « Copy Debug
  Info » : `chunks` doit valoir le nombre de workers). Hors périmètre, relevé : `collapseTalismanVariants` au merge ne
  peut plus rien retirer (une signature ne s'étend plus sur deux chunks), gardé comme garde-fou.

### 🧮 Solver : CP garde la meilleure allocation de gemmes, manque d'un palier mesuré sans les gemmes par défaut (G132) (2026-11-15)
- ✅ **Pourquoi.** Revue de code du 15/11, deux bugs d'allocation de gemmes dans `lib/solver/engine.ts`. (1) SOLVE CP
  sans priorité : un combo dont le CHC brut dépasse 102 voyait ses gemmes réallouées par `allocateGemsCapped`, qui
  suit l'ordre linéaire des poids CP (celui que `allocateGemsByCp` avait remplacé), sans contrôle que le CP monte :
  classement CP faux, des builds notés sous le CP qu'ils auraient avec les gemmes par défaut. (2) Paliers de stat
  (`serveMinFilters`) : le manque `min − fs[key]` était mesuré sur une fiche qui contient déjà les gemmes appliquées,
  alors que `allocateGemsServingMins` repart de zéro gemme ; les gemmes de la même stat déjà posées par défaut étaient
  oubliées, l'allocation servie restait courte et le combo retombait sur les gemmes serties ou était écarté alors
  qu'une allocation valide existait.
- ✅ **Comment, (1).** Dans la branche anti-overshoot (`crcUncapped > CRC_OVERSHOOT_CEIL`, sans priorité `critRate`),
  quand le solve est un SOLVE CP sans priorité (`cpGemAlloc`, même condition que la composition de référence de
  `precomputeContext`), le CP de la fiche par défaut et celui de la fiche réallouée sont calculés (`cpEval`) et la
  plus haute est gardée, l'allocation par défaut à égalité. Ce CP est retenu (`knownCp`, remis à null si
  `serveMinFilters` change la fiche) et sert de clé de tas sans second `cpEval`. Les autres modes (priorité, SOLVE
  Score) gardent la réallocation telle quelle : leur allocation par défaut suit déjà l'ordre de `pickOrder`.
- ✅ **Comment, (2).** `serveMinFilters` teste encore sur `fs` (avec gemmes) qu'une borne `min` est manquée (sinon seul
  un `max` a échoué : `null`, comme avant), puis mesure les manques sur la fiche **sans gemmes** : composée avec un
  override vide (`NO_GEMS`, les gemmes serties du Talisman / de l'EE écartées) seulement si le delta appliqué touche
  l'axe d'une borne `min` (`touchesMinAxis`, même correspondance `STAT_TO_PRIORITY` que l'allocateur), sinon c'est
  `fs`. Les bornes servies sont toutes celles que cette fiche manque, donc aussi une borne tenue seulement grâce aux
  gemmes appliquées. Le memo `minsMemo` est clé sur ces manques-là (racine `(talismanSlots, preGemCrc)` inchangée,
  qui détermine le delta appliqué) : une allocation par manque arrondi distinct, comme avant. SOLVE CP sans priorité
  n'a toujours que le repli serti (pas de fiche sans gemmes composée pour lui).
- ✅ **Mesures (script hors dépôt, capture du 15/11 copiée, `prepareContext` + `solveChunk` mono-chunk +
  `finalizeBuilds`, top 1 000, reforge classic, `heroPriority` vide).** (1) Astei, SOLVE CP, Top % 30, portée
  « all » : avant, 162 builds du top 1 000 sous leur CP avec les gemmes par défaut, perte max 14 324 (le chiffre de la
  revue), n°1 254 553, 1 000ᵉ 232 387 ; après, 0, n°1 254 553, 1 000ᵉ 235 189. Portée « lower » (= gear propre +
  libre sans rangs) : avant 210 builds sous, perte max 6 549, n°1 219 194, 1 000ᵉ 195 715 ; après 0, n°1 219 194,
  1 000ᵉ 196 772. Beth : 0 build sous avant comme après sur ce banc (n°1 203 705 en « all », 137 740 en « lower ») ;
  les chiffres de Beth de la revue (n°1 226 765, un build à 227 422) ne se reproduisent pas ici, réglages de la revue
  inconnus (rangs, portée). Le n°1 ne bouge pas sur ces bancs : le meilleur CP par défaut était déjà n°1, c'est la
  queue du classement qui se corrige. Durée inchangée (Astei « all » ~4,6 s avant et après). (2) Eternal, pools
  réduites au build équipé, priorité critDmg 3 + atk 1, portée « all » (l'allocation par défaut y pose 8 CHD + 2 ATK) :
  ATK ≥ 4 400 avant, repli sur les gemmes serties (allocation vide, 4 443) ; après, allocation servie 5 ATK + 5 CHD
  (4 443). ATK ≥ 4 357 : avant repli serti, après 4 ATK (4 400). ATK ≥ 4 450 / 4 500 / 4 600 : avant aucun build ;
  après 4 486 / 4 528 / 4 614 (6, 7, 9 gemmes ATK).
- ✅ **Tests.** `apps/renderer/test/solveChunkCritCap.test.ts` (5) : nouveau bloc « SOLVE CP without a priority » sur
  un `SolveContext` construit à la main (allocation par défaut 2 crit + 3 ATK % posée à la main comme
  `allocateGemsByCp`, gants à CHC 85 et 100) ; une réallocation qui perdrait du CP (gemmes DMG reduce minuscules
  devant l'ATK % dans l'ordre linéaire, prémisse vérifiée par `calcBattlePower`) garde l'allocation par défaut et son
  CP ; une réallocation qui en gagne (ATK % devant) est prise, le combo non déclenché garde le défaut.
  `apps/renderer/test/solver.test.ts` (124) : palier ATK ≥ 1 440 atteignable seulement en 4 gemmes ATK % dont 1 déjà
  posée par défaut (4 CHD + 1 ATK %, gemmes serties CHD) → l'allocation servie en pose 4, le build est rendu (1 440) ;
  `ctxFor` prend en option le pool noté et les gemmes serties du Talisman. Les deux nouveaux tests échouent sur
  l'ancien `engine.ts` et passent sur le nouveau ; les tests existants passent inchangés. Aucun test retiré.
  `npm run typecheck` : `> tsc --noEmit` (dernière ligne, renderer, sans erreur) ; `npm test` : `Tests 1244 passed
  (1244)` (renderer ; 171 et 267 dans les autres workspaces) ; `npm run lint` : `✖ 7 problems (0 errors, 7
  warnings)`, comme avant.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (Gems : l'anti-overshoot en SOLVE CP sans priorité garde le
  meilleur CP ; bornes minimales : manque mesuré sur la fiche sans gemmes, clé du memo).
- ⏳ Observé, hors périmètre : sur Eternal à ATK ≥ 4 400 tout rond, l'allocation servie pose 5 gemmes ATK alors que 4
  donnent 4 400 pile (dès 4 395, elle en pose 4). C'est l'arrondi vers le haut du manque au pas de 10 (clé du memo),
  qui dépasse la somme des 4 gains estimés : prudent par construction, au prix d'une gemme de priorité. Le prune de
  dominance CP ne retrouve pas une monotonie stricte avec le max des deux allocations (la réallocation dépend du CHC
  du combo), mais le CP rendu n'est plus jamais sous celui de l'allocation par défaut, elle monotone.

### 🗂️ Optimizer : cartes denses sans la mention « ‹Classe› Exclusive » (G131) (2026-11-15)
- ✅ **Pourquoi.** Suite de G129, demande de Sevih du 15/11 : sur les cartes denses de la bande du bas de l'Optimizer,
  « ‹Classe› Exclusive » était la dernière ligne de texte au-dessus des main stats ; elle part aussi, les main stats
  viennent directement à côté de l'icône. Les cartes non denses (Gear › Pieces, détail d'une pièce, infobulles) la
  gardent.
- ✅ **Comment (`apps/renderer/src/design/GearCard.tsx`).** Dans `FullBody`, `showLabels` vaut `!dense` (au lieu de
  `!dense || !!piece.classLimit`) : en dense, plus aucune ligne rareté / slot / classe, et la colonne des main stats
  perd sa marge haute ; les deux `!dense &&` devenus inutiles dans ce bloc (qui n'est plus rendu qu'en non dense)
  sont retirés, rendu non dense identique. `CompactBody` n'affichait déjà pas la classe : rien à y changer. Ni
  l'icône d'équipement ni la carte n'ont de `title`, la contrainte de classe n'est donc reportée nulle part
  (consigne : seulement si un `title` existe déjà). En-tête du fichier mis à jour.
- ✅ **Tests.** `apps/renderer/test/denseCard.test.ts` (11) : « keeps « ‹Class› Exclusive » » devient « drops
  « ‹Class› Exclusive » too » (carte pleine dense d'une pièce `Striker` : ni « Exclusive » ni « Striker » dans le
  rendu, la colonne des main stats suit l'icône sans ligne entre les deux) ; nouveau test côté non dense :
  « Striker Exclusive » reste, entre l'icône et la main stat. Le nouveau test dense échoue sur l'ancien
  `GearCard.tsx` et passe sur le nouveau. Aucun test retiré. `npm run typecheck` : `> tsc --noEmit` (dernière
  ligne, renderer, sans erreur) ; `npm test` : `Tests 1241 passed (1241)` (renderer ; 171 et 267 dans les autres
  workspaces) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `wiki/Using-the-App.md` (The piece cards), `docs/solver.md` / `wiki/Solver.md` (cartes de pièces :
  la carte de la bande n'a plus ni slot ni classe, `dense` sans « ‹Classe› Exclusive »).
- ⏳ À voir par Sevih en vrai : une pièce de classe dans la bande (accessoire, EE) se distingue désormais seulement
  par son nom, aucune infobulle ne porte la classe.

### 🧮 Solver : gemmes serties comptées à leur valeur fixe, paliers de stat de nouveau monotones (G130) (2026-11-15)
- ✅ **Pourquoi.** Bug remonté par Sevih le 15/11 dans l'Optimizer sur Gnosis Beth (priorité EFF 3, SPD 2, CHC 1,
  CHD / CDMG RED / DMG RED / DMG UP à −1, filtres EFF ≥ 628, CHC ≥ 100, SPD ≥ 265, Top % 60, reforge désactivé). Avec
  EFF ≥ 628, le solver rendait des builds dont l'EE portait une gemme DMG Increase ; à ≥ 629, plus rien. Et ajouter un
  palier rendait PARFOIS un meilleur score que sans, ce que l'inclusion des espaces interdit.
- ✅ **Reproduction (script hors dépôt, capture du 15/11 copiée, filtres du héros relus dans le localStorage).**
  Avant : sans palier, 1 000 builds, meilleur 894,7 ; avec les trois filtres, EFF ≥ 600 : 109 builds, 894,7 ;
  ≥ 620 : 7 builds, **908,7** ; ≥ 628 : 2 builds, **899,4** (EFF 628, allocation vide, EE serti
  `15051 ×2 (Level 2) · 15053 · 15051 ×2`) ; ≥ 629 : 0. EFF ≥ 628 seul : 695 builds, **906,6** (EFF 639).
- ✅ **Cause.** Ni l'allocation ni l'élagage : le parseur (`packages/core/src/parse.ts`) lisait le `Level` d'une ligne
  de gemme comme des ticks (`Level + 1`), si bien que les deux 15051 à `Level 2` de l'EE comptaient 7,5 % EFF au lieu
  de 2,5 %, alors que le pool de gemmes (`buildGemPool`, résolution au tick 1) les valait 2,5 %. Seul le repli
  « gemmes serties » de `serveMinFilters`, tenté quand un minimum échoue, composait ces 7,5 % : un palier ouvrait donc
  une fiche surcomptée que le solve sans palier ne voyait jamais (908,7 > 894,7), et ≥ 629 restait vide parce
  qu'aucune allocation du pool ne pouvait reproduire ce surcompte. Or le client calcule une ligne
  `min(OptionValue + Level × OptionFactor, OptionMaxValue)` (`CItemSubOptionData`), et dans `ItemOptionTemplet` toutes
  les gemmes 15001 à 15054 ont un `OptionFactor` vide et `OptionMaxValue` = `OptionValue` (15051 : 25 / — / 25), contre
  un facteur > 0 pour les sous-stats 16xxxx (160005 : 20 / 20 / 120). Le `Level` d'une gemme est du bruit (0, 1 ou 2
  au hasard dans la capture, jusque sur une pile de 121 gemmes identiques, recopié de la pile au sertissage) : la fiche
  équipée de G.Beth passe de 628 à **613** d'EFF.
- ✅ **Correctif.** `parseGearPiece` résout une ligne de `SubOptionList` dont l'OptionID est dans la table des gemmes
  (`game.gems`) avec ticks = 1 et `reforgeTicks` 0, quel que soit son `Level` ; les sous-stats gardent `Level + 1`.
  Commentaire de `aggregateGearBuckets` (`apps/renderer/src/lib/composeBuild.ts`) mis à jour ; `docs/data-schema.md`
  et `wiki/Data-Schema.md` disent la règle. Le moteur n'est pas touché, temps de solve inchangés (≈ 0,8 s avec les
  trois filtres, 2,1 s sans palier, avant comme après).
- ✅ **Après (même script).** Sans palier : 894,7 ; trois filtres, EFF ≥ 600 : 46 builds, 894,7 ; ≥ 610 : 8, 889,4 ;
  ≥ 615 et ≥ 616 : 2, 889,0 (Talisman 5 × CHC, EE 5 × EFF, EFF 616) ; ≥ 617, 620, 628, 629 : 0. EFF seul ≥ 628 : 72
  builds, 880,0 ; ≥ 629 : 32 builds, 878,8 (EFF 630). SPD ≥ 265 seul et CHC ≥ 100 seul : 894,7. Aucun score avec palier
  ne dépasse plus celui sans palier, et le nombre de builds décroît avec le palier. Contre-épreuve exhaustive sur les
  mêmes pools élagués (toutes les répartitions EFF / CHC / remplissage des 10 emplacements, par combo) : EFF maximal à
  CHC ≥ 100 et SPD ≥ 265 = **616**, meilleurs scores par palier identiques à ceux du solver (894,7 / 889,4 / 889,0).
  Avec les trois filtres, EFF ≥ 629 est donc réellement hors d'atteinte sur ce compte (il faut 5 gemmes crit pour le
  cap, il ne reste que 5 emplacements de 2,5 % d'EFF) ; la « gemme EFF à la place de DMG Increase » ne donnait 629 que
  sur la fiche surcomptée. Même verdict en exhaustif (Top % 100, 27,9 M combos) : sans
  palier 894,7, EFF ≥ 616 : 2 builds à 889,0, ≥ 620 et ≥ 629 : 0.
- ✅ **Tests.** `packages/core/test/parse.test.ts` (+2) : une ligne de gemme d'EE à `Level 2` vaut la même chose qu'à
  `Level 0` (2,5 % EFF, ticks 1, reforge 0, `gemSlots` inchangé) ; une sous-stat 160009 à `Level 3 / BaseLevel 1`
  garde 4 ticks, 2 reforges, 12 %. Aucun test existant n'encodait le surcompte. `npm run typecheck` : vert
  (`tsc --noEmit`, sans sortie) ; `npm test` : `Tests  1240 passed (1240)` (renderer, 111 fichiers), core 267,
  desktop 171 ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Suivi possible (hors périmètre).** Exporter `OptionFactor` et `OptionMaxValue` dans `options.json` côté
  outerpedia pour appliquer la règle générale du client `min(v + Level × f, max)` à toutes les lignes au lieu du test
  « est une gemme ». Vu au passage dans `serveMinFilters` : le manque est mesuré sur la fiche AVEC l'allocation
  appliquée, mais `allocateGemsServingMins` repart de zéro, donc les gemmes de la stat déjà posées ne sont pas
  créditées ; avec `wantCritCap`, le cap crit prend ensuite les emplacements (EFF ≥ 629 seul : Talisman 4 EFF + 1 CHC,
  EE 5 CHC, 2 gemmes EFF du pool inemployées). Le build passe le palier, mais son score n'est pas le meilleur possible
  pour ce combo (jamais au-dessus du sans-palier, la monotonie tient).

### 🗂️ Optimizer : cartes de gear plus denses, preset sous Never use, qualité et effet +15 sur une ligne (G129) (2026-11-15)
- ✅ **Pourquoi.** Demande de Sevih du 15/11 après test de la bande du bas de l'Optimizer : la ligne rareté / slot
  répète ce que disent déjà la couleur du cadre et du nom, l'icône et la place dans la bande ; « from preset ‹nom› »
  prenait une ligne entière sous l'en-tête ; la qualité (titre, barre) et l'effet +15 (titre « Active Effect at +15
  Enhancement ») en prenaient quatre. Les cartes de la bande gagnent ces lignes, celles de Gear › Pieces, du détail
  d'une pièce et des infobulles ne bougent pas.
- ✅ **Comment (`apps/renderer/src/design/GearCard.tsx`).** Prop optionnelle `dense` sur `GearCardBody`,
  `GearCardPanel` et `ResultPairDetail` (jusqu'à `PairCell`), passée par `BottomGearBand` seulement (cartes pleines,
  compactes et la carte double EE + talisman). Carte pleine dense : plus de texte rareté ni slot à côté de l'icône,
  « ‹Classe› Exclusive » gardé quand la pièce en a une (les main stats remontent sous l'en-tête de la colonne, sans
  marge quand rien n'est au-dessus) ; « preset ‹noms› » (sans « from ») dans une colonne avec le bouton Never use en
  haut à droite, sous lui, aligné à droite, tronqué (`max-w-40`) avec le même `title` explicatif qu'avant ;
  qualité et effets Singularity sur UNE ligne, à gauche la qualité courte (`14/20 →17 Exc.`, couleur du palier, les
  deux aides dans le `title`), à droite les effets en forme `compactEffect` (grade + icône + libellé court + valeur,
  libellé complet en `title`), plus de barre ni de titre +15. Carte compacte dense : « preset ‹noms› » sur sa propre
  ligne juste sous l'en-tête, alignée à droite, donc sous l'icône Never use (l'en-tête compact, nom + étoiles +
  portrait + action, n'a pas la place d'une colonne sous l'icône de 24 px) ; elle n'avait déjà ni rareté ni slot ni
  barre. Pour que la carte pleine dense et la compacte affichent la même ligne, la qualité courte et la ligne
  d'effets de `CompactBody` deviennent deux composants internes, `CompactQuality` et `CompactEffects` (rendu de la
  carte compacte identique, ses tests passent sans retouche) ; `FromPresetsLine` prend `dense` et `className`.
- ✅ **Tests.** `apps/renderer/test/denseCard.test.ts` (10), rendu statique dans le style de G124 : carte pleine dense
  sans rareté ni slot, « Striker Exclusive » gardé, « preset Arena » sans « from », aligné à droite, tronqué, même
  `title`, après le bouton et dans sa colonne, avant l'icône ; une seule ligne qualité + effet (texte, quality à
  gauche, effets `ml-auto` avec leur `title`), pas de barre ni de titre +15, qualité seule ou effets seuls ; carte
  compacte dense (preset sous l'action, avant les subs, sans « from ») et carte double (« preset » dans chaque
  moitié) ; carte non dense (Gear › Pieces) inchangée : rareté, slot, « from preset » sous l'en-tête (mêmes
  classes), bloc Quality avec barre, titre +15, et « from preset » en compact non dense ; la bande passe `dense`
  (huit « preset Arena », pleine et compacte, ni « from preset » ni rareté / slot). Aucun test retiré.
  `npm run typecheck` : `> tsc --noEmit` (dernière ligne, renderer, sans erreur) ; `npm test` : `Tests 1240 passed
  (1240)` (renderer ; 169 et 267 dans les autres workspaces) ; `npm run lint` : `✖ 7 problems (0 errors, 7
  warnings)`, comme avant.
- ✅ **Docs.** `wiki/Using-the-App.md` (The piece cards, Compact result cards, Presets), `docs/solver.md` /
  `wiki/Solver.md` (cartes de pièces, mode compact, état d'équipement, presets du jeu).
- ⏳ À voir par Sevih en vrai : la place de « preset ‹noms› » sur la carte compacte (ligne à droite sous l'en-tête
  plutôt que collée sous l'icône) et la troncature des noms longs (`max-w-40` en pleine) ; la ligne qualité + effet
  quand une pièce porte deux effets Singularity dans une colonne étroite (les libellés se tronquent, la qualité
  garde sa place).

### 📌 Optimizer : comparer deux builds, épingle dans la table et panneau côte à côte (G128) (2026-11-14)
- ✅ **Pourquoi.** Demande de Sevih du 14/11 : la colonne « swaps » résume en un chiffre l'écart d'un build au
  loadout, sans le détail, et rien ne permettait de mettre deux résultats l'un à côté de l'autre. On épingle
  maintenant un résultat, on en sélectionne un autre (ou le loadout actuel) et on voit côte à côte les stats et les
  pièces qui changent.
- ✅ **Logique pure (`apps/renderer/src/lib/solver/compareBuilds.ts`).** `compareBuilds(a, b, pieceByUid)` sur deux
  `CompareSide` (`pieceUids`, `finalStats`, `ratings`, `score`, `cp` ; un `SolveBuild` en est un, le loadout aussi
  avec ratings / score / CP à null quand inconnus) → par axe les deux valeurs et `b − a` (null si un côté manque) :
  les stats dans l'ordre de `FINAL_STAT_KEYS` (= `SOLVER_STATS`), le crit sur sa somme brute (`critRateUncapped`,
  comme le tri de la table et « Current → Projected ») ; `COMPARE_RATING_KEYS` (les ratings de la table hors CP, un
  test garde l'égalité avec `TABLE_RATINGS` : la lib n'importe pas `screens/`) ; score ; CP. Par slot (ordre du
  moteur, `COMPARE_SLOTS`) les deux pièces et `differs` par uid (un slot vide d'un seul côté diffère), plus le
  compte `differing`. `loadoutUidsOf(héros, pieceByUid)` donne le loadout porté (`equippedBy`, la règle de
  `diffBuildVsLoadout`).
- ✅ **Épingle (`screens/builder/ResultsTable.tsx`).** Le menu du clic droit (`CellMenu`, exporté) s'ouvre désormais
  depuis n'importe quelle cellule d'une ligne (`onContextMenu` du `<tr>`, sauté quand une cellule de valeur a déjà
  traité l'événement, `isDefaultPrevented`) : Min ≥ / Max ≤ sur une valeur comme avant, plus « Pin for compare »
  (`menuitemcheckbox` ; sur la ligne épinglée « 📌 Unpin compare », qui la retire). Le menu ne s'ouvre que s'il a
  quelque chose à offrir ; sa largeur ne change pas, son maintien à l'écran compte ses entrées. La ligne épinglée
  porte un 📌 dans sa première cellule (sets) tant qu'elle survit aux filtres de la table. L'épingle vit dans
  `BuilderScreen` (`pin` = la référence du `SolveBuild` et le tableau `solveResults` dont il vient : un nouveau
  solve apporte un nouveau tableau, l'épingle tombe sans effet ni index à recaler), une seule à la fois, en
  session, sans persistance.
- ✅ **Panneau Compare (`screens/builder/ComparePanel.tsx`).** Placé AU-DESSUS des cartes de la bande, dans leur
  zone de défilement (pas à leur place : la bande reste le détail du build sélectionné, à un défilement), sous la
  ligne « Selected build » et ses boutons. En-tête : « N pieces differ, M swaps vs loadout » (M = les swaps vivants
  du build de droite, `diffBuildVsLoadout` ; face au loadout, ceux de l'épinglé), la bascule « vs loadout »
  (`aria-pressed`) et × qui ferme et désépingle. À gauche le build épinglé (« 📌 Pinned #rang »), à droite la ligne
  sélectionnée (« Selected #rang ») ou le loadout actuel (« Current loadout » : bascule, ou forcé quand aucune
  ligne n'est sélectionnée ; si la ligne sélectionnée est l'épinglée, le panneau le dit, « Select another row to
  compare. »). Chaque côté montre ses huit slots dans `GAME_GEAR_GRID`, deux rangées de quatre tuiles `SlotMini`
  (48 px, 36 px sous Settings › Display › Compact result cards) avec ses propres swaps ; les slots qui diffèrent
  cerclés d'ambre, les identiques estompés. Au milieu, en grille fluide, CP (quand un côté le connaît), Score, les
  douze stats et les ratings de la table, les deux valeurs et le Δ coloré (vert mieux, rouge moins bien, « = »),
  crit au-delà de 100 en « 100%⁺N » comme la table. Côté loadout : stats `composition.current` telles que
  capturées (sans projection de reforge, comme le ΔCP), ratings `computeCheapRatings` avec le profil de dégâts du
  héros (`dmgStat`, `dmgSec`, `noCrit`, facteurs de skill), score `computeScore` dans la priorité du solve, CP
  `currentCp`.
- ✅ **Tests.** `apps/renderer/test/compareBuilds.test.ts` (11) : axes de la table (ordre des stats, ratings hors
  CP) ; deux builds identiques → zéro différence ; un slot différent → ce slot seul, deltas `b − a`, CP inconnu sans
  Δ ; vs loadout avec le talisman vide → ce slot diffère, ratings inconnus à null ; crit brut ; rendu statique du
  menu (entrée à côté des seuils, état épinglé, cellule sans valeur → épingle seule, sans `onTogglePin` → pas
  d'entrée), du 📌 de la ligne épinglée, et du panneau (deux colonnes, le slot différent cerclé des deux côtés et
  les quatorze autres estompés, ligne de résumé, Δ, bascule loadout, tuiles compactes). Aucun test retiré.
  `npm run typecheck` : `> tsc --noEmit` (dernière ligne, renderer, sans erreur) ; `npm test` : `Tests 1230 passed
  (1230)` (renderer ; 169 et 267 dans les autres workspaces) ; `npm run lint` : `✖ 7 problems (0 errors, 7
  warnings)`, comme avant.
- ✅ **Docs.** `wiki/Using-the-App.md` (Optimizer › The results table, puce « Compare two builds » ; The selected
  build), `docs/solver.md` / `wiki/Solver.md` (tableau des résultats, plan des fichiers).
- ⏳ À voir par Sevih en vrai : la lisibilité du panneau en fenêtre normale (grille de stats au milieu, deux blocs
  de tuiles) et en Compact ; les tuiles montrent les pièces telles que capturées (pas la projection de reforge des
  cartes de la bande). Hors périmètre, non fait : sauvegarder une comparaison, comparer plus de deux builds.

### 🔍 Optimizer : infobulle « pourquoi cette pièce ? » sur les cartes de la bande, delta pondéré vs la pièce portée (G127) (2026-11-14)
- ✅ **Pourquoi.** Demande de Sevih du 14/11 : devant un résultat de l'Optimizer, on ne savait pas ce qu'une pièce
  apporte. Au survol d'une carte de la bande du bas, une infobulle dit maintenant ce que la pièce du build gagne (ou
  perd) en score par rapport à celle que le héros porte dans ce slot, stat par stat.
- ✅ **Logique pure (`apps/renderer/src/lib/solver/pieceDelta.ts`).** `pieceDelta(candidat, porté | null, priorité,
  ctx)` valorise chaque pièce SEULE sur la fiche du héros : `computeFinalStats(noGearStats, scaling, [pièce])` moins
  la fiche sans gear, sans bonus de set (`[]`), sur chaque axe de `FINAL_STAT_KEYS` (le registre, mêmes clés et même
  ordre que `SOLVER_STATS`, un test le garde ; la lib n'importe pas `screens/`). Un % compte donc en unités de stat
  finale (ATK% → ATK par la base et l'amplificateur du héros), comme le compose ; CHC lit la somme non bornée (un
  delta, pas un total). Pondération par `computeScore` lui-même, un axe à la fois (Δ / `STAT_NORMS` × poids × 100),
  pour que la normalisation ne puisse pas diverger du score ; le moteur et `ratings.ts` ne bougent pas. Rend par axe
  porté, candidat, delta, poids et delta pondéré, plus le total, `identical` (même uid : tout à zéro), `emptySlot` et
  `setChanged` (l'`armorSetId` du slot change). Le Talisman / l'EE candidat prend l'allocation de gemmes du build
  (`ctx.candidateGems` → `gemAllocationOverride` de `lib/presets/evaluate.ts`, réutilisé) ; une allocation vide
  laisse ses propres gemmes, le repli du moteur ; la pièce portée garde ses gemmes socketées (ce que le héros a
  aujourd'hui, ce que la carte compare).
- ✅ **Câblage.** `SelectedComposition` gagne `sheet` (`noGearStats` + `scaling` du compose que `BuilderScreen` fait
  déjà) ; `BottomGearBand` le reçoit (`sheet`) et calcule le delta dans le `useMemo` qui projette déjà les pièces :
  la pièce du build projetée (`projectPieceForReforge`, mêmes mode, ticks et Transistone que ses `addedTicks` /
  `transistoneTicks`) contre la pièce portée (`SlotDiff.worn` de `diffBuildVsLoadout`) projetée de la même façon,
  dans la priorité du solve (`resultsReforge.priority`) : les deux comme le solve les aurait notées.
- ✅ **Infobulle (`apps/renderer/src/screens/builder/PieceDeltaTooltip.tsx`).** Phrase de tête « +12.4 score vs the
  worn piece » (« vs the empty slot » sur un slot vide), « −3.1 score — kept for its set / effect » en ambre quand le
  total est négatif (le solver l'a prise pour un set, un effet requis, une main stat), « No stat is weighted in this
  solve's priority. » sans priorité, « Already equipped — the build keeps this piece. » pour la pièce déjà portée.
  Puis un tableau compact « Stat · Worn → this · Δ · Weight · Δ×w » des stats pondérées que l'une des deux pièces
  porte (ordre du vocabulaire, % à une décimale, plats entiers, vrai signe moins), les stats à poids nul repliées en
  « +N stats not weighted », le total en gras, et « Set bonus: see the Effects panel » quand la pièce change le set.
  Même mécanisme que les autres survols : `HoverCard` (portail, position fixe, bornée à la fenêtre) gagne deux props
  optionnelles, `delayMs` (ouverture après le délai, annulée si le pointeur part avant ; le focus ouvre tout de
  suite) et `helpCursor` (le curseur `?`, éteint sur une carte entière) ; ses deux usages existants ne changent pas
  (défauts 0 et vrai). La bande ouvre après 400 ms, ferme au départ du pointeur ; la carte est focusable au clavier
  (anneau cyan au `focus-visible`). Carte pleine et compacte : le même survol ; dans la carte double EE + talisman,
  chaque moitié a le sien (`ResultPairCell.wrap`, `design/GearCard.tsx`). Pas d'infobulle sur une carte vide, ni sans
  fiche composée.
- ✅ **Tests (`apps/renderer/test/pieceDelta.test.ts`, 9).** Sur le vrai contrat (`data/derived`, fiche d'un héros réel
  par `precomputeContext`) : arme vs arme portée, chaque delta égal à la différence des fiches des deux builds qui ne
  diffèrent que par ce slot (±4 sur les axes composés, ±0,1 sur les %), chaque pondéré = Δ / `STAT_NORMS` × poids ×
  100, et le total égal à la différence des `computeScore` des deux builds à une borne près calculée depuis ces
  tolérances, elle-même moins d'un dixième de l'écart (la preuve du « à la normalisation près », hors caps : CHC des
  deux builds sous 100) ; slot vide (côté porté à zéro, total = apport de la pièce au build) ; pièce identique (tout
  à zéro, « already equipped ») ; talisman avec cinq gemmes ATK% allouées contre le porté et ses quatre HP%
  socketées, puis allocation vide = ses propres gemmes ; changement de set. Rendu statique de l'infobulle : ordre des
  lignes, stat pondérée non portée absente, repli des poids nuls, `300 → 500`, `8.0% → 4.0%`, total en gras, phrase
  négative, ligne de set, cas sans priorité. Aucun test retiré.
- ✅ **Docs.** `wiki/Using-the-App.md` (cartes de l'Optimizer), `docs/solver.md` / `wiki/Solver.md` (cartes de pièces
  et arborescence), inventaires de tests (`docs/reference.md`, `wiki/Engine-Reference.md`).
- ✅ **Vérification.** `npm run typecheck` (dernière ligne `> tsc --noEmit`, sans erreur), `npm test` (dernière ligne
  `Tests  1219 passed (1219)`), `npm run lint` (`✖ 7 problems (0 errors, 7 warnings)`, comme avant).
- ⏳ **Pour Sevih.** Coup d'œil dans l'app : le délai de 400 ms (trop court en traversant la bande ?), la position de
  l'infobulle au-dessus d'une carte pleine (elle ne se retourne pas sous la carte si la place manque en haut), et le
  Talisman / l'EE dont seules les gemmes changent : même uid, donc « Already equipped » alors que le build re-socket
  les gemmes (la carte montre l'allocation) — à dire si l'infobulle doit alors parler des gemmes. Hors périmètre
  repéré : rien.

### 🧪 Banc de la synchronisation des tables en prod packagée (Linux), préchauffage des images rejoué après un lancement hors ligne (G126) (2026-11-14)
- ✅ **Pourquoi.** Puce « Vérif sync repo en prod packagé » du todo, jamais contrôlée depuis que `data-sync.yml` pousse
  les tables sur `main`. Lot de vérification : mesures sur l'exécutable empaqueté, un seul défaut trouvé et corrigé
  (préchauffage des images, plus bas) ; le mode de synchronisation n'est pas touché.
- ✅ **Banc.** `npm run desktop:build`, `npm run fetch-binaries -w @gear-solver/desktop` (plugin 0.5.4, icônes), `npm run
  pack -w @gear-solver/desktop` (« packaging platform=linux arch=x64 electron=45.2.3 appOutDir=release/linux-unpacked »).
  `release/linux-unpacked/outerpedia-gear-solver` lancé dans un `kwin_wayland --virtual` isolé (socket dédiée, bus
  D-Bus privé, 1600 × 1000) avec `--ozone-platform=wayland`, un `XDG_CONFIG_HOME` jetable par scénario et
  `GS_DEBUG=server`. Il n'y a pas de `desktop.log` sur `main` : le journal du processus principal est sa sortie
  standard, horodatée par le banc ; les durées sont prises du lancement du processus à la réponse `"phase":"done"` de
  `GET /api/data/startup-sync` (sondée toutes les 100 ms). Requêtes sortantes comptées par un petit proxy local branché
  sur les réglages du code (`OUTERPEDIA_CDN_BASE`, `OUTERPEDIA_RAW_BASE`, `OUTERPEDIA_IMAGE_BASE`) ; l'appel à
  `api.github.com` (en dur dans `repo-source.ts`) ne passe pas par lui, il y en a un par lancement en ligne. Le
  userData sous Linux est `$XDG_CONFIG_HOME/@gear-solver/desktop` (le `name` du paquet, pas le `productName`). Piège du
  banc : un shell qui exporte `ELECTRON_RUN_AS_NODE=1` fait tourner le binaire en Node (« bad option:
  --ozone-platform=wayland ») ; le banc le retire de l'environnement.
- ✅ **1. Premier lancement en ligne, userData vide.** Graine copiée à 1,81 s (« seeded derived from bundle », 22 fichiers
  de `resources/data/derived`), sync finie à 2,55 s, `startup-sync` à **2,63 s** (premier lancement à froid du binaire ;
  0,47 s au rejeu sur un autre userData vide). Résultat `fresh` « data up to date (fc3186f, data 46bb6a261cd2) » :
  **aucune table téléchargée**, et c'est le comportement voulu, la graine embarquée porte déjà le hash d'outerpedia
  main (`46bb6a261cd2`, resVersion 1.11.601, `version.json` du 07/11 ; main = `fc3186f` au moment du banc). Réseau
  (proxy) : 1 `version.json` de 113 octets sur jsDelivr, comparé puis non réécrit (corps identique), 1
  `game-version.json` (route `/api/game-version`, pas la sync) ; `repo-sha.json` écrit à `fc3186f…`. Le chemin de
  téléchargement est exercé au point 4. Le préchauffage tire **386 icônes** d'équipement et de gemmes de R2 (1,75 Mo
  en 1,5 s), marqueur `prefetch.json` 386/386.
- ✅ **2. Deuxième lancement, hash inchangé.** `startup-sync` à **0,55 s** (sync finie 0,33 s après « app ready »),
  `fresh` « data up to date (fc3186f) » : la porte du SHA répond sans même relire `version.json`. Aucun fichier écrit
  dans `outerpedia-cache` (`find -newer`), aucune requête jsDelivr ni R2 au proxy, seulement `game-version.json`.
- ✅ **3. Images.** Par le serveur local (`/img/*`, le même gestionnaire que les `<img>` du renderer ; le banc n'a pas de
  capture, l'app reste sur l'écran de première capture) : portrait `characters/faceicon/FI_2000001.webp` 1re vue 82 ms
  → **1 requête R2**, 2e et 3e vues 1,3 ms et 0,8 ms → 0 requête ; EE `characters/ee/2000001.webp` 36 ms puis 0,7 ms, 1
  requête au total. Au lancement suivant, ces deux images et une icône préchauffée
  (`equipment/TI_Equipment_Weapon_01.webp`) sont servies du disque en ~1 ms, **0 requête R2**. Au-dessus, Chromium
  garde aussi sa propre copie (`Cache-Control: max-age=86400`).
- ✅ **4. Patch simulé.** `OUTERPEDIA_REF=cdd8bf63…` (commit d'outerpedia main du 02/11, `version.json` resVersion
  1.11.504, hash `49a39d2e9dd6`) sur le userData du point 1 : `synced` « synced 22 tables @ cdd8bf6 », `startup-sync`
  à **4,75 s**, 22 fichiers téléchargés (5,3 Mo), 7 tables au contenu différent de main (md5), `repo-sha.json` et
  `version.json` au nouveau commit, préchauffage rejoué pour le nouveau hash (385 icônes, toutes déjà en cache). Retour
  sans `OUTERPEDIA_REF` : « synced 22 tables @ fc3186f » à **3,69 s**, les 22 tables identiques octet pour octet à
  l'état d'avant le patch, `/gamedata/version.json` resservi en 1.11.601 / `46bb6a261cd2`. Constat : jsDelivr a refusé
  5 fichiers sur 22 au premier passage (403 « Package size exceeded the configured limit of 50 MB », le dépôt
  outerpedia dépasse sa limite pour `gh/`), puis 1 sur 22 au retour ; le repli sur raw.githubusercontent les a tous
  servis (`fetchRepoFile`), sans erreur.
- ✅ **5. Hors ligne à cache froid.** `unshare -rn` seul ne suffit pas : root dans l'espace de noms, Electron refuse
  (« Running as root without --no-sandbox is not supported ») ; le banc lève `lo` dans `unshare -rn` puis relance
  l'app dans un `unshare -U --map-user=1000 --map-group=1000` imbriqué (même réseau coupé, utilisateur normal ;
  `curl https://api.github.com` y échoue en 8 ms). Graine copiée, `offline` « offline — using cached game data » à
  **0,30 s**, fenêtre chargée (lue par le port DevTools : assistant de première ouverture sur Setup, « data game
  1.11.601 · 46bb6a261cd2 »), `/gamedata/version.json` servi depuis la graine, un `POST /api/data/sync` manuel répond le
  même `offline`, processus vivant après 12 s, **aucun plantage**. Message : au lancement, aucun. `App.tsx` n'annonce
  le résultat du démarrage que pour `unavailable` et `error` ; une graine complète fait de ce cas un `offline` muet,
  et Settings › Data & updates n'y montre que « Game data version » (celle de la graine). Le bouton Sync du volet
  afficherait « Game data: offline — using cached game data. » dans le pied (`describeDataSync`), lu dans le code,
  pas cliqué au banc.
- ✅ **Défaut trouvé et corrigé : un lancement hors ligne annulait le préchauffage des images jusqu'au patch suivant.**
  `warmImageCache` (`apps/desktop/src/main.ts`) écrivait son marqueur `prefetch.json` quel que soit le résultat : hors
  ligne, `{"hash":"46bb6a261cd2","count":0,"of":386}`. Prouvé au banc : relancé en ligne sur ce userData, l'app ne
  tirait plus aucune icône (0 requête R2, pas de dossier `images/`) tant que le hash des données ne changeait pas ;
  les icônes n'arrivaient qu'une à une à l'affichage. `prefetchImages` (`img-cache.ts`) rend désormais `{ cached,
  failed }` (`failed` : tout échec autre qu'un 404 du bucket, erreur réseau, délai, 5xx), et le marqueur n'est écrit que
  sans échec ; la ligne de journal le dit (« …, 386 failed (retried next launch) »). Un 404 reste définitif, comme
  avant. Rejoué sur une nouvelle build `--dir` : hors ligne « 0/386 cached …, 386 failed », pas de marqueur ; relancé en
  ligne, « 386/386 cached », marqueur écrit. Docs : `wiki/Engine-Reference.md` (préchauffage) ; `docs/reference.md`
  ne le décrit pas.
- ✅ **Tests.** `apps/desktop/test/img-cache-prefetch.test.ts` (nouveau, 4 tests, `fetch` stubé) : tout en cache sans
  échec ; une image déjà sur disque sautée sans requête ; hors ligne 0 en cache, 3 échecs ; un 404 n'est pas un échec,
  un 503 l'est. Desktop 263 → 267.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur) ; `npm test` → core « Tests 169 passed
  (169) », desktop « Tests 267 passed (267) », renderer « Tests 1210 passed (1210) » (dernière ligne) ; `npm run lint`
  → « ✖ 7 problems (0 errors, 7 warnings) », comme avant. Rien de `apps/desktop/release/` ni de `dist/` commité.
- ⏳ **Sevih** sur le fixe, installeur Windows : le même banc (1er lancement à userData vide, dossier attendu
  `%APPDATA%\@gear-solver\desktop\outerpedia-cache` à confirmer ; 2e lancement instantané ; Wi-Fi coupé à userData vide
  = démarrage sur la graine sans plantage). À décider : un `offline` au lancement mérite-t-il un mot (toast ou ligne
  dans Data & updates), aujourd'hui muet par choix de `App.tsx` ; et les 403 de jsDelivr sur outerpedia (dépôt au-delà
  de 50 Mo), qui font passer une partie de chaque nouvelle sync par raw.githubusercontent.

### 🐞 Gear › Pieces : l'auto-prune attend l'inventaire chargé et garde grisée la valeur hors portée d'un preset appliqué (G125) (2026-11-14)
- ✅ **Quoi.** Les deux derniers bugs de l'audit G69 (section « Bugs trouvés par l'audit du 2026-10-29 » du todo,
  retirée). Tous deux dans l'auto-prune des puces de Gear › Pieces et › Scrap
  (`apps/renderer/src/screens/inventory/InventoryScreen.tsx`), seule exception touchée à la note « À NE PAS toucher »
  du todo, comme G70.
- ✅ **(c) Inventaire pas encore chargé : établi sans effet en usage packagé.** `App.tsx` monte avec `inv = null` et
  `refreshInventory("Auto-import")` le remplit ensuite ; `gs.tab` est durable, donc l'onglet Gear s'ouvre bien
  avant la fin de l'import à chaque lancement. Mais `GearScreen` rend `FirstCapture` tant que `inventory` est nul,
  si bien qu'`InventoryScreen` ne monte jamais sans inventaire ; et un rechargement du renderer qui garderait la
  session n'existe plus en packagé (le menu de `apps/desktop/src/menu.ts` n'a ni Reload ni Force reload, Ctrl+R et F5
  ne rechargent rien ; reste la console F12). Au lancement, la session repart de toute façon vide. Corrigé quand même
  (ne coûte rien) : un drapeau `inventoryReady` (`inventory !== null`) plutôt que le tableau `ui` vide ; l'auto-prune
  ne tourne pas tant qu'il est faux, `inventoryReady` est dans ses dépendances, si bien qu'il repasse à l'arrivée de
  l'inventaire ; un inventaire chargé mais vide prune comme avant. La ligne de compte ci-dessous attend le même drapeau.
- ✅ **(b) Preset appliqué sur une autre portée : la valeur reste, grisée.** Le bug vivait dans Gear › Pieces, pas dans
  le Builder : le Builder n'a pas d'auto-prune (`loadPreset` du réducteur de `lib/solver/builderFilters.ts` remplace
  les filtres tels quels). Dans Gear, l'Apply d'un preset de la `FilterModal` qui change les emplacements (ou
  l'onglet, bascule sur All de G70) changeait les disponibilités, l'auto-prune repassait et retirait en silence une
  valeur absente de la nouvelle portée (Casque + sub EFF sans casque EFF). Décision de Sevih : même traitement que
  la même portée. `applyFilters` note le filtre appliqué dans `appliedRef` ; tant que le filtre courant est cet objet,
  l'auto-prune le laisse entier (`prev === appliedRef.current`), et la modale affiche déjà la valeur hors vue
  grisée, avec le `title` « No piece in the current view », retirable d'un clic (G70). Un changement de portée fait
  à la main (onglet via `setTab`, puce de la `SlotBar` via `toggleSlot`, drill) efface la marque et prune comme avant ;
  tout autre filtre qui prend la place (autre règle de Scrap, autre vue) n'est pas cet objet et prune aussi. Une
  ligne ambre « N filters without an available piece » (« 1 filter… » au singulier) s'affiche au-dessus du
  `SortHeader`, à l'endroit de l'avis sur les prix de recyclage, sans le remplacer quand les deux s'affichent (deux
  lignes) ; elle compte les valeurs sélectionnées que la modale grise (Main, Sub, Set, Class, Star, Grade, Quality,
  Reachable, Passives) et vaut aussi pour la même portée.
- ✅ **Tests.** `apps/renderer/test/inventoryScreen.test.ts` (11 → 18) : inventaire absent → puces gardées en
  session, pas de ligne ; inventaire chargé vide → pruné ; inventaire arrivé après le montage → seul `eff`
  (indisponible) retiré, `atkPct` gardé ; preset Casque + EFF appliqué sur Gear sans emplacement (EFF seulement sur
  des bottes) → EFF présent, absent des disponibilités de la modale, ligne « 1 filter without an available piece » ;
  retrait d'un clic puis Apply → ligne disparue ; même portée → valeur gardée et comptée ; puce Talisman cliquée
  ensuite → prunée. Sans la correction, quatre échouent (inventaire absent, arrivée après montage, preset Casque + EFF,
  même portée par la ligne), passent avec.
- ✅ **Docs.** `wiki/Using-the-App.md` (Filter sets : valeur hors vue gardée même quand le preset change les
  emplacements ou l'onglet, ligne de compte) ; `docs/solver.md` et `wiki/Solver.md` ne décrivent pas l'auto-prune,
  inchangés.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur) ; `npm test` → core « Tests 169 passed
  (169) », desktop « Tests 263 passed (263) », renderer « Tests 1210 passed (1210) » (dernière ligne) ;
  `npm run lint` → « ✖ 7 problems (0 errors, 7 warnings) », comme avant.
- ⏳ **Sevih** sur le fixe : Gear › Pieces, onglet Gear, un preset Casque + une sub qu'aucun casque ne porte →
  valeur grisée dans la modale, ligne ambre au-dessus du tri, rien de retiré ; un clic sur une puce d'emplacement la
  retire comme avant.

### 🃏 Cartes de gear de l'Optimizer : main stats à droite de l'icône, Never use en haut à droite (G124) (2026-11-14)
- ✅ **Pourquoi.** Demande de Sevih du 14/11 : resserrer les cartes de la bande de l'Optimizer. Le bloc « main rolls »
  pleine largeur coûtait une rangée sous l'icône, et le bouton « Never use » prenait un pied entier.
- ✅ **Main stats dans la colonne de l'icône.** `FullBody` (`apps/renderer/src/design/GearCard.tsx`) range les main
  stats dans la colonne à droite de l'icône de 80 px, sous la rareté et la ligne slot / classe (`classLimit` reste
  sur la ligne du slot), avant le portrait du porteur. Même ligne qu'avant (icône de stat, nom, valeur en mono),
  compactée : 12 px au lieu de 13, icône 16 au lieu de 18, `gap-1.5`, `space-y-1` ; le nom prend `truncate` avec
  son `title`, la valeur reste entière (`shrink-0`), si bien que les deux mains d'une arme tiennent dans la hauteur
  de l'icône sans passer sous le portrait. La carte perd une rangée. C'est le même composant partout : la HoverCard
  de Gear (`inTooltip`) et la carte d'inspection de Gear › Pieces suivent la même disposition.
- ✅ **« Never use » en haut à droite.** `GearCardBody` reçoit `headerAction` (un `ReactNode`), rendu au bout de la
  rangée du nom (`ml-auto shrink-0 self-start`), au-dessus du portrait ; `GearCardPanel` y passe un petit bouton :
  icône ⊘ + « Never use », ou ⊘ + « Never used — click to allow » une fois la pièce exclue (même teinte rose, même
  `title` = `excludeHint`, `aria-pressed` en plus, comme l'action compacte). Le pied ne garde qu'« Optimize wearer → »,
  donc il n'existe plus que dans Gear (`ItemDetail`, qui passe `onOptimizeWearer`) : dans l'Optimizer, il disparaît.
  Le libellé exclu passe de « ⊘ Never used — click to allow » (glyphe dans le texte) à l'icône SVG + « Never used —
  click to allow » : le nom accessible perd le ⊘, comme celui de l'action compacte.
- ✅ **Carte compacte.** Corps inchangé ; son action icône (`CardActions`, mêmes `aria-label` « Never use » / « Never
  used — click to allow », même état pressé) quitte le pied (`CompactExcludeFooter` devient `CompactExcludeAction`)
  pour le bout de la rangée d'en-tête, après les étoiles / enhance et le portrait : c'est un élément `shrink-0` de la
  même ligne flex, il ne chevauche rien, le nom (`flex-1`, `wrap-break-word`) se replie plus tôt. La carte double
  EE + talisman (`ResultPairDetail`, `PairCell`) suit : une action par moitié (« Never use EE », « Never use
  talisman »), en haut à droite de chacune, plus de pied ; seul reste le filet entre les deux moitiés.
- ✅ **Tests.** `gearCard.test.ts` (11 → 13) : main stats dans la colonne de l'icône (ordre du DOM icône → rareté →
  slot → mains → portrait → subs, deux mains, 12 px, nom coupé avec `title`) et `headerAction` au bout de la rangée
  du nom (plein) ou après le portrait (compact). `compactCard.test.ts` : l'action compacte est dans l'en-tête (après
  l'enhance, avant les subs, plus de `border-t`) ; la carte pleine porte « Never use » après le nom et avant l'icône,
  sans pied, sans `w-full`, état exclu rose et pressé ; la carte double place chaque action en haut de sa moitié ;
  la bande (pleine et compacte) a huit boutons et aucun pied. `gearDetailWearer.test.ts` : « Optimize wearer → »
  seul dans le pied de Gear, « Never use » au-dessus de l'icône, pas de pied sans le lien. Aucun test retiré.
- ✅ **Docs.** `wiki/Using-the-App.md` (cartes de l'Optimizer, version compacte, carte de Gear › Pieces),
  `wiki/Solver.md` / `docs/solver.md` (disposition, mode compact, Never use) et les inventaires de tests
  (`docs/reference.md`, `wiki/Engine-Reference.md`).
- ✅ **Vérification.** `npm run typecheck` (dernière ligne `> tsc --noEmit`, sans erreur), `npm test` (dernière ligne
  `Tests  1203 passed (1203)`), `npm run lint` (`✖ 7 problems (0 errors, 7 warnings)`, comme avant).
- ⏳ **Pour Sevih.** Coup d'œil dans l'app : une arme à deux main stats à long nom (« Critical Damage » coupé ?) et
  un nom de pièce long sur deux lignes à côté de « Never used — click to allow » sur une colonne de 320 px ; en
  compact, un nom de set long à côté des étoiles, du portrait et de l'icône. La carte de Gear › Pieces change aussi
  (même `GearCardPanel`) : « Never use » y monte en haut à droite, « Optimize wearer → » reste en bas.

### 📦 Bumps Dependabot repris sur main : Electron 45, electron-builder 26.18, wait-on 9, plugin-react 5.2, groupe minor/patch, actions/checkout 7 (G122) (2026-11-07)
- ✅ **Pourquoi.** Cinq PR de Dependabot attendaient (#52 groupe minor/patch, #46 Electron, #44 `wait-on`, #43
  `@vitejs/plugin-react`, #41 `actions/checkout`) ; elles sont reprises à la main sur `main`, banc compris, et
  Dependabot les fermera de lui-même quand `main` portera les versions. React 19 (#45, CI rouge) est hors lot. Aucune
  PR touchée, rien de poussé.
- ✅ **Bumps (ancienne → nouvelle plage, version résolue dans le lock).** `apps/desktop/package.json` : `electron`
  `^44.9.3` → `^45.2.1` (résolu 45.2.3), `electron-builder` `^26.15.3` → `^26.18.0`, `electron-updater` `^6.8.9` →
  `^6.8.11` (dans `dependencies` et dans `build.extraMetadata.dependencies`, comme le fait la PR #52), `@types/node`
  `^26.6.5` → `^26.6.6`. `apps/renderer/package.json` : `@tanstack/react-virtual` `^3.14.21` → `^3.14.24` (résolu
  3.14.26, `virtual-core` 3.19.6 → 3.19.11), `@vitejs/plugin-react` `^4.3.4` → `^5.2.0` (était 4.7.0 au lock).
  Racine : `typescript-eslint` `8.72.0` → `8.72.1` (épinglé, toute la famille `@typescript-eslint/*` suit),
  `wait-on` `^8.0.1` → `^9.5.1` (était 8.0.5). `.github/workflows/data-sync.yml` : les deux `actions/checkout`
  passent de `@11d5960a… # v4.4.0` à `@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1`, le SHA déjà utilisé par
  `ci.yml` et `publish-wiki.yml` ; rien d'autre dans les workflows.
- ✅ **`build.electronVersion` suit l'installé : `"45.2.3"`.** electron-builder lit ce champ pour télécharger le
  binaire à empaqueter, et depuis la montée 44 les deux bougent ensemble (la 26.x refuse une version non épinglée).
  `npm install` a résolu `^45.2.1` en 45.2.3 : épingler 45.2.1 aurait livré un autre binaire que celui du dev, d'où
  45.2.3. La plage du `devDependencies` reste `^45.2.1`, celle de la PR #46. Rien d'autre ne bouge dans la config
  electron-builder.
- ✅ **plugin-react s'arrête à la 5.2.0, la 6 attend Vite 8.** La PR #43 vise la 6.1.2, dont les `peerDependencies`
  exigent `vite` `^8.0.0` (pair obligatoire ; seuls `oxc-transform-react`, `@rolldown/plugin-babel` et
  `babel-plugin-react-compiler` sont optionnels), alors que le renderer est en `vite` `^6.4.3` : la 6 passerait
  l'install en pair non satisfait. La 5.2.0 accepte `vite` `^4.2.0 || … || ^8.0.0` et Node `^20.19.0 || >=22.12.0` ;
  `vite.config.ts` appelle `react()` sans option, rien à adapter. Elle tire `react-refresh` 0.17.0 → 0.18.0 et
  `@rolldown/pluginutils` 1.0.0-beta.27 → 1.0.0-rc.3. plugin-react 6 et Vite 8 iront ensemble dans un lot à part ;
  la PR #43 restera donc ouverte d'ici là.
- ✅ **Notes d'Electron 45 lues (« Breaking API Changes (45.0) », electronjs.org/docs/latest/breaking-changes) :
  rien ne nous touche.** Retirés ou changés : shims Node (`events`, `timers`, `url`, `Buffer`) des preloads
  sandboxés et `EventEmitter` natif d'`ipcRenderer` ; Node dans les workers de sous-frames ; preloads des frames
  `chrome-extension://` ; `getUserMedia` `chromeMediaSource: 'desktop'` ; `contentTracing.enableHeapProfiling()`
  et le format JSON de `stopRecording()` ; `display-capture` dans `setPermissionRequestHandler` ;
  `document.requestStorageAccessFor` désactivé ; descripteurs de fichiers ASAR utilisables par `fs` seulement
  (`EBADF`/`EACCES` en accès brut, `fs.stat` suit les liens) ; enfants `window.open()` des fenêtres non sandboxées
  dans leur propre processus ; `safeStorage` synchrone déprécié (retiré en 46). Chez nous : aucun preload (la
  fenêtre de `apps/desktop/src/main.ts` a `contextIsolation`, `sandbox: true`, `nodeIntegration: false`), aucun
  `ipcRenderer`, `safeStorage`, `contentTracing`, `getUserMedia`, `setPermissionRequestHandler`, `window.open` ni
  accès brut à l'ASAR (`grep -rnE` sur `apps/desktop/src` et `apps/renderer/src`) ; le desktop n'importe
  d'`electron` que `app`, `BrowserWindow`, `dialog`, `Menu`, `shell` et le type `MenuItemConstructorOptions`. Aucun
  code applicatif modifié.
- ✅ **wait-on 9 : même appel.** La 9.0.0 ne fait que retirer les Node non maintenus (supportés : 20, 22, 24) ;
  `npx wait-on --help` documente toujours `http-get://`, l'appel `wait-on http-get://localhost:5173` du script
  `desktop:dev` reste valable tel quel.
- ✅ **`package-lock.json`.** `npm install` à la racine : +170 / −184 lignes ; en plus des paquets ci-dessus,
  `app-builder-lib`, `dmg-builder`, `electron-publish`, `electron-builder-squirrel-windows` 26.15.3 → 26.18.0,
  `builder-util` → 26.16.0, quelques `semver` imbriqués en patch, `@peculiar/webcrypto` 1.7.1 → 1.7.2,
  `@noble/hashes` remonté en 1.8.0 au premier niveau (la copie imbriquée sous `pkijs` disparaît), et la ligne
  `version` du workspace desktop resynchronisée de 1.15.0 sur le 2.0.0 du `package.json`.
- ✅ **`npm audit` : 16 vulnérabilités (15 modérées, 1 haute), pas 0, et ce sont exactement les mêmes qu'avant le
  lot** (même compte sur le lock de `HEAD`, audité par `npm audit --package-lock-only` sur une copie). Deux avis,
  apparus depuis le dernier audit à 0 : `joi` 18.0.0 – 18.3.0 (haute, GHSA-4528-x5fx-h6hg, split quadratique de
  `string().email({ multiple: true })`), tiré par `wait-on` (joi 18.3.0 au lock, `wait-on` 9.5.1 demande
  `^18.2.9`), corrigeable par `npm audit fix` dans le lock seul ; `minimatch` 7.0.0 – 11.0.0 (modérée,
  GHSA-g3hv-75wg-m249), tiré par `eslint` 10, `typescript-eslint`, `@eslint/config-array` et `app-builder-lib` /
  `@electron/universal` (les 14 autres modérées en sont les parents), pour lequel npm ne propose qu'un
  `--force` qui redescendrait `eslint` en 9 et `electron-builder` en 25. Rien n'est corrigé ici (hors périmètre :
  ni `joi` ni `minimatch` ne sont dans la liste du lot) ; tout est en outillage de dev ou de build, rien n'est
  embarqué dans l'app.
- ✅ **Build et pack.** `npm run build` (core + renderer : « ✓ built in 1.06s ») ; `npm run build -w
  @gear-solver/desktop` (`tsc -p .`, sans erreur) ; `npm run pack -w @gear-solver/desktop` → « electron-builder
  version=26.18.0 », « packaging platform=linux arch=x64 electron=45.2.3 appOutDir=release/linux-unpacked »,
  binaire téléchargé et extrait, sans erreur ; `latest.yml` et `latest-linux.yml` de `release/` intacts (seul
  `builder-debug.yml` réécrit, non suivi par git comme tout `apps/desktop/release/`).
- ✅ **Lancement de l'exécutable empaqueté, sans affichage réel.** Pas de `xvfb-run` ni de `Xvfb` sur le poste :
  lancé dans un `kwin_wayland --virtual` isolé (socket dédiée, 1600 × 1000) avec `--ozone-platform=wayland` et un
  `XDG_CONFIG_HOME` jetable (aucun userData réel touché). Après 15 s le processus vit, `GET
  http://127.0.0.1:17891/` → 200 avec `<title>Gear Solver · Outerpedia</title>`, et le renderer a écrit son
  sessionStorage (`gs.builds.filters`) : la page s'est bien chargée dans Electron 45. Journal : un avertissement
  Chromium « '--ozone-platform=wayland' is not compatible with Vulkan » (sans effet, propre au mode virtuel) et
  « auto-update disabled: Not started from the AppImage file », attendu pour un `--dir`. Processus arrêtés par PID.
- ✅ **Vérification.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer, sans erreur, code de
  sortie 0) ; `npm test` : dernière ligne `Tests  1199 passed (1199)` (renderer, 108 fichiers ; core 169 et desktop
  263) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `docs/release-notes.md › [Unreleased]` : une ligne « Electron 45 », comme pour la montée 44.
  `docs/STATUS.md`, `docs/todo.md`, le README et `wiki/` ne citent aucune version bumpée : inchangés.
- ⏳ **Sevih** : banc Windows de l'installeur sur le fixe (lancement, Settings › Setup, capture au lobby,
  auto-update depuis la 2.0.0) avant la prochaine release ; fermer ou laisser Dependabot fermer #52, #46, #44 et
  #41 après le push ; #43 reste ouverte jusqu'au lot plugin-react 6 + Vite 8 ; décider d'un `npm audit fix`
  (lock seul) pour `joi`.

### 🔤 Derniers écarts au glossaire 5.c dans le code : Apply to snapshot, Preset, volets de Settings (G123) (2026-11-07)
- ✅ **Pourquoi.** Point ⏳ « Écarts au glossaire restés dans le code » laissé par U14 (G106) : des chaînes visibles
  gardaient des mots que le glossaire de `docs/ux-audit-2026-11-01.md` § 5.c bannit (« Apply locally », qui fait
  croire à une action en jeu, « outfit », « saved preset », « current gear », « item » pour une pièce,
  « optimization » dans une aide), et deux textes décrivaient mal le modal Settings. Lot de libellés : aucun
  comportement, aucun contrôle déplacé, aucune clé `gs.*` touchée.
- ✅ **Libellés changés (avant → après).** Worklist (`screens/WorklistScreen.tsx`) : bouton par carte « Apply
  locally » → « Apply to snapshot » ; infobulle des lignes de gemmes « Socket in-game — Apply locally / Apply all
  don't socket gems. » → « … Apply to snapshot / Apply all … » (les textes de « Apply all » des lignes ~177 et ~304
  ne citaient déjà plus que « Apply all » : rien à changer). Heroes (`screens/BuildsScreen.tsx`) : infobulle
  « Saved preset: ‹nom› » → « Preset: ‹nom› ». Optimize preset → (`lib/presets/optimize.ts`) : « ‹slot›: not in the
  outfit — no effect filter. » → « not in the preset », « No outerpedia reco: substats from the outfit only. » →
  « from the preset only », `presetOptimizeNote` « from the outfit + outerpedia's "‹build›" reco » / « from the
  outfit » → « from the preset … ». Presets (`screens/presets/PresetsScreen.tsx`) : « Add the heroes who will share
  this outfit » → « … this preset » ; phrase de tête « A preset is one reference hero's outfit » → « … reference
  hero's loadout » ; infobulle des gemmes d'EE « … score best with this outfit » → « … with this preset » ; perte
  « vs their current gear » / « vs current gear » → « vs their loadout » / « vs loadout ». En-tête
  (`design/Shell.tsx`) : infobulle du bouton Settings « Open Settings (setup checklist, solver, data, backup, debug,
  logs) » → « Open Settings (Setup, Data & updates, Solver, Display, Backup, Advanced) », les six volets de `TABS`.
  Gear (`screens/inventory/ItemDetail.tsx`) : « No item selected » → « No piece selected » (l'exemple même du
  glossaire). Optimizer (`screens/builder/BuilderToolbar.tsx`) : infobulle du filtre « (instant after the first
  optimization) » → « (instant after the first solve) ». Settings › Display (`lib/settings.ts`, aide de compact
  cards) : « no item icon … set names instead of item names » → « no piece icon … piece names ».
- ✅ **Commentaires.** `design/settings/SettingsModal.tsx` : l'en-tête disait que le volet Setup « self-dismisses once
  the checks pass » ; c'est faux (`onReady` ne fait que poser `gs.onboarding.done` et relire le statut du plugin,
  le modal reste ouvert) : il dit maintenant que le wizard marque l'onboarding fait (plus d'ouverture au lancement)
  et reste ouvert. Les deux commentaires de `WorklistScreen.tsx` qui nomment le bouton suivent le nouveau nom.
- ✅ **Docs, des deux côtés.** `wiki/Using-the-App.md` (section Worklist) et `wiki/FAQ.md` : « Apply locally » →
  « Apply to snapshot ». `docs/solver.md` et `wiki/Solver.md` : Apply locally → Apply to snapshot (Worklist et
  arborescence), « vs current gear » → « vs loadout » ; `docs/solver.md` cite aussi la ligne de statut d'Optimize
  preset → (« from the preset + outerpedia's … », « from the preset »). `wiki/Engine-Reference.md` : « the
  Worklist's Apply locally » → « Apply to snapshot », « filter presets » → « filter sets », « best outfit » → « best
  loadout », « current gear » → « loadout » (×2), « from the outfit alone » / « empty outfit » → « preset » ;
  noms de tests, de fonctions et de clés cités tels quels intacts.
- ✅ **Tests.** `apps/renderer/test/presetOptimize.test.ts` : les quatre attentes de notes et de ligne de statut
  suivent « preset » ; `apps/renderer/test/compactCard.test.ts` : la bande vide ne contient jamais « No piece
  selected » (la consigne de l'Inventory, renommée) ; aucun test retiré. `npm run typecheck` : dernière ligne
  `> tsc --noEmit` (sans erreur) ; `npm test` : dernière ligne `Tests  1199 passed (1199)` (renderer, 108 fichiers ;
  core 169 et desktop 263 inchangés) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Laissé, et pourquoi.** Identifiants et commentaires (`outfitWeight`, `outfitUids`, les commentaires
  « outfit » de `lib/presets/*`, `lib/storage/*`, `equip.ts` et `lib/storage/worklist.ts` qui citent encore
  « Apply locally ») ; le nom de test « Apply all and Apply locally agree » (`worklist.test.ts`) et ceux de
  `presets.test.ts` / `cpPin.test.ts` en « current gear » ; « optimization(s) » de `wiki/Solver.md` § 7, de
  `wiki/Engine-Reference.md`, de `wiki/Home.md` et de `wiki/Roadmap.md` (optimisations de l'algorithme ou prose, pas
  une aide de l'interface) ; « target preset » d'`Engine-Reference.md` (c'est bien un preset du jeu) ; l'onglet
  « Presets » (le terme retenu) ; le libellé « LV ‹n› » des lignes de sous-stats des cartes (`design/GearCard.tsx`),
  qui affiche le total de ticks (base + reforges) et non le palier de base : le glossaire ne bannit « LV » que comme
  synonyme de Tier, et le renommer serait un changement visuel non demandé.
- ⏳ **Pour Sevih.** Dire si « LV ‹n› » des cartes doit devenir autre chose (ticks ?) ; rien d'autre.

### 🔺 Optimizer, colonne « to do » : l'ascension comptée en +10R9 (G121) (2026-11-07)
- ✅ **Pourquoi.** En reforge +10R9 (`ascended10`), la cellule « to do » et son infobulle ne disaient jamais
  « to ascend », alors que les 3 reforges au-delà de R6 exigent l'ascension d'une 6★ Unique (remarque laissée par
  G116). Cause : `buildTodoOf` comptait l'ascension sur `ceiling.ascended && !piece.ascended`, et le plafond
  d'`ascended10` garde `ascended: false` — un drapeau de formule de main stat et de passif (`reforgePlansOf`), laissé
  tel quel.
- ✅ **Le critère.** `apps/renderer/src/screens/builder/buildTodo.ts` : une pièce non `ascended` compte « to ascend »
  quand son plan dans le mode passe par l'ascension, `ceiling.ascended` OU `budget > maxReforgesOf(piece, false,
  rules)` (le budget de `pieceReforgePlan` dépasse le compte de reforges de la pièce non ascendue : le mode lui prend
  le bonus d'ascension). +15R9 et +10R6 inchangés ; en +10R9 une 6★ Unique non ascendue compte « 1 to ascend » en
  plus de ses 3 reforges ; une pièce qui ne peut pas ascender (sous 6★, ou 6★ non Unique) n'a jamais de budget
  au-delà de son compte et ne compte toujours pas. `reforgePlansOf`, `pieceReforgePlan`, le moteur, le worker et le
  tri de la colonne intacts.
- ✅ **Tests.** `apps/renderer/test/buildTodo.test.ts` (7 → 9, règles réelles d'`enhance.json`) : le cas +10R9 d'une
  6★ Unique +10 R6 devient 3 reforges + 1 to ascend, infobulle « 1 piece — 3 reforges, 1 to ascend » ; +10R9 sur une
  pièce déjà ascendue à +10 R6 → 3 reforges, pas d'ascension (« 1 piece — 3 reforges ») ; +10R9 sur une 6★ `rare`
  R6 et une 5★ `unique` R0 → 5 reforges, rien à ascender. `npm run typecheck` : dernière ligne `> tsc --noEmit`
  (sans erreur) ; `npm test` : dernière ligne `Tests  1199 passed (1199)` (renderer, 108 fichiers ; 1197 avant le
  lot ; core 169 et desktop 263 inchangés) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (colonne « to do » : le critère d'ascension, la phrase « en +10R9
  l'ascension n'est pas listée » retirée), `docs/reference.md` + `wiki/Engine-Reference.md` (`buildTodo` 9 tests).
  `wiki/Using-the-App.md` reste juste (« still to be enhanced, reforged or ascended »), non touché.
- ⏳ **Sevih, sur le fixe** : Optimizer en reforge +10R9 avec une 6★ Unique +10 R6 non ascendue dans un build → la
  cellule « to do » la compte et son infobulle dit « …, 3 reforges, 1 to ascend » ; une pièce déjà ascendue ou une
  pièce non Unique n'y ajoute pas d'ascension.

### 🔄 Data sync : les tables synchronisées sont poussées sur main, plus de PR (G120) (2026-11-07)
- ✅ **Pourquoi.** Qu'un patch du jeu ne demande plus rien côté gear-solver. L'app packagée suit déjà les tables
  d'outerpedia à l'exécution (`apps/desktop/src/data-sync.ts`, mode REPO) ; il restait la PR `data-sync/*` que
  `.github/workflows/data-sync.yml` ouvrait chaque jour pour le miroir committé (`data/derived` +
  `apps/desktop/src/game-client.json`), à merger à la main.
- ✅ **Le workflow.** L'étape « open the PR » devient « commit to main » : même commit (`chore(data): tables $RES
  ($HASH) from outerpedia $OUTERPEDIA_SHA`, auteur github-actions[bot]) et `git push origin HEAD:main`. Le checkout
  d'un run planifié ou manuel est sur la branche locale `main` (pas de HEAD détaché) avec le jeton persisté : pas de
  `git switch`. Course avec un push humain : un push refusé fait un `git pull --rebase origin main` puis un second
  push ; un second échec laisse le run rouge, le run du lendemain repart d'un checkout frais. Gardés : le garde
  `git status --porcelain` (fichier non suivi compris ; arbre propre = « nothing to push »), typecheck + `npm test`
  avec `OUTERPEDIA_PATH` avant le push (un échec ne pousse rien), le résumé `$GITHUB_STEP_SUMMARY` (journal de
  `sync.mjs`, `git show --stat` du commit poussé, changement de `client` de `game-client.json`). Retirés : la
  branche `data-sync/$res-$hash`, le test `git ls-remote` de branche déjà proposée, le corps de PR, `gh pr create`,
  la fermeture des anciennes PR, et `pull-requests: write` (`contents: write` suffit). L'en-tête dit la règle
  (« pushed to main, never released from here ») et pourquoi typecheck + tests tournent ici (un push par
  `GITHUB_TOKEN` ne déclenche pas `ci.yml`).
- ✅ **Protection de branche.** `gh api repos/Sevih/gear-solver/branches/main/protection` : 404 « Branch not
  protected », et `rulesets` vide : rien ne bloque le push direct du bot.
- ✅ **Docs.** `docs/architecture.md` et son miroir `wiki/Architecture.md` (§ data sync) et `docs/STATUS.md` disent le
  push direct sur `main` après typecheck et tests, sans PR, et que l'app en prod n'attend pas ce commit (mode REPO).
  Aucune autre mention d'une PR de tables dans `docs/`, `wiki/` ni `README.md`.
- ✅ **Vérification.** YAML relu et chargé par `js-yaml` (`actionlint` absent du poste). Rejeu à blanc de l'étape de
  synchro : `data/derived` et `game-client.json` copiés hors dépôt (`cp -a`), `OUTERPEDIA_PATH=../outerpedia node
  data/sync.mjs` → `synced 22 tables`, `derived version: 46bb6a261cd2`, `synced game-client.json` ; `git status
  --porcelain` montre sept tables modifiées (`characters`, `equipment`, `items`, `multi-tier-passives`, `options`,
  `sets`, `version.json` : 1.11.504 → 1.11.601), donc le run aurait poussé ; restauration depuis la copie, aucune
  table dans ce commit. `npm run typecheck` : `tsc --noEmit` sans erreur. `npm test` : core `Tests  169 passed
  (169)`, desktop `Tests  263 passed (263)`, renderer `Tests  1197 passed (1197)`. `npm run lint` : `✖ 7 problems
  (0 errors, 7 warnings)`, le même compte qu'avant.
- ⏳ **Sevih.** Premier vrai run à surveiller (`gh workflow run data-sync.yml` ou le run de 09:00 UTC) : il poussera
  les tables 1.11.601 sur `main`. La PR `data-sync/*` encore ouverte (#54) et sa branche ne sont plus fermées par le
  workflow : à fermer à la main. Hors périmètre, repéré : `data-sync.yml` épingle `actions/checkout`
  v4.4.0, `ci.yml` v7.0.1.

### 🧪 Test de remplissage des gemmes d'un héros sans crit : Tamamo-no-Mae à la place de Rhona (G119) (2026-11-07)
- ✅ **Pourquoi.** Dans `apps/renderer/test/gemFill.test.ts`, le test « a noCrit hero takes no CHD as filler while a
  useful gem is left » prenait **Rhona (2000008)** comme héros noCrit qui scale sur l'ATK. Avec la table 1.11.601,
  Rhona devient un HP-scaler (`dmgStat: "hp"` à la place de `dmgSec: [{ hp, 0.02 }]`, `bestSkill` S2 burst 3
  facteur 1900) : les gemmes ATK% ne lui rapportent plus rien non plus et le remplissage retombe à la grandeur
  brute (reçu `[DMGUP6, CHD6, CHD6, CHD6, CHD6]`, attendu `[DMGUP6, ATK5, ATK5, ATK5, CHD6]`). Le test vérifie un
  fait du moteur, pas Rhona : il doit tenir sur les deux tables.
- ✅ **Le héros.** **Tamamo-no-Mae (2000086)** est le seul héros `noCrit: true` sans `dmgStat` ni `dmgSec`, vérifié
  dans `characters.json` sur les deux tables (1.11.504 et 1.11.601, même `bestSkill` S3 facteur 2490) ; Rhona et
  Nella (2000091) sont HP-scalers en 1.11.601. `2000008` devient `2000086` et le commentaire dit pourquoi (noCrit ET
  dégâts sur l'ATK, Rhona scalant sur l'HP depuis la 1.11.601). Même pool, mêmes attentes, qui tiennent telles
  quelles : `DMGUP6` puis les trois `ATK5` puis un `CHD6` en talisman, cinq `CHD6` en EE.
- ✅ **Les deux tables.** `data/derived` copié hors dépôt (avec `apps/desktop/src/game-client.json`, que
  `data/sync.mjs` rafraîchit aussi), `npm test` sur la 1.11.504, puis `node data/sync.mjs` (1.11.601, hash
  `46bb6a261cd2`) et `npm test` à nouveau, puis restauration depuis la copie : `git status --short` ne montre que le
  test (et ce changelog). Le bloc « offensive ratings (Rhona / K.Tamamo / G.Nella) » de
  `apps/renderer/test/solver.test.ts` passe sur les deux tables (`-t "offensive ratings"` : 1 passed en 1.11.601).
- ✅ **Tests.** `npm run typecheck` : `tsc --noEmit` sans erreur. `npm test`, identique sur les deux tables : core
  `Tests  169 passed (169)`, desktop `Tests  263 passed (263)`, renderer `Tests  1197 passed (1197)`.
  `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, le même compte qu'avant.
- ⏳ Rien : la PR `data-sync` apporte la table 1.11.601.

### 🧭 Neuf popovers de filtres sur une ligne, Options en tête de la ligne Reforge (G118) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11, après G117 : le bloc de deux lignes de cinq popovers ne lui allait
  pas. Retour à une seule ligne de popovers à droite de la ligne 1, et **Options** quitte cette ligne pour ouvrir
  la ligne 2, devant Reforge. Les boutons gardent la taille compacte de G117 (`h-6`, 10,5 px).
- ✅ **Les deux lignes.** Dans `BuilderToolbar.tsx`, le bloc `ml-auto flex flex-col items-end gap-1.5` et ses deux
  conteneurs disparaissent : la ligne 1 retrouve le groupe d'avant G117, `ml-auto flex flex-wrap items-center
  gap-x-2 gap-y-1.5`, avec neuf popovers dans l'ordre Stat filters, Ratings, Priority, Mains, Sets, Weapons,
  Accessories, Talismans, +15 passives. Le popover Options (même `PopoverButton`, `count={optionCount}`,
  `myKey="options"`, `OptionsPanel`) devient le premier enfant de la ligne 2, avant `ReforgeModeControl`, en
  `align="left"` (le défaut) : son panneau s'ouvre sous la ligne 2 depuis le bord gauche de la barre (19-227 px).
  Mêmes props, mêmes `myKey`, mêmes comptes, mêmes panneaux.
- ✅ **Les `align`, mesurés.** Banc hors dépôt comme G117 : la CSS de `vite build` (sortie hors dépôt, servie en
  HTTP local pour que la police Paybooc se charge) et la barre montée seule dans Firefox sans tête à 1280 px, dans
  un conteneur `p-2 overflow-hidden` comme celui de `BuilderScreen` (barre de 8 à 1272 px), chaque panneau ouvert
  tour à tour, sans badge puis avec un badge à deux chiffres sur chaque bouton. Sans badge (le pire cas pour un
  panneau ouvert à gauche : les boutons sont le plus à droite), ouverts à gauche : Stat filters 487-711, Ratings
  583-807, Priority 662-886, Mains 742-934, Sets 813-1053, Weapons 877-1117, Accessories 964-1204 (68 px de marge) ;
  Talismans ouvert à gauche irait jusqu'à 1308 et +15 passives jusqu'à 1416, coupés par l'`overflow-hidden`.
  **Talismans et +15 passives gardent donc `align="right"`** (912-1152 et 1005-1261) ; **Priority, Mains, Sets,
  Weapons et Accessories passent en `align="left"`** (le défaut ; ils étaient à droite depuis G117). Avec les
  badges partout, tout tient aussi (Stat filters 228-452 … Accessories 878-1118, Talismans 883-1123, +15 passives
  1005-1261). Le groupe étant collé à droite (`ml-auto`), ces positions ne dépendent pas de la largeur de la
  fenêtre ; vérifié aussi à 1480 px (fenêtre par défaut de l'app) : rien ne déborde.
- ✅ **À noter : à 1280 px, la ligne de popovers passe sous le héros.** Les neuf boutons font 774 px sans badge
  et le bloc de gauche (portrait, recherche, Score | CP, Solve, Filter) finit à 551 px : il faut une fenêtre
  d'environ 1350 px pour qu'ils tiennent à droite du héros (1610 px avec un badge à deux chiffres partout). À
  1280 px le `flex-wrap` les met sur leur propre ligne, sous le héros, toujours collés à droite ; à 1480 px
  (fenêtre par défaut) ils sont à droite du héros sans badge. Taille des boutons hors périmètre : rien changé.
- ✅ **Tests.** `apps/renderer/test/builderToolbar.test.ts` : `POPOVER_BLOCK` / `POPOVER_LINE` et le test des deux
  lignes disparaissent ; `POPOVERS` devient les neuf de la ligne 1, vérifiés dans un seul groupe `ml-auto
  flex-wrap` sans ligne imbriquée, déclencheurs en `h-6` ; la ligne 2 compte un seul popover, Options, en tête,
  avant Reforge, Maxed only, Transistone potential et reset filters ; le test des quatre badges est inchangé
  (4 tests). `npm run typecheck` : vert (dernière ligne `> tsc --noEmit`, sans erreur) ; `npm test` : 1629 tests
  verts (169 + 263 + 1197, dernière série `Tests  1197 passed (1197)`) ; `npm run lint` : `✖ 7 problems (0 errors,
  7 warnings)`, comme avant.
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (popovers de filtres : neuf sur une ligne, `align` mesurés,
  seuil de largeur ; ligne 2 : Options en tête ; arborescence), `wiki/Using-the-App.md` (paragraphe des
  popovers), `docs/reference.md` et `wiki/Engine-Reference.md` (ligne `builderToolbar.test.ts` : 4 tests).
- ⏳ Sevih, sur le fixe : les neuf boutons sur une ligne à droite du héros (à 1280 px ils passent sous le héros,
  voir plus haut : à juger dans la taille de fenêtre habituelle), Options en premier sur la ligne de Reforge, et
  chaque panneau ouvert reste dans la barre (Accessories, ouvert à gauche, est le plus juste).

### 🎴 Optimizer › Talismans : chaque puce sur la plaque de rareté de l'objet (hors lot) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11, après G115 : les talismans du panneau se lisent mieux sur leur fond
  de rareté (la plaque rouge d'un Legendary), comme les tuiles de Gear.
- ✅ **Fait.** `EffectEntry.rarity` (`catalogs.ts`, `EquipmentDef.grade` → `toDesignRarity` de la première pièce
  possédée) ; `EffectIconChip` en `iconKind="item"` peint `/img/ui/bg/<plaque>.webp` sous l'image (`raritySlotBg`,
  exporté par `design/EquipmentIcon.tsx` : la table `RARITY_SLOT_BG` des tuiles), rien sans image ni sans grade ;
  Weapons et Accessories inchangés. Tests `effectPanels.test.ts` adaptés (plaque Unique sous l'image, Rare, sans
  grade ; le catalogue porte la rareté). Docs : `wiki/Using-the-App.md`, `docs/solver.md`, `wiki/Solver.md`.

### 🧭 Les dix popovers de filtres sur deux lignes de cinq à droite de la barre, boutons plus compacts (G117) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11, après G115 : avec dix boutons de filtres, la ligne 1 de la barre
  d'outils de l'Optimizer débordait. Les dix popovers tiennent maintenant sur deux lignes de cinq, à droite du
  héros, et rapetissent un poil ; la ligne 2 (Reforge, Maxed only, Transistone potential, reset filters) ne bouge pas.
- ✅ **Le bloc.** Dans `BuilderToolbar.tsx`, l'ancien groupe `ml-auto flex flex-wrap items-center gap-x-2 gap-y-1.5`
  devient un bloc `ml-auto flex flex-col items-end gap-1.5` de deux conteneurs `flex items-center gap-2`, dans
  l'ordre de la barre : Options, Stat filters, Ratings, Priority, Mains, puis Sets, Weapons, Accessories,
  Talismans, +15 passives, alignés sur leur bord droit. Le `flex-wrap` de la ligne 1 reste : dans une fenêtre
  étroite, le bloc entier passe sous le héros. Mêmes props, mêmes `myKey`, mêmes comptes, mêmes panneaux.
- ✅ **Les boutons.** `PopoverButton` passe de `h-7 … px-2.5 text-[11px]` à `h-6 … px-2 text-[10.5px]` (badge et
  chevron inchangés) ; `ReforgeModeControl` et `ToolbarToggle` prennent `h-6` et le texte à 10,5 px pour rester
  alignés (leurs marges intérieures ne changent pas) ; Score | CP, Solve et Filter gardent `h-9`. Le bloc fait
  2 × 24 px + 6 px : la ligne 1 grandit d'autant, portrait et boutons de gauche restent centrés.
- ✅ **Les panneaux, vérifiés sur un rendu.** Banc hors dépôt : la CSS de `vite build` (sortie hors dépôt) et la
  barre montée seule dans Firefox sans tête à 1280 px, dans un conteneur `p-2 overflow-hidden` comme celui de
  `BuilderScreen` (barre de 8 à 1272 px), chaque popover ouvert tour à tour et son panneau mesuré, sans badge puis
  avec des badges partout. Options (`w-52`, 867-1075) tient à gauche. Mais **Priority et Mains**, désormais au
  bout de la première ligne, débordaient : Priority (`w-56`) jusqu'à 1344 px, Mains (`w-48`) jusqu'à 1390 px,
  coupés par l'`overflow-hidden` de l'écran. Même remède que celui prévu pour Options : **Priority et Mains passent
  en `align="right"`** (966-1190 et 1069-1261 px), seul écart aux `align` d'aujourd'hui. Ratings reste à gauche
  (1041-1265 px sans badge, 7 px de marge ; 994-1218 avec badges) ; Stat filters et toute la seconde ligne
  tiennent comme avant.
- ✅ **Tests.** `apps/renderer/test/builderToolbar.test.ts` : l'assertion sur le groupe `ml-auto` vise le nouveau
  bloc ; un test de plus découpe le bloc en ses deux lignes `flex` et vérifie cinq popovers par ligne dans l'ordre,
  les déclencheurs en `h-6`, et la ligne 2 toujours Reforge, Maxed only, Transistone potential, reset filters
  (5 tests). `npm run typecheck` : vert (dernière ligne `> tsc --noEmit`, sans erreur) ; `npm test` : 1630 tests
  verts (169 + 263 + 1198, dernière série `Tests  1198 passed (1198)`) ; `npm run lint` : `✖ 7 problems (0 errors,
  7 warnings)`, comme avant.
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (popovers de filtres : deux lignes de cinq, `h-6`, `align` par
  bouton ; arborescence), `wiki/Using-the-App.md` (paragraphe des popovers), `docs/reference.md` et
  `wiki/Engine-Reference.md` (ligne `builderToolbar.test.ts` : 5 tests, deux lignes).
- ⏳ Sevih, sur le fixe : à 1280 px, deux lignes de cinq boutons à droite du héros, Reforge / Maxed only /
  Transistone potential sur leur ligne en dessous, et chaque panneau ouvert (Priority et Mains compris, qui
  s'ouvrent maintenant vers la gauche) reste dans la barre ; Ratings, à 7 px du bord sans badge, est le plus juste.

### 🎯 Passifs +15 demandés comptés dans DMG UP% / DMG RED%, colonne « to do » des pièces à monter (G116) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11, après G114 : demander un passif +15 (une famille `required` dans
  `passivePicks`), c'est bâtir pour ce contenu, mais seules les deux familles inconditionnelles
  (`combatOnly: false`) entraient dans la feuille — les treize autres (vs élément, dans la Singularité
  dimensionnelle, Ultimate Skill) étaient sautées par `addPieceToBuckets` (`composeBuild.ts`). Et la table n'avait
  aucune colonne disant combien de pièces du build restent à monter (Swaps compte les slots qui changent).
- ✅ **Table vérifiée d'abord.** `data/derived/singularity-options.json`, `st` / `ap` par famille : les huit familles
  DMG+ (vs Earth / Water / Fire / Light / Dark, « DMG Increase to target », « Increased DMG within Dimensional
  Singularity », « Ultimate Skill DMG increases within Dimensional Singularity ») sont `ST_DMG_BOOST` `OAT_ADD` →
  `dmgUp` ; les sept DMG- (vs les cinq éléments, « from targets », « within Dimensional Singularity ») sont
  `ST_DMG_REDUCE_RATE` `OAT_ADD` → `dmgReduce` (`resolveOption`, `GAME_STAT`). Aucune famille ne tombe hors des deux
  colonnes, Ultimate Skill compris (pas d'autre `st`) : toutes comptent. Un test garde cette table.
- ✅ **Pas « passif demandé compté »** (`precomputeContext`, `engine.ts`, juste après la projection du pool et
  avant le prune par budget) : pour les six slots d'équipement, `requiredFamiliesOf(passivePicks, passiveGroupOf(slot))`
  puis `withRequestedPassiveCounted` (`lib/singularityPassives.ts`, avec `countedPassiveOf`) : une pièce dont
  l'entrée `singularity` est `combatOnly` et d'une famille requise devient un clone dont cette entrée passe à
  `combatOnly: false` ; sinon la même référence (inventaire partagé avec Gear, jamais muté). Excluded, off ou
  inconditionnelle : rien. Le pas tourne dans tous les modes, Only maxed et Off compris (le passif est un vrai roll,
  pas une projection), et attrape aussi la pièce d'un slot verrouillé par keep current. `composeBuild` route
  l'entrée par `fromBuff` vers `buffPct` : elle entre dans `finalStats.dmgUp` / `dmgReduce`, donc la colonne, les
  ratings, les Stat filters et le classement du prune. Le projeté inconditionnel du mode +15
  (`addProjectedSingularity`) est inchangé.
- ✅ **Marque « +15 ».** Les `passivePicks` du solve (ceux de la requête, `buildSolveFilters`) sont gardés dans le
  `ReforgeContext` des résultats (`passivePicks?`, snapshot de `useSolverSession` au lancement, repris par
  `migrateReforge` et dans le type `SavedBuild.reforge` : un build sauvegardé garde sa marque, un ancien n'en a
  pas). `ResultsTable` reçoit `reforge={resultsReforge}` (comme `BottomGearBand`) ; `passivesByBuild` (mémo par
  build, `countedPassivesOfBuild` sur `pieceByUid`) range les passifs comptés par colonne ; la cellule DMG UP% ou
  DMG RED% concernée porte un `<sup>` « +15 » `text-[8px]` cyan, `title` = `countedPassivesTitle`
  (« +120% DS DMG+ (A) · +40% vs Fire DMG+ (B) », libellés `passiveLabel`).
- ✅ **Colonne « to do »** (`screens/builder/buildTodo.ts`, calcul côté renderer, pas de champ ajouté à
  `SolveBuild` ni au contrat worker) : `buildTodoOf(pieces, mode, rules)` sur les six pièces d'équipement (talisman
  et EE à part) avec `pieceReforgePlan` dans le mode **du solve** — à faire si `enhanceLevel < ceiling.enhanceLevel`,
  `reforgeCount < budget` ou `ceiling.ascended && !ascended` ; `null` en `disable`. Mémo par build (`todoByBuild`,
  règles `gameRulesOf(game)`), en-tête « to do » après swaps (`SortHeader` `colKey="todo"`, tooltip demandé), tri,
  `colSpan`, entrée « To do » du menu columns ; cachée en `disable` (donc aussi sous Only maxed, dont le contexte
  d'affichage est `disable`). Cellule = nombre de pièces, `title` = `buildTodoTitle` (« 3 pieces — 2 to enhance
  (+10 → +15), 5 reforges, 1 to ascend » ; 0 → « Reached as is — nothing to enhance, reforge or ascend »). Pas
  d'export CSV ni de copie de la table dans le code : rien à étendre.
- ✅ **Tests.** Nouveau `requestedPassives.test.ts` (7) : arme DS DMG+ A réelle (300137 — 120 % dans la table, pas
  45 %) `required` → clone, `dmgUp` + 120 (`computeFinalStats` sur le pool), pièce d'inventaire intacte ; off →
  même référence ; excluded → pièce écartée ; inconditionnelle (300116, 35 %) comptée avec ou sans pick, jamais
  clonée ; armure vs Fire DMG- → `dmgReduce`, aussi sous Only maxed ; les 15 familles → `dmgUp` / `dmgReduce` ;
  `countedPassivesOfBuild` / titre ; rendu statique de `ResultRow` (exporté) : « +15 » cyan dans DMG UP% seul.
  Nouveau `buildTodo.test.ts` (7) : +15 R9 ascended → 0 ; +10 R6 6★ `unique` en +15R9 → enhance, 3 reforges,
  ascend, talisman non compté ; +10R9 → 3 reforges ; pièce qui n'ascende pas → 0 ; `disable` → null ; rendu de
  `ResultsTable` (en-tête après swaps, absent en `disable`) et de la cellule. `passivePicks.test.ts` : + 1 test (pas
  « counted »). `talismanPreferred`, `critCell` et le reste intacts. `npm run typecheck` : dernière ligne
  `> tsc --noEmit` (sans erreur) ; `npm test` : dernière ligne `Tests  1197 passed (1197)` (renderer, 108 fichiers ;
  1182 avant le lot ; core 169 et desktop 263 inchangés) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`,
  comme avant.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (le pas « passif demandé compté » après la liste d'`allow()`, la
  colonne « to do » et la marque dans la table des résultats), `wiki/Using-the-App.md` (+15 passives : le passif
  requis compte ; la table : « to do »), `docs/reference.md` + `wiki/Engine-Reference.md` (`passivePicks` 7 tests,
  `requestedPassives` et `buildTodo` 7 tests chacun).
- ⏳ **Remarque, hors périmètre.** En +10R9 le plafond n'est pas `ascended` (`reforgePlansOf`) : la règle demandée ne
  liste donc pas l'ascension, alors que les 3 reforges en plus l'exigent ; la pièce compte bien « à faire » (par ses
  reforges). Dire « 1 to ascend » aussi en +10R9 demanderait une règle sur le budget (`budget > maxReforgesOf` non
  ascendé) : à décider.
- ⏳ **Sevih, sur le fixe** : Optimizer › +15 passives › Weapon › « DS DMG+ » required → la colonne DMG UP% monte de
  la valeur du passif de l'arme retenue, avec le « +15 » et son tooltip ; la même puce en off → la colonne
  redescend ; la colonne « to do » lit 0 sur un build de pièces +15 R9 et compte les pièces à monter sinon, le
  tooltip détaille ; en reforge Off, plus de colonne « to do ».

### 🧭 Weapons, Accessories, Talismans et +15 passives chacun sa section, talismans en image, grades aux couleurs des cartes (G115) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11, après G114 : la barre d'outils de l'Optimizer a de la place, le popover
  Effects empilait trois familles de puces et les passifs +15 ; chaque famille prend son bouton, les talismans (dont
  les icônes d'effet se ressemblent) se reconnaissent à leur image, et le grade minimum d'un passif reprend le rendu
  des cartes (la lettre en couleur) au lieu d'un `<select>`.
- ✅ **Barre d'outils** (`BuilderToolbar.tsx`) : le bouton **Effects** disparaît au profit de quatre boutons à la
  suite de Sets, **Weapons**, **Accessories**, **Talismans**, **+15 passives** (`myKey` `weapons` / `accessories` /
  `talismans` / `passives`), tous en `align="right"` comme Sets. Chaque badge compte les picks de son groupe
  (`weaponEffectPicks`, `accessoryEffectPicks`, `talismanEffectPicks`), celui de +15 passives `passivePickCount`.
  Mêmes props qu'avant : les catalogues existaient déjà, `game` (déjà passé) sert aux couleurs des grades.
- ✅ **Panneaux.** `WeaponsAccessoriesPanel.tsx` supprimé. `screens/builder/EffectPanel.tsx` : un `EffectPanel`
  paramétré par `group` (`weapon` / `accessory` / `talisman`), titre, astuce (celle d'Effects découpée par groupe :
  le cycle partout, le `preferred` de Load reco seulement sous Talismans) et `iconKind` lus dans une table
  `EFFECT_PANELS` ; même `Panel` `w-60`, « none » sans effet. `screens/builder/PassivesPanel.tsx` : les groupes
  Weapon / Accessory / Armor de G114 (`PassiveRow`, `PassiveChip`), titre de groupe au lieu de la sous-ligne
  « +15 passive », « no +15 passive » dans tout groupe vide (G114 ne l'écrivait que pour Armor) ; astuce = la règle
  de G114 (required à un grade minimum, OU dans un groupe, pièce sans passif écartée ; excluded à tout grade).
- ✅ **Talismans en image.** `EffectEntry.image` (`catalogs.ts`) : `EquipmentDef.image` de la première pièce
  possédée de ce `setId` (`effectCatalogFromInventory`). `EffectIconChip` (`IconChips.tsx`) reçoit
  `iconKind: "effect" | "item"` (défaut `"effect"` : Weapons et Accessories inchangés) ; `"item"` affiche
  `/img/equipment/<image>.webp` (en `h-6 w-6`, l'art d'objet remplit la puce ; l'icône d'effet reste en `h-5 w-5`),
  sans image le repli texte (initiales). Tooltip, cycle et `preferred` (pointillé) inchangés.
- ✅ **Grades en couleur.** `singularityGradeColor(grade, game)` (`lib/singularityPassives.ts`) : la couleur
  `<color=#…>` de la première option de la table (ids triés) portant ce grade (`singularityGrade(desc)`), à défaut
  les cinq constantes lues dans `data/derived/singularity-options.json` (C `#27D054`, B `#0EA8F5`, A `#F5340E`,
  S `#b266ff`, S+ `#ff00ff`). `design/GradePicker.tsx` (dans `design/` : partagé par l'Optimizer et Gear) :
  `role="radiogroup"` à l'`aria-label` reçu, cinq boutons `aria-label="Grade <X>"` + `aria-pressed`, lettres en gras
  dans leur couleur, la choisie fond `white/10` et bordure de sa couleur, les autres à 55 % et cliquables (y compris
  sous le minimum : c'est un minimum) ; `disabled` → `aria-disabled` sur le groupe, opacité 40 %, boutons désactivés.
  Utilisé par `PassiveChip` (`Minimum grade for <label>`, tooltip « required, grade ≥ A » inchangé) et par
  Gear › Filter › +15 passive (`FilterModal.tsx`, `aria-label="Minimum passive grade"`, désactivé sans pilule cochée,
  même `title` qu'avant) ; `FilterModal` prend un `game` optionnel, passé par `InventoryScreen`.
- ✅ **Tests.** `builderToolbar.test.ts` : dix popovers dans l'ordre, le test du badge Effects devient celui des
  quatre comptes (1 / 2 / 3 / 3, aucun badge à vide). `effectsPassivePanel.test.ts` renommé `passivesPanel.test.ts`
  (suit `PassivesPanel`) : les 4 tests gardés, le sélecteur lu sur `aria-pressed` au lieu de l'`<option selected>`,
  et « famille cochée que plus rien ne porte » compte désormais un seul « no +15 passive » (Accessory vide) au lieu
  d'aucun, conséquence voulue de la règle par groupe ; + 2 tests (ordre des trois groupes, rendu du `GradePicker` :
  lettres, couleurs, `font-bold`, la choisie encadrée, aucune désactivée). `inventoryFilterModal.test.ts` : les
  trois tests de G114 passent au `GradePicker` (`aria-disabled` + `opacity-40` sans pilule, la lettre A pressée et
  toutes actives avec). `singularityPassives.test.ts` : + 3 tests `singularityGradeColor` (vraie table, autre couleur
  qui l'emporte, sans table). Nouveau `effectPanels.test.ts` (4 tests : icône d'effet pour Weapons et Accessories,
  image d'objet pour Talismans sans icône d'effet, initiales sans image, « none » ; catalogue des talismans avec
  `image`). `npm run typecheck` : dernière ligne `> tsc --noEmit` (sans erreur) ; `npm test` : dernière ligne
  `Tests  1182 passed (1182)` (renderer, 106 fichiers ; 1173 avant le lot ; core 169 et desktop 263 inchangés) ;
  `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `wiki/Using-the-App.md` (Effects en trois points : Weapons et Accessories, Talismans à l'image de
  l'objet, +15 passives aux lettres colorées ; l'ordre des boutons ; Gear › Filter › +15 passive), `docs/solver.md`
  + `wiki/Solver.md` (dix popovers, sections Weapons / Accessories / Talismans et +15 passives, le `GradePicker`,
  l'arborescence), `docs/reference.md` + `wiki/Engine-Reference.md` (lignes `builderToolbar`, `singularityPassives`
  10 tests, `passivesPanel` 6 tests, `effectPanels` 4 tests).
- ⏳ **Sevih, sur le fixe.** Les quatre boutons sur une ligne à 1280 px (pas vu à l'écran ici, `npm run dev` hors
  périmètre : estimation seulement : les dix boutons font ~920 px, plus que la place à droite du héros, donc le bloc
  passe sur sa propre ligne et devrait y tenir ; sinon le `flex-wrap` du bloc fait la suite) ; les talismans reconnaissables à leur image ; le grade minimum
  choisi sur les lettres colorées (Optimizer et Gear) ; un solve avec « DS DMG+ ≥ A » required donne le même pool
  qu'avant le lot (le moteur n'est pas touché : `passivePicks` inchangé).

### 🎯 Filtre sur le passif +15 par famille et grade minimum, Optimizer et Gear (G114) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11 : filtrer sur le passif +15 (l'option Singularity qu'une pièce reçoit à
  +15, `SingularityOptionID`) par famille et par grade minimum, dans l'Optimizer (forcer ou exclure : « une arme avec
  DS DMG+ de grade A ou plus ») et dans Gear (ne montrer que les pièces qui portent tel passif à tel grade au moins).
- ✅ **Module pur** `apps/renderer/src/lib/singularityPassives.ts` : `SINGULARITY_GRADES` (`C < B < A < S < S+`,
  type `SingularityGrade`, garde `isSingularityGrade`), `gradeAtLeast`, `passiveOf({ name, desc })` → `{ family,
  grade }` (famille = le `name` de l'option, rogné : la table écrit « DMG Increase to target » avec une espace finale ;
  grade par `singularityGrade` de `gearCardText.ts`, null si le desc n'ouvre pas sur une lettre), `passiveOfGearPiece`
  (le main `source === "singularity"`), `passiveOfUiPiece` (dans `effects`), `passiveGroupOf` (weapon, accessory, les
  quatre pièces d'armure → `armor` ; talisman et EE → null), `passiveLabel` (= `singularityShortLabel`, sinon le nom),
  `passiveFamilyOrder` (les 15 familles dans l'ordre des ids de la table). `SINGULARITY_LABELS` couvrait déjà les 15
  familles : rien ajouté ni changé.
- ✅ **Optimizer, état.** `SolverFilters.passivePicks` (`builderFilters.ts`) : par groupe, famille →
  `{ state: "required" | "excluded"; minGrade }`, défaut `emptyPassivePicks()` (trois objets vides) ; actions
  `cyclePassivePick` (off → required à C → excluded → off ; le grade revient à C au passage en excluded) et
  `setPassiveMinGrade` (sans effet hors `required`) ; `passivePickCount` ; `buildSolveFilters` le passe tel quel dans
  `SolveFilters.passivePicks` (optionnel dans `types.ts`, requêtes d'avant le champ = aucun filtre) ; `loadPreset`
  copie déjà l'état entier, `mergePreset` (Load reco) le garde. `filterPresets.ts` l'assainit à la lecture
  (`sanitizePassives` : groupes connus seulement, familles non vides, état `required` / `excluded`, grade inconnu → C,
  champ absent → vide) ; `heroFilters.ts` (`cloneFilters`) donne aussi le défaut à un instantané par héros rangé
  avant le champ, sans quoi le panneau lisait `undefined.weapon`.
- ✅ **Optimizer, moteur** (`engine.ts`). `prepareContext` lit les picks en tête (exclus en `Set`, requis en
  `Map` famille → grade minimum, par groupe) ; `allow()`, juste après les effets : pour une pièce dont
  `passiveGroupOf(slot)` n'est pas null et dont le groupe a des picks, une famille `excluded` portée → rejet à
  n'importe quel grade ; au moins un `required` dans le groupe → la pièce doit porter l'une de ces familles à un grade
  ≥ son `minGrade` (OU ; sans passif ou grade illisible = refus). Le passif projeté par le mode +15
  (`addProjectedSingularity`) arrive après le filtrage du pool et ne compte pas. Les rejets sont comptés par slot
  (`passiveExcludedDrops`, comme `mainExcludedDrops`) et exposés dans `poolSizes[slot].passiveExcluded` (weapon,
  accessory et les quatre armures) ; `BuilderScreen.tsx` ajoute à la phrase d'un slot vidé « N dropped: +15 passive
  filter », jointe par une virgule à celle d'une main exclue quand les deux jouent.
- ✅ **Optimizer, UI.** `passiveCatalogFromInventory(inventory, game)` (`catalogs.ts`) : par groupe, les familles que
  l'inventaire porte, avec leur compte, dans l'ordre de la table. `WeaponsAccessoriesPanel.tsx` : une ligne
  « +15 passive » sous les effets de Weapons et d'Accessories et dans un bloc **Armor** nouveau (après Talismans ; « no
  +15 passive » quand il n'y a rien), chaque famille une `PassiveChip` (`IconChips.tsx`) : chip texte au libellé
  court, mêmes classes que `EffectIconChip` (`chipClasses`, badge ✓ / ✕), barrée en `excluded`, infobulle = nom
  complet, (N owned) et l'état (« required, grade ≥ A (click to exclude) ») ; une chip `required` porte à sa droite un
  `<select>` C…S+ `aria-label="Minimum grade for <label>"`. Une famille cochée que plus aucune pièce ne porte reste
  listée (sinon le filtre vidait un slot sans chip à retirer). L'astuce du panneau dit la règle. Le compte du bouton
  Effects inclut `passivePickCount` ; `BuilderToolbar` reçoit `passiveCatalog` (optionnel), mémoïsé dans
  `BuilderScreen`.
- ✅ **Gear.** `FilterState.passives: Set<string>` et `passiveMinGrade` (défaut `"C"`) dans
  `screens/inventory/filters.ts` ; `FILTER_CODEC` range `passives` parmi les champs `Set` et lit un grade absent ou
  inconnu comme C ; `matchesFilters` : avec au moins une famille, la pièce doit porter un passif de l'une d'elles à
  un grade ≥ le minimum ; `activeFilterCount` compte 1 pour la section. `InventoryScreen.tsx` calcule
  `availablePassives` (familles de `scopedForStats`) dans le passage unique des autres disponibilités ;
  `FilterModal.tsx` : une `ModalSection label="+15 passive"` après Secondary Stat (affichée dès qu'une famille est
  disponible ou cochée), un badge OR et le `<select>` « Min grade C…S+ » (`aria-label="Minimum passive grade"`,
  désactivé sans pilule cochée), une pilule All puis une pilule par famille disponible (libellé court, `title` = nom
  complet), les cochées absentes de la vue listées après, marquées comme pour les mains. `ruleLabel`
  (`scrapRules.ts`) ajoute la part : libellés courts triés joints par ` / `, puis ` ≥ <grade>` hors C
  (`DS DMG+ ≥ A`). `SCRAP_CANDIDATES` inchangé (il s'étend par `emptyFilters()`).
- ✅ **Tests** (renderer 1137 → 1173, 101 → 105 fichiers). Nouveaux : `singularityPassives.test.ts` (7 : grades,
  `gradeAtLeast`, `passiveOf` sur 300137 / 300147 de la table et sur un desc sans lettre, famille rognée,
  `passiveOfGearPiece` / `passiveOfUiPiece`, `passiveGroupOf`, les 15 familles de la table chacune avec un libellé
  court et les cinq grades), `passivePicks.test.ts` (6, sur le modèle de `talismanPreferred.test.ts` : armes DS DMG+ A,
  DS DMG+ B et sans passif — `required` A → la première, C → les deux premières, `excluded` → la troisième, deux
  `required` = OU, un `required` sur Armor laisse les armes et vide les casques sans passif, champ absent → pool
  entier, `passiveExcluded` compté), `inventoryPassives.test.ts` (6 : `matchesFilters` famille et grade, OU, section
  inactive sans pilule, `activeFilterCount`, `FILTER_CODEC`), `effectsPassivePanel.test.ts` (4 : catalogue par groupe
  et rendu statique du panneau). Complétés : `builderFilters.test.ts` (+5 : cycle, grade, `buildSolveFilters`, Load
  reco qui garde les picks, `cloneFilters` sans le champ), `filterPresets.test.ts` (+3 : champ absent, aller-retour
  `persistFilterPresets` / `loadFilterPresets`, grade inconnu → C et état ou groupe inconnu écarté),
  `builderToolbar.test.ts` (+1 : le badge Effects compte 4 pour un effet et trois passifs), `scrapRules.test.ts` (+1 :
  `DS DMG+ ≥ A`, deux familles sans grade), `inventoryFilterModal.test.ts` (+3 : pas de section sans passif, pilules
  des familles disponibles seulement et sélecteur désactivé, famille cochée absente listée après et marquée). Les tests
  existants intacts (`availablePassives`, `passiveCatalog` et les props du panneau sont optionnels).
- ✅ **Docs.** `wiki/Using-the-App.md` (Effects : la ligne +15 passive par groupe, le grade minimum, une pièce sans
  passif écartée par un required ; le modal Filter de Gear : la section +15 passive), `docs/solver.md` et son miroir
  `wiki/Solver.md` (la liste des exclusions d'`allow()`, la section Effects, la phrase du slot vidé),
  `docs/reference.md` et `wiki/Engine-Reference.md` (quatre lignes de tests, `scrapRules` 10 → 11, `builderToolbar`
  3 → 4 ; les autres fichiers touchés n'ont pas de ligne dans ces tables).
- ✅ **Vérifications.** `npm run typecheck` → `tsc --noEmit` des trois workspaces sans erreur (sortie 0) ; `npm test`
  → dernière ligne « Tests 1173 passed (1173) » (et 169 et 256 pour les deux autres workspaces) ; `npm run lint` →
  « ✖ 7 problems (0 errors, 7 warnings) », les mêmes qu'avant le lot (deux tombent dans `FilterModal.tsx` et
  `BuilderScreen.tsx` sur des lignes que le lot n'a pas écrites).
- ✅ **Laissé, suite possible.** Le nettoyage automatique d'`InventoryScreen` (qui retire une sélection devenue
  indisponible quand la vue se resserre) ne touche pas `passives` : le lot ne le demandait pas, et une famille cochée
  absente reste visible et retirable dans le modal. La puce de règle Scrap trie les libellés (ordre stable), sans
  suivre l'ordre de la table. Le catalogue des passifs n'est pas filtré par la classe du héros, à la différence des
  effets d'arme.
- ⏳ **Sevih, sur le fixe** : Optimizer › Effects › Weapon › « DS DMG+ » required, grade A → le solve ne propose que
  des armes +15 avec ce passif en A, S ou S+ ; la même puce en excluded → aucune arme avec ce passif ; Gear › Filter ›
  +15 passive « DS DMG+ », Min grade A → seules ces pièces dans la grille, et la puce de règle Scrap lit
  `DS DMG+ ≥ A`.

### 💎 Capture : custom craft et fusion de gemmes pliés dans le snapshot (plugin 0.5.4) (G113) (2026-11-05)
- ✅ **Pourquoi.** Suite de G112 : deux réponses du client créaient encore des objets sans être journalisées, le
  custom craft (`item/customCraft`) et la fusion de gemmes (`item/gemMerge`). Lu dans le client avant de coder :
  `CWebRES_ItemCustomCraft.OnApply` réinitialise l'état du Custom Craft (`CFacilityManager.CustomCraft.Init`), pose
  l'or (`Asset_0`), force `ItemData.Quantity = 1` puis `CreateItem(ItemData)` ; aucun autre objet n'est mis à jour
  (ni `UpdateItem` ni `UpdateItems`), donc aucune entrée simple à plier. `CWebRES_ItemGemMerge.OnApply`, lui, retire
  les gemmes fusionnées d'après sa REQUÊTE (`CWebREQ_ItemGemMerge.ItemUIDList` + `IsSingle`) : en fusion simple
  (`CUIGemNormalMergeItem`, deux uids, le même deux fois pour une pile d'au moins deux) chaque uid perd 1 par
  `CItem.UpdateQuantity`, en fusion totale (`CUIGemTotalMergeItem`) chaque pile part par `RemoveItem` ; puis
  `CreateItems(UseItemList)` et `CPlayer.SetRewardList` sur la première entrée `RT_NORMAL` de `RewardList`, qui fait
  `CreateItems` de son `ItemList`. Contrairement à ce que supposait le lot, `UseItemList` n'est donc pas la liste des
  gemmes obtenues mais, selon toute vraisemblance, le nouvel état des piles utilisées (en simple, le client laisse
  une pile à 0 jusqu'à ce `CreateItem` → `UpdateItem` qui la retire ; en totale, il recrée le reliquat impair) ;
  les gemmes obtenues sont dans `RewardList[RT_NORMAL].ItemList`. Bloqué sur ce point, décision de Sevih du 05/11 :
  journaliser `gemMerge` avec sa requête comme vente / désassemblage / verrou, et plier dans l'ordre du client.
- ✅ **Plugin 0.5.4** (`Plugin.cs` + `GearSolverCapture.csproj`) : `/item/customCraft` rejoint `Journal` ;
  `/item/gemMerge` passe par le mécanisme des gestes avec requête : `HookOnApply` sur `CWebRES_ItemGemMerge`
  (`AfterItemGemMergeApply`, champs `ItemUIDList` / `IsSingle` lus par réflexion, `TrackRequest("/item/gemMerge")`),
  une ligne `{ seq, at, path, req: { ItemUIDList, IsSingle }, res }` par fusion ; il n'est pas dans `Journal`
  (jamais de ligne `res` seule). En-tête du plugin (« plus one per gesture » au lieu de « plus two », qui ne
  comptait déjà plus les trois hooks), commentaires de `Journal`, `WithRequest` et `CaptureRequest` à jour.
- ✅ **Pli** (`apps/desktop/src/equip-events.ts`). `ItemFields` gagne `reward: "normal"` (la PREMIÈRE entrée dont
  `RewardType` vaut `RT_NORMAL`, `1` sur le fil, deuxième membre de `REWARD_TYPE.cs`, nom accepté aussi, comme le
  `RewardList.Find` du client) et `quantity` (la `Quantity` que le client impose aux upserts avant `CreateItem`).
  `/item/customCraft` → `{ upsert: ["ItemData"], quantity: 1 }`. `/item/gemMerge` → `{ upsert: ["UseItemList"],
  reward: "normal" }`, traité dans un bloc dédié de `foldEquipEvents` (comme `/item/lock`) qui lit la requête
  (`gemMergeOf`) et l'applique AVANT les upserts : −1 par uid listé si `IsSingle`, pile entière sinon ; puis
  `UseItemList` et les gemmes obtenues à la manière de `CItemInventory.CreateItem` (un upsert à `Quantity` 0 retire
  la pile tenue et ne crée rien, sinon l'upsert habituel). Une pile que la requête vide reste en place à 0 jusqu'à
  la fin des upserts et ne part qu'ensuite si `UseItemList` ne l'a pas rendue : même état final que l'ordre du
  client, mais une pile rendue garde sa position au lieu de repasser en fin de liste à chaque rejeu. Une fusion
  totale pousse ses uids dans les retraits des presets même rendus (`RemoveItem` → `DeletePresetEquipUID`), une
  simple seulement si la pile finit à 0. Un uid absent du snapshot (ou une pile sans `Quantity` entière en simple)
  compte un saut ; une ligne sans requête lisible (`req` absent, `ItemUIDList` non tableau, `IsSingle` non booléen)
  compte un saut entier, comme vente / désassemblage. `gain` non posé sur les deux chemins : un custom craft donne
  toujours sa pièce et une fusion consomme toujours des gemmes, une réponse sans rien à plier n'est pas un cas
  normal. Pour le reste, les deux tranches de `foldEquipEvents` partagent deux fermetures (`upsert`,
  `setQuantity`) au lieu du code en ligne, sans changement de comportement (les 51 tests existants passent tels
  quels). En-tête du fichier : les deux chemins, la requête de `gemMerge` et le pas relatif de la fusion simple.
- ✅ **Tests** (`apps/desktop/test/equip-events.test.ts`, bloc « custom craft and gem merge », 7 tests) :
  `customCraft` → la pièce en fin d'`ItemList` avec tous ses champs à `Quantity` 1, `applied` 1 ; fusion simple →
  deux piles à −1 (l'une à 0 disparaît), `UseItemList` remet l'autre à son nouvel état, la gemme `RT_NORMAL` ajoutée
  et celle de `RT_TOTAL` non, `applied` 3 / `skipped` 0 ; une pile listée deux fois perd 2 ; fusion totale → les
  uids retirés, les gemmes obtenues ajoutées (`applied` 5) ; reliquat rendu par `UseItemList`, entrée à 0 non créée ;
  uid absent → un saut, lignes sans `req` / `IsSingle` / `ItemUIDList` tableau → trois sauts, snapshot intact ;
  rejeu idempotent quand `UseItemList` porte les piles utilisées.
- ✅ **Docs** : README du plugin (table des hooks, ligne `/item/customCraft` de la table des champs, paragraphe
  « Since 0.5.4 », ligne `/item/gemMerge` de la table des gestes avec requête, table Output), `wiki/Capture-Pipeline.md`,
  `docs/reference.md` + `wiki/Engine-Reference.md` (chemins, versions, pli de la fusion, « le reste du Custom Gear »).
- ✅ **Vérifié** : `dotnet build tools/capture-steam -c Release` → « 0 Erreur(s) » (0 avertissement) ;
  `npm run typecheck` → `tsc --noEmit` sans sortie, code 0 ; `npm test` → « Tests  1173 passed (1173) » (dont
  `equip-events.test.ts` 58 tests) ; `npm run lint` → « ✖ 7 problems (0 errors, 7 warnings) », aucun dans les
  fichiers de ce lot (tous dans `apps/renderer/src`).
- ⏳ Sevih sur le fixe (plugin 0.5.4 par Settings › Setup › Update plugin jeu fermé, ou la prochaine
  build) : un custom craft, une fusion simple et une fusion totale → la pièce ou les gemmes dans Gear sans repasser
  au lobby, et les piles consommées au bon compte. À regarder dans la ligne `/item/gemMerge` d'`equip-events.ndjson` :
  `UseItemList` porte-t-il bien les piles utilisées (avec leur nouveau compte, 0 compris) ? Sinon, en fusion simple,
  le −1 d'une pile absente d'`UseItemList` serait rejoué à chaque nouvelle ligne du journal jusqu'au lobby (le
  follower rejoue tout le journal sur le snapshot déjà plié), et il faudra revoir le pli.
- ⏳ Suites possibles, hors périmètre : `item/craftConsume` et `item/craftRecycle` (matériaux et assets seulement),
  `remains/move`, `character/recall`, `character/trustEnchant`.

### 🎁 Capture : les pièces obtenues en jeu entrent dans Gear sans repasser au lobby (plugin 0.5.3) (G112) (2026-11-05)
- ✅ **Pourquoi.** Demande de Sevih du 05/11 : l'inventaire ne bougeait pas quand une pièce était obtenue en jeu
  (drop de fin de stage, sweep, invocation d'équipement, courrier, boutique) ; il fallait attendre le `/user/item`
  complet du retour au lobby. Le client applique ces gains par `CItemInventory.CreateItems(list)` (`CreateItem` par
  entrée : `UpdateItem` si l'uid existe, sinon ajout) et le ticket ou l'objet consommé par `UpdateItem` (quantité
  0 = retrait) ; on fait pareil, comme `item/craft` le faisait déjà pour une pièce créée.
- ✅ **Plugin 0.5.3** (`Plugin.cs` + `GearSolverCapture.csproj`) : `/dungeon/complete`, `/dungeon/useSweepTicket`,
  `/recruit/equip/recruit`, `/mail/getItem`, `/event/boss/reward`, `/monadGate/route/complete` et `/shop/buy`
  rejoignent `Journal` (une ligne `{ seq, at, path, res }` par réponse dans `equip-events.ndjson`), commentaire à
  jour ; rien d'autre côté plugin.
- ✅ **Pli** (`apps/desktop/src/equip-events.ts`). La description d'un chemin dans `ITEM_FIELDS` (désormais
  l'interface `ItemFields`) gagne `reward: "total" | "all"` : les `ItemList` des entrées de `RewardList` retenues
  (`"total"` = celles dont `RewardType` vaut `RT_TOTAL`, `"all"` = toutes ; une entrée non-objet ou sans `ItemList`
  tableau ignorée) sont des upserts, ajoutés par `entriesOf` APRÈS les upserts de premier niveau, dans l'ordre du
  tableau. `RT_TOTAL` est le premier membre de `REWARD_TYPE.cs`, donc `0` sur le fil — confirmé par les réponses
  de la capture du portable (`"RewardType":0` / `1`) — ; le nom `"RT_TOTAL"` est accepté aussi (la fixture de
  dissolution des tests l'écrit ainsi). Entrées : `/dungeon/complete` et `/mail/getItem` `{ reward: "total" }`,
  `/dungeon/useSweepTicket` `{ reward: "total", simple: ["ItemData"] }`, `/recruit/equip/recruit`
  `{ reward: "total", simple: ["UseItemList"] }`, `/event/boss/reward` et `/monadGate/route/complete`
  `{ reward: "all" }` (le client y applique chaque entrée), `/shop/buy` `{ upsert: ["GetItem"], simple: ["UseItem"] }`.
  Ces sept chemins portent aussi `gain: true` : une entrée à uid 0 n'est pas une pièce (le client teste
  `ItemUID > 0` pour `GetItem` / `UseItem`, et les matériaux d'une récompense peuvent arriver à uid 0 comme ceux
  d'une dissolution) et est écartée sans compter de saut — `itemOf` / `simpleOf` rendaient bien null sur « 0 », mais
  le pli comptait ce null comme un saut —, et une réponse de gain sans aucune pièce (or seul, héros acheté, courrier
  sans `RT_TOTAL`) ne compte pas comme sautée, alors qu'elle le reste pour les chemins `item/*` d'avant. En-tête du
  fichier : les sept chemins cités. `touched`, `skipped` (hors ces deux cas), presets et follower inchangés.
- ✅ **Ordre.** Le pli applique les upserts puis les entrées simples. Pour le recrutement c'est l'ordre du client
  (récompenses puis `UseItemList`) ; pour le sweep le client met à jour `ItemData` (le ticket) AVANT de créer les
  récompenses : sans effet ici, le ticket et les pièces reçues ont des uids distincts, donc l'ordre ne change pas
  l'état final — le pli n'a pas été réécrit.
- ✅ **Docs.** `tools/capture-steam/README.md` (paragraphe « Since 0.5.3 », lignes de la table des champs, table des
  fichiers), `wiki/Capture-Pipeline.md` (ligne `equip-events.ndjson`), `docs/reference.md` et son miroir
  `wiki/Engine-Reference.md` (le paragraphe des gestes : version 0.5.3, les sept chemins, d'où le pli lit les
  pièces, les entrées simples nouvelles, les gains sans pièce non comptés). Aucune table de ces docs ne compte
  `equip-events.test.ts`.
- ✅ **Tests.** `apps/desktop/test/equip-events.test.ts` (44 → 51), bloc « pieces obtained » : un `/dungeon/complete`
  dont `RewardList` porte une entrée `RT_FIRST` avec une pièce et une entrée `RT_TOTAL` avec deux pièces (dont la
  même) → les deux pièces de `RT_TOTAL` en fin de `ItemList` avec tous leurs champs, rien de plus, `applied` = 2 —
  `RT_FIRST` vaut `2` dans `REWARD_TYPE.cs` (`1` est `RT_NORMAL`), le test l'écrit ainsi ; un
  `/recruit/equip/recruit` (la pièce ajoutée, l'objet d'invocation à 3 par `UseItemList`) ; un
  `/dungeon/useSweepTicket` avec `ItemData` à `Quantity: 0` (le ticket retiré, les pièces `RT_TOTAL` ajoutées, celle
  de `RT_NORMAL` non) ; un `/event/boss/reward` à deux entrées (plus une entrée null et une sans `ItemList`, ignorées)
  → les pièces des deux ; un `/shop/buy` avec `GetItem` nouveau et `UseItem` à uid « 0 » → la pièce ajoutée, aucun
  saut ; un `/mail/getItem` sans `RT_TOTAL`, un `/shop/buy` d'un héros et un `/dungeon/complete` dont la seule pièce
  est à uid 0 → rien, `[applied, skipped]` = `[0, 0]` ; l'idempotence d'un rejeu. Les tests existants intacts.
- ✅ **Vérifications.** `dotnet build tools/capture-steam -c Release` → « 0 Erreur(s) », 0 avertissement (DLL 0.5.3) ;
  `npm run typecheck` → `tsc --noEmit` des trois workspaces sans erreur (sortie 0) ; `npm test` → dernière ligne
  « Tests 1137 passed (1137) » (et 169 et 256 pour les deux autres workspaces) ; `npm run lint` → « ✖ 7 problems
  (0 errors, 7 warnings) », tous dans le renderer, aucun dans les fichiers du lot.
- ✅ **Laissé, suite possible.** Les autres réponses du client qui créent des pièces ne sont pas journalisées :
  `item/gemMerge`, `item/customCraft`, `remains/move`, `character/recall`, `character/trustEnchant`. Les matériaux
  et consommables reçus sont pliés comme des entrées quelconques, sans traitement propre ; personnages, assets et
  tickets autres que ceux cités ne sont pas suivis. Écart mineur connu : `CreateItem` sur un uid déjà présent ne fait
  qu'un `UpdateItem` (quantité), et une entrée à `Quantity` 0 l'ôte ou n'est pas créée ; le pli, lui, upserte
  l'entrée entière (même résultat tant que le serveur envoie l'état courant, ce qu'il fait ; une récompense à
  quantité 0 n'a pas été observée).
- ⏳ **Sevih, sur le fixe** (plugin 0.5.3 par Settings › Setup › Update plugin jeu fermé, ou la prochaine
  build) : finir un stage qui lâche une pièce, ou un sweep, ou une invocation d'équipement → la pièce est dans
  Gear sans repasser au lobby ; `equip-events.ndjson` porte la ligne `/dungeon/complete` (ou
  `/recruit/equip/recruit`).

### 🧹 Gear › Scrap sur plusieurs règles de filtres (union) et Scrap default à plusieurs sets (G111) (2026-11-04)
- ✅ **Pourquoi.** Demande de Sevih du 04/11 après test de la build : Scrap ne portait qu'un jeu de filtres, donc
  « 5★ et 6★, pas au moins 3/3/2/X » ; il veut en poser plusieurs, par exemple « 6★ pas au moins 3/3/2/X » ET
  « 5★ (toutes) », la grille montrant l'union. Une règle = un `FilterState` ; une pièce est montrée quand elle passe
  au moins une règle (OR entre règles, AND à l'intérieur comme avant) ; une seule règle = le comportement d'avant ;
  Pieces ne change pas.
- ✅ **Règles.** Nouveau module `apps/renderer/src/lib/inventory/scrapRules.ts` : `ScrapRules = FilterState[]`
  (jamais vide), `matchesAnyRule`, `RULES_CODEC` (un tableau d'objets `FILTER_CODEC` ; relit un tableau ou un objet
  seul — l'ancien format de `gs.gear.scrap.filters`, une règle — ; vide, illisible ou sans objet → les règles du
  Scrap default, seule lecture de stockage du module), `ruleLabel` (étoiles, raretés, `Q: …`, `Reachable: …`,
  `N mains` / `N subs` — un seul → le nom du stat —, `N sets`, classes, base rolls `not ≥ 3/3/2/X`, `unequipped`,
  `+0`, `T0`, `not reforged`, `singularity`, `"…"`, séparés par ` · ` ; rien d'actif → `All pieces` ; les slots
  n'y figurent pas, la `SlotBar` les montre), `setRule` / `addRule` / `removeRule` (retirer la dernière laisse
  `[emptyFilters()]`) et `clampRuleIndex`.
- ✅ **Écran.** `InventoryScreen.tsx` : sur Scrap, `gs.gear.scrap.filters` porte la liste (`RULES_CODEC`, défaut
  `scrapDefaultFilters()` qui rend désormais `FilterState[]`) et la nouvelle clé de session `gs.gear.scrap.rule`
  l'index de la règle active (0 par défaut, ramené dans les bornes à la lecture, déclarée dans `keys.ts`) ; `f` /
  `setF` sur Scrap = la règle active (écriture par `setRule`, la même liste rendue quand rien ne change, pour
  l'auto-prune), donc `applyFilters`, `toggleSlot`, `scopedForStats`, le badge Filter, le drill et le
  `FilterModal` n'ont pas bougé ; `filtered` sur Scrap = `matchesTab && matchesAnyRule` (le Scrap value card
  prend l'union). Sous la `SlotBar`, sur Scrap seulement, une rangée de puces `1 · <ruleLabel>` (l'active en cyan
  comme un chip de slot actif), clic = rendre active, `×` par puce (`title="Remove this rule"`, absent avec une
  seule règle ; l'index actif suit), `+ Rule` (ajoute `emptyFilters()`, la rend active, ouvre le modal) et, à
  partir de deux règles, la ligne 11 px « Pieces matching any rule ».
- ✅ **Scrap default à plusieurs sets.** `inventoryFilterPresets.ts` : `gs.gear.scrap.default` porte un tableau
  d'ids (l'ordre = celui des règles), une chaîne (ancien format, sauvegardes) se lit comme un tableau d'un ;
  `scrapDefaultPresets()` remplace `scrapDefaultPreset()` (sets connus dans l'ordre, doublons et ids inconnus
  écartés, l'intégré seul quand il ne reste rien) ; `setScrapDefault(ids)` (vide → `[SCRAP_CANDIDATES.id]`),
  `addScrapDefault` (ajoute aux sets en usage, donc à l'intégré quand rien n'était choisi), `removeScrapDefault` ;
  `deleteInventoryFilterPreset` retire le set de la liste. `keys.ts` : `normalizeScrapDefault` accepte une chaîne
  non vide (→ tableau d'un) ou un tableau dont il garde les chaînes non vides (vide → refusé) ; `summary: "label"`
  n'affiche que le libellé « Scrap default », lisible quelle que soit la valeur. Modal (`PresetsRow`, Scrap
  seulement) : `Use for Scrap` / `Drop from Scrap` selon que le set sélectionné est dans la liste ;
  `scrapDefaultButton(selected, known, scrapDefaults)` rend `{ label, disabled, title }` ; la marque
  « (Scrap default) » sur chaque set de la liste, le `title` de Delete adapté. Le lien à droite de la `SlotBar`
  joint les noms par ` + `, son `title` garde « Back to the filters Gear › Scrap opens on » plus la description de
  l'intégré quand il en fait partie ; clic = règles ← `scrapDefaultFilters()`, règle active ← 0 (onglet All si une
  règle porte un slot hors de l'onglet, comme `applyFilters`).
- ✅ **Écarts assumés.** `Drop from Scrap` est désactivé sur l'intégré quand il est seul dans la liste (le retirer
  le remettrait : bouton sans effet). Le lot citait, pour `matchesAnyRule`, une 6★ 3/3/3/0 qui passerait
  « 6★, not ≥ 3/3/3/X » ou « 5★ » : elle ne passe ni l'une (3/3/3 est ≥ 3/3/3) ni l'autre ; le test prend une 6★
  3/3/2/0 (passe), et vérifie que la 6★ 3/3/3/0 et la 6★ 4/4/4/4 sont refusées.
- ✅ **Tests.** Nouveau `apps/renderer/test/scrapRules.test.ts` (10 tests : union, une règle = `matchesFilters`,
  codec tableau / objet seul / vide, libellés dont celui de `SCRAP_CANDIDATES` →
  `5★ 6★ · not ≥ 3/3/3/X · unequipped · +0 · T0 · not reforged`, mises à jour, borne de l'index).
  `inventoryFilterPresets.test.ts` (chaîne et tableau lus, ordre, ids inconnus écartés, vide → intégré, set /
  add / remove, suppression d'un set), `inventoryFilterModal.test.ts` (`scrapDefaultButton` avec la liste,
  Drop from Scrap, intégré seul, marque sur chaque set), `gearScreen.test.ts` (`[SCRAP_CANDIDATES.filters()]`,
  deux sets → deux règles, lien `Scrap candidates + Junk sets`, puces, `+ Rule`, `×`, ligne d'union),
  `transfer.test.ts` (tableau fusionné, chaîne acceptée, nombre et liste vide refusés ; la valeur de l'aller-retour
  v2 passe en tableau), `sessionViewState.test.ts` (`gs.gear.scrap.rule`). `npm run typecheck` : `> tsc --noEmit`
  sans erreur ; `npm test` : `Tests  1137 passed (1137)` côté renderer (101 fichiers ; 1555 au total avec 169 et
  249) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `docs/architecture.md` et `wiki/Architecture.md` (Scrap sur une liste de règles), `wiki/Using-the-App.md`
  § Scrap (règles, `+ Rule`, `×`, l'union, Use for Scrap / Drop from Scrap, le lien à plusieurs noms),
  `docs/reference.md` et `wiki/Engine-Reference.md` (lignes `gearScreen` 10, `transfer` 30, `sessionViewState`,
  nouvelle ligne `scrapRules` 10).
- ⏳ Sevih sur le fixe : Gear › Scrap, `+ Rule`, règle 2 = 5★ seul, règle 1 ramenée à 6★ not ≥ 3/3/2/X → la grille
  montre les deux populations, le Scrap value card les compte ensemble ; `×` sur la règle 2 → retour à une règle ;
  dans Filter › Filter sets, Use for Scrap sur un second set → le lien porte les deux noms et Scrap rouvre sur deux
  règles (clic sur le lien).

### 🔁 Équipe restaurée (Lineup Record › Restore Team) suivie en direct : les quatre `loadDeck` journalisés et repliés comme des `equipAll` (plugin 0.5.2) (G110) (2026-11-04)
- ✅ **Pourquoi.** Bug remonté par Sevih le 04/11 : restaurer une équipe enregistrée en jeu rééquipe d'un coup les
  pièces de plusieurs héros, mais l'app ne bougeait qu'au `/user/item` suivant (lobby). La restauration passe par
  `singularity/loadDeck`, `worldBoss/loadDeck`, `guild/raid/loadDeck` et `irregular/chase/loadDeck`, que le plugin
  ne journalisait pas. Dans le client, `CWebRES_SingularityLoadDeck` et ses trois sœurs portent `ItemEquipAllList`
  (`List<WSItemEquipAllData>` : `{ CharUID, ToEquipList, ToInvenList, UnEquipList }` par héros, la réponse d'un
  `item/equipAll`), appliqués par `CPlayer.ItemInventory.UpdateEquipItems` pour chaque entrée non nulle à `CharUID`
  ≠ 0 (`CUISingularityDeckRecordPopup`, `CUIWorldBossTeamSavePopup`, `CUIGuildRaidDeckRecordPopup`,
  `CUIChaseDeckRecordPopup`).
- ✅ **Plugin 0.5.2.** `tools/capture-steam/src/Plugin.cs` (`Version`) et `GearSolverCapture.csproj` passent à
  0.5.2 ; les quatre chemins `/singularity/loadDeck`, `/worldBoss/loadDeck`, `/guild/raid/loadDeck`,
  `/irregular/chase/loadDeck` rejoignent l'ensemble `Journal`, commentaire compris. Forme du chemin vérifiée : le
  hook `Log2InternalWeb` reçoit `request.CurrentUri.LocalPath` d'une URI `serviceUri + "/" + cmdResource`
  (`CWebManager`), donc `/guild/raid/loadDeck` arrive tel quel, comme `/item/equip`.
- ✅ **Le pli.** `apps/desktop/src/equip-events.ts` : `movesOf` traite une réponse qui porte `ItemEquipAllList`
  (tableau) — chaque entrée objet dont `CharUID` est un uid non nul donne les trois listes dans l'ordre
  d'`UpdateEquipItems`, avec le `CharUID` de l'entrée, les entrées dans l'ordre du tableau ; une entrée nulle, sans
  `CharUID` ou à `CharUID` 0 est ignorée sans compter de saut, comme dans le client. Le cas `item/equipAll` et
  celui-ci passent par une même fonction, `equipAllMoves(entry, char)`. Le reste du pli (uids inconnus sautés,
  `touched`, `skipped`) est inchangé ; l'en-tête du fichier cite les quatre chemins.
- ✅ **Docs.** `tools/capture-steam/README.md` (paragraphe des déplacements et table de `equip-events.ndjson`),
  `wiki/Capture-Pipeline.md` (sa table), `docs/reference.md` et son miroir `wiki/Engine-Reference.md`.
- ✅ **Tests.** `apps/desktop/test/equip-events.test.ts` : un `/singularity/loadDeck` à quatre entrées (A reprend
  W1, H1 — porté par B, dans l'`UnEquipList` de A — et un accessoire, rend W2 par `ToInvenList` ; une entrée
  `null` ; une entrée à `CharUID` 0 qui rendrait l'accessoire à l'inventaire si elle n'était pas ignorée ; B prend
  H2 et garde son armure) → propriétaires justes, `applied` 5, `skipped` 0 ; un `/worldBoss/loadDeck` à
  `ItemEquipAllList: []` → snapshot identique, 0 / 0. Tests existants intacts. `dotnet build tools/capture-steam -c
  Release` : « 0 Erreur(s) » ; `npm run typecheck` : vert (dernière ligne `> tsc --noEmit` du renderer, code 0) ;
  `npm test` : « Tests  1119 passed (1119) » (desktop « Tests  249 passed (249) ») ; `npm run lint` : « ✖ 7 problems
  (0 errors, 7 warnings) », le même compte qu'avant le lot.
- ⏳ Sevih sur le fixe (plugin 0.5.2 par Settings › Setup › **Update plugin** jeu fermé, ou la prochaine
  build) : Singularity ou World Boss › Lineup Record › Restore Team → l'onglet Heroes / Presets montre les pièces
  sur les bons héros sans relancer le jeu ; `equip-events.ndjson` porte la ligne `/singularity/loadDeck`.

### 🗑️ Filter set au choix comme défaut de Gear › Scrap, persistant et sauvegardé, lien de rappel à son nom (G109) (2026-11-02)
- ✅ **Pourquoi.** Demande de Sevih : un filtre appliqué par défaut sur Scrap. Gear › Scrap s'ouvrait toujours sur le
  filter set intégré « Scrap candidates » (`scrapDefaultFilters()` = `SCRAP_CANDIDATES.filters()`), ses filtres ne
  tenaient que la session (`gs.gear.scrap.filters`) et le lien à droite de la barre des slots y revenait : aucun
  défaut persistant.
- ✅ **Le réglage.** `lib/storage/inventoryFilterPresets.ts`, seul propriétaire de la nouvelle clé
  `gs.gear.scrap.default` (localStorage, une chaîne JSON : l'`id` du set) : `scrapDefaultPreset()` rend `{ id, name,
  title?, filters }` du set désigné — un set de l'utilisateur, filtres sans `query` — et retombe sur l'intégré quand
  la clé est absente, illisible, pas une chaîne, ou nomme un set qui n'existe plus (un `id` importé d'une autre
  machine compris : la retombée se fait à la lecture, pas à l'import) ; `setScrapDefault(id)` l'écrit ;
  `deleteInventoryFilterPreset` remet l'`id` de l'intégré quand le set supprimé était le défaut.
  `screens/inventory/InventoryScreen.tsx` : `scrapDefaultFilters()` lit ce réglage, donc Scrap s'ouvre dessus (clé
  de session vide) et le lien le remet.
- ✅ **Registre et sauvegarde.** `lib/storage/keys.ts` : `gs.gear.scrap.default` en `store: "local"`, `backup:
  true`, `label: "Scrap default"`, règle `value` comme les réglages (la valeur du fichier remplace la mienne ; une
  valeur qui n'est pas une chaîne non vide est ignorée), `summary: "label"`. `transfer.ts` et la liste sous Export
  backup (`backupLabels()` dans `BackupPane.tsx`) lisent le registre : rien d'autre à y écrire.
- ✅ **Use for Scrap.** `screens/inventory/FilterModal.tsx` : `FilterModal` prend `scrapMode` (passé par
  `InventoryScreen`, faux sur Pieces) et le transmet à `PresetsRow`. En mode Scrap, un bouton à droite de Load :
  « Use for Scrap », actif quand un set (intégré ou de l'utilisateur) est sélectionné ; sur le set qui est déjà le
  défaut il lit « Scrap default ✓ », désactivé, `title` « Gear › Scrap opens on this filter set » (état calculé par
  la fonction pure exportée `scrapDefaultButton`). Le clic enregistre l'`id` et rien d'autre : le draft ne bouge
  pas. La liste déroulante suffixe « (Scrap default) » au set par défaut (mode Scrap seulement) ; le `title` de
  Delete prévient quand le set sélectionné est le défaut (« Gear › Scrap goes back to opening on Scrap
  candidates. »).
- ✅ **Lien de rappel.** Il porte le nom du set par défaut, `title` « Back to the filters Gear › Scrap opens on »,
  suivi du `title` de l'intégré quand c'est lui ; relu (`useMemo` sur `scrapMode` et l'ouverture de la modale) à
  l'ouverture et à la fermeture de la modale où il se règle.
- ✅ **Docs.** `wiki/Using-the-App.md` : section « Scrap » (Use for Scrap, « Scrap default ✓ », « (Scrap default) »,
  le lien prend le nom du set, Delete remet Scrap candidates) et « Settings › Backup » (le Scrap default dans ce que
  la sauvegarde emporte et dans ce que l'import remplace) ; `docs/architecture.md` et `wiki/Architecture.md` (Scrap
  ouvre sur son set par défaut) ; lignes `transfer.test.ts` (29 tests) et `gearScreen.test.ts` (8 tests) de
  `docs/reference.md` et `wiki/Engine-Reference.md`.
- ✅ **Tests.** `inventoryFilterPresets.test.ts` (+3) : clé absente, illisible, pas une chaîne ou `id` inconnu →
  l'intégré ; `id` d'un set de l'utilisateur → son nom et ses filtres sans `query` ; Delete du défaut → l'intégré,
  Delete d'un autre → défaut inchangé. `inventoryFilterModal.test.ts` (+3) : Use for Scrap absent en mode Pieces,
  présent et désactivé sans sélection en mode Scrap ; `scrapDefaultButton` → « Scrap default ✓ » désactivé sur le
  défaut ; « Scrap candidates (Scrap default) » dans la liste en mode Scrap seulement. `gearScreen.test.ts` (+2) :
  avec un set choisi, `scrapDefaultFilters()` rend ses filtres et le lien porte son nom et le `title` court ; avec
  l'intégré, le `title` ajoute sa description. `transfer.test.ts` : la clé entre dans le fixture de toutes les clés
  (export puis import la restaurent) et un test dédié (l'`id` du fichier remplace le mien même inconnu ici, une
  valeur non chaîne ignorée) ; `keys.test.ts` (littéraux `"gs.` ↔ registre) passe. `npm run typecheck` : `> tsc
  --noEmit` sans erreur ; `npm test` : `Tests  1119 passed (1119)` ; `npm run lint` : `✖ 7 problems (0 errors, 7
  warnings)`.
- ⏳ **Pour Sevih (build suivante).** Dans Gear › Scrap, Filter, choisir un set, Use for Scrap, fermer ;
  changer d'onglet et revenir : Scrap s'ouvre dessus (la clé de session doit être vide : elle l'est au lancement) ;
  relancer l'app : toujours dessus ; le lien à droite de la barre des slots porte son nom. Hors périmètre : pendant
  une même session, Scrap garde ses filtres de session déjà posés ; le lien les remet sur le nouveau défaut.

### 🧩 Barre de qualité cliquable, cartes de l'Optimizer en largeur fluide avec en-tête à deux lignes, popovers remontés sur la ligne 1 (G107) (2026-11-02)
- ✅ **Pourquoi.** Trois retours de test sur la build 2.0 : dans Gear › Overview la barre colorée de la répartition
  de qualité ne réagissait pas au clic (seuls les cinq boutons de palier en dessous ouvraient Gear › Pieces filtré) ;
  dans l'Optimizer les cartes de pièces s'ajustaient en hauteur mais pas en largeur (`w-56` / `w-80` fixes, grille
  `repeat(4,max-content)` au-dessus de 1232 / 1616 px), d'où des textes tronqués ou qui se chevauchent et un
  « +15 T3 6★ » qui mangeait la place du nom ; et à droite de Solve / Filter la ligne 1 de la barre restait vide
  pendant que la ligne 2 débordait.
- ✅ **Barre de qualité.** `screens/gear/OverviewView.tsx` : la barre devient le composant exporté `QualityBar`, une
  tranche = un `button` (même `flex: count 1 0`, même couleur, même `h-8`, `opacity-92` au repos et
  `hover:opacity-100`, `cursor-pointer`) qui appelle `onDrill({ quality: t.tier })` avec le `title` des boutons de
  palier (« Click to see these ‹label› pieces in Gear ») et un `aria-label` (‹palier› : n pieces) ; `disabled` et
  `cursor-help` sans `onDrill` ou à `count === 0` (une tranche vide a de toute façon une largeur nulle).
- ✅ **Cartes en largeur fluide.** `screens/builder/BottomGearBand.tsx` : la bande est une grille
  `grid-cols-[repeat(auto-fit,minmax(max(224px,calc((100%_-_24px)/4)),1fr))]` (320 px en carte pleine), plus de
  `max-content` ni de seuils 1232 / 1616 ; le `max(…, un quart de la bande moins ses trois gouttières)` plafonne la
  grille à quatre colonnes, pour garder la grille 4 × 2 / 4 + 3 de l'écran d'équipement du jeu sur une fenêtre
  large (sans lui, `auto-fit` mettait les sept cellules compactes sur une seule rangée dès 1 616 px de bande, 7 × 224 + 6 × 8) ;
  plus étroit, le même ordre (`GAME_GEAR_GRID`, `COMPACT_GEAR_GRID`) passe à la ligne ; commentaire réécrit sur
  cette règle. Les cartes de la bande prennent leur colonne par une nouvelle prop `fluid` de `GearCardPanel` et de
  `ResultPairDetail` (`design/GearCard.tsx`, `w-full` au lieu de `w-56` / `w-80`, état vide compris) : la carte de
  Gear › Pieces (`ItemDetail.tsx`), les infobulles de Heroes et les cartes des presets, qui ne la passent pas,
  gardent leur largeur fixe. Le CSS généré a été contrôlé par un `vite build` hors dépôt :
  `grid-template-columns:repeat(auto-fit,minmax(max(224px,25% - 6px),1fr))`, `.opacity-92{opacity:.92}`,
  `.line-clamp-2`, `.wrap-break-word` présents.
- ✅ **En-tête compact** (`CompactBody`) : à droite du nom, deux lignes alignées à droite (`flex-col items-end`,
  même mono 11 px et mêmes `title`) — `{stars}★ | T{bt}` (« | » en `text-white/30`, `{stars}★` seul à `bt 0`) puis
  `+{enhance}` ; le nom garde `min-w-0 flex-1 leading-tight` et passe en `wrap-break-word` (deux lignes sur une
  colonne étroite), le bloc de droite reste `shrink-0`. **En-tête plein** (`FullBody`) : le nom passe de
  `truncate` à `line-clamp-2 min-w-0 wrap-break-word` (deux lignes au plus) ; la ligne slot / classe (l'ancienne
  chaîne `classLine` à quatre espaces, repliés en un seul par le HTML) devient deux `span` dans un
  `flex flex-wrap gap-x-2`, qui passent l'un sous l'autre au lieu de buter sur le portrait 36 px du porteur.
  Projection et gemmes relues à 224 px : les sous-stats compactes restent icône + valeur (`+n` et `T+n` dans le
  `title`, deux colonnes de ~90 px), la rangée de cinq gemmes fait 124 px pour 192 px utiles ; en carte pleine la
  colonne minimale reste 320 px, la largeur d'avant.
- ✅ **Popovers sur la ligne 1.** `screens/builder/BuilderToolbar.tsx` : les sept `PopoverButton` (Options, Stat
  filters, Ratings, Priority, Mains, Sets, Effects) quittent la ligne 2 pour un groupe
  `ml-auto flex flex-wrap items-center gap-x-2 gap-y-1.5` à droite de la ligne 1, après Filter / ✕ ; la ligne 1
  passe en `flex flex-wrap` (une fenêtre étroite renvoie le groupe à la ligne, toujours à droite) ; le bandeau de
  priorité reste entre les deux lignes. La ligne 2 garde Reforge, Maxed only, Transistone potential et
  **reset filters** (`ml-auto`) ; le séparateur `ToolbarDivider`, qui ne séparait plus rien, est retiré. Ancrage
  relu : les panneaux s'ouvrent toujours sous leur bouton ; le groupe étant désormais collé au bord droit du bloc,
  Sets (panneau `w-60`, à ~150 px du bord) passe en `align="right"` comme Effects, pour que son panneau ne déborde
  pas sur la colonne de droite ; Options à Mains (panneaux de 192 à 224 px, à plus de 220 px du bord à l'estimation) restent
  ancrés à gauche.
- ✅ **Docs.** `wiki/Using-the-App.md` (« The filter popovers » : les boutons à droite de la première ligne, sur
  leur propre ligne en fenêtre étroite) ; `docs/solver.md` § 4 et `wiki/Solver.md` (popovers à droite de la ligne
  1, Sets et Effects en `align="right"` ; cartes de pièces : grille fluide plafonnée à quatre colonnes, `fluid`,
  largeur fixe hors de la bande, nom sur deux lignes, slot / classe en deux `span`, en-tête compact `6★ | T2` puis
  `+15` ; carte des fichiers de `BuilderToolbar.tsx`) ; index des tests de `docs/reference.md` et
  `wiki/Engine-Reference.md` (gearCard 11 tests, deux nouvelles lignes).
- ✅ **Tests.** Nouveau `apps/renderer/test/overviewQualityBar.test.ts` (3) : cinq `button` aux `flex`, couleurs et
  `title` attendus, `disabled` sans `cursor-pointer` à `count === 0`, un clic sur chaque tranche donne
  `onDrill({ quality })` dans l'ordre des paliers, sans `onDrill` toutes inertes. Nouveau
  `apps/renderer/test/builderToolbar.test.ts` (3) : ligne 1 en `flex-wrap`, Score, CP, Solve, Filter puis les sept
  popovers dans le groupe `ml-auto`, ✕ entre Filter et Options, ligne 2 sans popover finie par reset filters.
  `compactCard.test.ts` : en-tête « 6★ | T3 » puis « +15 », « 6★ » seul puis « +0 » à `bt 0`, nom sans `truncate` ;
  la bande compacte et pleine n'a plus `max-content` ni `min-[1232px]` / `min-[1616px]`, ses cartes sont `w-full`,
  la carte hors bande garde `w-80` (`w-56` en compact), vide ou non ; les attentes « +15T26★ » / « +06★ » de
  `compactCard.test.ts` et `gearCard.test.ts` deviennent « 6★|T2+15 » / « 6★+0 ». `gearCard.test.ts` : nom en
  `line-clamp-2` sans `truncate`, `<span>Weapon</span><span>Striker Exclusive</span>`. `priorityBanner.test.ts` et
  `reforgeDefaults.test.ts` passent sans changement. `npm run typecheck` : `> tsc --noEmit` sans erreur (code 0) ;
  `npm test` : `Tests  1110 passed (1110)` (renderer, dernière ligne ; desktop 247, core 169) ; `npm run lint` :
  `✖ 7 problems (0 errors, 7 warnings)`.
- ⏳ Contrôle visuel par Sevih sur la build suivante : cartes de l'Optimizer à ~224 px et ~400 px de colonne
  (rien ne déborde, rien ne se chevauche, nom sur deux lignes), grille 4 × 2 / 4 + 3 sur fenêtre large, fenêtre
  réduite jusqu'à ce que les popovers passent à la ligne (Sets et Effects s'ouvrant vers la gauche), survol et clic
  des tranches de la barre de qualité. Écart au cahier à valider : le plafond de quatre colonnes dans le `minmax`
  (pur `minmax(224px,1fr)` demandé) — à retirer si une rangée unique de sept cartes sur grand écran est voulue.

### 🛰️ Version du jeu publiée par outerpedia servie par `/api/game-version`, le renderer ne fetch plus GitHub (G108) (2026-11-02)
- ✅ **Pourquoi.** Sur la build 2.0, la console du renderer montrait « Connecting to
  https://raw.githubusercontent.com/Sevih/outerpedia/main/data/generated/game-version.json violates the following
  Content Security Policy directive: connect-src 'self' ». `apps/renderer/src/game-version.ts` lisait ce fichier
  directement sur GitHub, et la CSP du document de prod (`apps/desktop/src/server.ts`, `connect-src 'self'`, posée
  le 27/06) l'a toujours bloqué : `gameVersion` restait `null` en prod, le sous-titre de l'en-tête (`GsHeader`,
  `design/Shell.tsx`, « Outerpedia · vX · game Y ») n'a jamais affiché « game Y » hors `npm run desktop:dev`. C'est
  le seul usage de `gameVersion` dans le renderer (lu dans `App.tsx` puis passé à `GsHeader`) : Settings › Setup ne
  l'affiche pas, et la version du jeu de Settings › Data & updates vient du `version.json` des tables, hors
  périmètre.
- ✅ **Côté serveur.** Nouvelle route `GET /api/game-version` dans `apps/desktop/src/api-handler.ts` (à côté de
  `/api/reco/:id`, derrière le même contrôle d'origine que tous les `/api/*`), servie par le nouveau
  `apps/desktop/src/game-version.ts` : `fetch` de Node vers `GAME_VERSION_URL` (rangée dans `repo-source.ts` avec
  les autres URLs du dépôt outerpedia : `rawUrl(REPO_REF, "data/generated/game-version.json")`, donc la même URL
  par défaut et les mêmes surcharges `OUTERPEDIA_REF` / `OUTERPEDIA_RAW_BASE`), `cache: "no-cache"`, délai 10 s ;
  réponse `{ resVersion: string | null, at: number | null }`. Un succès est gardé 10 min en mémoire (un cache par
  handler) ; un échec réseau, un statut non `ok`, un JSON illisible ou sans `resVersion` texte répondent
  `{ resVersion: null, at: null }` en 200, jamais de 500, sans être mis en cache (la requête suivante réessaie).
  Une autre méthode que GET tombe dans le 404 JSON des `/api/*` inconnus, comme les voisines. Le dev passe par le
  même handler (middleware Vite de `apps/renderer/vite.config.ts`) : rien à câbler en plus. La CSP ne change pas.
- ✅ **Côté renderer.** `game-version.ts` devient un client de la route (`fetch("/api/game-version")`), même
  signature `getGameVersion(): Promise<string | null>`, même cache 10 min (les deux caches sont voulus : le renderer
  ne redemande pas au serveur à chaque montage) ; l'en-tête du fichier dit pourquoi (CSP).
  `grep -rn "raw.githubusercontent" apps/renderer/src` ne rend plus rien. Les autres appels réseau du renderer, relevés sans
  y toucher : `grep -rn "https://" apps/renderer/src --include=*.ts --include=*.tsx` ne rend plus rien non plus ;
  tous les `fetch` restants visent l'origine locale (`/gamedata/*` et `/captured/*` via `data.ts`, `/api/reco/:id`
  relayé vers outerpedia.com par `reco-proxy.ts`, `/api/steam/install` via `capture.ts`, les autres `/api/*`), les
  images passent par `/img/*` (`img-cache.ts` côté serveur).
- ✅ **Tests.** `apps/desktop/test/api-handler.test.ts`, trois tests `/api/game-version` (`fetch` stubé) :
  `{ resVersion, at }` lu depuis l'URL raw attendue avec `cache: "no-cache"`, deuxième appel à +9 min sans nouveau
  fetch, nouveau fetch à +11 min ; `{ resVersion: null, at: null }` en 200 sur échec réseau, 429, JSON sans
  `resVersion` et corps non JSON ; POST → 404, Host non local → 403, sans fetch. `apps/renderer/test/gameVersion.test.ts`
  réécrit : `getGameVersion` appelle `/api/game-version`, un second appel sort du cache, `null` sur réponse non
  `ok`, sur `resVersion: null` et sur échec réseau. `npm run typecheck` : `> tsc --noEmit` sans erreur dans les
  trois espaces ; `npm test` sur HEAD plus ce lot seul (copie de travail hors dépôt, sans les fichiers d'un autre
  lot en cours dans l'arbre) : `Tests  1098 passed | 1 skipped (1099)` pour le renderer (dernière ligne), desktop 246 + 1 ignoré (247 passés
  dans l'arbre), core 169 ;
  dans l'arbre partagé, `gearCard.test.ts` et `compactCard.test.ts` échouent sur le `GearCard.tsx` modifié par ce
  lot parallèle, sans lien avec celui-ci. `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`.
- ⏳ À vérifier par Sevih sur la build suivante : la console du renderer ne montre plus la violation CSP, et
  le sous-titre de l'en-tête affiche « Outerpedia · vX · game Y » avec la version live d'outerpedia (c'est là, et
  non dans Settings › Setup, que `gameVersion` s'affiche).

### 📖 Manuel et `docs/solver.md` § 4 réécrits pour la navigation 2.0, C17 à C20 soldés (U14, G106) (2026-11-02)
- ✅ **Pourquoi.** Lot U14 de `docs/ux-audit-2026-11-01.md` (tableau 5.e), dernier de la refonte : une fois la
  navigation stabilisée (variante A, cinq onglets Heroes, Optimizer, Presets, Worklist, Gear), réécrire le manuel
  dans l'ordre des onglets avec le glossaire 5.c, et `docs/solver.md` § 4 sur le même plan, en soldant les constats
  C17 à C20 de `docs/audit-2026-10-31.md` (section « nettoyage »). Lot documentaire : aucun fichier `.ts` / `.tsx`
  ne change.
- ✅ **`wiki/Using-the-App.md` réécrit dans l'ordre des onglets.** Intro (l'en-tête : pastille de capture, bouton
  d'action, Reload, badge « vX ready », bouton Settings ; atterrissage Heroes ; état vide de première installation),
  puis **A typical session** (dix lignes : lancer, recharge seule du snapshot, Optimize →, priorité ou reco, règles,
  Solve, lecture, + Worklist ou Apply to snapshot, changements en jeu, Worklist qui s'épure), **Heroes** (rang et
  ⠿, Advice, Notes, filtres et **Reset**), **Optimizer** en huit sous-sections (ligne 1 : héros, Score | CP, Solve
  qui devient Cancel, Filter / ✕ ; bandeau de priorité et ses trois actions ; ligne 2 : Reforge, Maxed only,
  Transistone potential ; les sept popovers Priority, Sets, Mains, Effects, Stat filters, Ratings, Options et
  **reset filters** ; tableau, menu **columns**, curseur **height**, clic droit ; colonne de droite Current →
  Projected, Effects, Sub tick value, Damage / +1%, Library ; build sélectionné, ΔCP, + Worklist, Apply to
  snapshot et sa raison grisée ; cartes de pièces, compactes ou non ; pied), **Presets** (seuil de perte réglé dans
  la phrase de tête, perte en jets réels, Sort In-game / Class / Rank, rang et verrou — qui retient les pièces, pas
  les gemmes —, Optimize preset →, presets locaux), **Worklist** (+ **Remove**), **Gear** (Overview / Pieces /
  Scrap, texte d'U13 repris), **Settings** (six panneaux, texte repris), **The menu bar**, **Keeping things up to
  date** (+ la mise à jour du plugin). Corrigé au passage contre le code : le cycle des Sets était décrit « require
  2-pc → require 4-pc → exclude → off » (c'est une bascule Require / Exclude et off → 2pc → 4pc → off par plan),
  la Library n'a ni « Save / Remove build » ni « Restore » (c'est **Save build + filter set**, un clic sur un build
  sauvé, ✕), **reset filters** rétablit les défauts au lieu de « tout vider », Min quality manquait. Glossaire
  appliqué : « outfit » → preset (ou loadout pour ce que porte un héros), « item » → piece, « Get preset » → Load
  reco, « current gear » → loadout là où c'est l'équipement porté.
- ✅ **Ancres.** Inchangées : `#heroes--your-roster`, `#optimizer--optimize-a-hero`,
  `#presets--your-in-game-equipment-presets`, `#worklist--queued-gear-changes`, `#gear--browse-your-pieces`,
  `#overview`, `#pieces`, `#scrap`, `#the-menu-bar`, `#keeping-things-up-to-date`. Disparues (aucun lien n'y
  menait) : `#1-pick-a-hero-pick-a-mode`, `#2-tell-it-what-you-want-the-top-panels`, `#3-options`,
  `#4-read-the-results`, `#5-save-what-you-like`, `#settings-the-settings-button` (→ `#settings`). Nouvelles :
  `#a-typical-session`, `#toolbar-first-row-hero-and-solve`, `#the-priority-banner`,
  `#toolbar-second-row-reforge-and-quick-toggles`, `#the-filter-popovers`, `#the-results-table`,
  `#the-right-column`, `#the-selected-build`, `#the-piece-cards`, `#the-footer`. Liens contrôlés (`grep -rn
  "Using-the-App#" wiki README.md docs`, slug GitHub recalculé par script sur `grep -n "^## \|^### "`) : les onze
  existent — `wiki/Getting-Started.md` ×7 (`a-typical-session` et les six sections d'onglet / Settings),
  `wiki/FAQ.md` ×3 (`the-filter-popovers`, `the-menu-bar`, `a-typical-session`), `wiki/Solver.md` ×1
  (`optimizer--optimize-a-hero`). `README.md`, `wiki/Home.md`, `wiki/Architecture.md`, `wiki/Capture-Pipeline.md`,
  `wiki/Data-Schema.md`, `wiki/Engine-Reference.md` n'ont aucun lien d'ancre vers le manuel.
- ✅ **Pages joueur autour.** `wiki/Getting-Started.md` relu contre le code et l'audit 2.a : le modal s'ouvre sur
  Setup, Heroes dit « No account captured yet » derrière, Install plugin grisé jeu ouvert, ligne Proton, les quatre
  clics Install plugin → Launch game → Re-check → **Close** (le modal ne se ferme pas seul), l'arrivée
  **silencieuse** du premier import, l'étape Hero Archive / Gift (Codex / Geas) et son effet sur les stats, une
  sous-section **Manual fallback** ; § 4 « Next steps » dans l'ordre des onglets. `wiki/Home.md` : l'accroche de
  chaque onglet dans l'ordre, Linux AppImage, « Apply to snapshot » (au lieu de « Apply to snapshot → hero »).
  `wiki/FAQ.md` : « › » partout, « Stats or gear look wrong », « Saved builds & data management », Export backup /
  Import backup et ce que la sauvegarde emporte, liens vers les sections du manuel. `README.md` : la liste des cinq
  onglets dans l'ordre (le README n'a aucune capture d'écran nommée), « Apply to snapshot ».
- ✅ **`docs/solver.md` § 4 réécrit** (miroir `wiki/Solver.md`, section par section) sur le plan du manuel, chaque
  panneau avec son fichier et l'action du reducer qu'il envoie (`solverFiltersReducer`, 21 actions) : ligne 1
  (`BuilderToolbar.tsx`, `design/HeroPicker.tsx`), `PriorityBanner.tsx`, ligne 2 (`lib/solver/reforge.ts`,
  `setReforgeMode`, `setOption`), les popovers (`SubstatPriorityPanel.tsx` `setPriority` / `setTopPct` /
  `clearPriority`, `SetsPanel.tsx` `cycleSetInPlan` / `addPlan` / `removePlan` / `toggleExcludedSet`,
  `AccessoryMainStatsPanel.tsx` `toggleMainPick` / `toggleMainExclude`, `WeaponsAccessoriesPanel.tsx`
  `cycleEffectPick`, `StatFiltersPanel.tsx` `setStatFilter`, `RatingFiltersPanel.tsx` `setRatingFilter`,
  `OptionsPanel.tsx` `setEquippedScope` / `setOption` / `setMinQuality` / `toggleHeroExcluded` /
  `clearExcludedHeroes`), reset filters (`resetAll`), `ResultsTable.tsx`, la colonne de droite (`StatsPanel.tsx`,
  `BuildEffectsPanel.tsx`, `SubValuePanel.tsx`, `DmgPer1PctPanel.tsx`, `RightSidebar.tsx` : `mergePreset`,
  `restoreBuild`, `loadPreset`), le build sélectionné (`EquipBuildButton.tsx`), `BottomGearBand.tsx` +
  `design/GearCard.tsx`, `FilterFooter.tsx`. Sous-section « Onglet Presets » alignée : Sort In-game · Class · Rank,
  un paragraphe **Rang et verrou** (rangs par défaut posés par App à chaque import, `useRankDefaults` →
  `rankDefaults`, le verrou sans effet sur les gemmes), un paragraphe **Presets locaux** ; la perte en jets réels et
  le seuil sur l'écran y étaient déjà. § 9 « Carte des fichiers » complétée des modules de la refonte
  (`lib/settings.ts`, `lib/storage/keys.ts`, `lib/solver/reforge.ts`, `lib/heroes/heroName.ts` et
  `heroListOrder.ts`, `lib/gear/overviewStats.ts`, `lib/reco/recoPriority.ts`, `design/GearCard.tsx`,
  `design/HeroPicker.tsx`, `design/settings/*`, `screens/gear/*`, `screens/FirstCapture.tsx`, plus
  `statRegistry.ts`, `deltaCp.ts`, `buildDiff.ts`, `presetHolds.ts`, `rankDefaults.ts`, `localPresets.ts`,
  `presetPriority.ts`, `PriorityBanner.tsx`, `EquipBuildButton.tsx`, `WorklistScreen.tsx`, `screens/inventory/`) ;
  aucun fichier disparu n'y restait (`screens/home/*`, `screens/builder/reforge.ts`, `design/GearDetail.tsx`,
  `design/ResultGearDetail.tsx`), `BuildsScreen.tsx` existe toujours et porte l'onglet Heroes.
- ✅ **C17** (section Hero) : décrite d'après le code, qui a bougé depuis l'audit — depuis U6 le mode est un
  **contrôle segmenté Score | CP** à côté de Solve (plus de menu ▾), le bouton Solve **devient** Cancel pendant un
  solve, Filter / ✕, et **reset filters** envoie `resetAll` avec `filterDefaults(…)` (les défauts, mode de reforge
  et Transistone de Settings › Solver compris), il ne vide pas le reducer. **C18** : clés de priorité = noms moteur
  (`critRate`, `critDmg`, `effRes`…) dans tout le fichier (formule de la phase 3a, panneau Priority, Damage / +1%,
  § 5 cap-reaching CHC, § 10) ; seule reste, explicitement historique, la liste des anciennes clés réécrites à la
  lecture (`LEGACY_STAT_KEY_RENAME`). **C19** : panneau Sets réécrit (bascule Require / Exclude, off → 2pc → 4pc
  → off par plan, « + OR », « Match: », plan > 4 pièces signalé). **C20** : § 3 phase 2 (gate `minQuality`),
  phase 3 (`keepTopUnion(…, floorScorers, …)` dans chaque branche, la rétention des mins, la protection des sets
  par tranche, le prune de dominance CP `pruneDominatedForCp` et ses conditions), phase 5
  (`computeFinalStatsFromPrefix` + `aggregatePrefixBuckets` + `setBonuses` hissés par nœud accessory) et § 7
  (items 4 et 10) ; `computeFinalStats` ne reste cité que pour les chemins hors boucle (Presets, Overcap), où il est
  juste.
- ✅ **Vingt libellés de l'interface cités dans le manuel, et où ils se lisent.** « Search hero… »
  (`design/HeroPicker.tsx`) · « Solve », « Cancel », « Loading reco… », « Filter », « reset filters »,
  « Maxed only », « Transistone potential » (`screens/builder/BuilderToolbar.tsx`) · « Load reco », « Set
  priority », « Use CP », « Priority from outerpedia reco » (`screens/builder/PriorityBanner.tsx`) · « + OR »,
  « Match: » (`screens/builder/SetsPanel.tsx`) · « Don't take from… », « Min quality »
  (`screens/builder/OptionsPanel.tsx`) · « columns », « height » (`screens/builder/ResultsTable.tsx`) · « Save build
  + filter set », « Save as local preset… » (`screens/builder/RightSidebar.tsx`) · « Replace in worklist »
  (`screens/builder/BuilderScreen.tsx`) · « Apply to snapshot » (`screens/builder/EquipBuildButton.tsx`, sa raison
  grisée dans `equip.ts`) · « Step by step in Settings › Setup » (`screens/FirstCapture.tsx`) · « Re-check »,
  « Close » (`design/settings/SettingsModal.tsx`) · « Apply locally », « Apply all », « Remove »
  (`screens/WorklistScreen.tsx`) · « Copy as local preset », « Lock » / « Locked », « Optimize preset → »
  (`screens/presets/PresetsScreen.tsx`).
- ✅ **Vérifications.** `grep -rniE "outfit|filter preset|equip build|exclude from solver|get preset|priority
  rank|No item selected" wiki README.md` : ne rend plus que `wiki/Engine-Reference.md` (hors périmètre) — « filter
  presets » (l. 838) et « outfit » (l. 858, 872) dans le tableau des tests, plus un faux positif « tar**get
  preset** » (l. 217). `grep -rnwE "Builds|Builder|Inventory|Home" wiki README.md docs/solver.md` : le type
  `Inventory` (`Inventory.presets`, `parseInventory`), la page d'accueil du wiki (`[Home](Home)` de `_Sidebar.md`),
  `wiki/Roadmap.md` (jalons historiques), les mentions « ex-onglets » / « formerly » de la carte des fichiers et les
  descriptions de tests d'`Engine-Reference.md` (hors périmètre) ; aucun nom d'onglet périmé. `grep -n
  "crc\b\|chd\b" docs/solver.md wiki/Solver.md` : la seule liste historique de `LEGACY_STAT_KEY_RENAME`. `npm run
  typecheck` : `tsc --noEmit` sans erreur (code 0) ; `npm test` : `Tests  1098 passed (1098)` (98 fichiers ;
  les deux autres workspaces : 244 et 169) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, le même compte
  qu'avant. `docs/todo.md` : aucun item ne parlait du manuel ni de C17-C20, rien à retirer.
- ⏳ **Sevih** : relire le manuel sur le wiki publié (rendu des ancres, longueur de la section Optimizer). Écarts au
  glossaire restés **dans le code** (hors de ce lot documentaire, le manuel cite le libellé réel) : « Apply
  locally » de la Worklist (`WorklistScreen.tsx`, le glossaire voulait « Apply to snapshot ») ; l'infobulle « Saved
  preset: ‹nom› » des cartes Heroes (`BuildsScreen.tsx`) ; « outfit » dans la ligne de statut d'Optimize preset →
  (`presetOptimizeNote`, `lib/presets/optimize.ts`) et dans le texte d'attente « Add the heroes who will share this
  outfit » (`PresetsScreen.tsx`) ; l'infobulle du bouton Settings qui cite encore « debug, logs »
  (`design/Shell.tsx`) ; le commentaire « self-dismisses once the checks pass » de `SettingsModal.tsx` (le modal ne
  se ferme pas seul). Les trois mots bannis d'`Engine-Reference.md` relèvent d'un lot qui le touche.

### 🧭 Menu Electron minimal sans rechargement, outils de développement et guide dans le menu (D14, G105) (2026-11-02)
- ✅ **Pourquoi.** Arbitrage D14 de `docs/ux-audit-2026-11-01.md` (section 6 ; section 1.1, observation sur
  `apps/desktop/src/main.ts`) : la fenêtre gardait le menu par défaut d'Electron, caché par `autoHideMenuBar`, dont
  les accélérateurs Reload (Ctrl+R, F5) et Force reload rechargeaient la fenêtre et tuaient un solve ou une
  installation du plugin en cours, alors que l'app évite exprès les rechargements ; et l'aide de « Solver fan-out
  logging » renvoyait à une console de développement que rien ne montrait.
- ✅ **Menu.** Nouveau `apps/desktop/src/menu.ts`, module pur (`import type` d'`electron` seulement) :
  `appMenuTemplate({ version, isDev, openExternal, showAbout })` rend trois menus. **File** : Quit (`role: "quit"`).
  **View** : Zoom in / Zoom out / Reset zoom (`zoomIn`, `zoomOut`, `resetZoom`), Toggle full screen
  (`togglefullscreen`), Toggle developer tools (`toggleDevTools`, accélérateur `F12`, plus un second item caché
  `visible: false` sur `CmdOrCtrl+Shift+I`). **Help** : User guide (`USER_GUIDE_URL`, le wiki), Report an issue
  (`ISSUES_URL`, les issues GitHub), About gear-solver <version> → `showAbout()`. Ce qui disparaît : Reload, Force
  reload et leurs accélérateurs Ctrl+R / F5, ainsi que le reste du menu par défaut (Edit, Window). Pas de menu
  macOS, l'app ne cible que Windows et Linux. `isDev` est reçu mais ne change rien au menu pour l'instant.
- ✅ **main.ts.** `Menu.setApplicationMenu(Menu.buildFromTemplate(appMenuTemplate(…)))` dans `app.whenReady`, avant
  `runStartup` (donc avant `createWindow`), avec un commentaire : le menu posé remplace celui par défaut, Ctrl+R et
  F5 ne rechargent plus rien. `showAbout` = `dialog.showMessageBox` (type `info`, titre « gear-solver », version de
  l'app, d'Electron et de Chromium via `process.versions`, bouton OK). `autoHideMenuBar: true` et le
  `openDevTools({ mode: "detach" })` du mode dev restent.
- ✅ **Textes.** `lib/settings.ts` : l'aide de `debugSolver` dit « the developer tools console (View › Toggle
  developer tools, or F12) ». `wiki/Using-the-App.md` : sous-section « The menu bar » après Settings (Alt la montre,
  son contenu, pas de rechargement). `wiki/FAQ.md` : « Ctrl+R (or F5) does nothing. » sous Using the Optimizer.
  `docs/architecture.md` et `wiki/Architecture.md` : `menu.ts` dans le paragraphe `apps/desktop`. `docs/reference.md`
  et `wiki/Engine-Reference.md` ne listent ni les modules ni les tests de `apps/desktop` : rien à y reporter.
  `docs/todo.md` n'avait aucun item sur le menu.
- ✅ **Tests.** `apps/desktop/test/menu.test.ts` (6 tests, sans Electron, fonctions factices) : File / View / Help
  dans l'ordre ; rôles `quit`, `zoomIn`, `zoomOut`, `resetZoom`, `togglefullscreen`, `toggleDevTools` présents ;
  aucun rôle `reload` / `forceReload` ni accélérateur finissant par `+R` ou égal à `F5` dans tout l'arbre (parcours
  récursif) ; `F12` et `CmdOrCtrl+Shift+I` sur les outils de développement ; User guide et Report an issue appellent
  `openExternal` avec les deux URL exactes ; l'item About porte la version et appelle `showAbout`.
  `apps/desktop/test/packaging.test.ts` reste vert (`menu.ts` est sous `src/**/*`, compilé dans `dist/` comme les
  autres modules). `npm run typecheck` : `tsc --noEmit` sans erreur (code 0) ; `npm test` : `Tests  1098 passed
  (1098)` (98 fichiers) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, le même compte qu'avant.
- ⏳ **Sevih, en lançant l'app** (non lancée ici) : Alt montre la barre File / View / Help ; F12 et Ctrl+Shift+I
  ouvrent les outils de développement (le second, porté par un item caché, est le point à confirmer) ; Ctrl+R et F5
  n'ont plus d'effet, y compris pendant un solve ; User guide et Report an issue ouvrent le navigateur ; About
  affiche les trois versions.

### ⚖️ Perte des presets en jets réels des deux côtés, verrou de preset sans effet sur le pool de gemmes (D11, D12, G104) (2026-11-02)
- ✅ **Pourquoi.** Arbitrages D11 et D12 de `docs/ux-audit-2026-11-01.md` (section 6, table « Arbitrages de Sevih » ;
  section 3.2, « La perte de Presets compare des pommes et des oranges » ; section 3.5, ligne « Pool : Talisman d'un
  preset verrouillé ou mieux classé »). D11 : `bestKnownFor` lisait `latest.build.finalStats`, des stats projetées
  par le solve en +10R6 / +15R9 / Transistone, alors que le preset est composé sur les pièces telles que capturées :
  un preset identique au build sauvé affichait une perte positive. D12, **écart au rapport** (qui proposait d'aligner
  Presets sur l'Optimizer) : les gemmes se changent librement, verrou ou non, donc le statut verrouillé (ou mieux
  classé) d'un preset n'a plus aucun effet sur le pool de gemmes, ni dans l'Optimizer ni dans Presets. Deux
  changements de résultat voulus.
- ✅ **D11, règle nouvelle.** `lib/presets/evaluate.ts` : `bestKnownFor` recompose le build sauvé le plus récent
  depuis `build.pieceUids` → les pièces de `ctx.inventory.gear` (jets et enhance réels, ordre d'inventaire comme
  `composeFor`), avec, quand `ctx.game` existe, les gemmes que ce build avait allouées (`build.gemAllocation`,
  Talisman et EE) ; re-noté avec la priorité courante, `source: "saved"`. Une allocation sans aucune gemme (tout à 0,
  ou `[]` des builds sauvés avant le stockage de l'allocation) est un solve qui a gardé les gemmes serties
  (`allocateGems` rend un delta `null`, le moteur compose alors sans override) : pas d'override, gemmes serties.
  **Repli** : si une pièce du build sauvé n'est plus dans l'inventaire (vendue, dissoute) ou si le build n'a pas de
  pièces, il ne compte plus : équipement porté, `source: "current"`, comme sans build sauvé. Nouvelle aide
  `gemAllocationOverride(pieces, alloc, game)` (type `GemAllocationPick`, `talisman?` / `ee?`) : chaque gemme par
  `resolveStat(id, 1, game.options)`, 0 = vide, et un slot que `alloc` omet garde les subs serties de sa pièce ;
  `eeGemOverride` s'écrit avec elle (`{ ee: eeGems }`, Talisman gardé) et `composeFor` prend désormais un
  `GemAllocationPick` au lieu des seules gemmes d'EE. En-tête du module et commentaire de `bestKnownFor` réécrits.
- ✅ **D11, écran.** `screens/presets/PresetsScreen.tsx` : la phrase d'en-tête dit « in real rolls on both sides: a
  saved build is recomposed from its pieces as captured, with the gems it allocated » ; la perte (« vs saved
  build » / « vs current gear ») porte un `title` commun (`lossTitle`) sur ses deux variantes, la ligne orange
  comprise (elle n'en avait pas), qui dit la règle et, côté « current gear », « no saved build, or one of its pieces
  is no longer in your inventory ». `SCORE_TITLE` ne parle pas du build sauvé : inchangé.
- ✅ **D12, règle nouvelle.** `lib/solver/gems.ts` : `GemPoolOptions.presetBlocked` supprimé, `buildGemPool` n'en
  tient plus compte (le `continue` sur `presetBlocked` disparaît) ; commentaire : les gemmes d'un Talisman qu'un
  preset verrouillé ou mieux classé garde restent dans le pool, un verrou retient des pièces, pas des gemmes.
  `lib/solver/engine.ts` : `buildGemPool` appelé sans `presetBlocked`, bloc « Gem pool eligibility » réécrit ;
  `presetBlocked` reste lu par `allow()` pour le pool de pièces (inchangé). `lib/presets/presetHolds.ts` (en-tête
  et `presetBlockedUids` : pool de pièces seulement), `lib/solver/types.ts` (`presetHolds` : « every piece pool
  (never the gem pool) »), `lib/presets/eeGems.ts` : aucune logique changée (il n'écartait déjà pas ces gemmes),
  l'en-tête dit que c'est voulu.
- ✅ **Tests, assertions changées une à une.** `presets.test.ts`, bloc « bestKnownFor » (29 → 31 tests) : les builds
  sauvés n'avaient pas de pièces (`pieceUids: []`) et l'on attendait l'ATK stockée (`finalStats.atk` 4000) — c'est
  l'arbitrage D11 qui change l'assertion : « takes the most recent saved build… » attend maintenant
  `compose(["w1", "eeB"])` alors que les `finalStats` stockées sont fausses (ATK ×10) ; « re-scores the saved
  build… » attend `computeScore` des stats recomposées ; nouveaux : les gemmes de `gemAllocation.ee` posées sur l'EE
  (jeu factice d'une option ATK plate), une pièce absente (`sold`) → `source: "current"`. `presetHolds.test.ts`
  (17 → 18) : le bloc « gem pool with presetBlocked » (qui attendait `[15004]` sans la gemme du Talisman bloqué
  `tl`) devient « gem pool ignores preset locks » — arbitrage D12 : les gemmes de `tl` sont dans le pool sans
  option, et par l'engine (`precomputeContext`, preset 2 verrouillé) `tl` sort du pool de Talismans mais ses gemmes
  restent dans `scoredGems`. Aucun autre test n'affirmait l'exclusion (cherché : `presetBlocked` dans
  `apps/renderer/test/`, tests d'engine posant `presetHolds` verrouillé). `presetsGems.test.ts` (`source: "saved"`
  de `priorityOf`) inchangé : c'est la priorité, pas les stats. Nouveau `presetLossRealRolls.test.ts` (6 tests) :
  (a) preset fait des pièces du build sauvé → perte 0 (± 1e-9) malgré des `finalStats` fausses, (b) arme plus faible
  → perte positive, (c) pièce du build sauvé absente → `source: "current"`, gemmes allouées qui remplacent les
  serties et allocation vide qui les garde, (d) `gemAllocationOverride` sur Talisman + EE (buckets, slot omis =
  serties, `eeGemOverride` = le cas EE seul), (e) `buildGemPool` avec `presetBlocked` sous `@ts-expect-error`
  (l'option n'existe plus dans le type) garde la gemme du Talisman verrouillé.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` : perte en jets réels des deux côtés, build sauvé recomposé avec
  ses gemmes, repli si une pièce manque ; presets verrouillés « pièces seulement » ; gemmes d'EE de Presets (le
  verrou d'un autre preset n'y joue pas) ; section 5. Gems (les presets du jeu ne gatent pas le pool).
  `wiki/Using-the-App.md` (Scores, Rank and lock). `docs/reference.md` / `wiki/Engine-Reference.md` (§1.6, §2.7,
  table des tests). Rien dans `docs/todo.md` ne s'y rapportait.
- ✅ **Vérification.** `npm run typecheck` : `> tsc --noEmit` (sans erreur) ; `npm test` : `Tests  1098 passed (1098)`
  (renderer, 98 fichiers ; core 169, desktop 238) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, le compte
  d'avant.
- ⏳ **Sevih.** Sur une vraie capture : un héros dont le build sauvé est équipé tel quel doit afficher ~0 % « vs saved
  build » sur un preset de ces pièces (avant : une perte positive en +10R6 / +15R9) ; un build sauvé dont une pièce
  a été vendue passe en « vs current gear ». Dans l'Optimizer, un solve peut maintenant proposer une gemme posée sur
  le Talisman d'un preset verrouillé. Hors périmètre, laissé tel quel : portée `equippedScope: "none"` de
  `bestEeGemsFor`, `noFill`, gain « filler » pesé sur la tenue (reste de la section 3.5), `isProjected` / libellé
  ΔCP (section 3.15).

### 🔁 Mode de reforge et Transistone par défaut dans Settings › Solver, surcharge par héros, une seule migration `useReforged` (D5, G103) (2026-11-01)
- ✅ **Pourquoi.** Arbitrage D5 de `docs/ux-audit-2026-11-01.md` (« Mode de reforge et Transistone : défaut global dans
  Settings › Solver (+10R6), surcharge par héros gardée avec ses filtres » ; ligne « Mode de reforge, Transistone » de la
  table 5.d, lignes « Reforge mode » et « Transistone potential » de la table 3.7) et section 3.13 (la règle
  `useReforged` → `reforgeMode` écrite deux fois). Le défaut était figé dans `INITIAL_FILTERS` (`classic`, `false`) :
  viser un autre plafond voulait dire le recliquer pour chaque nouveau héros.
- ✅ **Registre.** `lib/settings.ts` : `reforgeMode` (clé `gs.solver.reforgeMode`, `kind: "choice"`, choix `disable` /
  `classic` / `ascended10` / `ascended` = le type `ReforgeMode`, défaut `classic`, « Default reforge mode ») et
  `rerollPotential` (clé `gs.solver.rerollPotential`, `kind: "bool"`, défaut `false`, « Transistone potential by
  default »), `appliesNextSolve: false` tous deux (ils ne jouent qu'à l'ouverture d'un héros sans filtres gardés) ;
  l'aide dit que le choix fait pour un héros reste avec ses filtres et que changer le défaut ne touche ni les héros qui
  ont déjà des filtres ni le héros ouvert. `SOLVER_PANE_SETTINGS` = workers, topN, topK, `reforgeMode`,
  `rerollPotential` : le Reset du panneau les remet à +10R6 / off. `lib/storage/keys.ts` : libellé « Solver settings »
  pour les deux, ils entrent dans la sauvegarde par `settingKeys()`.
- ✅ **Une seule liste des modes, une seule migration.** `screens/builder/reforge.ts` → `lib/solver/reforge.ts`
  (`git mv` ; imports suivis dans `BuilderToolbar.tsx`, `BuilderScreen.tsx`, `BottomGearBand.tsx`,
  `useSolverSession.ts` — `savedBuilds.ts` ne l'importait pas). Il exporte `legacyReforgeMode(o)` (`reforgeMode`, sinon
  `useReforged ? "classic" : "disable"`), utilisée par `migrateReforge` et par le chargeur de
  `lib/storage/filterPresets.ts`, dont la copie disparaît.
- ✅ **Settings › Solver.** `design/settings/SolverPane.tsx` : sous le bloc Per-worker depth, bandeau « Hero defaults »
  (note « for a hero's first solve »), Default reforge mode en quatre `SegButton` Off / +10R6 / +10R9 / +15R9
  (`REFORGE_MODES`, `hint` en `title` — `SegButton` gagne une prop `title` optionnelle dans `SettingsControls.tsx`) et
  Transistone potential by default en `Switch`, chacun avec l'aide du registre. `SolverSettings` gagne `reforgeMode` /
  `setReforgeMode` et `rerollPotential` / `setRerollPotential` (`settersOf` suit) ; `App.tsx` les possède par
  `useSetting` et les passe dans `solver={{…}}` et au Builder ; en-têtes de `SolverPane.tsx` et `SettingsModal.tsx`
  mis à jour.
- ✅ **Surcharge par héros.** `lib/solver/builderFilters.ts` : `filterDefaults(reforgeMode, rerollPotential)` =
  `INITIAL_FILTERS` avec ces deux options remplacées ; `INITIAL_FILTERS` reste exporté avec `classic` / `false` ;
  l'action `resetAll` prend les défauts en charge utile (`{ type: "resetAll"; to: SolverFilters }`). `BuilderScreen`
  reçoit `defaultReforgeMode` / `defaultRerollPotential` (défauts du registre si absents) ; `startFiltersFor` passe
  `filterDefaults(…)` à `filtersForHero`, qui les sert à un héros sans filtres gardés (un héros qui en a garde les
  siens). Les défauts sont lus par une ref synchronisée dans le `useLayoutEffect` existant, donc seulement au changement
  de héros : le héros ouvert ne bouge pas quand on change le réglage. `BuilderToolbar.tsx` : le libellé « Reforge » porte
  le `title` « Default for a hero's first solve: <mode> — Settings › Solver », le toggle Transistone finit son
  infobulle par la même phrase (on / off), et « reset filters » revient à ces défauts.
- ✅ **Textes et manuel.** `wiki/Using-the-App.md` (puces **Reforge** et **Transistone potential** de l'Optimizer : le
  défaut du premier solve d'un héros se règle dans Settings › Solver, +10R6 / off à l'installation ; puce **Solver** de
  Settings : les deux réglages « Hero defaults », le Reset qui remet les cinq), `wiki/Solver.md` / `docs/solver.md`
  (blocs Reforge et Transistone : réglables dans Settings › Solver, clés, défauts à l'installation),
  `wiki/Engine-Reference.md` / `docs/reference.md` (arbre : `lib/solver/reforge.ts`, `filterDefaults` ; table des
  tests : `reforgeDefaults.test.ts`, Reset à cinq réglages). `docs/architecture.md` / `wiki/Architecture.md` ne citaient
  pas `reforge.ts` ; `docs/todo.md` n'avait aucun item sur ce point, inchangé.
- ✅ **Tests.** `apps/renderer/test/reforgeDefaults.test.ts` (nouveau, 9 tests) : clés `gs.solver.reforgeMode` /
  `gs.solver.rerollPotential`, défauts `classic` / `false`, choix = `REFORGE_MODES` ; `clampSetting("reforgeMode",
  "nope")` → `classic`, `parseSetting("reforgeMode", '"ascended"')` → `ascended` ; `resetSettings(SOLVER_PANE_SETTINGS,
  …)` rend cinq valeurs dont `classic` / `false` ; `legacyReforgeMode` (`{ useReforged: true }` → `classic`, `{}` →
  `disable`, `{ reforgeMode: "ascended10", useReforged: true }` → `ascended10`) ; `filterDefaults` ne change que les
  deux options ; `filtersForHero` sans filtres gardés rend les défauts passés (`ascended`, Transistone on, avec ou sans
  priorité de repli), avec filtres gardés ceux du héros ; `resetAll` rend les défauts donnés ; rendu statique de
  `SolverPane` : « Hero defaults », Off / +10R6 / +10R9 / +15R9, « Transistone potential by default ». Ajustés sans
  changer ce qu'ils affirment : `settings.test.ts` et `settingsPanes.test.ts` (Reset à cinq réglages),
  `builderFilters.test.ts` (`resetAll` avec `to: INITIAL_FILTERS`), `transfer.test.ts` (les deux clés dans la fixture
  de toutes les clés sauvegardées). `filterPresets.test.ts`, `heroFilters.test.ts`, `reforgeProjection.test.ts`,
  `keys.test.ts` verts. `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  1089 passed (1089)`
  (renderer ; core 169, desktop 238) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Sevih.** Sur la build : Settings › Solver montre « Hero defaults » sous Per-worker depth (largeur des quatre
  boutons à regarder) ; passer le défaut à +15R9 et Transistone on, puis ouvrir un héros jamais réglé (il s'ouvre ainsi)
  et un héros déjà réglé (il garde le sien) ; le héros ouvert ne change pas ; « reset filters » revient aux défauts ;
  Reset solver settings remet +10R6 / off ; infobulles du libellé Reforge et du toggle Transistone. Laissé hors lot :
  `migrateSavedBuild` (`lib/storage/savedBuilds.ts`) garde `useReforged` en place jusqu'au Restore (section 3.13 :
  migrer dès le chargement), « Maxed only » reste par héros sans défaut global ; restent D11, D12, D14, U14.

### 🧭 Home dissous dans Gear (Overview / Pieces / Scrap), atterrissage Heroes, état vide de première installation sur Heroes et Gear (U13, G102) (2026-11-01)
- ✅ **Pourquoi.** Treizième lot de la refonte (U13 de `docs/ux-audit-2026-11-01.md`, bloc GEAR et ligne « HEROES
  (atterrissage) » de la section 5.b, tableau « 1. Home » de la section 1.1, parcours 2.a, ligne « Onglet ouvert » de la
  table 5.d ; arbitrages D1 « Home dissoute dans Gear › Overview et l'en-tête » et D10 « vues Class / All sets /
  Talisman gardées dans Gear › Overview ») : Home redisait ce que l'en-tête (pastille de capture et son bouton),
  Settings (Sync game data, Setup, mises à jour) et l'Optimizer (builds sauvegardés, filter sets) portent déjà depuis
  U8 et U12, et sa lecture du compte relevait de Gear. Table Home → nouveau lieu : carte Account snapshot → une ligne
  « Snapshot » discrète en tête de **Gear › Overview** (« N heroes · N pieces · captured 3h ago (14:32) », `relTime`
  existant sur `capStatus.userItemMtime`, compteurs de `computeStats` ; la répartition par étoiles et la pastille
  Live / Idle disparaissent, la pastille vit dans l'en-tête) ; carte **Gear quality distribution**, carte **Roster**
  (avec Export) et carte **Gear breakdown** (Overview / Class / All sets / Talisman, tuiles Ascended / Singularity /
  Locked) → **Gear › Overview**, inchangées, leurs clics ouvrent **Gear › Pieces** filtré ; carte Library (compteurs de
  builds et de filter sets, « Open Optimizer → ») → retirée (Library de l'Optimizer) ; carte System health → retirée
  (`SystemHealthCard.tsx` supprimé : pastille et bouton dans l'en-tête, Sync game data dans Settings › Data & updates,
  Setup par le bouton Settings) ; état vide « No account captured yet » → **Heroes** et **Gear**.
- ✅ **Onglets.** `design/Shell.tsx` : `Tab` = `"Heroes" | "Optimizer" | "Presets" | "Worklist" | "Gear"`, `TABS` dans
  cet ordre, `TabCounts` sans `Home` ; `parseTab` : `"Home"` ajouté à `LEGACY_TABS` (→ `"Heroes"`), toute valeur
  inconnue → `"Heroes"`. `App.tsx` : `usePersistedState<Tab>("gs.tab", "Heroes", TAB_CODEC)` — une installation neuve
  atterrit sur Heroes, une installation qui avait laissé `gs.tab` sur `"Home"` rouvre Heroes ; le commentaire de
  `gs.tab` dans `lib/storage/keys.ts` le dit. Badges inchangés (Gear = nombre de pièces, Heroes = héros équipés).
- ✅ **Gear en trois vues.** Nouveau `screens/gear/GearScreen.tsx` : barre de sous-onglets **Overview · Pieces ·
  Scrap** (style de `SubTabBar`, sans compteurs) au-dessus de la vue, état de session `gs.gear.view` (`jsonOneOf`,
  défaut `"overview"`) ; prend toutes les props de l'ex-`InventoryScreen` plus `capStatus`, `onDrill`, `steam`,
  `onOpenSetup`. Une demande de drill (clic d'Overview, « show piece » de la Worklist ; `InventoryDrill` inchangé) passe
  la vue à `"pieces"` pendant le rendu (pas d'image d'Overview pour rien), puis Pieces la consomme comme avant. Overview
  défile dans son propre conteneur, Pieces et Scrap gardent leur mise en page à hauteur fixe. `App.tsx` charge
  `GearScreen` en paresseux à la place d'`InventoryScreen`, ne garde plus de branche Home ni d'import `HomeScreen` ;
  `invDrill` / `showPiece` servent `GearScreen` (`onDrill={setInvDrill}`) ; les commentaires qui citaient Home sont
  réécrits.
- ✅ **Pieces et Scrap.** `screens/inventory/InventoryScreen.tsx` exporte toujours `InventoryScreen` et
  `InventoryDrill` et gagne `mode: "pieces" | "scrap"` (défaut `"pieces"`, comportement de Pieces inchangé). En Scrap :
  filtres sous `gs.gear.scrap.filters` (même `FILTER_CODEC`), initialisés à `scrapDefaultFilters()` (nouvelle aide
  exportée, = `SCRAP_CANDIDATES.filters()`) quand la clé est vide ; lien « Scrap candidates » (petit texte, à droite de
  la barre des slots, infobulle = le `title` du préréglage) qui les remet via `applyFilters` ; carte Scrap value
  toujours rendue quand `scrapReady` (sélection sinon vue, `scrapScope` inchangé) ; mode sélection sous
  `gs.gear.scrap.selectMode`, actif par défaut (neutralisé sans champs scrap : pas de carte pour laquelle choisir).
  Les deux paires de hooks (filtres, mode sélection) sont appelées à chaque rendu et le `mode` choisit la paire, donc
  passer de Pieces à Scrap n'exige pas de remontage. Sous-onglet, tri, pièce affichée et sélection (`gs.inv.tab`,
  `.sort`, `.dir`, `.selected`, `.selection`) restent partagés. Tables sans champs scrap : « The loaded game tables
  carry no scrap prices — sync game data in Settings › Data & updates. » au-dessus de la grille, pas de carte. Rien de
  Scrap n'agit sur le jeu. `InventoryEmpty` supprimé (GearScreen montre `FirstCapture` sans inventaire ; un inventaire
  à zéro pièce rend la grille vide).
- ✅ **Overview.** `screens/home/HomeScreen.tsx` → `screens/gear/OverviewView.tsx` (`git mv`, composant
  `OverviewView`, props `inventory` (non nul), `game`, `capStatus`, `onDrill` ; `onOpenBuilder`, `onSyncData`, `busy`,
  `onOpenSetup`, `steam` retirées), contenu : ligne Snapshot, Gear quality distribution, Roster, Gear breakdown (vue
  sous `gs.gear.breakdownView`, ex-`gs.home.gearView`, même codec). `screens/home/` → `screens/gear/overview/`
  (`git mv`) : `HomePrimitives.tsx` → `OverviewPrimitives.tsx` (`ActBtn`, devenu sans usage, retiré),
  `HomeIcons.tsx` → `OverviewIcons.tsx` (`IC_SNAPSHOT`, `IC_HEALTH`, `IC_LIBRARY`, `IC_UPDATE` retirés),
  `ClassEffectRow.tsx`, `OopartsTable.tsx`, `ExportRosterButton.tsx`. `lib/homeStats.ts` → `lib/gear/overviewStats.ts`
  (`computeStats` inchangé, type `HomeStats` → `OverviewStats`, en-tête réécrit ; `PresetsScreen` y lit `CLASSES`).
- ✅ **Première installation.** `screens/home/EmptyDashboard.tsx` → `screens/FirstCapture.tsx` (`git mv`, composant
  `FirstCapture`, props `steam` et `onOpenSetup`, mêmes textes et même lien « Step by step in Settings › Setup » ; « this
  home fills in on its own » → « Heroes and Gear fill in on their own » ; le conteneur centré de l'ex-Home est repris
  dans le composant). `BuildsScreen.tsx` le rend à la place de son `Empty` « No capture yet » (supprimé) quand
  `inventory` est `null` (nouvelles props `steam`, `onOpenSetup`, App passe `() => openSettings("setup")`) ;
  `GearScreen` aussi, quelle que soit la vue. Presets et Worklist gardent leur état vide.
- ✅ **UpdateCard.** `screens/home/UpdateCard.tsx` → `design/settings/UpdateCard.tsx` (`git mv`) ; l'icône `IC_UPDATE`
  et `Num` (un `span` mono) recopiés dans le fichier, `design/` n'importe plus rien de `screens/` ; `DataPane.tsx` suit.
- ✅ **Clés.** `lib/storage/keys.ts` : `gs.home.gearView` → `gs.gear.breakdownView` (« Gear breakdown view »,
  `screens/gear/OverviewView.tsx`), plus `gs.gear.view` (« Gear view », `GearScreen.tsx`), `gs.gear.scrap.filters`
  (« Scrap filters ») et `gs.gear.scrap.selectMode` (« Scrap select mode », tous deux `InventoryScreen.tsx`), toutes de
  session, jamais sauvegardées. Commentaires citant Home réécrits dans `steam.ts`, `lib/dataSync.ts`,
  `lib/presets/presetHolds.ts`, `lib/quality.ts`, `SettingsModal.tsx`. `grep -rnw Home apps/renderer/src` ne rend plus
  que des commentaires datés (« until 2026-11-01 ») et l'entrée `"Home"` de `LEGACY_TABS` ; `grep -rn "screens/home"
  apps/renderer` vide.
- ✅ **Manuel et docs.** `wiki/Using-the-App.md` : section « Home — dashboard » retirée, intro à cinq onglets (l'app
  s'ouvre sur Heroes ; au premier lancement sans capture, Heroes et Gear montrent les étapes), « Gear — browse your
  pieces » en trois sous-sections Overview (l'ex-section Home moins Library et System health, plus la ligne Snapshot,
  Roster / Export et les clics vers Pieces), Pieces (texte actuel), Scrap (filtre Scrap candidates par défaut et son
  lien, sélection active, carte toujours là, phrase sans prix, estimation seulement). `wiki/Getting-Started.md` (après
  Re-check et Close : Heroes, puis Gear, se remplissent), `wiki/Home.md` (cinq onglets), `README.md` (statut : Gear
  Overview / Pieces / Scrap), `wiki/Architecture.md` / `docs/architecture.md` (écrans, `screens/gear/`,
  `FirstCapture.tsx`, `lib/gear/overviewStats.ts`), `wiki/Engine-Reference.md` / `docs/reference.md` (arbre
  `screens/` ; table des tests : `gearScreen` et `overviewSets` ajoutés, `tabs`, `headerU8` à 8 tests,
  `settingsPanes`, `sessionViewState` à 7 tests), `wiki/Solver.md` / `docs/solver.md` (chemin de `CLASSES`),
  `docs/data-schema.md` (titre de l'export hero-tracker : Gear › Overview → Roster → Export), `docs/todo.md`
  (l'encadré « À NE PAS toucher » vise Gear › Pieces et › Scrap ; aucun item ne citait Home). `wiki/FAQ.md` ne citait
  pas Home. Laissés car datés ou historiques : `docs/roadmap.md` / `wiki/Roadmap.md`, `docs/STATUS.md`,
  `docs/release-notes.md`, `docs/design/home-dashboard-brief.md`, les audits ; la réécriture de fond reste U14.
- ✅ **Tests.** `apps/renderer/test/gearScreen.test.ts` (nouveau, 6 tests, rendu statique, `gs.gear.view` stubé) : sans
  inventaire « No account captured yet » quelle que soit la vue ; sur `overview` (et sans clé) la barre porte Overview,
  Pieces, Scrap dans l'ordre, « Gear quality distribution », Roster, Gear breakdown, « 2 pieces », ni « Account
  snapshot », ni « Library », ni « System health », ni « Sync game data » ; sur `pieces` All, Gear, Special Gear ; sur
  `scrap` le lien « Scrap candidates » et la phrase des tables sans prix (`game` nul) ; `scrapDefaultFilters()` égale
  à `SCRAP_CANDIDATES.filters()` ; `BuildsScreen` sans inventaire contient « No account captured yet ». Ajustés sans
  changer ce qu'ils affirment : `tabs.test.ts` (cinq libellés, `parseTab("Home")` et `parseTab("nope")` → Heroes,
  ni « Home » ni ancien nom dans `GsHeader`), `headerU8.test.ts` (`FirstCapture` à la place d'`EmptyDashboard`, le
  bloc `SystemHealthCard` retiré avec le composant, `captureBadge` intact), `settingsPanes.test.ts` (`OverviewView`
  sans « Up to date »), `sessionViewState.test.ts` (sources `gear/GearScreen.tsx`, `gear/OverviewView.tsx` et les deux
  clés Scrap d'`InventoryScreen`), `overviewSets.test.ts` (ex-`homeSets`, import et libellés), `inventoryScreen.test.ts`
  (libellés du drill). `keys.test.ts` vert. `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests
  1080 passed (1080)` (renderer ; core 169, desktop 238) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`,
  comme avant.
- ⏳ **Sevih.** Sur la build : une installation qui avait laissé Home rouvre Heroes ; Gear s'ouvre sur Overview, la
  ligne Snapshot et les trois cartes s'affichent, un clic sur un palier, un slot ou un set bascule sur Pieces filtré ;
  « show piece » de la Worklist ouvre Pieces sur la pièce ; Scrap part des filtres Scrap candidates, sélection active,
  carte Scrap value visible sans filtre, le lien remet les filtres après un changement ; Pieces garde ses propres
  filtres en revenant ; Settings › Data & updates montre toujours la carte de mise à jour ; un premier lancement sans
  capture montre les étapes sur Heroes et Gear (mise en page de `FirstCapture` dans ces deux écrans à regarder).
  Restent : la refonte de la liste de Heroes (5.b), la recherche de Pieces hors du modal, D5 / D11 / D12 / D14, U14.

### ⚙️ Settings en six panneaux : Setup, Data & updates, Solver, Display, Backup, Advanced ; mises à jour dans Settings, seuil de perte sur Presets (U12, G101) (2026-11-01)
- ✅ **Pourquoi.** Douzième lot de la refonte (U12 de `docs/ux-audit-2026-11-01.md`, bloc SETTINGS de la section 5.b,
  section 3.7, lignes « heatmap, compact cards, lignes de résultats » et « Seuil de perte de Presets » de la table 5.d,
  arbitrage D9 « Debug et Logs fusionnés en Advanced ») : le panneau Solver mêlait des réglages lus au prochain solve et
  des réglages d'affichage, le seuil de l'écran Presets y vivait sous « Solver tuning », la carte de mise à jour était
  sur Home, la hauteur du tableau de résultats n'était réglable que par sa poignée, Debug et Logs faisaient deux
  panneaux. Table ancien → nouveau : Setup → **Setup** ; Data → **Data & updates** (plus la carte de mise à jour, moins
  « Reset onboarding prompt ») ; Solver → **Solver** (Worker threads, Result count, Per-worker depth) et **Display**
  (Results heatmap, Compact result cards, plus Result rows) ; Backup → **Backup** ; Debug + Logs → **Advanced** (plus
  « Reset onboarding prompt »). Preset loss warning → l'en-tête de l'écran **Presets**. Aucune clé `gs.*` renommée.
- ✅ **Registre et migration.** `lib/settings.ts` : `SETTINGS_PANES = ["setup", "data", "solver", "display", "backup",
  "advanced"]` ; la forme `choice` de `SettingSpec` gagne `legacy?: Readonly<Record<string, T>>`, consulté par
  `parseSetting` et `clampSetting` (`choiceOf`) avant le défaut ; `settingsPane.legacy = { debug: "advanced", logs:
  "advanced" }` : une installation qui avait laissé Settings sur Debug ou Logs le rouvre sur Advanced, sur Data elle
  rouvre sur Data & updates (même valeur `data`), une valeur inconnue sur Setup. Nouveau réglage `resultRows`
  (`gs.builder.resultRows`, nombre, défaut 12, 5–15 au pas de 1, libellé « Result rows ») ;
  `SOLVER_PANE_SETTINGS = ["workerCount", "topN", "topK"]`, `DISPLAY_PANE_SETTINGS = ["heatmap", "compactCards",
  "resultRows"]` ; l'aide de `presetLossWarn` commence par « Presets: », `appliesNextSolve` reste `false`. En-tête du
  module : Settings › Solver, › Display et › Advanced, plus le seuil de Presets et le dernier panneau.
- ✅ **Modal.** `design/settings/SettingsModal.tsx` : rail Setup, Data & updates, Solver, Display (`IconMonitor`, un
  écran), Backup, Advanced (`IconCode`), sous-titre « Setup, data & updates, solver, display, backup & advanced »,
  commentaire d'en-tête réécrit, `FOOTER_NOTE` par panneau (Data & updates : « App updates come from GitHub releases;
  game tables from outerpedia. », Solver : « Changes are saved and apply on the next solve. », vrai désormais, Display :
  « Applied at once. », Advanced : « Developer toggles and the app journal (kept for this session only). »). Nouvelles
  props `display: DisplaySettings`, `update`, `onCheckUpdate`, `onInstallUpdate`. La logique d'ouverture ne change pas
  (Setup avant la fin de l'onboarding, sinon le dernier panneau, `openOn` prioritaire).
- ✅ **Data & updates.** `DataPane.tsx` : bandeau « App version » et `UpdateCard` (importé de `screens/home/` tel quel,
  le fichier bouge avec U13), puis bandeau « Game data », la ligne « Game data version », « Sync game data », « Wipe
  captured data ». `App.tsx` : le badge de mise à jour de l'en-tête ouvre Settings sur ce panneau (`onOpenUpdate={() =>
  openSettings("data")}`), son `title` dit « Open Settings › Data & updates » (`design/Shell.tsx`) ; `HomeScreen` ne
  rend plus `UpdateCard` (ni tableau de bord, ni état vide) et perd `update` / `onCheckUpdate` / `onInstallUpdate`.
  Commentaires du circuit mis à jour : `lib/update.ts`, `hooks/useAppUpdate.ts`, `UpdateCard.tsx`, `HomeScreen.tsx`,
  et côté desktop `updater.ts` et `api-handler.ts`.
- ✅ **Solver et Display.** `SolverPane.tsx` ne garde que Worker threads, Result count et, sous « Show advanced »,
  Per-worker depth, sous le bandeau « Solver tuning · applies next solve » ; `SolverSettings` perd `heatmap`,
  `compactCards`, `presetLossWarn` et leurs setters, son Reset ne remet que ces trois-là. Nouveau `DisplayPane.tsx` :
  Results heatmap, Compact result cards, Result rows (stepper borné par `clampSetting`), `DisplaySettings` (valeurs et
  setters), `resetDisplaySettings` et le lien « Reset display settings to defaults » (`resetSettings`). `Setter`,
  `stepBy` et `HelpText`, communs aux deux panneaux et à Presets, passent de `SolverPane.tsx` à `SettingsControls.tsx`.
  `App.tsx` possède `resultRows` par `useSetting("resultRows")` et le passe à `BuilderScreen` (`resultRows`,
  `onResultRowsChange`), qui perd son `usePersistedState("gs.builder.resultRows", 12)` ; la poignée du tableau appelle
  le setter, valeur tenue par `clampSetting`. `lib/storage/keys.ts` retire sa ligne à la main : `settingKeys()` la
  génère, libellé « Result rows », `normalize` par le registre (même borne 5–15 qu'avant). Libellés de la liste de
  sauvegarde qui citaient un panneau : heatmap et compact cards passent de « Solver settings » à « Display settings »,
  le seuil à « Preset loss warning », les deux interrupteurs de « Debug toggles » à « Developer toggles ».
- ✅ **Presets.** `screens/presets/PresetsScreen.tsx` : dans la phrase de l'en-tête, « …a line turns orange past a
  {lossWarnPct} % loss » porte un `Stepper` (non `wide`) à la place du nombre, `title` = l'aide du registre + « Range
  5–50 %. », pas de ± tenu par `clampSetting("presetLossWarn", …)` (`stepBy`) ; nouvelle prop `onLossWarnChange` (App
  passe `setPresetLossWarn`). Le réglage reste sous `gs.solver.presetLossWarn` et ne figure plus dans aucun panneau.
- ✅ **Advanced.** Nouveau `AdvancedPane.tsx` (`DebugPane.tsx` supprimé) : bandeau « Developer », les deux
  interrupteurs (textes du registre, même `ToggleAction`), « Reset onboarding prompt » (remet le drapeau et ferme le
  modal, comme avant), puis `LogsPane` rendu tel quel (« Logs (N lines) », Copy, Clear). Le toast d'échec de
  l'installation du plugin dit « see Settings › Advanced ».
- ✅ **Textes qui citent un panneau.** « Settings › Solver › Compact result cards » → « Settings › Display › … »
  (`design/GearCard.tsx`, `screens/builder/BottomGearBand.tsx`), « Settings › Debug › Solver fan-out logging » →
  « Settings › Advanced › … » (`screens/builder/FilterFooter.tsx`), « Settings › Data » → « Settings › Data & updates »
  (`lib/dataVersion.ts`, `lib/update.ts`, `UpdateCard.tsx`, `SteamSetupPane.tsx`), plus les commentaires « Settings →
  Data / Debug / Logs » (`data.ts`, `lib/dataSync.ts`, `lib/log.ts`, `lib/log/appLog.ts`, `BuildsScreen.tsx`,
  `ResultsTable.tsx`, `App.tsx`, desktop `main.ts`, `repo-source.ts`, `api-handler.ts`). Les « Settings → Solver » qui
  parlent des workers, de topN ou de topK restent justes. Le libellé « Optimizer layout » reste à `gs.builder.cols`.
- ✅ **Manuel et docs.** `wiki/Using-the-App.md` : section « Settings (the Settings button) » réécrite pour les six
  panneaux dans l'ordre (contenu de chacun, centre de mise à jour dans Data & updates, seuil de perte sur Presets),
  « Home — dashboard » sans carte de mise à jour, la section Presets dit où se règle le seuil, « Keeping things up to
  date » et l'en-tête renvoient à Settings › Data & updates, « Settings → Debug » → « Settings › Advanced ».
  `wiki/FAQ.md`, `wiki/Getting-Started.md`, `README.md`, `wiki/Capture-Pipeline.md`, `wiki/Architecture.md` /
  `docs/architecture.md` (Home sans centre de mise à jour, les six panneaux, la carte « manual »), `wiki/Data-Schema.md`
  / `docs/data-schema.md`, `wiki/Solver.md` / `docs/solver.md` (compact cards sous Display, seuil réglé sur Presets),
  `wiki/Engine-Reference.md` / `docs/reference.md` (prose du toggle statLocks, ligne `appLog.ts` de l'arbre français, table des tests : `settings.test.ts`
  à 19 tests, ligne de `settingsPanes.test.ts`, `title` du badge dans celle de `headerU8.test.ts`). Laissés car datés :
  `docs/roadmap.md` / `wiki/Roadmap.md`, `docs/STATUS.md`, `docs/release-notes.md`, les audits. `docs/todo.md` : aucun
  item ne s'y rapportait.
- ✅ **Tests.** `apps/renderer/test/settingsPanes.test.ts` (nouveau, 9 tests) : `parseSetting("settingsPane", …)`
  (« debug » et « logs » → « advanced », « data » → « data », « nope » → « setup ») ; rendu statique de `SettingsModal`
  (onboarding fait, `gs.settings.pane` stubé) : le rail porte Setup, Data & updates, Solver, Display, Backup, Advanced
  dans l'ordre ; sur `solver` (contenu hors rail) Worker threads et Result count, ni Results heatmap, ni Compact result
  cards, ni Preset loss warning, ni « >Display< » ; sur `display` les trois réglages ; sur `advanced` les deux
  interrupteurs, « Reset onboarding prompt », « Logs (0 lines) » ; sur `data` « Game data version » et « Up to date »
  (statut `uptodate`) ; `resetSolverSettings` et `resetDisplaySettings` appellent chacun leurs trois setters ; Home
  rendu sans « Up to date » ni « Checking for updates… ». Ajustés sans changer ce qu'ils affirment :
  `settings.test.ts` (Solver sans Display, Display dans son panneau ; Reset à trois réglages ; `resultRows` dans les
  défauts et les bornes ; un panneau rangé « debug » rouvre Advanced), `transfer.test.ts` (deux réglages Solver pour le
  libellé groupé ; 40 → 15 sur `gs.builder.resultRows` toujours vrai), `headerU8.test.ts` (le `title` du badge),
  `presetCardOpen.test.ts` (la nouvelle prop). `keys.test.ts` et `logsPane.test.ts` inchangés et verts.
  `grep -rnE "Settings (›|→) (Debug|Logs)" apps/renderer/src wiki README.md docs/solver.md docs/architecture.md
  docs/reference.md` vide. `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  1074 passed
  (1074)` (renderer ; core 169, desktop 238) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Sevih.** Sur la build : Settings rouvre Advanced si on l'avait laissé sur Debug ou Logs ; le badge « vX ready »
  de l'en-tête ouvre Data & updates (carte de mise à jour, Install new version) ; Home n'a plus de carte de mise à
  jour ; Display : Result rows et la poignée du tableau de l'Optimizer se suivent ; le stepper du seuil dans l'en-tête
  de Presets (5 à 50 %) colore les lignes aussitôt ; « Data & updates » tient dans le rail. Restent : le mode de
  reforge par défaut (D5), le menu Electron (D14), la dissolution de Home et le déplacement de `UpdateCard.tsx` (U13).

### 🏷️ Onglets renommés : Heroes, Optimizer, Gear, dans l'ordre cible ; `gs.tab` migré (U11, G100) (2026-11-01)
- ✅ **Pourquoi.** Onzième lot de la refonte (U11 de `docs/ux-audit-2026-11-01.md`, arbitrage D6, variante A de la
  section 5.a, glossaire 5.c) : « Builds » désignait l'onglet des héros alors que le glossaire réserve « build » au
  résultat du solveur, « Builder » et « Inventory » ne disaient pas la tâche. Table : Builds → **Heroes**, Builder →
  **Optimizer**, Inventory → **Gear** ; `gs.tab` se migre à la lecture, dans `parseTab` (`design/Shell.tsx`), codec de
  `usePersistedState("gs.tab", …)` dans `App.tsx`.
- ✅ **Onglets.** `design/Shell.tsx` : `Tab` = `"Home" | "Heroes" | "Optimizer" | "Presets" | "Worklist" | "Gear"`,
  `TABS` dans cet ordre (Home reste premier jusqu'à U13, le reste est l'ordre de la variante A), `TabCounts` suit sans
  changer de sens (Heroes = héros équipés, Gear = pièces, Worklist = changements restants). Les valeurs du type restent
  les libellés affichés et la valeur rangée dans `gs.tab`.
- ✅ **Migration de `gs.tab`.** `parseTab(raw: unknown): Tab` : `"Builds"` → `"Heroes"`, `"Builder"` → `"Optimizer"`,
  `"Inventory"` → `"Gear"` (une `Map`, donc `"toString"` ne tombe pas sur le prototype), une valeur du nouveau type
  inchangée, tout le reste → `"Home"`. `App.tsx` le passe en `deserialize` (`TAB_CODEC`) : une installation mise à jour
  rouvre l'onglet qu'elle avait laissé, sous son nouveau nom. `lib/storage/keys.ts` garde la clé et son libellé « Open
  tab », qui ne citait pas d'onglet.
- ✅ **Textes de l'interface.** Chaque occurrence de `grep -rnwE "Builder|Inventory|Builds" apps/renderer/src` jugée :
  aides et liens « open the Optimizer on … » (`design/GearCard.tsx`, `screens/WorklistScreen.tsx`), « in Gear » /
  « Show … in Gear » de la Worklist, « Open Optimizer → » et les drills « … in Gear » de Home, la portée « ≤ Lower »
  (« ranked … in Heroes », `screens/builder/OptionsPanel.tsx`), l'aide du rang de `screens/BuildsScreen.tsx`, les
  cinq textes de Presets qui citaient la priorité « du Builder », l'aide de « Compact result cards » et le libellé
  « Stat lock & drift tooling (Heroes) » (`lib/settings.ts`), les libellés de la liste de sauvegarde
  (`lib/storage/keys.ts` : « Gear filter sets », « Optimizer layout », « Gear filters / tab / sort… », « Heroes
  filters »). Laissés : « Builds returned to the table » (`screens/builder/FilterFooter.tsx`, des résultats du solveur,
  glossaire 5.c), « Solver », « Optimize → », et tout identifiant, nom de fichier, de composant, de type (`Inventory` du
  core), clé `gs.*` ou commentaire. Restent 330 occurrences, toutes de ces sortes (plus les trois anciennes valeurs de
  `LEGACY_TABS`). Aucun fichier renommé.
- ✅ **Manuel et docs.** Noms seulement (la réécriture est U14) : `wiki/Using-the-App.md` (liste des six onglets dans
  le nouvel ordre, titres « Gear — browse your pieces », « Heroes — your roster », « Optimizer — optimize a hero », et
  la prose), les ancres de `wiki/Getting-Started.md` qui y mènent, `wiki/Home.md`, `wiki/FAQ.md` (« Using the
  Optimizer »), `README.md`, `wiki/Solver.md` / `docs/solver.md` (dont « un onglet entre Optimizer et Worklist » pour
  Presets, l'ancien « entre Builds et Builder » devenu faux), `wiki/Architecture.md` / `docs/architecture.md`,
  `wiki/Engine-Reference.md` / `docs/reference.md` (prose, arbre, table des tests avec la ligne de `tabs.test.ts`),
  `wiki/Data-Schema.md` / `docs/data-schema.md`, et `docs/todo.md` (trois items qui nommaient Builds / Builder, et
  l'encadré « À NE PAS toucher (Gear) »). Laissés tels quels car datés : `docs/roadmap.md` / `wiki/Roadmap.md`
  (jalons livrés), `docs/STATUS.md`, `docs/release-notes.md`, les briefs de `docs/design/`, les audits.
- ✅ **Tests.** `apps/renderer/test/tabs.test.ts` (nouveau, 5 tests) : `parseTab` (les trois anciennes valeurs → les
  nouvelles, chaque valeur nouvelle inchangée, `null` / `"Debug"` / `42` / `"toString"` → `"Home"`) ; rendu statique de
  `GsHeader` : les six libellés dans l'ordre Home, Heroes, Optimizer, Presets, Worklist, Gear, et aucun de « Builds »,
  « Builder », « Inventory » dans son HTML. Ajustés sans changer ce qu'ils affirment : `headerU8.test.ts` (les clés de
  `TabCounts`), `worklist.test.ts` (« in Gear »), `transfer.test.ts` (la valeur de `gs.tab` qui ne part pas). `npm run
  typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  1064 passed (1064)` (renderer ; core 169, desktop
  238) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Sevih.** Sur la build : après la mise à jour, l'app rouvre l'onglet laissé sous son nouveau nom (Builder →
  Optimizer, par exemple) ; ordre des onglets Home, Heroes, Optimizer, Presets, Worklist, Gear ; Settings › Backup
  liste « Gear filter sets », « Optimizer layout ». Le menu Electron (D14), les sous-onglets de Gear et la dissolution
  de Home (U13) restent à faire.

### 🃏 Une seule carte de pièce : `GearCard` pour Inventory, les infobulles Builds / Presets et les résultats du Builder (U10b, G99) (2026-11-01)
- ✅ **Pourquoi.** Dixième lot de la refonte, seconde moitié (U10 (b) de `docs/ux-audit-2026-11-01.md`, section 3.3
  « La carte de pièce »). Deux corps de carte : `design/GearDetail.tsx` (`GearDetailBody` : Inventory, infobulles de
  Builds et de Presets) et `design/ResultGearDetail.tsx` (`ResultGearDetailBody`, `ResultItemDetail` : Builder), ce
  dernier annoncé « byte-for-byte identical » alors qu'ils avaient divergé : sous-stats sur `w-22` contre `w-30`,
  qualité sans titre, sans aide ni barre dans le Builder, titre +15 retiré et dégradé vertical, pas de ligne rareté /
  slot, portrait carré ou rond. `statLong`, `GemPanel`, `QUALITY_TONE`, le texte d'aide de la qualité, le panneau, son
  état vide et son bouton d'exclusion existaient deux fois.
- ✅ **`GearCardBody`.** `apps/renderer/src/design/GearCard.tsx` (nouveau) remplace les deux corps. Props : `piece`,
  `game`, `equippedChar`, `onOptimizeWearer?` (bouton « Optimize ‹héros› → » sur le portrait, portrait seul sans lui
  ou dans une infobulle), `fromPresets?`, `projection?: { addedTicks, transistoneTicks }`, `effects: "card" | "none"`,
  `compact?`, et `inTooltip?` gardé pour les infobulles (pastille « combat » des sets dépliée). Non compact, partout
  le rendu d'Inventory : cadenas « Locked in-game », nom sur une ligne avec « - [Singularity] » et dégradé horizontal,
  icône 80 px + ligne rareté / slot / « ‹Classe› Exclusive » + une seule ligne du porteur (portrait carré 36 px),
  mains, sous-stats, bloc Qualité (titre « Quality » avec `HoverHint`, score / max, « → N reachable », palier,
  barre), « Active Effect at +15 Enhancement ». Une seule ligne de sous-stat (`SubstatRow`) sur `w-30`, la plus large
  des deux : sans projection elle vaut `LV n (base + reforges)`, avec, le split `base + actuel + projeté` (projeté en
  cyan) et la marque violette `T+n`. `effects="card"` met sur la carte le passif d'arme / d'accessoire, les bonus de
  set 2 / 4 pièces et le passif multi-paliers en cartouches titrés, comme Inventory ; `effects="none"` (Builder) les
  laisse à `BuildEffectsPanel`, garde le passif du talisman en lignes simples et l'EE en image + gemmes, comme le
  Builder jusqu'ici. `compact` est le corps compact d'avant, repris tel quel (`CompactBody`). Le Builder non compact
  gagne donc, comme demandé, le titre, l'aide et la barre de qualité, la ligne rareté / slot, le titre +15, le
  dégradé horizontal et le portrait carré dans la ligne de l'icône (au lieu du rond en haut à droite) ; Inventory
  gagne la colonne `w-30` ; rien d'autre ne bouge.
- ✅ **`GearCardPanel`.** Remplace `ResultItemDetail` et le corps d'`ItemDetail` : conteneur (`CardShell`), défilement,
  état vide (`emptyLabel` / `emptyHint`), pied « Never use » (bouton plein, ou icône `CardActions` en compact) et
  « Optimize wearer → » à côté quand `onOptimizeWearer` est passé. `screens/inventory/ItemDetail.tsx` devient une
  enveloppe qui passe ses textes d'aujourd'hui (« No item selected », « Click a tile in the grid… », l'aide
  d'exclusion « Also via right-click on the tile. ») ; le Builder garde les siens (« No weapon in this build »,
  « Solve, then pick a build in the table. », l'aide « the same as a right-click on its tile in the Inventory »,
  défaut de `excludeHint`). `ResultPairDetail`, `ResultPairCell`, `CardShell`, `CardActions` déménagent dans
  `GearCard.tsx` tels quels.
- ✅ **Aides pures.** `apps/renderer/src/design/gearCardText.ts` (nouveau), une seule fois : `statLong`,
  `pickSetLevel`, `QUALITY_TONE`, `QUALITY_HELP`, `compactName`, `compactEffect`, `compactSubTitle`, `compactSubTone`,
  `compactPassiveTitle` (et `visiblePassiveTiers`), `singularityGrade`, `singularityShortLabel`.
  `lib/presets/presetQuality.ts` et `screens/inventory/FilterModal.tsx` importent de là. `GearDetail.tsx` et
  `ResultGearDetail.tsx` supprimés. Appelants : Inventory (`effects="card"`, `onOptimizeWearer`), infobulles de
  `BuildsScreen.tsx` et `PresetsScreen.tsx` (`effects="card"`, `inTooltip`, portrait seul), `BottomGearBand.tsx`
  (`effects="none"`, `projection`, `fromPresets`, compact ou non). Commentaire de `lib/solver/engine.ts` qui citait les
  deux fichiers remis à jour.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (BottomGearBand : la carte d'Inventory, ce qu'elle ne montre pas),
  `wiki/Using-the-App.md` (cartes de la bande du bas), `docs/architecture.md` / `wiki/Architecture.md` (carte de pièce
  partagée), `docs/STATUS.md` (« Gear cards résultat »), `docs/reference.md` / `wiki/Engine-Reference.md` (arbre
  `design/`, ligne de test). Aucun item de `docs/todo.md` ne s'y rapportait.
- ✅ **Tests.** `apps/renderer/test/gearCard.test.ts` (10) : rendu statique de `GearCardBody` — la même pièce non
  projetée (cadenas, Singularity) rendue pour Inventory et pour le Builder donne le même balisage, projection nulle
  comprise ; avec un porteur, seule sa ligne diffère (bouton d'un côté, portrait de l'autre) ; ligne rareté / slot,
  cadenas, dégradé horizontal, titre +15, `w-30` et jamais `w-22` des deux côtés ; bloc Qualité (titre, déclencheur
  d'aide, score, reachable, palier, barre) des deux côtés ; `effects="card"` rend le passif et les bonus de set,
  `effects="none"` ni l'un ni les autres, et l'EE sans ses mains ; projection : `+ 1` cyan et `T+1`, sans elle
  `LV n (base + reforges)` ; `compact` : ce qu'attend `compactCard.test.ts`. `compactCard`, `compactName`,
  `gearDetailSetLevel`, `gearDetailWearer` passent avec leurs imports déplacés (et les props `projection` / `effects`
  de la nouvelle signature), sans changer ce qu'ils affirment. `grep -rn "GearDetailBody\|ResultGearDetailBody\|ResultItemDetail\|design/GearDetail.js\|design/ResultGearDetail.js" apps/renderer/src apps/renderer/test`
  vide. `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  1059 passed (1059)` (renderer ;
  core 169, desktop 238) ; `npm run lint` : `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Sevih.** À l'œil sur la build : Builder non compact (bloc Qualité avec barre, ligne rareté / slot, portrait
  carré, colonne de sous-stats, hauteur des huit cartes à 1616 px), Inventory (colonne `w-30` sur un `LV 6 (4 + 2)`),
  infobulles Builds / Presets inchangées, cartes compactes inchangées. Hors périmètre relevé : le `GearCard` local de
  `BottomGearBand.tsx` porte le nom du nouveau fichier (enveloppe adaptateur → `GearCardPanel`, à renommer à
  l'occasion) ; « No item selected » d'Inventory reste, alors que le glossaire 5.c bannit « item » ; `docs/roadmap.md`
  / `wiki/Roadmap.md` citent encore `GearDetail.tsx` au titre de l'historique ; `GearTileWithHover` (tuiles Builds /
  Presets, verrou) de la section 3.3 reste à faire.

### 🧭 Un seul sélecteur de héros : `HeroPicker` simple / multiple, recherche et ordre des héros partagés (U10a, G98) (2026-11-01)
- ✅ **Pourquoi.** Dixième lot de la refonte, première moitié (U10 (a) de `docs/ux-audit-2026-11-01.md`, section 3.4
  « Les sélecteurs de héros »). Quatre façons de chercher ou choisir un héros : `HeroSelect` (combobox à portraits,
  clavier, Builder et Presets), `ExcludeHeroesPicker` des Options (cases à cocher, sans portrait, Échap seul), la
  recherche du roster de Builds (qui recopiait sa chaîne de recherche) et `heroName.ts`, dont `heroSearchHaystack`
  lisait la fiche de base alors que l'affichage passe par `effectiveCharacter` : un héros fusionné ne se trouvait pas
  sous son nom affiché. Ordre des listes : capture dans Builder et Presets, CP ou rang dans Builds — le même héros
  n'était pas au même endroit selon l'écran.
- ✅ **`HeroPicker`.** `apps/renderer/src/design/HeroPicker.tsx` (nouveau) : `mode="single"` reprend `HeroSelect`
  (champ de recherche, liste à portraits, `value` / `onChange(uid | null)`) ; `mode="multi"` reprend
  `ExcludeHeroesPicker` (bouton + ✕ « Clear all », liste à cases) avec `values: ReadonlySet<string>` / `onToggle(uid)`,
  `label`, `title`, `onClear` et le compteur optionnel `showCount` (« N selected » sur le bouton). Les deux modes
  partagent la recherche, la ligne (`HeroRow` : portrait — le fusionné pour un Core Fusion —, nom affiché ; case à
  cocher devant en multi) et les touches (`usePickerList` : ↓ ouvre, ↑/↓ déplacent, Entrée choisit en single et
  coche en multi sans fermer, Échap ferme) ; le multi gagne donc portraits et clavier. Les id de liste et d'option
  viennent de `useId` (l'ancien `hero-listbox` fixe se répétait sur chaque carte de Presets). `defaultOpen` ouvre au
  montage (rendus statiques). `HeroSelect.tsx` et `ExcludeHeroesPicker` supprimés ; `BuilderToolbar`, `OptionsPanel`
  (« Don't take from… », `showCount`) et les deux sélecteurs de `PresetsScreen` (Reference, Associated) passent par
  `HeroPicker`. Seul écart visuel, demandé : le bouton des Options dit « Don't take from… » puis « N selected » au
  lieu de « Don't take from: N », et ses lignes ont un portrait.
- ✅ **Recherche.** `heroName.ts` déménage en `apps/renderer/src/lib/heroes/heroName.ts` ; `heroSearchHaystack` lit
  `effectiveCharacter(c, game.characters).def` comme l'affichage, plus le surnom de la fiche de base, le nom brut et les
  deux charId (origine et fusion) : un fusionné se cherche sous son nom affiché ET sous son nom de base. Nouveau
  `heroMatches(c, game, query)` (requête rognée, insensible à la casse, vide = tout). `BuildsScreen` l'appelle au lieu
  de recopier `core fusion + nickname + name + charId` ; son champ « Search hero… » reste un champ qui filtre les
  cartes. La recherche de Builds trouve donc en plus le nom affiché complet et le surnom fusionné.
- ✅ **Ordre.** `apps/renderer/src/lib/heroes/heroListOrder.ts` (nouveau) : `heroListOrder(heroes, { rank, cp })` —
  rang croissant (`rankOrder`, sans rang après les rangés), puis CP décroissant (sans CP après), puis ordre d'entrée,
  qui est l'ordre de capture (`inventory.characters`) chez tous les appelants ; tri explicite par index, entrée non
  modifiée. Ce que chaque écran passe : **Builder** (barre d'outils et « Don't take from… », `pickerHeroes` de
  `BuilderScreen`) le rang d'App (`heroPriority`), pas de CP (l'écran n'en a pas pour tout le roster) → rang puis
  capture ; **Presets** idem, `PresetsScreen` reçoit désormais `heroPriority` d'App (prop nouvelle) → rang puis
  capture, pour Reference et Associated ; **Builds** garde ses deux tris affichés par la même fonction : « Rank » =
  `{ rank: heroPriority, cp: bp }`, « CP » = `{ cp: bp }`. Changement voulu à la marge : à CP égal (ou sans CP
  calculé), Builds départageait par nombre de pièces puis étoiles ; c'est maintenant l'ordre de capture.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (« Don't take from… » = `HeroPicker` multi),
  `wiki/Using-the-App.md` (recherche et ordre du roster Builds, puce « Hero » du Builder, « Don't take from… »),
  `docs/reference.md` / `wiki/Engine-Reference.md` (arbre : `lib/heroes/`, `design/HeroPicker.tsx` ; ligne de test).
  Aucun item de `docs/todo.md` ne s'y rapportait.
- ✅ **Tests.** `apps/renderer/test/heroPicker.test.ts` (12) : rendu statique de `HeroPicker` en `single` (nom affiché,
  lignes à portraits, fusionné compris, choisi `aria-selected`) et `multi` (« 1 selected » et ✕ seulement si coché,
  cases cochées, portraits) ; `heroSearchHaystack` / `heroMatches` (fusionné trouvé sous « Radiant » affiché et
  « Mystic » de base, « fusion », requête vide, sans données) ; `heroListOrder` (rang > CP > capture, sans rang
  après, sans CP après, égalités stables, CP seul, entrée intacte). `presetCardOpen.test.ts` passe `heroPriority`.
  Aucun test existant ne couvrait la recherche de Builds : elle passe par `heroMatches`, couvert ici.
  `grep -rn "HeroSelect\|ExcludeHeroesPicker" apps/renderer/src` vide. `npm run typecheck` : `> tsc --noEmit` sans
  erreur ; `npm test` : `Tests  1049 passed (1049)` (renderer ; core 169, desktop 238) ; `npm run lint` :
  `✖ 7 problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Sevih.** À l'œil sur la build : Builder (liste dans l'ordre des rangs, ↑/↓ + Entrée), « Don't take from… »
  (portraits, Entrée coche, compteur), Presets Reference / Associated (même ordre), recherche Builds d'un Core
  Fusion par son surnom fusionné. Hors périmètre relevé : `design/HeroPicker.tsx` importe
  `screens/builder/useClickOutside.ts` (seul import de `design/` vers `screens/`) — le hook pourrait passer dans
  `hooks/` ; carte de pièce unique = U10b.

### 💾 Sauvegarde complète : registre des clés `gs.*`, bundle v2 avec fusion par forme, liste de ce qui part (U9, G97) (2026-11-01)
- ✅ **Pourquoi.** Neuvième lot de la refonte (U9 de `docs/ux-audit-2026-11-01.md`, section 3.9 « Les clés gs.* »,
  ligne 5.d, arbitrage D7 : « La sauvegarde emporte tout sauf la capture ; la liste exportée est affichée »). La
  sauvegarde n'emportait que cinq blocs (builds, filter sets, filtres Inventory, preset heroes, presets locaux) :
  rangs, verrous, notes, pièces « never use », worklist et réglages restaient sur le poste, alors que « Export
  builds & presets » laissait croire que les presets étaient couverts ; `transfer.ts` et `dataHash.ts` listaient
  leurs clés à la main.
- ✅ **Registre.** `apps/renderer/src/lib/storage/keys.ts` (nouveau) : une entrée par clé `gs.*` (41 dont 22 sauvegardées, relevées par
  `grep -rn '"gs\.' apps/renderer/src`, U2 à U8 compris) — clé, stock `local` / `session`, `backup`, `prune`, libellé
  court, module propriétaire, et pour une clé sauvegardée sa règle de fusion (`merge`) et la façon dont le statut
  d'import la cite (`summary`). Les clés des modules de stockage viennent de leurs constantes, les réglages de
  `SETTINGS` (`lib/settings.ts`, composé, aucune clé redéclarée ; libellés groupés « Solver settings » / « Debug
  toggles »). Règle D7 : toute clé localStorage est `backup: true` sauf `gs.tab` et `gs.settings.pane` (où cette
  installation s'est arrêtée), `gs.onboarding.done` (le Setup plugin / capture est par machine), `gs.data.hash`
  (importé, il sauterait l'élagage dont les filtres importés peuvent avoir besoin) et `gs.priority.seen` /
  `gs.presets.seen` (réparation des rangs par défaut pour le roster de ce poste ; les rangs, eux, partent), chaque
  exception justifiée en commentaire ; les 13 clés de session sont `backup: false`. `gs.data.hash` reste écrit en
  toutes lettres dans `dataHash.ts` et le registre (`dataHash.ts` lit le registre, l'importer depuis le registre
  ferait un cycle) : le test de source tient les deux. `BACKUP_KEYS`, `PRUNED_KEYS`, `backupLabels()` exportés.
- ✅ **Bundle v2.** `transfer.ts` réécrit : `{ kind, version: 2, exportedAt, ‹clé›: ‹JSON stocké› … }`, une entrée par
  clé `backup: true` qui a une valeur ; `buildBackup` itère sur le registre. `applyBackup` lit un fichier v2 et un
  fichier v1 (ses cinq blocs lus sous leurs clés, mêmes contrôles et messages qu'avant) ; une clé que le registre ne
  sauvegarde pas (inconnue, `gs.tab`, `gs.data.hash`…) est ignorée sans erreur ; une clé sauvegardée dans le mauvais
  conteneur (objet / liste) lève avant toute écriture. Règles de fusion écrites une fois par forme : listes par héros
  (`heroLists`, saved builds et filter sets : l'id déjà là gagne, règle actuelle), liste par identifiant (`list` :
  filtres Inventory sur id ou nom et presets locaux, l'existant gagne comme avant ; worklist par `heroUid`, l'entrée
  importée remplace celle du même héros à sa place, un nouveau héros s'ajoute en fin), map par identifiant (`map` :
  l'entrée importée remplace celle de même clé, les autres restent — filtres par héros, notes, colonnes du Builder ;
  preset heroes garde l'entrée locale qui a des héros, règle actuelle ; les rangs héros / presets sont ensuite
  renumérotés 1..N dans l'ordre des rangs, une clé importée d'abord à égalité, parce qu'un rang est unique et qu'une
  fusion brute en aurait doublé), listes d'identifiants (`set` : pièces « never use », presets verrouillés, union),
  valeur (`value` : réglages lus par `parseSetting` puis bornés par `clampSetting`, un mauvais type ignoré ; hauteur
  des résultats bornée à 5–15 comme le curseur). Chaque règle refuse ce que le chargeur de la clé sauterait
  (`isReadable*`, nouveau `isReadableWorklistEntry` exporté de `worklist.ts` et repris par `loadWorklist`).
  `ImportResult` = entrées ajoutées ou changées par clé ; seule une clé changée est écrite (réimporter le même
  fichier n'écrit rien). Le signal passe dans `lib/storage/importSignal.ts` (`onBackupImported`, ré-exporté par
  `transfer.ts`, toujours émis même si une écriture échoue à mi-chemin) ; `usePersistedState` relit sa clé
  localStorage à chaque import (rangs, verrous, notes, colonnes, hauteur, réglages), `App.tsx` recharge filtres par
  héros, worklist et pièces exclues : sans cela, l'écriture suivante d'un état en mémoire remettait la valeur
  d'avant l'import.
- ✅ **Élagage.** `dataHash.ts` : `PRUNERS` (un élagueur par clé) appliqué aux `PRUNED_KEYS` du registre
  (`gs.solver.filterPresets`, `gs.solver.heroFilters`), même comportement. `gs.inv.filterPresets` reste non élagué :
  pas trivial, ses filtres sont sérialisés dans un autre format (`FILTER_CODEC` d'Inventory) et ses `armorSets` ne
  passent pas par `pruneFilters`.
- ✅ **Settings › Backup.** `BackupPane.tsx` : « Export backup » / « Import backup » ; sous Export, la liste de ce qui
  part (libellés du registre, une fois chacun, séparés par « · ») et « Never the captured gear: that comes from the
  game. » ; le statut d'import cite les comptes par libellé via `importSummary` (« Imported: 12 saved builds · 3
  filter sets · hero ranks · worklist (4) », « Nothing new to import — … » sinon). Note de pied du modal
  (`SettingsModal.tsx`) : « One JSON file holds everything you set up here — builds, filter sets, ranks, worklist,
  notes, settings — never the captured gear. » Commentaire d'en-tête de `lib/settings.ts` corrigé (il disait
  qu'aucun réglage n'était sauvegardé) ; rien d'autre n'y change.
- ✅ **Tests.** `apps/renderer/test/keys.test.ts` (nouveau, 7) : clés uniques, chaque littéral `"gs.` du code (hors
  tests et registre) dans le registre et réciproquement, module propriétaire existant, réglages composés depuis
  `SETTINGS`, exceptions `backup: false` limitées à la liste D7, aucune clé de session sauvegardée, chaque clé élaguée
  a son élagueur, libellés uniques. `transfer.test.ts` réécrit (28) : aller-retour export → import d'un localStorage
  stubé qui porte toutes les clés `backup: true` (fixture tenue à jour par un test), état de l'app laissé sur place,
  réimport sans écriture ; fichier v1 fabriqué (cinq blocs) ; chaque règle de fusion ; clé inconnue ignorée ;
  réglage hors bornes borné, mauvais type ignoré ; validations ; écran monté rechargé (et quota à mi-chemin) ; rendu
  statique de `BackupPane` avec la liste, `importSummary`. `presetsGems.test.ts` (bloc `gs.presetHeroes`) lit le
  bundle et le résultat par clé. `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer, sans erreur) ;
  `npm test` : `Tests  1037 passed (1037)` (renderer ; core 169, desktop 238) ; `npm run lint` : `✖ 7 problems (0
  errors, 7 warnings)`, comme avant.
- ✅ **Docs.** `wiki/Using-the-App.md` (Settings › Backup : ce qui part, la liste sous Export, la fusion, un vieux
  fichier s'importe toujours) ; `docs/reference.md` / `wiki/Engine-Reference.md` (élagage par le registre, arbre
  `lib/storage/` avec `keys.ts`, `transfer.ts`, `importSignal.ts`, lignes de tests `transfer` et `keys`).
  `docs/todo.md` : aucun item ne s'y rapportait.
- ⏳ **À tester sur le fixe.** Exporter depuis une build locale, regarder la liste sous Export et le fichier (une
  entrée `gs.*` par clé), l'importer sur une installation vierge puis sur celle d'origine (« Nothing new… ») ;
  importer un ancien fichier v1 ; vérifier qu'après un import Builds (rangs, notes), Presets (verrous), Worklist,
  l'Inventory (pièces « never use ») et Settings › Solver montrent les valeurs importées sans relance.
- ⏳ **Laissé.** Les filtres importés d'un poste aux données plus anciennes ne sont élagués qu'au prochain
  changement de hash (comme avant ce lot pour les filter sets) ; un élagage à l'import serait un lot à part.
  `gs.inv.filterPresets` toujours non élagué (voir plus haut).

### 🧢 En-tête unique : une pastille de capture, l'action plugin / jeu dans l'en-tête et Setup seulement, badge de mise à jour partout, une version des données (U8, G96) (2026-11-01)
- ✅ **Pourquoi.** Huitième lot de la refonte (U8 de `docs/ux-audit-2026-11-01.md`, raison 5 du diagnostic « La même
  action à deux, trois ou quatre endroits, avec des mots différents », observations de 1.1, parcours 2.d « Mise à jour
  de l'app », paragraphe « En-tête » de la variante A) : l'en-tête disait l'état de capture deux fois (`SteamBadge`
  « Steam · plugin not installed » et la pastille « Plugin needed »), « Install / Update plugin / Launch game »
  existait à quatre endroits, « Reload » à deux, la carte de mise à jour n'interrogeait le serveur que Home affiché,
  et quatre « versions de données » ne montraient pas la même valeur.
- ✅ **Une pastille, un vocabulaire.** `steam.ts` : `describeSteam` (texte « Steam · … ») remplacé par le helper pur
  `captureBadge(steam)` → `{ label, tone, title }` : Checking… / Steam not found / Plugin needed / Plugin update
  available / Game closed / Waiting for game / Live, ton `live` / `warn` / `idle` ; le `title` porte le détail
  (plugin absent, pointé ailleurs, BepInEx manquant, version du plugin vivant) suivi du dossier du jeu. Écart assumé
  avec la signature du lot (`captureBadge(steam, capture)`) : rien de l'état du dossier de capture n'entrait dans le
  libellé, un second argument aurait été inutilisé. `design/Shell.tsx` : `SteamBadge` supprimé (et la prop `steam` de
  `GsHeader`), `CaptureControls` rend la pastille depuis `captureBadge`, le bouton d'action et l'icône Reload restent
  côte à côte (chemins `onInstall`, `onLaunch`, reload inchangés).
- ✅ **L'action dans l'en-tête et Setup seulement.** Home › System health extrait dans
  `screens/home/SystemHealthCard.tsx` : « Capture · ‹libellé de la pastille› », le `title` en ligne de détail,
  « Sync game data » (inchangé, reste jusqu'à U13) et « Open Setup » à la place du bouton Install / Update / Launch /
  Reload. L'état vide (`EmptyDashboard.tsx`) n'a plus de bouton d'action : « Capture · ‹libellé› », la prochaine
  étape en une phrase qui renvoie au bouton en haut à droite, à côté de la pastille (ou au Manual fallback sans
  Steam), et un lien « Step by step in Settings › Setup ». `HomeScreen` perd `onSteamInstall`, `onSteamLaunch`,
  `onReload` et `appVersion`, gagne `onOpenSetup`. Ouvrir Settings sur un panneau : prop `openOn` de
  `SettingsModal` (appliquée à l'ouverture, après onboarding ; avant, Setup comme avant) ; `App.tsx` passe par
  `openSettings(pane)`, le bouton Settings de l'en-tête rouvre toujours le dernier panneau. `grep -rn "SteamBadge"
  apps/renderer/src` est vide ; `grep -rn "Install plugin\|Launch game" apps/renderer/src` ne rend plus que
  `Shell.tsx` et `SteamSetupPane.tsx`.
- ✅ **Mise à jour remontée dans App.** `hooks/useAppUpdate.ts` porte l'état et l'interrogation de
  `/api/update/status` (même logique qu'avant : 4 s au repos, 1 s pendant un téléchargement ou une vérification ;
  « Check again » / « Retry » et « Install new version » inchangés), vivante quel que soit l'onglet ; `HomeScreen`
  et `UpdateCard` lisent l'état en props. Helper pur `updateBadge(status)` (`lib/update.ts`) : « vX ready » une fois
  téléchargée (cyan), « vX available » pendant le téléchargement (neutre) ou en mise à jour manuelle (ambre), rien
  à jour, en vérification, hors ligne ou sans version connue. L'en-tête l'affiche à gauche du bouton Settings ; un
  clic ouvre Home, où la carte reste jusqu'à U13. Aucune vérification GitHub de plus : seul le relevé local de l'état
  tourne désormais hors de Home.
- ✅ **Une version des données.** Helper pur `dataVersionLabel(version)` (`lib/dataVersion.ts`) : « game 1.11.503 ·
  49a39d2e9dd6 · built ‹date locale› » (le format de Settings › Data ; sans version du jeu sur un vieux tampon, « — »
  sans tampon), lu par `hooks/useDataVersion.ts` (chargement unique, l'effet qui vivait dans `DataPane`). Settings ›
  Data l'affiche d'un bloc (en mono) ; Settings › Setup dit « build ‹installé› · data ‹même libellé› » au lieu de
  « reference vX (build N) » (l'avertissement `buildDiffers` nomme toujours le client de référence quand il diffère).
  Le pied d'`UpdateCard` ne montre plus que « App vX » : le sha du commit outerpedia (`dataSha`) quitte l'UI mais
  reste dans le type `UpdateStatus` (l'API desktop n'est pas touchée). L'en-tête garde « vX · game Y ».
- ✅ **Tests.** `apps/renderer/test/headerU8.test.ts` (nouveau, 9) : `captureBadge` (chaque état → libellé et ton,
  jamais « Steam · » ; `title` avec le dossier et la version du plugin), `updateBadge` (ready / available / rien),
  `dataVersionLabel` ; rendu statique de `GsHeader` (une seule pastille, « Install plugin », badge présent en ready
  et available, absent à jour), de `SystemHealthCard` (libellé de la pastille, « Open Setup », ni Install / Update /
  Launch ni Reload) et de l'état vide (renvoi à l'en-tête et à Setup, un seul bouton, le lien).
- ✅ **Docs.** `wiki/Using-the-App.md` (en-tête : la pastille et ses états, le bouton d'action, le badge de mise à
  jour ; Home : System health et « Open Setup », plus de bouton d'installation, « Install new version », la version
  des données renvoyée à Data ; Settings › Setup : build et version des données ; mises à jour : le badge) ;
  `wiki/Getting-Started.md` (le même bouton dans l'en-tête et dans Setup, Reload = l'icône en haut à droite) ;
  `wiki/FAQ.md` (« Waiting for game » au lieu de « game up, plugin not loaded ») ; `docs/reference.md` /
  `wiki/Engine-Reference.md` (ligne `headerU8.test.ts`). `docs/solver.md` / `wiki/Solver.md` ne décrivent pas
  l'en-tête ; `docs/todo.md` n'avait pas d'item lié.
- ✅ **Vérification.** `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed
  (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  1020 passed (1020)` (renderer) ; `npm run lint` : `✖ 7
  problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Hors périmètre, noté** : la pastille Live / Idle d'Account snapshot sur Home redit encore l'état de capture
  (Home se dissout en U13) ; « Steam not found » (libellé du lot) veut dire « OUTERPLANE introuvable dans Steam »,
  l'infobulle le précise.
- ⏳ **À voir par Sevih dans l'app** : la pastille dans chaque état (survol : détail et dossier) à côté du bouton
  d'action ; Home › System health → « Open Setup » ouvre Settings sur Setup ; Home vide sans bouton ; le badge
  « vX ready » visible depuis un autre onglet que Home au prochain téléchargement, clic → Home ; Settings › Data et
  Setup affichent la même version des données.

### 🔗 Liens retour entre écrans : Worklist et carte de pièce vers le Builder et l'Inventory, réservations dites par la Worklist (U7, G95) (2026-11-01)
- ✅ **Pourquoi.** Septième lot de la refonte (U7 de `docs/ux-audit-2026-11-01.md`, raison 8 du diagnostic « Les écrans
  ne se renvoient pas l'un à l'autre », observations Inventory et Worklist de 1.2) : ni l'Inventory ni la Worklist
  n'avaient de lien sortant (portraits, « on ‹héros› » et « in Inventory » en texte), et les réservations de la
  Worklist pesaient sur les solves sans que l'écran le dise.
- ✅ **Worklist** (`screens/WorklistScreen.tsx`). Le portrait et le nom du héros d'une carte forment un bouton
  « Optimize → » (`aria-label` « Optimize ‹héros› → », mention « Optimize → » visible à côté du nom ; la ligne de
  statut passe dans `CardStatus`, partagée avec la version sans lien) ; « on ‹héros› » d'une ligne de pièce ouvre le
  Builder sur CE héros, le porteur actuel ; « in Inventory » ouvre l'Inventory avec la pièce affichée (`aria-label`
  « Show ‹pièce› in the Inventory »). Ces liens sont des boutons dans le `<label>` de la ligne : un clic dessus ne
  coche pas la case (contenu interactif). Nouvelles props optionnelles `onOptimize(heroUid)` et
  `onShowPiece(pieceUid)` ; sans elles, le texte d'avant (les rendus existants des tests n'ont pas bougé).
- ✅ **Réservations dites.** Une ligne ⓘ en tête de liste dès que la file n'est pas vide (`RESERVATION_NOTE`,
  exportée) : « Queued pieces are reserved: the Builder treats each one as already worn by its queued hero until the
  snapshot shows the change applied or you remove the entry. Under Equipped items ≤ Lower only a higher-ranked hero
  can take it; All ignores reservations. Gems reserve nothing. » Écart assumé avec le texte proposé par le lot (« the
  Optimizer won't give them to another hero until the change is done or removed ») pour coller à `worklistClaims` :
  sous ≤ Lower un héros mieux classé peut prendre la pièce, sous All la réservation est ignorée, une case cochée ne
  lève rien (seul le snapshot compte) et les lignes de gemme ne réservent rien. « Builder » plutôt qu'« Optimizer » :
  c'est le nom actuel de l'onglet, le renommage est U11. `worklistClaims` inchangé.
- ✅ **Carte de pièce.** `design/GearDetail.tsx` : `GearDetailBody` reçoit `onOptimizeWearer(heroUid)` ; avec elle, le
  portrait du porteur devient un bouton « Optimize ‹héros› → » (anneau cyan au survol), jamais en `inTooltip` (Builds,
  Presets : pas de bouton). `screens/inventory/ItemDetail.tsx` : « Optimize wearer → » à côté de « Never use » (les
  deux se partagent le pied de carte), grisé avec le titre « Nobody wears this piece. » sur une pièce libre.
  `InventoryScreen` reçoit et transmet `onOptimizeWearer`. Les cartes du Builder n'ont rien : `ResultGearDetailBody`
  (`design/ResultGearDetail.tsx`) est un fork qui ne partage pas ce bloc, le lot ne le demandait que dans ce cas.
- ✅ **Drill étendu.** `InventoryDrill` gagne `pieceUid` : `InventoryScreen` le consomme en posant `selectedId` (gardé
  en session depuis U5) ; la vue (onglet, filtres, recherche) est laissée telle quelle si la pièce y est visible, et
  remise au défaut (All, aucun filtre) si l'onglet ou les filtres courants la masquent. Un uid inconnu (pièce partie)
  est consommé sans rien toucher. `App.tsx` : `optimizeHero` (`setBuilderHero` + `setBuilderPatch(null)` + Builder,
  comme le câblage de Presets) et `showPiece` (`setInvDrill({ pieceUid })` + Inventory), branchés sur la Worklist et
  l'Inventory ; Builds et Presets gardent leur câblage.
- ✅ **Tests.** `apps/renderer/test/worklist.test.ts` (37 → 40) : ligne de réservation présente file non vide, absente
  sur la file vide ; boutons « Optimize Hero h1 → », « Optimize Ame → » (porteur) et « Show Sword in the Inventory »
  avec leurs `aria-label` ; texte simple sans les callbacks. `apps/renderer/test/gearDetailWearer.test.ts` (nouveau,
  6) : `GearDetailBody` avec et sans `onOptimizeWearer`, en `inTooltip` (pas de bouton), sans porteur ; `ItemDetail`
  (bouton actif, grisé sur pièce libre, absent sans le lien). `apps/renderer/test/inventoryScreen.test.ts` (7 → 11) :
  drill `pieceUid` sur une pièce visible (vue intacte, `gs.inv.selected` posé), masquée (vue remise au défaut),
  inconnue (vue intacte, rien d'affiché), et `onOptimizeWearer` transmis à `ItemDetail`.
- ✅ **Docs.** `wiki/Using-the-App.md` (Inventory : « Optimize wearer → » et le portrait ; Worklist : la réservation
  expliquée dans la section même, scopes compris, et les liens) ; `docs/solver.md` / `wiki/Solver.md` (les nouveaux
  chemins vers le Builder et l'Inventory à côté d'« Optimize → ») ; `docs/reference.md` / `wiki/Engine-Reference.md`
  (ligne `worklist.test.ts` 37 → 40, ligne `gearDetailWearer.test.ts`). `docs/todo.md` n'avait pas d'item lié.
- ✅ **Vérification.** `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed
  (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  1011 passed (1011)` (renderer) ; `npm run lint` : `✖ 7
  problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **Hors périmètre, noté** : la grille de l'Inventory ne défile pas jusqu'à la tuile affichée par un drill (seul le
  panneau de détail la montre) ; la maquette WORKLIST de 5.b menait le portrait vers Heroes, le lot l'envoie au
  Builder (« Optimize → »), c'est ce qui est livré.
- ⏳ **À voir par Sevih dans l'app** : Worklist → clic sur le héros d'une carte, sur « on ‹héros› » (Builder sur le
  porteur, la case de la ligne ne se coche pas) et sur « in Inventory » (pièce affichée, filtres gardés ou remis à
  zéro selon le cas) ; Inventory → portrait du porteur et « Optimize wearer → », grisé sur une pièce libre ; la
  ligne ⓘ en tête de Worklist.

### 🧭 Premier résultat guidé : priorité par défaut depuis la reco outerpedia, bandeau « No priority » hors popover, mode CP sans menu (U6, G94) (2026-11-01)
- ✅ **Pourquoi.** Sixième lot de la refonte (U6 de `docs/ux-audit-2026-11-01.md`, raison 3 du diagnostic « Le premier
  résultat dépend d'un réglage caché », arbitrage D3) : le mode par défaut, Score, classait au hasard sans priorité
  (`computeScore` à 0 pour tous les builds), le seul avertissement vivait dans le popover Priority fermé, et le mode
  CP, celui qui « ne demande aucun réglage », était caché derrière ▾ (dont chaque entrée lançait aussi le solve).
- ✅ **Priorité par défaut (D3).** `apps/renderer/src/lib/reco/recoPriority.ts` (nouveau, pur) : `recoPriorityOf(reco)`
  (priorité de la **première** build par `translateRecoBuild`, résolveur d'effets nul : seul `SubstatPrio` compte,
  null sans reco, sans build ou sans poids), `solveDecision({ mode, hasPriority, recoPriority })` → `"cp"` /
  `"score"` / `"score-with-reco"` / `"cp-fallback"` (le quatrième cas, `"cp"`, est le mode CP choisi : la décision
  couvre tout le bouton), `samePriority` (stat absente = 0). Dans `BuilderScreen.tsx`, `solve(mode)` : en Score sans
  poids, `fetchRecoForHero` (le chemin de Load reco, réponse tardive d'un autre héros ignorée), bouton « Loading
  reco… » pendant l'appel ; avec des poids, ils sont posés par des `setPriority` (le chemin normal des filtres :
  écrits pour le héros par l'effet de U4, lus par Presets) et le solve Score part du rendu qui les porte, par la
  même ref que le re-solve du clic droit (`thresholdResolveRef` renommée `pendingSolveRef`, `startSolve` lisant
  `filters` de sa closure). Ni mains, ni effets, ni sets, ni picker ; `translateReco.ts`, Load reco et le picker
  inchangés.
- ✅ **Sans reco.** Réseau en échec, héros sans reco ou reco sans poids : solve en CP pour cette fois (`startSolve("cp")`,
  `solveMode` inchangé) et toast « No priority and no reco for ‹héros› — solved by Combat Power » (`onNotify`, le
  `notify` d'App, nouvelle prop passée par `App.tsx`). Un héros sans reco (404 ou sans poids) est retenu pour la
  session (`noRecoHeroes`, pas de nouvel appel) ; un échec réseau est retenté au Solve suivant.
- ✅ **Bandeau** (`screens/builder/PriorityBanner.tsx`, nouveau), rendu par `BuilderToolbar` entre la ligne du héros
  et la ligne 2, visible tant que `hasPriority` est faux, popovers fermés : « No priority set — Solve will use the
  outerpedia reco's weights » avec **Load reco** (`getPreset`, la reco entière), **Set priority** (ouvre le popover
  Priority) et **Use CP** (mode CP puis solve). Héros connu sans reco : « … no outerpedia reco for this hero — Solve
  will use Combat Power », actions Set priority / Use CP (D3). Après une priorité posée par Solve : « Priority from
  outerpedia reco · Edit · Clear » tant que les poids restent ceux de la reco (`recoPriorityFrom` par héros +
  `samePriority`, donc dérivé : toute retouche le fait disparaître) ; Clear = `clearPriority`, le premier bandeau
  revient. Écart assumé : en mode CP le texte dit « CP mode needs none » et Use CP disparaît (le libellé « Solve
  will use the reco's weights » y serait faux). L'avertissement du popover Priority est raccourci (« No priority set:
  Solve uses the outerpedia reco's weights — see the banner above. ») et s'affiche sans poids quel que soit Top %.
- ✅ **Mode CP visible.** `BuilderToolbar.tsx` : le bouton divisé (Solve / ▾ « Change solve mode » / menu) laisse place
  à un contrôle segmenté **Score | CP** (`SolveModeControl`, `aria-pressed`, `title` = l'ancienne description ;
  choisir ne lance rien, le mode reste en mémoire comme avant, Score à chaque lancement) et un seul bouton
  « Solve » qui lance le mode courant. Cancel en cours de solve inchangé ; aucun raccourci clavier n'existait sur
  ces boutons. Commentaires de `useSolverSession.ts` remis à jour (plus de « split button »).
- ✅ **Tests.** `apps/renderer/test/recoPriority.test.ts` (nouveau, 12) : `recoPriorityOf` (un build, plusieurs → le
  premier, priorité seule, sans reco / sans build / priorité vide / clé inconnue → null), `solveDecision` (quatre
  issues), `samePriority`, et `fetchReco` stubé (`vi.stubGlobal("fetch", …)` : première build lue, 404 et échec
  réseau → `cp-fallback`). `apps/renderer/test/priorityBanner.test.ts` (nouveau, 9) : rendu statique de la barre
  (Score | CP puis « Solve », plus de ▾ ni de « Solve CP », segment pressé, « Loading reco… » désactivé, Cancel,
  bandeau sous la ligne du héros, aucun popover ouvert) et du bandeau dans ses états (aucune priorité, sans reco,
  mode CP, priorité de la reco). Aucun appel réseau réel.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (§ 4 Hero : Score | CP, Solve, priorité par défaut, bandeau ; § 3
  branche c : le bouton n'y mène plus) ; `wiki/Using-the-App.md` (§ 1 du Builder : modes, priorité par défaut, repli
  CP, bandeau ; Top % sans « SOLVE CP ») ; `wiki/FAQ.md` (« Score vs CP », « Solve in CP mode is slow ») ;
  `docs/reference.md` / `wiki/Engine-Reference.md` (lignes des deux tests). `docs/todo.md` n'avait pas d'item lié.
- ✅ **Vérification.** `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed
  (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  998 passed (998)` (renderer) ; `npm run lint` : `✖ 7
  problems (0 errors, 7 warnings)`, comme avant.
- ⏳ **À voir par Sevih dans l'app** : sur un héros sans priorité, Solve → « Loading reco… » puis bandeau « Priority from
  outerpedia reco » et résultats Score ; Clear → premier bandeau ; héros sans reco (ou réseau coupé) → toast et
  résultats CP, mode resté sur Score ; Set priority / Edit ouvrent bien le popover ; rendu du segment Score | CP à
  côté de Solve.
- ⏳ Hors périmètre, relevé : `README.md` dit encore « SOLVE / SOLVE CP » (ligne des fonctionnalités) ; l'estimation
  pré-solve reste calculée en Score sans poids (branche `magnitudeScoreOf`) quand le héros n'a pas de priorité, alors
  que Solve partira avec les poids de la reco ou en CP.

### 🗂️ États de vue gardés au changement d'onglet : sélection et pièce de l'Inventory, filtres, tri et cartes de Presets, vue de Home (U5, G93) (2026-11-01)
- ✅ **Pourquoi.** Cinquième lot de la refonte (U5 de `docs/ux-audit-2026-11-01.md`, §5.d, lignes « perdu au
  changement d'onglet » de 1.2 et 1.4, raison 4 du diagnostic) : trois modèles de persistance pour des choses
  semblables. La sélection Scrap, son mode et la pièce affichée de l'Inventory, les chips de classe, le tri, « Expand
  all / Collapse all » et l'ouverture de chaque carte de Presets, la vue « Gear breakdown » de Home étaient des
  `useState` : tout mourait à chaque changement d'onglet (le manuel promettait pourtant « until you clear it or close
  the app »), quand les filtres de l'Inventory et de Builds tenaient déjà la session. Convention appliquée : un état de
  **vue** survit au changement d'onglet (sessionStorage), pas au relancement.
- ✅ **Hook réutilisé : `useSessionState`** (`apps/renderer/src/hooks/usePersistedState.ts`), celui de
  `gs.inv.filters.v3`, `gs.inv.tab` et `gs.builds.filters`. Deux codecs y rejoignent `jsonWithSets` :
  `jsonStringSet()` (un `Set<string>` en liste JSON, entrées non-chaînes écartées, non-liste refusée) et
  `jsonOneOf(values)` (valeur hors liste refusée). Un refus fait retomber le hook sur son défaut, comme une valeur
  empoisonnée aujourd'hui : une option renommée plus tard ne casse pas l'écran.
- ✅ **Inventory** (`screens/inventory/InventoryScreen.tsx`). `selectedId` → `gs.inv.selected`, `selection` →
  `gs.inv.selection` (liste d'uids, `jsonStringSet`), `selectMode` → `gs.inv.selectMode`. L'élagage en cours de
  rendu (`prunedFor`) part désormais de `null` : il tourne aussi au **premier** rendu avec un inventaire, si bien
  qu'une pièce vendue ou dissoute depuis la dernière visite quitte la sélection et la carte ; il élague aussi la pièce
  affichée (`pruneShown`, nouveau dans `lib/inventory/scrapCard.ts`). Il ne tourne pas sans inventaire (`inventory`
  null, ex. rechargement du renderer avant l'import) pour ne pas vider la sélection gardée sur une liste vide.
  « Clear » vide toujours la sélection, le drill depuis Home vide toujours la pièce affichée.
- ✅ **Presets** (`screens/presets/PresetsScreen.tsx`, `lib/presets/cardOpen.ts`). `classFilter` →
  `gs.presets.classFilter` (liste), `sort` → `gs.presets.sort` (`jsonOneOf` game / class / priority), `forced` →
  `gs.presets.forced` (`FORCED_CODEC` : `open` booléen, `gen` entier ≥ 1, sinon aucune commande ; défaut toujours
  `initialCardCommand`), choix par carte → `gs.presets.open` (`CHOICES_CODEC`, map clé → booléen, num pour une carte
  du jeu, id pour une locale ; valeur non booléenne écartée, non-objet lu comme aucun clic). Le `useState` `choice`
  de `PresetCard` remonte dans l'écran (props `choice` + `onChoose`). Pour garder une map de booléens sans toucher à
  `cardOpen`, « Expand all / Collapse all » vide la map en posant la commande : tout clic gardé est donc fait sous la
  commande gardée, et `cardChoice(choices, key, forced)` le tamponne de sa génération (`forced.gen`, 0 sans
  commande) avant `cardOpen`, qui reste la règle pure et arbitre comme avant (un clic plus vieux qu'une commande
  était déjà ignoré, il est maintenant effacé). Une carte sans choix gardé s'ouvre comme aujourd'hui (fermée si vide).
- ✅ **Home** (`screens/home/HomeScreen.tsx`). `gearView` → `gs.home.gearView` (`jsonOneOf` overview / class / sets
  / ooparts, type `GearView`).
- ✅ **Clés de session seulement** : rien n'entre dans la sauvegarde (`transfer.ts`) ni dans l'élagage
  (`dataHash.ts`) ; le registre de U9 les listera.
- ✅ **Tests.** `apps/renderer/test/sessionViewState.test.ts` (nouveau, 6) : `jsonStringSet`, `jsonOneOf`, et un test
  de source montrant que les trois écrans lisent ces sept états par `useSessionState` sous leur clé.
  `presetCardOpen.test.ts` (9 → 17) : `FORCED_CODEC` aller-retour avec sa génération et `cardOpen` qui arbitre comme
  avant, valeurs malformées → aucune commande ; `CHOICES_CODEC` aller-retour (nums et id local) et lecture tolérante ;
  `cardChoice` ; rendu statique relu de sessionStorage (Collapse all puis la carte vide ouverte à la main → elle seule
  ouverte ; chip et tri « Rank » relus ; tri inconnu → In-game) ; le `beforeEach` stube désormais `sessionStorage`.
  `inventoryScreen.test.ts` (+3, runtime de hooks existant) : sélection, mode et pièce affichée relus, uids vendus
  écartés et réécrits ; pièce encore là toujours affichée ; sélection stockée non-liste → vide. `scrapCard.test.ts`
  (+1) : `pruneShown`.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (« État du composant, perdu au changement d'onglet » de Presets
  remplacé par les quatre clés de session) ; `wiki/Using-the-App.md` (sélection Scrap, son mode et la pièce affichée
  gardés au changement d'onglet ; vue de Home gardée ; chips, tri et cartes ouvertes de Presets gardés jusqu'au
  relancement) ; `docs/reference.md` (ligne `presetCardOpen` 9 → 17, ligne `sessionViewState`, arbre `cardOpen.ts`) et
  `wiki/Engine-Reference.md` (ligne `sessionViewState`). `docs/todo.md` n'avait pas d'item lié.
- ✅ **Vérification.** `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed
  (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  977 passed (977)` (renderer) ; `npm run lint` : `✖ 7
  problems (0 errors, 7 warnings)`, un de moins qu'avant : l'avertissement `set-state-in-effect` de
  `InventoryScreen.tsx` (le `setSelectedId(null)` du drill) disparaît parce que le setter vient désormais d'un hook
  maison que la règle ne suit pas, le code de l'effet est inchangé. Aucun changement visuel.
- ⏳ **À tester par Sevih (app lancée).** Inventory : sélectionner des pièces en mode sélection, cliquer une pièce,
  aller dans un autre onglet et revenir → sélection, mode et pièce toujours là ; vendre une pièce sélectionnée en jeu
  puis revenir après la capture → elle n'y est plus. Presets : cocher une classe, trier par Rank, Collapse all puis
  ouvrir une carte, changer d'onglet et revenir → identique ; relancer l'app → tout revient aux défauts. Home : choisir
  « Talisman », changer d'onglet, revenir → toujours Talisman.
- ⏳ **Laissé.** L'audit (§5.d, U5 de 5.e) plaçait la sélection Inventory dans un état d'App ; le lot a retenu
  sessionStorage, comme les filtres voisins. Les clés de carte disparues (preset supprimé, local effacé) restent dans
  `gs.presets.open` jusqu'au relancement, sans effet. `wiki/Engine-Reference.md` n'a toujours pas de ligne
  `presetCardOpen` (manque antérieur, hors lot) ; `wiki/Roadmap.md` « Session-scoped view state » ne cite que
  Inventory et Builds.

### ⚖️ Une seule source pour les poids de priorité d'un héros, filtres gardés entre les lancements, lus en direct par Presets (U4, G92) (2026-11-01)
- ✅ **Pourquoi.** Quatrième lot de la refonte (U4 de `docs/ux-audit-2026-11-01.md`, §3.1, ligne `gs.solver.heroFilters`
  de §3.9, arbitrage D4) : `gs.solver.heroFilters` vivait en sessionStorage (perdu à chaque lancement), n'était écrit
  par le Builder qu'**au changement de héros** (`snapshotOnHeroSwitch`) et relu **une fois** par Presets au montage.
  Résultat : le héros ouvert dans le Builder était noté par Presets avec d'anciens poids ; un héros ouvert pour la
  première fois avait « Score 0 » dans le Builder quand Presets le notait avec son dernier build sauvé ; tout se
  perdait au relancement. Le prédicat « au moins un poids non nul » était recopié sept fois.
- ✅ **Module pur `apps/renderer/src/lib/heroPriority/weights.ts`.** `hasPriority(priority)` (le seul prédicat, il
  remplace les copies de `engine.ts` ×3, `orchestrator.ts`, `reroll.ts`, `SubstatPriorityPanel.tsx` et
  `evaluate.ts` ; les variables locales homonymes deviennent `prioritized`), `effectivePriority` (déménagée
  d'`evaluate.ts`), `latestSavedBuild` (idem, lue aussi par `bestKnownFor`) et `priorityOf(uid, { heroFilters,
  savedBuilds })` → `{ priority, source: "filters" | "saved" } | null` : filtres gardés du héros s'ils portent un
  poids, sinon `reforge.priority` du build sauvé le plus récent, sinon null. `presetPriorityOf` disparaît ; la source
  `"session"` devient `"filters"` (`PrioritySource`, `PriorityPick` déménagent avec).
- ✅ **Filtres durables, possédés par App.** `lib/storage/heroFilters.ts` lit et écrit `gs.solver.heroFilters` en
  **localStorage** (même clé, même sérialisation ; une valeur restée en sessionStorage est ignorée, pas migrée).
  `App.tsx` tient la map (`useState(loadHeroFilters)` + `persistHeroFilters` en effet, comme les rangs) et la recharge
  sur `onDataPruned` ; elle est passée au Builder (`heroFilters` + `onHeroFiltersChange`) et à Presets
  (`heroFilters`). Le Builder écrit l'entrée du héros ouvert **à chaque changement** de ses filtres (nouvel effet
  déclaré avant l'effet de changement de héros, pour que les filtres sortants ne soient jamais écrits sous le héros
  entrant), **sans debounce** : une mise à jour d'état d'App par changement, la persistance dans l'effet d'App. Un
  jeu tout juste chargé n'est écrit qu'à son premier changement (`loadedFiltersRef`), si bien qu'un héros seulement
  ouvert garde « priority from saved build » dans Presets. `snapshotOnHeroSwitch` disparaît au profit de
  `withHeroFilters(map, uid, live)` ; le rechargement de la map dans le `onDataPruned` du Builder aussi (App s'en
  charge, le Builder élague toujours ses filtres vivants).
- ✅ **Même héros, même score.** À l'ouverture d'un héros **sans** filtres gardés (y compris le héros initial
  d'« Optimize → »), le Builder part des défauts avec la priorité de `priorityOf` (celle du dernier build sauvé s'il
  y en a un) au lieu d'une priorité vide : `filtersForHero` prend un `fallbackPriority`, appelé par la fonction
  `startFiltersFor` de `BuilderScreen.tsx`. Presets note par `priorityOf(uid, { heroFilters, savedBuilds })` sur la
  prop : un poids changé dans le Builder compte au rendu suivant, sans remonter l'onglet. Textes de Presets corrigés
  (« … in the Builder this session » → « … in the Builder », titre de « priority from saved build » sans « this
  session »).
- ✅ **Tests.** Nouveau `apps/renderer/test/weights.test.ts` (6 tests : `hasPriority` / `effectivePriority` vide,
  absente, que des zéros, un poids ; `priorityOf` filtres avec poids → `"filters"`, filtres sans poids ou absents +
  build sauvé → le plus récent, `"saved"`, rien → null). `heroFilters.test.ts` réécrit (6 tests : aller-retour en
  localStorage stubé, rien en sessionStorage, valeur de sessionStorage ignorée ; ouverture sur le jeu gardé, repli
  sur les défauts, défauts + priorité de repli sans toucher aux défauts ; `withHeroFilters`). Le test de
  `presetPriorityOf` (`presetsGems.test.ts`) passe par `priorityOf` ; `dataHash.test.ts` lit et écrit la map en
  localStorage ; `presets.test.ts` importe `effectivePriority` du nouveau module ; `presetCardOpen.test.ts` passe
  `heroFilters: {}`. `grep -rn "some((v) => v !== 0)" apps/renderer/src` ne rend plus que `lib/heroPriority/weights.ts`.
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (mémoire par héros durable, ajoutée côté wiki qui ne l'avait pas ;
  paragraphe « Priority » de Presets ; arbre `heroPriority/weights.ts`, `storage/heroFilters.ts`),
  `wiki/Using-the-App.md` (priorité gardée entre les lancements, vue tout de suite), `docs/reference.md` et
  `wiki/Engine-Reference.md` (arbre, ligne du nouveau test, ligne `presetsGems`), `docs/STATUS.md` (« session-scoped »
  corrigé). `docs/todo.md` n'avait pas d'item lié.
- ✅ **Vérification.** `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed
  (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  959 passed (959)` (renderer) ; `npm run lint` : `✖ 8
  problems (0 errors, 8 warnings)`, comme avant (mêmes fichiers).
- ⏳ **À tester par Sevih (app lancée).** Régler des poids sur un héros, aller dans Presets sans changer de héros : le
  score suit ; relancer l'app : le héros rouvre avec ses filtres ; ouvrir un héros jamais réglé mais avec un build
  sauvé : la priorité du build est là dans le Builder et Presets donne le même score.
- ⏳ **Laissé.** Un héros dont les filtres gardés ont une priorité **vide** (poids tous retirés à la main) rouvre
  ainsi dans le Builder alors que Presets le note avec son build sauvé, comme le veut le lot (repli seulement sans
  filtres gardés). `gs.solver.heroFilters` reste hors sauvegarde (U9) ; la reco outerpedia comme priorité par défaut
  est U6.

### 🏅 Rangs par défaut des héros et des presets posés par App à chaque import, plus par les écrans (U3, G91) (2026-11-01)
- ✅ **Pourquoi.** Troisième lot de la refonte (U3 de `docs/ux-audit-2026-11-01.md`, §3.14, arbitrage D13) : le rang
  par défaut d'un héros (CP décroissant) n'était posé que par un effet de `screens/BuildsScreen.tsx` au montage de
  l'onglet, celui d'un preset (ordre du jeu) par le même effet recopié dans `screens/presets/PresetsScreen.tsx`.
  Tant que l'onglet n'avait pas été ouvert après une capture, le Builder lisait des héros et des presets « unranked »
  (`isLowerPriority`, `presetHolds`). **Change un résultat, décidé par Sevih** : la portée « Equipped items ≤ Lower »
  prend désormais des pièces aux héros moins bien classés dès le premier solve, sans que Builds ait été ouvert ;
  idem pour les holds de presets d'« Optimize preset → » sans ouvrir Presets.
- ✅ **Module pur `apps/renderer/src/lib/storage/rankDefaults.ts`.** `rankDefaults({ rank, seen, ordered })` →
  `{ rank, seen, changed }` : toute clé de `ordered` absente de `seen` reçoit un rang à la suite, dans l'ordre donné
  (`fillUnrankedByOrder`), et rejoint `seen` ; sans nouveauté, `changed` faux et les objets d'entrée rendus tels
  quels (aucune écriture, aucun rendu). Une clé déjà vue sans rang (effacée par l'utilisateur) reste sans rang, même
  règle qu'avant. `heroRankOrder(inventory, game, userGeasLevels, userCodexLevel)` reprend le calcul de CP de
  `composedRoster` (compose, pièces équipées à slot non vide, `computeFinalStats`, `calcBattlePower` avec la ligne
  TransStar, EE et talisman) et le même tri (`bp ?? -Infinity` décroissant, ordre du roster à égalité) ;
  `presetRankOrder(inventory)` = `presetGameOrder`. Le calcul de CP est recopié, pas extrait de `BuildsScreen.tsx`,
  pour ne pas toucher au pipeline de l'écran (une factorisation commune reste possible hors de ce lot).
- ✅ **App pose les rangs.** Nouveau hook mince `apps/renderer/src/hooks/useRankDefaults.ts`, appelé par `App.tsx`
  avec `inv`, `game`, `userGeas`, `userCodex`, `heroPriority` / `setHeroPriority`, `presetRank` / `setPresetRank` :
  les deux ordres sont mémoïsés sur l'inventaire (et les entrées du CP), deux `useEffect` chargent `seen`
  (`loadSeenHeroes` / `loadSeenPresets`), appellent `rankDefaults`, persistent `seen` et poussent le rang quand
  `changed`. Comme `setInv` est appelé par l'import automatique du démarrage, les ré-imports du suivi de capture et
  l'import manuel, chaque nouvel inventaire est classé. Une édition de rang relance seulement `rankDefaults`, sans
  effet une fois toutes les clés vues (plus de re-tri du roster à chaque édition, cf. P10 de l'audit du 31/10).
- ✅ **Écrans.** Les deux effets disparaissent de `BuildsScreen.tsx` et `PresetsScreen.tsx` (imports `seen` et
  `fillUnrankedByOrder` retirés) ; ils lisent les rangs reçus en props comme avant, un héros ou un preset nouveau
  arrive déjà classé. Commentaires mis à jour (`builderFilters.ts`, en-tête de `PresetsScreen.tsx`).
- ✅ **Tests.** Nouveau `apps/renderer/test/rankDefaults.test.ts` (9 tests) : inventaire neuf classé dans l'ordre
  donné ; second passage sans nouveauté → `changed` faux et mêmes objets (`toBe`) ; nouveau venu au rang suivant sans
  toucher aux rangs existants ; clé vue mais sans rang jamais reclassée ; `heroRankOrder` sur le vrai contrat
  (`data/derived/`) : trois héros 2000001 à arme ATK 900 / 400 / 100 classés par CP, un héros inconnu (CP non
  résolu) en dernier, sans données de jeu l'ordre du roster ; `presetRankOrder` = `presetGameOrder`. Pour les écrans,
  un **test de source** (pas de rendu : l'environnement `node` de Vitest n'a pas de DOM et un rendu statique
  n'exécute aucun effet, il n'aurait rien prouvé) : `BuildsScreen.tsx` et `PresetsScreen.tsx` ne contiennent plus
  ni `gs.priority.seen` / `gs.presets.seen`, ni les helpers `load/persistSeen*`, ni `fillUnrankedByOrder`.
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (« auto-rangés par CP à la capture » → à l'import, par App,
  sans ouvrir Builds), `wiki/Using-the-App.md` (≤ Lower et rang des presets posés dès l'import),
  `docs/reference.md` et `wiki/Engine-Reference.md` (arbre `rankDefaults.ts`, ligne du nouveau test).
  `docs/todo.md` n'avait pas d'item lié.
- ✅ **Vérification.** `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed
  (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  952 passed (952)` (renderer) ; `npm run lint` : `✖ 8
  problems (0 errors, 8 warnings)`, comme avant.
- ⏳ Sevih : sur un profil neuf (ou après avoir vidé `gs.priority.*` / `gs.presets.*`), importer une capture et
  lancer un solve « ≤ Lower » sans ouvrir Builds : des pièces de héros moins bien classés doivent pouvoir sortir ;
  puis ouvrir Builds et Presets : rangs déjà posés, aucun reclassement, un rang effacé reste effacé.

### ⚙️ Registre des réglages, Reset complet, bandeau juste, Échap et dernier panneau de Settings (U2, G90) (2026-11-01)
- ✅ **Pourquoi.** Deuxième lot de la refonte (U2 de `docs/ux-audit-2026-11-01.md`, §3.7 et « Deux lecteurs » du §3.9) :
  les défauts de `topN`, `topK`, `heatmap`, `compactCards` étaient écrits trois fois (`App.tsx`, défauts de props de
  `BuilderScreen.tsx`, Reset de `SolverPane.tsx`), `gs.solver.workerCount` et `gs.debug.solver` lus à la fois par
  l'état React et par une lecture brute de localStorage (`lib/solver/orchestrator.ts`, `lib/log.ts`), le Reset
  oubliait `compactCards`, le bandeau « applies next solve » coiffait aussi la heatmap et les cartes compactes, et
  Settings ne se fermait pas par Échap ni ne rouvrait le panneau quitté. Aucun réglage ne change de panneau (U12),
  aucune clé `gs.*` n'est renommée.
- ✅ **Registre `apps/renderer/src/lib/settings.ts`** (pur) : une déclaration par réglage (`SETTINGS`) — `workerCount`
  (`gs.solver.workerCount`, `null` = auto, bornes 1 à min(cœurs, 64)), `topN` (1000, 10–5000, pas 100), `topK` (1000,
  100–5000, pas 100), `heatmap` (`gs.builder.heatmap`, vrai), `compactCards` (faux), `presetLossWarn` (15, 5–50 %, pas
  5), `debugSolver`, `debugStatLocks` (faux) et `settingsPane` (`gs.settings.pane`, `"setup"`, hors sauvegarde
  comme tous les autres) — avec clé, défaut, bornes / pas, libellé, aide (textes actuels des panneaux, la mise en
  gras de « Too low silently drops good builds » via `helpEmphasis`) et `appliesNextSolve` (vrai pour workers, topN,
  topK). Helpers : `settingDefault`, `clampSetting` (arrondi au pas puis bornes ; `null` reste auto ; panneau inconnu
  → Setup), `parseSetting` / `readSetting` (défaut si absent, illisible, d'un autre type ou localStorage
  inaccessible, valeur stockée telle quelle sinon ; un `"1"` posé à la main vaut vrai, comme le tolérait `log.ts`),
  `settingRange` (la ligne « Range 10–5000. »), `resetSettings`. `availableCores` et le plafond de 64 y vivent ;
  `clampWorkerCount` reste dans l'orchestrateur (même règle, mêmes tests).
- ✅ **Deux lecteurs, une déclaration.** Côté React, nouveau `hooks/useSetting.ts` (`usePersistedState` avec la clé,
  le défaut et `parseSetting` du registre) pour les huit états d'`App.tsx` et le panneau du modal ; hors React,
  `resolveWorkerCount` lit `readSetting("workerCount")` (un nombre fractionnaire est tronqué comme le faisait
  `parseInt`) et `debugEnabled` de `lib/log.ts` lit `readSetting("debugSolver" | "debugStatLocks")`. Les défauts de
  props de `BuilderScreen.tsx` et le repli `topN` / `topK` de l'orchestrateur passent par `settingDefault` ;
  `DEFAULT_PRESET_LOSS_WARN` quitte `lib/storage/presetHeroes.ts`. `SolverPane.tsx` et `DebugPane.tsx` tirent
  libellés, aides, bornes et pas du registre (steppers par `clampSetting` : depuis le plancher de 10, « + » mène
  désormais à 100 et non 110).
- ✅ **Reset complet.** « Reset solver settings to defaults » appelle `resetSolverSettings`, qui passe
  `SOLVER_PANE_SETTINGS` à `resetSettings` : les six réglages du panneau reviennent au défaut du registre,
  `compactCards` et `presetLossWarn` compris (une table de setters typée oblige à en fournir un par réglage listé).
- ✅ **Bandeau juste.** « Solver tuning · applies next solve » ne coiffe plus que Worker threads, Result count et le
  dépliant « Show advanced » (Per-worker depth), remonté juste sous Result count pour rester sous son bandeau ;
  Results heatmap, Compact result cards et Preset loss warning suivent sous un bandeau « Display » sans mention, dans
  le même ordre entre eux. Même panneau pour tous.
- ✅ **Settings : Échap et dernier panneau.** `SettingsModal.tsx` ferme le modal sur Échap (écouteur posé tant qu'il
  est ouvert ; un dialogue imbriqué qui traite son Échap l'arrête par `stopPropagation` / `preventDefault` — il n'y
  en a aucun aujourd'hui) ; le panneau actif est `useSetting("settingsPane")`, rouvert tel quel, sauf tant que
  `gs.onboarding.done` est faux (nouvelle prop `onboardingDone` passée par `App.tsx`) : chaque ouverture, y compris
  l'ouverture automatique du premier lancement, atterrit alors sur Setup comme avant.
- ✅ **Docs.** `wiki/Using-the-App.md` (Échap, dernier panneau, deux groupes du panneau Solver, Reset complet),
  `docs/reference.md` et `wiki/Engine-Reference.md` (ligne du nouveau test, `readSetting` dans celle de
  `workerCount.test.ts`, toggle `gs.debug.statLocks` déclaré dans le registre). `docs/todo.md` n'avait pas d'item lié.
- ✅ **Tests.** Nouveau `apps/renderer/test/settings.test.ts` (18 tests) : clés uniques `gs.*`, défaut, libellé et aide
  pour chaque réglage, défauts actuels, `appliesNextSolve` limité à workers / topN / topK ; `clampSetting` (bornes,
  arrondi au pas, workers bornés par les cœurs et 64, `null` gardé, panneau inconnu) ; `readSetting` (défaut sur
  absent, invalide, localStorage qui lève ; valeur stockée sinon ; `debugEnabled` le suit), localStorage stubé ; le
  Reset par le **helper pur** `resetSettings` et par `resetSolverSettings` du panneau (setters enregistreurs) remet
  `compactCards` à faux ; **rendu statique** de `SolverPane` (une seule mention « applies next solve », les trois
  réglages du solveur entre elle et « Display », les trois autres après, plages et gras) et de `SettingsModal`
  (panneau stocké rouvert onboarding fait, Setup sinon). `workerCount.test.ts` passe inchangé.
- ✅ **Vérification.** `grep -rn "localStorage.getItem(\"gs\.solver\|localStorage.getItem(\"gs\.debug" apps/renderer/src/lib`
  ne rend rien, et aucune clé de ces réglages n'est plus écrite hors `lib/settings.ts` dans `apps/renderer/src`.
  `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed (169)` (core), `Tests
  238 passed (238)` (desktop), `Tests  943 passed (943)` (renderer) ; `npm run lint` : `✖ 8 problems (0 errors, 8
  warnings)`, comme avant.
- ⏳ Sevih : lancer l'app pour voir les deux groupes du panneau Solver (le dépliant avancé remonté sous Result count),
  Échap, et la réouverture sur le dernier panneau. Laissé hors du lot : la note de pied du panneau Solver (« Changes
  are saved and apply on the next solve. », `SettingsModal.tsx`) dit encore « next solve » pour tout le panneau ; deux
  commentaires de `ResultsTable.tsx` citent « topN=1000 » en prose.

### 🏷️ Vocabulaire unifié et textes corrigés, sans rien déplacer (U1, G89) (2026-11-01)
- ✅ **Pourquoi.** Premier lot de la refonte décidée le 01/11 (U1 de `docs/ux-audit-2026-11-01.md`) : un mot par
  notion (glossaire 5.c) et les textes faux relevés par l'audit, sans déplacer aucun écran, contrôle ni réglage ; les
  onglets gardent leurs noms (renommage = U11).
- ✅ **Glossaire appliqué** (libellés, infobulles, `aria-label`, titres, états vides de `apps/renderer/src`) :
  « Exclude from solver » → **Never use** / **Never used — click to allow** (`screens/inventory/ItemDetail.tsx`, cartes
  de résultat et compactes de `design/ResultGearDetail.tsx`, « Never use EE » / « Never use talisman » sur la carte
  double, infobulle et badge ⊘ de `VirtualGearGrid.tsx`, « Select never used » de `ScrapCard.tsx`) ; « Exclude
  equipped gear » → **Hide equipped** (`FilterModal.tsx`) ; « Exclude equipped » des Options → **Don't take from…**
  (« Don't take from: N », `OptionsPanel.tsx`) ; « Get preset » / « Fetching… » → **Load reco** / « Loading reco… » et
  l'aide de la Library (`RightSidebar.tsx`, aide des talismans de `WeaponsAccessoriesPanel.tsx`, note de
  `lib/presets/optimize.ts`) ; « filter preset(s) » et l'en-tête « Presets » du modal de filtre → **Filter set(s)**
  (`FilterModal.tsx`, panneau et bouton « Save build + filter set » du Builder, compteur de Home, description
  d'Export) ; « Priority rank » / « Preset priority rank » / tri « Priority » → **Rank** (`BuildsScreen.tsx`,
  `PresetsScreen.tsx` ; l'identifiant interne du tri, `"priority"`, ne change pas) ; « +15 maxed » → **Singularity**
  (Home) ; « stage » / « level » du palier de base → **tier** (infobulle Transistone de la barre d'outils,
  `QUALITY_REACHABLE_HELP`, « base tier » du marqueur T+n). Les « LV n » des lignes de sous-stat restent : ils
  comptent tous les ticks (base + reforges), pas le palier de base.
- ✅ **Cartes de résultat vides.** Plus de « No item selected / Click a tile in the grid… » recopié de l'Inventory :
  chaque carte vide dit son slot, « No weapon in this build » (« No EE », « No talisman » dans la carte double), ou
  « No weapon yet » + « Solve, then pick a build in the table. » tant qu'aucun build n'est choisi
  (`BottomGearBand.tsx`, props `emptyLabel` / `emptyHint` de `ResultItemDetail`). L'Inventory garde son invite.
- ✅ **Equip build → Apply to snapshot (D8).** Bouton « Apply to snapshot → ‹héros› », dialogue « Apply this build to
  the snapshot? » qui dit en une phrase que seule la capture locale est réécrite, jamais le jeu, bouton « Apply » /
  « Applying… », relecture « Applied to snapshot » (`EquipBuildButton.tsx`, `App.tsx`). **Grisé d'avance** quand le
  jeu tourne : `applyBlockedReason(steam)` (`equip.ts`, pur) lit `steam.live`, le signal même du refus 409 du serveur
  (`steamPluginLive`, `api-handler.ts`), passé par App au Builder (`applyBlockedReason`) ; la raison est le `title`
  du bouton. Le refus après clic reste comme filet (le statut Steam est sondé, il peut retarder).
- ✅ **Textes faux ou périmés.** Les trois écrans vides « Arm capture and import… » (Builds, Presets, Builder) disent
  la phrase vraie : installer le plugin (Settings, en haut à droite), jouer jusqu'au lobby, l'import se fait seul ;
  l'état vide de la Worklist cite « + Worklist » (et celui de Presets) ; l'aide d'Options cite le mode de reforge,
  Maxed only et Transistone potential au lieu des « Reforged / Maxed-only » disparus ; le pied du Builder renvoie à
  « Settings › Solver › Worker threads » et « Settings › Debug › Solver fan-out logging » au lieu des clés brutes ;
  le bouton de l'en-tête s'appelle **Settings** (`aria-label`, infobulle qui liste les six panneaux, `Shell.tsx` ;
  l'invite vide de l'Inventory suit) — le panneau Setup garde son nom ; la note de pied Backup dit « saved builds,
  filter sets, preset heroes and local presets — never the captured gear » ; Sync game data décrit le téléchargement
  des tables publiées par outerpedia (le checkout local n'étant que le cas de développement).
- ✅ **Docs.** `wiki/Using-the-App.md` (chaque libellé renommé, Never use et le clic droit enfin documentés,
  « Settings » au lieu de l'icône d'engrenage, tier, Apply to snapshot grisé), `wiki/Getting-Started.md`,
  `wiki/FAQ.md`, `wiki/Home.md`, `README.md`, `docs/solver.md` et `wiki/Solver.md`, `docs/reference.md` et
  `wiki/Engine-Reference.md`, `docs/roadmap.md` et `wiki/Roadmap.md`, `docs/data-schema.md` et `wiki/Data-Schema.md`.
- ✅ **Tests.** `apps/renderer/test/compactCard.test.ts` attend les nouveaux libellés (« Never use », « Never used —
  click to allow », « Never use EE » / « Never use talisman », « No piece in this build ») et un nouveau cas vérifie
  l'état vide par slot, avec et sans build, compact ou non ; nouveau `apps/renderer/test/applyToSnapshot.test.ts` :
  le helper pur `applyBlockedReason` (bloqué si `live`, libre si fermé ou avant le premier sondage) et le rendu
  statique du bouton (libellé, `disabled` et raison en `title` quand le jeu tourne).
- ✅ **Vérification.** `grep -rn "Exclude from solver\|Exclude equipped\|Get preset\|filter preset\|Priority rank\|Arm
  capture\|Add to worklist\|Equip build\|override via gs\." apps/renderer/src wiki` ne renvoie plus que 12 lignes de
  commentaire de code, qui parlent du type `FilterPreset` et de ses clés de stockage (aucune clé `gs.*` renommée) ;
  la même recherche élargie (« Excluded from (the )?solver », « Get [Pp]reset », « [Ff]ilter preset », « Sort:
  Priority », « Equip this build », « Equipped build », « Enable gs\. », « +15 maxed », « gear icon », « Select
  excluded »), lignes de commentaire exclues, est **vide**. `npm run typecheck` vert (dernière ligne `> tsc
  --noEmit`) ; `npm test` : `Tests  169 passed (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  925
  passed (925)` (renderer) ; `npm run lint` : `✖ 8 problems (0 errors, 8 warnings)`, comme avant.
- ⏳ Sevih : lancer l'app pour voir les libellés en place, et le grisé de « Apply to snapshot » jeu ouvert. Laissé
  hors du lot, à trancher : « Apply locally » / « Apply all » de la Worklist (le glossaire bannit « Apply locally »
  mais U1 ne les nommait pas, et ils restent actifs jeu ouvert) ; le statut d'Import de Backup (« Imported N builds and
  M presets », un texte qui cite un résultat) ; « No item selected » de l'Inventory, gardé comme demandé.

### 🧭 Audit UX : répartition des écrans, parcours et savoir dupliqué, rapport sans code (G88) (2026-11-01)
- ✅ **Pourquoi.** Demande de Sevih du 01/11 : « objectivement c'est le bazar, on ne sait pas par où prendre le truc,
  même moi je galère à l'utiliser efficacement », et « il y a probablement pas mal de connaissance dupliquée ». Avant
  toute refonte, un audit : nouveau `docs/ux-audit-2026-11-01.md`, **aucune** ligne de code ni de doc existante
  modifiée (ni `wiki/`, ni `docs/solver.md`) ; l'audit code G82 (`docs/audit-2026-10-31.md`) est cité, pas refait.
- ✅ **Méthode.** Lecture du manuel (`wiki/Using-the-App.md`, `wiki/Getting-Started.md`), de `docs/architecture.md`,
  `docs/solver.md` § 4, `App.tsx`, `screens/**`, `design/**` (Settings et Shell compris), `lib/storage/*`,
  `docs/todo.md` et G82 ; application non lancée (ce qui dépend d'Electron est marqué « à confirmer »). Chaque
  affirmation renvoie à un `fichier:ligne` ou au manuel ; un échantillon a été recontrôlé à la rédaction.
- ✅ **Contenu.** (1) Inventaire : **43 tableaux, 469 lignes**, couvrant les **6 onglets sur 6** (Home, Inventory,
  Builds, Presets, Builder, Worklist) et les **6 panneaux de Settings sur 6** (Setup, Solver, Data, Backup, Debug,
  Logs), plus modales, toasts et dialogues, avec pour chaque contrôle son usage (« Quand »), son accès et sa
  persistance. (2) Quatre parcours chiffrés en onglets et en clics (installation, session, presets partagés,
  entretien). (3) Seize cas de savoir dupliqué, dont « preset » qui nomme cinq choses, « priority » poids ou rang, les
  poids du Builder écrits seulement au changement de héros et relus par Presets au montage, les rangs par défaut posés
  seulement à l'ouverture de Builds, la perte de Presets qui compare un build projeté à des jets réels, et un registre
  des 32 clés `gs.*`. (4) Huit raisons du « par où prendre le truc ». (5) Navigation cible à cinq onglets par tâche
  (Heroes, Optimizer, Presets, Worklist, Gear ; Home dissous dans Gear), recommandée, et une variante conservatrice à
  six onglets renommés ; maquettes ASCII, glossaire, carte des états, **quatorze lots** U1 à U14 ordonnés (les cinq
  premiers ne déplacent aucun écran). (6) **Quatorze décisions** avec une recommandation chacune.
- ✅ **Vérification.** Aucun code touché ; `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` :
  `Tests  169 passed (169)` (core), `Tests  238 passed (238)` (desktop), `Tests  919 passed (919)` (renderer) ;
  `npm run lint` : `✖ 8 problems (0 errors, 8 warnings)`, comme avant. Aucun item de `docs/todo.md` n'est clos par ce
  lot.
- ⏳ Sevih : répondre aux décisions D1 à D14 de la section 6 (surtout D2 variante A ou B, D3 Solve CP sans poids, D4
  poids persistants, D7 sauvegarde complète), corriger la colonne « Quand » là où ton usage diffère, puis lancer U1.

### 🏷️ Carte de preset : icône + valeur sous les tuiles, colonne qualité entre tuiles et Reference, infobulles Score / Dmg / DmgS (G87) (2026-11-01)
- ✅ **Pourquoi.** Retour de Sevih du 01/11 sur la carte de preset après G86 : le label texte sous chaque tuile
  (« ATK 1380 ») n'apprend rien sur l'arme (toutes ont l'ATK plat en première main) ni sur les armures et l'EE ; le
  bloc Quality / Offensive / Defensive allongeait la colonne des pièces ; le nom du héros de référence apparaissait
  deux fois (sélecteur Reference + ligne) ; Score / Dmg / DmgS n'étaient expliqués nulle part.
- ✅ **Règle.** `presetTileMain(slot, mains)` dans `apps/renderer/src/lib/presets/presetQuality.ts` (pure) : arme →
  la première main qui n'est pas `stat === "atk"` sans `percent` (null s'il n'y en a pas), accessoire et talisman
  (`ooparts`) → leur première main, tête / torse / gants / bottes / EE → null même avec des mains. Le paramètre est
  typé `GearSlot`, qui contient déjà `"exclusive"` (le `GearSlot | "exclusive"` du lot serait redondant).
- ✅ **Carte.** `PresetsScreen.tsx` : sous chaque tuile, `TileMain` rend `StatIcon` 14 px + `value` en `text-[11px]`
  (`title` = tous les labels joints par « · »), à la place du label ; la case EE perd sa ligne de main, le nom du set
  reste sous les armures. Une pièce de slot inconnu (rangée du bas) n'a plus de ligne de main, la règle étant par slot.
  `PresetSummary` sort de `PresetPieces` et devient une colonne `shrink-0` entre la grille et la colonne Reference /
  Associated dans le même `xl:flex-row` (empilée entre les deux sous xl), contenu et `title` inchangés. `HeroLine`
  prend `nameAbove` : posé seulement sur la ligne de référence d'une carte de preset du jeu, il retire le nom et le
  `w-56` (le bloc se réduit au portrait) ; la carte d'un preset local n'a pas de `HeroSelect` au-dessus de sa
  référence, elle garde donc le nom (sinon il n'apparaîtrait nulle part) — écart volontaire au texte du lot, qui
  supposait le sélecteur partout. Les associés gardent portrait + nom, la phrase « no priority set for ‹héros› » ne
  bouge pas. `Metric` (qui avait déjà un `title?` depuis G86) ajoute `cursor-help` quand un `title` est posé ; Score,
  Dmg et DmgS reçoivent les trois textes du lot (`SCORE_TITLE`, `DMG_TITLE`, `DMGS_TITLE`).
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (ligne sous les tuiles, colonne qualité, infobulles, portrait seul
  sur la référence), `wiki/Using-the-App.md` (ligne sous les tuiles, infobulles). Aucun item de `docs/todo.md` ne s'y
  rapportait.
- ✅ **Tests.** `apps/renderer/test/presetQuality.test.ts` (+4 cas `presetTileMain`) : arme ATK plat + ATK% → l'ATK% ;
  arme ATK plat seul (ou sans main) → null ; accessoire et talisman → première main ; helmet / armor / gloves / boots /
  exclusive → null avec des mains. Le point 3 (nom retiré sur la référence) est vérifié par lecture du rendu de
  `HeroLine` et de ses trois appels (seul celui de la référence d'une carte du jeu passe `nameAbove`), sans test de
  rendu statique. `npm run typecheck` vert (dernière ligne `> tsc --noEmit`) ; `npm test` : `Tests  169 passed (169)`
  (core), `Tests  238 passed (238)` (desktop), `Tests  919 passed (919)` (renderer) ; `npm run lint` :
  `✖ 8 problems (0 errors, 8 warnings)`, comme avant.
- ⏳ Coup d'œil de Sevih sur une carte réelle (icônes sous les tuiles, colonne qualité entre tuiles et Reference en xl
  et empilée en dessous, portrait seul sur la référence).

### 🎖️ Qualité du preset sur 138 et grades du +15 offensif / défensif sur la carte de preset (G86) (2026-11-01)
- ✅ **Pourquoi.** Demande de Sevih du 01/11 : chaque pièce a déjà une qualité sur 23 ; la carte d'un preset doit
  montrer la qualité du preset sur 6 × 23 = 138 et les grades du roll +15 (Singularity) des pièces offensives (arme,
  accessoire) et défensives (tête, torse, gants, bottes), en trois lignes.
- ✅ **Modèle.** Nouveau module pur `apps/renderer/src/lib/presets/presetQuality.ts`. `presetQuality(pieces)` somme
  les `current` de `gearPieceQuality` (`lib/quality.ts`, inchangé) sur les six slots arme, accessoire, tête, torse,
  gants, bottes — pièce manquante ou slot vide = 0, talisman / EE / slot inconnu jamais comptés — et rend
  `{ current, max, investedMax, counted }` : `max` = `PRESET_QUALITY_MAX`, calculé (6 slots × (14 + reforges d'un 6★
  + bonus d'ascension, lus dans `DEFAULT_RULES.reforge`) = 138), dénominateur FIXE pour que deux presets se comparent
  sur la même échelle ; `investedMax` = somme des `max` des pièces notées (le cap de l'investissement actuel) ;
  `counted` = pièces notées. `presetRolls(pieces)` rend `offensive` = [weapon, accessory] et `defensive` = [helmet,
  armor, gloves, boots], une entrée par slot même sans pièce, avec `grade` / `color` tirés par `singularityGrade`
  (`design/ResultGearDetail.tsx`) de la desc de l'entrée `source: "singularity"` de `piece.main`, et son `name` ; tout
  à null pour une pièce non ascendée ou un slot absent. Le classement offensif / défensif se fait par slot, pas par nom
  d'option.
- ✅ **Carte.** `PresetsScreen.tsx` : `PresetPieces` rend sous la grille (même colonne, `w-max`) un `PresetSummary` de
  trois `Metric` — « Quality » `X / 138` (« — » sans pièce notée ; title « Sum of the six pieces' rolled ticks vs
  6 × 23 (ascended + fully reforged). Cap for the current investment: Y. »), « Offensive » `S / A` et « Defensive »
  `A / B / C / S` (`RollGrades` : un « – » par pièce sans grade, chaque lettre colorée en style inline comme le grade
  compact ; title « Weapon S (‹option›) · Accessory: no +15 roll »). `Metric` accepte désormais une valeur `ReactNode`
  et un `title` optionnel (les métriques des lignes de héros ne changent pas). Les presets locaux ont les mêmes lignes ;
  un preset vide reste replié, les lignes ne se rendent que carte ouverte.
- ✅ **Docs.** `docs/solver.md` et `wiki/Solver.md` (disposition de l'onglet Presets), `wiki/Using-the-App.md` (une
  phrase sur les trois lignes). Aucun item de `docs/todo.md` ne s'y rapportait.
- ✅ **Tests.** `apps/renderer/test/presetQuality.test.ts` (7 cas) : `PRESET_QUALITY_MAX` = 138 ; six pièces fabriquées
  (ticks et reforges connus) → `current`, `investedMax`, `counted` attendus ; un slot manquant et un slot vide comptent
  0 ; un talisman et une EE glissés dans la liste ne changent rien ; `presetRolls` : ordre des slots, grade et couleur
  d'une desc `<color=#ff0>S+</color> …`, `name` repris, null pour une pièce non ascendée et pour un slot absent.
  Typecheck des trois workspaces vert (dernière ligne `> tsc -p . --noEmit && tsc -p tsconfig.test.json`) ; tests :
  `Tests  169 passed (169)` (core), `Tests  915 passed (915)` (renderer), `Tests  238 passed (238)` (desktop) ;
  `eslint .` : `✖ 8 problems (0 errors, 8 warnings)`, comme avant. Les commandes ont été lancées par workspace : le
  `package.json` racine du working tree n'exposait pas les scripts au moment de la vérification.
- ⏳ Coup d'œil de Sevih sur une carte réelle (alignement des trois lignes sous la grille, couleurs des grades).

### 📏 Cartes compactes à la hauteur de leur contenu, sans étirement de rangée (G85) (2026-10-31)
- ✅ **Pourquoi.** Retour de Sevih du 31/10 après G84 : en compact, les cartes de la bande étaient beaucoup trop
  hautes. La bande (`flex-wrap`, puis grille à partir de 1232 px) gardait `align-items` / `align-content` à stretch
  sous un parent `min-h-0 flex-1 overflow-y-auto` (`BuilderScreen.tsx`), et chaque carte portait `h-full` : dans une
  rangée, toutes prenaient la hauteur de la plus haute (la carte double EE + talisman tirait toute la première
  rangée), et en `flex-wrap` les lignes se partageaient la hauteur libre du parent.
- ✅ **Comment.** `BottomGearBand.tsx` : la racine compacte reçoit `items-start content-start` (flex-wrap et grille :
  les cases ne s'étirent plus, les lignes ne se partagent plus la hauteur libre). `ResultGearDetail.tsx` : `CardShell`
  prend une prop `fill` qui seule pose `h-full` — `ResultItemDetail` passe `fill={!compact}`, `ResultPairDetail`
  `fill={false}` — et l'état vide « No item selected » ne porte `h-full` qu'en non compact. Le `flex-1
  overflow-y-auto` du corps de `ResultItemDetail` et le `grow` de la cellule du bas de `ResultPairDetail` restent : sans
  hauteur imposée ils n'ont plus d'effet en compact, le premier sert toujours la carte non compacte, et le second
  relève de G84, hors périmètre. Bande non compacte (huit `w-80`, `h-full`, seuil 1616 px), largeur `w-56`, seuil
  1232 px, ordre `COMPACT_GEAR_GRID` et contenu des cartes inchangés. Docs : demi-phrase « à la hauteur de son
  contenu » dans le paragraphe « Mode compact » de `docs/solver.md` et de `wiki/Solver.md`. `docs/todo.md` : aucun
  item.
- ✅ **Tests.** `apps/renderer/test/compactCard.test.ts` (27 → 30) : bande compacte, racine avec `items-start` et
  `content-start`, aucun des sept `aside` en `h-full` ; bande non compacte, racine sans `items-start`, les huit
  `aside` en `h-full` ; `ResultItemDetail` sans pièce : `h-full` absent en compact, présent en non compact.
  `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  908 passed (908)` (renderer ; core 169,
  desktop 238) ; `npm run lint` : `✖ 8 problems (0 errors, 8 warnings)`, comme avant.
- ⏳ À voir par Sevih dans l'app : la bande compacte au-dessus et en dessous de 1232 px (chaque carte à sa hauteur,
  rangées alignées en haut), et la bande non compacte inchangée.

### 🃏 Carte compacte EE + talisman fusionnée, passif du talisman masqué en compact (G84) (2026-10-31)
- ✅ **Pourquoi.** Demande de Sevih du 31/10, suite de G79 : en compact, l'EE (ni main ni effets) et le talisman (court)
  tiennent dans une seule carte, et le passif multi-paliers du talisman, affiché en lignes tronquées, prenait de la
  hauteur pour rien ; il se cache comme les effets de l'EE et reste lisible au survol. La carte non compacte et les
  huit cartes `w-80` ne bougent pas.
- ✅ **Passif en `title`.** `ResultGearDetail.tsx` : `visiblePassiveTiers` (paliers visibles : tous, moins le palier de
  base une fois son amélioration non additive débloquée — la logique qui vivait en ligne dans le corps) et
  `compactPassiveTitle` (exporté : paliers visibles, actifs d'abord, sans balises, joints par « · »). En compact,
  `ResultGearDetailBody` ne rend plus le bloc du passif et le `title` du nom devient `nom complet\npassif` ; les
  effets Singularity restent rendus. Non compact : inchangé, via `visiblePassiveTiers`.
- ✅ **Carte double.** Le conteneur de `ResultItemDetail` sort en `CardShell` (même bordure, fond, arrondi, colonne) et
  son pied compact en `CompactExcludeFooter` (libellés d'origine ; avec `what`, « Exclude EE from the solver » /
  « EE excluded from the solver — click to include »). `ResultPairDetail({ top, bottom, game, compact: true })` empile
  deux `ResultPairCell` (`piece`, `equippedChar`, `fromPresets`, `excluded`, `onToggleExclude`, `addedTicks`,
  `transistoneTicks`, `emptyLabel`) dans un `CardShell` `w-56`, séparées par un filet `border-t border-white/8` ;
  chaque cellule rend `ResultGearDetailBody` compact puis son action exclure (nommée « EE » ou « talisman » d'après le
  slot), ou son `emptyLabel` (« No EE » / « No talisman ») sans action ; la cellule du bas prend la hauteur restante.
- ✅ **Bande compacte.** `BottomGearBand.tsx` : `COMPACT_GEAR_GRID` (exporté) = weapon, [exclusive, talisman], helmet,
  armor, accessory, gloves, boots — sept cellules, la grille garde quatre colonnes (4 + 3). Le calcul par slot
  (gemmes recommandées, porteur, presets, exclusion, ticks) passe dans `cardOf(slot)`, partagé par les cartes simples
  et les deux cellules de la carte double (`pairCell` y ajoute `toUiPiece`). Non compact : huit `GearCard` dans
  l'ordre de `GAME_GEAR_GRID`, comme avant. Docs : `docs/solver.md` et `wiki/Solver.md` (mode compact : carte double,
  sept cellules, passif en `title`), `wiki/Using-the-App.md` (phrase des cartes compactes). `docs/todo.md` : aucun item.
- ✅ **Tests.** `apps/renderer/test/compactCard.test.ts` (19 → 27) : `compactPassiveTitle` (ordre actifs d'abord,
  balises retirées, palier de base masqué par son amélioration) ; talisman à passif multi-paliers : en compact, texte
  du passif absent du corps et porté par le `title` du nom, en non compact toujours affiché ; `ResultPairDetail` : un
  seul `aside` `w-56`, les deux noms (« EE », « Charm »), deux actions aux `aria-label` distincts, l'état vide d'un côté
  sans action ; la bande montée en rendu statique (`BottomGearBand`, build fabriqué de huit pièces, `GameData` minimal,
  reforge « disable ») : sept `aside` en compact dont la carte double en deuxième (EE au-dessus du talisman), huit en
  non compact, plus l'ordre de `COMPACT_GEAR_GRID`. `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` :
  `Tests  905 passed (905)` (renderer ; core 169, desktop 238) ; `npm run lint` : `✖ 8 problems (0 errors, 8
  warnings)`, comme avant.
- ⏳ À voir par Sevih dans l'app : la bande compacte à 1232 px et plus (la carte double rend la première rangée plus
  haute, les autres cartes s'étirent par `h-full`) et le survol du nom du talisman.

### 📜 Journal et statut dans un onglet « Logs » de Settings, bandeau retiré (G83) (2026-10-31)
- ✅ **Pourquoi.** Demande de Sevih du 31/10 : le bandeau sous l'en-tête (« Capture plugin installed — … Show log (6) »)
  et le journal qu'il dépliait servaient surtout au débogage et prenaient une ligne sur tous les écrans.
- ✅ **Bandeau retiré.** Le bloc `{(status || log.length > 0) && …}` d'`App.tsx` disparaît avec `logOpen` ; l'écran
  courant reprend la hauteur (commentaire « Fixed height » ajusté). Le pied de Settings garde `status` comme avant.
- ✅ **Journal unique et borné.** `lib/log/appLog.ts` (pur) : `stampLine(message, at)` → `[HH:MM:SS] message`,
  `appendBounded(lines, batch, max)` (les `max` dernières, même tableau pour un lot vide), `APP_LOG_MAX = 500`.
  `pushLog` vide son tampon par frame via `appendBounded` ; `report(message)` fait `setStatus` + `pushLog(stampLine(…))`,
  et tous les statuts d'App y passent (y compris `onStatus` des panneaux Settings : Data, Backup, Setup) ; `setStatus("")`
  ne journalise rien. Les lignes d'installation du plugin restent telles quelles (préfixées par le backend), mais
  l'installation ne vide plus le journal à son début (il garde l'historique de la session, borné) ; « see log. » devient
  « see Settings › Logs. ». `refreshInventory` rend le message qu'il a journalisé (le suiveur de snapshot l'ignore).
- ✅ **Toasts.** `announce` = `report` + `notify` avec le même texte : plugin installé / échec / erreur réseau, lancement
  par Steam demandé ou impossible, import manuel OK / échoué, fin de synchro (`describeDataSync`), synchro de lancement
  indisponible / en erreur, et « Game data updated · … » (le statut du ré-import). « Syncing game data… » et les statuts
  de l'import automatique ou du suivi Steam vont au journal seulement.
- ✅ **Onglet Logs.** `design/settings/LogsPane.tsx` (props `lines`, `onClear`) : en-tête « Logs (n lines) », « Copy »
  (`navigator.clipboard.writeText`, « Copied » deux secondes), « Clear » (`clearLog`), puis `LogView` (sa zone `max-h`
  défile) ou « No log lines yet. ». Rail de `SettingsModal` : « Logs » après « Debug », icône `IconLog` (liste), note de
  pied « Kept for this session only. » ; props `log` et `onClearLog` reçues d'App. Commentaires « status bar » de
  `SettingsModal.tsx` et `BackupPane.tsx` mis à jour ; `docs/reference.md` (arbre) gagne `lib/log/`. Wiki inchangé
  (`grep` : aucune page ne cite le bandeau ni « Show log »).
- ✅ **Tests.** `appLog.test.ts` (format, zéro-padding, minuit ; concaténation sous la borne, `max` dernières au-delà,
  même tableau pour un lot vide) et `logsPane.test.ts` (rendu statique, 0 et 3 lignes). `grep -n "Show.*log"
  apps/renderer/src` ne rend plus rien. `npm run typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  897
  passed (897)` (renderer ; core 169, desktop 238) ; `npm run lint` : `✖ 8 problems (0 errors, 8 warnings)`, comme avant.
- ⏳ À voir par Sevih en jeu : rendu de l'onglet Logs, Copy dans le shell Electron (pas de repli `execCommand`, comme
  demandé) et les toasts d'une installation du plugin. Hors périmètre, laissé : le commentaire de `BuildsScreen.tsx`
  (~l. 1079) parle encore d'une « status bar » qui apparaît et disparaît.

### 🔍 Audit du code : rapport bugs / perf / nettoyage et corrections sûres (G82) (2026-10-31)
- ✅ **Pourquoi.** Demande de Sevih du 31/10 : passer le code en revue pour les bugs, les lenteurs et le nettoyage,
  sans fonctionnalité nouvelle ; un rapport classé de tout ce qui est trouvé, puis seulement les corrections sûres.
- ✅ **Rapport.** `docs/audit-2026-10-31.md` : 102 constats (31 bugs, 12 perf, 59 nettoyage), une ligne chacun avec
  `fichier:ligne`, symptôme, correction proposée, risque et `Fait` ; 26 corrigés ici, 76 laissés avec le pourquoi.
  Lecture intégrale du périmètre (solveur, core, écrans Builder / Builds / Inventaire, stockage, desktop), graphe
  d'imports tests compris pour les exports morts, `docs/architecture.md` et `docs/solver.md` confrontés au code. Les
  bugs du solveur sont reproduits par scripts jetables et **non corrigés** (ils changent un score, un ordre, un CP ou
  une allocation de gemmes) : prune de dominance CP faux avec un MIN de stat (B1), réallocation crit du mode CP qui
  repasse à l'ordre linéaire et perd du CP (B2), seuil `CRC_OVERSHOOT_CEIL = 102` qui rate les gemmes crit < 3 % (B3),
  prune de budget qui casse des sets formables quand « Allow broken sets » est éteint (B4), arrondi d'`allocateComboBudget`
  sur racines exactes (B6). Côté app, en attente de décision : course entre le pliage du journal d'équipement et le
  snapshot du lobby (B9), `refreshInventory` sans `try/catch` (B15), Restore pendant une solve (B16), art masqué à
  vie après un 404 (B17), re-rendu d'App toutes les 5 s par le poll Steam (P1).
- ✅ **Bugs corrigés (test rouge avant, vert après).** `steam-capture.ts` `writePluginConfig` : remplacements par
  fonction, un `$` dans le chemin de capture ne corrompt plus `OutDir` (`steam-linux.test.ts`, +1) ; `transfer.ts`
  `applyBackup` : les écrans montés sont prévenus même si une écriture échoue à mi-chemin (quota), sinon leur sauvegarde
  suivante effaçait les builds importés (`transfer.test.ts`, +1) ; `savedBuilds.ts` `loadSavedBuilds` : une entrée
  cassée est écartée seule au lieu de vider tous les builds (que la sauvegarde suivante effaçait) (`savedBuilds.test.ts`,
  +1). Sans test (course) : `statSync(f, { throwIfNoEntry: false })` au lieu d'`existsSync` + `statSync` dans
  `equip-events.ts` et `api-handler.ts` (plus de 500 si le fichier disparaît entre les deux).
- ✅ **Lint.** 5 avertissements « setState synchronously within an effect » corrigés mécaniquement (remise à jour
  pendant le rendu, comparée à la valeur vue) : `App.tsx` (`builderMounted`), `RankInput.tsx`, `SettingsModal.tsx`
  (onglet à l'ouverture), `HeroSelect.tsx`, `PromptDialog.tsx`. Les 8 restants et les 7 `eslint-disable` sont justifiés
  un par un dans le rapport (N1 à N16) ; celui de `FilterModal.tsx` est laissé exprès, `docs/todo.md` protégeant le
  re-seed du brouillon.
- ✅ **Nettoyage.** `SlotGlyph` et `StarRow` (jamais importés) retirés d'`EquipmentIcon.tsx` ; `displayNameOf` de
  `BuildsScreen.tsx` remplacé par celui de `builder/heroName.ts` (identique) et ré-export `FinalStats` inutile retiré ;
  `export` retiré de `variantSignature`, `CRC_GEM_CAP`, `REROLL_TOP_STAGE` ; commentaires périmés corrigés
  (`orchestrator.ts` : origine de `poolSizes`, `onerror` du worker d'estimation ; `gems.ts` : clé `critRate` ;
  `BuilderScreen.tsx` : doc d'`Empty`). Docs : `architecture.md` (cache de données en prod, `precomputeContext`,
  `computeFinalStatsFromPrefix`), `solver.md` (21 actions, slot de partition, Cancel, origine des `poolSizes`, durée),
  `reference.md` (18 tests pour `transfer.test.ts`, item retiré de `docs/todo.md`).
- ✅ **Vérification.** `npm run typecheck` : vert (`tsc --noEmit`, sortie 0) ; `npm test` : avant core 169, desktop
  237, renderer 888 (1 294) ; après core `Tests  169 passed (169)`, desktop `Tests  238 passed (238)`, renderer
  `Tests  890 passed (890)` (1 297) ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)` avant,
  `✖ 8 problems (0 errors, 8 warnings)` après. Perf : aucun gain appliqué, faute de mesure avant/après dans l'app ;
  deux mesures jetables citées au rapport (P4 : 14,5 ns par `computeCheapRatings` ; P9 : filtres répétés négligeables,
  0,018 contre 0,007 ms sur 1 500 pièces).
- ⏳ Le correctif du worker d'estimation recréé après une erreur (B13) a été retiré : `orchestratorFlow.test.ts` fixe
  sa réutilisation (une erreur non rattrapée ne tue pas un worker Chromium) ; à trancher. Les bugs du solveur B1 à B4
  et B6 sont à prendre en lots dédiés, chacun avec un test prouvé contre les données du jeu. Les points app B9, B15 à
  B19 et P1 à P3 demandent une décision ou une mesure dans l'app.

### 🗂️ Presets : « Expand all » / « Collapse all » dans la barre (G81) (2026-10-31)
- ✅ **Pourquoi.** Demande de Sevih du 31/10 : sur l'onglet Presets, chaque carte s'ouvrait et se fermait une à une
  (chevron ▸ de l'en-tête, état local `useState(!row.empty)` de `PresetCard`) ; avec une trentaine de presets, rien ne
  permettait à l'écran d'agir sur toutes les cartes.
- ✅ **Modèle.** Nouveau module `apps/renderer/src/lib/presets/cardOpen.ts` (voisin plutôt que `presetRows.ts`, qui
  reste le modèle des lignes) : `CardOpenCommand` (`{ open, gen }`), `cardOpen(forced, local, defaultOpen)` — le clic
  propre de la carte s'il date de la génération de la dernière commande (`local.gen === (forced?.gen ?? 0)`), sinon la
  commande, sinon le défaut (preset vide fermé) —, `forceCards(prev, open)` (commande suivante, génération + 1) et
  `initialCardCommand()` (aucune commande ; initialiseur paresseux du `useState`, fonction pour qu'un test puisse
  semer une commande). État dérivé à chaque rendu, sans `useEffect`.
- ✅ **Écran.** `PresetsScreen.tsx` tient `forced` et le passe à chaque `PresetCard`, du jeu comme locales ; dans la
  carte, `open = cardOpen(forced, choice, !row.empty)` et le chevron pose `choice = { open: !open, gen: forced?.gen ?? 0 }`
  (`aria-expanded` inchangé). Une carte rouverte à la main après « Collapse all » reste ouverte ; le « Collapse all »
  suivant la referme. Dans la barre, après le groupe `Sort` et avant `Clear`, deux boutons texte « Expand all » /
  « Collapse all » (`h-6`, `text-[11px]`, `text-zinc-400 hover:text-zinc-200`, `title` « Open every preset card
  (in-game and local) » / « Close every preset card »), qui posent `forceCards(f, true|false)` : toutes les cartes,
  filtrées ou non. Commentaire d'en-tête de l'écran complété.
- ✅ **Docs.** `wiki/Using-the-App.md` (puce « Expand all / Collapse all » sous le filtre et le tri de l'onglet
  Presets) ; `docs/reference.md` (arbre `lib/presets/`, ligne de `PresetsScreen.tsx`, table des tests). Aucun item de
  `docs/todo.md` ne s'y rapportait.
- ✅ **Tests.** `apps/renderer/test/presetCardOpen.test.ts` (9) : `cardOpen` (sans commande ni clic → défaut ; commande
  `open: false` sans clic → fermé ; clic de la même génération gagne ; clic d'une génération passée cède à la nouvelle
  commande ; clic sans commande, génération 0, gagne sur le défaut), `forceCards` ; puis l'écran entier en
  `renderToStaticMarkup` sur un preset garni et un vide (monter `PresetsScreen` passe sans peine, `game: null` et un
  `localStorage` en mémoire) : les deux boutons et leurs `title`, un seul `aria-expanded="true"` sans commande, deux
  avec `forceCards(null, true)` = `{ open: true, gen: 1 }` (la fonction même des boutons) semée via un mock partiel de
  `initialCardCommand`, aucun avec Collapse all. Le clic manuel après une commande n'est couvert que par `cardOpen`
  (un rendu statique ne clique pas). `npm run typecheck` : vert (`tsc --noEmit`, sortie 0) ; `npm test` : renderer
  `Tests  888 passed (888)` (78 fichiers), desktop 237, core 169 ; `npm run lint` : `✖ 13 problems (0 errors, 13
  warnings)`, comme avant.
- ⏳ Sevih : essai à l'œil dans l'app (Expand all, Collapse all, une carte rouverte à la main puis un nouveau Collapse
  all ; cartes locales comprises).

### 🏷️ Builder : bonus +15 en libellé court sur la carte compacte (DS DMG+, vs Fire DMG-, grade) (G80) (2026-10-31)
- ✅ **Pourquoi.** Demande de Sevih du 31/10, suite de G79 : sur la carte compacte, l'option Singularity (le bonus +15,
  effet `source === "singularity"`) porte toujours `name` ET `desc` (`packages/core/src/parse.ts`), donc
  `compactEffect` la rendait en texte, son nom long tronqué (« Increased DMG within Dim… ») : ni le gain ni la
  condition lisibles.
- ✅ **Libellé court.** `singularityShortLabel(name)` (pure, exportée, `apps/renderer/src/design/ResultGearDetail.tsx`) :
  table de motifs sur le nom, insensible à la casse et aux espaces de bord — `DMG Increase to target` → `DMG+`,
  `Reduced DMG Taken from targets` → `DMG-`, `DMG Increase vs <E>` → `vs <E> DMG+`, `Reduced DMG Taken vs <E>` →
  `vs <E> DMG-` (Fire, Water, Earth, Light, Dark), les trois « within Dimensional Singularity » → `DS DMG+`, `DS DMG-`,
  `DS Ult DMG+` ; tout autre nom → `null`. La table `data/derived/singularity-options.json` (229 lignes) compte en
  fait 15 noms distincts (l'énoncé disait 30), tous couverts.
- ✅ **Grade.** `singularityGrade(desc)` (pure, exportée) : la lettre de tête de la `desc` (`C`, `B`, `A`, `S`, `S+`) et
  la couleur de sa balise `<color=#…>` (relevé de la table : C `#27D054`, B `#0EA8F5`, A `#F5340E`, S `#b266ff`, S+
  `#ff00ff`) ; `null` sans grade en tête.
- ✅ **Rendu.** `compactEffect` rend `{ kind: "short", grade, label, stat, value, title }` quand le nom est reconnu
  (valeur signée comme avant, `title` = `desc` sans balises) ; sinon les branches `stat` et `text` sont inchangées. Sur
  la ligne des effets compacte : grade en gras dans sa couleur, `StatIcon` 14 px, libellé court (tronqué au besoin),
  valeur — `S+ [icône] DS DMG+ +12%`. Une option de réduction garde la valeur signée d'aujourd'hui (`DMG- +20%`, la
  donnée est positive). Carte non compacte, Inventaire, passive du talisman et EE inchangés.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (mode compact) et `wiki/Using-the-App.md` (Builder).
- ✅ **Tests.** `apps/renderer/test/compactCard.test.ts` (12 → 19 tests) : `singularityShortLabel` sur les 15 noms (cinq
  éléments dans les deux sens, trois DS, deux inconditionnels dont l'espace final), casse et espaces tolérés, nom
  inconnu / vide / `null` → `null` ; `singularityGrade` sur C, B, S+, une `desc` sans grade en tête et `null` ;
  `compactEffect` → `short` (DS DMG+ en S+, vs Fire DMG- en C) et toujours `text` pour un nom non reconnu ; rendu
  serveur compact d'un effet DS : texte visible `S+DS DMG++12%` (spans frères sans espace, l'icône sans texte), pas de
  « Increased DMG within », `title` sans balises, `color:#ff00ff` sur le grade. `npm run typecheck` : `tsc --noEmit`
  sans erreur dans les trois workspaces ; `npm test` : dernière ligne `Tests  879 passed (879)` (renderer ; les deux
  autres workspaces : 169 et 237) ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, les 13 d'avant, aucun
  dans les fichiers touchés.
- ⏳ **À Sevih.** Coup d'œil en jeu réel sur une carte compacte d'une pièce Singularity (grade lisible sur le fond,
  largeur `w-56` suffisante pour `S+ vs Water DMG- +100%`). Aucun item de `docs/todo.md` ne s'y rapportait.

### 🗜️ Builder : mode compact des cartes de résultat resserré, sans icône de pièce, gemmes en icônes, stats sur deux colonnes, actions rapides (G79) (2026-10-31)
- ✅ **Pourquoi.** Demande de Sevih du 31/10 : la carte compacte (Settings › Solver › « Compact result cards ») restait
  trop haute pour comparer les huit cartes d'un coup. Tout se joue sur le chemin `compact === true` de
  `ResultItemDetail` / `ResultGearDetailBody` (`apps/renderer/src/design/ResultGearDetail.tsx`).
- ✅ **En-tête sans icône.** `EquipmentIcon` disparaît de la carte compacte ; à droite du nom (couleur de rareté ou
  dégradé Singularity inchangés, cadenas et portrait du porteur conservés), en mono 11 px : `+N` (enhance, toujours,
  `+0` compris), `T<n>` si breakthrough, `N★`. Le ou les mains passent sur une ligne pleine largeur (icône + valeur,
  deux mains côte à côte, une moitié chacune). L'EE n'a plus de ligne d'icône du tout (pas de main).
- ✅ **Substats 2 × 2.** `CompactSubCell` : icône 16 px + valeur, grille `grid-cols-2` dans l'ordre de `piece.subs`
  (ligne par ligne). Plus de badge LV, de `+n` ni de `T+n` à l'écran : tout passe dans le `title` par
  `compactSubTitle(s, added, transistone)` (« LV 5 (4 + 1) · Attack% · T+1 »). La teinte de la valeur garde l'indice
  (`compactSubTone`) : cyan si des ticks projetés y entrent, violet si c'est la Transistone, cyan prime si les deux.
  Choix fait sur un point que l'énoncé laissait ouvert : une ligne au cap de 6 ticks reste ambre SAUF si des ticks
  projetés ou Transistone y entrent (le projeté prime, c'est lui qu'on veut voir d'un coup d'œil). La branche
  compacte de `SubstatRow` est retirée, sa branche non compacte n'a pas changé.
- ✅ **Gemmes.** `CompactGemRow` : une ligne de cinq icônes 20 px (`/img/items/TI_GEM_<type>_<level>.webp`), socket
  vide en carré pointillé, verrouillé avec le cadenas SVG, `title` « Lv n · <stat> <valeur> » / « Empty gem slot » /
  « Locked — unlocks at enhance +5 ». `GemPanel` n'est pas touché (le SVG du cadenas est recopié plutôt que factorisé
  pour laisser le chemin non compact intact).
- ✅ **Effets Singularity.** `compactEffect(e)` (pure, exportée) : stat + valeur → `{ kind: "stat" }` (icône 14 px +
  valeur signée, `title` libellé long + valeur), `desc` → `{ kind: "text" }` (`e.name`, sinon les 24 premiers
  caractères sans balises + « … », `desc` complète sans balises en `title`). Tous les effets de la pièce sur UNE ligne
  (`whitespace-nowrap`, le texte tronqué). La passive multi-paliers du talisman ne change pas.
- ✅ **Qualité.** `14/20` dans la couleur du palier, `→17` en violet si `reachable`, puis le palier abrégé ; `title` =
  libellé complet + `QUALITY_HELP` (+ `QUALITY_REACHABLE_HELP` si `reachable`). `qualityShortLabel(tier)` exportée par
  `apps/renderer/src/lib/quality.ts` (Poor, Dec., Good, Exc., Perf.).
- ✅ **Actions rapides.** `CardActions({ actions })` (exporté, liste `{ key, icon, label, active?, onClick }`) : rangée
  d'icônes 24 px alignée à droite, chaque bouton dans une `RichTooltip` (le libellé au survol) avec `aria-label` et
  `aria-pressed`. Une seule action : exclure / inclure (icône ⊘ en SVG, teinte rose quand la pièce est exclue),
  « Exclude from solver » / « Excluded from solver — click to include ». Le bouton pleine largeur reste en non
  compact. Aucune autre action, aucune requête au jeu.
- ✅ **Largeur.** Tout tient en `w-56` (224 px, 192 px utiles) : la carte compacte passe de `w-64` à `w-56` et le seuil
  de la grille 4 colonnes de `apps/renderer/src/screens/builder/BottomGearBand.tsx` de 1360 à 1232 px
  (4 × 224 + 3 × 8 + 288 + 8 + 16), commentaire compris. Un nom de set long passe sur deux lignes, comme avant.
- ✅ **Chemin non compact.** Comparé par rendu : l'ancien `ResultGearDetail.tsx` (copie du commit parent) et le nouveau
  rendus par `renderToStaticMarkup` côte à côte, `compact` absent puis `false`, sur arme Singularity verrouillée à
  deux mains, effets stat et `desc`, passive multi-paliers, qualité avec et sans `reachable`, talisman et EE à gemmes
  (pleine, vide, verrouillée), pièce nulle, exclu ou non, avec et sans `onToggleExclude` : markup identique sur les
  40 combinaisons (fichier de banc temporaire, supprimé). Les seules retouches de code sur ces branches sont des
  ternaires `compact` devenus morts (le `title` de la qualité, la branche compacte des mains et des effets).
  `design/GearDetail.tsx` (Inventaire) n'est pas touché.
- ✅ **Docs.** Description du réglage dans `design/settings/SolverPane.tsx` ; `wiki/Using-the-App.md` (Builder) ;
  `docs/solver.md` / `wiki/Solver.md` (BottomGearBand, mode compact, seuil 1232 px).
- ✅ **Tests.** `apps/renderer/test/compactCard.test.ts` (12 tests) : `qualityShortLabel` (cinq paliers),
  `compactEffect` (stat positive et négative, `desc` avec nom, tronquée à 24 + « … », courte, balises ôtées),
  `compactSubTitle` / `compactSubTone`, puis un rendu serveur de `ResultItemDetail` (`EquipmentIcon` mocké en
  marqueur) : en compact pas d'`EquipmentIcon`, en-tête `+15T26★` (et `+0` sans breakthrough), quatre cellules de
  substat dont le texte visible n'est que la valeur (ni « LV » ni `T+`) et le `title` porte « LV 5 (4 + 0 + 1) ·
  Attack% · T+1 », gemmes sans texte visible et `title` par socket, qualité `14/17→15Good`, effets sur une ligne, UN
  bouton d'action avec `aria-label` « Exclude from solver » (« Excluded from solver — click to include » et
  `aria-pressed="true"` une fois exclue) ; en non compact l'icône et le bouton pleine largeur « Exclude from solver »
  sont là. `compactName.test.ts` passe inchangé. `npm run typecheck` : sortie vide (0 erreur) ; `npm test` :
  « Tests 872 passed (872) » (renderer), 237 et 169 dans les autres workspaces ; `npm run lint` : « ✖ 13 problems
  (0 errors, 13 warnings) », le même compte qu'avant le lot.
- ⏳ **Sevih sur le fixe** : Settings › Solver › Compact result cards → cartes plus étroites, sans icône de pièce
  (`+15 T2 6★` à côté du nom), subs deux par ligne avec le détail au survol, gemmes en icônes, qualité et effets sur
  une ligne, petite icône ⊘ en pied (infobulle, teinte rose une fois exclue) ; grille 4 × 2 dès 1232 px de fenêtre.
  Couper le réglage : les cartes reviennent à l'identique.

### 💎 Builder : les gemmes servent les bornes minimales des filtres de stats avant la priorité, repli sur les gemmes serties (G78) (2026-10-30)
- ✅ **Pourquoi.** Bug vu par Sevih le 30/10 : un filtre ATK ≥ 12 000 et une priorité (ATK 3, CHD 3, SPD 2, CHC 2…)
  ne rendaient AUCUN résultat, les mêmes filtres sans priorité en rendaient. L'allocation de gemmes du solveur
  (`gemAllocByTalismanSlots` / `gemDeltaByTalismanSlots`, puis le chemin cap-aware) remplace les gemmes serties par
  un choix fait sur la seule priorité : les gemmes ATK du héros sautaient, l'ATK retombait sous la borne et
  `passesSpecs` écartait toutes les combinaisons. Seules les bornes `max` étaient vues (`noFill`). Un filtre est une
  contrainte dure, une priorité un ordre de préférence : les gemmes servent désormais les `min` d'abord.
- ✅ **Allocateur.** `apps/renderer/src/lib/solver/gems.ts` : `allocateGemsServingMins(scored, talismanSlots, eeSlots,
  mins, preGemCrc, reachCap = false)` (+ type `GemMinNeed { stat, shortfall, gainOf }`). Pour chaque borne manquée,
  dans l'ordre donné, pose les gemmes dont la stat tombe sur l'axe (`STAT_TO_PRIORITY` : `atkPct` et `atk` servent
  `atk`), tout le pool même de score 0 ou négatif, plus gros `gainOf` d'abord, jusqu'à couvrir le manque ; une borne
  incouvrable reçoit tout ce qu'il y a. Le reste suit la règle courante : atteindre le cap de CHC d'abord si `reachCap`
  (comme `allocateGemsReachingCap`), puis `pickOrder` en sautant les gemmes crit au-delà du cap (comme
  `allocateGemsCapped`). Talisman puis EE, aucune gemme posée deux fois (`Set` des instances). Le 6ᵉ paramètre
  `reachCap`, absent de l'énoncé, porte `wantCritCap` : l'allocateur ne peut pas le déduire du pool seul.
- ✅ **Gain d'une gemme.** `apps/renderer/src/lib/composeBuild.ts` : `rollGainOnSheet(scaling, axis, value, percent)`
  = `composeMultStat` avec la gemme seule moins sans elle sur ATK / DEF / HP / EFF / RES (base × valeur / 100 ×
  l'amplificateur de buff pour un %, le plat × l'amplificateur pour un plat — le calcul de la pièce, réutilisé et
  non dupliqué), la valeur elle-même sur les axes additifs. Estimation : les taux de buff portés par la gear ne sont
  pas comptés, le retest tranche.
- ✅ **Moteur.** `apps/renderer/src/lib/solver/engine.ts`, boucle Talisman de `solveChunk` : le delta réellement
  appliqué est suivi (`appliedDelta`, défaut ou cap-aware). Quand `passesSpecs` échoue, qu'une borne `min` est posée
  (`hasMinSpec`) et qu'un delta a été appliqué, `serveMinFilters` : manques par stat (`min − fs[key]`, arrondis vers le
  haut à 10 sur ATK / DEF / HP, 0,1 sur les stats en %, 1 ailleurs : l'allocation couvre un peu plus, jamais moins),
  ordre du plus grand en proportion de sa borne, `allocateGemsServingMins`, recompose si l'allocation diffère
  (`gemDeltaEquals`), retest ; sinon retest avec les gemmes SERTIES (compose sans `gemOverride`), gardé alors avec
  l'allocation vide `{ talisman: [], ee: [] }` (« garde les gemmes de la pièce », affichée comme aujourd'hui sans
  priorité), écarté sinon. Une combinaison qui n'échoue que sur une borne `max` est écartée comme avant. SOLVE CP sans
  priorité garde son allocation par CP et n'a que le repli sur les serties. Mémo en trie de clés entières (`MinsMemo`)
  : racine `talismanSlots × 1 000 000 + preGemCrc` (la clé de `capAllocCache`), puis un niveau par borne manquée,
  `indice de spec × 2^21 + manque arrondi` — une allocation par valeur distincte, pas par combinaison, et aucune
  chaîne construite dans la boucle.
- ✅ **Coût.** Banc temporaire (non commité) : `solveChunk` sur 823 543 combinaisons (7 pièces par emplacement),
  priorité CHD, pool 6 CHD + 6 ATK %, médiane de 5 passes. Sans filtre : 345 ms avant, 340 ms après ; filtre
  `atk ≥ 1500` tenu du premier coup : 343 ms avant, 336 ms après (aucune régression : rien n'est calculé avant
  l'échec de `passesSpecs`) ; filtre `atk ≥ 3000` tenable seulement avec les gemmes ATK : 258 ms et **0 résultat**
  avant, 713 ms et 100 résultats après (le chemin lent recompose au plus deux fois une combinaison qui était
  jetée).
- ✅ **Docs.** `docs/solver.md` § 5 et son miroir `wiki/Solver.md` (paragraphe « Bornes minimales des filtres de
  stats ») ; `wiki/Using-the-App.md` › Stat filters (« a stat filter's minimum is served before the priority; a build
  that only passes with its socketed gems keeps them »). `docs/todo.md` : aucun item ne s'y rapportait.
- ✅ **Tests.** `apps/renderer/test/gemsCapped.test.ts`, `allocateGemsServingMins` : une stat sous sa borne prend ses
  gemmes jusqu'au manque puis la priorité ; une gemme de score négatif servie quand même ; deux bornes dans l'ordre
  donné (et l'ordre inverse) ; manque incouvrable → toutes les gemmes de la stat puis la priorité, Talisman puis EE ;
  cap de CHC atteint ensuite avec `reachCap`, jamais dépassé sans ; aucune gemme posée deux fois.
  `apps/renderer/test/solver.test.ts`, `solveChunk` de bout en bout (Talisman aux cinq gemmes ATK % serties, priorité
  CHD) : sans filtre, l'allocation par priorité comme avant ; `atk ≥ 1400` → deux résultats, celui qui manquait la
  borne porte quatre gemmes ATK + une CHD (ATK 1440), l'autre garde l'allocation par priorité ; SOLVE CP sans priorité
  → repli sur les serties, allocation vide, ATK 1500 ; borne intenable avec l'allocation et avec les serties → aucun
  résultat. Les deux premiers tests de bout en bout échouent sur le moteur d'avant (vérifié). `npm run typecheck` :
  `tsc --noEmit` sans erreur dans les trois workspaces ; `npm test` : dernière ligne `Tests  860 passed (860)`
  (renderer ; les deux autres workspaces : 169 et 237) ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, les 13
  avertissements d'avant, aucun dans les fichiers touchés.
- ⏳ **À Sevih.** Rejouer le cas réel (filtre ATK ≥ 12 000, priorité ATK 3 / CHD 3 / SPD 2 / CHC 2) : des résultats
  doivent sortir, leur bande du bas montrant les gemmes ATK (ou celles de la pièce quand les serties suffisent), et
  juger le temps du solve quand une grosse part des combinaisons passe par le chemin lent. Hors périmètre, non
  touché : la pondération de la priorité, les fillers (`gemDmgGains`), l'écran des résultats, la Worklist ; une
  borne `max` manquée à cause des gemmes de priorité n'a pas de repli sur les serties (le lot ne visait que les
  `min`).

### 🪙 Inventaire : carte « Scrap value » sous le panneau de la pièce, icônes, et sélection de pièces (G77) (2026-10-30)
- ✅ **Pourquoi.** Retour de Sevih du 30/10 sur G74 : la ligne de texte sous la barre de tri ne suffisait pas. La valeur
  de rebut devient une carte dans la colonne de gauche, sous le panneau de la pièce, avec l'icône de l'or et celles des
  matériaux ; et le joueur choisit les pièces qu'il compte vendre ou désassembler, la carte chiffrant la sélection
  quand il y en a une, la vue filtrée sinon. Information seulement : aucune action sur le jeu.
- ✅ **Modèle.** `apps/renderer/src/lib/inventory/scrapCard.ts` (pur) : `scrapScope(selection, filtered, byId)` rend
  `{ pieces, label }`, la sélection quand elle n'est pas vide (toutes les pièces sélectionnées, résolues par
  `uiById`, même hors de la vue ; un id disparu n'est pas compté), « 2 selected », sinon `filtered`, « 37 shown » ; le
  troisième argument, absent de l'énoncé, est la table id → pièce sans laquelle une pièce hors vue ne se retrouve pas.
  `materialRows(v, items)` : `{ id, name, icon, min, max }`, nom et icône depuis `items`, inconnu → le nom de
  `scrapValue` (`item <id>`) et `icon: null`. `toggleSelection`, `addAll`, `pruneSelection` rendent un `Set` neuf (le
  même quand rien ne change, pour ne pas déclencher de rendu), sans muter l'entrée.
- ✅ **Carte.** `apps/renderer/src/screens/inventory/ScrapCard.tsx`, sous `ItemDetail` : la colonne gauche devient
  `flex w-80 flex-col gap-3`, `ItemDetail` dans un `flex min-h-0 flex-1` qui lui garde toute la hauteur restante (le
  composant n'est pas touché). En-tête « Scrap value » + la portée ; ligne Sell (icône `CM_Goods_Gold`, montant,
  « 31 sellable ») ; ligne Dissolve (icône or et fourchette s'il y a de l'or, puis les matériaux en tuiles de 32 px,
  icône 24 px `/img/items/<icon>.webp`, quantité en badge, nom en `title`, icône absente → carré neutre aux deux
  premières lettres ; six au plus puis « +n more » avec le reste en `title`) ; dessous en petit « 37 dissolvable »,
  « 3 enhanced: refund not counted », « n not in the game data ». Bordure `border-white/6`, fond `bg-white/[0.012]`.
  Visible quand `hasScrapFields(game.equipment)` ET (filtre posé OU sélection non vide OU mode sélection actif) : ce
  troisième cas, ajouté, évite qu'un « Clear » sans filtre fasse disparaître la carte en laissant le mode allumé et
  invisible.
- ✅ **Sélection.** `InventoryScreen.tsx` : `selection: Set<string>` et `selectMode` en `useState` (jamais persistés).
  Contrôles de la carte : « Select pieces » / « Selecting… » (bascule le mode, ambre quand actif), « Select all shown »
  (`addAll` de `filtered`), « Select excluded » (les `excludedPieces` encore dans l'inventaire), « Clear » (désactivé
  sans sélection), le compte. En mode, un clic sur une tuile bascule sa sélection et l'affiche dans le panneau (sans le
  vider au second clic) ; hors mode, le clic ne fait que l'afficher, comme avant ; Ctrl+clic (ou Cmd) bascule toujours
  sans toucher au panneau. Quitter le mode garde la sélection. Élagage des pièces sorties de l'inventaire : ajusté
  pendant le rendu quand `uiById` change (motif « état précédent » de React) plutôt que dans un `useEffect`, qui
  ajoutait un avertissement `set-state-in-effect` au lint ; même effet, sans une image où la carte chiffrerait un id
  disparu. `VirtualGearGrid.tsx` : `selection` + `onToggleSelect` STABLE sur le modèle de `excludedPieces` /
  `onToggleExclude`, `GearTile` reçoit `selected` (booléen) et ne se re-rend que si sa propre sélection change ; le
  clic de l'écran (`onSelect`) ne change qu'avec le mode. Tuile sélectionnée : coche ambre dans le coin haut gauche
  (`z-10`, par-dessus le bord de l'« E » d'équipement), l'exclusion garde son style ; le `title` dit « selected
  (Ctrl+click to unselect) » et/ou « excluded from the solver ». Sans les champs de rebut dans les tables, la grille ne
  reçoit pas la sélection (pas de coche orpheline sans carte).
- ✅ **Supprimé.** `ScrapLine`, `SCRAP_MATERIALS_SHOWN` et le `useMemo` `scrap` de G74 (`InventoryScreen.tsx`) ; la
  ligne sous `SortHeader` disparaît. En-tête de `scrapValue.ts` remis à jour (la carte, plus la ligne).
- ✅ **Docs.** `wiki/Using-the-App.md` : Inventory › Scrap value décrit la carte, nouvelle puce « Selecting pieces ».
  `docs/release-notes.md` (notes de la 1.21.0 déjà publiée, qui parlent de la ligne) laissé tel quel. Aucun item de
  `docs/todo.md` ne correspondait.
- ✅ **Tests.** `apps/renderer/test/scrapCard.test.ts` (8) : `scrapScope` (sélection vide → vue et « 2 shown » ;
  sélection → ses pièces même hors vue, « 2 selected » ; id disparu non compté) ; `materialRows` (nom et icône depuis
  `items`, inconnu → `item 600` et `null`, sans table → icônes nulles) ; `toggleSelection`, `addAll`, `pruneSelection`
  (`Set` neuf, entrée intacte, même `Set` quand rien ne change, pièce disparue retirée). `npm run typecheck` : `tsc
  --noEmit` sans erreur ; `npm test` : `Tests  169 passed (169)`, `Tests  237 passed (237)`, `Tests  850 passed
  (850)` ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, comme avant.
- ⏳ **Laissé.** Comme pour la ligne de G74, le filtre de slot (SlotBar) ne compte pas dans `activeFilterCount` : un
  slot seul ne fait pas apparaître la carte (une sélection, oui). Aucun test d'écran sur le clic en mode sélection
  (le runtime de `inventoryScreen.test.ts` ne lit que des props) ; le rendu de la carte n'est vérifié que par typecheck.
- ⏳ **Sevih** : sur le desktop avec un `equipment.json` à champs de rebut, Inventaire › « Scrap candidates » → la carte
  sous le panneau (icônes or et matériaux, « +n more »), puis Select pieces, clics, Ctrl+clic hors mode, Select all
  shown, Select excluded, Clear ; contrôler la coche ambre à côté de l'« E » et la largeur de la colonne. Les notes de
  la prochaine release devront dire que la ligne est devenue une carte.

### 📦 Release : cible Linux AppImage à côté de l'installeur Windows, une seule release, auto-update Linux (G76) (2026-10-30)
- ✅ **Pourquoi.** Après la couche plateforme de G75, l'app tourne sous Linux mais ne se construisait et ne se publiait
  que pour Windows (`win.target nsis`, `electron-builder --win`) : rien à télécharger pour un joueur sous Proton, et
  electron-updater n'avait pas de `latest-linux.yml` à lire.
- ✅ **Bloc `build` d'`apps/desktop/package.json`** (seul bloc touché, scripts et dépendances intacts, `package-lock.json`
  non modifié) : `linux` = `target AppImage` x64, `category Game`, `icon build/icon.png`, `executableName
  outerpedia-gear-solver` (sans lui electron-builder refuse l'AppImage : le nom dérivé `@gear-solverdesktop` est
  invalide), `artifactName "${productName}-${version}.${ext}"`, soit `Outerpedia Gear Solver-1.20.0.AppImage` en local
  et `Outerpedia-Gear-Solver-1.20.0.AppImage` sur GitHub, le même motif que le `Setup` Windows (nom du produit + version),
  sans l'arch puisqu'il n'y en a qu'une. `linux.files` ajoute `build/icon.png` à l'asar : l'icône de fenêtre que
  `main.ts` passe sous Linux (`join(__dirname, "..", "build", "icon.png")`) n'existait sinon qu'en dev ; la build Windows
  ne l'embarque pas. `extraMetadata.desktopName = "outerpedia-gear-solver.desktop"` : Electron en tire l'app_id / le
  WM_CLASS, qui correspond ainsi au `.desktop` de l'AppImage (avertissement d'electron-builder sinon). `publish`
  inchangé.
- ✅ **Icône.** `fetch-binaries.mjs` : `provisionWindowsIcon` devient `provisionIcons` et copie aussi la source vers
  `build/icon.png`. Source = `public/icons/icon-512x512.png` du checkout outerpedia, celle de l'`.ico` : déjà un PNG
  carré 512×512 RGBA, donc copié octet pour octet, sans conversion ni dépendance (pas de PNG source dans `resources/`,
  pas besoin d'Electron hors ligne). Le script affiche `[ok] linux icon 512x512 -> …/build/icon.png`.
- ✅ **`scripts/release.mjs`.** L'étape 6 lance `npm run dist -w @gear-solver/desktop -- --win --linux --publish always`
  (le script `publish` du workspace, `--win` seul, n'est plus appelé et reste en place : les scripts sont hors
  périmètre) : les deux cibles dans une seule exécution, donc la même release brouillon avec `latest.yml` et
  `latest-linux.yml`. `hashInstaller` devient `hashArtifacts` sur une table `ARTIFACTS` (installeur Windows, AppImage
  Linux) ; la correspondance exige la version juste avant l'extension (` 1.20.0.exe`, `-1.20.0.AppImage`) : l'ancien
  `includes(version)` pouvait prendre un autre installeur de `release/` dont le nom contient la version, à la place
  de `Setup 1.20.0.exe`. Il manque l'un des deux après la build : l'étape lève une erreur qui nomme le manquant, et le
  `catch` affiche comme avant la marche à suivre pour finir à la main (la release existe déjà sur GitHub à ce stade).
  VirusTotal : `submitToVirusTotal` appelé pour chacun, lien rangé sur l'artefact (`a.vt`, plus de `vtResult` global).
  `integrityNote(artifacts, tag)` : par artefact, le lien de téléchargement
  (`releases/download/<tag>/<nom à tirets>`), le SHA-256, la commande de vérification (`Get-FileHash` pour Windows,
  `sha256sum` pour Linux) et le lien VirusTotal ; le résumé final nomme les deux fichiers. Contrôlé en extrayant
  `hashArtifacts` et `integrityNote` dans un script jetable lancé sur le vrai `release/` (1.20.0 → `Setup 1.20.0.exe`
  et l'AppImage, 1.14.0 → `Setup 1.14.0.exe` et pas `-g45`) ; la release elle-même n'a pas été lancée.
- ✅ **Auto-update Linux.** Lu dans electron-updater 6.8.9 (`AppImageUpdater`) : sans `APPIMAGE` dans l'environnement
  (AppImage extrait, `electron .`), `checkForUpdates` rend null sans aucun événement, donc la carte restait sur « Up to
  date » ; avec `APPIMAGE`, l'installation fait `unlinkSync` du fichier puis `mv` du nouveau dans le même dossier, donc
  un dossier en lecture seule échouait après le téléchargement complet, en « Update check failed / Offline? ».
  `updater.ts` : `appImageUpdateBlocker(platform, env, canWrite)` (pur, `canWrite` injecté) rend la raison, ou null :
  rien hors Linux, « Not started from the AppImage file — download new versions from GitHub » sans `APPIMAGE` absolu,
  « AppImage folder is read-only — move the file to a writable folder » si `accessSync(dirname, W_OK)` échoue. Quand il
  bloque : nouvelle phase `manual` (desktop et miroir `apps/renderer/src/lib/update.ts`), `autoDownload` coupé mais
  la vérification lancée quand même, `update-available` ne fait que noter la version, les événements `checking`,
  `error` et `update-not-available` ne quittent pas `manual`, et `installUpdate` reste refusé (la phase n'est jamais
  `downloaded`). Sinon le chemin d'avant, inchangé : téléchargement en fond, « vX ready », bouton Install →
  `quitAndInstall(false, true)`, qui relance la nouvelle AppImage. `UpdateCard.tsx` : une sixième config ambre « Manual »
  (titre « vX available » ou « Auto-update off », le message en entier et non tronqué, bouton « Check again », icône
  triangle de l'erreur) ; les cinq autres états ne changent pas.
- ✅ **Docs.** `README.md` (phrase « Packaged as… » : Windows et Linux, lien de téléchargement, section « 🐧 Linux (AppImage) » : `chmod +x`,
  `unzip`, option de lancement Proton de G75, mise à jour depuis un dossier inscriptible, nom versionné remplacé par le
  nouveau ; `sha256sum` à côté de `Get-FileHash` ; `dist -- --linux` / `-- --win` dans la build depuis les sources),
  `wiki/Getting-Started.md` (Windows ou Linux, section « Installing on Linux » en quatre étapes), `wiki/Using-the-App.md`
  (carte « Manual »), `docs/architecture.md` et son miroir `wiki/Architecture.md` (publication des deux cibles,
  condition de l'auto-update AppImage). `docs/todo.md` : aucun item ne correspondait.
- ✅ **Tests.** `apps/desktop/test/updater-appimage.test.ts` (6) : `appImageUpdateBlocker` (Windows jamais, sans
  `APPIMAGE` ou relatif, dossier en lecture seule avec le dossier vérifié = `dirname`, dossier inscriptible) ; puis
  `setupAutoUpdate` avec la plateforme forcée à `linux` et sans `APPIMAGE`, sur un faux `autoUpdater` qui garde ses
  écouteurs : `manual` avec la raison et `autoDownload` faux, version nommée par `update-available`, `manual` gardé à
  travers `checking-for-update` / `error` / `update-not-available`, `installUpdate()` faux. `updater.test.ts` (l'échec
  de vérification au lancement) pose un `APPIMAGE` sous `tmpdir()` : sous Linux, hôte de la CI, il serait sinon passé
  en `manual`. `npm run typecheck` : `tsc --noEmit` sans erreur ; `npm test` : `Tests  169 passed (169)`,
  `Tests  237 passed (237)`, `Tests  842 passed (842)` ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, comme
  avant.
- ✅ **Build locale non publiée.** `npm run desktop:build && npm run fetch-binaries -w @gear-solver/desktop && npm run
  dist -w @gear-solver/desktop -- --linux --publish never` : `apps/desktop/release/Outerpedia Gear Solver-1.20.0.AppImage`,
  126 454 342 octets, SHA-256 `a4e27a0dfd0e487070463f95cb81a814ee1a8abbec6fc0fd72209e6fadff88f5` ; `latest-linux.yml` à
  côté (`url: Outerpedia-Gear-Solver-1.20.0.AppImage`, `blockMapSize` : mise à jour différentielle possible) ;
  `app-update.yml` dans `linux-unpacked/resources/`, et l'asar porte `dist/` (44 fichiers), `build/icon.png` et
  `desktopName`. Rien de `release/` n'est commité. L'AppImage n'a pas été lancé.
- ⏳ **Laissé à Sevih.** Lancer l'AppImage sur le portable (icône de fenêtre et du lanceur, carte Home, capture sous
  Proton de G75) ; à la prochaine release, vérifier que la page porte les deux artefacts, `latest.yml` et
  `latest-linux.yml`, puis l'auto-update réel depuis un AppImage dans `~/Applications` (un AppImage 1.20.0 local n'a
  pas de version précédente publiée à partir de laquelle se mettre à jour). La release suivante passe Wine pour le NSIS
  et l'AppImage dans la même commande : durée et place disque à surveiller. Une note joueur dans `docs/release-notes.md`
  reste à écrire (« Linux AppImage »). Hors périmètre : le script `publish` du workspace (`--win` seul) n'est plus utilisé
  par la release, à retirer quand les scripts seront ouverts ; `.rpm` / `.deb` / Flatpak, arm64 et la signature Linux.

### 🐧 Desktop : couche plateforme avec implémentation Linux (Steam natif, jeu sous Proton, chemins Wine) (G75) (2026-10-29)
- ✅ **Pourquoi.** Le desktop ne tournait que sous Windows : Steam trouvé par `reg.exe`, le jeu par `tasklist.exe`, lancé
  par `cmd.exe /c start steam://…`, BepInEx décompressé par PowerShell. Sous Fedora le jeu tourne sous Proton (Steam
  natif, `OUTERPLANE.exe` dans un préfixe Wine) et le même plugin BepInEx marche si l'option de lancement
  `WINEDLLOVERRIDES="winhttp=n,b" %command%` est posée. Pas de cible de build Linux ici (G76).
- ✅ **Couche plateforme.** Nouveau `apps/desktop/src/platform.ts` : interface `Platform` (`registrySteamPath?`,
  `steamRoots`, `gamePids(exe)`, `ownsHeartbeat`, `launchGame(appId)`, `expandZip`, `toPluginPath` / `fromPluginPath`,
  `protonLaunchOptions`), `win32Platform()` (le code d'avant, déplacé tel quel avec `run()`), `linuxPlatform({ home,
  procDir })`, `platformFor(os)` (Linux → linux, le reste → win32), `platform()` et `setPlatform` pour les tests.
  `steam-capture.ts` et `download.ts` ne contiennent plus ni `reg.exe`, ni `tasklist.exe`, ni `cmd.exe`, ni
  `powershell.exe` (`expandZip` a quitté `download.ts`).
- ✅ **Linux.** Racines Steam = `steam.roots.linux` de `game-client.json`, résolues contre `HOME`, la première qui a
  `steamapps` : la table curée les porte déjà (natif, `.steam/steam`, `.steam/root`, les deux formes Flatpak), donc rien
  n'y est ajouté et le code n'en garde pas de seconde liste. `gamePids` lit `/proc/<pid>/cmdline` (un argument dont le nom
  de fichier est `OUTERPLANE.exe` : le processus Wine, et aussi les lanceurs de Proton). `launchGame` = `xdg-open
  steam://rungameid/<appid>` détaché ; `expandZip` = `unzip -o -q`, avec « unzip is not installed — … » si absent.
  `toPluginPath` : `/home/x/…` → `Z:\home\x\…` (le plugin lit sa config dans Wine), `fromPluginPath` l'inverse (autre
  lecteur laissé tel quel) ; `installSteamPlugin` écrit l'`OutDir` traduit, `steamStatus` le relit traduit avant
  `outDirOk` (identité sous Windows).
- ✅ **Écart à la consigne, nécessaire : le heartbeat sous Wine.** Le plugin écrit `Process.GetCurrentProcess().Id`, qui
  sous Wine est le pid Windows de Wine, jamais un pid Linux : la comparaison au pid aurait laissé `live` toujours faux,
  et désarmé la garde du write-back `user_item` et du wipe (`steamPluginLive`). `Platform.ownsHeartbeat` : sous Windows
  la comparaison au pid d'avant ; sous Linux, le heartbeat appartient au jeu quand son `startedAt` suit le démarrage d'un
  des processus du jeu (`/proc/<pid>/stat` champ 22 + `btime` de `/proc/stat`, 100 ticks/s, 2 s de marge) ; un
  heartbeat d'une session précédente est plus ancien et ne compte pas. Le plugin n'est pas touché.
- ✅ **Option de lancement Proton.** `SteamStatus.launchOptionsOk: boolean | null` (desktop et miroir
  `apps/renderer/src/steam.ts`) : lu dans `<steamRoot>/userdata/<id>/config/localconfig.vdf`
  (`UserLocalConfigStore › Software › Valve › Steam › apps › 4247320 › LaunchOptions`, clés sans casse, petit lecteur
  KeyValues `parseVdf` avec échappements et commentaires), vrai si l'un des comptes porte `WINEDLLOVERRIDES` et
  `winhttp=n,b`, faux si aucun, null sous Windows, sans jeu ou sans fichier lisible ; résultat en cache sur taille +
  mtime (fichier gros, statut toutes les 5 s). `SteamSetupPane.tsx` : sous la liste des étapes, une ligne ✓ « Proton
  launch option set » ou un encadré ambre avec la ligne exacte à coller dans Steam › OUTERPLANE › Properties › General ›
  Launch Options et « Steam must be restarted after editing it » ; rien sous Windows (null). `ready` et la pastille
  d'en-tête ne changent pas.
- ✅ **Icône et docs.** `main.ts` : icône de fenêtre `build/icon.png` sous Linux si le fichier existe (sinon rien, le
  fichier est l'affaire de G76). Paragraphe Linux / Proton dans `docs/architecture.md` et son miroir
  `wiki/Architecture.md`, `wiki/Capture-Pipeline.md` (section « Linux (Steam + Proton) ») et
  `tools/capture-steam/README.md` (source de cette page).
- ✅ **Tests.** `apps/desktop/test/steam-linux.test.ts` (12), plateforme injectée : racines (HOME factice, Flatpak seul,
  natif préféré, racine sans `steamapps` sautée, aucune) ; `gamePids` sur un `/proc` factice (le processus Wine et le
  script Proton retenus, un `bash` qui cite OUTERPLANE non, `self` ignoré) ; `ownsHeartbeat` (après le démarrage oui,
  session précédente non, aucun processus non, date vide non) ; traduction aller-retour avec espaces et accents, autre
  lecteur intact ; `localconfig.vdf` factices (aucun, sans l'option, autre option, avec l'option sur un second compte) ;
  `steamStatus` avec une config en `Z:\…` (`outDirOk`, `ready`, `launchOptionsOk`, `live`) puis config native, heartbeat
  périmé, option absente ; `installSteamPlugin` qui écrit l'`OutDir` en `Z:\…`. `steam-status.test.ts` épingle
  `win32Platform()` (une ligne : ses faux `reg.exe` / `tasklist.exe` doivent tourner sur l'hôte Linux de la CI), ses
  assertions sont inchangées. `npm run typecheck` : `tsc --noEmit` sans erreur ; `npm test` : `Tests  169 passed (169)`,
  `Tests  231 passed (231)`, `Tests  842 passed (842)` ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, comme
  avant.
- ⏳ **Laissé.** Sevih teste sur le portable Fedora avec la build de G76 (jeu, Steam et `desktop:dev` jamais lancés
  ici) : à vérifier, la détection du processus et `live` sous Proton réel, la ligne d'option relue après redémarrage de
  Steam, l'`OutDir` en `Z:\…` lu par le plugin. `launchOptionsOk` reste null quand Steam est introuvable ou qu'aucun
  `localconfig.vdf` n'est lisible : l'écran n'affiche alors pas de rappel. Le README annonce encore « Windows » seulement
  (installation Linux : G76).

### 🪙 Inventaire : valeur de rebut des pièces filtrées, vente et désassemblage depuis les tables (G74) (2026-10-29)
- ✅ **Pourquoi.** Demande de Sevih du 29/10 : savoir ce que vaut un lot de rebut avant d'aller le vider en jeu. Quand
  un filtre est posé, une ligne sous la barre de tri dit ce que les pièces affichées rendraient : l'or de leur vente,
  l'or et les matériaux de leur désassemblage. Information seulement, rien n'est cliquable.
- ✅ **Contrat.** `packages/core/src/gamedata.ts` : `EquipmentDef` gagne quatre champs FACULTATIFS (`canSell`,
  `sellPrice`, `canDissolve`, `dissolve: EquipmentDissolve | null`, `{ assets: [{type, min, max}], items: [{id, min,
  max}] }`), publiés par outerpedia (G73) et absents d'un `equipment.json` synchronisé avant eux ; `data/derived/` est
  inchangé.
- ✅ **Calcul.** Module pur `apps/renderer/src/lib/inventory/scrapValue.ts`. `scrapValue(pieces, equipment, items)` suit
  les règles de l'écran « Item clear » du client : vente = `canSell`, +0, ni équipée ni verrouillée ; désassemblage =
  `canDissolve`, ni équipée ni verrouillée (une pièce améliorée se désassemble mais ne se vend pas). Or (`AT_GOLD`) et
  matériaux additionnés par id, min et max séparément, dans l'ordre de première rencontre ; un asset autre que l'or est
  listé sous son type ; nom d'un matériau par `itemLabel` (`item <id>` faute de `items.json`). `enhancedCount` = les
  pièces améliorées parmi les désassemblables (leur remboursement de matériaux d'amélioration n'est pas dans les
  tables : compté, pas estimé) ; `unknown` = pièces sans entrée ou sans les champs. `hasScrapFields(equipment)` dit si
  la table porte les champs ; `formatGold` groupe les milliers par une espace fine insécable (U+202F) sans locale,
  `formatRange` écrit `a` ou `a–b`.
- ✅ **Écran.** `InventoryScreen.tsx` : `ScrapLine` sous `SortHeader`, seulement si `activeFilterCount(f) > 0` et
  `hasScrapFields(game.equipment)` (sinon aucun élément rendu), calculée sur `filtered` (le tri n'y change rien) : «
  Scrap value of these 37 pieces — sell: 12 400 gold (31 sellable) · dissolve: 2 100–3 400 gold, 24–40 × Stage 2
  Enhancement Stone, … (37 dissolvable, 3 enhanced: refund not counted) », « · n not in the game data » s'il y a des
  inconnues ; au-delà de quatre matériaux, « +n more » souligné en pointillé avec le reste en `title`. Texte
  `text-[11px] text-white/70`, aucune autre retouche visuelle.
- ✅ **Docs.** `wiki/Using-the-App.md` (Inventory › Scrap value), `docs/reference.md` et `wiki/Engine-Reference.md`
  (ligne `equipment.json` : les quatre champs facultatifs). Aucun item de `docs/todo.md` ne correspondait.
- ✅ **Tests.** `apps/renderer/test/scrapValue.test.ts` (10) sur des entrées factices : deux pièces libres à +0 (vente
  1 300, or 150–250, matériau commun fusionné 3–7, matériau sans nom → `item 600`) ; équipée et verrouillée exclues des
  deux ; améliorée exclue de la vente, comptée au désassemblage avec `enhancedCount` ; pièce ni vendable ni
  désassemblable (ni comptée ni inconnue) ; entrée sans les champs et item absent → `unknown` ; pas de table d'objets ;
  `hasScrapFields` (vrai sur une table aux champs, faux sur une table sans aucun champ, vide ou absente : la ligne ne
  s'affiche pas) ; `formatGold` / `formatRange`. `npm run typecheck` : `tsc --noEmit` sans erreur ; `npm test` : `Tests
  169 passed (169)`, `Tests  219 passed (219)`, `Tests  842 passed (842)` ; `npm run lint` : `✖ 13 problems (0 errors,
  13 warnings)`, comme avant.
- ⏳ **Laissé.** La règle du client teste `EnchantExp == 0`, la pièce capturée ne porte que son niveau : une pièce à +0
  avec de l'Exp partielle compte ici comme vendable alors que le jeu la refuse (cas rare ; `GearPiece` n'expose pas
  l'Exp, l'y ajouter touche `parse.ts`). Le remboursement d'amélioration reste dit, pas calculé. Le filtre de slot
  (SlotBar) ne compte pas dans `activeFilterCount` : un slot seul ne fait pas apparaître la ligne.
- ⏳ **Sevih** : la ligne n'apparaît qu'après la synchronisation d'un `equipment.json` portant les champs (G73 côté
  outerpedia) ; ensuite, Inventaire › filtre « Scrap candidates » → vérifier la ligne contre l'écran « Item clear » du
  jeu (or de vente, or et matériaux du désassemblage).

### 📋 Presets locaux : enregistrés dans GS depuis le Builder ou par copie d'un preset du jeu, listés dans l'onglet Presets (G72) (2026-10-29)
- ✅ **Pourquoi.** Demande de Sevih du 29/10 : préparer des presets sans toucher au jeu, pour les retrouver plus tard. Un
  preset local = un nom (1 à 12 caractères, la limite du jeu, pour qu'il puisse un jour porter le même nom en jeu) et
  huit emplacements dans l'ordre du fil, EE toujours à "0". Rien n'est écrit vers le jeu, et un preset local ne retient
  aucune pièce pour le solveur.
- ✅ **Stockage.** `apps/renderer/src/lib/storage/localPresets.ts`, clé `gs.presets.local` (une liste, comme
  `gs.inv.filterPresets`) : `{ id, name, itemUids (8, fil), heroUid | null, createdAt }` ; `loadLocalPresets` (plus
  récent d'abord, entrée mal formée ignorée, EE remise à "0" à la lecture, stockage illisible = liste vide),
  `addLocalPreset` (nom trimé, refusé hors 1..12 ou liste ≠ 8), `renameLocalPreset`, `removeLocalPreset`,
  `isReadableLocalPreset` (garde de l'import), `wireUidsFromBuild` (ordre moteur weapon, helmet, armor, gloves, boots,
  accessory, exclusive, ooparts → ordre du fil weapon, accessory, helmet, armor, gloves, boots, EE, ooparts ; EE à "0")
  et `localCopyOf` (pièces d'un preset du jeu rangées par leur slot d'inventaire, sinon par leur position sur le fil ;
  EE à "0" ; nom coupé à 12 caractères, « Preset #num » pour un preset sans nom). Pas de limite de nombre.
- ✅ **Création.** Builder (`RightSidebar.tsx`, panneau Library, sous « Save build + filter preset ») : « Save as local
  preset… » ouvre un champ inline (12 caractères, Save, Échap ou ✕ pour annuler) ; `BuilderScreen.tsx`
  `saveLocalPreset` enregistre les 7 pièces du résultat sélectionné (sans l'EE) et le héros du Builder en référence ; une
  ligne verte dit ce qui a été enregistré. Onglet Presets : « Copy as local preset » dans l'en-tête de chaque carte du
  jeu (désactivé sur un preset vide, « Copied ✓ » après), héros de référence = celui que la carte affiche (choisi, sinon
  le porteur unique proposé).
- ✅ **Onglet Presets** (`PresetsScreen.tsx`). Section « Local presets » sous les presets du jeu : titre, compte (avec «
  · N shown » sous un filtre de classe, qui s'applique aussi aux presets locaux ; ordre toujours de création, plus
  récent d'abord), une ligne discrète quand il n'y en a aucun ; l'onglet ne montre plus « No presets » quand la capture
  n'a aucun preset du jeu mais qu'il existe des presets locaux. Chaque preset local a la même `PresetCard`, construite
  sur une ligne synthétique : `localPresetRows(locals, inventory)` (`lib/presets/presetRows.ts`) fabrique un `Preset`
  à `num` négatif (−1, −2… par position, jamais un numéro du jeu ni une clé `gs.presets.*`, qui ne voient jamais ces
  lignes) et pose `PresetRow.localId` ; `presetRows` est inchangé (le calcul commun est sorti dans `indexInventory` /
  `toRow`). Pièces résolues contre l'inventaire, pièce manquante marquée, « Worn by » ; aucune pièce n'y est « shared »
  (un preset local ne tient rien en jeu). Sur la carte locale : badge « Local », ni rang, ni numéro, ni favori, ni
  verrou, ni héros associés, ni « + Worklist » (il réserverait des pièces), ni « Optimize preset → » ; la ligne du héros
  de référence avec son évaluation et « Optimize → » (sinon « No reference hero ») ; Rename inline (12 caractères) et
  Delete en deux clics (le bouton devient « Delete? », revient à « Delete » en perdant le focus).
- ✅ **Solveur.** `presetHolds` ne lit que `inventory.presets` : les presets locaux n'entrent ni dans
  `presetBlockedUids` ni dans `presetHoldersOf` (un test le fixe).
- ✅ **Sauvegarde.** `lib/storage/transfer.ts` : `localPresets` dans le bundle (absent d'une ancienne sauvegarde = aucun,
  autre chose qu'une liste refusé), fusion par id (l'entrée locale gagne), une entrée que `loadLocalPresets` ignorerait
  n'est ni fusionnée ni comptée (modèle G70) ; `ImportResult.localPresets`, ajouté au message d'import de
  `BackupPane.tsx` (« , N local presets ») et à la description de l'export.
- ✅ **Docs.** `wiki/Using-the-App.md` (Presets › Local presets, Builder › Save as local preset…, Settings › Backup),
  `docs/architecture.md` et `wiki/Architecture.md` (onglet Presets), `docs/reference.md` et `wiki/Engine-Reference.md`
  (§1.6 : les presets locaux n'entrent pas dans les holds ; arbre de `storage/`). Aucun item de `docs/todo.md` ne
  correspondait.
- ✅ **Tests.** `apps/renderer/test/localPresets.test.ts` (10) : aller-retour (plus récent d'abord, nom trimé, EE à
  "0"), nom de 13 caractères / vide / liste de 7 refusés, rename (trimé, 13 caractères refusé, id inconnu) et remove,
  entrées mal formées ignorées et stockage illisible ; conversion moteur → fil d'un `SolveBuild` factice (chaque uid à
  son index, EE à "0", slot vide à "0") ; copie d'un preset du jeu (EE à "0", nom coupé à « A very long », preset sans
  nom → « Preset #7 », liste courte rangée par slot) ; `localPresetRows` (num −1/−2 et `localId`, pièce manquante avec
  son slot du fil, rien de partagé avec le preset du jeu qui tient les mêmes pièces, porteur, `presetRows` inchangé) ;
  `presetBlockedUids` ignore un preset local enregistré. `apps/renderer/test/transfer.test.ts` (+3) : export de la
  liste, import des seuls ids nouveaux, ne compte que le lisible, sauvegarde sans le champ, liste mal formée refusée.
  `npm run typecheck` : `tsc --noEmit` sans erreur ; `npm test` : `Tests  169 passed (169)`, `Tests  219 passed
  (219)`, `Tests  832 passed (832)` ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, comme avant.
- ⏳ **Hors périmètre, laissé.** Le tableau des tests de `docs/reference.md` / `wiki/Engine-Reference.md` ne liste pas
  `localPresets.test.ts` (son compte est déjà en retard, reste noté de G70). L'édition pièce par pièce d'un preset
  local, l'envoi vers le jeu et le tri restent à décider.
- ⏳ **Sevih, sur le fixe** : Builder › un résultat › « Save as local preset… » → nom → Save ; onglet Presets › la carte
  « Local » sous les presets du jeu, avec le héros du Builder et « Optimize → » ; « Copy as local preset » sur une carte
  du jeu ; Rename, Delete → « Delete? » ; Settings › Backup › Export puis Import sur une base vide → « , N local
  presets » dans le message.

### 💎 Transistone : une pièce qui a déjà un palier 4 peut encore monter une ligne au palier 3 (G71) (2026-10-29)
- ✅ **Pourquoi.** Règle redite par Sevih le 29/10 : une pièce sans ligne au palier 4 peut en monter UNE au palier 4 ;
  une pièce qui en a déjà une ne peut pas en recevoir une deuxième, mais peut monter une ligne au palier 3 (4/4/3/2 →
  4/4/3/3, 3/3/3/3 → 4/3/3/3). `rerollGains` rendait null dès qu'une ligne était au palier 4 : une 4/4/3/2 sortait de
  « Reachable › Perfect » et perdait sa projection Transistone dans le Builder. C'est la conséquence directe de la règle
  du client déjà notée en tête du module (MaxCount 1 pour le niveau 3 = palier 4, niveaux 0/1/2 sans limite) ; le
  commentaire d'en-tête le dit maintenant.
- ✅ **Comment.** `apps/renderer/src/lib/solver/reroll.ts` : palier cible 4 sans ligne au palier 4, 3 sinon ; par ligne
  `max(0, min(cible − baseStage, cap LV6))` ; null seulement si la pièce est inéligible. Une 4/4/3/3 ou une 4/3/3/3
  rend des gains tous à 0 : `rerollMaxGain` 0, `reachable` absent, `rerollPotential` null, comme avant. Choix de la ligne
  inchangé ; `applyRerollPotential` monte bien la ligne de `pot.ticks` (pas « jusqu'à 4 » en dur), donc rien à y changer
  hors commentaire. Textes d'accord : `QUALITY_REACHABLE_HELP` (`lib/quality.ts`), infobulle « Transistone potential »
  de `BuilderToolbar.tsx`, commentaires de `quality.ts`, `types.ts`, `builderFilters.ts`, `engine.ts` et
  `screens/inventory/filters.ts` ; `wiki/Using-the-App.md` (« Reachable quality » et « Transistone potential », avec les
  deux exemples de Sevih), `wiki/Engine-Reference.md` et ses miroirs `docs/reference.md`, `docs/solver.md`.
- ✅ **Tests.** `apps/renderer/test/reroll.test.ts` (20) : 4/4/3/2 → gains [0,0,0,1], max 1 ; 3/3/3/3 → [1,1,1,1], max 1 ;
  4/4/3/3 et 4/3/3/3 → gains tous 0, max 0 ; 4/4/1/1 → [0,0,2,2] ; 5★ et 3 lignes → null ; plafond LV6 respecté à côté
  d'une ligne au palier 4 sur des lignes reforgées ; projection d'une ligne reforgée de base 1 → 3 (pas 4) à côté de
  deux paliers 4. `apps/renderer/test/quality.test.ts` : 4/4/3/2 → `reachable` 14/14, palier Perfect ; le test de
  signature passe le gain de 1 de la 5/4/4/2 ; la comparaison aux trois anciennes copies (sans potentiel Transistone)
  porte sur le score courant, `reachable` mis de côté — ses dispositions synthétiques ont toutes une ligne ≥ 4 et
  comptaient sur l'ancien null. `npm run typecheck` : `tsc --noEmit` sans erreur ; `npm test` : `Tests  169 passed
  (169)`, `Tests  219 passed (219)`, `Tests  819 passed (819)` ; `npm run lint` : `✖ 13 problems (0 errors, 13
  warnings)`, comme avant.
- ⏳ **Sevih, sur le fixe** : Inventaire › Reachable quality › Perfect → une 4/4/3/2 6★ Legendary y apparaît ; Builder ›
  « Transistone potential » → sa ligne au palier 2 porte `T+1`, une 4/4/3/3 ne bouge pas.

### 🐞 Inventaire : drill de Home respecté, preset de filtres visible hors portée, recherche gardée au Load, compte d'import exact (G70) (2026-10-29)
- ✅ **Quoi.** Les quatre (b) de l'audit G69, tranchés par Sevih le 29/10. Chaque rejeu du todo est devenu un test qui
  échoue sans la correction, puis passe.
- ✅ **Drill de Home.** `apps/renderer/src/screens/inventory/InventoryScreen.tsx` : au montage, l'effet du drill et
  l'auto-prune tournaient dans le même commit ; l'updater de l'auto-prune recevait l'état posé par le drill
  (`quality = {excellent}`, onglet All) avec les disponibilités de l'onglet et des emplacements quittés (session) et
  élaguait le palier : grille All non filtrée. L'auto-prune porte maintenant `if (drill) return;` et `drill` dans ses
  dépendances (seule exception à la note « À NE PAS toucher » du todo) : il repasse au rendu suivant, drill consommé,
  dans la portée du drill. Test : Inventaire laissé sur Special avec la puce Talisman, drill sur le palier d'un casque
  → onglet All, `quality` = ce palier, aucun emplacement ; échouait (`Set{}`), passe.
- ✅ **Preset hors de la portée affichée.** (i) `InventoryScreen.tsx` : l'Apply de la modale passe par `applyFilters`,
  qui bascule sur l'onglet All quand le filtre porte un emplacement absent de `TAB_SLOTS[tab]` ; la `SlotBar` montre
  alors la puce. Voie la plus simple retenue : l'écran déduit l'onglet du filtre appliqué, la modale ne change pas
  d'API (pas d'`onTabChange`) ; seul un preset chargé peut porter un tel emplacement (la modale n'a pas de pilule
  d'emplacement, `setTab` élague les autres), et la bascule se fait à l'Apply, un Cancel laisse l'onglet.
  Test : preset `slots = {talisman}` appliqué sur Gear → onglet All, puce Talisman ; échouait (`gear`), passe ; un
  preset Casque sur Gear y reste. (ii) `FilterModal.tsx` : une valeur sélectionnée dans le brouillon mais absente des
  disponibilités reste rendue, à la suite des disponibles, en `opacity-50` avec le `title` « No piece in the current
  view », et cliquable pour la retirer : Main et Sub (`StatPillGrid`, prop `unavailable`), Set et Class (la section
  s'affiche aussi quand seule une valeur sélectionnée la remplit ; le nom d'un set hors vue vient de la nouvelle prop
  `armorSetName`, `game.sets` puis `Set #id` comme dans l'écran), Star, Grade, Quality et Reachable (`pillAvailability` :
  non sélectionnée et indisponible, la pilule reste grisée et inerte comme avant). Aucun élagage ajouté à l'Apply.
  Test `apps/renderer/test/inventoryFilterModal.test.ts` (4, rendu serveur, portail remplacé par ses enfants) : Sub
  EFF hors vue ; Main SPD, Class Healer, Set « Swift » hors vue (le Set disponible non marqué) ; 5★, Epic et Perfect
  (Quality et Reachable) cliquables et marqués ; sans sélection, 4★ reste inerte et rien n'est marqué. Les trois
  premiers échouaient, passent.
- ✅ **Load garde la recherche.** `PresetsRow.load` : `onLoad({ ...filters, query: draft.query })`, pour un preset de
  l'utilisateur comme pour « Scrap candidates » ; le preset ne stocke toujours pas la recherche. Test : brouillon
  « boots », Load d'un preset Talisman → emplacements du preset, recherche « boots » ; échouait (`""`), passe.
- ✅ **Compte d'import.** `lib/storage/transfer.ts` : `mergeListMap` prend un prédicat `accept` ; les presets du Builder
  passent par `isReadableFilterPreset` (nouveau, `filterPresets.ts` : `fromSerialized` ne lève pas), ceux de
  l'Inventaire par `isReadableInventoryPreset` (nouveau, `inventoryFilterPresets.ts` : forme, `validPresetName` et
  `filters` lisibles). Une entrée refusée n'est ni fusionnée ni comptée, et un héros sans entrée neuve ne reçoit plus
  de liste vide. Test `apps/renderer/test/transfer.test.ts` (+3) : preset `{ id, name }` sans `filters` → compte 0,
  carte `{}` ; à côté d'un preset lisible → 1, seul lui écrit ; six presets d'Inventaire invalides (nom vide, 25
  caractères, nom du preset fourni, sans `filters`, JSON cassé, tableau) → 0, rien d'écrit. Échouaient (1, 2, 6),
  passent.
- ✅ **Banc des effets.** `apps/renderer/test/inventoryScreen.test.ts` (nouveau, 4) : vitest tourne sans DOM, donc
  `react` y est remplacé par un petit moteur de hooks (emplacements `useState` / `useMemo` / `useCallback` / `useRef`,
  effets lancés dans l'ordre de déclaration après le rendu, comme un commit, re-rendu tant qu'un état change) ; le
  composant est appelé comme une fonction et l'arbre rendu ne sert qu'à lire les props de `SlotBar` et `FilterModal`,
  ou à appeler celles de `PresetsRow`.
- ✅ **Docs.** `docs/todo.md` : les quatre (b) retirées, la (c) restante gardée. `wiki/Using-the-App.md` (Presets :
  Load garde la recherche, bascule sur All à l'Apply, valeur hors vue grisée et retirable). `docs/release-notes.md ›
  [Unreleased]` (trois lignes).
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur, code 0) ; `npm test` → core « Tests 169
  passed (169) », desktop « Tests 219 passed (219) », renderer « Tests 811 passed (811) » (dernière ligne) ;
  `npm run lint` → « ✖ 13 problems (0 errors, 13 warnings) », même compte qu'avant (fichier par fichier aussi).
- ⏳ **Laissé, hors périmètre** : l'auto-prune tourne toujours à chaque changement de portée, Apply compris : un preset
  qui change les emplacements ou l'onglet perd, sans le dire, une valeur absente de la nouvelle portée (ex. Casque +
  sub EFF sans casque EFF). Le cas du todo (même portée) est couvert ; ce cas-là touche l'auto-prune, à trancher.
  `docs/reference.md` donne encore « 8 tests » pour `transfer.test.ts` (déjà faux avant ce lot).
- ⏳ **Sevih** sur le fixe : Home › clic sur un palier avec l'Inventaire laissé sur Special Gear → liste filtrée sur le
  palier ; un preset enregistré sur Special Gear chargé sur Gear → bascule sur All à l'Apply.

### 🐞 Audit de bugs sur `main` (1.19.0) : deux corrections sûres, le reste au todo (G69) (2026-10-29)
- ✅ **Méthode.** Lecture du code récent (G61 à G68) puis des modules listés (Inventaire, clés `gs.*`, presets, solveur,
  desktop, `parse.ts`) ; chaque soupçon prouvé par un test vitest ou un rejeu `npx tsx` sur les vrais modules avec des
  données factices avant d'être écrit. Classement : (a) sûr et petit → corrigé ici ; (b) prouvé mais plus large ou à
  trancher, (c) plausible non prouvé → `docs/todo.md`, section « Bugs trouvés par l'audit du 2026-10-29 (G69) ».
- ✅ **(a) Presets du Builder : une entrée illisible ne cache plus toutes les autres.**
  `apps/renderer/src/lib/storage/filterPresets.ts` `loadFilterPresets` : une seule entrée sans `filters` (sauvegarde
  retouchée à la main, fusionnée par `applyBackup`, qui n'exige qu'un `id`) faisait lever `fromSerialized`
  (`f.excludedHeroes` sur undefined) et le `catch` global rendait `{}` : plus aucun preset au Builder, et le premier
  « Save » suivant écrivait cette carte vide par-dessus les bons. Rejeu `npx tsx` : un preset local, import d'un
  `{ id: "x", name: "broken" }` → message « 1 preset », puis `loadFilterPresets()` → aucune clé. Correction : chaque
  entrée passe par un `try`, une entrée qui lève est sautée (`flatMap`). Test `apps/renderer/test/filterPresets.test.ts`
  (+2 : entrée sans `filters` sautée, les autres héros et presets chargés ; import d'une sauvegarde abîmée qui laisse
  le preset local lisible) : 2 échecs sans la correction, 12/12 avec.
- ✅ **(a) Date des fichiers exportés en heure locale.** `design/settings/BackupPane.tsx` (`gear-solver-backup-…`) et
  `screens/home/ExportRosterButton.tsx` (`outerpedia-roster-…`) prenaient `toISOString().slice(0, 10)`, le jour UTC :
  exporté à 00:30 à Paris le 30/10, le fichier s'appelait `…-2026-10-29.json` (rejeu `TZ=Europe/Paris`). Nouveau
  `apps/renderer/src/lib/dateStamp.ts`, `localDateStamp(ms)` (`getFullYear` / `getMonth` / `getDate`), appelé aux deux
  endroits. Test `apps/renderer/test/dateStamp.test.ts` (2) : Paris 00:30, l'ancienne expression y rend le 29
  (assertion gardée dans le test) et `localDateStamp` le 30 ; Los Angeles 23:30 (UTC au lendemain) → le jour même.
- ✅ **(b) et (c) : 4 (b), 2 (c)**, au todo. Le plus lourd : un clic sur un palier de Home peut ouvrir l'Inventaire
  non filtré (l'auto-prune élague le drill avec les disponibilités de l'onglet quitté). Puis : un preset de filtres
  appliqué hors de sa portée (emplacement d'un autre onglet, Main / Sub / Set / Class absents) vide la grille sans
  puce visible ; Load efface la recherche en cours ; l'import compte des entrées que le chargeur jette. En (c) : la clé
  `num` des presets du jeu quel que soit `PresetType`, l'auto-prune sur un inventaire pas encore chargé.
- ✅ **Examiné sans rien trouver** (pour ne pas refaire) : `screens/inventory/filters.ts` (codec, `readBaseRolls` et les
  formes G62 / G65, champs Set ou booléens absents d'une session ancienne, `activeFilterCount` qui compte chaque
  dimension — les emplacements exceptés, voulu —, `reachableTier`, Base rolls `not` et talismans) ;
  `lib/storage/inventoryFilterPresets.ts` (lecture tolérante, écrasement par nom) ; `hooks/usePersistedState.ts`
  (`jsonWithSets`, valeur illisible → défaut) ; les autres clés `gs.*` : `rankPriority` / `heroPriority` /
  `presetPriority` (rang non numérique lu « non classé », compactage), `excludedPieces`, `savedBuilds` (migrations),
  `heroFilters`, `presetHeroes`, `worklist` (garde de forme, un par héros), `dataHash` (élagage), `transfer`
  (fusions) ; les effets qui écrivent ce qu'ils lisent (remplissage des rangs de Builds et Presets : converge en un
  passage, `seen` persisté ; auto-prune : rend `prev` à taille égale, pas de boucle) ; `RankInput` ;
  `lib/presets/presetHolds.ts` (`presetBlockedUids`, tri ∞ − ∞ = NaN rattrapé par `|| a - b`) et le pool de gemmes
  (mêmes règles que le pool de pièces ; `bestEeGemsFor` sans rangs ni verrous, déjà assumé le 27/10) ;
  `lib/solver/reroll.ts` et `lib/quality.ts` (éligibilité, plafond LV6, `reachable` borné au max) ; desktop : routes
  d'`api-handler.ts` (chaque promesse a son `catch` ; `readBody` sans écouteur `error` ne fait pas tomber le serveur,
  Node n'émet `error` sur la requête que si quelqu'un l'écoute), `equip-events.ts` (pliage idempotent, lignes
  déchirées, uids ≤ 2^53 : les uids réels plafonnent vers 6·10⁹), `data-sync.ts` (tout ou rien, facultatif sur 404
  seulement ; le hash d'outerpedia couvre `items.json`, sa publication a bien changé le hash, donc pas de cache
  « fresh » qui l'ignore), `updater.ts` (rejets attrapés) ; renderer : promesses du suivi de capture et de la synchro
  (toutes absorbées) ; `packages/core/src/parse.ts` (ticks toujours posés, uids de preset en chaîne).
- ✅ **Docs** : `docs/release-notes.md › [Unreleased]` (deux lignes). Aucun passage de `docs/` ou `wiki/` rendu faux (les
  tables de tests de `reference.md` ne listent ni `filterPresets.test.ts` ni les exports).
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur, code 0) ; `npm test` → core « Tests 169
  passed (169) », desktop « Tests 219 passed (219) », renderer « Tests 800 passed (800) » (dernière ligne) ;
  `npm run lint` → « ✖ 13 problems (0 errors, 13 warnings) », même compte qu'avant.
- ⏳ **Sevih** : trancher les quatre (b) du todo (le drill de Home d'abord) ; sur une capture avec des presets Master
  League, regarder si des `Num` se recoupent avec les presets classiques.

### 🎯 Inventaire : filtre « Reachable quality », le palier atteignable avec une Transistone (G68) (2026-10-29)
- ✅ **Pourquoi.** Le détail d'une pièce affiche déjà « → N reachable » (score avec la meilleure ligne montée au stade 4
  par une Transistone) mais rien ne permettait de trier l'inventaire sur ce potentiel : une 6★ Legendary « Good » qui
  passerait « Excellent » après un reroll se noyait dans les autres « Good ».
- ✅ **Filtre** (`apps/renderer/src/screens/inventory/filters.ts`) : `FilterState.reachable: Set<QualityTier>`, vide par
  défaut, ajouté à la liste des Sets de `FILTER_CODEC` (sinon perdu au rechargement et dans les presets de G67) et
  compté par `activeFilterCount`. `reachableTier(p)` exportée : `qualityTierFromScore(q.reachable ?? q.current, q.max)`
  quand `p.quality` existe, null sinon — une pièce sans potentiel compte à son palier courant, une pièce sans score
  (talisman, EE, non tirée) ne passe jamais le filtre, comme pour Quality. `matchesFilters` : sémantique OR sur les
  paliers cochés. Une session ou un preset enregistrés avant lisent le défaut vide.
- ✅ **Modale** (`FilterModal.tsx`) : section « Reachable quality » juste sous la rangée Class restriction / Quality,
  mêmes pilules (`QUALITY_TIERS`, couleurs `QUALITY_TONE`), `title` = `QUALITY_REACHABLE_HELP`. `InventoryScreen.tsx`
  calcule `availableReachable` dans la même passe que `availableQualities` (pilules grisées hors de la vue) et élague
  la sélection devenue indisponible dans le même effet que les autres dimensions.
- ✅ **Docs** : `wiki/Using-the-App.md` (paragraphe Reachable quality sous la liste des filtres).
- ✅ **Tests** `apps/renderer/test/inventoryReachable.test.ts` (6) : une 6★ Legendary 3/3/3/2 « good » (11/14,
  atteignable 13/14 = 93 %) gardée par `reachable = {excellent}` et rejetée par `quality = {excellent}` ; une pièce
  sans potentiel (ligne déjà au stade 4, ou 5★) a pour `reachableTier` son palier courant ; un talisman ne passe pas ;
  aller-retour du codec avec `reachable` rempli, ancien filtre sans le champ lu vide ; `activeFilterCount` compte le
  filtre. `npm run typecheck` : `tsc --noEmit` sans erreur (dernière ligne) ; `npm test` : `Tests  796 passed (796)`
  (renderer, dernière ligne ; core 169, desktop 219) ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`,
  comme avant.
- ⏳ À voir par Sevih : la section en jeu (placement sous Quality, grisage des pilules) sur un vrai inventaire.

### 💾 Inventaire : presets de filtres enregistrables (Load / Save as… / Delete) et preset fourni « Scrap candidates » (G67) (2026-10-29)
- ✅ **Pourquoi.** Le tri du rebut repose chaque jour sur le même jeu de filtres (5★ / 6★, Base rolls `not` + « at
  least 3/3/3/X », +0, T0, non reforgée, sans les pièces portées) qu'il fallait recocher à la main ; et tout autre jeu
  de filtres récurrent se reconstruisait de zéro.
- ✅ **Module** `apps/renderer/src/lib/storage/inventoryFilterPresets.ts` : clé localStorage `gs.inv.filterPresets`,
  liste globale (pas par héros, contrairement à `filterPresets.ts` du Builder, non réutilisé) de
  `{ id, name, filters, createdAt }` où `filters` est la chaîne de `FILTER_CODEC.serialize`, `query` vidée à
  l'enregistrement. Lecture tolérante : une entrée sans id / nom / chaîne / date, au nom invalide, ou dont la chaîne
  n'est pas un objet JSON est ignorée ; `FILTER_CODEC.deserialize` à la lecture, donc un preset enregistré avant un
  champ du filtre lit son défaut actuel. `validPresetName` : nom rogné de 1 à 24 caractères, le nom du preset fourni
  refusé. `saveInventoryFilterPreset(name, filters)` écrase sur place (même id, même rang) le preset du même nom, sinon
  ajoute en fin de liste (`crypto.randomUUID()`) ; `deleteInventoryFilterPreset(id)` ; `loadInventoryFilterPresets()`
  dans l'ordre d'enregistrement.
- ✅ **Preset fourni** `SCRAP_CANDIDATES` : défini en code sur `emptyFilters()` (il suit le filtre), jamais stocké,
  `filters()` rend des Sets neufs à chaque appel : étoiles 5 et 6, Base rolls `{ op: "gte", lines: [3, 3, 3, null],
  not: true }`, `enhanceZero`, `breakthroughZero`, `notReforged`, `showEquipped: false`. Son `title` : « Keeps the
  unequipped 5★ and 6★ gear at +0, T0 and never reforged that lacks three sub lines at base tier 3 or better. »
- ✅ **Modale** (`FilterModal.tsx`) : `PresetsRow`, une rangée « Presets » entre l'en-tête et le corps : sélecteur
  (« — », « Scrap candidates », puis les presets de l'utilisateur ; le `title` du preset fourni sur l'option et sur le
  sélecteur quand il est choisi), `Load` remplace le draft (Apply reste à faire), `Save as…` ouvre un champ inline
  (`maxLength` 24, Entrée enregistre, Échap ferme le champ sans fermer la modale) avec Save (désactivé sur un nom
  invalide, `title` « Overwrites the preset of the same name. » quand le nom existe) et Cancel, `Delete` à droite,
  actif sur un preset de l'utilisateur seulement. La liste est relue à chaque ouverture de la modale (la rangée ne
  monte qu'ouverte). Un preset porte tout `FilterState` (emplacements compris) sauf la recherche ; l'onglet All / Gear
  / Special n'en fait pas partie.
- ✅ **Sauvegarde** (`lib/storage/transfer.ts`) : `BackupBundle.inventoryFilterPresets` (facultatif, une sauvegarde
  antérieure se lit sans), exporté par `buildBackup` ; à l'import, une entrée dont l'id OU le nom existe déjà est
  sautée (l'entrée locale gagne, comme pour les builds), le reste copié tel quel ; `ImportResult.inventoryPresets`.
  `design/settings/BackupPane.tsx` additionne ce compte à celui des presets du Builder dans le message d'import (même
  libellé « N presets »).
- ✅ **Tests** : `apps/renderer/test/inventoryFilterPresets.test.ts` (9 cas) : aller-retour d'un `FilterState` à Sets
  (emplacements, étoiles, sous-stats en AND, sets, Base rolls `not`, recherche vidée, chaîne stockée), entrées invalides
  ignorées (null, sans filtres, JSON cassé, tableau, nom vide ou de 25 caractères) et stockage illisible, entrée d'avant
  un champ, nom repris écrasé sur place, noms refusés (vide, 25 caractères, celui du preset fourni ; 24 accepté),
  suppression ; « Scrap candidates » par `matchesFilters` sur des `UiPiece` du fil : 6★ 2/2/1/0 et 6★ 3/2/2/1 libres à
  +0 T0 non reforgées gardées, 6★ 3/3/3/0, 5★ 2/2/2/2 +3, 4★ 1/1/1/1 et un talisman rejetés, une pièce portée
  rejetée. `apps/renderer/test/transfer.test.ts` (+2) : export de la liste, import qui ne prend que l'entrée neuve
  (id et nom déjà présents sautés), sauvegarde sans le champ.
- ✅ **Docs** : `wiki/Using-the-App.md` (puce « Presets » dans l'Inventaire, la note de relance dit que les presets
  restent, la ligne Backup cite les presets de l'Inventaire) ; `docs/release-notes.md › [Unreleased]` une ligne.
  `docs/todo.md` n'avait pas d'item correspondant : inchangé.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur, code 0) ; `npm test` → core « Tests 169
  passed (169) », desktop « Tests 219 passed (219) », renderer « Tests 790 passed (790) » ; `npm run lint` → « ✖ 13
  problems (0 errors, 13 warnings) », même compte qu'avant. Pas de rendu réel possible ici (ni `npm run dev` ni
  Electron) : la rangée n'a été vérifiée qu'à la lecture.
- ⏳ **Sevih** sur le fixe : Inventaire › Filter › Presets › « Scrap candidates » › Load › Apply → la liste du rebut
  attendue ; Save as… un jeu de filtres, fermer, rouvrir, Load ; reprendre le même nom (écrasé) ; Delete ; la rangée
  à juger à l'œil (largeur du sélecteur, champ nom inline) ; une sauvegarde Settings › Backup qui ramène les presets.

### 🔎 Inventaire : filtre « Base rolls » en toutes lettres avec inversion `not`, talismans et EE exclus, cases « +0 only » / « T0 only » / « Not reforged » (G66) (2026-10-29)
- ✅ **Pourquoi.** Essai de G65 sur le fixe (29/10) : les symboles ≥ > = ≤ < se lisent mal dans le sélecteur ; la
  recherche la plus fréquente, « tout ce qui n'a pas au moins trois lignes à 3 de base », ne s'écrivait pas (« < 3/3/3/X »
  jette une 3-2-2-1 qu'il faut garder) ; et les talismans / EE, rendus 0/0/0/0 par `baseRollPattern`, passaient
  « less than 2/2/2/2 » et polluaient la liste des pièces à vendre. Il manquait aussi trois critères simples de tri du
  rebut : pièce à +0, sans percée, jamais reforgée.
- ✅ **Opérateurs en lettres** (`FilterModal.tsx`) : `BASE_ROLLS_OPS` affiche `at least` (gte), `more than` (gt),
  `exactly` (eq), `at most` (lte), `less than` (lt), même ordre et mêmes valeurs stockées ; le `title` du sélecteur
  dit « Every line of the piece, best first, must be <op> the chosen tier; X = any. » avec l'opérateur choisi.
- ✅ **Inversion** (`filters.ts`) : `BaseRollsFilter` gagne `not: boolean` (false par défaut) ; `matchesFilters` calcule
  le résultat du motif puis rejette la pièce si `match === not`. Case `not` à droite des quatre sélecteurs (le
  `Checkbox` de la modale). `not` + « at least 3/3/3/X » garde une 3-2-2-1 et rejette une 3-3-3-0. Un motif inactif
  (quatre X) reste inactif, `not` coché ou non.
- ✅ **Talismans et EE exclus** : quand le filtre Base rolls est actif, `hasNoRolledSubs(p)` fait échouer la pièce AVANT
  l'inversion. Critère repris de `qualityScore` (`lib/quality.ts`), celui qui rend `quality` null : emplacement
  Talisman ou EE (`slot` `talisman` / `exclusive` côté UI, `ooparts` / `exclusive` côté core) ou aucune sous-stat
  (`subs.length === 0`) ; la troisième condition de `qualityScore` (pas d'étoile) n'est pas reprise, elle ne dit rien
  des lignes tirées. `baseRollPattern` est inchangé (il rend toujours 0/0/0/0 pour ces pièces, le filtre ne le lit
  plus pour elles).
- ✅ **Trois cases** : `FilterState` gagne `enhanceZero` (`enhance === 0`), `breakthroughZero` (`bt === 0`) et
  `notReforged` (`reforge.n === 0`), false par défaut, comptés chacun par `activeFilterCount`, appliqués sur tous les
  onglets. Dans l'en-tête de la modale, à côté de « Exclude equipped gear » : « +0 only », « T0 only », « Not
  reforged ». Les cinq cases de l'en-tête passent d'une rangée flex à une grille de trois colonnes (deux rangées) :
  cinq `Checkbox` en `w-full` sur une rangée de modale `max-w-2xl` auraient coupé les libellés sur deux lignes.
- ✅ **Stockage** : la clé `gs.inv.filters.v3` ne change pas. Les trois champs absents d'une session existante prennent
  false par le recouvrement sur `emptyFilters()` déjà en place ; `readBaseRolls` lit `not === true`, false sinon (forme
  G65 sans `not` comme migration G62).
- ✅ **Tests** : `apps/renderer/test/inventoryBaseRolls.test.ts` (15 → 24 cas) : « less than 2/2/2/2 » ne garde ni
  talisman ni EE, `not` + « at least 2/2/2/2 » non plus (et garde une 2-2-2-1) ; un motif inactif montre encore un
  talisman ; `not` + « at least 3/3/3/X » garde 3-2-2-1, rejette 3-3-3-0 (et « less than 3/3/3/X » jette 3-2-2-1) ;
  « +0 only » rejette +3, « T0 only » rejette bt 1, « Not reforged » rejette `reforge.n` 1 ; `activeFilterCount`
  compte chaque case ; un état v3 stocké sans les trois champs ni `not` se lit avec false ; aller-retour du codec avec
  `not`. Les attentes de migration G62 portent désormais `not: false`.
- ✅ **Docs** : `wiki/Using-the-App.md` (la phrase de G65 passe aux opérateurs en lettres, décrit `not` avec l'exemple
  3/3/3/X, dit que Talisman et EE ne passent jamais un filtre actif ; la liste des filtres cite les trois cases) ;
  `docs/release-notes.md › [Unreleased]` gagne deux lignes (Base rolls en lettres avec not et pièces à gemmes exclues ;
  les trois cases). L'entrée G65 ci-dessous reste telle quelle, c'est un journal. `docs/todo.md` n'avait pas d'item
  correspondant : inchangé.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur, code 0) ; `npm test` → core « Tests 169
  passed (169) », desktop « Tests 219 passed (219) », renderer « Tests 779 passed (779) » ; `npm run lint` → « ✖ 13
  problems (0 errors, 13 warnings) », même compte qu'avant. Pas de rendu réel possible ici (ni `npm run dev` ni
  Electron) : la modale n'a été vérifiée qu'à la lecture.
- ⏳ **Sevih** sur le fixe : Inventaire › Filter › Base rolls `not` + « at least 3/3/3/X » → les 3-2-2-1 restent, les
  3-3-3-x partent, aucun talisman ni EE ; « less than 2/2/2/2 » sans talisman ni EE ; l'en-tête de la modale (deux
  rangées de cases) à juger à l'œil ; « +0 only » + « Not reforged » pour le rebut.

### 🔎 Inventaire : filtre « Base rolls » refait, un opérateur (≥, >, =, ≤, <) appliqué ligne à ligne et X libre, à la place de « at least » / « worse than » (G65) (2026-10-29)
- ✅ **Pourquoi.** Retour du 29/10 sur le fixe : le « worse than 2/2/2/2 » de G62 voulait dire « au moins une ligne sous
  son minimum », si bien qu'une 3/3/1/1 restait visible alors que Sevih y lit « aucune ligne à 2 ou plus ». La règle
  voulue : le motif se lit ligne à ligne, meilleure ligne d'abord, et CHAQUE ligne doit satisfaire `ligne <op> valeur` ;
  « X » sur une ligne = pas de contrainte. Les deux modes de G62 disparaissent.
- ✅ **Filtre** (`screens/inventory/filters.ts`) : `FilterState.baseRolls` devient `{ op: "gte" | "gt" | "eq" | "lte" |
  "lt"; lines: [v, v, v, v] }`, `v` = 0..4 ou `null` (= X), défaut `≥ X/X/X/X` ; inactif (et non compté par
  `activeFilterCount`) tant que les quatre lignes sont X. `matchesFilters` prend `baseRollPattern(p)` (inchangé : paliers
  de base triés décroissants, complétés par 0, reforges ignorées) puis exige, pour chaque ligne, `lines[i] === null ||
  stage <op> lines[i]` (`compareStage`). Pas de cas spécial pour 0 : « < 0 » ne passe jamais, « ≤ 0 » passe à 0
  seulement, et la 4e ligne d'une pièce à trois lignes vaut 0 (« = 3/3/3/1 » l'exclut).
- ✅ **Migration de l'état stocké** : `FILTER_CODEC.deserialize` passe `baseRolls` par `readBaseRolls`, qui lit la
  nouvelle forme (valeur hors 0..4 → X) ou celle de G62 (`atLeast` → `gte`, `below` → `lt`, minimum 0 → X) et retombe
  sur le défaut pour tout le reste ; `serialize` n'écrit que la nouvelle forme. La lecture tolérant l'ancien état, la clé
  `gs.inv.filters.v3` ne change pas.
- ✅ **Modale** (`FilterModal.tsx`) : la section « Base rolls » perd la bascule `BaseRollsModeToggle` ; le « ≥ » fixe
  devant les quatre sélecteurs devient un sélecteur d'opérateur (≥ par défaut, puis >, =, ≤, <, même style que les
  sélecteurs de ligne), et les sélecteurs de ligne proposent « X, 0, 1, 2, 3, 4 » (X par défaut, à la place de « any,
  1..4 »). Aide d'une ligne : « Initial tiers of the sub-stats, best line first, before reforge and enhancement. Every
  line must match; X = any. ». La pastille du compte du bouton Filter est inchangée ; rien d'autre ne bouge.
- ✅ **Tests** : `apps/renderer/test/inventoryBaseRolls.test.ts` repris (15 cas, dont les 3 de `baseRollPattern`
  inchangés) : « < 2-2-2-2 » exclut 3/1/3/1 et 2/2/2/2, garde 1/1/1/1 ; « ≤ 2-2-2-2 » garde 2/2/2/2 ; « ≥ 4-3-X-X »
  garde 4/3/1/0, 4/4/4/4 et 3/4/1/1 (trié 4/3/1/1), exclut 3/3/3/3 et 4/2/2/2 ; « = 3-3-3-1 » garde 3/3/3/1 (aussi
  saisie 1/3/3/3) et exclut 3/3/3/0, 3/3/3/2, 4/3/3/1 ; « > » et les lignes à 0 ; reforge sans effet ; « ≥ X-X-X-X »
  inactif et non compté ; codec aller-retour (X compris), migration des deux modes de G62, écriture de la seule
  nouvelle forme, état sans `baseRolls` → défaut.
- ✅ **Docs** : `wiki/Using-the-App.md` (la phrase de G62 décrit l'opérateur et X, avec les trois exemples) ;
  `docs/release-notes.md › [Unreleased]` gagne « Base rolls filter: pick an operator and use X for a free line » (la
  ligne de G62 est déjà publiée dans `## [1.17.0]`, elle reste). `docs/todo.md` n'avait pas d'item correspondant :
  inchangé.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur) ; `npm test` → core « Tests 169 passed (169) »,
  desktop « Tests 219 passed (219) », renderer « Tests 770 passed (770) » ; `npm run lint` → « ✖ 13 problems (0 errors,
  13 warnings) », inchangé. Pas de rendu réel possible ici (ni `npm run dev` ni Electron) : la modale n'a été vérifiée
  qu'à la lecture.
- ⏳ **Sevih** sur le fixe : Inventaire › Filter › Base rolls « < 2-2-2-2 » → plus aucune pièce avec un 3 ou un 4 ;
  « ≥ 4-3-X-X » → seulement les pièces dont les deux meilleures lignes sont 4 puis au moins 3. Un filtre G62 resté en
  session doit revenir converti (« worse than » → « < », 0 → X).

### 📜 Inventaire : la grille défile seule sous un en-tête fixe, virtualisation effective (hauteur bornée) (G64) (2026-10-29)
- ✅ **Pourquoi.** Relevé du 28/10 sur le fixe (1 575 pièces) : en descendant dans l'Inventaire, l'en-tête (onglets,
  compteurs, `SlotBar`, tri, « Filter ») partait avec la grille, et le défilement ramait. Cause confirmée à la lecture :
  `App.tsx` posait `<main className="min-h-[calc(100vh-60px)]">`, une hauteur MINIMALE ; le `h-full` des écrans qui en
  dépendent (Inventaire, Builds, Presets, Builder) valait donc `auto`, le conteneur de `VirtualGearGrid` (`flex-1 min-h-0
  overflow-y-auto`) s'étirait à toute la liste, c'était la PAGE qui défilait, et le virtualiseur, dont la fenêtre était
  aussi haute que la liste, montait toutes les tuiles. Mesure (nouveau test, géométrie de la grille : tuile 96 px,
  écart 4, overscan 4, 10 colonnes à 1 000 px) : 1 500 pièces → **1 500 tuiles montées** avec un conteneur à la hauteur
  de la liste (l'avant), **100** avec un conteneur borné à 600 px (l'après, fenêtre minimale de l'app), **130** à 900 px
  et **170** à 900 px défilé à la ligne 100 (la fenêtre reste plate).
- ✅ **Hauteur bornée** : `PageBackground` (`design/Shell.tsx`) accepte un `className` ; `App.tsx` en fait une colonne
  flex `h-screen overflow-hidden` (barre du haut, barre de statut quand elle s'affiche, `main`, ligne « Manual
  fallback » sans capture) et `main` devient `min-h-0 flex-1 overflow-hidden` : une hauteur FIXE, le reste de la
  fenêtre, qui suit aussi l'apparition de la barre de statut (pas de `calc(100vh-60px)` magique). La page elle-même ne
  défile plus ; chaque écran défile dans sa zone.
- ✅ **Écran par écran.** **Inventaire** : racine `h-full` désormais résolue ; onglets, `SlotBar`, tri et « Filter »
  restent en place, `parentRef` de `VirtualGearGrid` est la seule zone qui défile ; le panneau de détail (`ItemDetail`,
  `h-full` + son `overflow-y-auto`) est borné lui aussi et défile dans son cadre. **Builds** et **Presets** : leur
  barre du haut (filtres / en-tête) reste en place et la liste défile dans la zone `flex-1 min-h-0 overflow-y-auto`
  qu'elles avaient déjà (prévue pour ça, jamais active). **Builder** : la chaîne de hauteur définie qu'il attendait
  (wrapper `h-full` du montage permanent) fonctionne : barre d'outils et table des résultats (hauteur fixe, déjà
  virtualisée) restent, la bande d'équipement et la colonne de droite (`w-72`) défilent chacune dans leur
  `overflow-y-auto`. **Home** et **Worklist**, sans zone défilante à eux, sont enveloppés dans `App.tsx` d'un
  `<div className="h-full overflow-y-auto">` : ils défilent comme avant, sous la barre du haut. **Settings** et les
  autres modales (`fixed inset-0`) ne bougent pas. Aucun écran ne se retrouve coupé ou sans ascenseur.
- ✅ **Rendus.** Pas de rendus en masse à corriger : les props de `GearTile` (`memo`) sont déjà stables (`onSelect` et
  `toggleExclude` en `useCallback`, `sorted` et `charsByUid` en `useMemo`) ; la lenteur venait des 1 500 tuiles montées.
  `VirtualGearGrid.tsx` exporte sa géométrie (`TILE_SIZE`, `TILE_GAP`, `GRID_OVERSCAN`, `gridColumns`) pour le test, sans
  changer le calcul ; son commentaire dit que la fenêtre exige un parent borné.
- ✅ **Effet visible annexe** : sans capture, la ligne « Manual fallback » sous `main` est maintenant collée en bas de la
  fenêtre au lieu d'être repoussée sous le pli par la hauteur minimale. Rien d'autre ne change (espacements, en-têtes,
  largeurs) ; la position de défilement de la grille ne survit pas au changement d'onglet (remontage, comme avant).
- ✅ **Tests** : nouveau `apps/renderer/test/inventoryGridWindow.test.ts` (4) — le `Virtualizer` de
  `@tanstack/react-virtual` piloté sans DOM (rect et offset fournis à la main, faute de jsdom dans le dépôt) avec la
  géométrie de la grille : 10 colonnes à 1 000 px ; conteneur à la hauteur de la liste → 1 500 tuiles ; borné à 600 px →
  au plus une fenêtre + overscan, moins d'un dixième des pièces ; défilé profond → fenêtre de même taille.
- ✅ **Docs** : `docs/release-notes.md › [Unreleased]`. `wiki/Using-the-App.md` ne décrit pas le défilement, `docs/todo.md`
  n'avait pas d'item correspondant : inchangés.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur) ; `npm test` → core « Tests 169 passed (169) »,
  desktop « Tests 219 passed (219) », renderer « Tests 765 passed (765) » ; `npm run lint` → « ✖ 13 problems (0 errors,
  13 warnings) », inchangé. Pas de rendu réel possible ici (ni `npm run dev` ni Electron) : la mise en page n'a été
  vérifiée qu'à la lecture des classes.
- ⏳ **Sevih** sur le fixe : Inventaire, défiler jusqu'en bas → l'en-tête et « Filter » restent visibles, défilement
  fluide ; chaque autre onglet (Home, Builds, Presets, Builder, Worklist, et Settings) défile encore jusqu'à son bas,
  y compris avec la barre de statut et son log ouverts.

### 🗂️ Données : table `items.json` du contrat synchronisée (facultative) et exposée au renderer, `itemNameOf` (G63) (2026-10-28)
- ✅ **Pourquoi.** outerpedia ajoute au contrat solver une table des objets hors équipement (A83 :
  `{ [id]: { name, icon, itemType, itemSubType, grade, canSell, sellPrice } }`) pour nommer les matériaux, monnaies et
  consommables que l'app ne sait aujourd'hui dire que par leur id. La table n'est pas encore publiée : la synchro devait
  la connaître sans échouer sur son absence, puisqu'elle livre tout ou rien (un artefact manquant refusait la synchro
  entière, au checkout comme en repo, et rendait le cache « incomplet »).
- ✅ **Liste** : `apps/desktop/src/solver-files.json` gagne `items.json` (22 noms) ; nouveau
  `apps/desktop/src/solver-files-optional.json` (`["items.json"]`), le sous-ensemble dont l'absence à la source n'est pas
  une erreur, importé comme la liste par `data-sync.ts` (`OPTIONAL_SOLVER_FILES`) et par `data/sync.mjs`.
- ✅ **Synchro de l'app** (`apps/desktop/src/data-sync.ts`) : en CHECKOUT, un facultatif absent est sauté ; en REPO, un
  **404** seulement le saute — tout autre échec (5xx des deux hôtes, réseau) refuse la synchro comme pour une table
  obligatoire. Les autres tables sont livrées, le message `synced` ajoute « ; items.json not published yet, skipped »
  (c'est la ligne `data sync: synced — …` du log de `main.ts`), une copie déjà en cache reste en place. Publiée, la table
  est livrée et refusée (JSON cassé) comme les autres. `cacheComplete` n'exige plus que les fichiers obligatoires : un
  cache sans `items.json` reste « fresh » à hash égal et sert de repli hors ligne.
- ✅ **`data/sync.mjs`** : un facultatif absent du checkout donne une ligne `optional artifact not published yet: <chemin>;
  skipped` sur stdout et la suite continue ; la PR quotidienne (`data-sync.yml`) ne tombe donc pas sur son absence. Un
  `items.json` présent mais illisible sort en erreur comme avant. Le dépôt n'embarque pas de `data/derived/items.json` :
  il arrivera par la PR de synchro une fois la table publiée.
- ✅ **Renderer** : `GameData.items: ItemsTable` (`ItemInfo` = `{ name: string | null; icon: string | null; itemType;
  itemSubType; grade; canSell; sellPrice }`, `packages/core/src/gamedata.ts`), chargé par `loadGameData`
  (`apps/renderer/src/data.ts`) via `getJSON("/gamedata/items.json")`, `{}` sur 404 — le serveur desktop (`serveStatic`,
  `api-handler.ts`, aussi monté par Vite en dev) répond un 404 propre à un fichier absent, que `getJSON` lit en null, sans
  faire tomber le chargement. Helpers `itemNameOf(game, id)` (nom, ou null : pas de table, id inconnu, objet sans nom) et
  `itemLabel(game, id)` (le nom, ou `item <id>`). Aucun écran ne s'en sert encore (hors périmètre), d'où ni
  release-notes ni changement visuel.
- ✅ **Tests** : `apps/desktop/test/data-sync.test.ts` (110) — REPO : source sans `items.json` (404) → 21 tables livrées,
  message dit, SHA enregistré ; copie en cache gardée sur 404 ; table publiée livrée (22) ; 5xx sur `items.json` → échec,
  cache intact ; `items.json` non JSON → refus ; un AUTRE fichier en 404 → toujours un échec ; cache sans `items.json` →
  « fresh » et repli « offline ». CHECKOUT : sans `items.json` → 21 tables copiées, message dit ; non JSON → refus ; les
  tests « fichier manquant » tournent sur les tables obligatoires. `data/sync.mjs` : sans `items.json` la ligne de log
  sort et le script va jusqu'à la table obligatoire manquante suivante, `data/derived` intact ; `items.json` non JSON →
  sortie non nulle ; liste et sous-liste facultative cohérentes. `apps/desktop/test/server.test.ts` : un fichier absent de
  `/gamedata/` → 404. Nouveau `apps/renderer/test/items.test.ts` (4) : 404 → `items` vide, données chargées ; table
  présente → `game.items` ; `itemNameOf` / `itemLabel` (id nombre ou chaîne, inconnu, sans nom, table vide, pas de
  donnée). Fixture `packages/core/test/parse.test.ts` : `items: {}`.
- ✅ **Docs** : `docs/data-schema.md` + `wiki/Data-Schema.md` (la table, sa forme, son caractère facultatif),
  `docs/reference.md` + `wiki/Engine-Reference.md` (ligne de la table des dérivés, 22 artefacts, l'exception des
  facultatifs), `docs/architecture.md` + `wiki/Architecture.md` (22 artefacts). `docs/todo.md` n'en parlait pas.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` (sans erreur) ; `npm test` → core « Tests 169 passed (169) »,
  desktop « Tests 219 passed (219) », renderer « Tests 761 passed (761) » ; `npm run lint` → « ✖ 13 problems (0 errors,
  13 warnings) », inchangé.
- ⏳ **Sevih** : après la promotion d'A83 côté outerpedia et la PR de synchro mergée, `data/derived/items.json` existe et
  `game.items` n'est plus vide (Settings › Debug ou la console). D'ici là, le log de lancement dit « items.json not
  published yet, skipped ». Une table retirée plus tard de la source laisserait sa dernière copie en cache (choix
  assumé : elle ne sert qu'à nommer).

### 🩹 Capture : la dissolution faite en jeu retire enfin la pièce, pliée d'après la requête journalisée (plugin 0.5.1) (2026-10-28)
- ✅ **Pourquoi.** G44 pliait `/item/dissolve` d'après le `ItemList` de sa RÉPONSE (« les pièces dissoutes, quantité 0 »).
  Une capture réelle du 28/10 dit le contraire : `CWebRES_ItemDissolve` ne porte que `RewardList` (deux `WSRewardData`,
  `RT_TOTAL` et `RT_NORMAL`, avec les matériaux reçus — `WSItemData` à `ItemUID` 0, par ex. l'objet 21102 × 40 — et des
  `AssetList`), aucun `ItemList` au premier niveau ; le client retire les pièces d'après SA requête
  (`CUIItemClear.RequestItemDissolve` → `CPlayer.ItemInventory.RemoveItem(uid)` sur chaque uid envoyé), comme pour la vente.
  Depuis G44, une dissolution faite en jeu ne retirait donc jamais la pièce avant le lobby (le cas que G54 avait prévu).
- ✅ **Plugin 0.5.0 → 0.5.1** (`tools/capture-steam/src/Plugin.cs`, `GearSolverCapture.csproj`) : `/item/dissolve` quitte
  `Journal` (réponse seule) et rejoint les chemins à requête de G59 — postfix sur `CWebRES_ItemDissolve.OnApply` par
  `HookOnApply`, propriété `CWebREQ_ItemDissolve.ItemList` (`List<string>`) copiée dans la file du writer, ligne
  `{ seq, at, path, req: { ItemList }, res }`, la réponse vue pour ce chemin en `res`. Classe, méthode ou champ absent :
  avertissement et chemin non journalisé, comme pour la vente et le verrou. Doc XML du plugin et README (table des hooks,
  table des chemins à requête, ligne `/item/dissolve` retirée de la table des améliorations, table Output) suivent.
- ✅ **Desktop** (`apps/desktop/src/equip-events.ts`) : `/item/dissolve` sort de `ITEM_FIELDS` ; un ensemble
  `REMOVED_BY_REQUEST` (`/item/sell`, `/item/dissolve`) plie chaque uid de `req.ItemList` en entrée simple à quantité 0
  (`soldOf` renommé `removedOf`) — retrait, `clearPresetSlots` compris. `res.ItemList` n'est plus lu. Une ligne
  `/item/dissolve` sans `req` (journal d'un plugin 0.5.0) compte en `skipped`, sans exception : la pièce attend le lobby.
  Les matériaux reçus (`RewardList`) ne sont PAS pliés : ce ne sont pas des pièces, et leurs entrées à `ItemUID` 0 n'ont
  pas d'uid de pile à mettre à jour.
- ✅ **Tests** (`apps/desktop/test/equip-events.test.ts`, 42) : réponse de dissolution façonnée d'après la capture
  (`RewardList` seul) ; dissolution de deux pièces, l'une équipée, l'une dans un preset (4 changements, 0 ignoré, aucun
  matériau ajouté, entrée intacte) ; lignes sans `req`, avec un `res.ItemList` à 0 (non lu) et avec des uids inconnus ou
  nuls (0 changement, 4 ignorés) ; mélange avec équipement, verrou, amélioration et vente ; idempotence avec une
  dissolution dans la suite. Le test G44 « pieces listed at 0 » est retiré (comportement faux), celui des presets et le
  mélange passent à `req`.
- ✅ **Docs** : `docs/reference.md` + `wiki/Engine-Reference.md` (le journal, `/item/dissolve` à requête, plus la phrase
  qui disait le pliage d'après la réponse), `wiki/FAQ.md` (dissolution sous 0.5.1+), `wiki/Capture-Pipeline.md` (ligne
  `equip-events.ndjson`), `docs/release-notes.md › [Unreleased]`. `docs/todo.md` n'en parlait pas.
- ✅ **Vérification.** Sur une copie propre de HEAD avec ces changements : `npm run typecheck` → `> tsc --noEmit` (sans
  erreur) ; `npm test` → core « Tests 169 passed (169) », desktop « Tests 205 passed | 1 skipped (206) », renderer
  « Tests 746 passed | 1 skipped (747) ». Dans l'arbre partagé, seuls les 25 tests de `apps/desktop/test/data-sync.test.ts`
  tombent, sur des fichiers d'un autre lot en cours (`data-sync.ts`, `solver-files.json`, `data/sync.mjs`), aucun des
  miens. `npm run lint` → « ✖ 13 problems (0 errors, 13 warnings) », inchangé. `dotnet build tools/capture-steam -c
  Release` → « 0 Erreur(s) ».
- ⏳ **Sevih, sur le fixe** (après la release et Settings › Setup › Update plugin jeu fermé) : désassembler une pièce en
  jeu → elle quitte l'Inventaire de GS dans les 5 s ; `equip-events.ndjson` porte la ligne `/item/dissolve` avec `req`.

### 🔎 Inventaire : filtre sur les paliers de base des sous-stats, motif trié, « au moins » ou « moins bien que » (G62) (2026-10-28)
- ✅ **Quoi.** La modale Filter de l'Inventaire gagne une section **Base rolls** : quatre sélecteurs 0–4 (0 = any) lus
  « ≥ a / b / c / d », une bascule **at least** / **worse than** et une ligne d'aide. Les paliers de base des lignes de
  sous-stats de la pièce sont triés décroissant et complétés par 0 jusqu'à 4 lignes ; `atLeast` garde les pièces dont
  chaque ligne atteint son minimum, `below` garde les autres (au moins une ligne sous son minimum) : le mode « rebut »
  à vendre. Un motif tout à 0 est inactif dans les deux modes ; actif, il compte dans la pastille du bouton Filter.
- ✅ **Pourquoi.** Trier son stock par qualité de drop (le palier tiré au drop, pas les reforges ni l'enhance) pour
  repérer les bonnes pièces ou la ferraille, avec la même notion de « 3/3/3/1 » que la règle Transistone (G56).
- ✅ **Comment.** Pas de champ ajouté au core : dans `parse.ts`, `ticks = Level + 1` et `reforgeTicks = Level −
  BaseLevel`, donc `ticks − reforgeTicks = BaseLevel + 1`, exactement le palier de ligne 1..4 de `lib/solver/reroll.ts`
  (stage 4 = `BaseLevel` 3) ; l'enhance n'ajoute rien aux `Level` des sous-stats. `baseStage` y est exporté (paramètre
  élargi à `Pick<RolledStat, "ticks" | "reforgeTicks">`) et `screens/inventory/filters.ts` l'appelle sur
  `UiSubstat.lv` / `reforges` via `baseRollPattern(p)`. `FilterState.baseRolls = { min, mode }`, défaut
  `[0,0,0,0]` / `atLeast` ; champ additif : `FILTER_CODEC.deserialize` pose déjà les valeurs stockées sur
  `emptyFilters()`, un état v3 sans `baseRolls` lit le défaut, la clé reste `gs.inv.filters.v3`. Talisman et EE (gemmes,
  pas de sous-stats) valent 0/0/0/0 : exclus par « at least » dès qu'un minimum est posé, gardés par « worse than » ;
  l'aide de la modale le dit. `FilterModal.tsx` : `BaseRollsModeToggle` (même rendu que le OR / AND) et
  `BaseRollsInputs`, section placée entre Secondary Stat et Set Effect, aucun autre changement visuel.
- ✅ **Tests.** `apps/renderer/test/inventoryBaseRolls.test.ts` part du fil (`RawItem.SubOptionList` → `parseGearPiece`
  → `toUiPiece`) : 1/3/3/3 sur le fil = 3/3/3/1 ; pièce à 3 lignes = 4e ligne 0, sans sous-stats = 0/0/0/0 ; base 2
  reforgée à 4 reste 2 ; 3/3/3/1 passe « ≥ 3/3/3/0 », 3/3/2/2 non, `below` l'inverse ; une reforge ne fait pas passer
  une ligne au-dessus du motif ; motif à 0 inactif et non compté ; codec aller-retour et lecture d'un état sans
  `baseRolls`. Vérifié sur une copie de HEAD + les fichiers du lot (le working tree portait le travail en cours d'un
  autre lot côté desktop) : `npm run typecheck` sort en code 0 ; `npm test` → core « Tests  169 passed (169) »,
  desktop « Tests  204 passed | 1 skipped (205) », renderer « Tests  756 passed | 1 skipped (757) » ; `npm run lint`
  → « ✖ 13 problems (0 errors, 13 warnings) », inchangé.
- ✅ **Docs.** `wiki/Using-the-App.md` (filtres de l'Inventaire), `docs/release-notes.md › [Unreleased]`.
- ⏳ **Sevih** : Inventaire › Filter › Base rolls « worse than 3/3/3/0 » → seules les pièces dont une des trois
  meilleures lignes est sous le palier 3 restent ; basculer « at least » → le complément.

### 🩹 Dépendances : `npm audit fix` des 12 vulnérabilités restantes, `package-lock.json` seul (2026-10-27)
- ✅ **Pourquoi.** Après la montée d'electron-builder (25/10), `npm audit` disait encore 12 vulnérabilités (1 modérée,
  11 hautes, 0 critique), toutes « fix available » sans majeure : `axios` (1.0.0 – 1.19.0), `follow-redirects`
  (1.16.0), `joi` (18.0.0 – 18.2.8) via `wait-on` à la racine ; `vite` (≤ 6.4.3), `postcss` (≤ 8.5.22), `nanoid`
  (≤ 3.3.17), `source-map-js` (1.0.0 – 1.2.1) côté renderer ; `browserslist` (≤ 4.28.6) et `baseline-browser-mapping`
  (modérée, < 2.11.0) via `eslint-plugin-react-hooks` → `@babel/core` ; `js-yaml` (4.0.0 – 4.3.1, embarqué par
  `electron-updater`) ; `brace-expansion` (3.0.0 – 5.0.11, via `minimatch`) ; `undici` (7.0.0 – 7.30.0, `electron` →
  `@electron/get`). `launch-editor`, cité le 25/10, n'est pas dans le lock : l'audit ne le listait pas.
- ✅ **Comment.** `npm audit fix` sans `--force` → « found 0 vulnerabilities ». `git diff --stat` : `package-lock.json`
  seul (+57 / −57) ; aucun `package.json` touché, pas de `pnpm-lock.yaml`. `electron` reste 44.9.3, `electron-builder`
  26.15.3, `electron-updater` 6.8.9.
- ✅ **Ce qui a bougé dans le lock** (script sur `git show HEAD:package-lock.json` et le lock du working tree, entrée
  par entrée de `packages`) : 587 entrées avant et après, aucune ajoutée ni retirée, 16 changées, toutes en version
  (et `resolved` / `integrity` / plages de dépendances) — `axios` 1.18.1 → 1.21.0, `follow-redirects` 1.16.0 →
  1.16.2, `joi` 18.2.3 → 18.3.0, `vite` 6.4.3 → 6.4.5, `postcss` 8.5.15 → 8.5.32, `nanoid` 3.3.15 → 3.3.20,
  `source-map-js` 1.2.1 → 1.2.2, `browserslist` 4.28.4 → 4.29.5, `baseline-browser-mapping` 2.10.38 → 2.11.33,
  `js-yaml` 4.2.0 → 4.3.2, `brace-expansion` 5.0.6 → 5.0.12, `undici` 7.28.0 → 7.30.1, plus les quatre dépendances
  de `browserslist` montées avec lui : `caniuse-lite` 1.0.30001799 → 1.0.30001819, `electron-to-chromium` 1.5.377 →
  1.5.465, `node-releases` 2.0.48 → 2.0.60, `update-browserslist-db` 1.2.3 → 1.3.4. Le reste du lock est identique à
  l'octet (la liste étant courte, pas besoin du contrôle par atteignabilité). `npm ls --all` sort en code 0 : le
  « invalid » sur `vitest` noté le 25/10 (liens `.pnpm/` du 23/10) a disparu avec la réinstallation.
- ✅ **Renderer.** `apps/renderer/dist` construit avant le fix (vite 6.4.3) puis après (« vite v6.4.5 building for
  production ») : 29 fichiers dont 18 assets, 961 347 octets des deux côtés, mêmes noms hashés fichier par fichier,
  donc un contenu identique (écart 0 %, sous les 5 % demandés).
- ✅ **Pack.** `npm run desktop:build` sans erreur, puis `npm run pack -w @gear-solver/desktop -- --win` →
  « packaging platform=win32 arch=x64 electron=44.9.3 appOutDir=release/win-unpacked », sans erreur. Dans
  `release/win-unpacked/resources/app.asar` (`asar list` lancé depuis `apps/desktop/release/`, `extract-file` vers un
  dossier temporaire hors du dépôt) : les mêmes 16 modules d'exécution, `node_modules/js-yaml/package.json` à
  « 4.3.2 », `electron-updater` 6.8.9 et `builder-util-runtime` 9.7.0 inchangés ; `js-yaml` est le seul des 16
  paquets changés présents dans l'asar. Pas d'installeur de banc.
- ✅ **Vérification.** `npm run typecheck` → dernière ligne « > tsc --noEmit » (renderer), code 0 ; `npm test` →
  « Tests 169 passed (169) » (core), « Tests 205 passed (205) » (desktop), « Tests 747 passed (747) » (renderer) ;
  `npm run lint` → « ✖ 13 problems (0 errors, 13 warnings) », inchangé.
- ✅ **Laissé.** Rien côté audit (0 restante). `npm install` avertit toujours qu'`electron-winstaller` et `esbuild` ont
  des scripts d'installation hors `allowScripts`. `docs/todo.md` ne cite pas l'audit : inchangé.
- ⏳ **Sevih** : à la prochaine release, rien de particulier à contrôler, l'updater embarqué ne change pas de version
  (`electron-updater` 6.8.9) — seul `js-yaml` bouge dans l'asar.

### 🏷️ Vente et verrou faits en jeu suivis en direct : la requête du client journalisée pour `item/sell` et `item/lock` (plugin 0.5.0) (2026-10-27)
- ✅ **Pourquoi.** Piste laissée par G44 et demandée le 27/10 : une pièce vendue en jeu restait dans le snapshot (et
  dans l'Inventaire) jusqu'au lobby, un verrou posé en jeu n'apparaissait pas. Les réponses ne disent rien des pièces :
  `CWebRES_ItemSell` ne rend que l'or (`Asset_0`) et le client retire les pièces d'après SA requête
  (`CWebREQ_ItemSell.ItemList`, uids en chaînes, cf. `CUIItemClear`, `CUIItemSmelting`, `CUICraftingResult`) ;
  `CWebRES_ItemLock.OnApply` lit `ItemUID` et `IsLock` (bool) de `CWebREQ_ItemLock`.
- ✅ **Pourquoi pas la voie requête de `Log2InternalWeb`.** Vérifié dans `CWebManager` : l'appel
  `Log2InternalWeb(text, cmdResource, request: true)` n'existe que dans la voie coroutine
  (`CRequestCommand<TReq, TRes>`, chemin écrit `item/sell` sans `/`) ; la vente et le verrou passent tous deux par
  `CNetwork.Request(req, callback)` → `CHttpGame.Request` → `CWebManager.CRequestCommand<T>(…, Action)`, qui sérialise
  et chiffre la requête sans jamais la journaliser. Le hook ne l'aurait jamais vue. Décision de Sevih (27/10) : un
  postfix Harmony sur `CWebRES_ItemSell.OnApply` et `CWebRES_ItemLock.OnApply`, appelés sur les deux voies,
  seulement en cas de succès et juste après la réponse passée par `Log2InternalWeb` (ordre vérifié dans les deux
  voies).
- ✅ **Plugin** (`tools/capture-steam/src/Plugin.cs`, 0.4.0 → 0.5.0 dans `Plugin.Version` et le `.csproj`).
  `Hooks.HookOnApply` résout par nom `CWebRES_ItemSell` / `CWebRES_ItemLock`, leur `OnApply` déclaré, et les
  propriétés de requête (`CWebREQ_ItemSell.ItemList`, `CWebREQ_ItemLock.ItemUID` / `IsLock`) ; une pièce manquante
  ou un `Patch` qui échoue → `LogWarning`, le chemin n'est pas suivi (aucune ligne), rien d'autre ne change. Les
  postfixes (`AfterItemSellApply`, `AfterItemLockApply`, `object _req`) ne font que copier les champs typés
  (`List<string>` recopiée ; uid + bool) et les mettre dans la file du writer (`Sink.CaptureRequest`). Nouvel ensemble
  `Sink.WithRequest` (rempli par `TrackRequest` pour chaque hook posé), hors de `Journal` : la réponse d'un de ces
  chemins n'écrit rien, elle est gardée dans `LastRes` (writer seulement) et prise par la ligne suivante du chemin ;
  la ligne `{ seq, at, path, req, res }` (`path` `/item/sell` ou `/item/lock`, `res` = cette réponse ou `{}`) est
  écrite par le hook `OnApply`, via `AppendJournal(path, res, req)` (paramètre `req` optionnel, clé placée avant
  `res`). Une ligne par geste, jamais une ligne `res` seule ; une requête refusée par le serveur (pas d'`OnApply`)
  n'écrit rien. Les chemins de `Journal` gardent `{ seq, at, path, res }`. Effet de bord : les réponses de ces deux
  chemins ne vont plus dans `_unknown/` (`KeepUnknown`), puisqu'ils sont suivis. README du plugin : le hook dans la
  table des postfixes, une table des chemins avec la colonne « Request journaled », le pourquoi de la voie requête,
  les deux formes de ligne dans « Output ».
- ✅ **Desktop** (`apps/desktop/src/equip-events.ts`). `EquipEvent.req?: unknown` ; `reqOf` (objet ou null) ;
  `soldOf` change chaque uid de `req.ItemList` en entrée simple à quantité 0, qui suit le chemin des entrées simples
  (retirée d'`ItemList`, uid noté dans `removed`, donc `clearPresetSlots` compris, comme une dissolution) ;
  `/item/lock` met `IsLock` de l'entrée `req.ItemUID` à 1 ou 0 d'après `req.IsLock` (le snapshot porte un entier,
  la requête un bool). Uid absent, `IsLock` non booléen, ligne sans `req` ou `ItemList` vide → `skipped`, jamais
  d'exception. Rejeu idempotent (état absolu ; un uid déjà vendu est absent donc ignoré).
- ✅ **Renderer, vérifié sans changement.** L'Inventaire montre le cadenas d'après `piece.locked`
  (`screens/inventory/VirtualGearGrid.tsx`, et `design/ResultGearDetail.tsx`), lu de `IsLock === 1` par core
  `parse.ts` ; la Worklist dit « gone » une pièce absente de l'inventaire (`changeState`, G54) : une pièce vendue y
  passe telle quelle.
- ✅ **Docs.** `docs/reference.md` et `wiki/Engine-Reference.md` (les deux formes de ligne et le pli vente /
  verrou), `wiki/Capture-Pipeline.md` (la ligne `equip-events.ndjson` de la table des fichiers), `wiki/FAQ.md`,
  `docs/release-notes.md › [Unreleased]`. `docs/todo.md` inchangé : il n'a pas d'item « Suivi en direct — restes »
  ni d'item qui nomme `item/sell` / `item/lock` (l'item Equip / Unequip ne parle que des déplacements).
- ✅ **Tests.** `equip-events.test.ts`, bloc « sale and lock » (6 cas) : vente de deux pièces dont une équipée et une
  dans un preset (pièces retirées, slots des presets à 0) ; vente d'un uid inconnu au milieu d'uids valides ;
  verrou puis déverrou ; lignes sans `req` ou à `req` inutilisable (6 `skipped`, snapshot intact) ; mélange avec
  equip, enchant (G44), dissolve et un equip d'une pièce déjà vendue (G54) ; idempotence. `npm run typecheck` →
  dernière ligne « > tsc --noEmit » (renderer), code 0 ; `npm test` → « Tests 169 passed (169) » (core),
  « Tests 205 passed (205) » (desktop), « Tests 747 passed (747) » (renderer) ; `npm run lint` → « ✖ 13 problems
  (0 errors, 13 warnings) », inchangé. `dotnet build tools/capture-steam -c Release` (SDK 8.0 présent sur le
  portable, jeu + BepInEx installés) → « 0 Erreur(s) », DLL 0.5.0 dans `dist/` (ignoré par git).
- ✅ **Build du plugin.** Il n'y a pas de workflow CI `capture-plugin` (`.github/workflows` : `ci.yml`,
  `data-sync.yml`, `publish-wiki.yml`) : le plugin se construit à la main (`npm run capture-steam:build`), et
  `apps/desktop/scripts/fetch-binaries.mjs` le reconstruit à chaque `npm run release` en vérifiant que
  `Plugin.Version`, le `.csproj` et la DLL disent la même version.
- ✅ **Laissé.** `item/sell/consumable` (consommables seulement), le Custom Gear, l'or rendu par la vente.
- ⏳ **Sevih, sur le fixe** (après la release et Settings › Setup › Update plugin, jeu fermé) : vendre en jeu une
  pièce en file → ligne « piece gone » dans la Worklist dans les 5 s, la pièce quitte l'Inventaire ; verrouiller une
  pièce → cadenas dans l'Inventaire ; `equip-events.ndjson` du dossier de capture porte des lignes avec `req` pour
  ces deux chemins ; `LogOutput.log` dit « hooked CWebRES_ItemSell.OnApply » et « hooked CWebRES_ItemLock.OnApply ».

### 🔒 Presets du jeu : rang de priorité et verrou, pièces des presets mieux classés ou verrouillés hors du pool (2026-10-27)
- ✅ **Pourquoi.** « Optimize preset → » (G47) envoyait au Builder des filtres, mais le Builder puisait dans tout
  l'inventaire comme si aucun preset n'existait : une pièce du preset n°1 pouvait partir dans la build proposée pour le
  n°3. Règle demandée (27/10), celle des persos : le preset de rang 1 peut tout prendre, le rang 3 pas les pièces des
  rangs 1 et 2 ; plus un verrou par preset, dont les pièces ne sont jamais proposées.
- ✅ **Rang.** Le modèle de rang de `heroPriority.ts` est extrait tel quel dans `lib/storage/rankPriority.ts`
  (`rankOrder`, `isLowerPriority`, `reorderRank`, `moveRankBefore`, `fillUnrankedByOrder`, `loadSeen` / `persistSeen`
  paramétrés par clé de stockage) ; `heroPriority.ts` le réexporte et garde ses clés (`gs.priority.rank` / `.seen`),
  les 21 tests de `heroPriority.test.ts` passent sans retouche. `lib/storage/presetPriority.ts` : `gs.presets.rank`
  (clé = `num` en chaîne), `gs.presets.seen`, `gs.presets.locked` (`number[]`), `toggleLocked`. Un preset jamais vu
  reçoit un rang sous les classés dans l'ordre en jeu (`presetGameOrder` = `comparePresets`, favoris, `sortOrder`
  décroissant, num ; Master League après), à l'ouverture de l'onglet Presets, comme Builds remplit les persos par CP ;
  un rang effacé le reste. Rang et verrous appartiennent à `App` (`usePersistedState`), donc vivants pour le Builder
  resté monté.
- ✅ **Solveur.** `lib/presets/presetHolds.ts` : `presetHolds(inventory, rank, locked)` donne la table uid → presets
  tenants (EE et slots vides exclus, comme `presetSignature` ; `isEmptyUid` exporté de `presetRows.ts`) avec rangs et
  verrous ; `presetBlockedUids(holds, targetNum)` calcule une fois par solve les pièces retirées : (a) preset verrouillé
  qui n'est pas le preset visé, (b) preset visé Q et tenant P non strictement moins prioritaire (`isLowerPriority`,
  P ≠ Q) ; une pièce à plusieurs tenants sort dès qu'un tenant la bloque (= le plus contraignant gagne). `SolveRequest`
  / `EstimateRequestMsg` / `SolveArgs` portent `presetHolds` et `targetPresetNum` (orchestrateur, solve et estimation) ;
  `allow()` teste l'ensemble juste après `excludedPieceUids`, avant le propriétaire effectif : les règles existantes
  (`equippedScope`, rang des héros, `excludedHeroes`, `worklistClaims`) sont inchangées et se cumulent. Un verrou vaut
  aussi pour les pièces que porte le héros résolu (« quel que soit le perso »). Le pool de gemmes suit (`presetBlocked`
  dans `buildGemPool`) : le Talisman d'un preset bloqué garde ses gemmes, pour que l'invariant « éligibilité des gemmes
  = celle des pièces » de `reference.md` §2.7 reste vrai.
- ✅ **Preset visé.** `onOptimizePreset` reçoit le `num` du preset (`App` → `builderPatch.presetNum` →
  `initialPatch.presetNum`) ; `BuilderScreen` le tient lié au héros ouvert (`targetPreset`) et le perd au changement de
  perso ; « Optimize → » (héros associé), Builds, Home et la Worklist n'en posent pas, donc seuls les verrous comptent.
  Ligne de statut sous la note G47 dans la Library (`RightSidebar.presetStatus`) : « Optimizing preset ‹nom› (rank N) —
  pieces of higher-ranked and locked presets excluded » (« unranked » sans rang).
- ✅ **Interface.** Onglet Presets : sur chaque carte le même éditeur de rang que Builds (`RankInput` et la poignée ⠿
  sortis de `BuildsScreen.tsx` dans `design/RankInput.tsx`, titre en paramètre, rendu identique), drag-to-reorder en
  tri « Priority » (nouveau, à côté de « In-game » et « Class » : `arrangePresets(…, presetRank)`, rang 1 d'abord, non
  classés à la fin dans l'ordre du jeu), bouton 🔓 Lock / 🔒 Locked à droite de l'en-tête avec un titre explicite, carte
  verrouillée à liseré ambre. Résultats du Builder : une pièce tenue par un autre preset que le preset visé dit « from
  preset ‹nom› » sous l'en-tête de sa gear card (`presetHoldersOf`, mieux classé d'abord ; `BottomGearBand.presetsOf` →
  `ResultItemDetail.fromPresets`), compact compris, comme le portrait dit le perso d'où vient la pièce.
- ✅ **Tests.** `presetHolds.test.ts` (17) : table (EE et vides exclus, pièce à deux presets), verrouillé hors de tout
  pool sauf le sien, visé rang 3 sans les rangs 1 et 2 mais avec le 4 et les non classés, rang 1 prend tout, visé non
  classé ne prend rien d'un autre, sans preset visé seuls les verrous, pièce tenue par deux presets, `presetHoldersOf`,
  rang par défaut = ordre en jeu ; `allow()` par `precomputeContext` sur le vrai contrat (sans visé / visé / verrouillé
  visé, requête sans table, cumul avec `excludedPieceUids` et `worklistClaims` sous « lower », pièce portée par le
  héros) ; pool de gemmes. `presets.test.ts` : tri « priority » (+1).
- ✅ **Docs.** `reference.md` + `wiki/Engine-Reference.md` (§1.6 règles de pool et presets du jeu, §2.7, tables de tests,
  carte des modules), `solver.md` + `wiki/Solver.md` (Equipped items), `wiki/Using-the-App.md` (Rank and lock),
  `release-notes.md › [Unreleased]`. `wiki/FAQ.md` ne parle des presets que pour la confidentialité : inchangée.
  `docs/todo.md` n'a pas d'item « Presets du jeu — restes » (relu le 27/10) : inchangé.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` sans erreur (les trois workspaces) ; `npm test` →
  « Tests 169 passed (169) » (core), « Tests 199 passed (199) » (desktop), « Tests 747 passed (747) » (renderer) ;
  `npm run lint` → « ✖ 13 problems (0 errors, 13 warnings) », inchangé (l'avertissement `set-state-in-effect` de
  `RankInput` a suivi le composant de `BuildsScreen.tsx` à `design/RankInput.tsx`).
- ✅ **Laissé.** La sauvegarde (`lib/storage/transfer.ts`) ne porte ni `gs.presets.*` ni, déjà, `gs.priority.*` ; les
  gemmes d'EE proposées dans l'onglet Presets (`bestEeGemsFor`) ignorent rangs et verrous (l'EE n'est jamais dans un
  preset) ; les rangs d'un preset supprimé en jeu restent stockés, comme ceux d'un perso disparu.
- ⏳ **Sevih, sur le fixe** : classer deux presets (rang 1 et 2), verrouiller un troisième, « Optimize preset → » sur le
  rang 2 → aucune pièce du rang 1 ni du verrouillé dans les résultats, les pièces du rang 3 et des non classés y sont
  et sont dites « from preset … » ; « Optimize preset → » sur le rang 1 → tout sauf le verrouillé ; un solve de perso
  lancé depuis Builds → seul le verrouillé est écarté. Vérifier aussi la ligne de statut de la Library et sa
  disparition au changement de perso.

### 📦 Outillage de release : electron-builder 25.1.8 → 26.15.3 et electron-updater aligné, installeur de banc 1.15.0-g55 (2026-10-25)
- ✅ **Pourquoi.** `npm audit` (23/10) : 27 vulnérabilités (1 modérée, 25 hautes, 1 critique `tar`), dont l'essentiel
  dans l'arbre d'`electron-builder` 25 (`app-builder-lib`, `builder-util*`, `dmg-builder`, `electron-publish`,
  `@electron/rebuild`, `node-gyp`, `cacache`, `make-fetch-happen`, `tar`, `@xmldom/xmldom`…) ;
  `npm audit fix --dry-run` ne proposait que la 26.15.3, majeure.
- ✅ **Versions.** `apps/desktop/package.json` : `electron-builder` `^26.15.3` ; `electron-updater` `^6.8.9` aux deux
  endroits (dépendance et `build.extraMetadata.dependencies`). 6.8.9 est l'electron-updater publié avec la 26.15.0
  (même minute, le 05/06), la dernière sur `builder-util-runtime` 9.7.0, celui qu'épingle `app-builder-lib` 26.15.3
  (les 26.15.1 à 26.15.3 n'ont pas republié l'updater ; la 6.8.10 suit la 26.17.0). Le lock résolvait **déjà**
  `electron-updater` 6.8.9 sous l'ancien `^6.3.9` : la 1.15.0 installée embarque la même version, seul le plancher
  du range monte. `npm install electron-builder@26.15.3 -D -w @gear-solver/desktop` : `package.json` sans autre
  retouche, `package-lock.json` +1 022 / −1 957 (67 paquets ajoutés, 140 retirés, 37 changés, dont `7zip-bin` et
  `app-builder-bin` sortis). Contrôle du périmètre par atteignabilité dans le lock : les paquets atteignables depuis
  les workspaces **sans passer par `electron-builder` ni `electron-updater`** sont les mêmes 344, aux mêmes versions,
  avant et après ; le lock ne bouge que dans l'arbre de ces deux paquets.
- ✅ **Notes de version lues** (releases GitHub 26.0.0-alpha.0 → 26.0.20, puis le `CHANGELOG.md` d'`app-builder-lib`
  26.1.0 → 26.15.3). Aucune clé de notre `build` n'est retirée ni renommée : pas de signature (`win.signtoolOptions`
  sans objet), pas de `desktop` (Linux), pas d'`electronDist`, `win.target nsis` x64 seul (l'installeur universel ne
  nous concerne pas), `electronVersion` épinglé `44.9.3` (la 26.12.1 refuse une version non épinglée), `npmRebuild` /
  `nodeGypRebuild` / `buildDependenciesFromSource` toujours lus (« skipped dependencies rebuild reason=npmRebuild is
  set to false »). Ce qui touche l'auto-update : blockmap réécrit en TypeScript (26.14.0, plus d'`app-builder-bin`),
  ordre des fichiers de `latest.yml` rendu déterministe (26.12.0) ; détection des workspaces npm et collecte des
  `node_modules` par `npm list` (« detected workspace root for project using lock file »). La config est validée par
  le nouveau validateur ajv de la 26.13.1 sans avertissement.
- ✅ **Pack et hook.** `npm run desktop:build` puis `npm run pack -w @gear-solver/desktop -- --win` (le `--dir` seul
  viserait Linux) → « packaging platform=win32 arch=x64 electron=44.9.3 appOutDir=release/win-unpacked », sans
  erreur. `before-pack.mjs` n'a pas eu à changer : la 26 résout toujours `beforePack` en fonction et émet le contexte
  `{ packager, … }`, `PlatformPackager` garde `get config()` et `readonly info: Packager` (`projectDir`). Comme
  `resources/prod-cert/` n'existe plus, le hook ne dit rien ; avec un `resources/prod-cert/` vide créé le temps d'un
  second pack, puis retiré, l'avertissement « [pack] …/apps/desktop/resources/prod-cert is left over from an older
  build — ignored, NOT packaged… » s'affiche avant « packaging », chemin tiré de `context.packager.info.projectDir`.
- ✅ **Installeur non publié.** `npm run fetch-binaries -w @gear-solver/desktop` → « [ok] capture-steam plugin 0.4.0
  (16 896 bytes) » ; `npm run dist -w @gear-solver/desktop -- --win --publish never
  '-c.artifactName=${productName} Setup ${version}-g55.${ext}'` → « building target=nsis … oneClick=false
  perMachine=false », puis « building block map » → `apps/desktop/release/Outerpedia Gear Solver Setup 1.15.0-g55.exe`,
  copié dans `~/Echanges-Claude/` (112 824 374 octets, contre 115 875 200 pour la 1.15.0 ; SHA-256
  `605ea5688ae222f2fdbfc8f50dd2fa10fe0ef3d107c1d4999b50a92f49209a4a`). `latest.yml` et `builder-debug.yml` de
  `release/` remis comme après la 1.15.0 (non suivis). Le `latest.yml` produit garde la forme lue par l'app
  (`files[].url` à tirets, `sha512`, `size`, `path`, `releaseDate`).
- ✅ **Comparaison avec le `win-unpacked` de la 1.15.0.** Même liste de fichiers (`resources/app.asar`,
  `app-update.yml`, `elevate.exe`, `capture-steam/GearSolverCapture.dll` 16 896 octets, les 21 tables de
  `data/derived`, `renderer/dist`), aux assets hashés du renderer près (17 → 18, le code de G53/G54/G56) ;
  `app-update.yml` identique à l'octet (`updaterCacheDirName: '@gear-solverdesktop-updater'` compris). Dans
  `app.asar`, les 16 modules d'exécution sont aux mêmes versions (`electron-updater` 6.8.9, `builder-util-runtime`
  9.7.0, `js-yaml` 4.2.0, `semver` 7.7.4…) ; seuls `builder-util-runtime` et `semver` remontent de
  `node_modules/electron-updater/node_modules/` à `node_modules/` (l'ancien `builder-util-runtime` 9.2.10 d'electron-builder
  25 occupait la place). Les 3 Mo de moins viennent de l'archive interne `$PLUGINSDIR/app-64.7z` (115 039 206 →
  111 986 289 octets pour 391 979 254 octets décompressés, contre 391 995 347) : même méthode LZMA2:20 BCJ2, refaite
  par le 7-Zip du toolset 26 au lieu de `7zip-bin` ; `7z t` sur l'archive extraite → « Everything is Ok »
  (125 fichiers). `builder-debug.yml` : motifs d'exclusion par défaut élargis (`pnpm-lock.yaml`, `bun.lock`, `*.obj`)
  et section de composants de désinstallation NSIS, rien qui nous concerne.
- ✅ **`scripts/release.mjs` tient, rien de changé.** Nom de l'exe : motif par défaut de la cible NSIS toujours
  `${productName} Setup ${version}${archSuffix}.${ext}` (sans suffixe en x64 seul), donc `hashInstaller` (« setup »
  + `.exe` + version) le trouve ; nom de l'asset GitHub toujours les espaces changés en tirets
  (`computeSafeArtifactNameIfNeeded`), ce que suppose `integrityNote` ; `electron-publish` 26 crée toujours un
  **draft** par défaut (promu à l'étape 8) avec le tag `v` + version, et lit `GH_TOKEN` / `GITHUB_TOKEN` ; le script
  ne lit ni `latest.yml` ni le blockmap, qu'electron-builder téléverse lui-même.
- ✅ **`npm audit` après : 12 vulnérabilités (1 modérée, 11 hautes, 0 critique)**, contre 27. Il ne reste dans l'arbre
  d'electron-builder que des paquets partagés ou corrigibles sans majeure : `js-yaml` 4.2.0 (haute,
  `app-builder-lib` / `builder-util` / `dmg-builder` et `electron-updater`, donc embarqué) et `brace-expansion` 5.0.6
  (haute, via le `minimatch` 10.2.5 partagé avec `eslint` et `@typescript-eslint`). Le reste ne vient pas de lui :
  `axios`, `follow-redirects`, `joi` (`wait-on` 8.0.5, racine) ; `vite` 6.4.3 (et ses `launch-editor`), `postcss`,
  `nanoid`, `source-map-js` (renderer, `vite` / `@tailwindcss/vite`) ; `browserslist` et `baseline-browser-mapping`
  (modérée) (`eslint-plugin-react-hooks` → `@babel/core`) ; `undici` 7.28.0 (`electron` → `@electron/get`). Tous
  « fix available via `npm audit fix` », hors périmètre de ce lot.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` sans erreur (les trois workspaces) ; `npm test` →
  « Tests 169 passed (169) » (core), « Tests 199 passed (199) » (desktop), « Tests 729 passed (729) » (renderer) ;
  `npm run lint` → « ✖ 13 problems (0 errors, 13 warnings) », inchangé. `git diff --stat` : `apps/desktop/package.json`,
  `package-lock.json` (et ce journal). Le `package.json` racine, écrasé en cours de session par un `asar extract-file`
  lancé à la racine, a été restauré depuis HEAD avant ces vérifications (le build et le dist avaient tourné avant).
- ✅ **Laissé.** L'`npm audit fix` des 12 restantes (lock seul, sans majeure, mais il touche `wait-on`, `vite`,
  `eslint`, `electron`) ; la montée au-delà de la 26.15.3 (26.18.0 publiée le 20/10). `npm install` avertit que
  `electron-winstaller` (cible Squirrel, inutilisée), `esbuild` et `globals` ont des scripts d'installation hors
  `allowScripts`. Le `node_modules` local mêle des liens `.pnpm/` du 23/10 au soir (`wait-on`,
  `eslint-plugin-react-hooks`…), d'où un « invalid » de `npm ls` sur `vitest` ; sans effet sur le lock ni la CI.
- ⏳ **Sevih, sur le fixe** : installer `Outerpedia Gear Solver Setup 1.15.0-g55.exe` (`~/Echanges-Claude/`) par-dessus
  la 1.15.0 → lancement, capture au lobby, un solve, « Equip this build » jeu fermé. Puis, à la prochaine release,
  l'auto-update depuis la 1.15.0 est **le** contrôle : l'updater installé ne change pas (6.8.9 des deux côtés), mais
  `latest.yml` et le blockmap sont désormais produits par la 26 (blockmap en TypeScript) et doivent rester lisibles par
  l'app installée, téléchargement différentiel compris.

### 💎 Potentiel de reroll Transistone dans la projection du Builder et la qualité atteignable, règle du client (2026-10-25)
- ✅ **Pourquoi.** Le patch du 20/10 permet de monter une ligne de sous-stat jusqu'au palier 4 par Transistone ; rien
  n'en était modélisé (la projection ne couvrait que la main et les reforges, la qualité ne comptait que les ticks
  présents). Les deux questions du TODO (une ligne, une fois ? toutes les étoiles ?) sont tranchées par le client.
- ✅ **La règle du client** (écrite, fichier et ligne, en tête de `apps/renderer/src/lib/solver/reroll.ts`). Le
  Transistone est un **reroll aléatoire**, pas une montée garantie : Individual retire la ligne choisie et verrouille
  les autres, Total retire les quatre et lève le verrou ; le joueur garde ou jette le résultat
  (`item/subOptionChange`, `IsSelected`), sans compteur de passes (seuls le Transistone et l'or sont vérifiés). L'onglet
  s'ouvre sur 5★ Rare/Unique et 6★ Magic/Rare/Unique à exactement 4 lignes (`CItem.GetIsEnableOptionChange`), mais
  seules les lignes 24 et 48 de `ItemOptionChangeTemplet` (6★ `IG_UNIQUE`) portent le groupe de niveaux 4 : base 0/1/2
  à ~31,7 % chacune, base 3 = **palier 4 à 5 %, une seule ligne par pièce** (`MaxCount` 1, texte
  SYS_OPTION_REPLACE_SUB_OPTION_LEVEL_MAX « Up to 1 sub-options on Legendary 6★ gear can be applied up to Stage 4 »).
  Les reforges sont gardées (« Current reforge values will be maintained »), la valeur reste plafonnée à
  `OptionMaxValue` = 6 ticks. Donc : **6★ Légendaire seulement, une ligne au palier 4 par pièce, autant de passes
  qu'on veut** ; une pièce qui a déjà une ligne au palier 4 (drop 4/3/3/3, native 4/4/3/3) n'a plus rien à gagner.
  Le module modélise le **plafond** (la meilleure ligne au palier 4), comme la projection des reforges modélise des
  rolls max.
- ✅ **`reroll.ts` (pur).** `rerollEligible`, `rerollGains` (gain par ligne : palier de base = `ticks - reforgeTicks`
  porté à 4, sous le plafond LV6 ; null si inéligible ou ligne 4 présente), `rerollMaxGain`, `rerollPotential(piece,
  game, pick)` → `{ index, ticks }` (+1 à +3) ou null — la ligne : la plus forte priorité du héros (clés d'axes,
  `STAT_TO_PRIORITY`), jamais une ligne à priorité négative (pas de Transistone pour une stat dont le héros ne veut
  pas ; toutes négatives → null), sans priorité ou à égalité la plus grande valeur normalisée (`ROLL_NORMS`) — et
  `applyRerollPotential` (base montée, `reforgeTicks` inchangés, valeur au tick).
- ✅ **Projection.** `SolverOptions.rerollPotential` (défaut false, `INITIAL_FILTERS`, persisté avec les filtres par
  héros, défaut false pour un preset nommé plus ancien dans `filterPresets.ts`) ; `SolveFilters.options.rerollPotential`
  optionnel. `projectPieceForReforge` gagne un paramètre `reroll` : le potentiel passe **avant** les reforges (les
  ticks de reforge se répartissent ensuite sous le LV6 de la ligne montée) et s'applique aussi en mode `disable` ;
  `precomputeContext` projette quand le mode reforge ou l'option est actif, **jamais sous Maxed only**. Le contexte
  d'affichage (`ReforgeContext.rerollPotential`, snapshoté par `useSolverSession`, sauvé avec le build et relu par
  `migrateReforge`) le passe à `BottomGearBand`, qui sépare les ticks Transistone des procs de reforge : marqueur
  violet `T+n` sur la ligne, titre « Transistone: base LV b → 4 » (`ResultGearDetail.tsx`, cartes normales et
  compactes). L'interrupteur est un `ToolbarToggle` « Transistone potential » à côté de « Maxed only », dans la
  rangée du mode reforge de la toolbar (c'est là que vivent le mode et Maxed only ; le panneau Options n'a que le
  scope, Keep current et Allow broken sets) ; son titre reprend « Project the best eligible substat line up to level
  4 ».
- ✅ **Qualité.** `QualityScore.reachable` (posé seulement quand la pièce a un potentiel ; max, pourcentage et palier
  restent ceux des rolls actuels) : `qualityScore` prend un `rerollGain` optionnel, `gearPieceQuality` y passe
  `rerollMaxGain` (plus grand gain sur une ligne, indépendant de la priorité). La ligne qualité dit « 11/14 → 13
  reachable » (violet, titre `QUALITY_REACHABLE_HELP`) dans les cartes de résultat et dans la carte d'inspection
  `GearDetail.tsx` — partagée par l'Inventaire et l'infobulle des Builds, seul ajout visuel hors Builder, demandé par
  le lot ; tableau, filtres et répartition de l'accueil inchangés (palier inchangé). Sur une carte déjà projetée
  avec l'option, la ligne est au palier 4 : plus de suffixe.
- ✅ **Tests.** `apps/renderer/test/reroll.test.ts` (nouveau, 13) : éligible / inéligible (étoile, rareté, 3 lignes,
  Talisman / EE), ligne 4 présente (4/3/3/3, 4/4/3/3), palier de base et non total, sans sous-stat, choix par priorité
  (axe `atk` pour `atkPct`), par valeur normalisée (sans priorité, à égalité, priorité hors de la pièce), priorité
  négative écartée, +1 / +2 / +3, plafond LV6 qui saute une ligne, application sans muter la pièce.
  `reforgeProjection.test.ts` (+3) : option à false → pièce telle quelle, à true sans mode reforge → ligne CRC à 4 et
  la bande reprojette pareil, Maxed only l'ignore, avec +10R6 la ligne monte d'abord (+3 ticks au total, 2 reforges
  sur la ligne prioritaire) et le moteur projette la même pièce. `quality.test.ts` (+4) : `reachable` posé seulement
  avec un gain, 3/3/3/2 → 13, rien pour 4/3/3/3 et 4/4/3/3, ni sous 6★ ni sous Légendaire, reforges gardées sous LV6.
  `docs/solver.md` / `wiki/Solver.md` (Options), `docs/reference.md` / `wiki/Engine-Reference.md` (projection) et
  `wiki/Using-the-App.md` (Options) le disent. `npm run typecheck` : `tsc --noEmit` sans sortie dans chaque workspace ;
  `npm test` : `Tests  169 passed (169)`, `Tests  199 passed (199)`, `Tests  729 passed (729)` ; `npm run lint` :
  `✖ 13 problems (0 errors, 13 warnings)`, inchangé.
- ✅ **Laissé, hors périmètre.** Le coût en Transistones, une liste de pièces à reroller, Presets et Worklist. Le ΔCP
  du Builder (`deltaCpLabel`) ne dit « build at … » que pour un mode reforge : en mode Off avec l'option, le build
  est projeté sans que le libellé le dise.
- ⏳ **Sevih, sur le fixe** : Builder › « Transistone potential » → une pièce 4/3/3/3 ne bouge pas, une 3/3/3/1 gagne
  sur sa meilleure ligne (marqueur `T+n` sur la carte), la qualité dit « → N reachable » sans l'option.

### 🧾 Suivi en direct : Worklist lue dans le snapshot courant, pièce disparue dite disparue, `PresetList` nettoyé (2026-10-25)
- ✅ **Pourquoi.** Trois restes du suivi en direct (G44). (1) Une ligne de Worklist affichait le `toName` figé à la mise
  en file, et le `toMain` stocké ne servait nulle part : après un enchant suivi en direct, le nom et la main d'une
  pièce en file pouvaient ne plus être ceux du jeu. (2) Une pièce en file mangée en jeu (fodder d'un enchant,
  dissolution) sort du snapshot, mais la ligne ne le disait qu'en gris (« gone », badge « stale » titré « data
  re-synced »), comptait encore dans le badge de l'onglet (`remainingChangeCount`) et réservait encore la pièce
  (`worklistClaims`) ; une carte dont toutes les lignes avaient disparu se disait « all applied ». (3) Le `PresetList`
  du snapshot gardait l'uid d'une pièce retirée jusqu'au lobby, alors que le client le remet à 0.
- ✅ **Nom et main lus dans le snapshot.** `worklistTarget(c, piece, game)` (`lib/worklist/changes.ts`) rend le nom
  (`pieceName`) et la main (première main hors combat, même règle qu'à la mise en file, factorisée en `pieceMain`) de
  la pièce présente, et ne retombe sur `toName` / `toMain` stockés que quand elle manque (main nulle pour une ligne
  gemme ou une entrée stockée sans `toMain`). `WorklistScreen.tsx` s'en sert pour la ligne de pièce, le « on … » d'une
  ligne gemme hors de sa pièce (nouvelle prop `pieceName` de `GemLine`) et les noms du bandeau « Contested » ; sans
  pièce vivante à dessiner (disparue, ou pas de données de jeu), la ligne montre la main seule sous le nom. Pas de
  migration : les deux champs restent écrits, pour les anciennes entrées et pour le repli.
- ✅ **Pièce disparue.** `gearUids` (`lib/storage/worklist.ts`) donne les uids du snapshot. Une ligne dont `toUid` y
  manque est dite « piece gone (consumed or sold in-game) » en ambre (`PieceGone`, lignes de pièce et de gemme), reste
  non cochable, sort de `remainingChangeCount` et de `worklistClaims` (sans inventaire, les réservations restent
  toutes posées, comme avant) ; le badge d'en-tête devient « gone » en ambre, titré « consumed or sold in-game », et
  la carte ne se dit plus « all applied » quand il ne lui reste que des lignes disparues (« 0 of 1 to do »).
  `reconcileWorklist` gagne un 4e paramètre `previous` (le snapshot d'avant) et rend `gone` : les pièces en file que
  `previous` portait et que le snapshot courant n'a plus, par héros ; la ligne est gardée. `App.tsx` garde le
  snapshot précédent dans une ref et passe `goneNotice(gone)` au toast (« Worklist: 1 queued piece is gone — Hero ») :
  dit une fois, au snapshot qui perd la pièce, rien au premier import (pas de précédent).
- ✅ **`PresetList` nettoyé.** Vérifié dans le client : `CItemInventory.RemoveItem` appelle `DeletePresetEquipUID`,
  qui, dans chaque preset, met à `0L` le premier slot de `m_EquipUIDs` portant l'uid (le slot reste, pas de retrait
  de la liste). `foldEquipEvents` (`apps/desktop/src/equip-events.ts`) note chaque entrée retirée à quantité 0, dans
  l'ordre du journal, et `clearPresetSlots` fait pareil dans chaque `PresetList[].ItemUIDList` (0 numérique ou `"0"`
  selon le type du slot, le fil pouvant écrire les uids des deux façons ; un preset sans `ItemUIDList` est laissé
  tel quel, celui qui ne portait pas la pièce garde sa ref). Une pièce retirée puis rendue par un upsert ne revient
  pas dans le preset, comme dans le client. Chaque slot vidé compte dans `applied`, pour que le snapshot soit écrit.
  Le rejeu reste idempotent : sur un snapshot déjà plié, l'entrée n'existe plus et le slot est déjà à 0. Une pièce
  retirée par un pli antérieur à ce lot reste dans son preset jusqu'au lobby (le rejeu ne la voit plus partir).
  Commentaire de tête du module, `docs/reference.md` et `wiki/Engine-Reference.md` le disent.
- ✅ **Tests.** `apps/renderer/test/worklist.test.ts` (30 → 37) : cible vivante (nom et main d'un talisman après
  enchant, repli sur les valeurs stockées, entrée sans `toMain` et ligne gemme sans main, rendu de l'écran sans le nom
  stocké), pièce disparue (ligne *stale*, hors du badge et des réservations, `reconcileWorklist` qui la garde et la
  signale une fois puis plus, rien sans snapshot précédent, `goneNotice` qui compte les pièces et non les lignes,
  rendu « piece gone » avec nom et main stockés, case désactivée, pas « all applied »).
  `apps/desktop/test/equip-events.test.ts` (32 → 35) : un enchant qui mange la pièce de deux presets met leurs slots à
  0 dans le type de chacun, laisse l'autre preset (même ref) et l'entrée intacts ; idempotence, pièce rendue par
  `merge` qui reste hors du preset ; retrait qu'aucun preset ne porte et preset sans `ItemUIDList` tolérés.
  `docs/reference.md` et `wiki/Engine-Reference.md` à 37 ; `docs/solver.md` (états de la Worklist) et
  `wiki/Using-the-App.md` (« piece gone », toast, nom et main à jour) suivent. `npm run typecheck` : `tsc --noEmit`
  sans sortie dans chaque workspace ; `npm test` : `Tests  169 passed (169)`, `Tests  199 passed (199)`,
  `Tests  709 passed (709)` ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, inchangé.
- ✅ **Piste, hors périmètre : `item/sell` et `item/lock`.** Leurs réponses ne portent pas l'item : `CWebRES_ItemSell`
  ne rend que l'or (`Asset_0`), le client retire les pièces d'après sa requête (`CWebREQ_ItemSell.ItemList`, uids en
  chaînes) ; `CWebRES_ItemLock.OnApply` lit `ItemUID` et `IsLock` de `CWebREQ_ItemLock`. Pour les suivre, le plugin
  devrait journaliser aussi le corps de la requête (`{ seq, at, path, req, res }`) pour ces deux chemins ; l'app
  plierait alors une vente comme des entrées simples à 0 (presets nettoyés compris) et un verrou comme `IsLock`.
  Une pièce vendue en jeu reste donc dans le snapshot jusqu'au lobby, et la Worklist ne la dit disparue qu'à ce
  moment-là. (`item/sell/consumable` porte un `ItemList` de `WSItemData`, mais ne vend que des consommables.)
- ⏳ Sevih, sur le fixe : enchanter en jeu un talisman en file → sa main suit dans la Worklist ; manger en jeu une
  pièce en file → ligne « piece gone » en ambre et toast « 1 queued piece is gone » ; la pièce disparaît aussi de la
  carte du preset qui la portait (onglet Presets), sans repasser par le lobby.

### 💎 Presets : pool de gemmes d'EE avec les réservations de la Worklist, source de la priorité dite juste (2026-10-25)
- ✅ **Pourquoi.** Deux restes des Presets. (1) `bestEeGemsFor` (`lib/presets/eeGems.ts`) appelait `buildGemPool` sans
  `worklistClaims` : une gemme assise sur un Talisman ou une EE libre, réservée par une entrée de Worklist non
  appliquée, était proposée à un autre héros du preset, alors que le Builder et Builds traitent cette pièce comme
  portée par le héros qui la réserve. (2) L'onglet disait la priorité « du Builder de cette session » et le reste à
  faire supposait les filtres par héros persistés : il fallait vérifier ce qui survit vraiment.
- ✅ **Réservations.** `PresetEvalContext` (`lib/presets/evaluate.ts`) gagne `worklistClaims?` ; `App.tsx` passe à
  `PresetsScreen` le même `solverWorklistClaims` que Builder et Builds, l'écran le met dans le contexte (et dans les
  dépendances du `useMemo`), `bestEeGemsFor` le transmet à `buildGemPool`, dont la règle du propriétaire (réservation,
  sinon `equippedBy`, puis `equippedScope: "none"`) écarte la pièce libre réservée pour un autre héros et garde celle
  réservée pour ce héros. Le modèle ne bouge pas : chaque héros du preset garde ses propres gemmes d'EE.
- ✅ **Priorité : ce qui est vrai.** Les filtres par héros du Builder (`lib/storage/heroFilters.ts`,
  `gs.solver.heroFilters`) sont en **sessionStorage**, pas en localStorage : vérifié sur Electron 44.9.3 du dépôt par un
  script jetable (même serveur `http://127.0.0.1:<port>/`, même `userData`) — la valeur survit au rechargement de la
  fenêtre, pas à un relancement, où le localStorage, lui, survit. Le mot « session » est donc juste et la source reste
  `session` (pas de renommage, pas de test à changer). Ce qui était faux, c'est le moment : `BuilderScreen` n'écrit le
  jeu d'un héros qu'en le quittant pour un autre (`snapshotOnHeroSwitch` → `persistHeroFilters`), si bien que le héros
  encore ouvert dans le Builder compte, côté Presets, avec le jeu qu'il avait la dernière fois qu'on l'a quitté (ou pas
  du tout). Textes corrigés en ce sens : en-tête de l'onglet (« the priority each hero was last left with in the
  Builder this session »), `title` du badge « priority from saved build » (« No Builder priority kept this session (the
  Builder keeps a hero's priority when you switch to another hero) — … »), commentaires de `PresetsScreen.tsx` et
  d'`evaluate.ts` (`HeroBase.prioritySource`, `presetPriorityOf`), `docs/solver.md` § Priorité et son miroir
  `wiki/Solver.md`, `wiki/Using-the-App.md` ; le pool de gemmes d'EE y dit aussi les réservations.
- ✅ **Tests.** `apps/renderer/test/presetsGems.test.ts` (12 → 13) : une EE libre de deux gemmes de taux critique est
  proposée à B sans réservation, ne l'est plus réservée pour C, l'est (les deux) réservée pour B ; le test tombe sans le
  correctif. `docs/reference.md` et `wiki/Engine-Reference.md` à 13. `npm run typecheck` : `tsc --noEmit` sans sortie
  dans chaque workspace ; `npm test` : `Tests  169 passed (169)`, `Tests  199 passed (199)`, `Tests  702 passed
  (702)` ; `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, inchangé.
- ⏳ **Sevih sur le fixe** : une gemme d'une EE (ou d'un Talisman) libre réservée par la Worklist pour un héros
  n'apparaît plus dans les gemmes proposées à un autre héros du preset ; réservée pour ce héros, elle y reste.
- ⏳ **Laissé, hors périmètre.** (a) Le héros ouvert dans le Builder n'est vu par les Presets qu'une fois quitté : écrire
  son jeu à chaque changement de filtres (ou au départ de l'onglet) toucherait `BuilderScreen`, à décider. (b) Une pièce
  portée par un autre héros mais réservée par la Worklist pour ce héros reste hors du pool de gemmes d'EE (le préfiltre
  des pièces portées passe avant la réservation), comme avant ; le Builder, lui, la compterait au héros.

### 🗜️ Builder : mode compact des cartes de la build sélectionnée, réglage Settings › Solver (2026-10-23)
- ✅ **Pourquoi.** Demande de Sevih du 23/10 : comparer les huit cartes de la bande d'un coup, sans ce qui n'apporte rien
  (noms d'objets longs, libellés de stats que l'icône dit déjà, effets sur plusieurs lignes).
- ✅ **Écart avec l'énoncé.** Le lot visait `GearDetailBody` (`design/GearDetail.tsx`), mais la bande ne le rend pas :
  `GearCard` → `ResultItemDetail` → `ResultGearDetailBody`, le fork de `design/ResultGearDetail.tsx`, qui avait déjà
  l'icône à 56 px, ni ligne rareté / classe, ni effets de set 2-pc / 4-pc, ni effet unique (ils vivent dans le panneau
  Effects de la build), une qualité sur une ligne (« 14/20 Good ») et pas de main pour l'EE. Le mode compact est donc
  posé sur le fork ; `GearDetailBody`, l'Inventaire et les tooltips (Builds, Presets) ne sont pas touchés. Les points
  sans objet sur le fork (ligne rareté / classe, icône 80 → 56, effets de set, effet unique, effets de combat) n'ont rien
  à retirer ; je n'ai rien ajouté pour les faire apparaître. Qualité : la ligne existante « 14/20 Good » est gardée telle
  quelle (le « Quality 78 % · Good » de l'énoncé serait plus long), le texte d'aide de l'Inventaire passe en `title`.
- ✅ **Réglage.** `App.tsx` : `usePersistedState("gs.builder.compactCards", false)`, passé à `SettingsModal` (champs
  `compactCards` / `setCompactCards` de `SolverSettings`) et à `BuilderScreen` (`compactCards`) → `BottomGearBand`
  (`compact`) → `GearCard` → `ResultItemDetail` → `ResultGearDetailBody`, tous à `false` par défaut.
  `design/settings/SolverPane.tsx` : Switch « Compact result cards » sous le heatmap, avec le hint demandé.
- ✅ **Carte compacte.** En-tête : `compactName(piece, game)` (exportée, pure) — « EE » pour l'exclusive, le nom du set
  (`game.sets[armorSetId].name`) pour casque / armure / gants / bottes, à défaut le nom de la pièce, le nom tel quel
  sinon ; plus de « - [Singularity] » en seconde ligne, le dégradé vertical reste (il lit `piece.singularity`), le nom
  complet avec le suffixe en `title`. Mains : icône + valeur, le libellé en `title`. Sous-stats : badge du niveau (fond
  ambre à 6), à côté le marqueur cyan `+N` des ticks ajoutés par la projection quand il y en a, icône, valeur ; le
  libellé et « LV n (base + reforges [+ extrapolés]) » en `title`. Effets du talisman (multi-tiers) et effet Singularity :
  une ligne `truncate` chacun, les sauts de ligne du texte du jeu remplacés par des espaces (sinon le `<br>` de
  `GameText` casse la ligne), couleurs gardées, texte brut complet en `title`. Gemmes inchangées. Carte `w-64` au lieu
  de `w-80` (état vide compris, pour garder la grille alignée), corps en `space-y-2` au lieu de `space-y-3` ; portrait du
  porteur, pied « exclude » et état vide conservés.
- ✅ **Grille de la bande.** `BottomGearBand` : en compact le seuil de la grille 4 × 2 passe de 1616 à 1360 px —
  4 × 256 (`w-64`) + 3 × 8 (gaps) + 288 (colonne `w-72`) + 8 (gap) + 16 (`p-2`) = 1360 ; les deux jeux de classes sont
  écrits en entier (Tailwind ne voit pas un seuil calculé).
- ✅ **Test.** `apps/renderer/test/compactName.test.ts` : EE, armure avec set (les quatre slots), armure à set inconnu ou
  sans `game`, arme / accessoire / talisman, suffixe Singularity absent et `singularity` (le dégradé) intact. Le rendu
  n'a pas de test (pas de testing-library dans le dépôt).
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (section BottomGearBand : mode compact et seuil),
  `wiki/Using-the-App.md` (Settings › Solver, bande des cartes), `docs/release-notes.md › [Unreleased]`, commentaire
  d'en-tête de `SettingsModal.tsx`.
- ✅ **Vérifs.** `npm run typecheck` : `tsc --noEmit` sans erreur ; `npm test` : `Tests  701 passed (701)` (renderer, dernier workspace ; core et desktop 169 et 196) ;
  `npm run lint` : `✖ 13 problems (0 errors, 13 warnings)`, inchangé.
- ✅ **Propositions (hors diff).** La ligne qualité pourrait tomber à « 14/20 » seule (le palier se lit à la couleur) ;
  les effets du talisman pourraient ne garder que le palier actif.
- ⏳ **Sevih sur le fixe** : Settings › Solver › Compact result cards → les huit cartes se raccourcissent (noms de set,
  « EE », stats icône + valeur, effets sur une ligne, plus de « - [Singularity] » mais le dégradé reste, grille 4 × 2 dès
  1360 px) ; l'Inventaire et les tooltips ne bougent pas ; le réglage survit au redémarrage.

### 🧩 Builder : cartes de la build sélectionnée dans l'ordre de l'écran d'équipement du jeu, ordre partagé avec Builds et Presets (2026-10-23)
- ✅ **Pourquoi.** Retour de Sevih du 23/10 : la bande du bas du Builder alignait ses huit cartes en `flex-wrap`, au gré de
  la largeur, alors que Builds et Presets les posent en grille 4 × 2 comme l'écran d'équipement du jeu ; et l'ordre du jeu
  vivait en trois copies (`BUILD_SLOT_ORDER` dans `BuildsScreen.tsx`, `GAME_GRID` dans `PresetsScreen.tsx`,
  `RESULT_GEAR_SLOTS` dans `BottomGearBand.tsx`), qu'un réordonnancement aurait fait diverger.
- ✅ **Un seul ordre.** `design/tokens.ts` : `GAME_GEAR_GRID: readonly SlotId[]` (Arme, EE, Tête, Torse / Accessoire,
  Talisman, Gants, Bottes), commenté « écran d'équipement, 4 × 2 », à côté de `SLOTS` qui reste l'ordre de l'onglet
  Inventaire (inchangé), plus `toEngineSlot(s)` (talisman → `ooparts`), l'inverse de `toDesignSlot`. `BuildsScreen` et
  `BottomGearBand` l'importent (`BUILD_SLOT_ORDER` et `RESULT_GEAR_SLOTS` supprimés, la conversion en ligne de la bande
  passe par `toEngineSlot`) ; `PresetsScreen` dérive son `GAME_GRID` en slots moteur (`GAME_GEAR_GRID.map(toEngineSlot)`).
  Le commentaire de `SolveBuild.pieceUids` (`lib/solver/types.ts`) citait `RESULT_GEAR_SLOTS` à tort : l'ordre des uids
  est celui du moteur (weapon, helmet, armor, gloves, boots, accessory, exclusive, ooparts — talisman en dernier, que lit
  `variantSignature`), sans lien avec l'affichage ; le commentaire le dit, l'ordre du champ ne change pas.
- ✅ **Grille de la bande.** `BottomGearBand` : `flex flex-wrap gap-2` reste la base (même ordre, cartes à leur largeur),
  et la bande passe en grille `grid-cols-[repeat(4,max-content)]` au-delà d'un seuil arbitraire `min-[1616px]:`. Ni `xl`
  (1280) ni `2xl` (1536) ne suffisent : les cartes (`ResultItemDetail`) font `w-80`, et `BuilderScreen` encadre la bande
  de `p-2`, d'un `gap-2` et de la colonne de droite `w-72` — 4 × 320 + 3 × 8 + 8 + 288 + 16 = 1616 px (les barres de
  défilement sont masquées par `theme.css`, rien à ajouter). Colonnes `max-content` plutôt que `grid-cols-4` : en `1fr`,
  une fenêtre large aurait écarté les cartes. En dessous (fenêtre par défaut de 1480 px), trois cartes par rangée dans
  l'ordre du jeu. Rien d'autre ne change dans les cartes.
- ✅ **Test.** `apps/renderer/test/gameGearGrid.test.ts` : les 8 slots une fois chacun, `weapon`, `exclusive` en tête, et
  l'aller-retour `toEngineSlot` / `toDesignSlot`.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (section BottomGearBand : ordre partagé, grille et seuil ; Presets :
  `GAME_GEAR_GRID` au lieu du `GAME_GRID` de l'écran), `wiki/Using-the-App.md` (la bande suit l'écran d'équipement),
  `docs/release-notes.md › [Unreleased]`.
- ✅ **Vérifié.** `npm run typecheck` (dernière ligne `> tsc --noEmit`, sans erreur) ; `npm test` (`Tests  696 passed
  (696)`) ; `npm run lint` (`✖ 13 problems (0 errors, 13 warnings)`, inchangé).
- ⏳ Sevih sur le fixe : les huit cartes de la build sélectionnée sont en deux rangées Arme | EE | Tête | Torse /
  Accessoire | Talisman | Gants | Bottes, comme Builds et Presets (fenêtre d'au moins 1616 px de large ; plus étroite, le
  même ordre passe à la ligne).

### 🎯 Builder : taux critique brut au-delà de 100 visible dans les résultats et dans « Current → Projected » (2026-10-23)
- ✅ **Pourquoi.** Retour de Sevih du 23/10 : la feuille borne `critRate` à 100 comme le client (`composeBuild.ts`) et
  garde la somme brute dans `critRateUncapped`, que le Builder n'affichait nulle part — deux builds à 100 de crit dans le
  tableau pouvaient cacher 101 et 142 de crit brut. Le moteur et l'onglet Builds (règle 4, `lib/overcap.ts` de G49) la
  lisaient déjà ; le tableau et le panneau la montrent maintenant.
- ✅ **Formatage, module pur.** `screens/builder/critCell.ts` (nouveau) : `critRawOf(fs)` (`critRateUncapped ??
  critRate`), `critCellParts(fs)` → `{ shown, over }` (`shown` = la CHC de la feuille, `over` = `round1(brut − critRate)`,
  0 quand il n'y a pas de dépassement) et `critCellTitle(fs)` → « Crit rate 142% raw — capped at 100% in-game, 40% wasted
  over the 102% tolerance », ou « …, within the 2% buffer » entre 100 et 102, `undefined` sans dépassement. Le gaspillage
  vient de `overcapOf` (pas recopié) ; la tolérance est exportée de `lib/overcap.ts` en `CRIT_TOLERANCE = 102` (le
  littéral 102 de `overcapOf` la lit) pour que la phrase du tampon ne refasse pas le calcul. Les « % » sont collés comme
  dans `overcapText`, à l'anglaise.
- ✅ **Tableau (`ResultsTable.tsx`).** La cellule CHC garde `fmt` (« 100% ») et ajoute un `<sup>` ambre « +42 »
  (`text-[8px] leading-none`, la hauteur fixe de ligne ne bouge pas) avec le tooltip ci-dessus ; la heatmap de la
  cellule et `computeColumnRanges` (désormais exporté, avec `ColumnRanges`) lisent `critRawOf`, le tri aussi
  (`sortKey === "critRate"`). Le menu de seuil du clic droit (G48) garde la valeur de la feuille : les filtres de stats
  bornent la CHC de la feuille. L'en-tête le dit : `STAT_TOOLTIP` (`statColumns.ts`) prend un `note` facultatif,
  `statHeaderTooltip` l'ajoute (seul `critRate` en a un ; seul l'en-tête du tableau appelle la fonction).
- ✅ **Panneau « Current → Projected » (`StatsPanel.tsx`).** La ligne crit passe les valeurs brutes à `StatsPanelRow`
  (delta et teinte vert / rose calculés dessus) et, de chaque côté, un `CappedSide` `{ shown, over, title }` : le petit
  `CappedValue` affiche « 100% » + exposant ambre « +42 » quand `over > 0`, la valeur de la feuille sinon ; tooltip
  `critCellTitle` sur la valeur. Les autres lignes et la ligne CP de G48 sont inchangées.
- ✅ **Bande et cartes de pièces : rien.** `BottomGearBand` n'affiche que les stats de chaque pièce (main, subs,
  gemmes), aucun total de crit borné ; `DmgPer1PctPanel` ne montre pas de valeur de crit. Pas de changement.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (§ Stats, § ResultsTable, renvoi dans « Overcap »),
  `wiki/Using-the-App.md` (lecture des résultats), `docs/reference.md` / `wiki/Engine-Reference.md` (ligne
  `critCell.test.ts`, carte des modules pour `overcap.ts`), `docs/release-notes.md › [Unreleased]` (« Builder: crit
  rate past 100 % shows its raw value (+N) in the results and the stats panel »).
- ✅ **Tests.** `test/critCell.test.ts` (7) : 142 brut → `{ shown: 100, over: 42 }` ; 100 pile et 85,5 → `over` 0 ;
  arrondi à 0,1 (100,36 → 0,4) et repli sur `critRate` sans somme brute ; tooltip à 142 (40 gaspillés) et à 101,5 (dans
  le tampon), aucun sous 100 ; `computeColumnRanges` sur trois builds (142 / 100 / 80 brut) → plage crit `{ 80, 142 }`.
  `npm run typecheck` : « > tsc --noEmit » (code 0) ; `npm test` : « Tests 693 passed (693) » (renderer ; core 169,
  desktop 196) ; `npm run lint` : « ✖ 13 problems (0 errors, 13 warnings) », inchangé.
- ⏳ Sevih sur le fixe : une build à crit brut > 100 montre « 100% ⁺N » en ambre dans la colonne crit et dans
  « Current → Projected » (des deux côtés si la tenue actuelle dépasse aussi), tooltip avec la valeur brute et le
  gaspillage ; la colonne crit se trie et se colore sur la valeur brute.

### 🧭 Presets et Worklist : pleine largeur, grille des pièces comme en jeu avec l'EE du héros de référence, avertissement d'overcap (2026-10-23)
- ✅ **Overcap, règle partagée.** Trois retours du banc de Sevih (23/10) ; le troisième : Regina associée à « Striker 1 »
  (référence D.Lambda) dépassait de loin 100 % de taux critique sans aucun signe sur sa ligne. La règle 4 de
  `buildAdvice.ts` (« wasted stat caps ») est extraite dans `lib/overcap.ts` (nouveau, pur) : `overcapOf(finalStats)` →
  `{ key, label, value, cap, waste }` par axe en dépassement — crit lu sur `critRateUncapped ?? critRate` (la feuille
  borne `critRate` à 100, `composeBuild.ts`) contre 102, pénétration contre 100, `waste = round1(value − cap)` gardé
  s'il est positif — et `overcapText` (« Crit rate 142% — 40% wasted over the 102% cap », le texte de Builds à l'identique) ;
  `computeAdvice` les appelle, ses tests inchangés restent verts. Module à côté de `buildAdvice.ts` plutôt que dans
  `lib/presets/` : c'est la règle de Builds, Presets la consomme.
- ✅ **Overcap sur les lignes de héros.** `lib/presets/evaluate.ts` : `OVERCAP_WARN_PTS = 10` (exporté, pas un
  réglage) et `presetOvercap(shown, socketed)` → les dépassements de l'évaluation affichée (`evalPreset`, avec les
  gemmes d'EE proposées), chacun avec `warn` (waste ≥ 10) et `fromGems` (dépassement plus fort qu'avec les gemmes
  telles que serties, `asSocketed` ; faux quand aucune gemme n'est proposée). `HeroLine`, référence comprise : un badge
  par axe, orange quand `warn` et la ligne passe au ton d'avertissement de la perte (`warn || overcap.some(o => o.warn)`),
  ambre seul en dessous ; le tooltip du badge dit « Further over the cap with the proposed EE gems than as socketed. »
  quand `fromGems`, puis que le surplus est perdu.
- ✅ **Grille du jeu.** `PresetPieces` : grille 4 × 2 (`GAME_GRID` dans l'écran) Arme, EE, Tête, Torse / Accessoire,
  Talisman, Gants, Bottes ; les pièces de slot inconnu suivent sur une rangée à part ; `PRESET_SLOTS` intact (signature,
  worklist, tests). La case EE montre `eeOf(referenceUid)` (référence choisie ou porteur unique proposé), `opacity-60`,
  RichTooltip « EE isn't part of a preset — each hero keeps their own » au-dessus du détail de la pièce ; sans
  référence ou sans EE, la tuile vide en pointillé de `SlotMini` avec la même phrase en `title`.
- ✅ **Largeur.** Worklist : plus de `mx-auto max-w-3xl`, en-tête de transaction pleine largeur, cartes dans une grille
  `grid-cols-1 items-start xl:grid-cols-2` (chacune à sa hauteur). Presets : sous le bandeau d'avertissements, une
  carte ouverte est `xl:flex-row` — la grille (largeur fixe, `shrink-0`) à gauche, Reference / Associated en
  `flex-1` à droite ; empilée en dessous de 1280 px. Lignes de héros : métriques, perte, badges dans un bloc `flex-1`
  (`gap-x-6`), `Metric` en `min-w-24` pour s'aligner d'une ligne à l'autre ; textes à 10 / 10,5 px passés à 11 / 11,5
  (Worn by, Reference, Associated, current wearer, Add the heroes…, as socketed, priority from saved build, stat
  principale sous les tuiles). Rien d'autre ne bouge.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (§ Presets : « Disposition » / « Layout », « Overcap », carte des
  fichiers), `wiki/Using-the-App.md` (Presets : grille, EE, Overcap ; Worklist : pleine largeur),
  `docs/reference.md` / `wiki/Engine-Reference.md` (ligne `presetsOvercap.test.ts`, carte des modules),
  `docs/release-notes.md › [Unreleased]`.
- ✅ **Tests.** `test/presetsOvercap.test.ts` (9) : sous les caps → rien ; 102 de crit pile et 100 de PEN → rien ; crit
  brut 142 avec `critRate` 100 → waste 40 et le texte de Builds ; repli sur `critRate` sans somme brute ; PEN 120 → 20 ;
  deux axes, crit d'abord ; `presetOvercap` : ton d'avertissement à `OVERCAP_WARN_PTS` pile et pas à 9,9, sans
  évaluation → rien, `fromGems` (plus fort / nouveau avec les gemmes proposées → vrai ; identique ou sans proposition →
  faux). `npm run typecheck` : « > tsc --noEmit » (code 0) ; `npm test` : « Tests 686 passed (686) » (renderer ; core
  169, desktop 196) ; `npm run lint` : « ✖ 13 problems (0 errors, 13 warnings) », inchangé.
- ⏳ Sevih sur le fixe (fenêtre large) : Worklist et Presets remplissent la fenêtre, deux colonnes ; la grille d'un preset
  est Arme | EE | Tête | Torse / Accessoire | Talisman | Gants | Bottes avec l'EE du héros de référence atténuée ;
  Regina sur « Striker 1 » porte un badge « Crit rate …% — …% wasted over the 102% cap » et sa ligne est orange.

### 🎚️ Builder : CP avant / après dans « Current → Projected », colonne « Swaps », seuils par clic droit sur le tableau (2026-10-23)
- ✅ **CP avant / après.** `StatsPanel` reçoit `cp: { current, projected }` et ouvre le panneau par une ligne « CP » au
  même format que les stats (courant ▸ projeté, delta signé, vert / rose / neutre selon le delta) ; `StatsPanelRow`
  prend désormais une icône, une unité et les deux valeurs, la ligne CP occupe la moitié gauche de sa rangée (une
  cellule `col-span-4` la complète) pour que les paires de stats gardent leur grille. Pas d'icône CP dans `STAT` :
  libellé texte au style du repli de `StatIcon`. `BuilderScreen` passe `composition?.currentCp` et
  `selectedBuild?.cp` ; le badge `deltaCpText` au-dessus de la bande d'équipement reste.
- ✅ **« Upg » → « Swaps ».** Le nombre compte des slots qui changent, pas des améliorations : en-tête `swaps`,
  tooltip « Slots that change vs the hero's current loadout — not upgrades to do », tooltip de cellule (« N slot(s)
  change vs the current loadout »), entrée du menu des colonnes, ligne et hint du panneau Rating filters. Clés
  inchangées (`ratingFilters.upg`, `colPrefs["upg"]`, `WorklistEntry.upg`, `build.upg`) ; aucun libellé « upg »
  visible dans la Worklist. Docs : `docs/solver.md` / `wiki/Solver.md` (ResultsTable), `wiki/Using-the-App.md`,
  `wiki/FAQ.md` (la question « What's the "Upg" column? »), titre 2.11 de `docs/reference.md` /
  `wiki/Engine-Reference.md`.
- ✅ **Seuils par clic droit.** Clic droit sur une cellule de stat, de rating ou de CP → `CellMenu` à la position du
  clic (fixe, ramené dans la fenêtre) : « Min ≥ v », « Max ≤ v » (v = `roundDisplay`, la valeur imprimée, avec
  l'unité), « Cancel » ; Échap et clic dehors (`useClickOutside`) ferment. `ResultsTable` reçoit `onThreshold(kind,
  key, bound, value)` ; l'ouvreur passé aux lignes est stable (`useCallback`) pour ne pas casser le memo de
  `ResultRow`. Pas de menu sur score, swaps, effets, ★ ; le clic droit ne sélectionne pas la ligne. `BuilderScreen`
  dispatche `setStatFilter` (stat) ou `setRatingFilter` (rating, CP compris), l'autre borne gardée, et relance
  `startSolve(lastSolveMode)` : `startSolve` lit `filters` dans sa fermeture, périmée dans le handler, donc le mode
  est mis dans un ref et un effet sur `filters` lance le solve au rendu qui porte la nouvelle borne (un ref plutôt
  qu'un état : un `setState` dans l'effet ajoutait un avertissement `set-state-in-effect`). Les panneaux de filtres
  lisent `filters` et montrent la borne ; une colonne de stat bornée est déjà forcée visible. `builderFilters.ts`
  non touché. Pas de test de rendu : ni `@testing-library` ni jsdom, la logique ajoutée est du câblage de composant.
- ✅ **Vérifié.** `npm run typecheck` : `tsc --noEmit` sans erreur (exit 0) ; `npm test` : « Tests  686 passed (686) »
  (dernier workspace) ; `npm run lint` : « ✖ 13 problems (0 errors, 13 warnings) », inchangé.
- ⏳ **Remarque.** La borne est la valeur affichée, arrondie : un « Min ≥ 85.3% » posé sur une ligne à 85.26 l'exclut
  (idem un entier ≥ 100 arrondi vers le haut). Conforme à la demande ; à revoir si ça gêne au banc.
- ⏳ **Sevih sur le fixe** : la ligne CP en tête de « Current → Projected » avec le delta ; la colonne s'appelle
  « Swaps » ; clic droit sur une valeur → « Min ≥ » / « Max ≤ » pose le seuil, le panneau de filtres le montre et le
  solve repart.

### 🎯 Presets : « Optimize preset → » — mêmes effets d'arme / accessoire / talisman requis, sous-stats prioritaires depuis la tenue et la reco (2026-10-23)
- ✅ **Le patch.** Demande de Sevih après G46 : « Optimize → » sur la ligne de référence ouvrait le Builder sur le héros
  sans rien d'autre. `lib/presets/optimize.ts` (nouveau, pur) : `presetOptimizePatch({ pieces, reco, game,
  talismanFamily })` → `{ patch: RecoFilterPatch, build, notes }`. Effets : le `setId` de l'arme et de l'accessoire de la
  tenue (`game.equipment[String(itemId)]?.setId`, la clé du moteur) et la famille du talisman (`talismanFamilyKeys`),
  toutes en `required` — les mêmes effets, pas « preferred » ; un slot sans pièce dans la tenue (vide ou plus dans
  l'inventaire) ou une pièce sans `setId` reste ouvert, avec une note. Sous-stats : pour chaque clé de priorité (les
  variantes plate et % comptent une fois par pièce, via `STAT_TO_PRIORITY`), le nombre de pièces de la tenue, talisman
  et EE à part, qui la portent (4+ → 3, 3 → 2, 2 → 1, sinon 0) ; la reco, la première build (`Object.keys(builds)[0]`,
  son nom dans les notes quand il y en a plusieurs), traduite par `translateRecoBuild` (`SubstatPrio` en 3/2/1) ; poids
  = max des deux, ordre poids puis présence dans la reco puis nombre de pièces, coupe à 5 clés, les autres absentes du
  patch (jamais -1). Mains : celles de la reco pour l'arme et l'accessoire, rien de la tenue. Sans reco (404, erreur,
  hors ligne) : la tenue seule, note « No outerpedia reco: substats from the outfit only. ». `presetOptimizeNote` écrit
  la ligne de statut : « Optimizing preset #<num> <name> — same weapon / accessory / talisman effects required, N
  priority substats from the outfit + outerpedia's "<build>" reco. » (ou « from the outfit. »), suivie des notes.
- ✅ **Sets : ouverts, réducteur inchangé.** Le patch porte `setPlans: []` et `mergePreset` en fait `[[]]` : les plans
  mémorisés du héros sont remplacés par un plan vide. Choisi tel quel, sans cas « absent = inchangé » : le lot dit « le
  preset garde ses sets ouverts », et les plans mémorisés viennent souvent d'un « Get preset » précédent, la reco
  complète que ce bouton n'applique pas. `excludedSets`, bornes, options et `topPct` restent ceux du héros ; la
  priorité est remplacée par celle du patch (comme « Get preset »).
- ✅ **Type.** `RecoFilterPatch.talismanEffectPicks` passe de `"preferred"` à `"required" | "preferred"` (pas
  `ChipState` comme suggéré : son `"off"` ne s'assigne pas au `TalismanEffectConstraint` du moteur et cassait le
  typecheck de `talismanPreferred.test.ts`) ; `translateRecoBuild` produit toujours `"preferred"`.
- ✅ **Plomberie.** `PresetsScreen` reçoit `onOptimizePreset(heroUid, patch, note)` ; sur la ligne de RÉFÉRENCE seulement
  (et avec les données du jeu), le bouton devient « Optimize preset → », « Fetching… » et désactivé pendant
  `fetchRecoForHero` (le `currentUid` est un ref qui vaut l'uid de la ligne tant qu'elle est montée : une réponse
  arrivée après un changement de référence ou un démontage est jetée) ; les lignes associées gardent « Optimize → ».
  `App.tsx` : `builderPatch` à côté de `builderHero`, passé en `initialPatch`, vidé avec lui par
  `onInitialHeroConsumed` (et remis à null par un « Optimize → » simple). **Écart au lot sur l'endroit de la fusion** :
  l'effet de `initialHeroUid` ne peut pas fusionner quand le héros change — il tourne sur les filtres du héros SORTANT,
  que l'effet de changement de héros mémoriserait puis écraserait par ceux du héros entrant. Donc : héros déjà chargé
  (montage du Builder, ou même héros) → fusion et note dans l'effet de `initialHeroUid` ; sinon le patch attend dans
  `pendingPatchRef`, l'effet de changement de héros le fusionne juste après `loadPreset` / `resetAll` (le patch se
  superpose aux filtres mémorisés du héros entrant, voulu), et l'effet de remise à zéro du statut reco affiche la note
  au lieu de vider. Ce dernier ne tourne plus tant que le héros ne change pas (montage, re-run de StrictMode), sans quoi
  il effaçait la note fusionnée au montage ; l'effet de `initialHeroUid` a été déplacé sous les états reco qu'il
  utilise (même ordre relatif aux autres effets).
- ✅ **Tests.** `apps/renderer/test/presetOptimize.test.ts` (9) : effets des trois pièces et talisman élargi, pièce
  manquante / sans effet, poids de la tenue seule (talisman et EE ignorés, atk + atkPct comptés une fois), fusion avec
  la reco (max, ordre, coupe à 5, nom de la build et « first of 2 »), tenue vide, mains de la reco seulement et
  `setPlans` vide, passage par `mergePreset` (bornes gardées, `setPlans` → `[[]]`, talisman `required`),
  `presetOptimizeNote` avec et sans reco. Pas de test du réducteur : non touché. `npm run typecheck` : `> tsc --noEmit`
  sans erreur ; `npm test` : « Tests  677 passed (677) » ; `npm run lint` : « ✖ 13 problems (0 errors, 13 warnings) »
  — un de moins qu'avant, l'effet de remise à zéro du statut reco revenant tôt n'est plus signalé.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (onglet Presets, renvoi depuis le Builder, arbre),
  `wiki/Using-the-App.md`, `docs/reference.md` / `wiki/Engine-Reference.md` (arbre, tests), `docs/release-notes.md` ›
  [Unreleased]. Rien dans `docs/todo.md` sur ce point.
- ⏳ **Sevih sur le fixe** : « Optimize preset → » sur la ligne de référence d'un preset → le Builder s'ouvre sur le
  héros, les chips d'effet de l'arme, de l'accessoire et du talisman de la tenue sont « required », 4-5 sous-stats ont
  une priorité, la ligne de statut dit d'où elles viennent ; sans réseau, la variante « from the outfit » et sa note.
  À essayer aussi Builder déjà ouvert sur un autre héros, puis sur le même héros (les deux chemins de la fusion).
  Hors périmètre, non fait : exclure les pièces des autres presets, figer celles du preset, choisir la build de la reco.

### 🗂️ Onglet Presets : ordre du jeu, filtre et tri par classe, Optimize par héros, menu des héros au-dessus des cartes (2026-10-22)
- ✅ **Ordre du jeu.** Retour du banc de Sevih sur la 1.14.0 : les cartes suivaient le `num` croissant, pas l'éditeur
  du jeu. Lu dans le client décompilé : `CItemInventory.InitPresetList` donne à chaque preset `m_nSort` = le `SortOrder`
  de la première entrée de `PresetOrderList` portant son `Num` (sans regarder le `PresetType`, 0 sinon), et
  `CEquipPresetData.SortPreset` trie favoris d'abord, `m_nSort` décroissant, puis `Num` (le `m_nID == 0` en dernier est
  l'emplacement « nouveau » de l'éditeur, pas une donnée). Core : `RawPresetOrder` (`raw.ts`, tous champs optionnels) à
  la place de `unknown[]` ; `Preset` gagne `presetType` et `sortOrder` (0 par défaut, `parse.ts` › `presetSortOrders`
  reproduit `GetOrderValue`) ; `comparePresets` exporté (type croissant — le client tient une liste par `PRESET_TYPE`,
  les Master League passent donc après —, favoris, `sortOrder` décroissant, `num`) ; `presetRows` trie avec. Le `#num`
  reste sur la carte. **La forme de `PresetOrderList` est déduite du client, aucune capture réelle sur le portable** :
  fixtures écrites d'après `WSItemPresetOrderData` / `WSItemPresetSortData` ; si la liste manque ou a une autre forme,
  tout `sortOrder` vaut 0 et l'ordre retombe sur favoris puis numéro. `docs/data-schema.md` / `wiki/Data-Schema.md`
  disaient `PresetType` non lu : corrigés, avec la forme de `PresetOrderList`.
- ✅ **Menu déroulant derrière la carte suivante.** Chaque `<section>` de `PresetCard` portait `backdrop-blur-sm` : un
  `backdrop-filter` fait de la carte un contexte d'empilement, le `z-30` de la liste de `HeroSelect` y restait confiné
  et la carte suivante, peinte après, passait dessus. Classe retirée (le fond `bg-bg-elev-2` reste), commentaire à la
  place. Vérifié par lecture du DOM, pas de navigateur : entre la carte et la liste, ni `overflow`, ni `transform`, ni
  `filter`, ni `z-index` (`div.w-56` puis le `div.relative` de `HeroSelect`) ; le conteneur défilant `overflow-y-auto`
  ne crée pas de contexte d'empilement ; dans les cartes suivantes, les seuls éléments empilés sont les badges
  « missing / shared » (`-translate-x-1/2`, sans `z-index`), les calques `z-10` des portraits (supprimés sous 40 px,
  les portraits des presets font 28 et 32 px) et l'icône de slot vide `opacity-35`, tous sous `z-30`. Ni
  `HeroSelect` ni le Builder ne bougent.
- ✅ **Filtre et tri par classe.** Barre du haut, à droite du texte d'aide : les cinq chips de classe (multi-sélection,
  mêmes icônes `IG_Turn_Class_*` et même style que Builds), « Sort: In-game · Class » et « Clear » quand un filtre est
  actif. La liste est `CLASSES` de `lib/homeStats.ts`, désormais exportée (pas une troisième copie ; `CLASS_CHOICES`
  de `BuildsScreen.tsx` reste locale, l'importer aurait tiré l'écran Builds, chargé à la demande, dans le paquet de
  Presets) : les chips suivent donc l'ordre de l'accueil (Striker, Ranger, Mage, Defender, Healer), pas celui de
  Builds. `presetClasses` (`lib/presets/presetRows.ts`) : classes des pièces présentes (`GearPiece.classLimit`, le
  `CCT_*` brut que `parse.ts` tire de `EquipmentDef.classLimit` — même valeur que `EquipmentDef.class` en nom affiché,
  sans passer par le `GameData`) ; deux pièces de deux classes gardent les deux — c'est un preset incohérent, il
  apparaît sous les deux chips ; sans pièce restreinte, repli sur le héros de référence enregistré, puis les porteurs
  (le porteur unique proposé comme référence y est donc couvert), puis les associés ; sinon inconnue.
  `arrangePresets` : un filtre garde une carte dont une classe est cochée et masque les cartes vides et inconnues ;
  « Class » trie par la première classe de la carte dans l'ordre des chips (cochées seules quand un filtre est actif),
  inconnues à la fin, ordre du jeu dans une classe (tri stable). Icône de classe à côté du nom quand elle est connue ;
  la pastille garde « N used · M total » et ajoute « · K shown » quand des cartes sont masquées ; une ligne « No preset
  of the selected classes. » si plus rien ne reste. État en `useState`, perdu au changement d'onglet.
- ✅ **Optimize →.** `PresetsScreen` reçoit `onOptimize` d'`App.tsx` (même callback que Builds :
  `setBuilderHero(uid); setTab("Builder")`) ; chaque `HeroLine`, référence et associés, montre le `CyanButton
  size="sm"` de Builds à côté de « + Worklist ». Il ouvre le Builder sur le héros, rien d'autre. Piste hors périmètre :
  ouvrir le Builder avec le contexte du preset (exclure les pièces des autres presets, fixer celles du preset).
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (section Presets : ordre, filtre et tri, Optimize ; arbre des
  fichiers), `docs/reference.md` / `wiki/Engine-Reference.md` (tables des tests, arbre), `wiki/Using-the-App.md`,
  `docs/release-notes.md` › [Unreleased]. `wiki/FAQ.md` n'évoque pas l'ordre des presets : inchangé.
- ✅ **Tests.** `packages/core/test/parse.test.ts` (+3 : `PresetOrderList` lu par `Num` avec un `Num` sans entrée → 0
  et le `PresetType`, liste absente ou entrées sans champs → 0, `comparePresets`) ; `apps/renderer/test/presets.test.ts`
  (+10 : ordre favoris / `sortOrder` / num / Master League, `presetClasses` arme restreinte, accessoire restreint,
  deux classes, repli référence → porteurs → associés, inconnue, `arrangePresets` filtre, cartes vides et inconnues
  masquées, tri par classe avec et sans filtre) ; les fixtures `Preset` de `presets.test.ts` et
  `presetsGems.test.ts` prennent les deux champs. `npm run typecheck` : vert (dernière ligne `> tsc --noEmit`, sans
  erreur) ; `npm test` : `Tests  169 passed (169)` (core), `Tests  196 passed (196)` (desktop),
  `Tests  668 passed (668)` (renderer) ; `npm run lint` : `✖ 14 problems (0 errors, 14 warnings)`, inchangé.
- ⏳ Sevih sur le fixe : l'ordre des cartes est celui de l'éditeur de presets du jeu (favoris en tête) — sinon,
  regarder la forme réelle de `PresetOrderList` dans `user_item.json` ; le menu « Reference » / « Associated » d'une
  carte s'affiche par-dessus la carte suivante ; les chips de classe filtrent, « Sort: Class » regroupe ;
  « Optimize → » ouvre le Builder sur le héros.

### 🔧 Electron 42.4.1 → 44.9.3, installeur non publié pour le banc réel (2026-10-22)
- ✅ **Pourquoi.** La 42 n'est plus supportée depuis la sortie de la 45.0.0 le 21/10/2026 (supportées : 43, 44, 45).
  La PR #36 de Dependabot visait la 44.9.0, déjà dépassée et sans banc : elle n'est pas reprise, Sevih la fermera
  après la release.
- ✅ **Montée.** `apps/desktop/package.json` : `devDependencies.electron` `^44.9.3` et `build.electronVersion`
  `"44.9.3"` (lu par electron-builder, les deux bougent ensemble). `npm install` à la racine : le diff de
  `package-lock.json` ne touche que l'entrée `node_modules/electron` (version, `resolved`, `integrity`) et la plage du
  workspace, plus la ligne `version` du workspace desktop que le lock portait encore en 1.10.0 et que npm a
  resynchronisée sur la 1.14.0 du `package.json` (aucune dépendance). `electron-builder` 25.x, `vitest` et
  `@types/node` ne bougent pas (PR #37 et #38 hors périmètre).
- ✅ **Ruptures 43 et 44 : rien de touché.** `grep -rnE "toBitmap|showHiddenFiles|defaultPath|select-client-certificate|net\.request|isUnityRunning|clipboard|setLoginItemSettings|getLoginItemSettings|frame:|titleBarStyle|showOpenDialog|showSaveDialog|dialog\." apps/desktop/src apps/renderer/src`
  → un seul `dialog.showErrorBox` (`apps/desktop/src/main.ts:154`) et le seul `navigator.clipboard` du renderer
  (`FilterFooter.tsx`, `BuildsScreen.tsx`), plus deux commentaires ; le desktop n'importe d'`electron` que `app`,
  `BrowserWindow` et `dialog`, fenêtre avec cadre (`sandbox: true`, `nodeIntegration: false`), aucun `nativeImage`.
  Cible inchangée : `win` `nsis` x64.
- ✅ **Rien d'autre n'épinglait la 42.** `grep -rnE "42\.4\.1|electron@42"` hors `node_modules`, `release/` et lock
  → seulement les deux lignes de `apps/desktop/package.json` ; ni `docs/`, ni `wiki/`, ni le README, ni `.github/`
  ne citent de version d'Electron. `docs/release-notes.md › [Unreleased]` : une ligne « Electron 44 ».
- ✅ **Installeur non publié.** `npm run desktop:build` ; `npm run fetch-binaries -w @gear-solver/desktop` → « [ok]
  capture-steam plugin 0.4.0 (16 896 bytes) » ; `npm run dist -w @gear-solver/desktop -- --win --publish never
  '-c.artifactName=${productName} Setup ${version}-g45.${ext}'` → « packaging platform=win32 arch=x64
  electron=44.9.3 », `apps/desktop/release/Outerpedia Gear Solver Setup 1.14.0-g45.exe`, copié dans
  `~/Echanges-Claude/` (115 870 480 octets, contre 105 710 548 pour la 1.14.0). `latest.yml` et `builder-debug.yml`
  de `release/` avaient bougé : remis comme après la release 1.14.0 (non suivis par git).
- ✅ **Fumée sur le portable.** `node -e "console.log(require('electron/package.json').version)"` → `44.9.3` ;
  `npx electron --version` depuis `apps/desktop` → `v44.9.3` (premier appel : « Downloading Electron binary... »,
  la 44 télécharge le binaire au premier lancement). Piège : dans un terminal de VS Code, `ELECTRON_RUN_AS_NODE=1` est
  hérité et la commande répond la version de Node (`v24.22.0`) ; lancer avec `env -u ELECTRON_RUN_AS_NODE`.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` sans erreur (les trois workspaces) ; `npm test` →
  « Tests 166 passed (166) » (core), « Tests 196 passed (196) » (desktop), « Tests 658 passed (658) » (renderer) ;
  `npm run lint` → « ✖ 14 problems (0 errors, 14 warnings) », inchangé.
- ⏳ **Sevih, sur le fixe** : banc réel avec l'installeur `1.14.0-g45` par-dessus la 1.14.0 — lancement, Settings ›
  Setup (plugin 0.4.0 live après « Update plugin » jeu fermé), capture au lobby, déplacement d'une pièce suivi en
  direct, un enchant suivi, un solve, « Equip this build » jeu fermé ; puis, après la release 1.15.0, l'auto-update
  depuis la 1.14.0. Si un point casse, c'est la montée qui est en cause (le code est celui de la 1.14.0 + G44).
  Fermer la PR #36 après la release.

### ⬆️ Améliorations faites en jeu suivies en direct : enchant, reset, limite d'étoiles, smelting, fusion, craft, dissolution (plugin 0.4.0) (2026-10-22)
- ✅ **Pourquoi.** Demande de Sevih après la 1.14.0 : une pièce améliorée en jeu restait à +0 dans l'app jusqu'au
  lobby, et le fodder mangé restait dans l'Inventaire — le plugin 0.3.0 ne journalisait que les déplacements, les
  gemmes et les sous-stats.
- ✅ **Lecture du client** (`CWebRES_Item*.cs`, `CItemInventory.cs`). Deux formes : le `WSItemData` entier (déjà
  plié par G42) et l'entrée « simple » uid + `Quantity` (`WSItemSimpleData`, et `WSItemNormalData` qui n'y ajoute
  que `ItemID`). `UpdateSimpleData` et `UpdateItem(WSItemData)` ne lisent que l'uid et la quantité, et à 0 appellent
  `RemoveItem` (porteur déséquipé, preset nettoyé) ; à quantité positive sur un uid inconnu, ils ne créent rien —
  d'où le `skipped`. Répartition : `enchant` `Item` entier + `ItemList` simples (fodder et matériaux consommés) ;
  `enchantReset` `ResetItemData` entier (`UpdateEquipItem`) + `UseItemData` et `GetItemList` simples ; `breakLimit`
  `Item` + `ItemList` entiers (`CreateItems`) ; `smelting` / `smeltingReset` `Item` entier + `srcItem` simple ; `merge`
  `getItem` entier (`CreateItem`) + `useItem` simple (`UpdateItem`) ; `craft` `CraftItemList` entiers +
  `AdditionItem` et `MaterialItemList` simples (`UpdateItem(s)`, bien que typés `WSItemData`). **Dissolution** : le
  client n'applique PAS le `ItemList` de la réponse — `CUIItemClear`, `CUIItemSmelting` et `CUICraftingResult` retirent
  les uids de leur propre REQUÊTE (`RemoveItem` / `RemoveItemUIDs`) ; le plugin ne voyant que les réponses,
  `item/dissolve` est plié d'après son `ItemList` en entrées simples (0 = retirée, quantité positive = compteur
  réécrit) : sans risque quel que soit son contenu, mais une pièce que le serveur n'y liste pas à 0 reste jusqu'au
  lobby (dit dans l'en-tête et les docs, à confirmer sur le fil). Hors périmètre, dit dans le README du plugin :
  `item/sell` et `item/lock` (la réponse ne porte pas l'item), Custom Gear (`item/customUpdate*`), récompenses et
  monnaies.
- ✅ **Plugin — `tools/capture-steam/src/Plugin.cs`.** `Journal` gagne `/item/enchant`, `/item/enchantReset`,
  `/item/breakLimit`, `/item/smelting`, `/item/smeltingReset`, `/item/merge`, `/item/craft`, `/item/dissolve` ;
  `Plugin.Version` et `<Version>` du `.csproj` en 0.4.0. `npm run fetch-binaries -w @gear-solver/desktop` (sur le
  portable Fedora, `dotnet` présent) → « La génération a réussi. 0 Avertissement(s) 0 Erreur(s) » puis « [ok]
  capture-steam plugin 0.4.0 (16 896 bytes) ».
- ✅ **Desktop — `apps/desktop/src/equip-events.ts`.** `ITEM_UPSERTS` + `UPSERT_FIELDS` remplacés par `ITEM_FIELDS`,
  une `Map` chemin → `{ upsert: string[]; simple: string[] }` (un champ porte une entrée ou une liste) ; les quatre
  chemins de G42 y passent avec leurs seuls champs réels (`gemInsert` `Item`, `gemRemove` / `gemChangeOption` `Item` +
  `ItemGem`, `subOptionChange` `ItemData`), comportement identique. `entriesOf` aplatit les champs, `simpleOf` lit uid
  + `Quantity` (entier ≥ 0, sinon inutilisable). Pli : upserts comme avant, puis simples — `Quantity` réécrite, 0 →
  entrée retirée de la `Map` (une pièce portée qui disparaît libère son slot d'elle-même), uid absent → `skipped` ;
  une réponse sans aucune entrée utilisable compte un `skipped`. `applied` compte aussi les entrées retirées. Le rejeu
  complet reste idempotent : chaque entrée pose un état absolu, un retrait rejoué sur un snapshot déjà plié est un
  `skipped` sans effet, un retrait suivi d'un upsert du même uid remet l'entrée. Tests
  (`apps/desktop/test/equip-events.test.ts`, 10 nouveaux, helpers `subs` / `wire` / `byUid` remontés au niveau du
  module) : enchant (pièce remplacée, fodder retiré, pierres décomptées), enchantReset (pièce à +0, ticket décompté
  sans toucher ses autres champs, matériaux rendus), breakLimit (pièce + créée en fin), smelting puis smeltingReset,
  merge (créée + source à 0 retirée), craft (deux créées, matériaux et item additionnel), dissolve (retraits, dont une
  pièce portée), simples inconnus / quantité négative / réponses vides skipped, mélange avec des `item/equip` et un
  `gemInsert` (un déplacement vers le fodder déjà mangé est skipped), idempotence avec retrait puis réapparition.
- ✅ **Renderer : rien à changer.** `snapshotFollower.ts` ré-importe tout sur la mtime de `user_item.json` ; le +N
  vient de `Exp` (`levelFromExp`, `packages/core/src/parse.ts`), réécrit par l'upsert. Vu en passant : la Worklist
  garde `toName` / `toMain` figés à la mise en file (affichage seul, la valeur de main d'une ligne talisman ne suit pas
  l'enchant) ; une pièce en file ou dans un preset mangée en jeu ressort « absente » (`presetRows` la compte dans
  `missingCount`) et le `PresetList` du snapshot garde son uid jusqu'au lobby (le client l'en retire,
  `DeletePresetEquipUID`).
- ✅ **Docs.** `tools/capture-steam/README.md` (table par chemin entiers / simples, chemins exclus, table Output),
  `docs/reference.md` §1.1 + `wiki/Engine-Reference.md`, `wiki/Capture-Pipeline.md` (table Output), `wiki/FAQ.md`,
  `docs/release-notes.md › [Unreleased]`.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` sans erreur (les trois workspaces) ; `npm test` →
  « Tests 166 passed (166) » (core), « Tests 196 passed (196) » (desktop), « Tests 658 passed (658) » (renderer) ;
  `npm run lint` → « ✖ 14 problems (0 errors, 14 warnings) », inchangé.
- ⏳ **Sevih, sur le fixe (après la release)** : Settings › Setup › Update plugin jeu fermé (« plugin 0.4.0 live »),
  puis améliorer une pièce de +0 à +3 → l'Inventaire la montre à +3 dans les 5 s et la pièce fodder disparaît ; un
  smelting → sous-stats et compteur à jour ; dissoudre une pièce → elle disparaît (sinon m'envoyer
  `capture-out/equip-events.ndjson` : le `ItemList` de `item/dissolve` ne liste pas les pièces à 0 et il faudra
  journaliser la requête).

### 💎 Gemmes serties / retirées et sous-stats changées suivies en direct (plugin 0.3.0), ligne gemme de la Worklist appliquée quel que soit l'emplacement (2026-10-22)
- ✅ **Pourquoi.** Test de Sevih sur le fixe (1.13.0) : la gemme d'EE que la Worklist demandait, sertie en jeu, ne
  cochait pas la ligne. Deux causes : le plugin 0.2.0 ne journalisait que `item/equip*`, et `isChangeApplied` exigeait
  la gemme À L'INDEX de la ligne alors que `item/gemInsert` ne porte pas d'emplacement (le jeu remplit le premier libre).
- ✅ **Plugin — `tools/capture-steam/src/Plugin.cs`.** `Journal` gagne `/item/gemInsert`, `/item/gemRemove`,
  `/item/gemChangeOption`, `/item/subOptionChange` (même ligne NDJSON `{ seq, at, path, res }`, même troncature à chaque
  `/user/item`) ; `Plugin.Version` et `<Version>` du `.csproj` en 0.3.0. `npm run capture-steam:build` → « La génération
  a réussi. 0 Avertissement(s) 0 Erreur(s) » ; `npm run fetch-binaries -w @gear-solver/desktop` → « [ok] capture-steam
  plugin 0.3.0 (16 384 bytes) ».
- ✅ **Desktop — `apps/desktop/src/equip-events.ts`.** `movesOf` reste pour `item/equip*` ; nouvelle famille « item
  upsert » (`ITEM_UPSERTS`) : chaque `WSItemData` de la réponse (`Item`, `ItemGem`, `ItemData`, lus dans
  `CWebRES_ItemGemInsert` / `GemRemove` / `GemChangeOption` / `SubOptionChange`) remplace l'entrée de même `ItemUID`
  de `ItemList`, ou s'ajoute à la fin (la gemme recréée par `gemRemove`). Normalisation (`itemOf`) : uids en strings
  (le fil envoie `CharUID` 0 en nombre), `IsLock` en nombre (bool côté client ; le fil l'envoie déjà en nombre dans
  les autres réponses à `WSItemData` capturées, `item_craftConsume` et `aether_reward` d'une archive Syncthing — pas de
  vraie capture `item_gemInsert` sous la main), `SubOptionList` tel quel ; la fusion `{ ...entrée, ...item }` garde les
  champs que la réponse n'a pas (`InvenType`), et un `CharUID` absent garde le porteur du snapshot. Une réponse sans
  item utilisable est `skipped`. Le pli suit l'ordre du journal en mêlant déplacements et upserts (une `Map` par uid),
  `applied` = items réellement changés ou ajoutés (comparaison JSON), donc le rejeu complet reste idempotent. **Non
  modélisé** (dit dans l'en-tête) : la pile de gemmes que consomme `gemInsert` — le client la décrémente d'après sa
  REQUÊTE (`ItemUIDGem`), la réponse ne la porte pas ; le pool de gemmes peut compter une gemme de trop jusqu'au lobby.
  Tests (`apps/desktop/test/equip-events.test.ts`, 7 nouveaux) : insert (sous-stats changées, `CharUID`/`IsLock`/
  `InvenType` gardés, pile intacte), remove (pièce + gemme ajoutée en fin, `IsLock: true` → 1), changeOption (pièce +
  gemme), subOptionChange, mélange avec des `item/equip` dans l'ordre, idempotence (le dernier état d'un uid gagne),
  upsert d'un uid absent + réponse vide et uid hors 2^53 skipped.
- ✅ **Renderer — jugement par compte (décision de Sevih).** La règle du lot (compter les lignes de l'entrée par id)
  cochait trop tôt dans deux cas : un exemplaire déjà serti que la build garde (EE [Atk%, vide] → [Atk%, Atk%] : une
  ligne, cochée dès la mise en Worklist) et deux lignes d'un id dont la première, cochée, est retirée par
  `reconcileWorklist` (la seconde, rejugée seule, tombait à la passe suivante). Chaque ligne gemme porte donc
  `toCount` (`WorklistGemChange`, optionnel), posé par `worklistChangesFor` (`lib/worklist/changes.ts`, que le chemin
  Presets `presetWorklistFor` emprunte aussi) : exemplaires de l'id gardés par la build sur la pièce (emplacements
  qu'aucune ligne ne touche) + rang de la ligne parmi celles de cet id. `isChangeApplied` (`lib/storage/worklist.ts`) :
  pièce sur le héros ET nombre de `toGem.id` dans `gemSlots` ≥ `toCount` ; une ligne stockée sans `toCount` se range
  parmi les lignes de l'entrée (4e paramètre `lines`, passé par `reconcileWorklist`, `remainingChangeCount` et
  `changeState` via `ctx.lines`, que `WorklistScreen.tsx` remplit avec `entry.changes`). `gemIndex` ne sert plus qu'à
  l'affichage. Tests (`apps/renderer/test/worklist.test.ts`, 5 nouveaux) : `toCount` calculé, gemme au bon index / à un
  autre / absente, le cas [Atk%, vide] → [Atk%, Atk%], les deux lignes d'un id à travers deux passes de
  `reconcileWorklist`, le repli sans `toCount` (seule la première des deux lignes appliquée).
- ✅ **Docs.** `tools/capture-steam/README.md` (chemins journalisés, pile non modélisée), `docs/reference.md` §1.1 +
  `wiki/Engine-Reference.md` (et la ligne de `worklist.test.ts`, 30 tests), `wiki/Capture-Pipeline.md`,
  `docs/solver.md` (règle *applied* des lignes gemme), `wiki/Using-the-App.md`, `wiki/FAQ.md`, `docs/release-notes.md ›
  [Unreleased]`.
- ✅ **Vérification.** `npm run typecheck` → `> tsc --noEmit` sans erreur ; `npm test` → « Tests 658 passed (658) » ;
  `npm run lint` → « ✖ 14 problems (0 errors, 14 warnings) », inchangé.
- ⏳ **Sevih, sur le fixe (après la release)** : Settings › Setup › Update plugin jeu fermé (« plugin 0.3.0 live »),
  puis sertir une gemme demandée par la Worklist → la ligne se coche dans les 5 s, la retirer → la ligne revient ;
  reforger une pièce → ses sous-stats changent dans l'Inventaire sans lobby. Et m'envoyer
  `capture-out/equip-events.ndjson` après un sertissage (ou un `_unknown/item_gemInsert.json` d'un plugin 0.2.0) pour
  confirmer sur le fil la forme de `IsLock` et `CharUID` déduite des autres réponses.
- ⏳ Hors périmètre, vu en passant : la pile de gemmes consommée par `gemInsert` pourrait se modéliser si le plugin
  journalisait aussi la requête (`ItemUIDGem`) — à décider.

### 🚫 Builder › Mains : exclure une main stat par slot, à côté des acceptables (2026-10-22)
- ✅ **Pourquoi.** Le popover « Mains » n'était qu'une OR-liste d'acceptables par slot : pour écarter UNE main (ATK
  sur le Talisman, dont les mains sont partagées dans l'équipe et ne se cumulent pas — deux talismans ATK ne servent
  à rien), il fallait cocher toutes les autres, pénible et faux dès qu'une nouvelle pièce arrive.
- ✅ **Modèle — `lib/solver/builderFilters.ts`.** Champ additif `mainExcludes: Record<slot, Record<statKey, boolean>>`
  à côté de `mainPicks` (`INITIAL_FILTERS` à `{}`, passé tel quel par `buildSolveFilters`, optionnel dans le
  `SolveFilters` de `types.ts` : absent = aucune exclusion). Action `toggleMainExclude { slot, stat }` ; exclusivité
  dans les deux sens, `toggleMainPick` efface l'exclusion de la stat et `toggleMainExclude` son acceptation.
  `mergePreset` (reco) ne touche pas aux exclusions, comme demandé : une exclusion l'emporte donc sur une main que le
  reco accepte (le moteur teste l'exclusion d'abord). Sans migration : `cloneFilters` (`storage/heroFilters.ts`, qui
  sert `filtersForHero`, le snapshot de changement de héros et le chargement d'un preset) et `fromSerialized`
  (`storage/filterPresets.ts`, donc aussi un import de sauvegarde, `transfer.ts` ne faisant que fusionner les blobs
  bruts) mettent `{}` quand le champ manque.
- ✅ **Élagage — `storage/dataHash.ts`.** Le lot supposait que `pruneFilters` élaguait déjà `mainPicks` : ce n'était
  pas le cas (sets et effets seulement). `pruneFilters` élague désormais les clés de main des DEUX champs hors du
  vocabulaire du moteur, `MAIN_STAT_KEYS: Record<StatType, true>` (exhaustif vérifié par `tsc` : une stat ajoutée à
  `StatType` sans y figurer casse la compilation, donc jamais de main légitime élaguée). Une clé morte en acceptable
  vidait le slot en silence. Même objet rendu quand rien n'est mort.
- ✅ **Moteur — `allow()` de `lib/solver/engine.ts`.** Une pièce dont l'une des mains d'option (même filtre que
  l'existant : hors `combatOnly`, `source` option) est exclue pour son slot est rejetée avant le test des acceptables ;
  le rejet est compté par slot (`mainExcludedDrops`) et remonte en `poolSizes[slot].mainExcluded` (weapon, accessory,
  talisman ; champ optionnel de `PoolSizes`). Il n'existait pas de raison de pool vide par cause — l'`emptyReason` de
  `BuilderScreen.tsx` disait « Talisman: 0 pieces after filters » pour tout filtre ; il y ajoute
  « (N dropped: main stat excluded) » quand le slot vidé a perdu des pièces par exclusion.
- ✅ **UI — `screens/builder/AccessoryMainStatsPanel.tsx`.** Chaque chip cycle off → allowed → excluded → off
  (off → `toggleMainPick`, sinon `toggleMainExclude`) ; mêmes tons que les chips d'effets d'`IconChips.tsx` (cyan
  acceptée, inchangée ; rose avec pastille ✕ en bas à droite pour l'exclue, le `%` restant en bas à gauche), `title`
  qui dit l'état et le geste. Même mécanique sur les trois slots. Le hint du panneau explique les deux états et cite
  le Talisman ; le compteur du bouton « Mains » (`BuilderToolbar.tsx`) compte acceptées + exclues. Aucun autre
  changement visuel : une chip off ou acceptée rend comme avant.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (phase 2 — la puce « `g.main[0].stat ∉ picks` » décrivait mal le code,
  qui teste toutes les mains d'option, corrigée au passage ; § Main stats ; état vide), `wiki/Using-the-App.md`,
  `docs/release-notes.md › [Unreleased]`, `docs/reference.md` (élagage au changement de `hash`, ligne du nouveau test).
- ✅ **Tests.** `builderFilters.test.ts` (+6 : pose/retire, exclusivité dans les deux sens, autres stats et slots
  intacts, reco qui garde les exclusions, `cloneFilters` qui copie et filtre stocké sans le champ → `{}`) ;
  `mainExcludes.test.ts` (nouveau, 5, vrai contrat via `precomputeContext` : talisman ATK% exclu hors du pool, HP%
  reste, champ absent → pool entier, exclusion + acceptables combinés, exclusion par slot, slot vidé →
  `{ hit: 0, of: 2, mainExcluded: 2 }`) ; `dataHash.test.ts` (+2 : clé inconnue élaguée des picks et des exclusions,
  filtre sans le champ intact ; « rien de mort → même objet » étendu aux mains) ; `filterPresets.test.ts` (+2 : preset
  sans le champ → `{}`, exclusions relues telles quelles). `npm run typecheck` vert (dernière ligne « > tsc --noEmit »,
  sans erreur) ; `npm test` « Tests 166 passed (166) » core, « Tests 179 passed (179) » desktop, « Tests 653 passed
  (653) » renderer ; `npm run lint` « ✖ 14 problems (0 errors, 14 warnings) », inchangé.
- ⏳ Sevih, sur le fixe après la release : Mains › Talisman › ATK en exclu (deux clics) → plus aucun build avec un
  talisman ATK, le compteur du bouton monte ; un preset de filtres sauvegardé puis rechargé garde l'exclusion ; tout
  exclure sur un slot → la bannière nomme « main stat excluded ».

### 🩹 CI Windows : shebang retiré de `fetch-binaries.mjs` (2026-10-22)
- ✅ La CI de la release 1.13.0 (`f1120b0`) était rouge sur `windows-latest` seulement : `test/fetch-binaries.test.ts`
  importe `scripts/fetch-binaries.mjs` (G39) et le runner Windows échouait au chargement, « SyntaxError: Invalid or
  unexpected token » — la ligne `#!/usr/bin/env node` en tête du script, retirée par la transformation sur Linux, pas sur
  Windows. Le script est toujours lancé par `node scripts/fetch-binaries.mjs` (`npm run fetch-binaries`, `release.mjs`
  étape 5) : la ligne est retirée, rien d'autre ne change. `npm test` desktop « Tests 179 passed (179) », lint inchangé.

### 💎 Presets (suite) : gemmes d'EE par associé, « + Worklist » par perso du preset, priorité reprise de la build sauvegardée, groupes dans la sauvegarde (2026-10-22)
- ✅ **Pourquoi.** L'onglet Presets (G40) notait la tenue sur chaque perso avec son EE telle que sertie, ne poussait rien
  vers la Worklist, perdait les scores au relancement (priorité de session seulement) et `gs.presetHeroes` manquait à
  l'export/import. Modèle inchangé : les associés portent la tenue telle quelle, le Talisman (et ses gemmes) est DANS
  le preset, donc partagé ; chaque perso ne règle que les gemmes de SON EE.
- ✅ **Gemmes d'EE — `apps/renderer/src/lib/presets/eeGems.ts` (nouveau, pur).** `bestEeGemsFor(heroUid, presetPieces,
  ctx)` enchaîne le moteur, pièces fixées : `buildGemPool` sur un inventaire restreint à l'EE du perso et aux
  Talismans / EE que personne ne porte, hors pièces du preset — `buildGemPool` seul aurait proposé les gemmes du
  Talisman du preset quand il est libre ou porté par le perso, et celles du Talisman propre du perso (il part quand
  le preset arrive) ; `scoreGemPool` avec la priorité du perso (remplissage par `gemDmgGains` sur la tenue preset +
  EE) ; `allocateGemsCapped(scored, 0, gemSlotsOf(EE), CHC sans les gemmes d'EE)` — l'allocateur à plafond CHC du
  moteur plutôt que `allocateGems` nu, `computeScore` plafonnant CHC à 100. `alignToSockets` garde à sa place une
  gemme déjà sertie (le moins de lignes de Worklist) et laisse sa gemme à un emplacement que le choix laisse vide (le
  jeu ne retire rien seul, la Worklist non plus). Rend `{ ee }` ou `null` : pas de priorité, pas d'EE ni
  d'emplacement, pool vide, choix identique aux gemmes serties, ou score qui ne monte pas (garde-fou : l'ordre
  linéaire du score des gemmes n'est pas celui de `computeScore` composé, d'où la comparaison réelle).
- ✅ **Évaluation — `lib/presets/evaluate.ts`.** `evaluatePresetFor(…, eeGems?)` compose l'EE avec ces gemmes par le
  `gemOverride` du composeur : `eeGemOverride` y remet les subs du Talisman (le composeur saute les subs des DEUX
  pièces à gemmes sous override) et ajoute les gemmes résolues (`resolveStat`, mêmes seaux que le delta
  d'`allocateGems`). `eeOf` factorise l'EE du perso. `HeroBase.prioritySource` (`"session" | "saved"`) ;
  `heroBases` prend un `priorityOf` qui rend `{ priority, source }` ; `presetPriorityOf(sessionPriority,
  savedBuilds)` lit la session (`gs.solver.heroFilters`), puis `reforge.priority` de la build sauvegardée la plus
  récente (même `latestSavedBuild` que `bestKnownFor`), puis `null` — une priorité sans poids passe à la source
  suivante. `heroFilters.ts` et la convention de session du Builder ne bougent pas. Une persistance des filtres par
  héros en localStorage serait un autre lot, si Sevih la préfère.
- ✅ **Worklist — `lib/presets/presetWorklist.ts` (nouveau, pur).** `presetWorklistFor(heroUid, row, eeGems, inventory,
  game)` = `worklistChangesFor(diffBuildVsLoadout(pièces présentes du preset + l'EE du perso, …), { talisman: [], ee
  })` : l'EE, portée, ne fait jamais de ligne de pièce, seulement ses lignes de gemmes ; pièce absente de
  l'inventaire exclue et comptée (`missing`). `WorklistEntry.mode` passe à `WorklistMode = SolveMode | "preset"`
  (`lib/storage/worklist.ts`, `SolveMode` intact pour les builds et le solveur) et la carte de `WorklistScreen.tsx`
  affiche « Preset ». `App.tsx` : `addToWorklist(entry, note?)` (la note termine le toast « Added to / Replaced in
  worklist — <Nom> (n preset pieces not in your inventory, left out) »), passé à l'onglet Presets avec
  `worklistHeroUids`.
- ✅ **Écran — `screens/presets/PresetsScreen.tsx`.** Sur la ligne de la référence et de chaque associé (même règle
  pour la référence) : « EE gems: <noms `worklistGem`> » sous la ligne, Score et perte AVEC ces gemmes, « (<score> as
  socketed) » quand l'arrondi diffère, « priority from saved build » quand la priorité vient de la sauvegarde, bouton
  « + Worklist » (`upsertWorklistEntry` via `App`, grisé quand il n'y a rien à changer, infobulle « Replace … » quand
  le perso a déjà une entrée). Sans priorité : pas de proposition, ligne comme avant. L'écran se recharge après un
  import de sauvegarde (`onBackupImported`), sinon la modification suivante réécrivait les groupes d'avant.
- ✅ **Sauvegarde — `lib/storage/transfer.ts`.** `BackupBundle.presetHeroes` (optionnel : une sauvegarde d'avant
  s'importe sans), lu par `buildBackup`, fusionné par `applyBackup` par numéro de preset — un preset qui a déjà des
  héros ici (référence ou associé) garde les siens, comme les builds ; `ImportResult.presetGroups`, dit par le
  message d'import (`design/settings/BackupPane.tsx`, description de l'export mise à jour). **Élagage :** non branché
  — `knownRefs` (`dataHash.ts`) ne porte que des ids de sets et d'effets, ce store ne contient que des numéros de
  preset et des uids de compte, rien à élaguer.
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (section « Onglet Presets » : gemmes d'EE, + Worklist, priorité ;
  carte des fichiers), `wiki/Using-the-App.md` (Presets, Worklist, Backup), `docs/architecture.md` +
  `wiki/Architecture.md`, `docs/reference.md` + `wiki/Engine-Reference.md` (carte des modules, ligne de test),
  `docs/release-notes.md › [Unreleased]` (puce Presets complétée), `docs/todo.md` (item G41 retiré).
- ✅ **Tests.** `apps/renderer/test/presetsGems.test.ts` (12 tests, table de gemmes réelle de `data/derived/`) :
  `bestEeGemsFor` ne propose jamais les gemmes du Talisman du preset (porté, puis libre), de l'EE d'un autre perso ni
  du Talisman du perso, garde à leur place les gemmes serties qui restent, `null` sans priorité et quand l'EE a déjà
  le meilleur de l'offre, score avec les gemmes proposées > tel que serti, `eeGems` = gemmes serties compose comme
  l'EE ; `alignToSockets` ; `presetWorklistFor` — pièces qui diffèrent puis lignes gemme de l'EE seules (aucune sur
  le Talisman), pièce absente exclue, porteur sans rien à régler → rien, remplacement de l'entrée existante ;
  `presetPriorityOf` — session > build sauvegardée la plus récente > `null` ; sauvegarde — aller-retour avec fusion
  (l'entrée locale gagne, une locale vide est remplacée), sauvegarde sans le champ. `npm run typecheck` : dernière
  ligne `> tsc --noEmit` (renderer, sortie 0) ; `npm test` : `Tests  638 passed (638)` (renderer ; core 166, desktop
  179) ; `npm run lint` : `✖ 14 problems (0 errors, 14 warnings)`, inchangé ; `vite build` du renderer passe
  (`PresetsScreen` 16,7 kB).
- ⏳ **Hors périmètre, repéré.** Le pool de gemmes ne tient pas compte des réservations de la Worklist
  (`worklistClaims`) : une gemme d'un Talisman libre déjà promis à un autre perso par une entrée peut être reproposée.
  Les bornes `max` des filtres du perso (`noFill` du moteur) ne sont pas lues (la priorité seule arrive à l'onglet).
- ⏳ **Sevih, sur le fixe (après la release).** Associer Ame à un preset de DLuna → « EE gems: … » et la perte
  recalculée avec ces gemmes (le score tel que serti entre parenthèses) ; « + Worklist » sur Ame → une entrée
  « Preset » avec les pièces et les gemmes d'EE ; relancer l'app → les scores restent (« priority from saved build »
  pour un perso qui a une build sauvegardée et n'a pas été rouvert dans le Builder).

### 🧩 Onglet Presets (lecture) : presets du jeu, porteurs, perso de référence et associés, score et perte par associé (2026-10-22)
- ✅ **Pourquoi.** Le jeu garde jusqu'à 30 presets d'équipement (7 pièces, l'EE n'en fait jamais partie) que l'app
  parsait déjà (`Inventory.presets`) mais ne montrait qu'en creux (le nom du preset sur une carte Builds dont la tenue
  correspond exactement). Modèle retenu : un preset = la tenue d'UN perso de référence, portée telle quelle par des
  persos associés qui se règlent par les gemmes de leur propre EE ; pas d'objectif multi-persos, on ÉVALUE la tenue
  pour chaque associé. Les groupes se font à la main (le rôle ne dit pas les besoins). Ce lot est la lecture ;
  l'optimisation des gemmes d'EE par associé et les lignes Worklist viennent après (G41, au todo).
- ✅ **Modèle — `apps/renderer/src/lib/presets/presetRows.ts`.** `presetRows(inventory)` : une ligne par preset (ordre
  du `num`), ses pièces hors EE résolues sur l'inventaire dans l'ordre weapon → talisman (`PRESET_SLOTS`), une pièce
  absente gardée et signalée (`missing`, son slot repris de la position sur le fil — Weapon, Accessory, Helmet, Armor,
  Gloves, Boots, EE, Talisman), les porteurs actuels (héros dont l'équipement hors EE est exactement le preset, index
  par signature) et les pièces présentes dans un AUTRE preset (`sharedWith`). `presetSignature` a déménagé ici depuis
  `BuildsScreen.tsx`, qui l'importe ; elle ignore en plus les slots vides (uid `0` sur le fil), sans quoi un preset
  incomplet ne correspondait jamais à personne — le nom de preset des cartes Builds suit la même règle.
- ✅ **Évaluation — `lib/presets/evaluate.ts`.** `heroBases(…)` compose chaque héros une fois sans gear (mêmes entrées
  que Builds et le Builder : `composeCharStats`, `dmgSkillInfo`, `dmgStat`/`dmgSec`/`noCrit`) avec sa priorité du
  Builder (`filtersForHero(gs.solver.heroFilters, uid, INITIAL_FILTERS).priority`, `null` si aucun poids non nul).
  `evaluatePresetFor(heroUid, presetPieces, ctx)` compose les pièces du preset + l'EE actuelle DU HÉROS (gemmes telles
  que serties ; l'EE éventuelle du slot EE du preset est ignorée) par `computeFinalStats`, dans l'ordre de l'inventaire
  (celui de Builds : un preset identique à la tenue donne exactement la même fiche), puis `computeCheapRatings` et
  `computeScore`. `bestKnownFor` = la build sauvegardée la plus récente (`createdAt`), re-notée avec la priorité
  COURANTE (pas le `score` ni la priorité de la sauvegarde), sinon la tenue actuelle ; `presetLoss` = `1 − preset /
  best`, `null` sans score ou si `best ≤ 0`.
- ✅ **Store — `lib/storage/presetHeroes.ts`.** `gs.presetHeroes` (localStorage, un blob, forme de `savedBuilds.ts`) : par
  numéro de preset `{ referenceUid, associatedUids }`. `presetHeroesFor` écarte à la lecture un uid sorti du roster (il
  reste stocké : un héros revenu d'une recapture retrouve sa place) ; un héros promu référence quitte les associés, pas
  de doublon. Le seuil d'avertissement (`DEFAULT_PRESET_LOSS_WARN` = 15) vit dans ce module léger pour ne pas tirer
  le moteur dans le bundle principal.
- ✅ **Écran — `screens/presets/PresetsScreen.tsx`.** Onglet « Presets » entre Builds et Builder (`Tab`/`TABS` et
  `TabCounts` de `design/Shell.tsx`, montage `lazy` sous `ScreenErrorBoundary` dans `App.tsx`). Une carte par preset :
  numéro, nom, ★ (core lit maintenant `Favorites` → `Preset.favorite`, `parse.ts`/`types.ts`), les 7 tuiles
  (`SlotMini` + `GearDetailBody` au survol, main stat et set sous la tuile), les porteurs (portraits), la ligne
  Reference (`HeroSelect` du Builder ; un porteur unique est proposé par défaut, « current wearer ») et la liste
  Associated (ajout par sélecteur, retrait par ✕). Pour chacun : Score, Dmg, DmgS ; pour un associé la perte en %
  « vs saved build » / « vs current gear » ; au-delà du seuil la ligne passe en orange avec « <Nom> loses 23 % vs their
  saved build » ; sans priorité « no priority set for <Nom> — set one in the Builder », pas de score. Pièces absentes
  (liseré rose, badge `missing`) et partagées (liseré ambre, badge `shared`, infobulle « Shared with #n … ») marquées
  sur la tuile et dans un bandeau de la carte ; un preset vide est listé replié. Aucune écriture vers le jeu, pas de
  Worklist. Settings → Solver : une ligne « Preset loss warning » (5–50 %, pas de 5, `gs.solver.presetLossWarn`,
  remise à 15 par « Reset solver settings »).
- ✅ **Docs.** `docs/solver.md` + `wiki/Solver.md` (section « Onglet Presets (lecture) », carte des fichiers),
  `wiki/Using-the-App.md` (six onglets, section Presets, ligne Settings → Solver) et `wiki/Home.md`,
  `docs/architecture.md` + `wiki/Architecture.md` (liste des écrans), `docs/reference.md` + `wiki/Engine-Reference.md`
  (carte des modules, ligne de test), `docs/data-schema.md` + `wiki/Data-Schema.md` (`Favorites` lu),
  `docs/release-notes.md › [Unreleased]` (puce joueur), `docs/todo.md` (item G41).
- ✅ **Tests.** `apps/renderer/test/presets.test.ts` (18 tests, héros factices sans compose) : `presetRows` — porteur
  exact malgré une autre EE dans le slot EE du preset, une pièce de différence → pas porteur, EE jamais dans le
  preset, pièce absente (slot `helmet` repris du fil), pièce partagée flaggée des deux côtés, preset vide ;
  `presetSignature` ; `evaluatePresetFor` — pièces du preset + l'EE du héros (pas celle du preset), −200 ATK d'une arme
  à ATK connu par rapport à sa tenue, `loss` à 0 quand preset = meilleure tenue, `null` sans priorité ; `bestKnownFor`
  — build sauvegardée la plus récente > tenue actuelle, score recalculé avec la priorité courante (≠ le score stocké) ;
  store — aller-retour, uid hors roster ignoré, un rôle par héros, stockage illisible. `npm run typecheck` : dernière
  ligne `> tsc --noEmit` (renderer, sortie 0) ; `npm test` : `Tests  626 passed (626)` (renderer ; core 166, desktop
  179) ; `npm run lint` : `✖ 14 problems (0 errors, 14 warnings)`, inchangé ; `vite build` du renderer passe
  (`PresetsScreen` en chunk à part, 12 kB).
- ⏳ **Limite connue — priorité de session.** La priorité par héros vient de `gs.solver.heroFilters`, en sessionStorage :
  après un relancement, un héros n'a de score qu'une fois revisité dans le Builder, et le héros ouvert dans le Builder
  n'y est écrit qu'au changement de héros. À trancher par Sevih si gênant (repli sur la priorité de la dernière build
  sauvegardée, ou mémoriser les filtres par héros en localStorage) — non fait ici, le lot fixait la source.
- ⏳ **Hors périmètre, repéré.** `gs.presetHeroes` n'est ni dans l'export/import de sauvegarde (`lib/storage/transfer.ts`)
  ni élagué au changement de données (`dataHash.ts`).
- ⏳ **Sevih, sur le fixe (après la release).** L'onglet liste ses presets avec les bons porteurs et le bon ★ (le slot vide
  est supposé valoir `0` sur le fil, aucune capture réelle sur le portable pour le confirmer) ; mettre Ame en associée
  d'un preset de DLuna (avec une priorité réglée dans le Builder pendant la session) → ligne orange avec la perte.

### 📦 Release : la DLL du plugin est recompilée et vérifiée contre `Plugin.Version` à chaque release, `dotnet` sous Linux (2026-10-22)
- ✅ **Pourquoi.** `scripts/release.mjs` (étape 5) ne lançait que `npm run desktop:build` : electron-builder embarquait
  la DLL qui traînait dans `apps/desktop/resources/capture-steam/` (dossier ignoré par git). `fetch-binaries.mjs` savait
  la reconstruire mais appelait `dotnet.exe` en dur et personne ne l'appelait. La 1.12.0, publiée depuis le portable
  (Linux) le 22/10, est ainsi partie avec la DLL du 05/09 (0.1.0, 14 848 octets) ; la prochaine doit porter la 0.2.0 de
  G37 (journal `equip-events.ndjson`), sans quoi l'app suit les déplacements en jeu mais le plugin installé ne
  journalise rien.
- ✅ **`apps/desktop/scripts/fetch-binaries.mjs`.** `dotnet.exe` sous win32, `dotnet` ailleurs (`windowsHide` gardé).
  Après la copie, `assertPluginVersion({ pluginCs, csproj, dllBytes })` (exportée, pure) lit `public const string
  Version = "…"` de `src/Plugin.cs` et `<Version>` du `.csproj`, exige leur égalité ET la présence de la chaîne dans la
  DLL posée, sinon jette avec les trois valeurs (« Plugin.Version=…, .csproj <Version>=…, DLL does not contain … »). La
  DLL réelle porte « 0.2.0 » dans les deux encodages : en UTF-8 dans les attributs d'assembly (qui viennent du seul
  `.csproj`) et en UTF-16LE dans le blob `Constant` de `Plugin.Version` ; la recherche se fait en UTF-16LE, la seule qui
  attrape un `Plugin.cs` en retard. Ligne de sortie : `[ok] capture-steam plugin 0.2.0 (16 384 bytes) -> …`. L'appel de
  `provisionSteamPlugin` / `provisionWindowsIcon` ne tourne plus que si le fichier est lancé comme script (le test
  importe la fonction sans compiler) ; types dans `fetch-binaries.d.mts`, sur le modèle de `before-pack.d.mts`.
- ✅ **`scripts/release.mjs`.** Le pré-contrôle (étape 1) lance `dotnet --version` et s'arrête net sans SDK (« dotnet not
  found on the PATH — the capture plugin can't be rebuilt », avec l'indice SDK 8+ et jeu installé). L'étape 5 lance
  `npm run fetch-binaries -w @gear-solver/desktop` AVANT `desktop:build` : un jeu absent ou une version discordante
  échoue en quelques secondes, avant le build web plus long, et toujours avant toute publication (le `catch` rend le
  bump et les journaux). L'en-tête du script (pipeline, étapes 1 et 5) le dit. `fetch-binaries` régénère aussi
  `build/icon.ico` (ignoré par git, idempotent), sans effet sur le commit de release.
- ✅ **Docs.** `docs/architecture.md` et `wiki/Architecture.md` (DLL recompilée à chaque release, refusée si sa version
  diffère de `Plugin.Version`), `tools/capture-steam/README.md` (paragraphe Packaging : appelé par `npm run release`,
  `dotnet` sous Windows comme sous Linux, monter les deux versions ensemble). `docs/release-notes.md › [Unreleased]` :
  la puce joueur de G38 (Worklist : une entrée par perso, gemmes listées, toast) à côté de celle de G37.
- ✅ **Tests.** `apps/desktop/test/fetch-binaries.test.ts` (4 tests, sans dotnet) : accord des trois → la version ;
  `Plugin.cs` ≠ `.csproj` → erreur avec les trois valeurs ; DLL qui ne porte pas la version (autre version, ou seulement
  sa copie UTF-8) → erreur ; `Plugin.Version` introuvable → erreur. Contrôle sur la vraie DLL : `assertPluginVersion`
  avec 0.1.0 la refuse (« DLL does not contain 0.1.0 »), avec les vrais `Plugin.cs` / `.csproj` rend 0.2.0. `npm run
  fetch-binaries -w @gear-solver/desktop` sur le portable : `[ok] capture-steam plugin 0.2.0 (16 384 bytes) -> …/apps/
  desktop/resources/capture-steam`. `npm run typecheck` : sortie 0 (dernière ligne `tsc --noEmit` du renderer, sans
  erreur) ; `npm test` : `Tests  608 passed (608)` (core ; desktop 21 fichiers, renderer 166 tests, tous verts) ;
  `npm run lint` : `✖ 14 problems (0 errors, 14 warnings)`, inchangé.
- ⏳ **Sevih.** La release 1.13.0 elle-même (elle embarquera la 0.2.0 recompilée) ; le pré-contrôle exige désormais
  `dotnet` dans le PATH sur le poste qui la lance. Hors périmètre, laissé : l'auto-update du plugin dans le jeu.

### 📋 Worklist : une entrée par perso (remplacement), gemmes à sertir listées, échec d'Apply par cause, toast quand l'onglet change seul (2026-10-22)
- ✅ **Pourquoi.** Retours de Sevih après G37 : deux « + Worklist » sur le même perso faisaient deux entrées (l'ancienne
  seulement marquée `superseded` slot par slot) alors qu'un build est une tenue entière ; les gemmes du build
  (`SolveBuild.gemAllocation`) n'apparaissaient pas, seules les pièces (`buildDiff`) ; l'échec d'Apply disait toujours
  « close the game » quelle que soit la cause ; et l'onglet, qui se met à jour seul depuis G37, perdait des lignes sans
  rien dire.
- ✅ **Une entrée par perso.** `upsertWorklistEntry(list, entry)` (`lib/storage/worklist.ts`, pur) : la nouvelle entrée
  en tête, celle du même `heroUid` retirée (coches comprises), les autres dans leur ordre ; `onAddToWorklist` d'`App.tsx`
  passe par elle. `loadWorklist` garde la première entrée par perso d'une liste stockée avant le lot (la liste est
  newest-first, comme l'aurait fait l'upsert), pour que le cas « deux entrées d'un perso » n'existe vraiment plus.
  `superseded` retiré de `planWorklist` (le calcul `slotOwner` par `createdAt` et le champ du plan), de `ChangeState` /
  `changeState` et de l'écran (ligne « Superseded by a newer build », prop `supersededSlots`). Le Builder reçoit
  `worklistHeroUids` (le `Set` des `heroUid` présents, mémoïsé dans App) : le bouton dit « Replace in worklist » (et son
  infobulle « one entry per hero ») quand le perso a déjà une entrée, et sa confirmation devient « Replaced ✓ »
  (`worklistAdded` passe de booléen à `"added" | "replaced" | null`).
- ✅ **Gemmes.** `WorklistChange` = `WorklistPieceChange | WorklistGemChange`, discriminées par `kind?: "gem"` (absent =
  pièce, donc les entrées déjà stockées se lisent telles quelles) ; la ligne gemme porte `slot` = slot moteur de la
  pièce porteuse (`ooparts` / `exclusive`, comme la ligne pièce, plutôt que les clés `talisman` / `ee` de
  `gemAllocation`), `gemIndex`, `toUid` / `toName` de la pièce du build, `toGem` / `fromGem` (`WorklistGem { id, name,
  stat }`, nom « Lv 3 Attack% » et stat résolus par `resolveOption` sur `game.gems`, comme `toUiPiece`). L'émission
  sort du Builder dans `lib/worklist/changes.ts` (`worklistChangesFor(diff, gemAllocation, game)`, pur) : les pièces
  comme avant, puis une ligne par emplacement où `gemAllocation[k][i]` ≠ `piece.gemSlots?.[i] ?? 0`, les 0 du build
  ignorés. `upg` reste le nombre de pièces ; le bouton « + Worklist » s'active dès qu'il y a une ligne (un build qui ne
  change qu'une gemme, `upg` 0, s'ajoute). « Appliqué » = pièce porteuse sur le perso ET `gemSlots[gemIndex] ===
  toGem.id` (`isChangeApplied`, partagé par `reconcileWorklist`, `remainingChangeCount` donc le badge, et
  `changeState`, qui reçoit `gemSlots`) ; `worklistClaims` et `planWorklist` ignorent les lignes gemme (rien à réserver,
  rien à appliquer). Rendu (`GemLine` de `WorklistScreen.tsx`) : sous la ligne de sa pièce quand l'entrée la déplace
  (`orderLines`), seule sinon avec « Talisman · gem n » et « on <pièce> » ; icône `TI_GEM_<type>_<level>` comme les
  panneaux de gemmes, nom, stat, « was <ancienne> » / « was empty », statut « socket in-game » et l'infobulle de la ligne
  « Socket in-game — Apply locally / Apply all don't socket gems. ». Apply locally ne prend que les pièces et se grise
  quand il ne reste que des gemmes. Les coches passent par `changeKey` (`slot` ou `slot:gemN`), un slot portant
  désormais plusieurs lignes.
- ✅ **Échec par cause.** `equipAssignments` rend un `EquipOutcome` comme `equipPieces` ; le tableau `FAILURE`
  d'`EquipBuildButton.tsx` sort dans `equip.ts` (`EQUIP_FAILURE`), lu par le popup du Builder, Apply all et Apply
  locally.
- ✅ **Toasts.** `design/Toast.tsx` : `createToastStore` (petit store externe, une minuterie par toast, 4 s,
  `dismiss`, `dispose`), `useToasts` (`useSyncExternalStore`, `notify` stable), `ToastStack` (pile fixe en bas à droite,
  au-dessus du pied fixe du Builder, clic = fermer) ; aucune dépendance, monté une fois dans `App.tsx`. Déclencheurs :
  l'effet d'auto-élagage compte désormais ce que `reconcileWorklist` retire (`applied: { heroUid, heroName, applied }[]`)
  et `appliedNotice` en fait UN toast par import (« Worklist: 3 changes applied — Ame, Rin ») ; il est calculé hors de
  l'updater (StrictMode le joue deux fois) depuis `worklistRef`, l'updater ne refaisant le calcul que si la liste a
  bougé entre-temps. Pas de toast après l'Apply de l'onglet lui-même (`quietReconcile`, posé par `onAfterApply`) ni
  pour une coche ; « Added to worklist — <perso> » / « Replaced in worklist — <perso> » au « + Worklist ». « Equip
  build » du Builder garde le toast quand il vide des lignes : l'onglet Worklist n'est pas à l'écran.
- ✅ **Docs.** `docs/solver.md` (paragraphe « + Worklist »), `wiki/Using-the-App.md` (« + Worklist » et section
  Worklist : une entrée par perso, gemmes, toast, échec par cause, plus de *superseded*), lignes de test de
  `docs/reference.md` / `wiki/Engine-Reference.md` (`worklistPlan` sans `superseded`, nouvelle ligne `worklist.test.ts`).
  `docs/todo.md` n'a pas d'item que ce lot clôt : inchangé.
- ✅ **Tests.** `apps/renderer/test/worklist.test.ts` (25, nouveau) : `upsertWorklistEntry` remplace par `heroUid`,
  garde l'ordre des autres et lâche les coches ; entrée stockée sans `kind` lue, comptée et planifiée comme une pièce ;
  liste stockée à deux entrées d'un perso → la première ; `worklistChangesFor` : build où seule une gemme change (`upg`
  0, une ligne), `fromGem`, 0 du build ignorés, pièces puis gemmes, rien → rien ; ligne gemme appliquée (pièce sur le
  perso + bonne gemme), pas appliquée (autre gemme ; bonne gemme mais pièce ailleurs), `remainingChangeCount` les
  compte, `worklistClaims` et `planWorklist` les ignorent, `reconcileWorklist` lâche la pièce puis la gemme et
  `appliedNotice` ; issue `ok` / `game-open` (409) / `failed` (500) / `no-snapshot` (404) pour `equipAssignments` et
  `equipPieces`, un texte distinct par cause ; toasts : apparition puis disparition à 4 s (timers factices), `dismiss` /
  `dispose` sans minuterie restante, rendu de la pile (`renderToStaticMarkup`) et rien quand elle est vide.
  `worklistPlan.test.ts` : le bloc « newest build wins » devient « plus de `superseded` » (et `equipAssignments` rend
  `"ok"`). Le message par cause de l'écran est vérifié par `EQUIP_FAILURE` et les issues, pas par un rendu de l'écran
  (pas de DOM dans les tests du renderer). `npm run typecheck` → `> tsc --noEmit` (dernière ligne, renderer), sortie
  0 ; `npm test` → core « Tests 166 passed (166) », desktop « Tests 175 passed (175) », renderer « Tests 608 passed
  (608) » ; `npm run lint` → « ✖ 14 problems (0 errors, 14 warnings) » : un de moins que les 15 attendus, le
  `react-hooks/set-state-in-effect` de l'effet d'auto-élagage d'`App.tsx` (son `setWorklist` vient maintenant après un
  retour anticipé), aucun `eslint-disable` ajouté.
- ⏳ **Sevih, sur le fixe** : solve d'un perso déjà en Worklist → le bouton dit « Replace in worklist », un clic →
  « Replaced ✓ », toast « Replaced in worklist — <perso> », une seule entrée dans l'onglet ; un build qui ne change
  qu'une gemme du Talisman / de l'EE → « + Worklist » actif, une ligne gemme (icône, stat, « was … ») ; jeu ouvert,
  déplacer en jeu une pièce de l'entrée → dans les 5 s la ligne part et un toast « Worklist: 1 change applied — <perso> »
  s'affiche en bas à droite ; sertir la gemme en jeu → la ligne gemme part au retour au lobby (le journal G37 ne suit que
  les déplacements de pièces). Apply locally jeu ouvert → le message « The game is open… » sur la carte.
- ⏳ **Hors périmètre, repéré** : `docs/release-notes.md › [Unreleased]` n'a pas de puce pour ce lot (à écrire avec la
  release) ; les totaux de tests de `docs/reference.md` / `wiki/Engine-Reference.md` (« Total : 300 tests ») étaient
  déjà faux avant ce lot.

### 🔄 Le snapshot suit les déplacements de pièces faits en jeu (journal `item/equip` du plugin 0.2.0, plié par le desktop), sans repasser par le lobby (2026-10-22)
- ✅ **Pourquoi.** Le jeu n'envoie `/user/item` qu'au lobby : une pièce déplacée dans l'écran du héros n'atteignait le
  snapshot qu'au retour au lobby, et l'Equip local était refusé (409) tant que le jeu tournait. Or chaque déplacement
  répond `/item/equip` (`CWebRES_ItemEquip` : `CharUID`, `UnEquipCharUID`, `ToEquipUID`, `ToInvenUID`) ou
  `/item/equipAll` (`CWebRES_ItemEquipAll` : `CharUID`, `ToEquipList`, `ToInvenList`, `UnEquipList` de
  `{ CharUID, ItemUID }`), que le hook `Log2InternalWeb` voyait déjà mais rangeait dans `_unknown/`.
- ✅ **Plugin** (`tools/capture-steam/src/Plugin.cs`, `Version` et `<Version>` du `.csproj` 0.1.0 → 0.2.0). Table
  `Journal` (`/item/equip`, `/item/equipAll`) à côté de `Want`, testée avant elle dans `Capture` (donc `KeepUnknown` ne
  s'applique plus à ces deux chemins) : `AppendJournal`, sur le thread d'écriture unique, ajoute à
  `equip-events.ndjson` une ligne `{"seq":n,"at":ISO UTC,"path":…,"res":<réponse telle quelle>}` (`seq` monotone
  depuis le démarrage du jeu ; la réponse n'est re-sérialisée via `JToken` que si elle contenait un retour à la ligne),
  puis heartbeat et log comme une capture. `WriteKnown("user_item")` tronque le journal AVANT d'écrire le snapshot
  (`TruncateJournal`), y compris par le fallback de forme ; ce fallback n'a pas de chemin, il ne journalise donc pas
  (sans hook primaire, les déplacements attendent toujours le lobby — dit dans le README). `npm run
  capture-steam:build` : « La génération a réussi. 0 Avertissement(s) 0 Erreur(s) », `dist/GearSolverCapture.dll` =
  16 384 octets (la chaîne `0.2.0` et `equip-events.ndjson` y sont).
- ✅ **Desktop** (`apps/desktop/src/equip-events.ts`, nouveau). `foldEquipEvents(raw, events) → { next, applied,
  skipped }`, pur : par uid seulement (`item/equip` : `ToInvenUID` ≠ 0 → `"0"`, puis `ToEquipUID` ≠ 0 →
  `String(CharUID)`, le vol à un autre perso est couvert puisque la pièce volée EST `ToEquipUID` ; `item/equipAll` :
  `UnEquipList[].ItemUID` puis `ToInvenList[]` → `"0"`, puis `ToEquipList[]` → `CharUID`, l'ordre de
  `CItemInventory.UpdateEquipItems`) ; `applied` = pièces dont le propriétaire a réellement changé, `skipped` = uid
  absent du snapshot (pièce obtenue après lui, jamais inventée) ou illisible, jamais une erreur ; autres clés
  copiées, entrée intacte. **Uids** : vérifiés sur la vraie capture (`user_item` du 07/09, 1 279 entrées, uids en
  strings, max 6 134 942 991 ≪ 2^53 ; les vraies réponses `item_equip`/`item_equipAll` de `_unknown/` portent aussi
  des strings, ex. `"ToEquipUID":"6124885095"`) : le JSON du jeu est déjà en texte, `JSON.parse` ne perd rien ; un
  nombre n'est accepté que s'il est un entier sûr (sinon `skipped`), et le snapshot fait un aller-retour
  `JSON.parse`/`stringify` octet pour octet. `parseEquipJournal` ne lit que les lignes complètes (le plugin peut être
  en plein append) et écarte les lignes illisibles. `createEquipJournalFollower(captureOut)` : `sync()` branché en tête
  de `captureStatus` dans `createApiHandler` (le tic de 5 s du renderer, prod comme middleware Vite), erreurs en
  `dwarn` ; `dlog("capture", …)` donne la plage de `seq`, le compte plié et le compte sauté.
- ✅ **Règle de troncature — écart assumé avec la lettre du lot.** « premier `seq` du fichier ≤ dernier appliqué →
  repartir de zéro » est vrai à CHAQUE tic dans une session normale (fichier `1..n`, dernier appliqué `k ≥ 1`), et une
  troncature au lobby continue la numérotation (`n+1…`) sans jamais repasser sous `k` ; à l'inverse un redémarrage du
  jeu repart à `seq` 1 et serait ignoré. Ce qui rend le problème simple : chaque événement pose des propriétaires
  ABSOLUS, donc rejouer TOUT le journal sur un snapshot qui en contient déjà une partie donne le même état (testé).
  Le suiveur note donc dans `.equip-events.applied` (et en mémoire) `{ first, last, mtime }` — premier et dernier `seq`
  du journal plié et mtime du `user_item.json` qu'il a laissé — et rejoue tout le journal dès que l'un des trois
  change : nouvelle ligne, journal tronqué ou nouvelle session (premier `seq` différent), snapshot remplacé dessous
  (un `/user/item`, même si le tic a raté le journal vide). Journal vide → repère remis à zéro, rien d'écrit. Le
  journal est lu AVANT le snapshot (le plugin tronque avant de réécrire). `writeAtomic` seulement si `applied > 0`,
  donc un second GET sans nouvel événement n'écrit rien. Le `POST /api/captured/user-item` (jeu fermé) appelle
  `noteSnapshotWritten()` après écriture, pour que l'édition locale ne soit pas recouverte par un rejeu du vieux
  journal.
- ✅ **409 et popup.** Le refus du POST quand le plugin est live dit maintenant « The game is open: the app now
  follows in-game moves by itself; close it to apply a local-only edit » (le 409 du wipe garde le sien).
  `apps/renderer/src/equip.ts` : `EquipOutcome = "ok" | "no-snapshot" | "game-open" | "failed"`, `writeUserItem`
  distingue le 409, `equipPieces` rend la raison ; `equipAssignments` reste booléen (`=== "ok"`). `BuilderScreen.tsx`
  relaie l'issue, `EquipBuildButton.tsx` affiche un texte par raison (`FAILURE` : le 409 reprend le message serveur,
  `no-snapshot` = « Couldn't read the captured snapshot. Capture again (reach the lobby) or re-import it, then retry. »).
  `WorklistScreen.tsx` : seulement `=== "ok"` sur l'appel à `equipPieces`.
- ✅ **Worklist vérifiée, non touchée.** « applied » se dérive bien de l'inventaire courant (`changeState` →
  `equippedOnHero`, cf. en-tête de `lib/storage/worklist.ts` : `done` n'est que la coche manuelle cosmétique) : la
  mtime de `user_item.json` bouge, `snapshotFollower` réimporte, la ligne passe « applied » d'elle-même.
- ✅ **Docs.** `tools/capture-steam/README.md` (paragraphe journal sous les hooks, deux lignes `equip-events.ndjson` /
  `.equip-events.applied` dans Output, `KeepUnknown` hors chemins journalisés), `docs/reference.md` §1.1 + §1.7 et
  leur miroir `wiki/Engine-Reference.md`, `wiki/Capture-Pipeline.md` (table Output), `wiki/FAQ.md` (« only edit the
  local snapshot » : jeu fermé ; jeu ouvert, l'app suit seule), `docs/release-notes.md › [Unreleased]` (puce joueur ;
  le chemin réel est Settings › Setup › **Update plugin**, il n'y a pas d'onglet « Steam »), `docs/todo.md` (item
  Equip / Unequip).
- ✅ **Tests.** `apps/desktop/test/equip-events.test.ts` (15) : pose simple, échange, retrait, vol (`UnEquipCharUID`),
  `equipAll` aux trois listes, uid inconnu → `skipped`, id numérique sûr/non sûr, idempotence, clés gardées et entrée
  intacte, lignes déchirées/illisibles ; suiveur : plie une fois puis reste inerte, survit à un redémarrage de l'app,
  troncature → repart de zéro, nouvelle session à `seq` 1, pas de rejeu sur l'écriture de l'app.
  `api-handler.test.ts` : un `GET /api/capture/status` avec un journal réécrit `user_item.json` (mtime rendue = mtime
  du fichier, contenu plié), un second GET ne bouge rien ; `server-writeback.test.ts` : le 409 porte le nouveau
  message. `npm run typecheck` → `> tsc --noEmit` (dernière ligne, renderer), sortie 0 ; `npm test` → core « Tests
  166 passed (166) », desktop « Tests 175 passed (175) », renderer « Tests 586 passed (586) » ; `npm run lint` →
  « ✖ 15 problems (0 errors, 15 warnings) », inchangé.
- ✅ **Installeur sans publication.** `npm run build` (core + renderer), plus `npm run build -w @gear-solver/desktop`
  (le `build` racine ne compile pas le desktop) et la DLL 0.2.0 recopiée à la main dans
  `apps/desktop/resources/capture-steam/` (ce que fait `fetch-binaries.mjs`, qui appelle `dotnet.exe` et ne tourne pas
  sous Linux ; la DLL qui y dormait datait du 05/09, 14 848 octets). `npm run dist -w @gear-solver/desktop` seul
  viserait Linux : lancé avec `-- --win --publish never '-c.artifactName=${productName} Setup ${version}-g37.${ext}'`
  pour ne pas écraser l'exe 1.12.0 publié → `apps/desktop/release/Outerpedia Gear Solver Setup 1.12.0-g37.exe`,
  105 698 097 octets (`win-unpacked` contient la DLL de 16 384 octets et `dist/equip-events.js`) ; `latest.yml` et
  `builder-debug.yml` remis comme après la release 1.12.0. Non copié ailleurs.
- ⏳ **Sevih, sur le fixe** : installer `Outerpedia Gear Solver Setup 1.12.0-g37.exe` par-dessus la 1.12.0 ; jeu
  fermé, Settings › Setup › **Update plugin** (le statut doit lire « plugin 0.2.0 live » une fois le jeu lancé) ;
  lancer le jeu, atteindre le lobby, déplacer une pièce : dans les 5 s l'app la montre sur le nouveau perso et la
  ligne Worklist correspondante passe « applied » ; `equip-events.ndjson` grandit à chaque déplacement et se vide au
  retour au lobby. À essayer aussi : un « équiper tout » (`equipAll`) et un vol de pièce à un autre perso.
- ⏳ **Hors périmètre, repéré** : le message d'échec de la Worklist (« Apply failed — close the game while the Steam
  plugin is live, then retry. ») ne dit pas encore que le jeu ouvert suffit ; `fetch-binaries.mjs` n'a pas de chemin
  Linux (`dotnet.exe` en dur) ; la release suivante devra passer le plugin dans le même mouvement (sinon l'app suit
  mais le plugin 0.1.0 installé ne journalise rien).

### ⚔️ Colonnes par tour (DmgS / McdS) sur la rotation par cooldowns du contrat, le meilleur hit reste pour Dmg / Mcd (2026-10-22)
- ✅ **Pourquoi.** `dmgs`/`mcds` = dégât × SPD, « par tour », multipliaient le hit du MEILLEUR skill comme si le perso
  le relançait à chaque tour ; les tables synchronisées au commit `60963bb` (hash `1f7fe7bd57b6`, format 2) portent
  sur les 129 persos le champ additif `rotation: { factorPerTurn (‰), cycle, uses: { S1, S2, S3 }, approx? }` à côté
  de `bestSkill` : la moyenne par tour du facteur joué quand le perso lance à chaque tour le skill prêt le plus fort
  (S3 > S2 > S1, cooldowns `Cool`/`StartCool` du jeu, sans burst, AP ni DoT ; 4 persos `approx`).
- ✅ **Quoi.** `CharacterDef.rotation?` typé dans `packages/core/src/gamedata.ts` (docblock : origine, sens, optionnel
  → repli sur `bestSkill`, jamais une erreur ; celui de `bestSkill` dit maintenant qu'il ne fait plus que `dmg`/`mcd`).
  `apps/renderer/src/lib/dmgSkill.ts` : `dmgSkillFactor(best)` inchangé (per-hit) ; nouvelle
  `turnSkillFactor(rotation, best)` = `factorPerTurn / 1000`, repli `dmgSkillFactor(best)` sans rotation (ou
  `factorPerTurn <= 0`) ; `dmgSkillInfo(best, rotation?)` gagne `turn: { factor, label, missing, approx }`, label
  « S3 ×1, S2 ×2, S1 ×1 over 4 turns » (skills à 0 lancer omis), `missing` = repli sur le meilleur skill (label et
  `approx` du meilleur skill alors). `ratings.ts` : `computeCheapRatings(…, skillFactor, turnFactor = skillFactor)`,
  `turnFactor` appliqué au même endroit que `skillFactor` (après base × taux crit/dmgUp × PEN) sur `dmgs`/`mcds`,
  `skillFactor` reste sur `dmg`/`mcd`, `dmgh` intouché. `engine.ts` : `SolveContext.turnFactor`
  (`turnSkillFactor(meta.rotation, meta.bestSkill)`), passé aux deux appels de `computeCheapRatings` (chunk et
  `finalizeBuilds`) ; les workers reçoivent le contexte tel quel, aucun autre appelant dans `apps/renderer/src`.
  `BuilderScreen.tsx` passe `meta.rotation` à `dmgSkillInfo`.
- ✅ **UI.** Seules les infobulles changent : `statColumns.ts`, DmgS/McdS (formule `… × turnFactor × SPD`, desc
  « average skill factor per turn (S3/S2/S1 rotation by cooldowns) ») et `ratingTitle` qui ajoute « × average factor
  per turn (S3/S2/S1 rotation by cooldowns): S3 ×1, S2 ×2, S1 ×1 over 4 turns ×1.74 » plus « approx » quand
  `rotation.approx`, ou « ⚠ No rotation in this data snapshot — best skill used instead » sur un vieux cache ;
  Dmg/Mcd gardent « Best skill: … ». Le badge d'en-tête (le skill gagnant, `ResultsTable.tsx`) est inchangé, y compris
  sur DmgS.
- ✅ **Classement mono-perso inchangé** : les deux facteurs sont des constantes par perso, l'ordre des builds d'un
  solve ne bouge pas (test dédié) ; seuls les nombres DmgS/McdS affichés et la comparaison entre persos changent.
- ✅ **Vraie donnée.** Tamamo-no-Mae (`2000080`) : `turnSkillFactor` = 1,735 (S1 ×1, S2 ×2, S3 ×1 sur 4 tours) <
  `dmgSkillFactor` = 2,004 (S2) ; sa variante Kitsune of Eternity (`2000086`) : 1,843 < 2,490 (S3).
- ✅ **Tests legacy réparés** (`packages/core/test/compose-stats.test.ts`, describe « Core Fusion — fallback on a cache
  without corePassiveByFusion (legacy corePassive) ») : rouges depuis `60963bb` (ils retiraient `corePassiveByFusion`
  de la vraie donnée et attendaient un `corePassive` que le format 2 ne porte plus). Le cache legacy se construit
  désormais à la main depuis le bloc `corePassiveByFusion["5"]` du perso, sans `spdPct`, avec la vitesse cuite en plat
  de l'ancien encodage (Snow `spd` 6, Notia 0 — son `effRate` 50 donne EFF 255 à tout palier) ; valeurs épinglées
  inchangées (Snow 139 / 142 / 145 / 148 / 155 / 163, Notia EFF 255 à la fusion 1). Commentaire : la donnée n'a plus
  `corePassive` depuis le format 2 (22/10/2026), ces tests ne couvrent que le repli des vieux caches. Compositeur et
  donnée intouchés.
- ✅ **Tests.** `apps/renderer/test/dmgSkill.test.ts` : facteur par tour avec rotation, repli sans (`undefined`,
  `null`, `factorPerTurn` 0, ni l'un ni l'autre → 1), `approx`, label, infobulles DmgS/McdS vs Dmg/Mcd, vraie donnée
  (toutes les entrées ont une rotation, Tamamo 1,735 < 2,004). `apps/renderer/test/solver.test.ts` (describe
  `computeCheapRatings`, pas de `ratings.test.ts` dans le dépôt) : `dmgs`/`mcds` suivent `turnFactor`, `dmg`/`mcd`
  `skillFactor`, `turnFactor` par défaut = `skillFactor`, ordre de 4 builds identique pour toute paire de facteurs
  positifs. Les littéraux `SolveContext` de `dominance`, `sheetMinors`, `solveChunk` et `solveChunkCritCap` gagnent
  `turnFactor: 1`. `npm run typecheck` : sortie 0 (dernière ligne `tsc --noEmit`) ; `npm test` : core
  `Tests 166 passed (166)`, desktop `Tests 159 passed (159)`, renderer `Tests 586 passed (586)` ; `npm run lint` :
  `✖ 15 problems (0 errors, 15 warnings)`, inchangé.
- ✅ **Docs.** `docs/data-schema.md` + `wiki/Data-Schema.md` (paragraphe « Facteurs de skill » : `bestSkill` et
  `rotation`), `docs/reference.md` + `wiki/Engine-Reference.md` §2.3 (`turnFactor` dans le bloc de formules, lignes
  `dmgs`/`mcds` du tableau, paragraphe « Rotation par cooldowns », le « TODO » retiré), `docs/solver.md` +
  `wiki/Solver.md` (étape 3), `docs/release-notes.md › [Unreleased]` (puce joueur), `docs/todo.md` (item « DPS de
  rotation pondéré par les cooldowns » retiré).
- ⏳ **Laissé.** Bursts, AP et DoT dans la rotation (l'item « DoT dans le meilleur hit » reste au todo) ; le badge
  d'en-tête de DmgS montre toujours le skill gagnant (changement visuel non demandé) ; la release.

### 🧪 Contrat solver, M3 — le passif d'EE de Fatal (`ee-passives["2000078"]`) lu par un test, garde-fou de contrat (2026-10-21)
- ✅ **Pourquoi.** `packages/core/src/parse.ts` (l.282-300) lit `game.eePassives?.[String(item.ItemID)]` pour un item
  `exclusive`, saute une entrée tant que `enhanceLevel < levelThreshold` (`levelThreshold <= 1` = toujours active) et
  pousse un main `fromBuff: true`, `source: "eePassive"` par `resolveOption(ep, 1)`. Cette lecture n'est juste que si
  la clé du contrat est bien l'id d'item de l'EE : c'est le cas, les EE portent l'id de leur perso (`2000078` est à la
  fois Fatal dans `characters.json` et son EE « Eclipse » dans `equipment.json`, `2000072` Edelweiss, `2000008` Rhona).
  Rien ne gardait le contrat lui-même : un id de perso divergent de l'id d'EE côté outerpedia aurait éteint le passif
  sans bruit.
- ✅ **Quoi.** `packages/core/test/ee-passive.test.ts` (nouveau, 4 tests), sur le modèle de `unique-passive.test.ts`
  (`readFileSync` de `data/derived/`, `options`, `equipment`, `enhance` et `eePassives` réels, helper `item(ItemID,
  level)` qui fixe `Exp` au bas du niveau voulu sur la courbe de l'item, `enhance.expCurves["slot|grade|star"]`, et
  vérifie que `parseGearPiece` relit bien ce niveau) : (1) Eclipse de Fatal à +0 → aucun main `eePassive` ;
  (2) à +10 → `{ stat: "critDmg", value: 30, percent: true, fromBuff: true, source: "eePassive" }` (contrat
  `[{ levelThreshold: 10, st: "ST_CRITICAL_DMG_RATE", ap: "OAT_ADD", v: 300 }]`, `ST_CRITICAL_DMG_RATE` en `OAT_ADD`
  est un % : 300 ÷ 10 = 30) ; (3) entrée toujours active : l'EE d'Edelweiss `2000072`,
  `[{ levelThreshold: 1, st: "ST_HP", ap: "OAT_RATE", v: 350 }]` → `hpPct` 35 % `fromBuff` à +0 comme à +10 ;
  (4) garde-fou : chacune des 35 clés de `ee-passives.json` est un item `slot: "exclusive"` d'`equipment.json`, et
  chaque entrée porte `st`/`ap` en chaînes, `v`/`levelThreshold` numériques — passe sur la donnée du jour (seuils
  présents : 1 et 10), aucune clé à remonter à outerpedia. Aucun code de l'app touché.
- ✅ **Recouvrement.** `parse.test.ts` avait déjà un bloc « EE level-gated passive — Fatal's Eclipse » sur la vraie
  donnée (contrat égal, +9 sans main, +10 CHD 30 % par `parseInventory`) : laissé tel quel, hors périmètre ; le nouveau
  fichier ajoute le +0, l'entrée `levelThreshold: 1` et le garde-fou de contrat. `docs/reference.md` : une ligne
  `ee-passive.test.ts` au tableau des tests (§ 3.3) ; le total du paragraphe « Run » y était déjà en retard, non
  repris. `docs/todo.md` non touché : `M3` n'y figure que dans la note « Dernier passage » (déjà sorti le 19/10),
  aucun item `ee-passives`.
- ✅ **Vérifié.** `npm run typecheck` : `tsc --noEmit` sans erreur sur les trois workspaces (renderer en dernier).
  `npm test` : core `Tests  166 passed (166)` (11 fichiers), desktop `Tests  159 passed (159)`, renderer
  `Tests  579 passed (579)` (dernière ligne).
- ⏳ Rien pour Sevih côté app (pas de note de release, rien pour le joueur). Le point (a) de « Contrat solver — ce qui
  reste » est retiré du `docs/TODO.md` d'outerpedia.

### 🔄 CI — `data-sync.yml` : synchro quotidienne des tables depuis outerpedia en PR, typecheck et tests avant ouverture (2026-10-20)
- ✅ **Pourquoi.** `npm run data:sync` était un geste manuel après chaque patch : tant qu'il n'était pas joué,
  `data/derived/` et `apps/desktop/src/game-client.json` (ce qui part dans l'installeur) restaient en retard sur
  outerpedia (le 20/10, un `chore(data)` à la main avant la release 1.11.1). L'app en mode REPO suivait déjà
  seule (`data-sync.ts`) : rien n'y change, ni dans `data/sync.mjs` ni dans `scripts/release.mjs` (qui garde sa
  propre synchro à l'étape 3).
- ✅ **Quoi.** `.github/workflows/data-sync.yml` (nouveau) : `schedule` `cron: '0 9 * * *'` (09:00 UTC, les patchs
  tombent le mardi matin UTC) + `workflow_dispatch` ; `permissions: contents: write, pull-requests: write` ;
  `concurrency: data-sync` sans annulation (un run manuel attend le quotidien). Un job `ubuntu-latest`,
  `ELECTRON_SKIP_BINARY_DOWNLOAD: "1"`, `shell: bash` explicite (donc `-eo pipefail` : un `sync.mjs` en échec fait
  échouer son `| tee`). Étapes : checkout de gear-solver et checkout de `Sevih/outerpedia` (public, aucun secret,
  `persist-credentials: false`) dans `path: outerpedia`, `fetch-depth: 1`, `sparse-checkout` limité à
  `/data/generated/solver/` et `/data/curated/game-client.json` avec `sparse-checkout-cone-mode: false` (le mode
  cône ne prend que des dossiers, vérifié dans l'`action.yml` de `actions/checkout` v4.4.0) ; setup-node 22 ;
  `npm ci` ; `OUTERPEDIA_PATH="$GITHUB_WORKSPACE/outerpedia" node data/sync.mjs | tee` ; si
  `git diff --quiet -- data/derived apps/desktop/src/game-client.json` → « up to date » au résumé, succès ; sinon
  branche `data-sync/<resVersion>-<7 premiers caractères du hash>` lue dans `data/derived/version.json` ;
  `npm run typecheck` puis `npm test` (ce dernier avec `OUTERPEDIA_PATH`, si bien que `game-client.test.ts` et
  `contractShape.test.ts`, sautés par `ci.yml` faute de checkout, tournent aussi) — un échec laisse le run rouge et
  n'ouvre rien ; enfin commit `chore(data): tables <resVersion> (<hash>) from outerpedia <sha court>` par
  `github-actions[bot]`, `git add data/derived apps/desktop/src/game-client.json` seuls, push de la branche,
  `gh pr create` (`GH_TOKEN: ${{ github.token }}`) titré `chore(data): tables <resVersion> from outerpedia`, corps =
  sortie de `sync.mjs` + `git diff --stat` + la ligne `client` avant/après de `game-client.json` quand elle
  change. Les `${{ … }}` passent par des `env:`, jamais dans le texte des scripts. Mêmes SHA que `ci.yml`
  (`grep -n "uses:" .github/workflows/*.yml` : checkout `11d5960a…` partout, setup-node `49933ea5…`), forme
  `@<sha> # v4.4.0` que suit `dependabot.yml`.
- ✅ **PR déjà ouverte : le choix le plus simple à lire.** (1) Mêmes tables qu'une branche `data-sync/…` déjà
  poussée (`git ls-remote --exit-code --heads origin <branche>`, PR encore ouverte ou fermée à la main) : résumé
  « already proposed », succès, ni typecheck ni PR — pas de nouvelle PR identique chaque matin. (2) Tables
  nouvelles : la nouvelle PR s'ouvre, PUIS chaque autre PR ouverte dont la tête commence par `data-sync/` est
  fermée par `gh pr close --delete-branch` avec un commentaire « Superseded by … » : seule la plus récente reste
  proposée, et rien n'est fermé si l'ouverture a échoué.
- ✅ **Docs.** `data/README.md` (schéma et puce `sync.mjs`), `docs/architecture.md` (phrase `game-client.json` et
  paragraphe Packaging) + `wiki/Architecture.md` (même paragraphe), `docs/STATUS.md` (puce `data/derived/`, aucune
  phrase CI n'y figurait) disent que la synchro tourne aussi chaque jour par `data-sync.yml` en PR. Rien dans
  `docs/release-notes.md` (rien pour le joueur). `docs/todo.md` non touché : aucun item n'y parle de la synchro
  manuelle après un patch (grep `data:sync`, `sync`, `patch` : seul « Vérif sync repo en prod packagé », qui vise
  la synchro de l'app).
- ✅ **Vérifié.** `actionlint` absent : parse par `js-yaml` (dans `node_modules`) — clés `name, on, permissions,
  concurrency, jobs`, `on` = `{"schedule":[{"cron":"0 9 * * *"}],"workflow_dispatch":null}`, 8 étapes. **Rejeu
  local** dans une copie `cp -a` du dépôt (scratchpad sous `/tmp`, jamais ce checkout), `origin` repointé sur un
  clone nu local, `outerpedia` = lien vers le vrai checkout, `gh` remplacé par un `echo` sur le `PATH` ; chaque bloc
  `run:` extrait du YAML et joué par `bash --noprofile --norc -eo pipefail` avec `GITHUB_WORKSPACE`,
  `GITHUB_OUTPUT`, `GITHUB_STEP_SUMMARY`, `RUNNER_TEMP`. (a) À jour (tables du 20/10) : `changed=false`, résumé
  « Tables up to date with outerpedia `16369827`: nothing to propose. », sortie 0, aucun commit. (b) Diff : un
  octet de `data/derived/sets.json` et `"version": "1.4.18"` dans `game-client.json` COMMITÉS dans la copie (un
  octet non commité serait simplement réécrit par `sync.mjs`) → `changed=true`, `branch=data-sync/1.11.500-36a57d7`,
  typecheck vert, `Tests  579 passed (579)` (aucun sauté avec `OUTERPEDIA_PATH`, contre `578 passed | 1 skipped`
  sans), commit `de407cf github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>
  chore(data): tables 1.11.500 (36a57d7fdbc9) from outerpedia 16369827` (2 fichiers), branche poussée sur le clone
  nu, `[gh stub] gh pr create --base main --head data-sync/1.11.500-36a57d7 --title chore(data): tables 1.11.500
  from outerpedia --body-file …`, corps avec la ligne `client` `{"version":"1.4.18",…}` → `{"version":"1.4.19",…}`.
  (c) Même état rejoué : « Tables 1.11.500 (36a57d7fdbc9) already proposed on `data-sync/1.11.500-36a57d7`. »,
  sortie 0. (d) Checkout vide : « no outerpedia checkout with data/generated/solver found … », étape en échec.
  Dans ce dépôt : `npm run typecheck` → `> tsc --noEmit` (sortie 0) ; `npm test` → `Tests  162 passed (162)`,
  `Tests  159 passed (159)`, `Tests  579 passed (579)`.
- ⏳ Sevih : activer « Allow GitHub Actions to create and approve pull requests » (Settings › Actions › General ;
  `can_approve_pull_request_reviews: false` aujourd'hui), sans quoi `gh pr create` échoue. Après le push, lancer une
  fois `gh workflow run data-sync.yml` pour voir le cas « up to date ». La première vraie PR arrivera au prochain
  patch ; comme elle vient de `GITHUB_TOKEN`, `ci.yml` ne s'y lance pas (le run a déjà joué typecheck et tests sur
  Linux, pas sur Windows ni le lint).

### 🧹 Renderer — restes de G15 à G29 et F28 : lint 28 → 15, Builder réveillé par l'élagage, statut dans Settings, pièce réservée non « libre », `upg` vivant, pré-tri Score, pastille combat, test img-cache stabilisé (2026-10-19)
- ✅ **Pourquoi.** Lot de clôture du renderer (G32), après G31 et G33 : sept restes notés par G15 à G29 et F28 dans
  leurs entrées, rien de nouveau. Chaque point est un changement minimal ; un seul changement visuel (le pied de
  Settings).
- ✅ **(1) Lint sans changement de comportement — `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)` avant,
  `✖ 15 problems (0 errors, 15 warnings)` après** (attendu 16 : un de moins, voir `usePersistedState`). `App.tsx` :
  directive `eslint-disable-next-line react-hooks/exhaustive-deps` inutile retirée (effet de `waitForStartupSync`) ;
  `refreshRef.current = refreshInventory` passé dans un `useEffect` sans tableau (après le rendu, déclaré avant
  l'effet `follower.init()` qui le lit) ; le suiveur créé par `useState(() => createSnapshotFollower({ … }))`
  (initialisation paresseuse, lue sans `.current`, import du type `SnapshotFollower` devenu inutile retiré) ;
  `builderMounted` passé en `useState(false)` mis à `true` par un effet sur `tab` (le Builder se monte un rendu plus
  tard la toute première fois, même écran). `useClickOutside.ts` : `cb.current = onOutside` dans un `useEffect` sans
  tableau. `usePersistedState.ts` : `codecRef.current = codec` dans un `useEffect` sans tableau (déclaré avant
  l'effet de persistance qui le lit), `storeRef.current ??= pick()` → `const [store] = useState(pick)` (ajouté aux
  dépendances de l'effet de persistance, identité stable) ; l'initialiseur de la valeur lisait `codecRef.current`
  au rendu, ce que le compilateur signale une fois l'écriture sortie : il lit `codec` directement (même objet au
  premier rendu, seul moment où l'initialiseur tourne). `SortHeader.tsx` : `Th` sorti du rendu en composant de
  module (`sort`, `dir`, `onSort` en props, même JSX). `BuildsScreen.tsx` : `lockedKeys` en
  `useMemo(…, [locked])`. **Ce qui ne tombe pas entièrement** : le correctif (b) du suiveur fait passer `App.tsx`
  de 5 avertissements `react-hooks/refs` (l.234 et 4 × l.243) à UN (`App.tsx:235`, « Passing a ref to a function
  may read its value during render » sur l'initialiseur de `useState`, qui reçoit la flèche
  `(label) => refreshRef.current(label)`) ; une flèche locale dans l'initialiseur et un `useCallback` extérieur ont
  été essayés, même avertissement : la forme du lot est gardée (net −4), aucune directive ajoutée. Le correctif (c)
  ajoute, comme prévu, un `set-state-in-effect` (`App.tsx:94`). **Restent (15)** : `react-hooks/set-state-in-effect`
  ×12 — `App.tsx:94`, `App.tsx:227`, `design/settings/SettingsModal.tsx:127` et `:132`, `screens/BuildsScreen.tsx:579`,
  `screens/builder/BuilderScreen.tsx:139` et `:389`, `screens/builder/HeroSelect.tsx:35`,
  `screens/builder/PromptDialog.tsx:19`, `screens/builder/useSolverSession.ts:243`,
  `screens/inventory/FilterModal.tsx:185`, `screens/inventory/InventoryScreen.tsx:86` ; `react-hooks/refs` ×1 —
  `App.tsx:235` ; `react-hooks/incompatible-library` ×2 — `screens/builder/ResultsTable.tsx:289`,
  `screens/inventory/VirtualGearGrid.tsx:143` (chemins sous `apps/renderer/src/`).
- ✅ **(2) Builder réveillé par l'élagage (G29).** `lib/storage/dataHash.ts` gagne
  `onDataPruned(listener: (known: KnownRefs) => void): () => void`, calqué sur `onBackupImported` (`transfer.ts`) ;
  `reconcileDataHash` notifie les abonnés en fin de course, après l'écriture des deux cartes, seulement quand
  l'issue est `"pruned"` (`known` n'est posé que dans cette branche). `BuilderScreen.tsx` s'y abonne à côté de
  l'abonnement à l'import : recharge `filterPresetsMap`, remplace `heroFiltersRef.current` par `loadHeroFilters()`
  (déjà élaguée sur disque) et, si `pruneFilters(filtersRef.current, known)` rend un autre objet,
  `dispatch({ type: "loadPreset", filters })` — filtres vivants élagués, résultats de solve intacts. Un changement de
  héros ne réécrit plus les références mortes.
- ✅ **(3) Statut visible dans Settings (G19).** `SettingsModal` gagne `status: string` (`App.tsx` passe
  `status={status}`) ; le `<span>` gauche du pied affiche `status || FOOTER_NOTE[tab]`, même style. Les messages
  d'Export / Import / Sync / Remove plugin / Wipe se lisent sans fermer la modale ; la barre de statut ne bouge pas.
- ✅ **(4) Pièce réservée non « libre » (G28).** `AdviceInput` gagne `heroUid: string` et
  `claimedBy?: Readonly<Record<string, string>>` ; la règle 3 ne compte libre qu'une pièce `equippedBy == null` ET
  non réclamée ou réclamée par ce héros-ci (sa réservation est le plan). `App.tsx` passe
  `worklistClaims={solverWorklistClaims}` à `<BuildsScreen>`, qui le met dans chaque `ComposedEntry`
  (`heroUid: c.uid`, `claimedBy`) ; `worklistClaims` rejoint les dépendances du `useMemo` de composition (la carte
  ne change qu'avec la Worklist ou l'inventaire). Fixtures `AdviceInput` de `gameRules.test.ts` et
  `sheetMinors.test.ts` : `heroUid: "h"` ajouté (typecheck).
- ✅ **(5) `upg` vivant (G25).** `ResultsTable` gagne `heroUid: string | null` (le Builder passe `selectedUid`) ; un
  `useMemo` calcule `liveUpg: Map<SolveBuild, number>` (nombre de `changed` de `diffBuildVsLoadout` par build, une
  passe, dépendances `builds`, `heroUid`, `pieceByUid`) ; la cellule (valeur et titre) et le tri `upg` lisent
  `liveUpg.get(build) ?? build.upg`, passé à `ResultRow` en prop `upg` (primitive : le memo de ligne tient).
  L'entrée Worklist prend `upg: changes.length`. Tête de `buildDiff.ts` mise à jour, et `docs/solver.md` /
  `wiki/Solver.md` (en-tête « N slots change »).
- ✅ **(6a) Pré-tri Score (G10).** `statRegistry.ts` exporte `PCT_ROLL_KEYS` (clés des variantes `kind: "pct"`) et
  `isPctRollWithoutNorm(r)` = `percent` ET clé d'un axe du registre ET hors `PCT_ROLL_KEYS` (« a % roll on a
  flat-only axis (Phantasm's −30 % SPD) has no roll norm; the pre-sort ignores it instead of scoring it as flat » ;
  un roll hors registre garde son repli `?? 100`). `priorityScoreOf` et `magnitudeScoreOf` (`engine.ts`) sautent ces
  mains en plus des `combatOnly`. Docs : `docs/solver.md` (3a), `docs/reference.md` (§ classement 1 et 3), miroirs
  `wiki/Solver.md` et `wiki/Engine-Reference.md`.
- ✅ **(6b) Pastille combat survolable (G9).** `GearDetailBody` (`design/GearDetail.tsx`) gagne `inTooltip?: boolean`,
  transmis à `SetEffectRow` puis à `<SetCombatBadge expanded={inTooltip} />` ; `BuildsScreen.tsx` le passe à la
  mini-pièce sous `RichTooltip`. Grep des autres `GearDetailBody` : seul `screens/inventory/ItemDetail.tsx` (panneau
  cliquable) — inchangé ; `ResultGearDetailBody` est un autre composant, hors lot.
- ✅ **(7) `img-cache-revalidate.test.ts` stabilisé.** « stale + 304 » et « stale + 200 » tiennent le `fetch` stubbé
  derrière une barrière (modèle de « never runs two revalidations ») libérée après le retour de `call(…)`, puis
  `settleImgRevalidations()` ; deux lignes de commentaire disent la course (flux ouvert après le renommage).
  `img-cache.ts` inchangé. `npx vitest run apps/desktop/test/img-cache-revalidate.test.ts` joué 20 fois en boucle
  shell : 20/20 verts.
- ✅ **Tests.** `dataHash.test.ts` (+1) : `pruned` notifie avec `known` (cartes déjà élaguées sur disque quand
  l'abonné tourne), `first` et `same` ne notifient pas, désabonnement. `buildAdvice.test.ts` (22 → 24) : réservée
  pour un AUTRE héros → « one more piece completes 4pc », pas de « a free » ; réservée pour ce héros → toujours libre.
  `buildDiff.test.ts` (+1) : `upg` vivant — une pièce équipée depuis le solve (inventaire relu) donne `changed` − 1.
  `statRegistry.test.ts` (11 → 13) : `PCT_ROLL_KEYS` = exactement les variantes `pct` ; `magnitudeScoreOf` d'une
  pièce dont le seul main est `{ stat: "spd", value: -30, percent: true, source: "uniquePassive" }` vaut 0 (le même
  main plat vaut −1,5). Compteurs de `docs/reference.md` / `wiki/Engine-Reference.md` mis à jour pour ces deux
  fichiers ; `wiki/Using-the-App.md` précise la pièce libre.
- ✅ **Comportement** (relu sur les diffs React, pas d'app lancée) : hooks tous inconditionnels, ordre stable d'un
  rendu à l'autre ; les écritures de ref déplacées en effet sont déclarées avant les effets qui les lisent ; aucun
  texte changé hors (3). Builds (cartes, infobulle de mini-pièce : la pastille s'y déplie comme dans le panneau
  Effects), Builder (solve, Equip, + Worklist, changement de héros), Inventory (tri de `SortHeader`, même JSX),
  Settings (pied) : mêmes rendus hors (3) et (6b).
- ✅ **Vérification.** `npm run typecheck` : sort à 0, dernière ligne `> tsc --noEmit` (renderer, sans erreur) ;
  `npm test` : dernière ligne `Duration  1.81s (transform 2.50s, setup 0ms, import 4.60s, tests 2.32s, environment 5ms)`
  (core 162, desktop 159, renderer `Tests  579 passed (579)`).
- ⏳ **Sevih** : `docs/release-notes.md` [Unreleased] à remplir avant la release (G8 à G32) ; les 15 avertissements
  restants (`set-state-in-effect`, `incompatible-library`, le `refs` du suiveur) demandent une réécriture qui change
  l'ordre des rendus — hors lot.

### 🤖 CI — Dependabot npm et github-actions hebdomadaires, actions épinglées par SHA (2026-10-19)
- ✅ **Pourquoi.** Lot de clôture de la CI (G33) : le dépôt n'avait ni `dependabot.yml` ni actions épinglées par
  SHA — un tag mobile `@v4` peut être déplacé sous la CI sans que rien ne change dans le dépôt, et aucune mise à jour
  de dépendance n'était proposée. Dependabot `npm` est voulu ici : une PR ne déclenche que `ci.yml`, rien n'est publié
  au merge, la release reste un geste manuel. Le lot ne monte aucune dépendance (ni `package.json` ni
  `package-lock.json` touchés) et ne change la majeure d'aucune action.
- ✅ **`.github/dependabot.yml`** (nouveau, `version: 2`, commentaires en français) : (a) `npm`, `directory: '/'` (le
  lockfile unique de la racine et les `workspaces` du `package.json` racine couvrent `apps/desktop`,
  `apps/renderer` et `packages/core`), hebdomadaire, groupe `minor-and-patch` (`patterns: ['*']`,
  `update-types: ['minor', 'patch']`) — un PR hebdo pour mineures et patchs, les majeures une par une —,
  `commit-message.prefix: 'chore(deps)'`, aucune liste `ignore` (Electron, electron-builder, Vite, React, ESLint
  compris : chaque PR se juge à part) ; (b) `github-actions`, `directory: '/'`, hebdomadaire, même groupe,
  `commit-message.prefix: 'ci(deps)'`, avec le rappel que Dependabot réécrit le SHA et le commentaire ` # vX.Y.Z`.
  `open-pull-requests-limit` laissé au défaut (5).
- ✅ **Épinglage**, les deux actions restant sur leur majeure v4 (v7 existe pour les deux : viendra par une PR
  Dependabot à part) : `ci.yml` → `actions/checkout@11d5960a326750d5838078e36cf38b85af677262 # v4.4.0` et
  `actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020 # v4.4.0` ; `publish-wiki.yml` → le même SHA de
  `actions/checkout`. Rien d'autre ne change dans les workflows (`git diff .github/workflows/` : les trois lignes
  `uses:` seules). SHA relevés le 19/10 par
  `gh api repos/actions/checkout/git/matching-refs/tags/v4. --jq '.[] | "\(.ref) \(.object.sha) \(.object.type)"'`
  (dernier : `refs/tags/v4.4.0 11d5960a… commit`) et la même commande sur `actions/setup-node` (dernier : `refs/tags/v4.4.0 49933ea5… commit`), contrôlés par
  `gh api repos/actions/<repo>/git/ref/tags/v4.4.0 --jq '.object.sha'` : tags légers (`commit`), rien à
  déréférencer.
- ✅ **Vérification** (pas d'`actionlint` sur le poste) : les trois YAML parsent avec `js-yaml` de `node_modules`, et
  PyYAML relit `dependabot.yml` avec les clés attendues (`version`, puis pour chaque entrée de `updates` :
  `package-ecosystem`, `directory`, `schedule.interval`, `groups`, `commit-message`) ;
  `grep -n "uses:" .github/workflows/*.yml` ne laisse aucune ligne hors de la forme
  `uses: [a-z0-9-]+/[a-z0-9-]+@[0-9a-f]{40} # v[0-9]+\.[0-9]+\.[0-9]+$` ;
  `gh api repos/actions/checkout/commits/11d5960a… --jq '.sha'` et
  `gh api repos/actions/setup-node/commits/49933ea5… --jq '.sha'` répondent (les commits existent sur le dépôt de
  l'action). `npm run typecheck` : `tsc --noEmit` (code 0) ; `npm test` : `Tests  573 passed (573)` ;
  `npm run lint` inchangé : `✖ 28 problems (0 errors, 28 warnings)`. Docs : ni `docs/architecture.md` ni
  `docs/STATUS.md` ne décrivent la CI, et `README.md` ne cite `publish-wiki.yml` que pour la publication du wiki —
  rien à y ajouter ; `docs/todo.md` n'a aucun item CI, non touché.
- ⏳ **Sevih** : au push, la CI doit passer avec les SHA (première exécution réelle de l'épinglage, Linux et
  Windows, et `publish-wiki.yml` au prochain changement de `wiki/`) ; la première série de PR Dependabot arrive dans
  la semaine ; Settings → Dependabot « Security updates » est à activer à part sur GitHub si voulu (hors fichier).

### 📜 Données — règles du jeu lues du contrat, `progression.json` synchronisé, main d'EE Accuracy affiché combat-only, suivis de G12 (2026-10-19)
- ✅ **Pourquoi.** Lot de clôture (G31) de trois restes : les règles recopiées à la main (emplacements de gemme,
  budget de reforge, niveaux de déblocage des évolutions) sont émises par le contrat depuis B62 d'outerpedia ; le
  main d'EE `ST_AVOID` (« Accuracy vs <élément> ») disparaissait de la fiche de la pièce au lieu d'y être affiché
  combat-only (suite de L6) ; petits suivis documentaires de G12.
- ✅ **Module de règles** `packages/core/src/rules.ts` (exporté par l'index de core) : `GameRules` (`gemSlots` par
  slot `ooparts` / `exclusive` = `{ base, unlockLevel, unlockSlots, unlocks }`, `reforge` = `{ maxTicksPerSub,
  countByStar, ascendedBonus }`, `evoUnlockLevel`), `DEFAULT_RULES` (les constantes d'avant, à l'identique : 4 + 1 à
  +5, 6, 1..6, +3, 20/40/60/80/100/105/110/120) et `gameRulesOf(game)`, qui lit `enhance.gemSlots`
  (`baseByGrade.unique` + `unlocks[slot]`), `enhance.reforge` et `progression.evoUnlockLevel`, chaque bloc avec repli
  sur `DEFAULT_RULES` quand la clé (ou la table, fixtures partielles) manque — cache synchronisé avant B62,
  installation dont la sync au lancement n'a pas encore récupéré `progression.json` : jamais de jet. Mémoïsé par objet
  `GameData` (`WeakMap`). Écart de forme assumé : `GemSlotRule` porte en plus `unlocks` (tous les paliers triés),
  car la somme de plusieurs paliers dépend du niveau de la pièce et ne tient pas dans `{ unlockLevel, unlockSlots }`
  (premier palier, gardé pour le texte du conseil) ; `gemSlotsAt(rule, level)` fait la somme. `GameData` gagne
  `progression?`, `EnhanceData` gagne `gemSlots?` / `reforge?` (types `EnhanceGemSlots`, `EnhanceReforge`) ;
  `loadGameData` charge `/gamedata/progression.json` en option (absent → pas de clé, le chargement n'échoue pas).
- ✅ **Lecteurs**, par paramètre explicite avec défaut `DEFAULT_RULES` : `gemSlotsOf(piece, rules)` ;
  `maxReforgesOf(piece, ascended, rules)` (`countByStar[star] ?? star`, `+ ascendedBonus` en 6★ ascendée) ;
  `simulateReforges(…, rules)` lit `maxTicksPerSub` (fin de `REFORGE_PER_SUB_CAP`) ; `REFORGE_PLANS` devient
  `reforgePlansOf(rules)` mémoïsé (plafonds de mode inchangés, budgets = `countByStar[6]` et `+ ascendedBonus`),
  lu par `pieceReforgePlan(piece, mode, rules)` et `meetsMaxedFloor(…, rules)` ; `sumEvoUpTo(…, evoUnlockLevel)` et
  `ComposeOptions.evoUnlockLevel`, passé par les trois appelants de `composeCharStats` (`engine.ts`,
  `BuilderScreen.tsx`, `BuildsScreen.tsx`). `precomputeContext` et `solveChunk` calculent `rules` une fois ;
  `projectPieceForReforge`, `buildAdvice` (règle 5 : `gemSlotsOf`, texte « reach +N » lu du palier) et `adapter.ts`
  lisent `gameRulesOf(game)` quand `game` est là. Les variantes de talisman précalculées (`[4, 5]` en dur) sont
  dérivées des paliers (base, puis chaque palier cumulé) : mêmes variantes aujourd'hui, pas de trou si le contrat
  change. Commentaires « Observed max in real captures » / « in-game budget » → « contract `enhance.json › reforge`
  (fallback: DEFAULT_RULES) ». L'item « `buildAdvice` propose +5 aux talismans 4★/5★ » était faux (tous `unique` :
  4 + 1 à +5, l'étoile n'entre pas dans la règle) : retiré sans changement.
- ✅ **`progression.json` synchronisé** : ajouté à `apps/desktop/src/solver-files.json` (21 noms) ; « 20 » → « 21 »
  dans `data-sync.ts`, `data/sync.mjs`, `data-sync.test.ts`, `docs/reference.md` / `wiki/Engine-Reference.md`,
  `docs/STATUS.md`, `data/README.md`, `docs/architecture.md` / `wiki/Architecture.md` ; tableau des sources : ligne
  `CharacterEvolutionTemplet.json` → `progression.json`, `gemSlots` / `reforge` sur la ligne `enhance.json` ;
  `data/README.md` décrit `progression.json` ; `rules.ts` dans l'arbre de core des deux références. `npm run
  data:sync` : `data/derived/progression.json` nouveau et rien d'autre, hash `66681131bd9f` inchangé.
- ✅ **`ST_AVOID`** : `StatType` gagne `"avoid"`, `GAME_STAT` gagne `ST_AVOID` (flat), `CONTRACT_STAT_TO_ENGINE.avoid`
  = `"avoid"` ; `STAT` (`tokens.ts`, `ACC` / « Accuracy », sans icône), `STAT_DISPLAY_ORDER` et `STAT_LABEL` le
  gagnent en dernier, `GEAR_STATS` l'exclut comme les stats de set. Le main s'affiche dans le panneau avec son
  `name` du contrat et le drapeau `combatOnly` de la ligne ; la fiche et la CP ne le lisent pas (déjà sauté par
  `composeBuild.ts`). Aucun autre changement visuel.
- ✅ **Suivis de G12** : `wiki/Engine-Reference.md` donne le vrai ordre de recherche du checkout (`OUTERPEDIA_PATH`
  env → `.env.local` → `../outerpedia`) ; M8 requalifié « livré » (installeur, données embarquées, mise à jour
  automatique, releases 1.9.0 et 1.10.0) dans `docs/roadmap.md` / `wiki/Roadmap.md` et `docs/STATUS.md`, reste la
  vérification de la sync repo en prod packagé (`docs/todo.md`) ; « 95 tests » de `solver.test.ts` → 117 (compte
  affiché par vitest, `it.each` compris). L'item « data-sync, octets non JSON » n'existe plus dans `docs/todo.md` :
  rien à faire. Le script de rejeu des EE qui ne compte pas l'`IOT_STAT` n'est pas dans ce dépôt (aucun script
  sous `scripts/` ni `data/` ne lit `IOT_STAT`) : rien à faire ici.
- ✅ **Tests.** `packages/core/test/rules.test.ts` (nouveau, 5) : garde de non-régression (`gameRulesOf` sur
  `enhance.json` + `progression.json` committés = `DEFAULT_RULES`), repli sans `gemSlots` / `reforge` /
  `progression`, lecture d'un contrat modifié (4 sous +7, 6 à +7 ; `countByStar["6"] = 7`, bonus 2 ; ligne 7 à
  lv 100 comptée par `sumEvoUpTo`), somme de deux paliers, mémoïsation. Le cas (c) côté renderer est dans
  `apps/renderer/test/gameRules.test.ts` (nouveau, 3 : `gemSlotsOf`, `maxReforgesOf` 7 / 9, `pieceReforgePlan`,
  texte du conseil « reach +7 to unlock 2 more gem slots ») — core ne dépend pas du renderer. `parse.test.ts` :
  fausse EE dont le main pointe `BID_CEQUIP_MAIN_ACCURACY_FIRE` → `{ stat: "avoid", value: -30, combatOnly,
  name: "Accuracy vs Earth", fromBuff, source: "option" }` ; `eePassive.test.ts` : fiche identique avec et sans
  ce main ; `stat-keys.test.ts` : 24 paires résolues, aucune à null ; `data-sync.test.ts` : 21 tables.
  `solver.test.ts` (`gemSlotsOf`), `buildAdvice.test.ts`, `cpPin`, `solveChunkCritCap`, `setCombatEffects`,
  `calcBattlePower` : aucune attente modifiée. `npm run typecheck` : vert (dernière ligne `> tsc --noEmit`, renderer) ;
  `npm test` : core `Tests 162 passed (162)`, desktop `Tests 159 passed (159)`, renderer `Tests 573 passed (573)` ;
  `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)`, comme avant.
- ⏳ **Laissé.** Le total « 300 tests » de `docs/reference.md` / `wiki/Engine-Reference.md` n'est pas recompté
  (hors périmètre). Un commentaire de `lib/storage/filterPresets.ts` cite encore `REFORGE_PLANS[undefined]` (hors des
  fichiers du lot). `OptionMaxValue` à la lecture des subs et le filtre TargetType d'`ee-passives` restent hors
  périmètre.

### 🧩 Renderer — composants monolithiques découpés, un dossier par écran, sans changement de comportement (2026-10-19)
- ✅ **Pourquoi.** Item « Composants monolithiques » de `docs/todo.md` : à `edc18fe`, `BuilderScreen.tsx` faisait
  4 435 lignes (~45 composants, le reducer déjà parti dans `lib/solver/builderFilters.ts`), `InventoryScreen.tsx`
  1 340, `HomeScreen.tsx` 1 178 (dont `computeStats` ~200), `design/SettingsModal.tsx` 908. Déplacements seulement :
  aucun changement de logique, de rendu, de texte ni de perf.
- ✅ **Commits.** `041d3a1` `refactor(builder)`, `7ec25e8` `refactor(settings)`, `7bb058f` `refactor(inventory)`,
  `31b8b5a` `refactor(home)`, puis cette entrée. Diffstat : 39 fichiers (+4 773 / −4 444), 14 (+961 / −915),
  14 (+1 397 / −1 351), 14 (+1 242 / −1 188) ; le surplus est fait des imports et d'un en-tête par module.
- ✅ **Méthode.** Découpage outillé par l'API du compilateur TypeScript : chaque déclaration de tête est recopiée
  telle quelle (texte et commentaires de tête compris, séparateurs `/* ─── */` inclus) dans son module, `export`
  ajouté seulement si un autre module la lit, imports recalculés d'après les symboles réellement référencés,
  aucun cycle entre modules, pas de barrel. Contrôle : chaque ligne non vide de l'ancien fichier se retrouve dans
  le nouvel ensemble (seuls les imports diffèrent) ; `git log -p --color-moved=zebra` marque déplacées 8 388 /
  1 656 / 2 506 / 2 152 lignes du diff, contre 137 / 28 / 40 / 64 lignes simples hors imports et en-têtes
  (préfixes `export`, lignes trop courtes pour la détection, docs).
- ✅ **Builder** (`screens/builder/`, 4 435 → 4 748 lignes en 30 fichiers) : `BuilderScreen.tsx` 781,
  `useSolverSession.ts` 275, `ResultsTable.tsx` 631 (table, lignes, heatmap, menu des colonnes), `BuilderToolbar.tsx`
  394, `catalogs.ts` 232, `OptionsPanel.tsx` 189, `SetsPanel.tsx` 176, `IconChips.tsx` 164, `statColumns.ts` 156,
  `RightSidebar.tsx` 155, `FilterFooter.tsx` 148, `BottomGearBand.tsx` 136, `HeroSelect.tsx` 119,
  `BuildEffectsPanel.tsx` 119, `DmgPer1PctPanel.tsx` 108, `StatFiltersPanel.tsx` 99, `AccessoryMainStatsPanel.tsx`
  98, `EquipBuildButton.tsx` 95, `SubstatPriorityPanel.tsx` 93, `WeaponsAccessoriesPanel.tsx` 84, `SubValuePanel.tsx`
  70, `StatsPanel.tsx` 62, `PromptDialog.tsx` 60, `RecoBuildPicker.tsx` 60, `RatingFiltersPanel.tsx` 56, `Panel.tsx`
  39, `reforge.ts` 35, `composition.ts` 34, `solveCounts.ts` 32, `heroName.ts` 25, `useClickOutside.ts` 23.
- ✅ **`useSolverSession`** regroupe l'état qui existait : mode de solve, orchestrateur (création paresseuse,
  dispose au démontage, reconstruction au changement de `workerCount`), `startSolve` / `cancelSolve`, estimation
  pré-solve débouncée, progression, résultats, filtre client post-solve (`buildPassesFilters`, `applyClientFilter`).
  Ordre des effets inchangé : l'appel du hook prend la place du premier effet qu'il porte (après le layout effect
  des refs et l'abonnement `onBackupImported`), et ses trois effets (dispose, `workerCount`, estimation) se
  suivaient déjà sans autre effet entre eux. Seuls le mémo pur `selected` et des `useState` sans effet de bord
  remontent ou restent avant l'appel.
- ✅ **Laissé dans `BuilderScreen.tsx`, et pourquoi.** L'effet de changement de héros : il réinitialise à la fois
  les filtres (refs et `dispatch` de l'écran) et la session, et le mettre dans le hook le ferait passer avant
  l'effet qui efface le statut de reco. Il lit désormais les setters rendus par le hook : `exhaustive-deps` ne les
  sait plus stables et levait un avertissement de plus ; tableau de dépendances inchangé, un
  `eslint-disable-next-line` commenté l'explique. Restent aussi les builds sauvés, presets, reco, Equip et
  Worklist (pas de l'état de solve).
- ✅ **Settings** (`design/settings/`, 908 → 954 lignes en 8 fichiers) : `SettingsModal.tsx` 266 (onglets, pied,
  icônes de navigation), `SteamSetupPane.tsx` 190, `SolverPane.tsx` 150 (avec le type `SolverSettings`),
  `SettingsControls.tsx` 106 (primitives partagées), `DataPane.tsx` 79, `BackupPane.tsx` 78, `DebugPane.tsx` 50,
  `useConfirmClick.ts` 35 (avec `useMountedRef`) ; les helpers export / import / wipe suivent leur pane.
- ✅ **Inventory** (`screens/inventory/`, 1 340 → 1 386 lignes en 7 fichiers) : `InventoryScreen.tsx` 333,
  `FilterModal.tsx` 474 (avec le bouton Filter), `VirtualGearGrid.tsx` 196, `filters.ts` 175 (état des filtres et
  des onglets, codec de session, prédicats), `InventoryTabs.tsx` 82, `SortHeader.tsx` 66, `ItemDetail.tsx` 60. Le
  commentaire glissé entre deux imports (helpers de `design/GearDetail`) suit l'import de `ItemDetail.tsx`.
- ✅ **Home** (`screens/home/`, 1 178 → 1 230 lignes en 9 fichiers) : `HomeScreen.tsx` 425, `lib/homeStats.ts` 307
  (`computeStats` et son vocabulaire, pur), `HomePrimitives.tsx` 125, `UpdateCard.tsx` 104, `ExportRosterButton.tsx`
  68, `OopartsTable.tsx` 61, `ClassEffectRow.tsx` 57, `EmptyDashboard.tsx` 49, `HomeIcons.tsx` 34. `homeSets.test.ts`
  importe `computeStats` depuis `lib/homeStats.js` ; sa doc « Exported for tests » dit maintenant que l'écran le lit.
- ✅ **Docs.** `docs/architecture.md` / `wiki/Architecture.md` (dossiers des écrans), arborescences de
  `docs/solver.md` / `wiki/Solver.md` et `docs/reference.md` / `wiki/Engine-Reference.md`, lien vers
  `BuilderScreen.tsx`, chemin de `SettingsModal.tsx` dans `docs/roadmap.md` / `wiki/Roadmap.md`.
- ✅ **Vérifié.** `npm run typecheck` : `> tsc --noEmit` sans erreur (dernière ligne) ; `npm test` : `Tests  569
  passed (569)` (core 156, desktop 157) ; `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)` puis `0 errors
  and 1 warning potentially fixable with the --fix option.`, les mêmes 28 qu'avant (ceux de Builder, Settings et
  Inventory ont suivi leur code). `vite build` : le chunk `BuilderScreen` passe de 104,55 à 105,98 kB (32,40 →
  32,63 kB gzip, les liaisons entre modules), les autres chunks inchangés.
- ✅ **Vu en route, hors périmètre.** `apps/desktop/test/img-cache-revalidate.test.ts` a échoué une fois sur un
  `npm test` complet puis est passé trois fois de suite (minutage) ; directive `eslint-disable` inutile à
  `App.tsx:256` ; dans `startSolve`, la constante locale `selected` masque désormais le paramètre du même nom du
  hook (même valeur, comme avant avec le mémo de l'écran).
- ⏳ **Sevih** : contrôle à l'écran de chaque onglet — Builder (solve, filtres, presets, Equip, Worklist),
  Inventory, Home, Settings.

### 🗂️ Données — références mortes élaguées au changement de `hash` du contrat (2026-10-19)
- ✅ **Pourquoi.** Item « Snapshot `data/` versioning » de `docs/todo.md` : le `hash` de `version.json` n'était lu
  que par Settings → Data. Après un patch qui retire un set d'armure ou un effet d'arme / d'accessoire / de
  talisman, un preset qui l'exigeait encore vidait le pool sans rien dire (« no builds »).
- ✅ **Comment.** Nouveau module `apps/renderer/src/lib/storage/dataHash.ts`. `knownRefs(game)` collecte les ids de
  set (`game.sets`) et les clés d'effet (`EquipmentDef.setId`, celles que le moteur compare dans `allow`) ;
  `pruneFilters` (pure) retire des `setPlans` et `excludedSets` les sets inconnus et des trois `…EffectPicks` les
  clés inconnues, laisse le reste tel quel (même objet rendu quand rien n'est mort), écarte un plan vidé par
  l'élagage (un plan vide accepterait tout) et garde `[[]]` au minimum, comme l'éditeur. `reconcileDataHash(hash,
  game)` lit `gs.data.hash` (localStorage, en `try`) : première fois, il le stocke ; même `hash`, rien ; `hash`
  changé, il élague les presets (`filterPresets.ts`) et les filtres par héros (`heroFilters.ts`, sessionStorage),
  ne réécrit que ce qui a bougé, puis stocke le nouveau `hash`. Une donnée qui ne connaît aucun set ou aucun effet
  (chargement cassé) n'élague rien et ne stocke pas le `hash`, pour que le chargement suivant réessaie.
- ✅ **Branchement.** `refreshInventory` (`App.tsx`) lit `loadDataVersion()` en parallèle d'`autoImport()` et
  appelle `reconcileDataHash` avant `setGame`, donc au démarrage comme après une synchro (« Game data updated »,
  « Game data synced »), avant qu'un Builder monté ensuite ne relise le stockage.
- ✅ **Décision suivie.** On n'efface jamais une donnée de l'utilisateur : seules les références que la donnée ne
  connaît plus sortent ; les builds sauvés (`savedBuilds.ts`) restent intacts, les pièces disparues de
  l'inventaire et le cache disque du bureau sont hors périmètre.
- ✅ **Docs.** `docs/data-schema.md` / `wiki/Data-Schema.md` (cycle après patch) et le paragraphe du `hash` de
  `docs/reference.md` / `wiki/Engine-Reference.md`, qui annonçaient encore une invalidation « future ».
- ✅ **Tests.** `apps/renderer/test/dataHash.test.ts` (7) : `pruneFilters` (sets et effets morts retirés, plan
  vidé écarté, `[[]]` au minimum, même objet sans référence morte) ; `reconcileDataHash` première fois (`hash`
  stocké, rien touché), même `hash` (rien), `hash` changé avec un set disparu dans un preset et dans un filtre par
  héros (élagués, nom, `excludedHeroes` et `topPct` gardés), donnée sans set (rien élagué, ancien `hash` gardé).
  `npm run typecheck` : `> tsc --noEmit` sans erreur (dernière ligne) ; `npm test` : `Tests  569 passed (569)` ;
  `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)`, `App.tsx` en garde 11 avant comme après, les deux
  nouveaux fichiers sont propres.
- ⏳ **Laissé.** Un Builder déjà monté au moment d'une synchro garde ses cartes en mémoire (`filterPresetsMap`,
  `heroFiltersRef`, filtres vivants) : son prochain enregistrement peut réécrire une référence morte jusqu'au
  `hash` suivant. Le corriger demande d'écouter l'élagage dans `BuilderScreen.tsx` (comme `onBackupImported`),
  hors du périmètre de ce lot.

### 💡 Advices (Builds) — pièce libre pour le 4P, pièces de basse qualité (2026-10-19)
- ✅ **Pourquoi.** Item « `Advices` (tab Builds) » de `docs/todo.md`, lot secondaire : `computeAdvice`
  (`apps/renderer/src/lib/buildAdvice.ts`) ne voyait que les pièces portées, si bien que la règle 3/4 disait
  « one more piece completes 4pc » sans savoir si une telle pièce existait, et aucune règle ne regardait la qualité.
- ✅ **Entrée.** `AdviceInput` gagne `inventoryPieces` (toute la liste `inventory.gear`) et `dmgStat`
  (`meta.dmgStat`, `"atk"` par défaut). `ComposedEntry` de `screens/BuildsScreen.tsx` porte les deux champs, posés
  dans `composedRoster` (le même tableau `inventory.gear` pour toutes les entrées) : l'entrée reste passée telle
  quelle, le `useMemo` de la carte garde `[entry, game]` comme dépendances et aucune prop de `BuildCard` ne
  change, donc les cartes mémoïsées ne se re-rendent pas plus qu'avant (l'entrée ne change qu'avec l'inventaire).
- ✅ **4P disponible (règle 3).** Pour un set à 3/4 avec 4P, l'emplacement d'armure manquant est celui des quatre
  (`helmet`, `armor`, `gloves`, `boots`) que les trois pièces ne remplissent pas ; si l'inventaire a une pièce de
  ce set dans cet emplacement avec `equippedBy == null`, le conseil devient « Sharp: 3/4 — a free Boots of this set
  is in your inventory » ; une pièce portée par un autre héros ne compte pas, et sans pièce le texte actuel reste.
- ✅ **Basse qualité (règle 7).** Les pièces portées dont `gearPieceQualityTier` (`lib/quality.ts`, la règle de
  l'onglet Inventory) vaut `poor` sont listées dans une seule ligne `info` (« Poor quality: Weapon, Boots »), dans
  l'ordre des emplacements ; Talisman, EE et pièces sans sous-stats n'ont pas de palier et sont ignorés.
- ✅ **Docs.** `wiki/Using-the-App.md` (liste des conseils), `docs/STATUS.md`, et la ligne de
  `buildAdvice.test.ts` dans `docs/reference.md` / `wiki/Engine-Reference.md` (22 tests). Les totaux de tests de
  ces deux pages (« 300 tests ») étaient déjà faux avant ce lot ; je ne les ai pas touchés.
- ✅ **Tests.** `apps/renderer/test/buildAdvice.test.ts` (17 → 22) : 3/4 avec pièce libre (et sans l'ancien
  texte), 3/4 dont la seule pièce assortie est portée par un autre héros (texte actuel), 3/4 sans pièce du set pour
  l'emplacement (pièce du set ailleurs, Boots d'un autre set : texte actuel), pièces `poor` listées en une ligne
  dans l'ordre des emplacements, rien quand aucune pièce n'est `poor` ni pour un talisman. Les fixtures ont reçu
  les deux nouveaux champs, et l'appel de `sheetMinors.test.ts` aussi (sinon le typecheck échoue). `npm run
  typecheck` : `> tsc --noEmit` sans erreur ; `npm test` : `Tests  562 passed (562)` ; `npm run lint` :
  `✖ 28 problems (0 errors, 28 warnings)`, autant qu'avant (aucun ne vient des fichiers du lot).
- ⏳ **Règle main off-scaling vs `meta.dmgStat`** non faite : le principe du module l'exclut (pas de règle qui
  demande de deviner l'intention, « off-stat main » cité en exemple). Décision à prendre ; `dmgStat` est déjà
  passé, il ne restera que la règle à écrire.
- ⏳ Contrôler les cartes Builds sur un vrai compte (nouvelles lignes « a free … » et « Poor quality »).

### 🧪 Tests — crit-cap de bout en bout dans `solveChunk`, flux de l'orchestrateur (2026-10-19)
- ✅ **Pourquoi.** Items « Crit-cap slow path de bout en bout » et « Flux orchestrateur » de `docs/todo.md` (audit
  Builder du 03/07, revérifiés le 18/10) : aucun test ne passait par `wantCritCap` dans `solveChunk`, et
  `SolverOrchestrator` n'était instancié que par `orchestratorFailure.test.ts` (échec d'un worker et cause d'un
  résultat vide, ajoutés par la série des mineurs moteur). Tests seulement : aucune ligne de source ne bouge.
- ✅ **Crit-cap (`apps/renderer/test/solveChunkCritCap.test.ts`, 3 tests).** `SolveContext` construit à la main
  (comme `solveChunk.test.ts`), solve CP avec priorité `critRate` + `atk` : les gants portent le CHC (avant gemmes
  85, 94, 100 et 105 : sous, au plafond, au-dessus), un talisman 5 slots et un 4 slots couvrent les deux variantes
  du memo `capAllocCache`, les allocations par défaut sont celles d'`allocateGems` comme dans `precomputeContext`.
  Chaque build est revérifié contre une recomposition indépendante : CHC avant gemmes par `computeFinalStats` sans
  gemmes → `allocateGemsReachingCap` → `computeFinalStats` avec son delta → `calcBattlePower` ; gemmes, fiche et CP
  égales. Quand le delta du plafond égale le défaut, le build porte l'objet d'allocation précalculé lui-même (pas
  de recomposition), sinon une autre allocation. Deux pools : gemmes crit classées sous l'ATK (le défaut n'a aucune
  crit : recomposition sous le plafond seulement, valeurs ponctuelles 85 + 5 crit = 100, 4 slots = 97, 94 → 2 crit
  + 3 ATK) et au-dessus (le défaut est tout crit : seul le CHC 85 le garde, la soustraction `defaultCrcGem` est
  traversée). Deux chunks (partition sur les gants) redonnent exactement les builds du chunk unique, dans les deux
  cas. Contrôle par mutation : `wantCritCap` forcé à `false` fait tomber le premier test.
- ✅ **Orchestrateur (`apps/renderer/test/orchestratorFlow.test.ts`, 10 tests).** `vi.mock` du module
  `solver.worker.ts?worker` avec un faux `Worker` piloté par le test (Vitest le mocke : pas d'injection au
  constructeur), précompute stubé (pool partitionnable réglable). Cas : tous les chunks répondent → un seul
  `onResult` avec les builds fusionnés, un doublon ensuite sans effet ; 4 workers pour 2 chunks → les deux
  derniers ne reçoivent pas de `solve` et le flush n'attend que les dispatchés (`workersDone === activeChunks`) ;
  `solve` pendant un solve → `cancel` posté avant le nouveau `solve`, pas de second `init` (mêmes références), le
  `result` et le `progress` de l'ancien `solveId` ignorés (sans la garde, l'ancien solve se complétait), seul le
  nouveau émet ; `cancel` → flush immédiat de ce qui a fini (cause `null`), `cancel` à chaque worker, la suite
  ignorée, `cancel` au repos sans effet ; `onerror` pendant un solve → un `onError`, `cancel` partout, ni résultat
  ni second `onError` après, et ignoré au repos ; estimation → worker dédié, seule la dernière requête répond (la
  périmée et le doublon ignorés), `poolSizes: null` d'un précompute en échec livré tel quel, un crash du worker
  d'estimation abandonne la requête sans bannière et la suivante passe, un `solve` remplace l'estimation en
  attente et aucune estimation ne part pendant un solve. Contrôle par mutation : la garde `solveId` retirée de
  `handle()` fait tomber le test du solve remplacé.
- ✅ **Docs.** Les deux fichiers ajoutés au tableau des tests (`docs/reference.md` §3.3, miroir
  `wiki/Engine-Reference.md`) ; les deux items sortent de `docs/todo.md` (la section « Tests manquants » est vide
  et retirée).
- ✅ **Vérification.** Tests 857 → 870 (renderer 544 → 557, core 156 et desktop 157 inchangés).
  `npm run typecheck` : dernière ligne `> tsc --noEmit`, sortie 0 ; `npm test` : `Tests  557 passed (557)` puis
  `Duration  1.82s (…)`, sortie 0 ; `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)` / `0 errors and 1
  warning potentially fixable with the --fix option.`, aucun dans les fichiers ajoutés.
- ⏳ **Constaté, hors périmètre.** Aucun bug trouvé, donc aucun `it.skip`. Le crash du worker d'estimation
  n'appelle pas le callback avec `null` (la requête est abandonnée, le Builder garde l'estimation précédente) :
  c'est le comportement documenté dans `orchestrator.ts`, testé tel quel ; seul l'échec du précompute côté worker
  donne `null`. Un premier `npm test`, lancé avant toute modification, a fini sur `npm error command sh -c vitest
  run` sans échec visible dans la fin de sortie ; les cinq passes suivantes sont vertes, cause non reproduite.

### 🧮 Fiche — les mineurs de la revue : set Vitesse, CHC bornée, CP float32, plats de buff, `composeMultStat` sur `calcFinalStat` (2026-10-19)
- ✅ **Pourquoi.** Item « Mineurs de fiche (revue) » et puce CalcFinalStat de « Duplications » de `docs/todo.md`
  (revue du 09/10, revérifiés le 18/10). Après la série contrat (passif de cœur par fusion, `spdPct` en taux : passés,
  `pickCoreBlock` et `applySpdRate` relus tels quels), les gemmes SOLVE CP (M8) et les mineurs moteur / Builder.
  Sept points, dans l'ordre, chacun vérifié réel avant correction ; le huitième (`combatOnly` des mains d'EE décidé
  par le nom) reste, il est posé par le générateur d'outerpedia (contrat).
- ✅ **1. Set Vitesse sur une base sans les buffs OAT_ADD.** `finalStatsFromBuckets` multipliait le taux d'objet par
  `scaling.spd.value`, qui porte le +10 SPD du Skill_8 ; le client (`CalcFinalStat`) ne multiplie que base + évo +
  éveil (`sum_flat`). `SpeedScaling` gagne `rateBase` (base + évo + éveil IOT_STAT, `compose-stats.ts`) et le set
  % se lit `floor(rateBase × pct / 100)` ; repli sur `value` pour une carte sans `spd` (tests).
- ✅ **2. CHC bornée.** `FinalStats.critRate` est bornée à [0, 100] comme la fiche du client (`SetFinalValue`) : la
  fiche, l'affichage, les filtres et le scaling secondaire `crc` (Regina, `ratings.ts`) la lisent. La somme brute
  est dans le nouveau champ `critRateUncapped` (optionnel dans le type, toujours posé par le composeur : les fiches
  écrites à la main des tests restent valides), lu par les deux calculs qui mesurent le débordement : la
  réallocation crit-cap des gemmes (`engine.ts`, `preGemCrc` et le seuil `CRC_OVERSHOOT_CEIL`) et le conseil
  « wasted over the cap » (`buildAdvice.ts`). `BuildsScreen` type ses clés de fiche en `SheetStatKey` (le champ
  brut n'est ni affiché ni verrouillable). Aucun autre résultat de solve ne bouge : le score bornait déjà à 100
  (`SCORE_CAP_100`), la CP aussi (`min(…, 1000)`), `cpStatWeights` donne 0 au-delà du cap dans les deux cas ; le
  seul changement est celui demandé (filtres et `crc` de Regina, donc aussi le gain `dmg` de ses gemmes de
  remplissage au-delà du cap).
- ✅ **3. CP en float32.** `cpFrom` (`cp.ts`) porte la chaîne du client sous `Math.fround`, opération par opération,
  constantes comprises (`1.7f`, `1.05f`, `0.15f`, `0.25f`, `0.001f`), comme `calcNoGearBattlePower` d'outerpedia
  (C25) ; les entrées brutes (affiché × 10) arrondies à l'entier ; somme finale dans l'ordre du client (étoiles +
  skills, EE, talisman, fusion). `makeCpEvaluator` garde le même `cpFrom`. Contrôle hors dépôt : 0 écart sur
  200 000 fiches avec `calcNoGearBattlePower` d'outerpedia.
- ✅ **4. Plats de buff.** `addPieceToBuckets` envoyait tout `fromBuff` dans `buffPct` : un ATK/DEF/HP plat était
  perdu, un EFF/RES OAT_ADD lu comme un taux. Nouveau bucket `buffFlat` (`GearBuckets`), lu en `BuffValue` de
  CalcFinalStat (`composeMultStat(…, gearBuffFlat)`) ; le SPD plat des mains d'EE y passe aussi (`buffFlat.spd`,
  il était `buffPct.spd`), la vitesse en taux garde `buffPct.spdRate`. La dominance CP (`bucketDominatesStrict`)
  compare `buffFlat` sur les clés plates, le prefix du solveur le clone, le dump de debug de Builds l'affiche.
- ✅ **5 et 6. ATK/DEF/HP plats de la fiche nue.** `composeCharStats` met désormais classe + Skill_8 + geas
  IOT_BUFF + passifs de skill et de cœur dans `buffValue` (il valait 0) et la seule geas IOT_STAT dans
  `awakValue` (il prenait `geas.atk` toutes sources) : une règle pour les cinq axes. 0 écart sur la donnée : aucune
  source non IOT_STAT ne porte d'ATK/DEF/HP plat dans `characters.json` (vérifié, test qui le garde).
- ✅ **7. `composeMultStat` = `calcFinalStat`.** Le renderer appelle la fonction du core au lieu de sa copie.
  Égalité EXACTE vérifiée avant de toucher au code : 129 héros × 12 niveaux de codex × lv 1/50/100/120 × 5 axes ×
  7 plats × 12 taux × 6 taux de buff = 15 603 840 cas, 0 écart (le terme du codex `× codexPct / 100` contre
  `× (codexPct × 10) / 1000` et l'ordre des additions ne bougent rien sur la donnée).
- ✅ **Tests.** `apps/renderer/test/sheetMinors.test.ts` (14) : set Vitesse 4P sur le vrai contrat (Claire 133,
  Faenan 137, Delta 146) ; CHC 95 + 10 → 100 / 105, Regina `crc` à 130 brut = à 100, conseil sur la somme brute,
  réallocation crit-cap de bout en bout dans `solveChunk` (fiche 100, brut 107 → deux gemmes crit gardées, brut
  101) ; CP des trois fiches ±1 de la revue ; ATK plat de buff compté, EFF OAT_ADD 150 et non 156, dominance sur
  `buffFlat` ; `composeMultStat` contre l'ancienne copie, héros × codex × valeurs (557 280 cas). Douze des
  quatorze échouent sur l'ancien code (les deux autres gardent le conseil et le point 7, identiques avant).
  `packages/core/test/compose-stats.test.ts` (+2) : `buffValue` ATK/DEF/HP nul sur tous les héros, et la règle
  (classe + geas IOT_BUFF en `buffValue`, IOT_STAT en `awakValue`). Formes `scaling.spd` mises à jour
  (`rateBase`) dans `compose-stats.test.ts`, `coreFusionSpeed.test.ts`, `uniquePassive.test.ts`.
- ✅ **Rejeu de la revue** (copie hors du dépôt, chemins vers la racine du dépôt). `sets.ts` § A inchangé (les
  quatre cas égaux au jeu) ; § B avant : Claire 136 contre 133, Faenan 140/137, Delta 148/146, Snow 193/192 ; après :
  133/133, 137/137, 146/146, Snow 193/192 — le « jeu » du script pour Snow suppose l'ancien cœur cuit en plat ;
  avec le taux de 4,3 % de la série contrat, le client donne `trunc(trunc(149 × 1,25) × 1,043)` = 193, le solveur
  a raison. `moteur/t3.ts` avant : 1 148 écarts sur 200 000 ; après : 152, tous dus aux constantes en double du
  script (`1.7`, `1.05`, `0.15`, `0.25` sans `fround`) : 0 avec des constantes float32. `cp32.cjs` est autonome
  (son « solveur » est une copie de l'ancien `cp.ts`) : avant 798 / 200 000 (tirage `Math.random`) ; branché sur
  le nouveau `calcBattlePower` 603, 0 avec ses constantes en float32.
- ✅ **Docs.** `docs/reference.md` et `wiki/Engine-Reference.md` (§ 1.4 sortie du composeur, § 1.5 quatre buckets
  et CHC bornée, § 2.1 tableau des couches et SPD, § 2.2 float32 et ordre de la somme, § 2.3 CHC, table des tests) ;
  `docs/solver.md` et `wiki/Solver.md` (crit-cap sur `critRateUncapped`, CP et CHC bornée).
- ✅ **Vérifié.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer, sans erreur). `npm test` : core
  « Tests 156 passed (156) », desktop « Tests 157 passed (157) », renderer « Tests 544 passed (544) ». `npm run
  lint` : « ✖ 28 problems (0 errors, 28 warnings) », les deux de `BuildsScreen.tsx` préexistants (lignes non
  modifiées par le lot).
- ⏳ **Sevih — en jeu.** Un héros à Skill_8 SPD (Claire, Faenan, Delta…) en 4P Vitesse : la fiche montre la
  vitesse du solveur ; une CP de build comparée à celle du jeu (le ±1 occasionnel doit avoir disparu).
- ⏳ **Hors lot, vu en passant.** Les perturbations de `dmgTickGains` / `cpStatWeights` ajoutent un pas à la CHC
  déjà bornée sans la reborner (`{ ...cur, critRate: cur.critRate + pas }`) : sans effet sur la CP ni sur `pCrit`
  (bornés en aval), mais le `crc` secondaire de Regina voit 102 au cap dans le panneau « DMG per 1 % ».

### 🧹 Moteur et Builder — les mineurs de la revue : tri, variantes, erreurs, sets cassés, épinglage, recos, en-tête, cycles (2026-10-19)
- ✅ **Pourquoi.** Item « Mineurs moteur / Builder (revue) » de `docs/todo.md` (revue du 09/10, revérifié dans le code
  le 18/10). Huit points indépendants, traités dans l'ordre ; tous vérifiés réels avant correction (aucun n'était
  déjà juste), le neuvième (`buildAdvice` et le 5e emplacement de gemme des talismans 4★/5★) reste hors lot.
- ✅ **1. Score non arrondi comme clé de tri.** `computeScore` (`ratings.ts`) rendait `Math.round(total)` : deux
  builds à quelques dixièmes tombaient ex aequo et sortaient dans l'ordre d'arrivée au tas, qui dépend du découpage
  entre workers. Il rend le total brut ; la table (`ResultRow`) et la bibliothèque (sous-titre des builds sauvés)
  l'arrondissent à l'affichage. Un ordre unique, `compareBuilds` (`engine.ts`) : objectif (score / CP, un CP nul en
  dernier) puis `pieceUids` élément par élément ; lu par `TopKHeap` (comparaisons du tas et `toSorted`) et par le tri
  final de l'orchestrateur (qui prenait `cp ?? 0` / `score` sans départage). Le filtre de bande `score` compare
  désormais la valeur brute, comme les autres ratings. Les builds sauvés avant gardent leur score entier.
- ✅ **2. Variantes de talisman réduites par worker.** `collapseTalismanVariants` ne jouait qu'à la fusion : le top-K
  d'un worker pouvait se remplir d'un même jeu de six pièces × talismans et perdre des candidats distincts.
  `TopKHeap` prend un plafond `variantsKept` (0 par défaut, `solveChunk` passe `TALISMAN_VARIANTS_KEPT` = 3, constante
  déplacée de l'orchestrateur vers `engine.ts`, une seule valeur pour les deux passages) : un build dont la signature
  (`variantSignature`, partagée avec le collapse) a déjà 3 entrées ne remplace que la pire d'entre elles (entrées
  indexées par position dans le tas, remplacement en place). La signature n'est construite qu'une fois le build
  admis face à la racine, donc rien de plus sur le rejet courant. Le collapse à la fusion reste pour une signature
  répartie sur plusieurs workers (talisman pris comme axe de partition). Même résultat quand rien n'était perdu.
- ✅ **3. Erreur d'un worker.** `onerror` et le message `error` appelaient `onError` puis `cancel()`, qui flushait :
  `onResult` livrait les builds des workers déjà finis, affichés sous la bannière rouge comme s'ils couvraient toute
  la recherche. Nouveau `fail()` privé (`orchestrator.ts`) : stoppe les workers, rend la suite périmée (`solveId`),
  vide le tampon, `onError` seul. Le Builder vide aussi la table et la sélection dans `onError`. Le `cancel()` de
  l'utilisateur garde son flush partiel.
- ✅ **4. `allowBrokenSets=false` + Top% à 0 build.** Cause : l'élagage Top% protège un membre par set requis, pas les
  sets « formables » qui permettent de compléter les emplacements libres ; aucune pièce gardée ne s'apparie et chaque
  loadout armor tombe à la feuille boots, sans slot vide donc sans `emptyReason`. `solveChunk` compte ces rejets
  (`brokenSetsRejected`, rejets dus à la seule règle des sets complets), le worker le poste, l'orchestrateur le somme
  et, sur un solve complet vide sans aucune combinaison atteinte, passe la cause `"brokenSets"`
  (`SolveEmptyCause`, `types.ts`) en 5e argument d'`onResult`. La table l'affiche à côté d'`emptyReason` (qui reste
  prioritaire) : « No builds — no armor combination completes its sets with “Allow broken sets” off. Turn it on, or
  raise Top % so more set pieces stay in the pools. » Le changement visuel est ce seul état vide.
- ✅ **5. SOLVE CP avec priorité.** L'épinglage de la pièce équipée par slot ne jouait que dans la branche CP sans
  priorité ; avec une priorité, la pièce actuelle pouvait sortir du budget et le solve rendre moins que le CP porté.
  `pinOf(slot)` est hissé avant les branches et passé aux deux branches en SOLVE CP ; SOLVE (Score) n'épingle rien.
- ✅ **6. Clés `mainStat` des recos.** `mainPicksForSlot` (`translateReco.ts`) écarte une clé absente du registre des
  stats (`STAT_TO_PRIORITY`, toutes les clés de roll) et le signale dans `warnings`
  (`Weapon: "…" — unknown main stat "…" — skipped.`) ; un slot dont aucune clé n'est connue reste ouvert au lieu
  d'être réduit à rien.
- ✅ **7. En-tête « N slots change ».** Il lisait `selectedBuild.upg`, figé au solve ; après Equip l'inventaire relu
  dit 0 mais l'en-tête gardait l'ancien nombre. Il lit `equipPlan.moving` (`buildDiff` sur l'inventaire courant, la
  règle d'Equip et du bandeau).
- ✅ **8. Cycles de `plan.ts`.** Kahn s'arrête sur un cycle et sur tout ce qui en dépend ; tout le reste était marqué
  cyclique. Les restes passent par Tarjan (`stronglyConnected`) : seuls les membres d'une composante de plus d'une
  entrée sont `cyclic`, et les composantes s'ordonnent entre elles (Kahn sur le graphe condensé, départage par la
  position de leur premier membre), donc une entrée qui attend un cycle vient juste après lui. Rien ne change pour
  les entrées que Kahn émettait déjà.
- ✅ **Docs.** `docs/solver.md` / `wiki/Solver.md` (score non arrondi, départage et plafond de variantes au tas, cause
  `"brokenSets"`, erreur sans résultats partiels, pin en SOLVE CP avec priorité, en-tête relu, état vide de la
  table), `docs/reference.md` / `wiki/Engine-Reference.md` (formule du Score sans `round`, pin des branches 1 et 2,
  lignes des tests worklist et translateReco).
- ✅ **Tests** (un par point, chacun rouge sans son correctif) : `solver.test.ts` (score non arrondi ; ex aequo
  ordonnés par `pieceUids` quel que soit l'ordre de push ; `compareBuilds` ; tas plafonné : une combinaison distincte
  survit au top-K, une meilleure variante remplace la pire de sa signature, même résultat que tas libre + collapse
  quand rien n'est perdu), `solveChunk.test.ts` (`brokenSetsRejected` sur quatre sets sans paire, et 16 − 8 sur A/B),
  `orchestratorFailure.test.ts` nouveau (pool de faux workers, précalcul stubbé : `error` puis `onerror` sans
  `onResult` ni résultat tardif, `cancel()` flushe encore, cause `"brokenSets"` posée ou non), `cpPin.test.ts` nouveau
  (contrat réel, Top% 1 : la pièce portée survit en CP avec et sans priorité, pas en Score ; un plafond de stat
  neutralise l'élagage de dominance, qui retire à bon droit une pièce dominée), `translateReco.test.ts` (clé inconnue
  écartée et signalée, slot laissé ouvert), `buildDiff.test.ts` (0 slot changé sur l'inventaire relu après Equip),
  `worklistPlan.test.ts` (cycle a↔b plus c qui attend a : `cyclic` = {a, b}, ordre a, b, c).
  `npm run typecheck` : dernière ligne `> tsc --noEmit` (sans erreur) ; `npm test` : `Tests  530 passed (530)` côté
  renderer (core 154, desktop 157) ; `npm run lint` : `0 errors and 1 warning potentially fixable with the --fix
  option.` (28 avertissements, les mêmes qu'avant le lot).
- ⏳ **Vu en passant, laissé.** La colonne `upg` de la table et l'`upg` de l'entrée « + Worklist » lisent encore
  l'`upg` du solve, périmé après Equip comme l'était l'en-tête. La cause du point 4 (l'élagage Top% ne protège pas les
  sets formables quand les sets cassés sont refusés) est expliquée à l'écran, pas corrigée. Les compteurs de tests de
  `docs/reference.md` étaient déjà périmés, non recomptés.
- ⏳ **À voir en jeu par Sevih.** Un solve « Allow broken sets » off à Top% bas qui rend 0 build affiche le nouveau
  message ; après Equip, l'en-tête du build sélectionné tombe à « 0 slots change ».

### 💎 Gemmes en SOLVE CP allouées par apport de CP (M8), un seul allocateur (2026-10-19)
- ✅ **Pourquoi.** M8 de `docs/todo.md` (revue 2026-10, chiffres « non relancés »). En SOLVE CP sans priorité, les
  gemmes étaient prises dans l'ordre des poids CP linéaires (`cpStatWeights` : un bump `ROLL_NORMS` par stat, l'ATK %
  pesé sur un bump d'ATK plat), alors que le CP n'est pas linéaire (l'ATK compose, le CHC plafonne). Et
  `allocateGems` / `aggregateGemDelta` refaisaient le même parcours de `pickOrder`, appelés l'un après l'autre par
  variant dans `prepareContext`. Rejeu du script `t8` de la revue (Ame, 2000065, cinq copies de sept gemmes lv6),
  après G2 : **avant** `greedy delta {"pct":{"dmgReduce":24}} CP 34643` contre `optimum {"atkPct":12,"dmgReduce":9.6}
  CP 35044` ; même écart sur 2000001 (27 869 / 27 968) et 2000110 (31 641 / 31 735). L'écart n'avait pas bougé.
- ✅ **Un seul allocateur.** `allocateGems` rend `{ alloc, delta }` (`GemAllocation`, ex-`CappedAllocation`) : c'est
  `allocateGemsCapped` sans plafond (CHC courant à −∞), même parcours, même `null` sans gemme ni emplacement.
  `aggregateGemDelta` est supprimé ; `engine.ts` fait un appel par nombre d'emplacements du talisman et range les deux
  moitiés dans `gemAllocByTalismanSlots` / `gemDeltaByTalismanSlots`.
- ✅ **Par CP marginal.** `allocateGemsByCp(scored, ts, ee, cpOf)` (`gems.ts`) : gemme par gemme, celle qui monte
  le plus le CP de la composition de référence avec les gemmes déjà posées, réévalué à chaque pas (plafond CHC
  compris, puisque c'est le vrai calcul du CP). Référence = celle qui notait déjà les gemmes : le build équipé du
  héros (`equipped`, son évaluateur CP et son talisman, hissés dans `prepareContext` et partagés avec
  `cpStatWeights`), composé avec le delta en cours. Candidates = `pickOrder` (pas de priorité négative, pas de
  remplissage sous un `max`), chaque id pesé une fois par pas, égalité → ordre de `pickOrder` ; une gemme sans apport
  de CP n'est posée qu'une fois les utiles épuisées, dans l'ordre de `pickOrder`. Branché seulement en SOLVE CP sans
  priorité (là où l'ordre venait des poids CP) ; une priorité explicite garde l'allocation par priorité, comme le
  disait déjà le code. Le coût reste par solve : (emplacements × ids distincts) compositions par variant.
  `allocateGemsReachingCap` et l'anti-overshoot `allocateGemsCapped` (`CRC_OVERSHOOT_CEIL`) ne bougent pas.
- ✅ **Après.** `t8` : `greedy delta {"pct":{"dmgReduce":9.6,"atkPct":12}} CP 35044` = l'optimum ; 2000001 → 27 968,
  2000110 → 31 735, les deux à l'optimum aussi. Temps : `solveChunk.test.ts` / `cpPrune.test.ts` inchangés (solve CP
  à 1 ms avant et après ; ils montent leur contexte à la main, sans `prepareContext`) ; `prepareContext` du cas `t8`
  (moyenne sur 200) 0,06 → 0,10 ms.
- ✅ **Tests.** `apps/renderer/test/gemFill.test.ts`, nouveau bloc « SOLVE CP without priority — gems by marginal
  CP » sur le contrat réel de `data/derived` : le cas de `t8` (inventaire construit, Ame) → CP de l'allocation égal au
  meilleur des 462 multiensembles de 5 gemmes énumérés, soit 3 ATK % + 2 réduction de dégâts (les 35 044 de la revue,
  composés là au niveau 100 9★ ; la composition du moteur donne d'autres totaux, même optimum) ; CHC à 94 % avant
  gemmes → `[CHC, CHC, DEF %, CHC, CHC]` (deux gemmes crit atteignent le plafond, la DEF % passe avant les crit
  inutiles ; l'ancien ordre posait cinq crit et laissait la DEF %). Tests d'`allocateGems` / delta de `solver.test.ts`
  et `gemFill.test.ts` passés sur la nouvelle forme. `npm run typecheck` → `> tsc --noEmit` ; `npm test` →
  `Duration  1.78s (transform 2.50s, setup 0ms, import 4.34s, tests 2.05s, environment 4ms)` (512 tests renderer) ;
  `npm run lint` → `0 errors and 1 warning potentially fixable with the --fix option.` (28 avertissements, les mêmes
  qu'avant).
- ✅ **Docs.** `docs/solver.md` § 5 et § priorité, `docs/reference.md` (pré-agrégation, fallback SOLVE CP),
  arborescences, et leurs miroirs `wiki/Solver.md` / `wiki/Engine-Reference.md`. M8 sorti de `docs/todo.md`.
- ⏳ **Laissé.** Le glouton n'est pas prouvé optimal en général (il l'est sur les trois héros de `t8`) ; l'anti-
  overshoot par combo (`allocateGemsCapped`, combo au-delà de 102 % de CHC) repasse par l'ordre de `pickOrder`, donc
  par les poids linéaires, comme demandé ; SOLVE CP avec priorité explicite inchangé. Côté Sevih : un SOLVE CP sans
  priorité sur un vrai compte, pour voir les gemmes proposées.

### 🔄 Synchro des données — cache complet vérifié, octets non JSON refusés, échecs d'écriture rapportés, une sync à la fois (2026-10-19)
- ✅ **Pourquoi.** Item « data-sync » de `docs/todo.md` (revue 2026-10), le reste laissé par le lot du mode CHECKOUT
  (`55798f5`, prérequis vérifié). Dans `apps/desktop/src/data-sync.ts` : `derivedReady` ne testait que
  `characters.json`, un cache à moitié présent passait pour prêt (`fresh`, repli `offline`) ; en REPO, `compact`
  rendait les octets bruts quand le parse échouait, donc une réponse 200 qui n'est pas du JSON (page d'erreur) était
  écrite telle quelle ; un `writeAtomic` qui levait sortait de `syncGameData` (docstring « Never throws ») et pouvait
  laisser `data/derived` à moitié écrit ; rien n'empêchait la sync manuelle (`/api/data/sync`) de chevaucher celle
  du lancement.
- ✅ **Cache complet.** `cacheComplete` : les 20 fichiers de `solver-files.json` (la liste unique du lot CHECKOUT)
  présents, sinon pas prêt — REPO ne répond plus `fresh` (ni au même SHA ni au même hash) et télécharge tout, hors
  ligne c'est `unavailable` au lieu d'`offline`. En CHECKOUT, la porte « même hash → `fresh` » exige aussi un cache
  complet (elle ne le testait pas du tout) ; rien d'autre du mode CHECKOUT n'a bougé.
- ✅ **Octets non JSON refusés (REPO).** Après le téléchargement, chaque table est parsée et recompactée avant toute
  écriture ; un échec → `refused()` « <fichier> downloaded from outerpedia is not valid JSON; keeping the cached
  data » (`unavailable` sans cache), rien d'écrit, SHA non enregistré. `version.json` passait déjà par
  `schemaRefusal`, qui refuse un corps illisible ; `compact` ne reçoit plus que ce corps-là.
- ✅ **Écriture en deux temps, échecs rapportés.** `commitFiles` remplace le `writeAtomic` local (les deux modes et
  la réécriture du tampon de version) : tous les corps en `.tmp` voisins d'abord, puis les renommages, `version.json`
  en dernier ; une erreur → les `.tmp` restants supprimés, « could not write <fichier> to the game data folder
  (<code>); keeping the cached data » par `refused()` (`unavailable` sans cache complet), SHA non enregistré, aucune
  exception. Un échec à l'étape `.tmp` laisse l'ancien cache entier ; un échec de renommage (rare : cible occupée)
  peut laisser des tables déjà remplacées, mais l'ancien `version.json` fait retenter la sync au lancement suivant.
- ✅ **Une sync à la fois.** `syncGameData` n'est plus `async` : il garde la promesse en cours (`inFlight`) et la
  rend telle quelle à un appel qui arrive pendant la sync (ses options ignorées, `force` compris), la relâche quand
  elle se règle ; un `.catch` final change toute exception restante (`mkdirSync`, `writeShaState`) en statut
  `error`, ce qui rend la docstring vraie.
- ✅ **Docs.** `docs/reference.md` § 3.1 et `wiki/Engine-Reference.md` : le mode repo refuse un artefact non JSON,
  le repli hors ligne exige un cache complet ; un paragraphe commun aux deux modes dit le cache complet, l'écriture
  en deux temps, le statut `error` et la sync unique. Item « data-sync » sorti de `docs/todo.md`, avec sa section
  « Revue 2026-10 — divers » restée vide.
- ✅ **Tests.** `apps/desktop/test/data-sync.test.ts` (réseau stubé ; `writeFileSync` de `node:fs` défaillant à la
  demande par `vi.mock`, un dossier en lecture seule n'étant pas portable sur la CI Windows) : cache sans
  `sets.json` → REPO au même hash `synced`, au même SHA `synced`, hors ligne `unavailable`, CHECKOUT au même hash
  `synced` ; une table servie en `<html>` (force ou non) → refus qui la nomme, toutes les tables, `version.json` et
  le SHA intacts, aucun `.tmp` ; `sets.json`, puis `version.json` (après toutes les tables) qui ne s'écrivent pas →
  `error` qui les nomme, ancien cache entier, aucun `.tmp` ; le tampon de version non réécrit → `error`, SHA non
  enregistré ; CHECKOUT, même règle ; sans cache et rien d'inscriptible → `unavailable`, dossier vide ; deux appels
  simultanés → même promesse, un seul appel à l'API GitHub et 19 tables téléchargées une fois ; le verrou relâché
  après. L'ancien test « a write failure mid-sync » (renommage bloqué par un dossier) attendait une exception : il
  attend désormais `error` nommant `trust-character.json`, l'ancien hash et aucun `.tmp`. Contre-épreuve :
  `derivedReady` remis sur `characters.json` seul et le verrou retiré → `Tests  5 failed | 91 passed (96)`, code
  restauré. `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer), sans erreur ; `npm test` : core
  `Tests  154 passed (154)`, desktop `Tests  157 passed (157)`, renderer `Tests  510 passed (510)` ;
  `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)`, aucun dans les fichiers touchés (`eslint` sur eux seuls :
  rien).
- ✅ **Repéré hors périmètre** (rien touché) : la graine du premier lancement (`apps/desktop/src/main.ts`) ne copie
  encore le `data/derived` embarqué que si `characters.json` manque — un cache à qui manque une autre table n'est
  pas réensemencé (la sync la retélécharge désormais, sauf hors ligne).
- ⏳ Sevih : rien ; le comportement visible ne change que sur un cache incomplet ou une écriture qui échoue.

### 🖥️ Bureau — écritures atomiques du serveur, `/api/*` inconnue en 404, `img-cache` revalidé (2026-10-19)
- ✅ **Pourquoi.** Item « Desktop » (`docs/todo.md`, revue 2026-10). Cinq écritures passaient par `writeFileSync`
  direct : un lecteur pouvait voir un fichier à moitié écrit (les stat-locks, `user_item.json` réécrit par Equip et
  relu aussitôt par l'app, la config BepInEx du plugin, le SHA suivi, le marqueur de préchargement des images). Une
  URL `/api/…` inconnue tombait dans le repli SPA (`server.ts` en prod, Vite en dev) et recevait `index.html` en 200.
  Une image du cache disque était servie pour toujours, jamais revalidée contre R2.
- ✅ **Écritures.** Nouveau `apps/desktop/src/atomic-write.ts` : `writeAtomic(file, data)` crée le dossier, écrit un
  `.tmp` voisin (pid + compteur) puis `renameSync` ; en cas d'échec le `.tmp` est supprimé et l'erreur relancée,
  l'ancien fichier intact. Sans Electron (Vite le charge). Utilisé par `api-handler.ts` (stat-locks, `user_item.json`),
  `steam-capture.ts` (`writePluginConfig`), `repo-source.ts` (`writeShaState`, qui crée désormais son dossier),
  `main.ts` (`prefetch.json`) et `img-cache.ts`, dont la copie locale disparaît. `data-sync.ts` garde la sienne (G23).
- ✅ **404.** Fin de `createApiHandler` : toute URL commençant par `/api/` non reconnue (route inconnue ou méthode non
  servie) répond 404 `{ "error": "unknown endpoint" }` en JSON et rend `true` ; prod et dev en même temps puisque les
  deux passent par ce handler. `/api` seul et les préfixes voisins (`/apix/…`) restent au repli SPA.
- ✅ **Revalidation d'`img-cache`.** Politique de la rédaction du lot : une image du cache disque plus vieille que
  7 jours (`REVALIDATE_AFTER_MS`, sur le mtime) est servie tout de suite depuis le cache, puis revalidée en
  arrière-plan par une requête conditionnelle — `If-None-Match` sur l'ETag gardé dans
  `<cacheDir>/image-etags/<rel>.etag` (hors de `images/`, donc jamais servi par `/img/*`), sinon `If-Modified-Since`
  sur le mtime. 304 → mtime rafraîchi ; 200 → image et ETag réécrits atomiquement ; erreur réseau ou autre statut
  (404 compris) → rien, l'image en cache reste servie. Une `Map` des revalidations en vol par fichier : jamais deux à
  la fois pour la même image. `fetchR2` rend l'ETag ; le premier téléchargement (`serveAndCache`) et le préchargement
  (`prefetchImages`) le stockent via `cacheImage`. Les sprites embarqués et le checkout local ne sont pas concernés.
  Docstring de la cascade, `docs/architecture.md` et `wiki/Architecture.md` mis à jour.
- ✅ **Tests.** `atomic-write.test.ts` (dossier créé et fichier complet sans `.tmp`, remplacement d'un fichier
  existant, échec du rename → erreur et pas de `.tmp`) ; `api-handler.test.ts` gagne le 404 JSON (route mal
  orthographiée, POST inconnu, méthode non servie, `/api/`) et la non-capture de `/api` et `/apix/…`, les routes de
  l'ancienne source émulateur passent de « repli » à 404, et l'écriture des stat-locks (fichier complet, pas de
  `.tmp`) ; `img-cache-revalidate.test.ts` (`fetch` stubé, `settleImgRevalidations` pour attendre l'arrière-plan) :
  frais → aucune requête, vieux + 304 (`If-None-Match`, mtime rafraîchi), vieux sans ETag → `If-Modified-Since`,
  vieux + 200 (ancien octet servi, cache et ETag réécrits, pas de `.tmp`, plus de revalidation ensuite), vieux +
  réseau en panne (servi, fichier et mtime inchangés), trois requêtes simultanées → une seule revalidation, ETag du
  premier fetch hors de `images/`. `npm run typecheck` → `> tsc --noEmit` sans erreur ; `npm test` → `Tests  154
  passed (154)`, `Tests  144 passed (144)`, `Tests  510 passed (510)` ; `npm run lint` → `✖ 28 problems (0 errors,
  28 warnings)` (aucun dans les fichiers du lot).
- ⏳ Rien pour Sevih au-delà de la release habituelle. Repéré hors périmètre : le repli `.png` → `.webp` met en cache
  sous le nom `.webp`, si bien qu'une requête `.png` suivante repasse par R2 (deux fetchs) au lieu de trouver le
  cache.

### 🔌 Plugin Steam en repli — `GiftList` sans `PVPStart`, écritures dans l'ordre d'arrivée, ré-import sur tous les fichiers lus (2026-10-19)
- ✅ **Pourquoi.** Item « Plugin Steam en repli » (`docs/todo.md`, revue 2026-10). Trois défauts : le repli par forme
  (`CaptureByShape`, quand le hook de chemin a été inliné) nommait `user_gift` tout objet portant `GiftList`, or la
  réponse de début de PvP en porte une aussi (celle de l'adversaire) → ses geas écrasaient ceux du joueur ; chaque
  capture partait par `ThreadPool.QueueUserWorkItem` puis prenait un verrou, sans garantie d'ordre (deux `/user/item`
  rapprochés pouvaient s'écrire dans le désordre, le plus ancien gagnant) ; le suiveur Steam ne ré-importait que sur
  le mtime de `user_item.json` alors que l'import lit aussi `user_character`, `user_gift`, `user_archive` (un niveau
  de héros ou de geas gagné sans nouvel inventaire n'était pas repris).
- ✅ **Forme.** Vérifié dans le client décompilé : à la profondeur 1, `GiftList` n'existe que dans `CWebRES_GiftInfo`
  (seul champ) et `CWebRES_PVPStart` (avec `TicketData`, `CharList`, `ItemList`, `MatchUserArchiveCompleteCount`,
  `Var1`…`Var5`) ; `CWebResponseBase`/`CWebResponseError` n'ajoutent que `status`, `code`, `message` ; les autres
  porteurs (`WSPvpMatchUserData`, `WSWorldBossRankingSaveDeckData`) sont imbriqués, donc invisibles au relevé des clés
  de premier niveau. `NameByShape` (`tools/capture-steam/src/Plugin.cs`) ne rend plus `user_gift` que pour `GiftList`
  sans aucune de `TicketData`/`CharList`/`ItemList`, commentaire qui nomme les deux classes.
- ✅ **Écritures.** `Sink` tient une `BlockingCollection<Action>` (net472) vidée par UN thread de fond
  (`Drain`, `IsBackground`) ; les hooks ne font qu'enfiler (capture par chemin, repli par forme, heartbeat initial),
  le verrou `Gate` et le `ThreadPool` disparaissent. Écriture atomique (`.tmp` + `File.Replace`) et dédoublonnage
  du repli (`LastHash`) inchangés.
- ✅ **Ré-import.** `captureStatus` (`apps/desktop/src/api-handler.ts`) renvoie `mtimes` (`user_item`,
  `user_character`, `user_gift`, `user_archive`, null si absent) en plus de `userItemMtime`, gardé pour la ligne
  « dernière capture » de Home (`HomeScreen.tsx`). `CaptureStatus` (`apps/renderer/src/capture.ts`) suit ;
  `snapshotFollower.ts` compare une clé des quatre mtimes et ré-importe quand l'une change, tant qu'un
  `user_item.json` existe (sans inventaire l'import n'a rien à charger ; son arrivée change la clé de toute façon).
- ✅ **Docs.** `tools/capture-steam/README.md` (repli `GiftList`, écrivain unique dans l'ordre d'arrivée) et
  `wiki/Capture-Pipeline.md` (idem + les quatre fichiers qui déclenchent le ré-import) ; pas de pendant dans `docs/`.
- ✅ **Tests.** `snapshotFollower.test.ts` gagne « `user_character` seul change → ré-import » et « rien ne change →
  pas de ré-import » ; `api-handler.test.ts` gagne les mtimes des quatre fichiers (`utimesSync`, absent → null) et
  le statut vide les inclut. `npm run typecheck` → `> tsc --noEmit` sans erreur ; `npm test` → `Tests  510 passed
  (510)` ; `npm run lint` → `✖ 28 problems (0 errors, 28 warnings)` (aucun dans les fichiers du lot) ;
  `npm run capture-steam:build` → `0 Erreur(s)`, `0 Avertissement(s)` (jeu et BepInEx présents sur le portable).
- ⏳ Sevih : test en jeu (une session avec un PvP lancé, `user_gift.json` garde ses geas — le repli ne sert que si
  le hook de chemin est inliné, donc vérifier surtout que la capture normale reste saine) ; le plugin reconstruit
  part avec la prochaine release (version du plugin inchangée, `0.1.0`).

### ⚡ Inventory — qualité et texte de recherche précalculés, un seul calcul de qualité (2026-10-19)
- ✅ **Pourquoi.** Items « Perf Inventory », « Optims mineures Inventory » (`[~]`, report « tant que le profilage ne
  le réclame pas » levé le 18/10) et puce qualité de « Duplications » (`docs/todo.md`). `matchesFilters`
  (`screens/InventoryScreen.tsx`) reconstruisait la chaîne de recherche et rappelait `computeQuality` pour chaque
  pièce à chaque frappe, la passe de disponibilité des chips le rappelait encore par pièce, et la règle de qualité
  existait en trois exemplaires : `computeQuality` de `design/GearDetail.tsx` (exporté), sa copie privée dans
  `design/ResultGearDetail.tsx`, `gearPieceQualityTier` de `lib/quality.ts` (filtre de qualité du solveur, Home).
- ✅ **Une règle.** `lib/quality.ts` gagne `qualityScore(slot, star, reforgeCount, ticks)` → `QualityScore`
  (`current`, `max`, `pct`, `tier`) ou null (talisman/EE, pièce sans sous-stats ou sans étoile ; cap 14 + 1 par
  reforge, paliers inchangés via `qualityTierFromScore`), et `gearPieceQuality(p)` qui l'applique à un `GearPiece`
  (ticks `s.ticks ?? 0`). `gearPieceQualityTier` garde sa signature et lit `gearPieceQuality`. Les deux
  `computeQuality` sont supprimés.
- ✅ **Précalcul.** `UiPiece` (`design/adapter.ts`) gagne `quality: QualityScore | null` et `searchText` (nom, slot,
  rareté, libellés des mains, clés des sous-stats, en minuscules — la composition de l'ancienne chaîne `hay`), remplis
  une fois par `toUiPiece`. `matchesFilters` lit `p.quality` et `p.searchText`, la passe de disponibilité lit
  `p.quality`, `GearDetailBody` et `ResultGearDetail` lisent `piece.quality`. Le tri de l'Inventory ne lit pas la
  qualité (étoiles, enhance/reforge/tier, sous-stat) : rien à y changer. Toutes les `UiPiece` sortent de
  `toUiPiece` (Inventory, Builds, Worklist, Builder, y compris les pièces projetées, adaptées après projection) : pas
  de qualité périmée possible. Une seule nuance théorique : l'ancien chemin UI comptait un tick absent pour 1
  (`lv = ticks ?? 1`), la règle unique pour 0 comme le solveur ; `parse.ts` pose `ticks` sur toute sous-stat, l'écart ne se
  produit donc pas. Liste « À NE PAS toucher (Inventory) » respectée (virtualisation, `charsByUid`, auto-prune,
  `memo` de `GearTile`, re-seed du draft intacts).
- ✅ **Mesure.** Banc jetable (non commité) sous vitest, 1 000 pièces synthétiques (8 slots, 4 sous-stats), chips
  de qualité Good/Excellent/Perfect actifs, sept frappes « c » → « critdmg » rejouées 400 fois : ancien
  `matchesFilters` (copie verbatim) 144 à 149 µs par passe de `filtered`, nouveau 23 à 27 µs (≈ ×6), même nombre de
  pièces retenues. Le coût passe dans `toUiPiece`, une fois par changement d'inventaire.
- ✅ **Tests.** Nouveau `apps/renderer/test/quality.test.ts` (7) : règle (talisman/EE → null, sans sous-stats ou
  sans étoile → null, paliers 50/70/85/100 %, cap relevé par les reforges), `gearPieceQualityTier` sur la même règle,
  `toUiPiece` (qualité et `searchText`), et égalité des trois anciens chemins (copies verbatim gardées dans le test)
  avec le nouveau sur chaque item de `data/derived/equipment.json` × 20 dispositions de ticks/reforges, plus une
  pièce 6★ ascendée construite à la main (21/23, Excellent).
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154,
  desktop 131, renderer 508 verts (501 + 7), dernière ligne `Duration 1.75s (transform 2.32s, setup 0ms, import
  4.29s, tests 1.99s, environment 4ms)` ; `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)`, dernière ligne
  ``0 errors and 1 warning potentially fixable with the `--fix` option.``, sortie 0, même total qu'avant le lot.
- ⏳ **À contrôler par Sevih.** Inventory : recherche (nom, slot, stat), chips de qualité et leur disponibilité, tri,
  panneau de détail (score et barre de qualité) ; carte de résultat du Builder (qualité). Laissé : `QUALITY_TONE`
  existe encore en deux copies (`GearDetail.tsx`, `ResultGearDetail.tsx`), hors du périmètre (règle de calcul
  seulement) ; la table des tests de `wiki/Engine-Reference.md` ne liste pas `quality.test.ts` (table partielle).

### 🐛 Builds, Settings, Home — stat-locks migrés et validés, Reset qui garde le tri, plus d'`alert`/`confirm`, une règle de workers (2026-10-19)
- ✅ **Pourquoi.** Items « Stat-locks (debug) : `renameLegacyStatKeys` non appliqué », « Reset (Builds) », « `window.alert` /
  `confirm` bloquants », « Casts JSON non validés », « `useMemo(…, [])` comme lire une fois » et puces Builds
  (stat-locks) / SettingsModal de « Effets de bord dans des updaters `setState` » (`docs/todo.md`). Le fichier
  `/api/stat-locks` était casté sans validation ni migration des clés : `data/stat-locks.json` (9 héros) porte encore
  `crc`, `chd`, `res`, `dmgRed`, donc les locks de taux crit, dégâts crit, résistance et réduction ne correspondaient
  jamais. Le debounce d'écriture était armé dans l'updater de `setLocksRaw` (doublé en StrictMode) ; Reset du filtre
  Builds repassait le tri par rang au tri par CP ; Settings bornait les workers aux cœurs et `resolveWorkerCount` à
  64 (deux règles) ; Settings ouvrait dix boîtes natives bloquantes ; `readManualFiles` prenait tout JSON portant
  `ItemList`/`CharList` sans vérifier que c'est une liste.
- ✅ **Stat-locks.** Nouveau `apps/renderer/src/lib/statLocks.ts` (pur) : `LockEntry`/`LocksMap` y déménagent et
  `parseStatLocks(data: unknown)` valide la lecture — hors objet → `{}` ; entrée non objet écartée ; entrée riche
  (`stats` présent) : `name`/`charId`/`level` gardés s'ils ont le bon type (sinon `"?"`/0/0) ; forme ancienne nue
  enveloppée comme avant ; dans les deux cas `renameLegacyStatKeys` puis seules les valeurs numériques finies
  restent, et une entrée sans aucun lock est écartée (l'app n'en écrit jamais : déverrouiller la dernière stat
  supprime l'uid). Dans `useStatLocks` (`screens/BuildsScreen.tsx`) : garde `alive` sur le `fetch` du montage, et
  `setLocks` résout l'updater contre une ref de la dernière carte puis appelle `setLocksRaw(next)` et arme le
  debounce hors de tout updater (un updater qui rend la même carte ne programme plus d'écriture). Le fichier n'est
  pas réécrit d'office : ses clés passent au nom canonique à la prochaine écriture (un lock basculé).
- ✅ **Reset (Builds).** `setF({ …, byRank: f.byRank })` : le Reset vide recherche, éléments, classes et filtre de
  locks, le tri choisi reste.
- ✅ **Workers.** `clampWorkerCount(n, cores = availableCores())` exportée par `lib/solver/orchestrator.ts` :
  [1, min(cœurs, 64)] ; `availableCores()` = `hardwareConcurrency`, 4 à défaut. `resolveWorkerCount` l'applique à
  l'override (une valeur persistée au-delà des cœurs, ex. 20 sur 8 cœurs, est ramenée à 8 — avant : 20) et au défaut
  (`cœurs − 1`) ; la saisie de Settings (`SolverPane`) l'applique aussi et lit les cœurs par `availableCores()`.
  `docs/architecture.md`, `docs/solver.md` et leurs miroirs `wiki/` le disent.
- ✅ **Settings sans boîte bloquante.** `SettingsModal` gagne une prop `onStatus` (l'App passe `setStatus`, seul
  changement de `App.tsx`) : échecs d'export, d'import, de wipe et de retrait du plugin, et compte rendu de l'import
  vont à la barre de status. La sync n'a plus de message propre : `syncGameData` de l'App écrivait déjà
  `describeDataSync` dans la barre. Les deux confirmations (Wipe captured data, Remove plugin) passent par
  `useConfirmClick` : le premier clic arme le bouton, libellé « Click again to confirm », un second clic dans les
  4 s (`CONFIRM_WINDOW_MS`) lance l'action, sinon il se désarme (minuteur nettoyé au démontage) — changement
  d'interface demandé. Gardes de démontage (`useMountedRef`, même forme que dans `WorklistScreen.tsx`) sur
  `setLoading` après le probe, `setWorking` après le retrait du plugin et `setSyncing` après la sync (la sync est
  remontée dans `SettingsModal`, `DataPane` reçoit `onSync`).
- ✅ **Import manuel.** `readManualFiles` (`data.ts`) vérifie `Array.isArray` sur `ItemList`/`CharList` et renvoie
  `<fichier>: ItemList is not a list` (resp. `CharList`), que l'App affiche déjà en « Manual import failed — … ».
- ✅ **HomeScreen.** Les compteurs de bibliothèque sont lus par `useState(() => …)` au lieu de `useMemo(…, [])`.
- ✅ **Tests (renderer +12).** `test/statLocks.test.ts` (6 : `crc`/`chd`/`res` → `critRate`/`critDmg`/`effRes` dans une
  entrée riche, forme nue migrée, clés canoniques intactes, seules les stats numériques finies, entrées écartées,
  fichier non objet) ; `test/workerCount.test.ts` (+5 : override au-delà des cœurs ramené, défaut plafonné à 64 sur
  256 cœurs, `clampWorkerCount` borné à [1, cœurs], plafond 64, lecture de `hardwareConcurrency`) — les cas « override
  20 sur 8 cœurs = 20 » et « 9999 sur 8 cœurs = 64 » deviennent 6/8 et 9999 sur 128 cœurs ; `test/manualImport.test.ts`
  (+1 : `ItemList` objet, `CharList` null).
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154,
  desktop 131, renderer 501 verts (489 + 12), dernière ligne `Duration 1.06s (transform 2.33s, setup 0ms, import
  4.19s, tests 674ms, environment 4ms)` ; `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)`, sortie 0, mêmes
  avertissements qu'avant dans chaque fichier touché (comparés par `git show HEAD:<fichier> | eslint --stdin`).
- ⏳ **À contrôler par Sevih.** Settings → Export / Import / Sync / Remove plugin / Wipe : aucune boîte bloquante, le
  double clic de Remove et Wipe, les messages dans la barre de status (elle reste derrière le fond flouté de la
  modale : lisible en la fermant) ; Reset du filtre Builds en tri par rang. Laissé : la table des tests de
  `docs/reference.md` / `wiki/Engine-Reference.md` (ligne `workerCount` mise à jour, mais le total « 300 tests » et
  les fichiers absents, dont `manualImport` et `statLocks`, datent d'avant) ; `data/stat-locks.json` garde ses clés
  anciennes jusqu'à la prochaine écriture.

### ⚡ App et Worklist — badges mémoïsés, `equippedByHero` calculé une fois, journal linéaire, persistance hors des updaters (2026-10-19)
- ✅ **Pourquoi.** Item « Perf render App » et puces App / WorklistScreen de « Effets de bord dans des updaters
  `setState` » (`docs/todo.md`). Chaque rendu de l'App (donc chaque ligne du journal d'installation du plugin)
  reparcourait `inv.gear` pour le badge Builds et `remainingChangeCount` ; `equippedByHero` était reconstruit quatre
  fois par changement d'inventaire (réconciliation, réservations du solveur, badge Worklist, `WorklistScreen`) ;
  `setLog((l) => [...l, line])` recopiait tout le journal à chaque ligne (O(n²)) ; trois écritures localStorage
  vivaient dans des updaters `setState`, que StrictMode exécute deux fois.
- ✅ **Une map par inventaire.** `const equipped = useMemo(() => equippedByHero(inv), [inv])` dans `App.tsx`, passée
  à `reconcileWorklist`, `worklistClaims` et `remainingChangeCount` (`lib/storage/worklist.ts`, nouveau paramètre
  `equipped` dont la valeur par défaut la reconstruit — mêmes appels qu'avant pour les tests ; type `EquippedByHero`
  exporté) et à `WorklistScreen` (prop `equipped`, son `useMemo` disparaît). Badge Builds = `equipped.size` (les clés
  sont exactement les `equippedBy` non vides que comptait l'ancien `Set`) ; badge Worklist = `worklistRemaining`,
  `useMemo` sur `[worklist, inv, equipped]`.
- ✅ **Journal.** `pushLog` empile les lignes dans une ref et programme un seul `requestAnimationFrame` qui les verse
  d'un bloc (`setLog((l) => l.concat(batch))`) : au plus une mise à jour par frame, mêmes lignes dans le même ordre
  (y compris la ligne `[client] …` d'une erreur réseau). `clearLog` annule la frame en attente et vide le tampon au
  lancement d'une installation ; la frame est aussi annulée au démontage. `LogView` reçoit toujours un nouveau
  tableau à chaque lot, son défilement automatique ne change pas.
- ✅ **Persistance.** Petit hook local `usePersistOnChange(value, persist)` : écriture dans un effet quand la valeur
  change, la ref partant de la valeur chargée — rien n'est écrit au montage, ni deux fois en StrictMode. Les updaters
  deviennent purs : `toggleExclude` = `toggleExcludedPiece(prev, uid)` (identité stable conservée), ajout depuis le
  Builder = `[entry, ...prev]`, réconciliation = `reconcileWorklist(prev, inv, equipped).next` (même référence quand
  rien n'est appliqué, donc ni rendu ni écriture), et `WorklistScreen` reçoit `setWorklist` en `onChange` à la place
  de `commitWorklist`. Mêmes clés (`gs.worklist`, `gs.solver.excludedPieces`), mêmes données.
- ✅ **Garde de démontage.** `useMountedRef` dans `WorklistScreen.tsx` ; après `await equipAssignments(…)` (Apply all)
  et `await equipPieces(…)` (Apply locally d'une carte), `onAfterApply()` part toujours si l'écriture a réussi (le
  snapshot est réécrit même si l'utilisateur a changé d'onglet, l'App doit réimporter), puis l'état local
  (`applying`, message d'erreur) n'est touché que si le composant est encore monté — cas courant pour une carte : la
  réconciliation qui suit l'application la retire.
- ✅ **Tests (`apps/renderer/test/worklistPlan.test.ts`, +4).** Les trois fonctions donnent le même résultat avec la
  map passée et sans, sur un inventaire avec pièces équipées, un inventaire vide et `null` ; un cas vérifie qu'elles
  lisent bien la map fournie (réconciliation, réservations, compte, et une map vide qui fait tout recompter).
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154,
  desktop 131, renderer 489 verts (485 + 4), dernière ligne `Duration 1.03s (transform 2.24s, setup 0ms, import
  3.94s, tests 672ms, environment 5ms)` ; `npm run lint` : `✖ 28 problems (0 errors, 28 warnings)`, sortie 0 (20
  avant). Les huit nouveaux sont tous sur `App.tsx` : avant ce lot le compilateur React abandonnait l'analyse du
  composant (seule la directive `eslint-disable` inutilisée de l'effet de synchro au démarrage remontait) ; il va
  maintenant au bout et signale sept `react-hooks/refs` sur du code inchangé (`refreshRef.current = …`,
  `followerRef.current` lu au rendu, `builderMounted.current` dans le JSX) et un `set-state-in-effect` sur l'effet de
  réconciliation, qui appelait déjà `setWorklist` dans un effet avant ce lot.
- ⏳ **Sevih contrôle** : Install plugin (journal qui défile, compteur « Show log (n) », lignes complètes à la fin),
  exclusion d'une pièce (droit-clic dans Inventory, survit au rechargement), ajout d'une entrée depuis le Builder puis
  Apply locally / Apply all dans la Worklist (badge, entrée retirée, pas d'avertissement React en console). Les
  avertissements `react-hooks/refs` de l'App sont hors périmètre (motifs de ref pendant le rendu à revoir à part).

### ⚡ Builder — filtres par héros lus une fois, progression isolée du rendu, diff build/équipement partagé (2026-10-19)
- ✅ **Pourquoi.** Items « Perf render Builder », puce « slot changé » de « Duplications » et puces Builder de « Effets
  de bord » (`docs/todo.md`). Pendant un solve, chaque tick de progression (~10/s, throttle de l'orchestrateur)
  re-rendait tout l'écran : `useRef(loadHeroFilters())` relisait et re-parsait sessionStorage à chaque rendu,
  `DmgPer1PctPanel` recalculait `dmgTickGains`, alors que seul le pied lit P / S. « Slot changé » était défini à trois
  endroits (`equipPlan`, `addToWorklist`, `pieceBySlot` du bandeau) avec trois règles.
- ✅ **Filtres par héros.** `const [initialHeroFilters] = useState(loadHeroFilters)` : une seule lecture au montage ;
  `heroFiltersRef` part de cette valeur et l'init paresseuse du reducer la lit (plus la ref pendant le rendu). Le
  changement de héros ne change pas (même `snapshotOnHeroSwitch`, même map mutée dans l'effet).
- ✅ **Progression.** `solveProgress` disparaît de l'état de l'écran : P / S passent par un petit store
  (`createSolveCountsStore`, `get`/`set`/`subscribe`, `set` sans effet si les compteurs n'ont pas bougé) que seul
  `FilterFooter` lit par `useSyncExternalStore` ; `livePoolSizes` reste un état de l'écran (bannière `emptyReason`,
  garde-fou `cartesianEstimate`) — l'orchestrateur renvoie le même objet à chaque tick, React n'y re-rend rien.
  `resetSolveProgress` (stable, `useCallback`) remplace les quatre remises à zéro. `DmgPer1PctPanel` mémoïse ses gains
  sur `comp` (calcul sorti dans `dmgPer1PctGains`, inchangé). **Mesure** (banc temporaire retiré avant le commit :
  `BuilderScreen` monté sous happy-dom, orchestrateur simulé, 50 appels `onProgress` après un clic sur Solve, compteur
  de rendus par composant) : avant 50 rendus de l'écran, 50 de `DmgPer1PctPanel`, 50 du pied ; après 2 rendus de
  l'écran (arrivée des `poolSizes`), 1 du panneau, 51 du pied.
- ✅ **`diffBuildVsLoadout` (`apps/renderer/src/lib/buildDiff.ts`, pure).** Pour chaque pièce du build : emplacement,
  pièce proposée, pièce portée par le héros à cet emplacement, `changed` = la règle de `upg` du moteur
  (`finalizeBuilds` : la pièce n'est pas équipée sur le héros aujourd'hui — `equippedBy` physique, pas les réservations
  Worklist). L'écran la calcule une fois (`buildDiff`, mémoïsé) ; `equipPlan` (moving / steal), `addToWorklist`
  (changements poussés, pièce remplacée) et le bandeau (pièce par emplacement, au lieu de son propre parcours de
  `pieceUids`) la lisent ; `currentLoadout` disparaît. **Divergences relevées** : aucune sur un cas réel — une pièce
  équipée sur le héros est forcément à son propre emplacement, donc `currentLoadout.get(slot)?.uid === uid` et
  `equippedBy === héros` disent la même chose, et une pièce réservée par la Worklist n'entre dans aucune des règles
  (toutes lisent l'`equippedBy` physique). Restent deux écarts théoriques avec le moteur : une pièce sans emplacement
  (l'ancien `equipPlan` la comptait, `addToWorklist` non ; le moteur ne peut pas la placer dans un build) et un uid
  absent de l'inventaire courant (build sauvegardé après la vente d'une pièce : `upg` le compte, la fonction l'ignore
  comme l'ancien `equipPlan`, rien à équiper).
- ✅ **Timers et effets.** « Added ✓ » de + Worklist et « Copied » de `CopyDebugButton` repassent à faux par un effet
  sur leur état, nettoyé au démontage. `filtersRef` et `selectedUidRef` sont synchronisés dans un `useLayoutEffect` :
  tous les effets de layout d'un commit passent avant ses effets passifs, donc l'effet de changement de héros lit
  toujours les filtres du rendu qui a changé de héros (ceux du héros sortant) — rien à garder pendant le rendu.
  `onClose` stables : `closeRecoPicker` (`useCallback`) pour `RecoBuildPicker`, `close` dans `EquipBuildButton` pour
  `EquipConfirm` ; leurs écouteurs Échap ne se réabonnent plus à chaque rendu.
- ✅ **Tests (`apps/renderer/test/buildDiff.test.ts`, 6).** Pièce déjà portée (inchangée, portée = elle-même), pièce
  portée par un autre héros (changée, pièce remplacée nommée, `equippedBy` de l'autre), emplacement vide, talisman et
  EE (clés `ooparts` / `exclusive`), nombre de `changed` égal au `upg` du moteur sur un build complet de 8, uid absent
  ignoré.
- ✅ **Docs suivies.** `docs/solver.md` / `wiki/Solver.md` (§ bandeau, « Diff par slot ») : pièce proposée, portée et
  « slot changé » viennent de `diffBuildVsLoadout`, plus de `currentLoadout`.
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154,
  desktop 131, renderer 485 verts (479 + 6), dernière ligne `Duration 1.03s (transform 2.54s, setup 0ms, import
  4.21s, tests 636ms, environment 4ms)` ; `npm run lint` : `✖ 20 problems (0 errors, 20 warnings)`, sortie 0 (24
  avant). Sur `BuilderScreen.tsx`, 11 → 7 : les trois `react-hooks/refs` (ref lue par l'init du reducer, `filtersRef`
  et `selectedUidRef` écrits pendant le rendu) et la directive `eslint-disable` inutilisée de l'effet d'estimation
  (désormais utile, `getOrchestrator` y lit le store) disparaissent ; restent cinq `set-state-in-effect`, le
  `react-hooks/refs` de `useClickOutside` et `incompatible-library` (TanStack Virtual).
- ⏳ **Sevih contrôle** : solve (P / S qui défilent dans le pied, bannière et garde-fou), Equip, + Worklist (« Added ✓ »
  puis retour), changement de héros pendant et après un solve (filtres du héros sortant gardés, entrant restaurés).
- ⏳ **Hors périmètre, vu en passant.** `useClickOutside` écrit `cb.current` pendant le rendu (même motif, non listé) ;
  dans `docs/solver.md` / `wiki/Solver.md`, le « liseré cyan + `← <pièce remplacée>` » du bandeau ne correspond plus
  aux cartes façon Inventaire (`ResultItemDetail`, depuis `aec694e`) ; l'en-tête `N slots change` lit `build.upg`,
  figé au solve (après un Equip et le ré-import, il garde l'ancien compte alors que les boutons passent à 0).

### 🎛️ Builder — filtres du solveur dans `lib`, `mergePreset` cohérent, `emptyReason` juste (2026-10-19)
- ✅ **Pourquoi.** Items « Dépendance inversée `lib → screens` », « `mergePreset` peut rendre les filtres
  contradictoires » et « `emptyReason` accuse l'EE » de l'audit (`docs/todo.md`). `filterPresets.ts` et
  `heroFilters.ts` importaient `SolverFilters` depuis l'écran de 4 600 lignes, où vivait un reducer sans aucun test ;
  une reco appliquée sur un set exclu le rendait requis ET exclu (0 build sans explication) ; un héros sans EE lisait
  « Exclusive: 0 pieces after filters » alors que le solve tourne sans EE.
- ✅ **Déplacement (`apps/renderer/src/lib/solver/builderFilters.ts`).** `SolverOptions`, `MinMax`, `SetChipReach`,
  `SolverFilters`, `ChipState`, `nextChipState`, `nextPlanCount`, `buildSolveFilters`, `INITIAL_FILTERS`,
  `SolverAction` et `solverFiltersReducer` sortent de `screens/BuilderScreen.tsx` tels quels (commentaires compris),
  exportés ; un en-tête de module en plus. `BuilderScreen.tsx`, `lib/storage/filterPresets.ts`,
  `lib/storage/heroFilters.ts` et `test/heroFilters.test.ts` (chemin d'import seul) l'importent ;
  `git grep -n "screens/" apps/renderer/src/lib` est vide. `SetChipState` et l'en-tête des chips restent dans l'écran
  (types de rendu). Le module importe `SlotId` de `design/tokens.ts`, comme `lib/buildAdvice.ts` déjà.
- ✅ **`mergePreset`.** Retire des `excludedSets` tout set présent dans les nouveaux plans de la reco (l'intention de la
  reco prime) ; les autres exclusions restent ; la docstring de l'action le dit.
- ✅ **`emptyReason` / table vide.** `emptyReason` ignore le slot `exclusive` (`engine.ts` pose `hit: ee ? 1 : 0`).
  `ResultsTable` reçoit `filteredOut` (des builds existent mais le « Filter » client n'en garde aucun) et affiche alors
  « No build passes the current filter. » au lieu de « Pick a hero and click SOLVE… », même style que ce dernier —
  le seul changement d'interface du lot.
- ✅ **Tests (`apps/renderer/test/builderFilters.test.ts`, 8).** `mergePreset` (set exclu puis requis → plus exclu,
  exclusion hors plans gardée ; mains d'un autre emplacement gardés, weapon remplacé ; reco sans plans → un plan vide
  et exclusions intactes) ; `cycleSetInPlan` (0 → 2 → 4 → 0, palier que l'inventaire ne peut pas former sauté, palier
  qui déborderait les 4 emplacements sauté) ; `resetAll` ; `loadPreset`. `filterPresets.test.ts` et
  `heroFilters.test.ts` verts sans retouche de fond.
- ✅ **Docs suivies.** `docs/solver.md`/`wiki/Solver.md` (arbre, § 4 « Les panneaux », état vide de la table) et
  `docs/reference.md`/`wiki/Engine-Reference.md` (arbre) placent le reducer dans `lib/solver/builderFilters.ts`.
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154,
  desktop 131, renderer 479 verts (471 + 8), dernière ligne `Duration 1.04s (transform 2.47s, setup 0ms, import
  4.08s, tests 638ms, environment 5ms)` ; `npm run lint` : `✖ 24 problems (0 errors, 24 warnings)`, sortie 0, les
  mêmes 24 qu'avant le lot (aucun dans le nouveau module). `git diff --stat` : `BuilderScreen.tsx` −300/+16, le gros du
  diff est le déplacement.
- ✅ **Hors périmètre, constaté.** L'arbre de `docs/solver.md` n'a pas la ligne `setPlans.ts` que `wiki/Solver.md` a.
- ⏳ **Sevih.** Contrôle à l'écran : un héros sans EE ne voit plus « Exclusive: 0 pieces » ; une reco appliquée sur un
  set exclu le rend requis ; un « Filter » qui vide la table affiche « No build passes the current filter. ».

### 🧹 Nettoyage — code mort, commentaires vers outerpedia-v2, `trust-buffs.json` plus chargé, `InvenType` retiré (2026-10-19)
- ✅ **Pourquoi.** Items « Code mort » et « Commentaires morts vers outerpedia-v2 » de l'audit, « `trust-buffs.json`
  chargé, jamais appliqué » et sa phrase dans « Règles du jeu recopiées à la main », puce `InvenType` de « Desktop »
  (`docs/todo.md`). Chaque symbole n'avait plus que sa définition ; aucun changement de comportement ni visuel.
- ✅ **Code mort retiré.** `addWorklistEntry`/`removeWorklistEntry`/`toggleWorklistChange`
  (`lib/storage/worklist.ts`, réimplémentés inline dans `App.tsx` et `WorklistScreen.tsx`) ; la valeur `"capture"` de
  `DebugFlag` (`lib/log.ts`, plus aucun `debug("capture", …)` depuis le retrait de l'émulateur) ; `equipPiece` et
  `unequipPiece` (`equip.ts`, l'import de `unequipItem` et sa mention dans l'en-tête suivent ; `equipPieces` et
  `equipAssignments` restent) ; `toIconPiece` (`design/adapter.ts`, les commentaires de `adapter.ts` et
  `EquipmentIcon.tsx` parlent d'un IconPiece construit inline) ; `statColor` (`design/tokens.ts`) ;
  `loadHeroPriority`/`persistHeroPriority` (`lib/storage/heroPriority.ts`, App passe par
  `usePersistedState(HERO_PRIORITY_KEY)`) ; l'option `allowZeroPriority` de `scoreGemPool` (`lib/solver/gems.ts`,
  `useRawFallback` et le `allowZeroPriority: false` explicite de `engine.ts` avec : SOLVE CP passe déjà les poids
  `cpStatWeights` en priorité).
- ✅ **`GearCard` (`screens/BuilderScreen.tsx`).** Les props « reserved for pimp » (`recommendedGems`, `reforged`,
  `reforgeMode`, `equippedSelf`, `equippedOther`, `hasEquipInfo`, `changed`, `replacesName`) sortent du type et de
  l'appel ; en cascade dans `BottomGearBand`, les locaux qui ne servaient qu'à elles (`equippedSelf`, `equippedOther`,
  `changed`, `replacesName`), les champs `reforged`/`currentPiece`/`changed` de `pieceBySlot` et les props `selfUid` et
  `currentLoadout` de la bande (le `currentLoadout` du Builder reste, `addToWorklist` le lit ; son commentaire ne renvoie plus à « l'accent de la bande »). `recommendedGems` reste un
  local : il habille toujours la pièce du talisman et de l'EE (`pieceForCard`). Le docstring « STEP 1 … pimp passes »
  sort. Conséquence : le « slot changé » de `pieceBySlot` n'existait que pour ces props, l'item « Duplications » de
  `docs/todo.md` passe de 3 à 2 définitions (`equipPlan`, `addToWorklist`).
- ✅ **Tests `allowZeroPriority`** (`apps/renderer/test/solver.test.ts`). « priority empty + allowZeroPriority=true → raw
  value/norm » supprimé (ne testait que l'option) ; « allowZeroPriority ignored when priority is non-empty » réécrit sans
  l'option (« a stat the non-empty priority leaves out scores 0 ») ; « end-to-end: SOLVE CP without priority yields a
  non-null delta » réécrit sur le chemin réel, une priorité en forme de poids CP (`{ atk: 1, dmgUp: 1 }`) ; les poids
  eux-mêmes sont couverts par `cpPrune.test.ts` (`cpStatWeights`). Un test de moins au total.
- ✅ **Commentaires outerpedia-v2.** Référence remplacée par la source actuelle du checkout `../outerpedia` quand elle
  existe : `design/EquipmentIcon.tsx` (tuile → `src/components/equipment/EquipmentIcon.tsx`, portrait →
  `src/components/character/CharacterPortrait.tsx`), `design/GameText.tsx` (`src/components/ui/GameText.tsx`),
  `design/Shell.tsx` (`data/generated/game-version.json`, l'URL de `game-version.ts`), `screens/BuilderScreen.tsx`
  (abréviations de `src/lib/stats.ts`), `packages/core/src/gamedata.ts` (`armorSetIcon` et `p2_desc` : datagen depuis sa
  vue des sets d'équipement ; `EnhanceData` : `datagen/generators/enhance.ts`). Provenance retirée, explication gardée,
  quand la source n'a plus d'équivalent direct : les étoiles de transcendance d'`EquipmentIcon.tsx` (outerpedia lit
  désormais `CharacterTranscendentTemplet` via `src/lib/transcendence.ts`, sans la table `stars.ts` recopiée ici) et le
  sprite `CT_Slot_Lock` de `screens/InventoryScreen.tsx` (servi par `apps/renderer/public`). `core/parse.ts`, cité par
  l'item, ne renvoie plus qu'à `src/lib/damage/item.ts` d'outerpedia, qui existe. Après : `git grep -n "outerpedia-v2"`
  hors docs ne trouve que `game-version.ts:3` et `test/gameVersion.test.ts:11` (dépôt archivé comme repli réel,
  gardés) ; restent dans `docs/design-prompt.md` (le brief d'origine, historique) et la note de suppression de
  `docs/reference.md`/`wiki/Engine-Reference.md`.
- ✅ **`trust-buffs.json` plus chargé.** `apps/renderer/src/data.ts` le retire du `Promise.all`, du test de nullité et de
  l'objet rendu ; `GameData.trustBuffs` devient optionnel avec une docstring (synchronisé avec le contrat, jamais chargé :
  buffs de combat) ; les fixtures de test gardent le champ. La synchronisation n'est pas touchée (`solver-files.json` le
  liste toujours, la liste du contrat appartient au lot CHECKOUT). `docs/reference.md` et `wiki/Engine-Reference.md`
  (tableau des tables dérivées) le disent. S'il sert un jour : la chaîne d'affinité par perso (une seule stat par héros),
  qu'outerpedia corrige côté site.
- ✅ **`InvenType`** sort de `RawUserItem` (`packages/core/src/raw.ts`, absent de `WSItemData` côté client) et des
  fixtures (`packages/core/test/parse.test.ts`, `equip.test.ts`, `unique-passive.test.ts`,
  `apps/renderer/test/eePassive.test.ts`).
- ✅ **Docs suivies.** `docs/reference.md`/`wiki/Engine-Reference.md` : le client d'équipement cite `equipPieces`
  (« Equip build », Apply locally) et `equipAssignments` (Apply all) au lieu de `equipPiece`/`unequipPiece` et d'un
  déclencheur « à câbler » ; le repli des gemmes en SOLVE CP ne parle plus de `allowZeroPriority`.
- ✅ **Hors périmètre, constaté.** `has4pc` est vivant (`nextPlanCount` et `SetsPanel` dans `BuilderScreen.tsx`,
  `lib/buildAdvice.ts`) ; `SourcePicker` n'existe plus depuis `0ef65f5` ; les deux sortent de la liste avec l'item.
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154, desktop
  131, renderer 471 verts (472 avant, le test de l'option seule en moins), dernière ligne `Duration 1.02s (transform
  2.31s, setup 0ms, import 3.98s, tests 666ms, environment 4ms)` ; `npm run lint` : `✖ 24 problems (0 errors, 24
  warnings)`, sortie 0, les mêmes 24 qu'avant le lot.
- ⏳ **Sevih.** Rien à faire : pas de changement visible, la prochaine release embarque le ménage.

### 🧰 Outillage — la release vérifie avant de publier, ESLint posé, `vite` retiré de `packages/core` (2026-10-19)
- ✅ **Pourquoi.** Items « `scripts/release.mjs` ne lance ni typecheck ni tests », « Aucun ESLint configuré », « `packages/core`
  déclare `vite` » de l'audit du 07/09 et puce « `release.mjs` ne restaure que `package.json` » de l'item « Desktop » de
  `docs/todo.md`. La release publiait sans rien vérifier (la CI ne couvre que les PR et `main`, pas les tables que
  `data/sync.mjs` régénère juste avant le build) ; un échec avant publication laissait `docs/release-notes.md` et
  `docs/changelog.md` tamponnés ; les six `eslint-disable-next-line react-hooks/exhaustive-deps` étaient inertes faute
  d'ESLint ; `vite` était déclaré en dependency d'un package TS pur qui ne l'importe pas.
- ✅ **Release.** `scripts/release.mjs` passe à 8 étapes (`step(n, …)` en `/8`, en-tête et renvois « step N » des
  commentaires renumérotés) : nouvelle étape 4 « Checks: typecheck + tests + lint » (`run("npm run typecheck")`,
  `run("npm test")`, `run("npm run lint")`) APRÈS `node data/sync.mjs` — les tests tournent sur les tables qui partent dans
  l'installeur — et AVANT `npm run desktop:build` ; un échec tombe dans le `catch` existant. Le tampon des journaux est
  réversible : `journalSnapshots` garde le texte des deux journaux avant `stampUnreleased`, et `restoreJournals` (même
  contrat que `restoreVersion`, n'écrit que si le texte a changé) les réécrit dans le `catch` tant que `releasedToGitHub`
  est faux. Le message de reprise manuelle (release déjà sur GitHub) indexe aussi `data/derived`, `docs/release-notes.md`
  et `docs/changelog.md`, comme l'étape 7. Non lancé (pas même `--dry-run`, `gh release view` est hors du garde) :
  `node --check scripts/release.mjs` vert et diff relu.
- ✅ **ESLint.** `eslint.config.js` (ESM, config plate, `defineConfig` + `globalIgnores`) : `@eslint/js` recommended,
  `typescript-eslint` recommended sans information de types (pas de `parserOptions.project`), globals navigateur pour
  `apps/renderer/src`, Node pour `apps/desktop`, `scripts/`, `data/*.mjs` et `*.config.ts` ; `eslint-plugin-react-hooks`
  par `reactHooks.configs.flat.recommended` (nom donné par le README du paquet en 7.1.1) sur `apps/renderer/**/*.{ts,tsx}`,
  `rules-of-hooks` en `error`, `exhaustive-deps` en `warn`. Ignorés : `**/dist/**`, `**/node_modules/**`,
  `apps/desktop/release/**`, `apps/desktop/resources/**`, `.cache/**`, `tools/**`, `wiki/**`, `data/derived/**`. Script
  racine `"lint": "eslint ."` ; CI : étape `npm run lint` après `npm run typecheck` (nom du job et commentaires suivis) ;
  `README.md` (§ « Testing, type-check & lint ») liste `npm run lint`, `docs/architecture.md` et `wiki/Architecture.md`
  disent les vérifications de la release avant publication.
- ✅ **Règles réglées dans la config.** Toutes les règles « compilateur React » du preset v7 (tout le preset sauf
  `rules-of-hooks` et `exhaustive-deps` : `refs`, `set-state-in-effect`, `static-components`, `purity`, `immutability`,
  `use-memo`…) en `warn`, leurs corrections relèvent des lots du renderer. `@typescript-eslint/no-unused-vars` garde
  `error` avec `argsIgnorePattern`/`varsIgnorePattern` `^_` et `ignoreRestSiblings` : 13 des 14 cas étaient des
  omissions volontaires (`const { a: _a, ...rest } = x` dans les tests, un paramètre `_label`), la convention du code.
- ✅ **Fichiers retouchés pour la lint** (mécanique, sans effet de comportement) : `apps/renderer/vite.config.ts`
  (import `existsSync` inutilisé retiré) ; `no-useless-assignment` sur trois valeurs initiales jamais lues —
  `apps/desktop/src/api-handler.ts` (`let removeBepinex: boolean;`, le `catch` répond et sort), `apps/desktop/src/main.ts`
  (`let hash: string | null;`, idem), `apps/renderer/src/design/GameText.tsx` (le dernier `pushPlain` n'affecte plus `k`,
  jamais relu) ; `no-empty` : `apps/renderer/src/capture.ts` (`catch { /* already released */ }` autour de
  `reader.releaseLock()`).
- ✅ **Warnings restants (24, `npm run lint` sort en 0).** `react-hooks/set-state-in-effect` 10 (BuilderScreen 5,
  SettingsModal 2, BuildsScreen 1, InventoryScreen 2), `react-hooks/refs` 6 (BuilderScreen 4, `hooks/usePersistedState.ts`
  2), `react-hooks/static-components` 3 (InventoryScreen), `react-hooks/incompatible-library` 2 (BuilderScreen,
  InventoryScreen), `react-hooks/exhaustive-deps` 1 (`BuildsScreen.tsx:655`, `lockedKeys` à mémoïser), et 2 directives
  `eslint-disable` désormais rapportées comme inutiles (`App.tsx:220`, `BuilderScreen.tsx:1069` : aucun problème de deps
  à ces lignes) — gardées comme demandé, les quatre autres sont actives.
- ✅ **Dépendances.** Les deux seules commandes npm autorisées pour ce lot :
  `ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install --save-dev --save-exact --no-audit --no-fund eslint@10.12.0 @eslint/js@10.0.1
  typescript-eslint@8.71.0 eslint-plugin-react-hooks@7.1.1 globals@17.13.0` (« added 79 packages », aucun pair refusé) et
  `npm uninstall --no-audit --no-fund vite -w @gear-solver/core` (« up to date », `vite` sort de
  `packages/core/package.json` et du lock). `package-lock.json` : 1202 insertions, 35 suppressions. Contrôle `node -e`
  entre `git show HEAD:package-lock.json` et le nouveau lock : 79 entrées ajoutées (la chaîne ESLint), aucune version de
  paquet tiers changée, `node_modules/vite` reste en 6.4.3 ; changent aussi l'entrée racine (devDependencies),
  `packages/core` (`dependencies` retirée), le drapeau `dev: true` sur 79 entrées (esbuild/rollup et 5 autres comme
  `@types/node`, que `vite` en dependency de core rendait « prod »), et deux restes d'un lock en retard sur l'arbre :
  `apps/desktop` 0.5.0 → 1.10.0 (la version réelle du `package.json`) et l'entrée `apps/web` (« extraneous », workspace
  disparu) retirée.
- ✅ **Vérifications.** `npm run typecheck` : dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` : core 154, desktop
  131, renderer 472 verts, dernière ligne `Duration 968ms (transform 2.14s, setup 0ms, import 3.68s, tests 596ms,
  environment 4ms)` ; `npm run lint` : `✖ 24 problems (0 errors, 24 warnings)`, sortie 0.
- ⏳ **Sevih.** Les 24 warnings restent aux lots du renderer (deps de hooks, règles compilateur) ; la prochaine release
  passera par l'étape 4 — un rouge y annule le bump et le tampon des journaux avant tout envoi.

### 🧪 Contrat — `GAME_STAT` tenu contre `stat-keys.json`, data:sync après C26 d'outerpedia (2026-10-19)
- ✅ **Pourquoi.** Item L6 de `docs/todo.md`. outerpedia émet depuis C26 (`f391a76e`) `data/generated/solver/stat-keys.json` :
  `{ [ST_*]: { [OAT_*]: { key, percent, abbr } } }`, la clé du vocabulaire du contrat (`atk`, `atkPct`, `chc`, `resRate`,
  `spdPct`…), la nature « % » (règle `CUtilUI.IsPercentStat` / `GetStatValue` du client, per-mille ÷ 10) et l'abréviation
  du wiki. Décision du 15/10 : gear-solver garde sa table contrat → moteur sous un test. `GAME_STAT`
  (`packages/core/src/stats.ts`) RESTE la table d'exécution : `resolveOption` et ses appelants ne changent pas, rien ne
  lit `stat-keys.json` à l'exécution. Une paire nouvelle chez outerpedia casse désormais la CI ici au lieu de disparaître
  du panneau en silence (ce qui arrive aux mains d'EE `ST_AVOID`).
- ✅ **Liste des tables.** `"stat-keys.json"` ajouté à `apps/desktop/src/solver-files.json` (liste unique depuis G12) :
  l'app le télécharge comme les autres mais ne le charge pas (`apps/renderer/src/data.ts` et `GameData` inchangés) ; le
  commentaire de `SOLVER_FILES` (`apps/desktop/src/data-sync.ts`) le dit, celui de `data/sync.mjs` aussi. Les « 19 »
  deviennent 20 : `apps/desktop/test/data-sync.test.ts` (« synced 20 tables », `size toBe(20)`), « other 19 artifacts »
  de l'en-tête de `data-sync.ts`, `docs/reference.md` § 3.1 et `wiki/Engine-Reference.md` § 3.1. `schema` reste 1 et
  `SUPPORTED_SOLVER_SCHEMA` ne bouge pas : un fichier ajouté n'est pas un changement de forme.
- ✅ **Table.** `CONTRACT_STAT_TO_ENGINE: Record<string, StatType | null>` exportée à côté de `GAME_STAT`, par CLÉ et non
  par paire (`dmgInc` et `dmgRed` portent les deux `OAT`) : `spdPct`→`spd` (le canal % de `resolveOption`), `chc`→`critRate`,
  `chd`→`critDmg`, `dmgInc`→`dmgUp`, `dmgRed`→`dmgReduce`, `eff`/`effRate`→`eff`, `res`/`resRate`→`effRes`,
  `cdmgRed`→`critDmgReduce`, les autres à l'identique, et `avoid`→`null` (combat-only, la précision par élément d'un main
  d'EE). L'en-tête du module dit les deux tables et le test qui les tient. Aucun désaccord de nature ni de clé entre
  `GAME_STAT` et le contrat : `GAME_STAT` n'est pas touché.
- ✅ **Test.** `packages/core/test/stat-keys.test.ts` sur `data/derived/stat-keys.json` (import JSON comme
  `set-level.test.ts`) : toute clé du fichier a son entrée dans `CONTRACT_STAT_TO_ENGINE` (couverture des clés, pas les 24
  lignes figées) ; pour chaque paire, `resolveOption({ st, ap, v: 10 }, 1)` rend `null` si la clé vaut `null`, sinon
  `{ stat, percent, value: percent ? 1 : 10 }` avec le `percent` du contrat ; au 18/10, 23 paires résolues et
  `ST_AVOID` / `OAT_ADD` à `null`. Les lignes de `GAME_STAT` qu'aucune paire ne porte (`ST_HIT_AP`, `ST_KILL_AP`) sont
  permises (commentaire). Échec forcé à la main (entrée `cdmgRed` retirée) : « contract key(s) cdmgRed unknown to
  packages/core/src/stats.ts: add the CONTRACT_STAT_TO_ENGINE entry (and the GAME_STAT row for its ST_*), or map it to
  null if it is not an engine stat », 1 failed | 25 passed ; table restaurée ensuite. Une paire inconnue de `GAME_STAT`
  échoue de même, avec le même conseil.
- ✅ **Données.** `npm run data:sync` (outerpedia à `2b7762a0`, propre et poussé) : « synced 20 tables », version
  `66681131bd9f` (built 2026-10-19T09:25:31.001Z). `git diff --stat data/derived` : `buffs.json`, `characters.json`,
  `enhance.json`, `sets.json`, `version.json` (5 files changed, 5 insertions(+), 5 deletions(-), JSON compact sur une
  ligne) plus `stat-keys.json` nouveau. Depuis le dernier sync (`7733858`) : A67 (`c905ef7f`) — `sets.json`, set 17
  niveau 2, `combatEffects.p4[0]` passe de `BID_ITEM_UO_SET_17` à `BID_ITEM_UO_SET_17_1`, `v` 700 → 500 (le 4P T4 de
  Pulverization à 50 %) ; B62 (`949cacd0`) — `enhance.json` gagne `gemSlots` et `reforge`, `buffs.json` marque
  `combatOnly` sur les 11 rangs de `BID_CEQUIP_MAIN_DMG_REDUCE_CORE` ; bestSkill (`2b7762a0`) — `characters.json`,
  2000057 (S1 burst 3, 2080 → 2672), 2000085 et 2000103 (burst retiré), 2000090 (S2 → S1). `game-client.json` inchangé.
- ✅ **Vérification.** `npm run typecheck` : vert (dernière ligne `> tsc --noEmit`, renderer). `npm test` : core
  `Tests  154 passed (154)`, desktop `Tests  131 passed (131)`, renderer `Tests  472 passed (472)` (dernière ligne) ;
  `apps/desktop/test/data-sync.test.ts` passe avec la liste allongée.
- ⏳ **Reste (Sevih).** Aucune release requise (rien ne change à l'exécution qu'un fichier de plus téléchargé). Hors
  périmètre, relevé en route : B62 émet aussi `progression.json` (`evoUnlockLevel`), absent de `solver-files.json` —
  le « exactement ce qu'outerpedia émet » du commentaire de `SOLVER_FILES` et les « 19 artefacts » de `docs/STATUS.md`
  ne tiennent plus (outerpedia émet 21 fichiers) ; à trancher avec l'item « Règles du jeu recopiées à la main ». Le main
  d'EE `ST_AVOID` affiché combat-only et l'abréviation du contrat dans l'interface restent à faire (L6).

### 🎯 Solver — plancher « Maxed only » au plafond de chaque pièce (2026-10-19)
- ✅ **Pourquoi.** Item « Plancher de « Maxed only » pour une pièce sous 6★ » de `docs/todo.md`, décision du 15/10
  (`a4cb02c`) : « Maxed only » veut dire « au plafond de la pièce ». Il attendait G2 (`d73e3ba`), qui a posé ce
  plafond pour la projection (`pieceReforgePlan`). Jusqu'ici `maxedFloorOf` rendait le plancher du MODE et
  `meetsMaxedFloor` l'imposait à toutes les pièces : une 5★ +10 R5 (son maximum) sortait d'un solve +10R6 que la
  projection tenait pour maxé, une 6★ non `unique` (pas d'élévation) sortait de +10R9 et +15R9 à +10 R6, son plafond.
- ✅ **Comment.** `maxedFloorOf` rend désormais le mode gaté (`Exclude<ReforgeMode, "disable"> | null`) et
  `meetsMaxedFloor(g, slot, mode, talismanMaxEnhance)` calcule le plancher de la pièce : `pieceReforgePlan(g, mode)`
  — enhance ≥ `ceiling.enhanceLevel`, reforges ≥ `budget` (`apps/renderer/src/lib/solver/engine.ts`). Talisman
  (enhance seul, borné à `enhance.maxEnhanceLevel`) et EE (enhance du mode, sans reforge) inchangés. Une pièce sans
  étoile (`star: null`, objet absent du contrat, budget 0 dans `pieceReforgePlan`) garde le plancher du mode : une
  pièce inconnue n'est pas « maxée » par défaut (commenté). Appelant unique `precomputeContext`, dont le commentaire
  suit. Textes : l'infobulle du bouton (`BuilderScreen.tsx`) ; `docs/solver.md` et `wiki/Solver.md` (filtre du pool
  et § Options) ; la ligne du tableau des tests (`docs/reference.md`, `wiki/Engine-Reference.md`) ; et
  `wiki/Using-the-App.md`, qui décrivait l'ancien plancher (pas d'équivalent dans `docs/`).
- ✅ **Tests.** `apps/renderer/test/solver.test.ts`, bloc « maxedFloorOf / meetsMaxedFloor » : les cas d'une 6★
  `unique` inchangés (le test passe le mode rendu par `maxedFloorOf`, corps intacts) ; 5★ en +10R6 : +10 R5 admise,
  +10 R4 et +9 R5 exclues ; 6★ non `unique` en +15R9 : +10 R6 admise, +10 R5 exclue ; 6★ `unique` +10 R6 en +10R9
  exclue ; talisman inchangé ; `star: null` → plancher du mode. Pool de bout en bout sur le vrai contrat
  (`apps/renderer/test/reforgeProjection.test.ts`) : `precomputeContext` en « Maxed only » +10R6, une arme 5★
  +10 R5 est dans le pool, à R4 elle n'y est pas. `npm run typecheck` : `tsc --noEmit` sans erreur (sortie 0) ;
  `npm test` : `Tests  472 passed (472)`.
- ✅ Hors périmètre, laissé : la projection (G2), les budgets 6/9 recopiés à la main, le mode « disable », les
  résultats affichés en « Maxed only » ; le compte « 95 tests » du tableau de `docs/reference.md` était déjà
  périmé, non retouché ; `docs/release-notes.md` (notes des versions publiées) non modifié.
- ⏳ Sevih : une note de version pour la prochaine release (« Maxed only » admet une pièce sous 6★ ou une 6★ non
  Unique à son propre plafond).

### 🔗 Synchro et contrat — mode CHECKOUT sans saut muet, une seule liste des tables, test de forme croisé, M3 testé ; todo remis à jour (2026-10-19)
- ✅ **Pourquoi.** Trois items de la section « Contrat solver » de `docs/todo.md` (Mode CHECKOUT, Test de forme
  croisé, M3), puis la remise à jour de ce fichier, en retard sur le code. Prérequis vérifié : le passif de cœur par
  palier de fusion (`corePassiveByFusion`, `76c37f3`) est commité. Pas de `data:sync`.
- ✅ **Mode CHECKOUT, une seule règle d'échec.** `syncGameData` (`apps/desktop/src/data-sync.ts`) copiait fichier
  par fichier : un artefact absent sautait par un `continue` muet, un illisible par un `catch` vide, et le statut
  disait quand même « synced N tables » — d'où un `data/derived` à moitié d'une version. Désormais les 18 tables
  sont lues et passées par `JSON.parse` AVANT toute écriture (`version.json` est le corps déjà lu pour le contrôle
  de schéma) ; un artefact absent, illisible ou non JSON → rien n'est écrit, `refused()` rend `error` « <fichier>
  is missing from / is unreadable in / is not valid JSON in the outerpedia checkout; keeping the cached data »
  (`unavailable` « …; no cached game data » sans cache) ; complet → les tables puis `version.json` en dernier,
  comme en REPO, « synced 19 tables (checkout <hash>) ». `data/sync.mjs` suit la même règle : il sortait en erreur
  sur un absent mais après avoir déjà réécrit les fichiers précédents de `data/derived/` ; il lit et parse tout
  d'abord (« missing artifact: … » ou « unreadable or not JSON: … », « data/derived left untouched », sortie 1),
  écrit `version.json` en dernier.
- ✅ **Une seule liste.** `apps/desktop/src/solver-files.json` (les 19 noms, à côté de `game-client.json`) est
  importé par `data-sync.ts` (`with { type: "json" }`, `SOLVER_FILES: readonly string[]`, même export) et par
  `data/sync.mjs` ; le « Keep in sync » et la copie disparaissent, les en-têtes des deux fichiers le disent. Les
  deux chemins d'import vérifiés : `tsc -p apps/desktop --outDir <scratch>` émet `solver-files.json` à côté de
  `data-sync.js`, le module compilé importé par Node rend `19 version.json` ; `loadConfigFromFile` de Vite charge
  `apps/renderer/vite.config.ts` et liste `../desktop/src/solver-files.json` et `../desktop/src/data-sync.ts` dans
  ses dépendances. Pas de repli sur des jumeaux. `files: ["dist/**/*"]` de l'installeur emporte le JSON émis, comme
  `game-client.json`. `docs/reference.md` § 3.1 / `wiki/Engine-Reference.md` : le mode checkout lit tout avant
  d'écrire ; le wiki disait que `data/sync.mjs` sort sur un artefact absent, il ajoute « or not JSON, before
  writing anything ».
- ✅ **Test de forme croisé** (`apps/renderer/test/contractShape.test.ts`, là où les tests cherchent déjà le
  checkout). Les clés de `StatBlock` et celles de `CharacterIngredients` (obligatoires et facultatives séparées, par
  `RequiredKeys` / `OptionalKeys`) sont déclarées `satisfies Record<…, true>` : une clé oubliée ou en trop ne passe
  pas `tsc` (essayé : `spdPct` ajouté → TS2353, `corePassiveByFusion` retiré → TS1360). Sur chaque personnage,
  chaque bloc (`classPassive`, `evoByLevel`, `skill8ByLevel`, `s1/s2/s3ByLevel`, `geasByNode.*.levels`,
  `corePassive` non nul) a exactement les 16 clés, `corePassiveByFusion` les 16 plus `spdPct` ; `ingredients` n'a
  que des clés déclarées et toutes les obligatoires. Vert sur `data/derived/characters.json` (129 personnages) et
  sur le checkout de ce poste : « outerpedia's data/generated/solver/characters.json » passé, non sauté (sans
  checkout, « (skipped: no outerpedia checkout found) »). Un quatrième cas prouve qu'il attrape une dérive (stat en
  trop, stat manquante, ingrédient non déclaré, ingrédient manquant). Lancé pendant qu'un lot d'outerpedia
  réécrivait `sets.json` et `version.json` de son `data/generated/solver/` ; `characters.json`, seul lu ici, n'y
  était pas touché.
- ✅ **M3 testé.** L'unique `IOT_STAT` de l'EE de Fatal (Eclipse, 2000078 : CHD +30 % à +10) est dans le contrat
  depuis C20 d'outerpedia et `parse.ts` le lit ; rien ne le tenait. `packages/core/test/parse.test.ts` (contrat
  réel : `ee-passives.json`, `enhance.json`, l'entrée d'`equipment.json`) : l'entrée du contrat est
  `{ levelThreshold: 10, ST_CRITICAL_DMG_RATE, OAT_ADD, 300 }` ; à +9 aucun main `eePassive` ; à +10
  `{ stat: "critDmg", value: 30, percent: true, fromBuff: true, source: "eePassive" }`.
  `apps/renderer/test/eePassive.test.ts` : fiche de Fatal composée (niveau 100), `computeFinalStats` → CHD
  inchangé avec l'EE à +9, +30 à +10. Rejeu du simulateur de client sur les 129 EE à +0/+1/+5/+9/+10 : tel quel,
  1 écart, 2000078 à +10, parce que son côté jeu ne compte que les buffs `IOT_BUFF` et liste les `IOT_STAT` à part
  (il nomme justement celui-ci) ; l'`IOT_STAT` compté côté jeu (`StatType ApplyingType OptionValue`) → 0 écart.
- ✅ **`docs/todo.md` remis à jour** (preuves) : L1 sort (fait par G1, `ba7d2c0`, `SUPPORTED_SOLVER_SCHEMA` et
  `schemaRefusal`) ; L10 sort (abandonné le 15/10, décision de Sevih : outerpedia est la source, gear-solver lit) ;
  « Filtre des passifs de skill trop strict » sort (fait côté contrat par outerpedia, B56, `feae32fe` « filtre
  client des passifs de competence ») ; C1 et M2 étaient déjà sortis (rien) ; « Externe — packaging desktop »
  devient « Externe — vérifs sur la version installée » et perd la puce « Bake prod du `data/` · installeur ·
  mise à jour automatique · bouton capture natif » : `extraResources` porte `../../data/derived`, `win.target`
  `nsis`, `apps/desktop/src/updater.ts` (`electron-updater`, `publish` GitHub) et les tags `v1.8.0` à `v1.10.0`
  existent, le « bouton capture natif » datait d'avant la source Steam ; « Capture no-root » et « Vérif sync repo
  en prod packagé » restent, inchangés ; Mode CHECKOUT, Test de forme croisé et M3 sortent ; « Dernier passage »
  daté du 19/10. `git diff --stat docs/todo.md` : `1 file changed, 6 insertions(+), 20 deletions(-)`.
- ✅ **Tests.** `apps/desktop/test/data-sync.test.ts` : CHECKOUT complet → `synced 19 tables (checkout h2)`,
  `copied: 19` ; chacune des 18 tables absente (`it.each` sur la liste partagée ; `version.json` exclu, sans lui
  le checkout n'est pas trouvé) → `error`, aucun fichier écrit, cache intact ; une table non JSON et une table
  illisible (un dossier à sa place) → idem ; absent sans cache → `unavailable`, dossier vide. `SOLVER_FILES` égale
  `solver-files.json`, 19 noms distincts. `data/sync.mjs` : chacune des 18 tables absente d'un faux checkout
  (rempli des octets mêmes de `data/derived/`, inoffensif même si le script écrivait avant d'échouer) → sortie non
  nulle, fichier nommé, `data/derived` identique ; une table non JSON → idem. Preuve que la liste partagée pilote
  les deux : `trust-buffs.json` retiré à l'essai de `solver-files.json` → `Tests  2 failed | 77 passed (79)` au
  lieu de 81 (un cas de moins dans chacun des deux `it.each`, le « 19 tables » des deux côtés rouge), fichier
  restauré. `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer), sans erreur ; `npm test` : core
  `Tests  128 passed (128)`, desktop `Tests  129 passed (129)`, renderer `Tests  467 passed (467)`.
- ✅ **Repéré hors périmètre** (rien touché) : `wiki/Engine-Reference.md` dit encore que `data/sync.mjs` cherche
  « a list of known local paths » (c'est `.env.local` puis `../outerpedia`) ; le reste de l'item « data-sync »
  (`derivedReady`, verrou, `writeAtomic`) n'est pas traité.
- ⏳ **`docs/roadmap.md` (M8, « Prod packagé encore à vérifier ») et `docs/STATUS.md` (« packaging … câblé mais
  non vérifié end-to-end »)** disent encore le packaging à vérifier : à requalifier comme la section du todo
  (Sevih).

### 🧹 Restes des lots G1 à G7 — `resVersion` des données, niveau de set de la fiche, famille du talisman conseillé, portrait fusionné, client de référence, Wipe refusé plugin actif (2026-10-18)
- ✅ **Pourquoi.** Sept restes notés par G1 à G7 dans leurs entrées (« ⏳ Laissé », « Repéré hors périmètre »),
  revérifiés le 18/10 ; sept parties indépendantes, un seul commit. Pas de `data:sync`.
- ✅ **`resVersion` des données chargées** (G1). `DataVersion` (`renderer/src/data.ts`) gagne `resVersion?`,
  facultatif : `loadDataVersion` ne le pose que s'il est une chaîne, un cache ancien sans lui charge toujours. Le
  stamp de Settings → Data l'affiche devant le hash (« game 1.11.408 · 79508390003b · built … ») ; l'en-tête
  (version en ligne) ne change pas. Le `hash` ne couvrant que les 18 tables, `data-sync.ts` gagne
  `refreshVersionStamp` : à `hash` égal (et sans `force`), le corps compacté de `version.json` est comparé à celui du
  cache et réécrit seul, atomique, s'il diffère — en CHECKOUT avant de répondre « fresh », en REPO avant
  d'enregistrer le SHA ; aucune autre table touchée, statut toujours `fresh`. En-tête du module, § 1.2 et liste des
  modes de `docs/reference.md` / `wiki/Engine-Reference.md`, étape 2 du cycle de `wiki/Data-Schema.md` mis à jour
  (`{ schema, resVersion, hash, builtAt }`).
- ✅ **Niveau de set de la fiche** (G3). `pickSetLevel` (`design/GearDetail.tsx`, exporté pour le test) lit
  `pieceSetLevel` de `@gear-solver/core` au lieu de `bt >= 4 ? 2 : 1` ; son repli (contrat sans
  `breakLimitCounts` → l'ancienne règle) vient avec, et la ligne la plus haute reste le dernier recours quand le
  niveau visé n'existe pas.
- ✅ **Talisman conseillé, toute la famille** (G4). `translateReco.ts` : `talismanFamilyKeys(equipment)` indexe une
  fois les talismans (`slot` `ooparts`) par `name` et rend, pour l'`itemId` conseillé, tous les `setId` de sa
  famille (Tactician's Charm 6★ 10207 → `3007`, `3018`, `3029, 3129`) ; `effectPicks` prend un résolveur à
  plusieurs clés, `translateRecoBuild` un troisième argument facultatif `resolveTalismanFamily` réservé au groupe
  Talisman (sans lui, l'ancien résolveur à une clé). Armes et accessoires inchangés. `applyRecoBuild`
  (`BuilderScreen.tsx`) le passe ; la note « None of the recommended talismans is owned » lit les clés du patch,
  donc teste la même famille. Les chips restent une par `setId` (hors périmètre). `docs/solver.md` /
  `wiki/Solver.md` et `wiki/Using-the-App.md` le disent.
- ✅ **Portrait et fiche du héros fusionné dans le Builder** (G5). La carte du héros choisi, les options de
  `HeroOption` et la liste des héros exclus prennent `effectiveCharacter(c, game?.characters)` (id du portrait,
  classe, élément, nom par `displayNameOf`), comme la carte Builds (`BuildsScreen.tsx` l.986-987). **Choix à
  relire** : le texte du champ du sélecteur (`selectedName` de `HeroSelect`) suit aussi, sans quoi il
  afficherait un autre nom que l'option choisie et la carte. `heroSearchHaystack` inchangé. Comparaison (lecture du
  code et du contrat, pas à l'écran) : Snow fusionnée (`fusionCharId` 2700003) → les deux écrans passent par
  `effectiveCharacter`, donc portrait 2700003, Ranger / Water, nom « Core Fusion Snow » ; avant, le Builder
  montrait le portrait 2000003.
- ✅ **Client de référence dans Settings** (G6). `steam-capture.ts` exporte `REFERENCE_CLIENT` (bloc `client` de
  `game-client.json` : `version`, `buildId`, `dumpedAt`) ; `SteamStatus` (et son miroir `renderer/src/steam.ts`)
  gagne `reference` et `buildDiffers` (build installé connu et différent). L'en-tête du volet Steam affiche « build
  <installé> · reference v1.4.18 (build 25744766) » (la référence seule sans build connu) et, si `buildDiffers`,
  une ligne ambre non bloquante « This game build differs from the client outerpedia last read (v1.4.18, build
  25744766). ». `wiki/Using-the-App.md` le mentionne.
- ✅ **Wipe refusé plugin actif** (G7). `POST /api/capture/wipe` (`api-handler.ts`) attend `steamPluginLive` et
  répond 409 `{ error: "Steam capture plugin live — close the game first" }`, comme le write-back de `user_item` ;
  dossier intact. `wipeCaptured` (`SettingsModal.tsx`) affiche l'`error` du serveur, « HTTP <code> » en repli.
  `wiki/FAQ.md`, `wiki/Capture-Pipeline.md`, `wiki/Using-the-App.md` le disent.
- ✅ **En-tête de `outerpediaCheckout.test.ts`** (G1) : il ne dit plus que le desktop n'a pas de lanceur de tests
  (`apps/desktop/vitest.config.ts` existe) ; fichier non déplacé.
- ✅ **Tests.** `data-sync.test.ts` : même hash et `resVersion` changé → `version.json` du cache réécrit, les 18
  autres tables toujours `{}`, en REPO (une seule requête CDN, SHA enregistré) et en CHECKOUT.
  `dataVersion.test.ts` (nouveau) : `resVersion` lu, absent → pas de plantage, sans `hash` → null.
  `gearDetailSetLevel.test.ts` (nouveau) : contrat réel BT3 → 1, BT4 → 2 ; `breakLimitCounts` modifié (niveau 2 à
  BT3) suivi ; contrat privé des champs → ancienne règle. `translateReco.test.ts` : Tactician's Charm 6★ → les
  trois `setId` de la famille, arme inchangée, talisman non résolu toujours averti. `talismanPreferred.test.ts`
  (moteur, `precomputeContext`) : seul un Tactician's Charm 5★ possédé → pool réduit à lui ; aucun membre → pool
  entier. `steam-status.test.ts` : référence dans le statut ; build égal → pas d'avertissement, différent →
  avertissement, inconnu → rien. `server-writeback.test.ts` : plugin actif → 409, `user_item.json` et heartbeat
  intacts ; inactif → dossier vidé. Compteurs de `translateReco` et `talismanPreferred` mis à jour dans le tableau
  § 3.3 de `docs/reference.md` / `wiki/Engine-Reference.md`. `npm run typecheck` : dernière ligne `> tsc --noEmit`
  (renderer), sans erreur ; `npm test` : core `Tests  125 passed (125)`, desktop `Tests  87 passed (87)`, renderer
  `Tests  461 passed (461)`.
- ✅ **Repéré hors périmètre** (rien touché) : le stamp de Settings → Data n'est lu qu'à l'ouverture du volet, une
  sync manuelle ne le rafraîchit pas ; la ligne « Total » du § 3.3 de `docs/reference.md` est déjà en retard sur
  le tableau (translateReco 10 contre 13 avant ce lot) ; `wiki/Roadmap.md` cite encore `version.json`
  `{ hash, builtAt }`.
- ⏳ **À regarder à l'écran** (Sevih) : Settings → Data (ligne game), Settings → Steam (référence, et
  l'avertissement quand le build installé n'est plus 25744766), le Builder sur un héros fusionné (carte, options,
  exclus), un Wipe jeu lancé avec le plugin (message du serveur).

### ⚔️ Effets de combat des sets (`combatEffects`) affichés à côté de la prose, jamais dans la fiche ni la CP (2026-10-18)
- ✅ **Pourquoi** (C1, second temps ; décision du 15/10 : retirer ces effets de la CP d'abord — fait en G3 —,
  les afficher ensuite). outerpedia (B53) émet dans chaque entrée `levels[]` de `sets.json` un champ
  `combatEffects: { p2, p4 }`, `null` sans effet `IOT_BUFF`, sinon une liste en enums bruts du jeu ; déjà
  synchronisé, aucun type ni écran ne le lisait. Huit sets n'ont que de la prose à l'écran (Fortification,
  Revenge, Patience, Pulverization, Immunity, Swiftness, Weakness, Augmentation) et rien ne disait au joueur que
  ces effets ne sont comptés ni dans la fiche ni dans la CP. Pas de `data:sync`.
- ✅ **Type** (`core/gamedata.ts`). `SetCombatEffect` exporté (`buffId`, `type`, `st?`, `ap?`, `v?`, `target`,
  `cond?`, commentés) et `SetLevel.combatEffects?: { p2; p4 }`, optionnel (un cache d'avant B53 ne l'a pas).
  `docs/data-schema.md` / `wiki/Data-Schema.md` le décrivent (paragraphe après les paliers de set : affichage
  seulement, jamais la fiche ni la CP) ; la ligne `sets.json` de `docs/reference.md` § 1.2 et de
  `wiki/Engine-Reference.md` le liste.
- ✅ **Étiquetage** (`renderer/src/lib/setCombatEffects.ts`, nouveau). `combatEffectLines(effects)`, pure : un
  libellé par `type` (`BT_DMG_REDUCE` « Damage reduction », `BT_DMG` « Damage dealt », `BT_DMG_TARGET_BREAK`
  « Damage vs Broken targets », `BT_IMMUNE` « Debuff immunity », `BT_STAT` le libellé court de la stat
  (`setBonusStatKey` puis `STAT[…].label`), `BT_STAT_OWNER_LOST_HP_RATE` / `_HALF` « <stat> by missing HP, up
  to » ; type inconnu → l'enum brut), puis `v / 10` % signé (signe moins typographique) quand `v` existe, puis
  « · enemies » quand `target` n'est pas `ME` ; `cond` n'est pas paraphrasé. `COMBAT_EFFECT_NOTE` porte la phrase
  fixe « Applies in battle only — not counted in stats or CP. ».
- ✅ **Affichage** (`design/SetCombatBadge.tsx`, nouveau). Une pastille « combat » (le style du badge `4pc` de
  `EffectRow`) après la prose ; son infobulle (`HoverCard`) : la phrase fixe puis une ligne par effet. Rien pour un
  palier sans effet de combat. Dans `GearDetail`, `SetEffectRow` prend `combat` (la ligne du niveau de la pièce,
  `combatEffects.p2` / `.p4`) ; un palier d'effet sans prose montre la pastille seule au lieu du tiret. Dans
  `BuildEffectsPanel` (`BuilderScreen.tsx`), les lignes 2-pc / 4-pc suivent `row2` / `row4` de `wornSetRows` (rien
  pour un 2P effacé) et une ligne existe désormais aussi pour un palier d'effet sans prose. **Choix à relire** : le
  contenu de cette carte est déjà une infobulle (`HoverCard`, `pointer-events-none`), une infobulle imbriquée n'y
  serait jamais survolable ; la pastille y est donc posée en mode `expanded`, le texte de son infobulle écrit
  dessous. Palier sans effet de combat : même DOM qu'avant (`SetCombatBadge` rend `null`, la prose passe par le même
  `GameText`) — comparé à la lecture du code pour Attack et Speed, pas à l'écran.
- ✅ **Calcul inchangé**. Aucun calcul ne lit `combatEffects` (grep) ; test de garde
  (`apps/renderer/test/setCombatEffects.test.ts`) : fiche (`computeFinalStats`) et CP (`calcBattlePower`) d'un build
  Pulverization 4P (BT 4 et BT 3) puis Weakness 2P (BT 4 et BT 0) identiques avec le vrai `sets.json` et le même
  privé de `combatEffects`.
- ✅ **`wornSetRows`** (`core/set-level.ts`). La branche « 2P d'effet de combat effacé par le 4P » lit
  `row4.combatEffects.p4 != null` quand le champ existe, `p4_desc` en repli commenté (cache d'avant B53) : la règle
  `CreateBuffSetItem` de l'en-tête de `datagen/generators/solver.ts` d'outerpedia. En-tête du module et § 2.6 de
  `docs/reference.md` / `wiki/Engine-Reference.md` le disent. Zéro écart : test d'équivalence
  (`packages/core/test/set-level.test.ts`) sur le contrat réel, `drop2` identique avec et sans `combatEffects` pour
  les 306 sets et toutes les combinaisons de 2 à 4 pièces de BT0 à BT4 ; les lignes `ignoreLowSet` restent
  Fortification L2, Penetration L1, Speed L1, Bursting L1. Plus un cas construit : 4P d'effet sans prose → 2P
  retiré, prose sans effet → gardé.
- ✅ **Tests.** `combatEffectLines` : Weakness L2 → « Damage reduction −35% · enemies », Immunity L1 → « Debuff
  immunity », Fortification L1 → « Damage reduction +40% » et « SPD −30% », Revenge L2 → « ATK by missing HP, up
  to +160% », Pulverization L1, type inconnu → enum brut. `npm run typecheck` : dernière ligne `> tsc --noEmit`
  (renderer), sans erreur ; `npm test` : core `Tests  125 passed (125)`, desktop `Tests  79 passed (79)`, renderer
  `Tests  450 passed (450)`.
- ✅ **Prose et données qui divergent** (signalé, rien touché) : Weakness, la prose dit « Increases damage dealt
  against targets inflicted with a debuff by 25 % / 35 % », la donnée est un `BT_DMG_REDUCE` −250 / −350 posé sur
  `ENEMY_TEAM` sous `OWNER_HAS_BUFF` ; Pulverization L2 4P, la prose dit 50 %, `combatEffects.p4` porte 700
  (70 %, le même buff `BID_ITEM_UO_SET_17` que le 2P). La pastille montre la donnée.
- ✅ **Hors périmètre, vu en passant** : `pickSetLevel` de `GearDetail.tsx` choisit encore le niveau par `bt ≥ 4`
  et non par `breakLimitCounts` (même résultat aujourd'hui) ; le catalogue de sets du Builder et
  `buildAdvice.ts` lisent toujours `p4_desc` pour savoir si un 4P existe.
- ⏳ À l'écran : le panneau Effects d'un build Pulverization 4P (2-pc et 4-pc, pastille et texte dessous), le
  détail d'une pièce Weakness (pastille, infobulle au survol), celui d'une pièce Attack (inchangé).

### 🗡️ Uniques d'arme et d'accessoire de la fiche lus du contrat (`statsByTier`), vitesse en taux de l'équipement (2026-10-18)
- ✅ **Pourquoi** (M2, livré sur la preuve par le code, décision du 15/10). Deux passifs uniques touchent la fiche
  et n'étaient pas comptés : Phantasm Necrosis (arme, set 1021 : objets 24, 174, 324, 474, 624, 774,
  92201-92203, 93391-93393, `ST_SPEED OAT_RATE −300` caché aux cinq paliers) et Briareos's Ambition (accessoire,
  set 2033 : 1797, 93291-93293, `ST_BUFF_RESIST OAT_RATE` 200 → 400 du palier 0 au 4). Une fiche à 220 SPD avec
  Phantasm restait à 220 au lieu de 154 et « Max CP » pouvait élire l'arme à tort. La donnée était déjà synchronisée
  (`equipment-passives.json`, `statsByTier` à côté de `textByTier`, C20 d'outerpedia) mais rien ne la lisait : pas
  de `data:sync`. Règle du client : buff pris au niveau 1 + breakthrough, versé au taux de buff (`BuffValueRate`)
  de la stat, comme le passif de noyau.
- ✅ **Type** (`core/gamedata.ts`). `EquipmentPassive.statsByTier?: Array<Array<{ st; ap?; v }>>`, optionnel,
  commenté (index = breakthrough, valeurs brutes, ‰ signé). `docs/data-schema.md` / `wiki/Data-Schema.md` le
  décrivent (puce de la main stat et paragraphe à côté des paliers de set) ; la ligne `equipment-passives.json` de
  `docs/reference.md` § 1.2 et de `wiki/Engine-Reference.md` aussi.
- ✅ **Parse** (`core/parse.ts`). `parseGearPiece`, pour une arme ou un accessoire, lit
  `statsByTier[min(BreakLimitLevel, longueur − 1)]`, résout chaque entrée par `resolveOption` et la pousse dans
  `main` en `fromBuff: true, source: "uniquePassive"` (nouvelle valeur de l'union `RolledStat.source`, commentée dans
  `core/types.ts`). Une entrée sans `ap` serait ignorée : il n'y en a aucune dans le contrat. Sans `statsByTier`,
  mains inchangées ; la projection au plafond (`projectMainToCeiling`) ne touche pas ces mains (`source` ≠ `option`)
  et garde le breakthrough, donc le palier.
- ✅ **Affichage.** `adapter.ts` écarte `uniquePassive` comme `eePassive` (commentaire du tri par `source`) : le
  texte du passif dit déjà « Reduces Speed of the wielder by 30% ». Le catalogue des mains du Builder
  (`BuilderScreen.tsx`) et le filtre de main du moteur (`engine.ts`) ne gardent que `option` : rien à changer.
- ✅ **Calcul** (`composeBuild.ts`). La RES en taux d'un `fromBuff` arrive déjà dans `buffPct.effRes`, lu par
  `composeMultStat` en `gearBuffPct` : prouvé par un test, rien changé. La vitesse en taux n'avait pas de canal
  (`buffPct.spd` est du plat, main de l'EE `ST_SPEED OAT_ADD 40`) : `addPieceToBuckets` route un `fromBuff` en %
  de `spd` vers `buffPct.spdRate`, et `finalStatsFromBuckets` l'ajoute au taux du héros posé par G8 avant l'unique
  `applySpdRate` : `trunc(total × (1000 + héros‰ + équipement‰) / 1000)`. `computeFinalStatsFromPrefix` passe par
  les mêmes fonctions (test d'équivalence au bit près vert). `spdRate` entre dans `CP_RATE_KEYS` (`engine.ts`) ;
  l'en-tête de la dominance dit pourquoi la monotonie tient : taux du héros ≥ 0, seul taux négatif d'équipement
  −30 % sur l'unique arme, somme > −1000 ‰, et la vitesse croît avec le taux à total ≥ 0.
- ✅ **Textes.** `docs/reference.md` § 1.3 (nouvelle source, puce de convention), § 1.5 (point 3 : canal
  `buffPct.spdRate`, RES par `gearBuffPct`) et § 2.1 (paragraphe SPD, qui disait « le passif de noyau seul »), miroirs
  dans `wiki/Engine-Reference.md`.
- ✅ **Tests.** `packages/core/test/unique-passive.test.ts` (contrat réel) : armes 24 et 93391 aux breakthrough 0
  et 4 → une main `uniquePassive` SPD −30 % ; 1797 → RES +20 % au 0, +40 % au 4 ; breakthrough 7 → dernier palier ;
  Surefire Greatsword (754, sans `statsByTier`) → mains identiques avec et sans la table ; les 16 objets du contrat
  sont des armes ou accessoires et produisent tous une main. `apps/renderer/test/uniquePassive.test.ts` : le taux
  dans `buffPct.spdRate` et pas dans `buffPct.spd` ; fiche à 220 SPD → 154 ; Snow fusionnée lv100 (149 + 45 SPD
  plats) avec Phantasm → `trunc(194 × 743 / 1000)` ; chemin incrémental identique au complet (Phantasm, Briareos,
  EE plat) ; dominance : de deux armes identiques sauf le taux, celle à −30 % est éliminée dans les deux ordres,
  jamais l'autre ; `toUiPiece` ne l'affiche ni en main ni en effet ; Briareos au breakthrough 4 sur RES 150 →
  `composeMultStat(res, 0, 0, 40)` = 210. CP (`calcBattlePower`, fiche de test ATK 3000 / DEF 800 / HP 8000 / CHC 60
  / CHD 180 à 220 SPD) : 36 135 sans l'arme, 31 371 avec, soit −4 764 (l'écart croît avec l'ATK, d'où les ~8 000 de
  l'item sur une fiche plus offensive). Rejeu des passifs uniques qui entrent dans la fiche (lecture seule de
  `outerpedia-gamedata/parsed` et `data/derived`) : 10 lignes, 5 d'arme (`BID_ITEM_UO_WEAPON_21`, niv. 1 à 5,
  12 objets) et 5 d'accessoire (`BID_IRREGULAR_UO_ACC_05`, niv. 1 à 5, 4 objets), toutes couvertes par un
  `statsByTier` lu ici, mêmes valeurs ; aucune ligne de talisman. `npm run typecheck` : dernière ligne `tsc --noEmit`
  (renderer) sans erreur ; `npm test` : dernière ligne `Tests  440 passed (440)` (core 121, desktop 79).
- ⏳ Rien à faire pour les talismans au rejeu (aucune ligne). Hors périmètre, vu en passant : `priorityScoreOf` et
  `magnitudeScoreOf` (`engine.ts`) somment toutes les mains non combat, `uniquePassive` compris, contre
  `ROLL_NORMS` (le −30 % de Phantasm pèse comme −30 SPD plats, −1,5 jet, dans le classement Score sans CP) ; même
  traitement déjà pour `singularity` / `eePassive`. À trancher si le pré-tri du mode Score doit l'ignorer.

### ⚡ Passif de cœur au palier de fusion capturé, vitesse du noyau en taux dans les deux compositeurs (2026-10-18)
- ✅ **Pourquoi.** `composeCharStats` ajoutait `ingredients.corePassive` (un seul bloc, au niveau max) à tout
  fusionné quel que soit son palier : Notia en fusion 1 à 4 recevait EFF +50 %. Et la vitesse en taux du noyau
  (Snow / Lisha fusionnées, +4,3 %) arrivait cuite en plat (+6 / +5) : Snow lv1 / 20 / 40 (LB0) à 139 / 142 / 145
  contre 138 / 141 / 144 en jeu, et le taux ne touchait jamais la vitesse de l'équipement (+40 SPD plats → 195 au
  lieu de 197). La règle du client (`CSkillManager.Create`, `CFormula.CalcFinalStat`) : Skill_23 au niveau du palier
  de fusion, et la vitesse en taux entre dans `BuffValueRate`, qui multiplie la vitesse entière (base, évolutions,
  équipement) avec troncature. La donnée était déjà dans le contrat (`corePassiveByFusion`, B56 d'outerpedia, hash
  `79508390003b` identique des deux côtés) : pas de `data:sync`.
- ✅ **Types** (`core/gamedata.ts`). `CharacterIngredients.corePassiveByFusion?: Record<string, StatBlock & { spdPct
  }>`, optionnel (cache d'avant le 16/10) ; `corePassive` devient optionnel lui aussi (le format 2 le retire) et son
  commentaire dit qu'il n'est plus lu qu'en repli. `docs/data-schema.md` et `wiki/Data-Schema.md` décrivent le
  champ, à côté des paliers de set.
- ✅ **Palier** (`core/compose-stats.ts`). `ComposeOptions.fusionLevel` ; `pickCoreBlock` prend la clé du palier,
  la plus haute quand le palier est absent ou 0 (même repli « max-everything » que les niveaux de compétence), zéro
  pour une clé introuvable ; sans `corePassiveByFusion`, l'ancien `corePassive` exactement comme avant, vitesse
  cuite comprise (commenté). Les trois appelants (`engine.ts` `precomputeContext`, `BuildsScreen`, `BuilderScreen`)
  passent `fusionLevel: <héros>.fusionLevel` ; l'oracle du wiki ne le passe pas (couche `full` = palier 5, dit dans
  son commentaire).
- ✅ **Vitesse en taux, une seule règle.** `applySpdRate(total, ratePct)` (core) = `trunc(total × (1000 + taux‰) /
  1000)`, total renvoyé tel quel à taux nul. Le compositeur expose `scaling.spd = { value, buffPct }` (vitesse avant
  taux, somme des `spdPct` de la fiche — aujourd'hui le noyau seul) et `noGearStats.spd = applySpdRate(value,
  buffPct)`. Côté équipement, `finalStatsFromBuckets` (donc `computeFinalStats`, `computeFinalStatsPlusRoll` et
  `computeFinalStatsFromPrefix`) part de `scaling.spd.value`, ajoute plat, EE et set % comme avant, puis applique
  le taux une fois au total : le `noGearStats.spd` déjà multiplié que reçoivent les appelants en `baseline` n'est
  plus lu pour la vitesse, et les appelants n'ont rien à recalculer. `ScalingMap.spd` est optionnel (une carte
  construite à la main dans les tests retombe sur `baseline.spd`, taux 0), `intrinsicStats.spd` inchangé. La
  vitesse de set reste `floor(base × pct / 100)` (item « Mineurs de fiche ») sur la vitesse avant taux, et le taux
  multiplie le total qu'elle produit. L'en-tête de la dominance (`engine.ts`) dit pourquoi la monotonie tient (taux
  au-dessus de −100 %, aujourd'hui ≥ 0) ; `spd` était déjà dans `CP_RATE_KEYS`.
- ✅ **Contrat, règle (b).** `SUPPORTED_SOLVER_SCHEMA` passe à 2 dans `apps/desktop/src/data-sync.ts` et
  `scripts/solver-schema.mjs` ; le commentaire dit ce qu'est le format 2 (`corePassive` retiré,
  `corePassiveByFusion` seul). Les tests de `data-sync.test.ts` qui prenaient 2 pour « plus récent » passent à 3,
  le schéma 2 est lu (REPO et CHECKOUT), les deux jumeaux acceptent 2 et refusent 3.
- ✅ **Textes.** `docs/reference.md` § 1.4 (point 7 et sortie `scaling.spd`), § 1.5 (point 3 : la vitesse n'est plus
  additive simple quand un taux existe), § 2.1 (paragraphe SPD) et leurs miroirs de `wiki/Engine-Reference.md`,
  dont la ligne de `compose-stats.test.ts` de son § 3.3 (« known divergence » n'existe plus ; `docs/reference.md`
  § 3.3 n'a pas cette ligne, laissé tel quel).
- ✅ **Tests.** `packages/core/test/compose-stats.test.ts` : le `describe` « known divergence » devient un accord
  avec `clientCalcFinalStat` (Snow 138 / 141 / 144 / 148 aux lv1 / 20 / 40 / 60 LB0, égal à lv100 LB0, lv120 LB3 et
  à tous les niveaux) ; la garde des données vérifie que seuls 2700003 et 2700005 portent un `spdPct` et qu'aucun
  bloc de noyau ne porte de vitesse plate (et lit les blocs par palier) ; Notia lv100 : EFF 170 sans le +50 % aux
  fusions 1 et 4, 255 à la 5, palier 0 ou absent = 5, palier inconnu = zéro ; Lisha 124 à tous les niveaux ; un
  fusionné sans `corePassive` (format 2) compose à l'identique ; aucun non-fusionné n'a de taux ; repli sans
  `corePassiveByFusion` épinglé sur les chiffres d'avant ce lot (Snow 139 / 142 / 145 / 148 / 155 / 163, autres
  stats inchangées ; Notia EFF 255 même en fusion 1). `apps/renderer/test/coreFusionSpeed.test.ts` (nouveau) :
  Snow fusionnée lv100 + 40 SPD plats → 197, sans équipement = la vitesse no-gear, Lisha 124 à tous les niveaux,
  `computeFinalStatsFromPrefix` identique au bit près au chemin complet avec taux (EE `fromBuff` comprise), héros
  sans taux = somme d'aujourd'hui. Restent verts sans retouche : `core-fusion-captures.test.ts` (Snow lv100 155),
  les stat-locks, les équivalences « set-bonus hoist » et accumulateur incrémental de `solver.test.ts`,
  `coreFusion.test.ts`. Comparaison ancien / nouveau compositeur sur toutes les fiches (options par défaut, lv1 / 50 / 100 / 120) :
  seule Snow fusionnée bouge.
  `npm run typecheck` : dernière ligne `> tsc --noEmit`, code 0 ; `npm test` : `Tests  116 passed (116)` (core),
  `Tests  79 passed (79)` (desktop), `Tests  432 passed (432)` (renderer).
- ✅ **Oracle du wiki** (`npm run oracle:wiki -- --out` vers un dossier temporaire, comparé à
  `../outerpedia/src/lib/data/fixtures/gear-solver-oracle.json`) : trois lignes changent, toutes Snow (2700003),
  couche `full`, vitesse lv1 139 → 138, lv20 142 → 141, lv40 145 → 144. Lisha identique (124 = 119 + 5 =
  `trunc(119 × 1,043)`), Notia identique (palier max).
- ⏳ **Côté outerpedia (Sevih)** : la fiche du wiki (`src/lib/data/char-progression.ts`, `sheetPassives` et
  `blockToParts`, `docs/TODO.md` d'outerpedia l.62-66 et l.76-79) et la régénération de la fixture de l'oracle ;
  son test d'oracle reste vert tant qu'elle n'est pas régénérée. Puis l'étape (c) — retrait de `corePassive`,
  `schema` 2 — seulement une fois publiée la release de gear-solver qui porte ce lot.
- ⏳ Hors lot : M5 (niveaux de compétence des fusionnés), vitesse de set et autres mineurs de fiche, uniques
  d'équipement (G9, qui ajoutera le taux de vitesse de l'équipement au même `applySpdRate`), version et release.
  Rin (2700019) et Eliza (2700035) n'ont ni `corePassive` ni `corePassiveByFusion` : sans noyau, comme avant.

### 🗑️ Capture — retrait de la source émulateur, Steam et import manuel seulement (2026-10-16)
- ✅ **Décision de Sevih du 16/10** : le jeu étant sur Steam, tout le pipeline émulateur part (retiré, pas
  désactivé). Restent deux entrées de données : le plugin BepInEx du client Steam et l'import manuel de fichiers
  (« Manual fallback »), sans changement de comportement pour l'un comme pour l'autre.
- ✅ **Supprimés** : `tools/capture/` en entier (`capture.ps1`, `disarm.ps1`, `addon.py`, `cert/c8750f0d.0`,
  `scripts/bind_cert.sh`, `scripts/redir.sh`, README), `apps/desktop/src/emulator-detect.ts`, `mitm-provision.ts`,
  `capture-ca.ts`, `apps/desktop/test/capture-ca.test.ts`, `apps/renderer/src/emulator.ts`, `.gitattributes` (ses
  deux règles visaient les `.sh` poussés par adb et l'addon Python : plus aucun fichier de ce type).
- ✅ **Desktop.** `api-handler.ts` perd `/api/capture/run`, `/api/capture/disarm`, `/api/emulators`,
  `/api/preflight`, `/api/capture/manual-device`, `streamPs`, `isArmed`, `captureRunArgs`, `readJsonBody` et les
  champs `captureDir` / `manualDevice` / `bundledAdb` / `captureScriptArgs` / `prepareCapture` d'`ApiConfig` ;
  `/api/capture/status` rend `{ captured, userItemMtime }` (le suiveur Steam s'en sert toujours) ; le Wipe ne
  connaît plus de 409 « armed » et le write-back `POST /api/captured/user-item` n'est plus refusé que plugin Steam
  actif (inchangé). `server.ts` perd `captureScriptArgs` et `disarmIfArmed` ; `main.ts` ferme simplement le serveur
  au `before-quit`. `paths.ts` perd `CAPTURE_DIR`, `BUNDLED_ADB`, `CAPTURE_CA_DIR`, `MANUAL_DEVICE`. `download.ts`
  (`downloadVerified` / `expandZip`) reste, il sert à BepInEx.
- ✅ **`CAPTURE_OUT` reste** : le plugin Steam y écrit (`OutDir`) et l'import le relit. En dev il quittait
  `tools/capture/out` (dossier supprimé) pour `.cache/capture-out` (`paths.ts` et `vite.config.ts`, déjà ignoré
  par `.cache/`) ; packagé, `<userData>/capture-out` ne bouge pas.
- ✅ **Nettoyage au lancement** (`apps/desktop/src/legacy-cleanup.ts`, appelé par `main.ts` à chaque démarrage,
  sans effet une fois fait) : supprime `<userData>/capture-ca/` (la CA générée par S1, clé privée comprise).
  `capture-out/` sert encore à Steam, il reste ; seuls les fichiers propres au pipeline y partent (`.mitm.pid`,
  `mitm.log`, `mitm.log.err`, `game.flows` — ce dernier peut contenir tout le trafic, en-têtes compris). Au-delà de
  la liste du lot, et pour la même raison : `<userData>/bin/mitmproxy/` (le `mitmdump.exe` téléchargé, que des
  antivirus classent PUA) et `<userData>/manual-device.json`. Un fichier verrouillé est sauté et retenté au
  lancement suivant ; chaque suppression est loggée.
- ✅ **Renderer.** `CaptureSource` et `CAPTURE_SOURCE_KEY` disparaissent de `steam.ts` : plus de préférence de
  source, `gs.capture.source` n'est plus lu, donc une valeur `"emulator"` déjà sauvée se lit comme Steam sans
  message (idem `gs.debug.captureFlows`). Le suivi des snapshots tourne toujours (plus de garde
  `source === "steam"`). Sans Steam installé, l'app montre ce qu'elle montrait déjà à un utilisateur Steam sans
  jeu : « OUTERPLANE not found in Steam » sur Home, le Manual fallback en bas de fenêtre ; le texte de l'étape 1 du
  wizard et l'infobulle du badge renvoient à cet import au lieu de « switch the source ». Settings : plus de
  sélecteur de source (`SourcePicker`), plus de `SetupPane` à quatre étapes, `ManualDeviceSection`,
  `CurrentStepCard`, `ReadyCard`, copies par marque ni option Debug `game.flows` ; Setup = le wizard Steam seul.
  Header : plus d'`EmulatorBadge` ni Arm/Disarm, `CaptureControls` = les contrôles Steam. Home : CTA et carte
  santé Steam seuls, pastille Live/Idle. Textes ajustés : description et confirmation du Wipe (plus de
  `game.flows` ni de « blocked while armed »), état vide d'Inventory, messages 409 du Builder et du Worklist,
  en-tête de `LogView` (les lignes `[spawn error]` / `[detect error]` n'existent plus).
- ✅ **Packaging.** `apps/desktop/package.json` : les cinq entrées `tools/capture/*` et `bin/adb` sortent de
  `build.extraResources` (pas d'entrée mitmproxy). **Écart au lot, assumé** : le script `fetch-binaries` et
  `scripts/fetch-binaries.mjs` restent, car ils construisent aussi le DLL du plugin Steam (`resources/capture-steam`,
  mappé par `extraResources`) et `build/icon.ico` — la règle « ce qui sert aussi à Steam reste » l'emporte ; seul
  `provisionPlatformTools` (adb) en sort. `scripts/before-pack.mjs` et `packaging.test.ts` restent (la garde
  « jamais de CA dans l'installeur » reste vraie). Aucune dépendance ne servait qu'à l'émulateur.
- ✅ **`.gitignore`** perd `apps/desktop/resources/bin/`, `tools/capture/dumps/`, `*.flows`, `*.log.err` et les trois
  lignes `tools/capture/cert/…`. Gardées, avec leur commentaire mis à jour, parce que des fichiers existent encore
  sur les postes : `tools/capture/out/` (données de compte des anciens setups dev, présentes ici) et
  `apps/desktop/resources/prod-cert/` (clé privée d'anciens builds, encore visée par la garde de `before-pack`).
- ✅ **Plugin Steam.** `GearSolverCapture.csproj` : un commentaire (« no emulator » → « no root »), sans effet sur la
  sortie. `src/Plugin.cs` **non touché** : ses deux commentaires qui citent `tools/capture/addon.py` changeraient
  le DLL et feraient proposer « Update plugin » à chaque joueur.
- ✅ **Docs.** `README.md`, `docs/architecture.md`, `docs/reference.md` (§ 1.1 réécrit pour le plugin, write-back),
  `docs/STATUS.md`, `docs/roadmap.md`, `docs/data-schema.md`, `docs/design-prompt.md`,
  `docs/design/home-dashboard-brief.md`, `docs/design/settings-redesign-brief.md`, `tools/capture-steam/README.md` ;
  wiki : `Capture-Pipeline.md` réduit à la capture Steam (le wiki n'a pas d'autre page Steam : liens conservés),
  `Using-the-App.md`, `Getting-Started.md`, `FAQ.md` (nouvelle entrée « I used the emulator capture of an older
  version — what now? »), `Home.md`, `Architecture.md`, `Roadmap.md`, `Engine-Reference.md`, `Data-Schema.md`.
  Commentaires de `packages/core` (`raw.ts`, `equip.ts`, `compose-stats.test.ts`) recalés. `docs/todo.md` : l'item
  « Support mobile et émulateur » sort, le cast `as PreflightResult` de l'item « Casts JSON » aussi. Les deux
  « ⏳ À valider sous Windows (LDPlayer) » des entrées S1 et S4 plus bas deviennent **sans objet** (entrées non
  réécrites). Notes joueur `[Unreleased]` : retrait, nettoyage de la CA, et ce qui reste sur un émulateur équipé —
  d'après `bind_cert.sh`, la CA n'était posée que par un `mount --bind` sur `/system/etc/security/cacerts`, non
  persistant : elle disparaît au redémarrage de l'instance ; restent des fichiers inertes (`/sdcard/c8750f0d.0`,
  `/sdcard/bind_cert.sh`, `/sdcard/redir.sh`, `/data/local/tmp/cacerts/` côté root), à supprimer à la main.
- ✅ **Tests.** `api-handler.test.ts` : cas `.mitm.pid` / armed / `captureRunArgs` retirés, Wipe sur les fichiers
  Steam, nouveau cas « les routes émulateur ne sont plus servies » (+ forme de `/api/capture/status`). Nouveau
  `legacy-cleanup.test.ts` (2) : suppression ciblée (snapshots et `seen-paths.log` gardés), sans effet sans les
  dossiers et au second passage. `paths.test.ts` sans `MANUAL_DEVICE` / `CAPTURE_CA_DIR` ;
  `captureStream.test.ts` / `snapshotFollower.test.ts` suivent les types.
- ✅ **Vérifié.** `npm run typecheck` sans erreur (dernière ligne `> tsc --noEmit`, renderer). `npm test` : core
  « Tests 105 passed (105) », desktop « Tests 75 passed (75) » (84 avant : −5 `capture-ca`, −6 `api-handler`, −1
  `paths`, +3 nouveaux), renderer « Tests 427 passed (427) ». `npm run desktop:build` passe. `git grep -il -E
  "emulator|ldplayer|adb|mitm"` ne rend plus que l'historique (`docs/changelog.md`, versions passées de
  `docs/release-notes.md`), ce qui nomme le retrait ou le nettoyage (`main.ts`, `legacy-cleanup.ts` et son test,
  `api-handler.test.ts`, `docs/architecture.md`, `wiki/Architecture.md`, `wiki/FAQ.md`, `[Unreleased]`) et des
  faux positifs (`readBody`, `padBottom`, `readBepinexVersion`, `commitMsg`, un hash de `package-lock.json`).
  `git diff --stat` hors cette entrée : 67 fichiers, +516 / −3049, dont 13 fichiers supprimés (−1359).
- ✅ **Poste local (hors git).** Supprimés ici : `apps/desktop/resources/bin/` (adb + mitmdump, désormais non ignoré :
  le pré-contrôle « arbre propre » de `release.mjs` aurait bloqué) et les `emulator-detect.js`, `capture-ca.js`,
  `mitm-provision.js` (+ `.map`) restés dans `apps/desktop/dist/` (`tsc` ne nettoie pas, et electron-builder emballe
  `dist/**/*`).
- ⏳ **Sevih.** Dans l'app : Settings sans choix de source, une capture Steam qui aboutit, l'import manuel, et
  `capture-ca/` (avec `bin/mitmproxy/`) disparu de `%APPDATA%\Outerpedia Gear Solver`. Sur le fixe : supprimer
  `apps/desktop/resources/bin/` et vider `apps/desktop/dist/` avant la prochaine release. Sur les deux postes :
  déplacer `tools/capture/out/` vers `.cache/capture-out/` puis réinstaller le plugin en dev (son `OutDir` pointe
  l'ancien dossier) ; la ligne `tools/capture/out/` du `.gitignore` pourra partir ensuite. Les deux commentaires
  `addon.py` de `Plugin.cs` sont à recaler au prochain changement du plugin.
- ⏳ **Repéré hors périmètre.** Le Wipe n'est pas refusé quand le plugin Steam est actif (le write-back, lui, l'est) ;
  l'item todo « bouton capture natif en packagé » date d'avant la source Steam.

### 🎮 Capture Steam — appid, racines Steam et BepInEx lus dans la référence d'outerpedia (2026-10-16)
- ✅ **Une seule source pour le client Steam.** Ce qu'il faut savoir du client Steam vit désormais dans outerpedia,
  `data/curated/game-client.json` (blocs `steam`, `client`, `bepinex`) ; gear-solver en garde une copie committée,
  `apps/desktop/src/game-client.json`, identique octet pour octet. Elle n'est ni dans `data/derived/` ni dans
  `SOLVER_FILES` : ce n'est pas une table du contrat solver, `tsc` l'émet dans `dist/` avec le reste du process
  principal et aucune installation ne la télécharge — la version de BepInEx et son sha256 restent figés dans chaque
  release.
- ✅ **`data/sync.mjs`** (`npm run data:sync`) la recopie depuis le checkout déjà trouvé par
  `findOuterpediaCheckout`, après les tables, avec la même règle : référence absente → message
  `missing reference: …` et sortie 1. En-tête du script complété.
- ✅ **`steam-capture.ts`** importe la copie (`import gameClient from "./game-client.json" with { type: "json" }`) :
  `OUTERPLANE_APPID` (`String(steam.appId)`), `GAME_EXE`, `BEPINEX_VERSION`, `BEPINEX_SHA256`, `BEPINEX_URL` et les
  racines Windows de repli de `findSteamRoot` (`steam.roots.windows`, passées par `normalize`) en sont lus ; mêmes
  noms d'export, mêmes valeurs. La clé de registre reste écrite en dur (hors de la liste du lot). Les deux chemins
  d'import vérifiés : `tsc -p . --outDir <scratch>` émet `game-client.json` et le module compilé, importé par Node,
  rend `4247320 OUTERPLANE.exe 5.4.23.5` ; `loadConfigFromFile` de Vite sur `apps/renderer/vite.config.ts` charge la
  config et liste `../desktop/src/game-client.json` dans ses dépendances (middleware du dev).
- ✅ **`GearSolverCapture.csproj`** : la liste des chemins de jeu reste (chemins de compilation sur les postes de
  Sevih, `-p:GameDir` gagne), un commentaire renvoie à `steam.roots` de la référence comme liste de vérité. Les
  relevés « build 24947556 » de `tools/capture-steam/README.md` ne bougent pas.
- ✅ **Docs.** `docs/architecture.md`, partie `tools/capture-steam` : une phrase sur la référence, sa copie et son
  rafraîchissement par `data:sync`.
- ✅ **Tests.** Nouveau `apps/desktop/test/game-client.test.ts` (2) : la copie est égale en profondeur (JSON parsé)
  au fichier du checkout d'outerpedia quand il est trouvé, sautée sinon avec « (skipped: no outerpedia checkout
  found) » dans son nom (la CI n'a pas de checkout) ; les exports de `steam-capture.ts` égalent la copie.
  `steam-status.test.ts` vert sans retouche.
- ✅ **Données.** `npm run data:sync` (outerpedia à `79868b8b`) : « synced 19 tables », version `77bba3140a60`,
  puis « synced game-client.json » ; `data/derived/` inchangé, seule la copie apparaît.
- ✅ **Vérifié.** `npm run typecheck` : les trois `tsc` sans erreur (dernière ligne `> tsc --noEmit`, renderer).
  `npm test` : core « Tests 105 passed (105) », desktop « Tests 84 passed (84) », renderer « Tests 427 passed
  (427) ».
- ⏳ **Laissé.** Afficher le client de référence (`client.version`, `client.buildId`) à côté de `build <id>` dans
  Settings, et avertir quand le client installé diffère : lots à part. La release qui embarque la copie reste à
  Sevih.

### 🛡️ Sets — niveau lu du contrat (paliers par pièce, `ignoreLowSet`), clé de dominance au niveau, sets de combat hors CP (2026-10-16)
- ✅ 🔴 **M1 + O5 — une seule fonction de niveau de set, lue du contrat.** outerpedia émet désormais la règle et ses
  données (`levels[].breakLimitCounts`, `levels[].ignoreLowSet` dans `sets.json`, ajouts seuls, `schema` 1 ;
  `SUPPORTED_SOLVER_SCHEMA` inchangé). Nouveau `packages/core/src/set-level.ts` (exporté par `index.ts`) :
  `pieceSetLevel(def, bt)` = la ligne dont `breakLimitCounts` contient le breakthrough ; `wornSetRows(def, bts)`
  rend la ligne du 2P (minimum des 2 meilleures pièces), celle du 4P (minimum des 4 meilleures) et `drop2`, le 2P
  effacé par l'`ignoreLowSet` de la ligne du 4P — stat par stat comme `CStatValue.SetSetItemValue` (même `st`), et
  pour un 2P d'effet de combat seulement si le 4P de cette ligne en est un aussi (`CreateBuffSetItem` ; Fortification
  niveau 2 porte le drapeau avec un 4P vide : rien n'est effacé). Repli commenté quand les champs manquent (cache
  d'avant C20) ou qu'aucune ligne ne liste le breakthrough : l'ancienne règle exacte (niveau 2 seulement si toutes
  les pièces sont BT4, même ligne pour 2P et 4P, sans `ignoreLowSet`), jamais la règle par pièce sans
  `ignoreLowSet` (Vitesse `[4,4,3,3]` vaudrait 38 %). `SetLevel` (`core/gamedata.ts`) gagne les deux champs,
  optionnels. `computeSetBonuses` (`composeBuild.ts`) groupe les breakthroughs par set et lit 2P et 4P dans leurs
  lignes ; même signature, même ordre de sortie, appel hors de la boucle talisman inchangé (le test « set-bonus
  hoist » de `solver.test.ts` passe, sur le repli puisque sa fixture n'a pas les champs). `BuildEffectsPanel`
  (`BuilderScreen.tsx`) lit `wornSetRows` : texte du 2P depuis la ligne du 2P, du 4P depuis celle du 4P, 2P effacé
  non affiché ; seul écart visuel, le voulu : un set en mélange BT4/BT3 montre le texte de la ligne du jeu (ex.
  Attaque `[4,4,3]` : « Attack +35% » au lieu de « Attack +30% »).
- ✅ 🔴 **Dominance au niveau de set.** `setKeyOf` de `pruneDominatedForCp` (`engine.ts`) passe par le nouveau
  `armorSetKeyOf(g, sets)` = `armorSetId|pieceSetLevel` : une BT3 ne peut plus éliminer une BT4 du même set (sur le
  repli, la clé vaut BT4 → 2 sinon 1, ce qui sépare aussi les pièces que l'ancienne règle distinguait). Docstring de
  `pruneDominatedForCp` suivie.
- ✅ 🔴 **C1, côté gear-solver.** La lecture reste « rien sans `st` » (`p2`/`p4` nul ou `ST_NONE` → rien). Le
  `sets.json` synchronisé porte le correctif C1 d'outerpedia : Pulvérisation (17), Faiblesse (20), Augmentation (21)
  sans stat à tous les niveaux, Immunité (18) sans stat au 4P niveau 2. Aucun champ d'effets de combat dans
  `sets.json` (clés de `levels[]` : `level`, `p2`, `p4`, `p2_desc`, `p4_desc`, `breakLimitCounts`, `ignoreLowSet`) ;
  un test vérifie qu'un tel champ posé à côté de `p2`/`p4` n'atteint jamais la liste de stats.
- ✅ **Docs.** `docs/reference.md` § 2.6 et `wiki/Engine-Reference.md` décrivent la règle par pièce, `ignoreLowSet` et
  le repli, et la ligne `sets.json` de leur table des sources nomme les deux champs ; `docs/data-schema.md` et
  `wiki/Data-Schema.md` décrivent les deux champs ; commentaire de `BuildEffectsPanel` réécrit.
- ✅ **Tests.** Nouveau `packages/core/test/set-level.test.ts` (12) sur le contrat réel de `data/derived` : Attaque
  `[4,4,3]` → 35 %, `[4,4,3,3]` → 35 + 20, `[4,4,4,3]` → 35 + 20, `[4,4,4,4]` → 35 + 25, `[3,3]` → 30 ; Vitesse
  `[4,4,3,3]` → 25 % (`drop2`), `[4,4]` → 13 %, `[4,4,4,4]` → 13 + 12 ; Pénétration `[4,4,3,3]` → 4P niveau 1 seul ;
  repli (mêmes lignes sans les champs) → 30, 30 + 20, 30 + 20, 35 + 25, 30, Vitesse 25 / 13, Pénétration 20, les
  résultats d'avant ce lot ; breakthrough non listé → repli ; lignes construites pour le « stat par stat » et
  Fortification niveau 2. `apps/renderer/test/setBonusKeys.test.ts` (+16) : `computeSetBonuses` sur le contrat réel
  (Attaque `[4,4,3]`, `[4,4,3,3]`, Vitesse `[4,4,3,3]`), champ d'effets de combat ignoré, et la garde C1 (sets 17, 20,
  21, 18 aux BT `[3,3,3,3]`, `[4,4,4,4]`, `[4,4,3,3]` → aucune stat). `apps/renderer/test/dominance.test.ts` (+2) :
  `armorSetKeyOf` (`1|1`, `1|2`, `—`) ; X BT3 domine Y BT4 en stats brutes, la clé par set seul garde X, la nouvelle
  garde les deux, et `solveChunk` en CP sur trois BT4 d'Attaque met Y en tête, CP de Y > CP de X.
- ✅ **Rejeu des scripts de la revue** (copie hors du dépôt, avant = `git archive HEAD`, après = l'arborescence du
  lot). `t2` : avant, build X (BT3) 19 959 CP, build Y (BT4) 20 091, prune `[X]` ; après, X 20 033 (son 2P passe au
  niveau 2 : `[4,4,4,3]`), Y 20 091 ; le script garde sa clé d'origine (`armorSetId`, toujours `[X]`), la même ligne
  avec `armorSetKeyOf` donne `[X, Y]`. `sets.ts` (§ A) : avant, `4/4/3` solveur 300 contre 350 en jeu, `4/4/3/3` et
  `4/4/4/3` 300 + 200 contre 350 + 200 ; après, les quatre cas égaux au jeu. Le § B (set Vitesse sur une base avec
  OAT_ADD, Claire 136 contre 133…) est inchangé, hors périmètre.
- ✅ **Données.** `npm run data:sync` (outerpedia à `ba3e08e0`, dernier commit du contrat `987e141e`) : « synced 19
  tables », version `b5b2bb33b258` ; `git diff --stat data/derived` vide, le contrat C20 était déjà synchronisé
  (`1596168`, puis `f7c9f2d`).
- ✅ **Vérifié.** `npm run typecheck` : les trois `tsc` sans erreur (dernière ligne `> tsc --noEmit`, renderer).
  `npm test` : core « Tests 105 passed (105) », desktop « Tests 82 passed (82) », renderer « Tests 427 passed
  (427) ».
- ⏳ **Laissé.** `GearDetail.tsx` (l. 86, fiche d'une pièce seule) garde `bt >= 4 ? 2 : 1` pour choisir sa ligne :
  vue d'une pièce, hors du lot, pourrait lire `pieceSetLevel`. Le set Vitesse sur une base avec OAT_ADD (mineurs de
  fiche) reste ouvert. Sevih : la release qui porte ce lot peut sortir (pas de montée de `schema`).

### 🧭 Builder et Worklist — ΔCP dit « projeté contre réel », le build le plus récent gagne, talisman conseillé lu en « préféré » (2026-10-16)
- ✅ 🔴 **M11 — le ΔCP du Builder dit sa base.** `deltaCp` (`build.cp − composition.currentCp`, `BuilderScreen.tsx`)
  compare le build compté dans le mode de reforge des résultats (`resultsReforge.reforgeMode`) à l'équipement tel
  qu'il est : en +10R6 un build identique au loadout affichait un ΔCP positif sans le dire. Décision de Sevih (15/10)
  appliquée : le calcul ne change pas, le libellé dit la base. Fonction pure `deltaCpLabel` (nouveau
  `apps/renderer/src/lib/deltaCp.ts`) : en `disable` (« Maxed only » y force déjà les résultats) → `ΔCP +X` inchangé,
  sans infobulle ; sinon `ΔCP +X vs equipped (build at +10R6)`, le libellé du mode tiré de `REFORGE_MODES`, et
  l'infobulle « The build is projected to +10R6; your equipped gear is counted as it is now. ». Seul endroit où ce
  ΔCP est affiché (recherche de `deltaCp`/`ΔCP` dans `apps/renderer/src`) ; `docs/solver.md` (diff par slot) précisé,
  et le même paragraphe, absent du miroir, ajouté à `wiki/Solver.md`. Test `test/deltaCp.test.ts` (2) : `disable` →
  `ΔCP +1,234` / `ΔCP -56` / `ΔCP 0` nus, `classic` → la mention `+10R6` et l'infobulle, `ascended` → `+15R9`.
- ✅ 🔴 **M12 — deux builds d'un même héros sur un même emplacement : le plus récent gagne.** `planWorklist`
  (`apps/renderer/src/lib/worklist/plan.ts`) ne comptait la contention qu'entre héros distincts : deux entrées du
  même héros visant l'arme avec W1 puis W2 passaient « applicable, 0 contention » et, la liste étant stockée la plus
  récente d'abord, le repli `equipAssignments` finissait sur la plus ANCIENNE. Décision de Sevih (15/10) appliquée :
  le propriétaire de chaque couple (héros, `WorklistChange.slot`) est l'entrée la plus récente (`createdAt`, à
  défaut l'ordre de la liste), lue sur toutes ses changes — appliquées et périmées comprises, pour qu'un build plus
  ancien ne défasse jamais une intention plus récente déjà en place. Une change actionnable d'une entrée plus
  ancienne sur ce couple sort de `assignments`, de la contention et de l'ordre, et va dans le nouveau champ
  `superseded: Map<entryId, Set<slot>>` du plan ; une entrée dont toutes les changes sont écartées ne compte plus
  dans `heroes`. `changeState` gagne `superseded` (lu de `supersededSlots`, jamais en même temps que `conflict`) et
  la carte de `WorklistScreen.tsx` affiche sous la ligne « Superseded by a newer build — skipped by Apply all. »,
  sans nouvelle action (« Apply locally » de la carte reste l'action explicite de l'entrée). En-tête de `plan.ts`
  et docstring d'`equipAssignments` (`equip.ts`) corrigés : l'ordre ne compte pas pour un lot cohérent, sans pièce
  pour deux héros ET sans deux pièces pour un même emplacement d'un héros. `worklistClaims` inchangé. Docs :
  `docs/solver.md` (état *superseded*), `wiki/Using-the-App.md`, ligne de `worklistPlan.test.ts` dans
  `docs/reference.md` / `wiki/Engine-Reference.md` (compte remis à 20). Tests (`test/worklistPlan.test.ts`, +6) :
  le cas de la revue (même héros, « new » W2 et « old » W1 sur l'arme, liste plus récente d'abord) → une seule
  assignation W2, « old » écartée sur `weapon`, `applicable` vrai, `heroes` 1 ; même cas liste inversée →
  `createdAt` décide ; une entrée ancienne à deux emplacements dont un seul repris → l'autre reste assigné ; deux
  héros sur une même pièce → contention inchangée ; `equipAssignments` (fetch stubé) sur ces assignations →
  W2 au héros, W0 et W1 libres ; la carte lit `superseded` sans `conflict`. Test de la revue rejoué sur une copie
  temporaire (`apps/renderer/test/tmp-wl.test.ts`, supprimée, non commitée) : avant `applicable true hasDeps false
  contended 0 assignments ["W2","W1"]`, après `applicable true hasDeps false contended 0 assignments ["W2"]`.
- ✅ 🟡 **`Talisman` de `/api/reco` lu en « préféré ».** outerpedia émet `Talisman?: RecoGearStat[]` dans chaque
  build ; le type `StructuredRecoBuild` (`translateReco.ts`) ne l'avait pas, le conseil était perdu. Décision de
  Sevih (15/10) appliquée : (a) `translateRecoBuild` le lit comme Weapon/Amulet (`effectPicks` prend maintenant
  l'état à poser) dans `RecoFilterPatch.talismanEffectPicks: Record<string, "preferred">`, référence non résolue →
  avertissement ; (b) `SolveFilters` gagne `talismanEffectPicks?` (`TalismanEffectConstraint` = `required` |
  `excluded` | `preferred`, absent = aucune contrainte) et `SolverFilters` du Builder `talismanEffectPicks`
  (`ChipState` gagne `preferred`) ; dans `precomputeContext` (`engine.ts`), `required`/`excluded` filtrent dans
  `allow()` comme pour les armes (clé `setId` de `equipment.json`, partagée par les variantes, ex. « 3029, 3129 »
  pour le Tactician's Charm 6★), et `preferred` s'applique juste après la construction des pools : si au moins une
  pièce du pool talisman (donc après tous les filtres d'`allow()`) porte l'un des `setId` préférés, le pool est
  restreint à celles-là, sinon il reste entier — jamais 0 build à cause d'un talisman préféré ; en « keep current »
  le talisman porté reste verrouillé (`lockedSlots`). (c) Reducer : `mergePreset` remplace `talismanEffectPicks` en
  bloc, `cycleEffectPick` gagne le groupe `talisman`, `preferred` repart sur `required` au clic ; `INITIAL_FILTERS`
  (donc `resetAll`) et `buildSolveFilters` le portent, le badge du bouton Effects le compte. (d) Le panneau
  `WeaponsAccessoriesPanel` devient « Weapons, accessories & talismans » (indice ajusté) avec un groupe Talismans
  tiré de l'inventaire par `effectCatalogFromInventory` (slot `talisman`) ; `EffectIconChip` rend `preferred` dans
  les styles de `required` avec un contour pointillé, `EffectBadge` un `~`, infobulle « preferred by the
  recommendation (click to require) ». (e) Après Get preset, `applyRecoBuild` ajoute « None of the recommended
  talismans is owned — any talisman will be used. » quand aucun talisman de l'inventaire n'a l'un des `setId`
  conseillés. (f) `filterPresets.ts` : `sanitizeTalismanEffects` accepte `preferred` et les `setId` en liste des 6★
  (« 3029, 3129 », que le filtre des armes, numérique seul, aurait jetés), un preset ancien sans le champ → `{}`.
  `heroFilters.ts` (session, écrit par le code courant) et `transfer.ts` (blobs bruts relus par
  `loadFilterPresets`) n'ont rien à changer. Docs : `docs/solver.md` / `wiki/Solver.md` (panneau), `wiki/Using-the-App.md`
  (Get Preset), ligne de `translateReco.test.ts` dans les tables de tests. Tests : `translateReco` (+3 : résolu →
  `preferred`, non résolu → avertissement, sans conseil → `{}`) ; nouveau `test/talismanPreferred.test.ts` (6, vrai
  contrat, `precomputeContext` sur un petit inventaire) : préféré possédé → pool réduit à lui et sa variante,
  non possédé → pool entier, possédé mais écarté par la classe ou par la portée « equipped » `none` → pool restant
  entier, `required` non possédé → pool vide, `required`/`excluded` possédés, keep current → le porté reste seul,
  champ absent → pool entier ; `filterPresets` (+4 : preset ancien → `{}`, `preferred`/`required`/`excluded`
  rendus tels quels, état ou clé inconnus jetés, `preferred` refusé sur une arme).
- ✅ Vérification : `npm run typecheck` → dernière ligne `> tsc --noEmit` (sortie 0) ; `npm test` → dernière
  ligne `Tests  409 passed (409)` (renderer ; core 93, desktop 82).
- ⏳ Sevih : regarder dans l'app le libellé du ΔCP en +10R6 et en Off, une carte Worklist écartée, et le groupe
  Talismans après un Get preset (contour pointillé, message quand le talisman n'est pas possédé).
- ⏳ Laissé : le conseil vise le `setId` du palier max de la famille (« 3029, 3129 ») — un Tactician's Charm 5★
  (`3018`) n'est pas reconnu comme préféré (même règle que les armes, hors périmètre). Après un Apply all,
  `reconcileWorklist` supprime l'entrée récente appliquée et l'ancienne redevient actionnable sur ce slot (règle de
  `reconcileWorklist`, non touchée). Le total « 300 tests » de `docs/reference.md` §3.3 était déjà périmé, non
  recompté.

### 💎 Moteur — gemmes complétées par la stat utile du héros, chaque pièce projetée à son propre plafond (2026-10-16)
- ✅ 🔴 **M7 — une priorité partielle ne laisse plus d'emplacement de gemme vide.** Les quatre allocateurs de
  `apps/renderer/src/lib/solver/gems.ts` s'arrêtaient au premier score ≤ 0 : avec `{ critDmg: 3 }` sur un pool
  15046 ×5 (ATK +4 %) + 15050 ×2 (CHD +4), le talisman recevait `[15050, 15050, 0, 0, 0]` et l'EE rien, le +20 %
  ATK des gemmes possédées sortait de la fiche et de la CP. Décision de Sevih (15/10) appliquée telle quelle :
  une fois la priorité servie (gemmes de score > 0 dans leur ordre, plafond CHC inchangé), les emplacements
  libres prennent les gemmes de score **exactement 0**, par gain relatif de `dmg` décroissant puis par magnitude
  brute (`value / ROLL_NORMS`, le repli `allowZeroPriority`). Forme conseillée retenue : `ScoredGem.fill`
  (optionnel ; absent = jamais posé en remplissage), posé par `scoreGemPool` à partir de deux nouvelles
  options — `fillGain` (gain `dmg` d'une gemme) et `noFill` (clés de priorité portant un `max` dans
  `filters.statFilters`, jamais posées en remplissage) — et trié après les scores positifs sans toucher à leur
  ordre (tri stable, départage seulement à score 0). Un seul parcours, `pickOrder` (les priorités jusqu'au
  premier score ≤ 0, puis les remplissages ; un score négatif n'est jamais visité), lu par `allocateGems`,
  `aggregateGemDelta`, `allocateGemsCapped` et `allocateGemsReachingCap` : la répartition affichée et le delta
  composé ne peuvent pas diverger. Plafond CHC : `allocateGemsCapped` saute aussi une gemme crit de
  remplissage au cap, et l'étage 2 d'`allocateGemsReachingCap` ne saute plus toute gemme crit mais celles
  posées au cap (équivalent pour les gemmes crit priorisées — il n'en reste qu'au cap après l'étage 1 —, et
  une gemme crit de remplissage suit le même saut) ; le chemin sans priorité crit du hot loop (`fs.critRate >
  102`) se déclenche aussi sur des gemmes crit de remplissage. Le gain `dmg` vient de `gemDmgGains`
  (`engine.ts`, à côté de `cpStatWeights`) : `computeCheapRatings(…).dmg` avec `meta.dmgStat`, `meta.dmgSec`
  et `meta.noCrit` (le modèle de `dmgTickGains`, panneau « DMG per 1 % »), gemme routée comme un sub
  (`computeFinalStatsPlusRoll`), pesé **une fois par solve** sur le build équipé du héros comme
  `reforgeTickWeights` (CHC au cap → 0, héros `noCrit` → CHC/CHD à 0, stat hors modèle → 0 puis magnitude).
  `precomputeContext` le passe à `scoreGemPool` ; `dmgStat`/`noCrit` y sont lus une fois et réutilisés pour le
  contexte rendu. Inchangé : SOLVE sans aucune priorité (aucun `fill` → `null` → gemmes serties), le score du
  build (`computeScore`), SOLVE CP sans priorité (poids CP — ses gemmes à poids 0 remplissent maintenant par la
  même règle). M8 non touché (`allocateGems` et `aggregateGemDelta` restent deux fonctions).
- ✅ 🟠 **M10 — chaque pièce projetée à son plafond réel.** `REFORGE_PLANS` projetait toute pièce en 6★ maxée
  (budget fixe 6 ou 9, main à +15 ascendée et passif de singularité en +15R9) : une arme 5★ `unique` +10 R5
  sortait en +15R9 avec 9 reforges, ATK 600 → 690 et DMG +50 %, ce que le jeu refuse
  (`CItem.IsSingularityActivate` : 6★ `unique` seulement ; `CUIItemSmelting` : budget = étoile sous 6★, 6 ou
  6 + 3 pour une 6★ ascendée). Nouvelle `pieceReforgePlan(piece, mode)` exportée : peut ascender ⇔ 6★ ET
  `unique` (`canAscend`) ; sinon plafond `REFORGE_PLANS.classic.ceiling` (+10, sans ascension ni passif) quel
  que soit le mode ; budget = `min(budget du mode, maxReforgesOf(piece, ascends && mode ≠ classic))`.
  `maxReforgesOf` prend un second paramètre `ascended` (défaut : l'état de la pièce) au lieu d'une deuxième
  copie de la règle 6/9. `projectPieceForReforge` lit ce plan — donc le moteur ET la bande de pièces du
  Builder, qui l'appelle déjà : la carte suit le score ; `projectMainToCeiling` reçoit le plafond par pièce et
  ne déclasse toujours pas une pièce au-dessus. `REFORGE_PLANS` reste le plafond du MODE ;
  `maxedFloorOf`/`meetsMaxedFloor` inchangés. Lié : `UiPiece.reforge.max` (`design/adapter.ts`) lit
  `maxReforgesOf` (9 pour une 6★ ascendée, au lieu de l'étoile). Textes : infobulles des trois modes
  (`REFORGE_MODES`, `BuilderScreen.tsx`), commentaires d'`engine.ts` (« every piece is previewed as a maxed
  6★ », `simulateReforges`, `SINGULARITY_CEILING`), `docs/solver.md` (§ Options, § Gems),
  `docs/reference.md` (§ 2.7 gemmes, § 2.9 projection) et leurs miroirs `wiki/Solver.md`,
  `wiki/Engine-Reference.md` (paragraphe de projection ajouté, il n'y était pas), `wiki/Using-the-App.md`
  (§ Options).
- ✅ **Tests.** Nouveau `apps/renderer/test/gemFill.test.ts` sur le contrat réel `data/derived` (11 tests) :
  le cas de la revue (appel direct et via `prepareContext`, héros 2000001) → talisman
  `[15050, 15050, 15046, 15046, 15046]`, EE `[15046, 15046, 0, 0, 0]` ; HP à priorité −1 jamais posé ; ATK
  sous `max` jamais posé en remplissage ; Drakhan (`dmgStat: "hp"`) remplit HP % avant ATK % (la magnitude
  brute dirait l'inverse) ; Rhona (`noCrit`) prend les ATK % lv5 avant les CHD lv6 ; `aggregateGemDelta`
  = les gemmes d'`allocateGems` (4 et 5 emplacements) ; SOLVE sans priorité → delta `null`, aucun `fill` ;
  SOLVE CP sans priorité → les 7 gemmes posées ; `allocateGemsCapped` / `allocateGemsReachingCap` : une
  seule gemme crit de remplissage sous le cap, aucune au cap ; sans `fill`, arrêt aux priorités. Dans
  `solver.test.ts` (6 + 1 tests) : 5★ en +10R6 → 5 reforges ; 5★ en +15R9 → +10, 5 reforges, pas
  d'ascension ni de passif, main inchangé ; 6★ `rare` en +15R9 → +10, 6 reforges, sans passif ; 6★ `rare`
  en +10R9 → 6 ; 6★ `unique` en +15R9 → +15, 9, passif (et les tests existants de `simulateReforges`, du
  budget par mode et du passif projeté passent sans changement) ; `pieceReforgePlan` (4★ → 4, 6★ 6/9,
  plafond +10 d'une 5★) ; `toUiPiece` : 6★ ascendée → max 9, 6★ → 6, 5★ → 5. Commentaire du test
  « budget override » recalé (la surcharge reste, le « tout en 6★ » non). Tests existants d'allocation
  inchangés : un `ScoredGem` écrit à la main sans `fill` n'est jamais un remplissage.
- ✅ **Rejeu de la revue** (copie de `moteur/` hors du dépôt, chemins vers la racine du dépôt) : `t4.ts`
  avant — `delta {"flat":{},"pct":{"critDmg":8}} alloc {"talisman":[15050,15050,0,0,0],"ee":[0,0,0,0,0]}` ;
  après — `delta {"flat":{},"pct":{"critDmg":8,"atkPct":20}} alloc
  {"talisman":[15050,15050,15046,15046,15046],"ee":[15046,15046,0,0,0]}`. `t6.ts` avant — `classic
  reforgeCount 6 … enh 10`, `ascended reforgeCount 9 ascended true enh 15 main [["atk",690,"option"],
  ["dmgUp",50,"singularity"]]` ; après — `classic reforgeCount 5 ascended false enh 10 main
  [["atk",600,"option"]]` et `ascended reforgeCount 5 ascended false enh 10 main [["atk",600,"option"]]`,
  sans `singularity`. `npm run typecheck` : dernière ligne `> tsc --noEmit` (renderer, sans erreur) ;
  `npm test` : `Tests  388 passed (388)` (renderer, 34 fichiers).
- ⏳ **Sevih — « Maxed only » doit-il vouloir dire « au plafond de la pièce » ?** Le plancher exige toujours le
  budget du mode : une 5★ +10 R5 reste exclue d'un solve « Maxed only » +10R6, alors que la projection la
  tient maintenant pour maxée. Décidé le 15/10 pour le lot suivant, pas touché ici.
- ⏳ **Vu, hors périmètre.** Une pièce sans étoile (`star: null`, objet absent du contrat) a maintenant un
  budget de 0 et n'est plus projetée en reforges (elle recevait 6 ou 9) ; les règles 6/9 et le plafond par sub
  restent recopiés à la main (item ⚪ « Règles du jeu recopiées ») ; les comptes de tests du README et de
  `docs/reference.md` (§ tests) étaient déjà périmés, non recalés.

### 🧮 Fiche — héros fusionnés calculés sur leur vrai personnage partout, main stat en float32 comme le jeu (2026-10-16)
- ✅ 🔴 **M4 — un héros en Core Fusion est composé sur sa variante `27xxxxx` dans le Builder, le moteur et
  la Worklist, plus seulement dans Builds.** Seul Builds lisait `characters[fusionCharId]` (helpers locaux
  `effectiveCharId`/`metaOf`, T16) ; `composition` et `heroClass` du Builder et `precomputeContext` lisaient
  l'origine : Snow fusionnée à 1 370 ATK / 5 770 HP / 1 331 DEF / 149 SPD au lieu de 1 503 / 6 452 / 1 366 /
  155, Lisha 1 922 ATK au lieu de 2 093, Notia 170 EFF au lieu de 255, Veronica fusionnée notée sur l'ATK au
  lieu des PV. Nouvelle `effectiveCharacter(c, characters)` dans `packages/core/src/gamedata.ts` (exportée
  par `index.ts`) : `{ charId, def }` de la fusion quand `fusionCharId` ≠ 0, de l'origine sinon ; fusion
  absente du contrat (capture plus récente que les données synchronisées) → repli sur l'origine, commenté ;
  pas encore de table → l'id fusionné sans fiche, comme l'ancien `effectiveCharId` pour le portrait. Builds
  l'appelle à la place de ses deux helpers (supprimés, `ComposedEntry.meta` typé `CharacterDef | null`) ; le
  Builder pour `composition` (commentaire « Same pipeline the Builds tab uses » rendu vrai et précisé) et
  `heroClass` ; le moteur dans `precomputeContext`, donc la base sans équipement, `dmgStat`, `dmgSec`,
  `noCrit`, `bestSkill` et la ligne de transcendance de la CP viennent de la fusion, comme sur la carte
  Builds ; la Worklist stocke l'id effectif dans `charId` d'une nouvelle entrée (portrait, comme
  `displayCharId` de Builds), `heroName` inchangé. Noms affichés (`displayNameOf`), carte et portrait du
  héros dans le Builder, recherche et reco : inchangés. `charLevelMax` non touché : depuis C17
  d'outerpedia, `data/derived/characters.json` donne au fusionné l'étoile de son origine (`star` 2 pour
  2000003 et 2700003, 2 pour 2000005/2700005, 3 pour 2000037/2700037), la clé `${star}|${step}` est la même
  dans les deux metas — vérifié par un test.
- ✅ **Rejeu de la revue** (copies hors du dépôt, chemins vers la racine du dépôt, esbuild de l'annexe) :
  `fusion.ts` avant — Snow « Builder/moteur (2000003) : ATK 1370 HP 5770 DEF 1331 SPD 149 EFF 170 | Builds
  (2700003) : ATK 1503 HP 6452 DEF 1366 SPD 155 », Lisha 1922 | 2093, Notia EFF 170 | 255, Veronica
  identique ; après (côté Builder/moteur composé sur l'id rendu par `effectiveCharacter`) : les quatre
  lignes égales des deux côtés (Snow 1503/6452/1366/155, Lisha 2093, Notia EFF 255). `ui/fusion.test.ts`
  compose par id sans passer par le code de l'app : mêmes sorties avant et après (2000003 ATK 1370 ≠
  2700003 ATK 1503 ; 2700037 `dmgStat hp`, 2000037 `atk`), ce que le moteur lit maintenant (test ci-dessous).
- ✅ 🟡 **Main stat en float32 comme le jeu.** `parse.ts` calculait `(1 + enhanceFactor × lv) × (1 +
  tierFactor × tier)` en double puis `floor` avec epsilon ; le client (`CItem.InitializeOptionData`,
  `CItemMainOption.get_OptionValue`) fait tout en float32 et tronque : 21 états sur 7 140 par type de pièce
  lisaient 1 de trop (base 60 +0 palier 1 → 62 en jeu, 63 ici ; 90 +4 → 233 / 234 ; 100 +6 palier 1 → 356 /
  357 ; 120 +0 palier 1 → 125 / 126). `scaleMain` (désormais exportée) reçoit l'`OptionValue` BRUTE
  d'`options.json` (‰ pour un pourcentage, avant le ÷10 de `resolveOption`), refait la chaîne
  d'outerpedia (`sumFactorsF32` + `itemMainOptionValue` de `src/lib/damage/item.ts`, recopiés et commentés,
  sans import entre dépôts) avec les facteurs d'`enhance.json` (`enhanceFactor` × lv — le max une fois
  ascendée —, `tierFactor` × palier, `singularity.activation` + paliers atteints), tronque, puis divise par
  10 pour un pourcentage. Le parseur pose sur chaque main `source: "option"` non-buff un champ optionnel
  `rawBase` (`RolledStat`, `types.ts`) = cette valeur +0 ; `projectMainToCeiling` en repart (même chiffre
  que le jeu à l'état visé) et ne garde le rapport de multiplicateurs (`mainMult`/`roundMain`, gardés pour
  ça et pour le « jamais de baisse ») qu'en repli sans `rawBase`. Talisman (`ooparts`) et mains IOT_BUFF
  inchangés. `docs/solver.md` et `wiki/Solver.md` (re-scale du main en mode reforge) corrigés.
- ✅ **Rejeu de l'audit** `mainstat.mts` (copie hors du dépôt, `solver` remplacée par la nouvelle
  `scaleMain` importée depuis un bundle esbuild de `parse.ts` — `node --experimental-strip-types` ne
  résout pas les imports `.js` du source —, `REPOS` = le dossier parent des dépôts) : avant
  `jeu_vs_solver` 21 pour `ITS_EQUIP_WEAPON`, `ITS_EQUIP_ARMOR` et `ITS_EQUIP_ACCESSORY` ; après 0 pour les
  trois (`wiki_vs_solver` 21 → 0, `jeu_vs_wiki` 0).
- ✅ **Tests** — `core-fusion-captures.test.ts` : `effectiveCharacter` (Snow 2000003/2700003 → 2700003 et
  sa fiche ; non fusionné → origine ; fusion retirée de la table → origine ; table absente → id fusionné,
  fiche nulle ; même `star` origine/fusion pour Snow, Lisha, Veronica). `apps/renderer/test/coreFusion.test.ts`
  (nouveau, contrat réel) : `precomputeContext` de Snow fusionnée = la composition de la carte Builds sur
  2700003 et ≠ celle de l'origine ; Snow non fusionnée sur l'origine ; Veronica fusionnée (2700037) →
  `dmgStat` `hp`, l'origine `atk`. `main-stat-f32.test.ts` (nouveau) : les quatre exemples (en plat et en
  pourcentage) ; exhaustif sur les 84 `OptionValue` d'`IOT_STAT` d'`options.json` × +0..+10 et +10 ascendé
  singularité 0..5 × palier 0..4 contre la copie de la formule d'outerpedia → 0 écart ; talisman non
  scalé ; projection d'une pièce +0 palier 1 (62) vers +10 = la valeur parsée d'une vraie +10 (315), et
  repli au rapport sans `rawBase` (310). Aucun test existant de valeur de main (parse, reforgeProjection,
  solver) n'a bougé : leurs fixtures ne tombent sur aucun des 21 états. Commentaires de test qui citaient
  l'ancien helper / le rapport mis à jour. `npm run typecheck` : sortie 0 (dernière ligne `> tsc --noEmit`,
  sans erreur) ; `npm test` : sortie 0, dernière ligne `Tests  371 passed (371)` (core 93, desktop 82,
  renderer 371).
- ⏳ Vérifier dans l'app sur un fusionné (Snow, Lisha) que la colonne Current du Builder et ΔCP lisent les
  mêmes chiffres que la carte Builds. Restent M5 (niveaux de compétence des fusionnés, bloqué sur une
  capture) et, hors périmètre, la carte et le portrait du héros dans le Builder (id d'origine) ainsi que le
  tableau des tests de `docs/reference.md` § 3.3, déjà en retard avant ce lot (« 300 tests »).

### 🧹 Capture — `game.flows` en option de debug, Wipe du dossier entier, vérification de mise à jour au lancement (2026-10-16)
- ✅ 🟠 **L'enregistrement complet du trafic de capture devient une option de debug, coupée par
  défaut.** `capture.ps1` passait `-w game.flows` à mitmdump à chaque capture : tout le trafic du jeu
  (en-têtes et corps) restait sur le disque jusqu'au Wipe suivant. Nouveau paramètre
  `[switch]$RecordFlows` : `-w` n'est passé que s'il est présent ; sans lui, un `game.flows` laissé
  dans `-Out` par une version précédente est supprimé au lancement. Côté app : **Settings → Debug →
  « Record full capture traffic (game.flows) — debugging only »** (clé `gs.debug.captureFlows`,
  `false` par défaut, sur le modèle des deux bascules voisines). `runCapture` appelle alors
  `POST /api/capture/run?recordFlows=1`, et `api-handler.ts` ajoute `-RecordFlows` aux arguments de
  `capture.ps1`, en dev comme en prod, via la fonction pure `captureRunArgs(scriptArgs, query)`
  (seule la valeur `1` l'active). `tools/capture/README.md` et `wiki/Capture-Pipeline.md` décrivent
  l'option et le contenu du dossier de sortie.
- ✅ 🟠 **Wipe vide tout le dossier de capture, journal et `_unknown/` compris.**
  `POST /api/capture/wipe` ne supprimait que `*.json`, `.captured`, `seen-paths.log` et `*.flows` :
  `mitm.log`, `mitm.log.err` et `_unknown/` (réponses décodées des chemins hors liste, écrites par
  `addon.py` et par le plugin Steam) restaient. Chaque entrée de `captureOut` est maintenant
  supprimée (`rmSync(…, { recursive: true, force: true })`), le dossier lui-même est gardé (la
  capture et le plugin Steam écrivent dedans). Le 409 pendant que la capture est armée ne change pas ;
  `removed` compte les entrées supprimées. Textes mis à jour : l'action et sa confirmation
  (Settings → Data), `wiki/FAQ.md`.
  **Plugin Steam** : son battement `.steam-plugin.json` était déjà supprimé par l'ancien Wipe (il finit
  en `.json`). Sans fichier, `readHeartbeat` renvoie `null` et `steamStatus` répond « pas live »,
  sans erreur ; le plugin réécrit son battement à sa prochaine réponse décodée (`WriteKnown`) ou au
  prochain lancement du jeu, et le statut revient alors. Il recrée `_unknown/` à la première écriture ;
  `seen-paths.log` ne reprend que les chemins pas encore vus depuis le lancement du jeu (liste en
  mémoire du plugin). Côté émulateur, `addon.py` recrée `_unknown/` à son chargement, donc au
  prochain armement.
- ✅ **Un échec de la vérification de mise à jour au lancement est attrapé et affiché.**
  `setupAutoUpdate` lançait `void autoUpdater.checkForUpdates()` en comptant sur l'événement
  `error` ; electron-updater rejette aussi la promesse, et ce rejet n'était pas attrapé. Il l'est
  maintenant comme dans `triggerCheck` : état `error`, message, `dwarn`. Commentaire corrigé ;
  configuration de build inchangée.
- ✅ **Tests** — `api-handler.test.ts` : `captureRunArgs` sans l'option (requête vide, `0`, `true`)
  et avec (`-RecordFlows` ajouté, tableau d'origine intact) ; Wipe d'un `captureOut` qui contient
  deux `.json`, `mitm.log`, `mitm.log.err`, `game.flows`, `seen-paths.log`, `.captured` et
  `_unknown/a.json` → dossier présent et vide, `removed: 8` ; 409 quand la capture est armée, rien
  supprimé ; le test du `.mitm.pid` périmé passe sans retouche. `updater.test.ts` (nouveau) : avec
  le mock d'`electron-updater` dont `checkForUpdates` rejette (`electronUpdaterMock` prend
  maintenant une fonction de remplacement), aucun rejet non attrapé et `getStatus().state === "error"`
  — le test échoue sur le code d'avant. `npm run typecheck` : sortie 0 (dernière ligne
  `> tsc --noEmit`, sans erreur) ; `npm test` : sortie 0, dernière ligne de résumé
  `Tests  368 passed (368)` (core 80, desktop 82, renderer 368).
- ⏳ **À valider sous Windows (LDPlayer)**, le PowerShell ne tourne pas sous Linux :
  1. option coupée, avec un `game.flows` laissé dans `capture-out` par une version précédente :
     Arm capture → la capture aboutit, aucun `game.flows` créé et l'ancien a disparu ;
  2. Disarm, option cochée (Settings → Debug), Arm capture → `game.flows` présent dans `capture-out` ;
  3. Disarm puis Settings → Data → Wipe captured data → le dossier `capture-out` existe et est vide
     (`mitm.log`, `mitm.log.err`, `_unknown/` compris) ; Arm capture suivant : la capture aboutit.

### 🧾 Données de jeu — lecture du `schema` du contrat, refus d'un schéma plus récent (2026-10-15)
- ✅ 🟠 **G1 — l'app lit le `schema` de `version.json` et refuse un contrat qu'elle ne sait pas lire.**
  outerpedia ajoute `schema` (entier, 1 aujourd'hui) et `resVersion` à `version.json` ; jusqu'ici rien
  ne disait quelle forme avaient les tables, et un changement de forme côté outerpedia serait arrivé
  d'un coup chez toutes les installations. `data-sync.ts` exporte `SUPPORTED_SOLVER_SCHEMA = 1` (le
  commentaire renvoie à la règle d'outerpedia : on la monte dans la release qui lit le nouveau champ,
  étape (b)), `solverSchemaOf` (pure : `schema` absent → 1, contrat d'avant et cache existant ;
  entier ≥ 1 → lui ; texte, décimal, 0, négatif, JSON illisible → null) et `schemaRefusal`.
- ✅ **Mode REPO** — le schéma se vérifie juste après le téléchargement de `version.json`, avant la
  comparaison de hash et toute autre table, en `force` aussi (bouton « Sync game data »). Refus : rien
  écrit, cache intact, statut `error` (`unavailable` sans cache), message « outerpedia's game data uses
  format 2, this version of gear-solver reads up to format 1 — update gear-solver; keeping the cached
  data » ; il se lit dans « Game data sync failed — … . » et « Game data: … », renderer inchangé. Le SHA
  n'est PAS enregistré : la gate (`latest === cached && derivedReady` → `fresh`) répondrait sinon
  « à jour » à chaque lancement et une app mise à jour ne reprendrait jamais ces données — vérifié par
  un test. **Mode CHECKOUT** — même vérification sur le `version.json` du checkout avant toute copie.
- ✅ **`data/sync.mjs`** — même refus avant toute écriture dans `data/derived/` (sortie 1). Choix :
  jumeau `scripts/solver-schema.mjs` (constante + deux fonctions), sur le modèle
  `outerpedia-checkout.ts` / `.mjs` ; un test vérifie que les deux s'accordent sur 14 corps. Une source
  unique aurait demandé d'importer du `.mjs` depuis le `tsc` du desktop (`allowJs`, `rootDir`), plus
  intrusif. `docs/data-schema.md` (cycle après patch) décrit `{ schema, resVersion, hash, builtAt }`,
  le refus et quand monter la constante.
- ✅ **Tests** — `data-sync.test.ts` (`stubRemote` sert des champs en plus) : sans `schema`, les
  trois tests existants passent sans retouche ; `schema: 1` synchronise ; `schema: 2` → `error`,
  aucune table demandée après `version.json`, `version.json` + `characters.json` + SHA intacts, idem
  en `force` ; sans cache → `unavailable` ; `"1"`, `1.5`, `0`, `-1`, `null` refusés ; après un refus,
  une app qui lit 2 (option `supportedSchema`, réservée aux tests) synchronise au lancement suivant.
  CHECKOUT (faux checkout via `OUTERPEDIA_PATH`) : `schema: 2` ne copie rien, `schema: 1` copie.
  `sync.mjs` en processus enfant contre un faux checkout `schema: 2` : sortie ≠ 0, message, et
  `data/derived/version.json` inchangé (le faux checkout ne porte que `version.json`, donc même une
  vérification cassée s'arrêterait à la première table manquante sans écrire dans le dépôt).
  `npm run typecheck` : sortie 0 (dernière ligne `> tsc --noEmit`, sans erreur) ; `npm test` : dernière
  ligne `Tests  368 passed (368)` (core 80, desktop 77, renderer 368).
- ⏳ `npm run data:sync` non lancé : le checkout voisin `../outerpedia` ne porte pas encore A56 (son
  `version.json` n'a pas de `schema`). Après le commit d'A56 : `npm run data:sync`, vérifier que seul
  `data/derived/version.json` change (`hash` `e0d0b39edac2` identique) et le commiter.
- ⏳ Afficher `resVersion` (lot à part, `apps/renderer/src/game-version.ts`) : le `hash` ne bouge pas
  quand seul `resVersion` change, donc le `version.json` du cache (même `hash` → arrêt avant écriture)
  peut garder un `resVersion` ancien.
- ⏳ Repéré hors périmètre : l'en-tête de `apps/renderer/test/outerpediaCheckout.test.ts` dit que le
  desktop n'a pas de lanceur de tests, ce qui n'est plus vrai (`apps/desktop/vitest.config.ts`).

### ⚙️ Moteur — « Maxed only » en +15R9 et ticks de reforge sans priorité (2026-10-15)
- ✅ 🔴 **M6 — « Maxed only » en +15R9 ne renvoyait jamais aucun build.** `meetsMaxedFloor` exigeait
  +15 du talisman, qui plafonne à +10 (pas de singularité, courbes ooparts de 11 entrées) : le pool
  talisman se vidait. Le plancher talisman est maintenant `min(plafond du mode, enhance.maxEnhanceLevel)`
  — +10, lu dans le contrat ; les autres pièces gardent leur +15.
- ✅ 🔴 **M9 — Sans priorité, la projection de reforge envoyait tous les ticks sur les PV plats.**
  `simulateReforges` départageait à la valeur brute d'un tick (180 PV contre 4 %) : 5 ticks faisaient
  passer HP de 180 à 1080. Sans priorité, chaque sub est maintenant pesé par la CP qu'un tick ajoute
  au build équipé du héros (`reforgeTickWeights`, routé comme un vrai sub : un % passe par la base du
  héros) ; sans ces poids, par sa part d'un roll max (`1 / ROLL_NORMS`). Les égalités se départagent
  au tick normalisé. Les poids reviennent avec le résultat (`onResult`) et sont sauvés avec le build :
  les gear cards du Builder reprojettent les mêmes ticks que le moteur.
- ✅ **Tests** — `reforgeProjection.test.ts` sur le contrat réel (héros 2000001) : build +15R9
  « Maxed only » trouvé avec un talisman +10, talisman +9 écarté ; ticks par poids CP en SOLVE et
  SOLVE CP, PV hors de tête, reprojection identique côté gear band, priorité explicite inchangée.
  `solver.test.ts` : plancher talisman borné, cas rejoué de la revue (PV 180 → 360 au lieu de
  1080), poids CP suivis, priorité prioritaire sur les poids.

### 🔐 Capture émulateur — CA générée sur le poste de l'utilisateur (2026-10-15)
- ✅ 🟠 **La CA de capture est générée sur le poste de l'utilisateur au premier lancement ;
  l'installeur n'en livre plus.** Avant, `fetch-binaries.mjs` produisait une CA mitmproxy au build
  (`resources/prod-cert/`, réutilisée d'un build à l'autre) que l'installeur embarquait : toutes les
  installations partageaient la même. Désormais chaque installation a la sienne.
- ✅ **Génération** — `capture-ca.ts` : avant le premier armement (`prepareCapture`, après le
  téléchargement de mitmdump), le mitmdump de `userData` est lancé avec `--set confdir=<dossier>` ;
  il écrit `mitmproxy-ca.pem` + `mitmproxy-ca-cert.pem`, on l'arrête et on copie le cert sous
  `c8750f0d.0` (sujet fixe → nom constant, pas d'openssl chez l'utilisateur). Génération dans
  `<dossier>.new` renommé une fois complet (une génération interrompue ne laisse rien de
  réutilisable) ; une CA existante est toujours réutilisée (seul le `.0` est recopié s'il manque).
  Dossier : `<userData>/capture-ca` (`CAPTURE_CA_DIR` dans `paths.ts`, droits par défaut du profil),
  hors de `bin/mitmproxy/` que la montée de version de mitmdump purge. Le dev ne change pas
  (`~/.mitmproxy` + `tools/capture/cert`).
- ✅ **Build** — `provisionProdCert` retiré de `fetch-binaries.mjs`, avec le téléchargement de
  mitmproxy au build qui ne servait qu'à elle ; `resources/prod-cert` retiré des `extraResources`.
  Garde `scripts/before-pack.mjs` (hook `beforePack` d'electron-builder) : refuse un config qui
  embarquerait `resources/prod-cert` (ou tout `resources/`), et signale un dossier `prod-cert`
  resté d'un ancien build — ignoré, jamais copié, supprimable.
- ✅ **Émulateur** — `capture.ps1` compare le **contenu** du cert du magasin système (SHA-256 via
  `sha256sum`, repli `toybox sha256sum`) à celui du fichier local, et non plus le seul nom (toutes
  les CA mitmproxy s'appellent `c8750f0d.0`) : absent ou différent → push + `bind_cert.sh`, puis
  revérification par empreinte. `bind_cert.sh` démonte d'abord un bind mount déjà posé, sinon la
  copie repartirait de l'ancien overlay (dont le dossier source est supprimé juste avant) au lieu du
  vrai magasin système.
- ✅ **Écoute locale** — mitmdump écoute sur `127.0.0.1` (et non plus `0.0.0.0`) : le trafic arrive
  par `adb reverse`.
- ✅ **Tests** — `capture-ca.test.ts` (faux mitmdump qui écrit les deux fichiers dans `confdir` :
  génération + copie en `c8750f0d.0`, réutilisation sans relancer mitmdump, `.0` restauré, appels
  concurrents, échec propre), `paths.test.ts` (`CAPTURE_CA_DIR` sous userData, hors installation),
  `packaging.test.ts` (aucun `extraResources` ne mappe `prod-cert`, garde câblé et testé).
- ⏳ **À valider sous Windows (LDPlayer)**, le PowerShell ne tourne pas sous Linux :
  1. émulateur qui porte l'**ancienne** CA (installée par une version précédente), app à jour :
     Arm capture → « Capture certificate ready » au premier lancement, puis « Replacing the MITM cert
     in the system store » (l'empreinte diffère), « MITM cert installed », et la capture aboutit
     (`user_item.json` écrit) ;
  2. Disarm puis second Arm → « MITM cert already in system store », rien n'est repoussé ni régénéré ;
  3. contrôle : `<userData>/capture-ca/` contient `mitmproxy-ca.pem`, `mitmproxy-ca-cert.pem`,
     `c8750f0d.0`, et le dossier `resources/` de l'installation n'a plus de `prod-cert`.

### 🖼️ Icônes de stat — déplacées sous `ui/stat/` sur R2 (2026-10-08)
- ✅ 🟡 **Les icônes de stat (`CM_Stat_Icon_*`) ne chargeaient plus nulle part.** Outerpedia les a
  déplacées de `equipment/` vers `ui/stat/` sur le bucket R2 (`images.ts` → `statIcon`) ; le solver les
  demandait toujours sous `/img/ui/effect/`, que `img-cache.ts` réécrit en `equipment/` → 404. Partout
  l'échec était muet (`StatIcon` masque l'image sur `onError`) ; seul l'en-tête du tableau talisman de
  Home (un `<img>` maison, sans garde) affichait des images cassées — d'où le signalement.
  `StatIcon` ([EquipmentIcon.tsx](../apps/renderer/src/design/EquipmentIcon.tsx)) pointe maintenant sur
  `/img/ui/stat/`, et l'en-tête talisman passe par `StatIcon` : le chemin n'existe plus qu'à un endroit.
  L'alias `ui/effect/*` → `equipment/*` reste, il sert toujours les icônes de set et d'effet unique.
  Non repris : `CM_Stat_Icon_VAMPIRIC` existe dans `ui/stat/` alors que `lifesteal` est déclaré sans icône.

### 🖼️ Icônes d'élément et de classe — nouveau set du jeu (2026-09-05)
- ✅ 🟡 **Le jeu a changé ses icônes d'élément et de classe** avec la sortie Steam (27/08) : nouveau set
  `IG_Turn_Element_*` / `IG_Turn_Class_*` (outerpedia les extrait, les sert dans `images.ts` et les a
  poussées sur R2 ; les anciens `CM_Element_*` / `CM_Class_*` restent sur disque mais ne sont plus ceux
  du jeu). Le solver pointait encore sur les anciens noms — 9 références basculées (`EquipmentIcon`,
  `HomeScreen`, `BuildsScreen`, `InventoryScreen`). Même casse de noms (Fire/Water/… ; Striker/Healer/…),
  aucun mapping à toucher. Non repris : les `CM_Sub_Class_*` (sous-classes, nouveau concept) — le solver
  n'affiche pas de sous-classe.

### 🎮 Source de capture Steam — plugin BepInEx (2026-09-05)
- ✅ 🟢 **Seconde méthode de capture, sans émulateur ni root ni proxy** — le client Steam d'OUTERPLANE
  (sorti le 27/08) est un build Unity **Mono**, non obfusqué côté réseau (mêmes hosts/ports/clé XOR
  que l'APK). Un plugin BepInEx (`tools/capture-steam/`, C#, 14 Ko) pose deux postfix Harmony sur
  `CWebManager` : `Log2InternalWeb(message, cmd)` — stub **vide** laissé par les devs, appelé sur
  chaque réponse OK avec le JSON **déjà déchiffré** + le path — et `DecryptMsg` en **fallback par
  forme** (clés racines : `ItemList`+`PresetList` → `user_item`, …) si le stub est inliné par le JIT.
  Il écrit les mêmes fichiers que `addon.py` (`user_item.json`, …, sentinel `.captured`,
  `_unknown/`, `seen-paths.log`) + un heartbeat `.steam-plugin.json` (pid, version, captures,
  `pathHook`). Lecture seule, I/O sur le thread pool, écriture atomique, cibles résolues **par nom**
  (un rename du jeu = erreur loggée, pas un crash).
- ✅ **Desktop** — `steam-capture.ts` (pur Node, partagé Vite/Electron) : détection registre
  `SteamPath` → `libraryfolders.vdf` → `appmanifest_4247320.acf` ; `installSteamPlugin()` télécharge
  BepInEx 5.4.23.5 (SHA-256 épinglé) si absent, copie le DLL, écrit `outerpedia.gearsolver.capture.cfg`
  avec `OutDir = CAPTURE_OUT` (autorisé jeu lancé tant que le plugin n'est pas chargé ; refusé si
  heartbeat live ou BepInEx à poser) ; `steamStatus()` = installé / BepInEx / plugin présent + à jour
  (hash) + bon dossier / jeu lancé (`tasklist`) / heartbeat → **live** ; `uninstallSteamPlugin()` ;
  `launchGame()` (`steam://rungameid`). Endpoints `/api/steam/{status,install,uninstall,launch}` dans
  `server.ts` + miroir Vite ; `download.ts` factorise download vérifié + `Expand-Archive` avec
  `mitm-provision.ts`. Packaging : `fetch-binaries.mjs` build le plugin (`npm run capture-steam:build`)
  → `resources/capture-steam/` → extraResources.
- ✅ **Renderer** — sélecteur de **source** (Settings → Setup, `gs.capture.source`, auto = Steam si le
  jeu est dans une bibliothèque Steam) ; wizard Steam 3 étapes (jeu trouvé / plugin installé / plugin
  live) avec Install / Launch / Remove ; header (`SteamBadge` + contrôles sans Arm/Disarm : Install
  plugin → Launch game → Reload) ; Home (CTA vide + System health par source, chip Live/Idle) ;
  **auto-import** : poll 5 s du statut + mtime de `user_item.json` quand la source est Steam → le
  compte se recharge seul en arrivant au lobby.
- ✅ **Validé en jeu** (build Steam 24947556) : plugin installé via `installSteamPlugin()`
  (`BepInEx/plugins/GearSolverCapture/`, cfg → `tools/capture/out`), relance du jeu → les deux hooks
  se posent, le **primaire** (`Log2InternalWeb`) tire réellement (`pathHook: true`, le stub n'est pas
  inliné par le JIT Mono), 9 endpoints écrits (`user_item` 619 Ko, `user_character`, `user_archive`,
  `user_gift`, …), auto-import de l'app au lobby sans clic, codex + geas importés à l'ouverture des
  écrans. Reste (todo) : chemin « BepInEx absent » à tester sur une install vierge, liaison compte
  mobile ↔ Steam à confirmer côté MAJOR9.

### 🎯 Colonne Damage = hit du meilleur skill (2026-09-05)
- ✅ **`dmg` / `dmgs` / `mcd` / `mcds` × facteur du meilleur skill** — la colonne Dmg du
  Builder calculait un hit à facteur de skill implicite 100 % ; elle affiche maintenant le
  hit attendu du skill le plus puissant du perso (max sur S1/S2/S3 au **niveau max**, bursts
  1..3 inclus quand ils remplacent le skill burstable ; multi-hit = somme des hits).
  `computeCheapRatings(…, skillFactor)` (5ᵉ paramètre, défaut 1) applique le facteur APRÈS
  `dmgStat`/`dmgSec`/`noCrit` ; `dmgh` reste la référence HP à 100 %. Constante par perso →
  **classement mono-perso inchangé** (test d'invariance d'ordre sur 5 builds × 4 ratings ×
  3 facteurs). Repli EXPLICITE `lib/dmgSkill.ts` : sans donnée → ×1,00 + tooltip ⚠ + badge
  ambre « ×1 » (jamais un 0 silencieux). Le gagnant (S1/S2/S3, « B1..B3 ») est affiché en
  badge dans l'en-tête Dmg/DmgS et dans les tooltips (`ratingTitle`), « approximate » si
  chaîne de hits irrésolue. Assumé : DoT non modélisés (Gnosis Beth sous-estimée), pas de
  buffs/chaînes. 4 tests `dmgSkill.test.ts` + 4 dans `solver.test.ts`.
- ✅ **Source = pipeline, pas de parsing local** — outerpedia `datagen/generators/solver.ts`
  émet `bestSkill { slot, burst?, factor ‰, unresolvedHits? }` par perso, calculé par
  `solver-best-skill.ts` depuis l'extracteur damage du même build et la règle du moteur
  `stateTotalFactor` (extraite de `report.ts` — clips résolus → Σ events, sinon Σ tables
  comblée à 1000 sous 990). Diff des artefacts solver limité au nouveau champ (125/125
  persos, 25 gagnants burst, 4 irrésolus signalés). `npm run data:sync` → `data/derived/`
  (version `9ad224f781ad`). Validé contre `buildSkillReport` (DEF 2000, crit 0 %) : Rhona S3
  ×1,67, K S2-B1 ×2,39, Primine S1 ×0,86 — exacts.
- 📝 **TODO ouvert** : DPS de rotation pondéré par les cooldowns (`levels[].cool` /
  `startCool` déjà dans la donnée damage) — hors périmètre, cf. todo.md.

### 📤 Export roster « hero-tracker » (2026-08-13)
- ✅ **Bouton Export dans Home → Roster** (à droite du titre) — écrit un JSON
  `outerpedia:hero-tracker` v1 : un objet par héros possédé, indexé par **l'ID de base**
  (jamais le `27xxxxx` fusionné), avec `level` / `skills{s1,s2,s3,chain_passive}` /
  `affinity` / `transcend_star` / `ee` / `core_fusion{level,ee}`. Progression seule :
  pas de gear, pas de stats, pas d'inventaire. Logique pure dans
  `apps/renderer/src/lib/heroTracker.ts` (+ 11 tests) ; chaque champ est clampé dans le
  domaine du jeu, plancher `transcend_star` = rareté de base. Le bouton est désactivé
  sans capture et flashe Saved/Failed.
- ✅ **`FusionLevel` remonté jusqu'au type `Character`** (`raw.ts` le déclare, `parse.ts` le
  lit) — il n'était pas parsé, donc le palier de core fusion était inaccessible côté UI.
- ✅ 🔍 **`TransStar` confirmé correct, pas un plafond** — l'export sortait 9 pour les 119
  héros, soupçonné faux. Croisement sur toute la capture : le champ vaut 3, 5 et 9 chez
  les adversaires PvP du même payload → c'est bien la transcendance courante, et le compte
  est simplement full 6★. Mapping interne→affiché (5 = 4★+1, 6 = 5★, 9 = 6★) vérifié contre
  `showUIStar`/`starPlus` de `characters.json`. Documenté dans data-schema.md pour couper
  court au prochain doute.

### 🔧 Migration de la source de données — outerpedia (2026-08-12)
- ✅ 🔴 **Le solver ne voyait plus les nouveaux persos** — la sync pointait sur le repo mort
  `Sevih/outerpediaV2` (et des checkouts locaux disparus) : `data/game` était figé à 322 persos quand
  le jeu en avait 337. Cause : migration du site vers `Sevih/outerpedia` (layout refondu, tables
  brutes gitignorées dans `.gamedata/`).
- ✅ **Nouvelle chaîne de données** — la distillation (`build.mjs` + `calc-stats.mjs`) est portée
  dans outerpedia (`datagen/generators/solver.ts`, commit 387a58c côté outerpedia) qui committe les
  19 artefacts à `data/generated/solver/`. Côté solver : `data-sync.ts` réécrit en simple
  téléchargement SHA-gaté (checkout local ou CDN GitHub), plus aucun rebuild client ;
  `data/sync.mjs` remplace `sync.ps1`+`build.mjs` pour rafraîchir le `data/derived` committé
  (`npm run data:sync`) ; artefacts re-sérialisés compacts à la sync (le generator émet indenté,
  ~2,6× plus gros). `data/game/`, `build.mjs`, `calc-stats.mjs`, `sync.ps1` supprimés du repo et
  du packaging. Download REPO tout-ou-rien (jamais de snapshot mi-vieux/mi-neuf).
- ✅ **Images via le bucket R2 `img.outerpedia.com`** (le nouveau site ne committe plus d'images) —
  `img-cache.ts` cascade sprites bundlés → checkout `.assets-staging/images` (dev) → cache disque →
  R2 ; alias de namespace `ui/effect/*`→`equipment/*` (layout V2 → R2) ; les 10 sprites `ui/inven/*`
  absents de R2 sont bundlés dans `apps/renderer/public/img/` ; préfetch piloté par la donnée
  dérivée (icônes d'équipement référencées) au lieu de l'arborescence GitHub ; CSP img-src resserrée
  à `'self'` (plus de 302 externe). Reco-proxy inchangé (`/api/reco/:id` existe sur le nouveau site).
- ✅ **Données à jour** — `data/derived` resynchronisé (125 persos dont Lambda/Saeran/H.Delta,
  3134 items, hash `f872e2e94b4a`). Typecheck + 289 tests verts ; sync CHECKOUT (froid + idempotence)
  et REPO (download @ 387a58c) smoke-testés.

### 🔴 Bugs — audit Builder (2026-07-03)
- ✅ 🔴 **Deadlock UI : changer `workerCount` pendant un solve** — l'effet `useEffect([workerCount])`
  (`BuilderScreen.tsx`) disposait le pool sans flush ni reset : `onResult` ne venait jamais, l'écran restait
  en « solving… » avec un Cancel no-op (ref nulle). Fix : `setSolving(false)` + reset du progress dans l'effet.
- ✅ 🔴 **`computeScore` ne clampait pas PEN à 100 %** — seul CHC était clampé (check `critRate` en dur) alors
  que le registre marque `pen` `capAt100` et que le modèle de dégâts plafonne PPR (§1.2) ; un build à 115 % PEN
  gagnait du score fantôme. Fix : clamp piloté par `SCORE_CAP_100` (dérivé du registre — enfin branché, il
  était exporté sans consommateur), donc un futur axe cappé ne peut plus rater le clamp. +1 test
  (`solver.test.ts` : PEN cappé, axes non-cappés inchangés).

### 🟡/⚪ Cas limites — audit Builder (2026-07-03)
- ✅ 🟡 **Cancel non réactif dans les sous-arbres massivement élagués** — le tick de `solveChunk` ne comptait
  que les feuilles talisman : un parcours armor N⁴ entièrement rejeté (feasibility / no-broken-sets) ne
  drainait jamais la file de messages → Cancel ignoré des secondes. Fix : compteur `steps` incrémenté aussi à
  chaque nœud boots (avant `incSet`, tally cohérent en cas de break) — l'écart max entre ticks est borné par le
  produit N³ helmet×armor×gloves.
- ✅ 🟡 **Plan de sets infaisable (> 4 slots) créable dans l'UI** — `cycleSetInPlan` ne bornait pas `Σ count`
  (`2pc A + 2pc B + 2pc C` = 6 slots → le moteur skippe le plan, pools vidés, `emptyReason` accusait « les
  filtres »). Fix : le cycle saute tout step qui dépasse les `ARMOR_SLOTS` restants du plan
  (`nextPlanCount(cur, reach, slotsFree)`), les tooltips des chips annoncent « no room left in this plan », et
  un bandeau rose signale un plan > 4 slots importé d'un preset/reco legacy.
- ✅ ⚪ **`worker.onerror` non gaté** — un crash DOM tardif d'un run périmé pouvait afficher une bannière
  d'erreur sur le run courant ; et un crash pendant un solve actif laissait `workersDone` ne jamais atteindre
  `activeChunks` (UI en attente infinie). Fix : gate sur `active` + `cancel()` (flush des partiels, UI libérée).

### 🟠 Perf — audit Builder (2026-07-03)
- ✅ 🟠 **Alloc gem cap-aware mémoïsée par `preGemCrc`** — le slow path crit-cap (`wantCritCap`) et
  l'anti-overshoot re-lançaient l'allocateur (tableaux frais + parcours du pool) à **chaque combo**, alors
  que le résultat est pur en (pool constant, slots constants, `preGemCrc`) et que le CHC pré-gemme ne prend
  qu'une poignée de valeurs distinctes sur des millions de combos. Cache `capAllocCache` par run
  `solveChunk`, keyed `(talismanSlots, preGemCrc)` (offset numérique, floats exacts en Map). L'anti-overshoot
  gagne aussi le check `gemDeltaEquals` avant recompose (miroir du chemin cap-reaching — une allocation
  identique au greedy par défaut ne recompose plus pour rien).
- ✅ 🟠 **Estimation pré-solve hors main thread** — le `precomputeContext` debounced du garde-fou (reforge-sim
  + ranking CP par pièce + dominance O(n²) en mode CP = 100 ms+ de jank par édition de filtre sur gros
  inventaire) tourne maintenant sur un **worker d'estimation dédié** de l'orchestrateur (message `estimate`
  hors cycle de solve : id anti-stale, latest-wins, un échec rend `null` → bandeau masqué, jamais d'erreur ;
  worker séparé du pool pour ne pas payer W clones de game/inventaire au pick du héros — un seul init).
- ✅ 🟠 **Partition : slot externe préféré** — `pickPartitionSlot` tranchait le plus gros pool ; quand c'était
  le **talisman** (boucle interne, fréquent), chaque worker re-parcourait tout l'arbre weapon..accessory et
  re-payait ×W le travail hoisté par nœud accessory (set tallies, `computeSetBonuses`,
  `aggregatePrefixBuckets`). Désormais : le slot le plus **externe** dont le pool ≥ 4× le nombre de chunks
  (slices ⌈N/W⌉ équilibrées à ≤ 25 %), fallback plus-gros-pool. +1 test d'équivalence union-des-chunks ==
  mono-chunk (`solveChunk.test.ts`).
- ✅ 🟠 **Throttle global du progress** — chaque worker postait ~toutes les 100 ms et chaque message
  déclenchait `onProgress` → jusqu'à ~300 setState/s à 30 workers. L'orchestrateur agrège et émet à ≤ ~10 Hz
  (`PROGRESS_EMIT_MS`) ; compteurs cumulatifs donc rien de perdu, et `flush()` émet les **totaux exacts**
  (le footer P/S ne rate plus les derniers incréments avalés par le throttle — petit fix au passage).
- ✅ ⚪ **Nits** — `keepTopPct` sans appelant prod retiré du moteur (déplacé en helper local de
  `cpPrune.test.ts` pour garder la sémantique % verrouillée) · l'inline `enhanceLevel >= 5 ? 5 : 4` de la hot
  loop appelle `gemSlotsOf` · `TopKHeap` calcule `heapKey` une fois au push et stocke `{key, build}` (les
  sifts comparent un nombre).

### 🟠 Perf solver
- ✅ **Pruning par dominance (SOLVE CP)** — la CP étant monotone-croissante en chaque stat finale (et chaque
  stat finale en chaque entrée de bucket `flat/pct/buffPct`), une pièce dont la contribution est dominée
  composante-par-composante par une autre du **même slot + groupe** (set pour l'armure, effet pour
  arme/accessoire) ne peut jamais produire un build de CP supérieure → `pruneDominatedForCp` (`engine.ts`)
  l'élague du pool **avant le cartésien** (réduction multiplicative du nombre de combos). Ne compare que les
  axes de bucket réellement lus par `finalStatsFromBuckets` (CP-pertinents), et tourne **en dernier** (après
  onlyMaxed / set / projection reforge / top-%) sur le **tableau de pool exact que le solve itère** : la
  preuve de monotonie porte sur les nombres composés, donc elle tient quel que soit le `reforgeMode` (stats
  capturées en `disable`, projetées au plafond en `classic`/`ascended`) et que `onlyMaxed` soit actif ou non
  — le mode change *quelles* pièces survivent, jamais la correction. Désactivé si un filtre pourrait rendre un build à stats plus basses uniquement
  admissible (**borne max** sur une stat, ou **tout** filtre rating/cp/upg) ; les bornes min seules restent
  optimisées. Talisman/EE exemptés (gemmes issues de l'alloc globale + reroute de cap par-combo cassent la
  monotonie par-pièce). Exact au sommet du classement CP ; seuls des quasi-doublons strictement ≤ quittent la
  queue. +10 tests `dominance.test.ts` (drop strict, ties/Pareto/groupes gardés, reforge, équivalence top-CP
  end-to-end via `solveChunk`).
- ✅ **Accumulateur de buckets — re-sum déféré** — `aggregatePrefixBuckets` somme les 6 pièces
  invariantes (weapon..accessory) **1×/itération accessory** ; `computeFinalStatsFromPrefix` clone
  ce prefix et n'ajoute que talisman → EE → gemOverride → setBonuses, **dans l'ordre de slot exact**.
  Bit-identique (helpers `addPieceToBuckets`/`addGemOverride`/`addSetBonuses` partagés full/incremental).
  +4 tests d'équivalence (ee on/off × override on/off) + couvert par le test solveChunk 0-diff.

### 🟡/⚪ UX-cohérence & nits
- ✅ 🟡 **`noCrit` dans le scoring du solver** — `precomputeContext` lit `meta.noCrit` →
  `computeCheapRatings(fs, dmgStat, dmgSec, noCrit)` force `pCrit = 0` (le terme CHD disparaît, `mcd`
  retombe sur le hit non-crit). **CP laissé fidèle** (miroir 0-diff in-game). +4 tests `solver.test.ts`.
- ✅ 🟡 **`SlotMini` cliquable (Builds)** — hover sur une pièce équipée → `RichTooltip`
  (`placement="right"`) + `GearDetailBody` (panneau d'inspection complet, pas une version réduite).
- ✅ 🟡 **Conservation des résultats** — Builder reste monté (`display:none` quand inactif) :
  résultats / filtres / héros conservés + solve en fond. `initialHeroUid` consommé sur changement de prop.
- ✅ 🟡 **Reset des tris/filtres au lancement** — `useSessionState` (sessionStorage) : Inventory
  (tab/sort/dir/filters) + Builds (roster filters) session-scoped, remis au défaut au lancement.
  `gs.builds.notes` reste durable.
- ✅ 🟡 **Show/hide colonnes — clic-droit** — état `open` de `ColumnsMenu` remonté dans `ResultsTable` ;
  `onContextMenu` sur le `<tr>` d'en-tête `preventDefault()` + ouvre le menu.
- ✅ 🔍 **Cap de Quality — vérifié en jeu (aucun changement)** — confirmé : la note se fait sur l'**investi**,
  pas sur le potentiel ni les étoiles. Un 6★ non reforge a un socle **4/4/3/3 = 14** ; reforge ×2 → noté sur 16.
  Donc `computeQuality` = `14 + reforges_faits` (`max = 14 + reforge.n`) est **correct** — rien à corriger.
  (A fait surgir un nit séparé : le tint doré `isMax = s.lv >= stars` a un mauvais seuil par-sub, cf. todo.)
- ⚪ **`SLOT_MAIN_PLACEHOLDER.accessory = "hp"`** (wontfix assumé) — placeholder faux quand aucun build
  n'est sélectionné, **laissé volontairement** pour ne pas diverger du panneau Inventory qui partage la
  map. À ne reprendre que si les deux maps divergent.

### 🟢 Features
- ✅ 🟢 **Rentabilité % vs Flat (subs)** — encadré « Sub tick value » (Builder) : par héros, la valeur
  d'un tick de sub 6★ en flat vs en %. Un tick % scale sur `base+evo+awak` (gear-indépendant) → verdict
  = fonction de la base. Dérivé `sub-ticks.json` (`subStatPools` outerpedia) ; `lib/subValue.ts` (+5 tests).
- ✅ 🟢 **Rentabilité dégâts par +1% (subs offensifs)** — encadré « Damage / +1% » : gain de dégâts pour
  +1% de chaque stat de scaling (ATK/DEF/HP/SPD via `dmgStat`+`dmgSec`) vs CHD vs DMG inc, **à 100% crit**.
  Réutilise `computeCheapRatings` (formules 1.4.9) ; `lib/dmgValue.ts` (+4 tests).

### Tests (fixtures lourdes)
- ✅ **CP solver vs Builds** — `solveChunk.test.ts` : `solveChunk` CP → `finalizeBuilds` → `computeFinalStats`
  + `calcBattlePower` recalculés indépendamment = **0-diff** (stats **et** CP) ; ratings différés recalculés.
- ✅ **mid-tree pruning** — pools A/B 2-par-slot, `req-4pc A` → 1 combo scoré (chemin all-A) vs 16
  brute-force ; cas insatisfiable → 0 combo, search élaguée. `SolveContext` hand-construit.

---

## [Unreleased]

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.7.0] — 2026-12-18

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.6.0] — 2026-12-16

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.5.1] — 2026-12-13

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.5.0] — 2026-12-13

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.4.0] — 2026-12-11

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.3.2] — 2026-12-08

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.3.1] — 2026-12-08

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.3.0] — 2026-11-26

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.2.1] — 2026-11-26

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.2.0] — 2026-11-21

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.1.1] — 2026-11-21

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.1.0] — 2026-11-21

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [2.0.0] — 2026-11-05

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.28.0] — 2026-11-01

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.27.1] — 2026-10-31

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.27.0] — 2026-10-31

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.26.1] — 2026-10-31

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.26.0] — 2026-10-31

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.25.0] — 2026-10-31

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.24.0] — 2026-10-31

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.23.0] — 2026-10-30

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.22.0] — 2026-10-30

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.21.0] — 2026-10-30

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.20.0] — 2026-10-29

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.19.2] — 2026-10-29

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.19.1] — 2026-10-29

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.19.0] — 2026-10-29

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.18.0] — 2026-10-29

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.17.0] — 2026-10-28

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.16.0] — 2026-10-28

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.15.0] — 2026-10-23

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.14.0] — 2026-10-22

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.13.0] — 2026-10-22

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.12.0] — 2026-10-22

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.11.1] — 2026-10-20

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.11.0] — 2026-10-19

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.10.0] — 2026-10-17

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.9.0] — 2026-10-16

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.8.1] — 2026-10-08

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.8.0] — 2026-09-05

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.7.0] — 2026-08-13

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.6.0] — 2026-08-12

### Session 2026-07-10 — 🤖 Auto-submit VirusTotal au release (outillage)

- `scripts/release.mjs` : quand **`VT_API_KEY`** est présent, l'étape 5 upload l'installeur sur
  VirusTotal (API v3, flux `upload_url` pour les fichiers > 32 Mo) et injecte le **lien du scan**
  (`gui/file/<sha256>`) dans les notes de release. Best-effort : une panne VT ne fait jamais échouer
  le release (skip si clé absente, catch non fatal sinon). Résultat du switch AV : la 1.5.6 sort à
  **0/66 sur VirusTotal** (la détection Varist `W64/ABApplication` a disparu ; le score 60.9 restant
  est le *risk rating* comportemental d'Electron, pas une détection).

## [1.5.6] — 2026-07-10

### Session 2026-07-10 — 🔴 Fix : extraction mitmproxy au premier lancement (régression 1.5.5)

- 🔴 **`Expand-Archive failed on the mitmproxy zip`** en prod juste après le checksum OK : le fichier
  téléchargé était nommé `download.zip.partial`, or **PowerShell `Expand-Archive` refuse toute
  extension ≠ `.zip`** (« Le seul format pris en charge est .zip »). Reproduit et confirmé sur le vrai
  zip (`.partial` → exit 1, `.zip` → exit 0, mitmdump.exe extrait). Fix : nom en `download.zip` +
  `$ErrorActionPreference='Stop'` et remontée de la 1re ligne de stderr dans le message d'erreur
  ([mitm-provision.ts](../apps/desktop/src/mitm-provision.ts)). Le build (`fetch-binaries.mjs`) n'était
  pas touché car il utilisait déjà un nom en `.zip`.

## [1.5.5] — 2026-07-10

### Session 2026-07-10 — 🛡️ mitmproxy téléchargé au runtime (installeur non flaggé AV)

- **Problème** : l'installeur NSIS embarquait les binaires mitmproxy (`resources/bin/mitmproxy/`) ;
  VirusTotal remontait 3/63 détections (Varist classait `mitmweb.exe` en `W64/ABApplication` PUA,
  DrWeb suivait avec une signature générique `Trojan.Siggen31`). Cause réelle confirmée par le rapport
  Varist : c'est bien l'exe mitmproxy embarqué qui est flaggé, pas une heuristique sur l'installeur.
- **Fix** : mitmdump n'est plus bundlé. Nouveau [mitm-provision.ts](../apps/desktop/src/mitm-provision.ts) —
  au **premier** « Arm capture », l'app télécharge le zip officiel depuis `downloads.mitmproxy.org`,
  **vérifie le SHA-256** épinglé, puis extrait **uniquement** `mitmdump.exe` sous
  `<userData>/bin/mitmproxy/<version>/` (dir versionné → un bump de version re-provisionne tout seul).
  La progression passe par la console de capture ([server.ts](../apps/desktop/src/server.ts) `/api/capture/run`).
- `package.json` : `extraResources` ne bundle plus que `resources/bin/adb` (au lieu de `resources/bin/**`).
- `fetch-binaries.mjs` reste build-only (génère la CA prod en lançant mitmdump) mais **vérifie le hash**
  et supprime `mitmproxy.exe` / `mitmweb.exe` après extraction — plus de bait AV dans l'arbre de packaging.
  Version + hash épinglés en double, à garder synchronisés entre `mitm-provision.ts` et `fetch-binaries.mjs`.
- **Note** : `adb.exe` reste bundlé (non flaggé) ; le pipeline dev (`tools/capture/*.ps1`) est inchangé
  et utilise toujours le mitmproxy installé système.

### Session 2026-07-10 — 🔎 Transparence / vérifiabilité (installeur non signé)

- `scripts/release.mjs` : hash l'installeur après le build electron-builder et publie un bloc
  **SHA-256 + commande `Get-FileHash`** dans les notes de release GitHub (fallback inclus quand il n'y
  a ni notes curées ni commits, pour que chaque release porte quand même un checksum vérifiable).
- `README.md` : section « Antivirus / SmartScreen warnings » expliquant l'absence de signature, le
  pourquoi des avertissements (pilotage émulateur + interception HTTPS via mitmproxy = comportement
  qui ressemble à du monitoring), le téléchargement mitmproxy vérifié, et comment vérifier le hash.
- Piste restante (gratuite, gros impact) : signature de code via **SignPath Foundation** (certificat
  gratuit pour projets OSS) — nécessite candidature + migration du release vers GitHub Actions.

## [1.5.4] — 2026-07-05

### Session 2026-07-04 — ⚪ Label : « Effect Resistance » → « Resilience »

- `longLabel` de `effRes` ([tokens.ts](../apps/renderer/src/design/tokens.ts)) : le jeu appelle la stat
  **Resilience**, pas « Effect Resistance » (jargon d'autres gachas). Seule occurrence fautive — le panneau
  Damage/+1% disait déjà Resilience ; label court « RES » inchangé.

## [1.5.3] — 2026-07-03

### Session 2026-07-03 (soir) — 🟢 Solver : recall du prune (Top % 60) + collapse talisman

- **Collapse des variantes talisman dans les résultats** (`collapseTalismanVariants`,
  [engine.ts](../apps/renderer/src/lib/solver/engine.ts), appliqué au merge de l'orchestrator **avant**
  la tranche top-N) — retour terrain : le top-1000 était régulièrement le même combo 6-gear × des dizaines
  de talismans quasi identiques (les gemmes sont une allocation globale → les variantes ne diffèrent presque
  que par le main du talisman), noyant les builds réellement différents. Max **3 builds par signature
  6-gear** (weapon..accessory + EE) ; les talismans alternatifs restent visibles aux rangs 2-3. Le buffer
  mergé (workers × topK) est collapsé puis tranché → les places libérées vont à d'autres combos. +3 tests.
  Investigation associée « gemmes crit > 100 % » : l'allocateur est bien cap-aware sur les chemins actifs
  (dépassement > 102 % → réallocation cappée ; 100-102 = la gemme qui franchit le cap, utile) — les cas
  restants sont les gemmes **capturées** socketées (aucune allocation solveur → gardées telles quelles) et
  le CHC combat (buffs conditionnels) vs feuille. À réexaminer sur repro avec priorités actives.
- **Top % : défaut 30 → 60** — retour terrain : à 30 le vrai meilleur build se trouvait régulièrement
  juste au-delà de la tranche élaguée (l'utilisateur « corrigeait » en empilant des stat filters, qui
  rétrécissent les pools avant le budget). Le budget étant normalisé à `8M × topPct/30`, 60 → ~16 M
  combos parcourus (quelques secondes) pour un recall nettement meilleur ; 100 reste l'exhaustif.
  Docs recalées (solver.md, wiki/Solver.md, commentaire engine).

## [1.5.2] — 2026-07-03

### Session 2026-07-03 — 🔴 Solver : réservations worklist + refonte « Maxed only » (+ nit ≤ Lower)

- **Le solver ignore la worklist** (bug/QoL) — solve du héros B après avoir mis le build de A en worklist :
  les pièces réservées par A restaient « libres / volables ». **Fix** : `worklistClaims(list, inv)`
  ([worklist.ts](../apps/renderer/src/lib/storage/worklist.ts)) dérive live `uid → héros réclamant`
  (changes **non appliqués** seulement ; l'entrée la plus récente gagne un double-claim), threadé
  App → Builder → orchestrator/estimate → engine. Dans `allow()` + `buildGemPool`, le **propriétaire
  effectif = claim ?? equippedBy** → le scope « Equipped items » + rank s'appliquent aux réservations
  **comme au gear réel** (`≤ Lower` : un héros mieux classé peut encore prendre la pièce réservée d'un
  moins bien classé ; `None` : jamais ; `All` : claims ignorés comme l'équipement). Appliquer/retirer
  l'entrée libère les claims automatiquement. +6 tests (`worklistPlan` : helper ; `solver` : gem pool
  avec réservations, claim par le héros lui-même = own gear).
- **« Maxed only » repensé — mode-aware, zéro extrapolation** — l'ancien toggle coupait
  `enhanceLevel < 15` quel que soit le mode reforge (en +10R6 il jetait le gear endgame +10).
  **Nouvelle sémantique** : le mode reforge devient un **plancher d'investissement** — seules les
  pièces **déjà** à cet état (ou mieux) entrent, notées sur leurs **vrais rolls** (projection sautée,
  gear cards comprises — contexte d'affichage snapshoté en `disable`). Planchers : Off → aucun ·
  +10R6 → enhance ≥ 10 & ≥ 6 reforges · +10R9 → ≥ 10 & ≥ 9 · +15R9 → +15 & ≥ 9. « Ou mieux » garde
  ses meilleurs rolls (pas de down-scale d'une +15 au plafond +10). Talisman : enhance seul ; EE
  jamais filtré. Helpers purs `maxedFloorOf`/`meetsMaxedFloor`
  ([engine.ts](../apps/renderer/src/lib/solver/engine.ts)) + tooltip sur le toggle. +5 tests
  verrouillant la table des planchers.
- **⚪ Bouton « ≤ Lower » sur 2 lignes** (segmented Equipped items, panneau Options) — l'espace
  sécable du label wrappait dans le panneau étroit → `whitespace-nowrap` + `shrink-0`.
- Docs synchronisées ([solver.md](solver.md) phase 2 + Options, [wiki/Solver.md](../wiki/Solver.md),
  [wiki/Using-the-App.md](../wiki/Using-the-App.md), `types.ts`). Typecheck + 286 tests verts.

## [1.5.1] — 2026-07-03

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.5.0] — 2026-07-03

_(rien en attente — les nouvelles entrées de session se mettent ici)_

## [1.4.0] — 2026-07-02

### Session 2026-07-02 — 🔴 Solver : `min` de stat rendu infaisable par le prune + tri Builds explicite

- **Bug — un `min` de stat exigeant renvoyait 0 build** ([engine.ts](../apps/renderer/src/lib/solver/engine.ts)
  `keepTopUnion`). Le prune combo-budget (avant le cartésien) classe chaque slot par le **score objectif** (somme
  pondérée de la priorité — ex. spd+chc+eff). Une pièce forte en spd mais nulle en eff sort devant une pièce eff
  modérée → les pièces eff tombent → aucun build n'atteint le **plancher eff 570** → aucun résultat, alors que
  forcer un set 2pc-eff (qui whitelist ces pièces) en trouvait. **Fix** : le prune garde par slot **l'union du
  top-objectif ET du top de chaque stat sous contrainte `min`** (un scorer par stat min, via `priorityScoreOf`
  avec un poids unitaire). Budget réparti sur objectif + scorers → **union ≤ budget par slot**, donc `∏ keep`
  reste borné (pas de hang). Avec ≥1 pièce gardée par slot par stat min, le **max atteignable de chaque stat
  contrainte survit** au prune → plancher atteignable dès que le pool complet le permettait. Appliqué aux 3
  branches (priorité / CP / magnitude) ; seuls les `min` comptent (un `max` est honoré par le filtre in-loop).
  Sans filtre min → identique à avant. +3 tests `cpPrune.test.ts`.
- **Tri Builds « CP / Rank » explicite** ([BuildsScreen.tsx](../apps/renderer/src/screens/BuildsScreen.tsx)) — le
  tri par rang existait déjà mais via un **unique bouton toggle « # Rank »** noyé dans la rangée « Filter » (se
  lisait comme un filtre ; CP, le défaut, sans indicateur). Remplacé par un **segmented « Sort : CP | Rank »**,
  même état `byRank` (persistance conservée), les deux options visibles.

### Session 2026-06-30 — 🔧 Tooling : notes de release GitHub face-joueur (fichier dédié)

Les releases GitHub n'affichaient que « chore: release vX.Y.Z » — aucune note. Première passe : j'avais
branché **ce changelog** comme source → mais il est en **français** et plein de détail dev (noms de fichiers,
`npm run dev`, nombres de tests) — illisible pour un joueur. Corrigé : un **fichier dédié, anglais,
face-joueur** porte les notes publiques ; ce changelog reste le **journal dev** non publié.

- **[`docs/release-notes.md`](release-notes.md)** (nouveau) — notes **curées, en anglais, orientées
  utilisateur** (ce qui change pour le joueur, zéro jargon). Section `## [Unreleased]` au sommet où l'on écrit
  les notes de la prochaine version ; **c'est la source des notes GitHub**.
- **`scripts/release.mjs`** : lit `[Unreleased]` de `release-notes.md` **avant** de la tamponner
  (`readUnreleasedNotes`), tamponne les **deux** journaux (`stampUnreleased` × release-notes + changelog →
  `## [X.Y.Z] — date` + `[Unreleased]` vide), les commit avec le bump, et **publie la section anglaise comme
  notes GitHub** (`gh release edit --notes-file`). Fallback sur les sujets de commits si vide.
- **Changelog versionné** : ce fichier garde la structure `## [Unreleased]` / `## [1.3.0]` / `## [1.1.1]` /
  `## [≤ 1.1.0]` (tamponné en parallèle), mais **n'est plus publié**.
- **Process** : entrées dev FR ici, notes joueur EN dans `release-notes.md` ; `npm run release minor` tamponne
  et publie les deux.

## [1.3.0] — 2026-06-30

### Session 2026-06-30 — 🟠 Retours terrain (install en direct) + ergonomie Builder

Observé une install/capture en temps réel chez quelqu'un — deux frictions, plus quelques ajustements UX.

- **Timeout Arm capture 150s → 360s** ([`capture.ps1`](../tools/capture/capture.ps1) `$TimeoutSec`) — un
  **premier** lancement du jeu (patch + login) peut prendre ~5 min ; 150s était trop court. Au-delà du
  timeout le pipeline **reste armé** de toute façon (la capture se fait quand le lobby charge, le status poll
  récupère le sentinel).
- **Worklist — lignes enrichies** ([`WorklistScreen.tsx`](../apps/renderer/src/screens/WorklistScreen.tsx)) :
  le **nom seul ne permet pas d'identifier** une copie physique. Chaque ligne affiche désormais, résolu
  **live** depuis l'inventaire (`toUid`) : **image** de l'item (`EquipmentIcon`, étoiles/enhance), **stats**
  (main(s) + substats), et **localisation actuelle** (portrait + nom du perso qui le porte, ou « in
  Inventory »). Maps `pieceByUid`/`charByUid` (depuis `inventory.gear` + `inventory.characters`). Statut
  « gone » ajouté pour une pièce disparue ; le `c.toMain` stocké devient redondant (stats live).
- **Bouton SOLVE par défaut « Solve » (score), non persisté** ([`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)) —
  `usePersistedState("gs.builder.solveMode", "cp")` → `useState("score")`. Chaque ouverture repart sur
  « Solve » au lieu de mémoriser un « Solve CP » précédent.
- **Damage / +1% — égalités colorées** : le panneau ne coloriait que la stat de plus haut gain ; il colore
  maintenant **toutes les stats à poids égal** (même `+X.XX%` affiché, comparaison sur la précision affichée).
- **`npm run dev` = `npm run desktop:dev`** ([`package.json`](../package.json)) — `dev` délègue au lancement
  full desktop (Vite + Electron). Le renderer seul reste via `npm run dev -w @gear-solver/renderer`.

## [1.1.1] — 2026-06-29

### Session 2026-06-29 — 🟢 Builder : cartes résultat alignées sur l'Inventaire + carte « Effects »

Refonte des **gear cards des résultats SOLVE** (bandeau du bas) pour qu'elles aient l'apparence de la carte
détail de l'Inventaire, puis dégraissage + agrégation des effets de build.

- **Fork de la carte Inventaire** ([`ResultGearDetail.tsx`](../apps/renderer/src/design/ResultGearDetail.tsx),
  nouveau) — duplicata isolé de `GearDetailBody`/`ItemDetail` (`ResultGearDetailBody` / `ResultItemDetail`)
  pour pouvoir « pimper » les cartes résultat sans toucher l'Inventaire. La gear card du Builder rend ce fork
  via le même `toUiPiece` (portrait du héros équipé **en haut-droite, rond** · footer Exclude câblé App →
  Builder → band).
- **Dégraissage** (carte résultat) : image −30 %, qualité réduite au `current/max + label` coloré, **substats
  `LV n (Base + Actuelle + Extrapolé)`** (l'extrapolé de la projection en cyan, via `addedTicks` threadé),
  effet d'item = juste la desc, passif singularity sans le libellé « Active Effect at +15 », **EE** = image +
  gems uniquement, nom sur 2 lignes avec dégradé singularity **vertical**, ligne rareté/slot retirée, mains à
  droite de l'icône.
- **Carte « Effects »** ([`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)
  `BuildEffectsPanel`, sous le panneau stats) — agrège **passif d'arme + d'accessoire + effets de set actifs**
  (icône + nom, **desc au survol**). Hover via un nouveau [`HoverCard.tsx`](../apps/renderer/src/design/HoverCard.tsx)
  (toute la ligne survolable, popover en portal). Ces effets sont **retirés des gear cards** (le passif
  singularity y reste).

### Session 2026-06-29 — 🔴 Fixes Builder résultats (reforge / gemmes / singularity / étoiles)

- **Compteur de reforge non mis à jour** → qualité impossible (`19/14 Perfect`). `simulateReforges`
  ([`engine.ts`](../apps/renderer/src/lib/solver/engine.ts)) pose maintenant `reforgeCount = budget` sur la
  pièce projetée → qualité `current / (14 + budget)` (ex. `23/23`, ou `19/23` si des subs plafonnent à LV6).
  Purement display (le `reforgeCount` n'entre pas dans le CP/score).
- **Étoiles de l'item par reforge** — corollaire du fix ci-dessus : `iconPiece.reforge = reforgeCount` →
  `splitStars(6, 9)` = **6 étoiles violettes** (singularity) à 9 reforges, **orange** à 6. Donc **violet à
  +9, orange sinon**, sans code supplémentaire.
- **Lettre de grade colorée du passif singularity** absente sur pièce projetée — `addProjectedSingularity`
  posait le `name` mais pas la `desc` rich-text. Ajout du `desc` verbatim du top-grade (`S+` magenta, ids
  300126 / 310066 de `singularity-options.json`) → GameText rend la lettre colorée comme une vraie pièce.
- **Gemmes EE/talisman vides** — la carte montrait les gemmes *socketées capturées* au lieu de l'**allocation
  du solver** (en CP). Override des `gemSlots` de la pièce gem-bearing par `build.gemAllocation` (slot-aligné)
  avant l'adaptation. Fallback sur les gemmes capturées si le solver n'en alloue aucune.
- **Analyse « Ether Blade gagne le CP » → pas un bug.** Le CP est stat-only et ignore les passifs (effets
  conditionnels de combat) ; les 2 mains d'une arme sont fixées par star+slot (identiques entre armes du même
  star), donc le solver départage sur les **substats projetés**. Une arme qui troque de l'ATK contre HP/crit/
  SPD peut légitimement sortir devant selon le héros. Conclusion : comportement attendu, aucun changement.

### Session 2026-06-29 — 🟢 Reforge : 4e mode « +10R9 » + libellés enhancement/reforge

Le segmented control Reforge n'offrait que **+10 (classic)** et **+15 (ascended)** — il manquait le
palier d'investissement **réel et rentable** : ascender une pièce (50 high-precision chips) débloque les
**+3 reforges** ET le +15, mais pousser +10→+15 coûte *bien plus* (chips à 90/80/70/60/40 % de réussite).
Beaucoup de joueurs ascendent pour les reforges et s'arrêtent à +10.

- **Nouveau mode `ascended10`** ([`engine.ts`](../apps/renderer/src/lib/solver/engine.ts) `REFORGE_PLANS`) —
  **même plafond +10 que `classic`** (main stat identique) mais **budget 9 reforges** au lieu de 6.
  **Crucial** : l'ascension ne donne PAS le passif de singularité — celui-ci (DMG± inconditionnel) **se
  débloque uniquement au +15**. Donc `ascended10` reste `ceiling.ascended: false` (main +10) et le passif
  est gaté sur `ceiling.ascended`, exclusif à `ascended` (+15). +4 tests (`solver.test.ts` : budget 6/9/9
  par mode, absence de passif en `ascended10`).
- **Libellés repensés** ([`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)
  `REFORGE_MODES`) — **Off / +10R6 / +10R9 / +15R9** (enhancement + nombre de reforges), bien plus
  parlants que classic/ascended. Badge de carte + `projLabel` mis à jour, défaut inchangé (`classic` =
  +10R6). Ids internes (`classic`/`ascended`) conservés → presets/builds sauvés rétrocompatibles ; seul
  `ascended10` est nouveau (aucune migration).
- Docs synchronisées ([solver.md](solver.md), [wiki/Solver.md](../wiki/Solver.md), `types.ts`). Typecheck
  + build + 248 tests verts.

## [≤ 1.1.0] — historique (2026-06-28 et antérieur)

### Session 2026-06-28 — 🟢 Capture : support multi-émulateur (générique + override manuel)

La capture ne ciblait que 3 marques codées en dur (LDPlayer/MuMu/Nox, chemins adb + ports). Élargi pour
fonctionner avec **n'importe quel émulateur rooté**, sans toucher au mobile (limite root, hors scope ici).

- **Détection générique** ([`emulator-detect.ts`](../apps/desktop/src/emulator-detect.ts)) — le serveur ADB
  est partagé (port 5037), donc `adb devices` liste **toute** instance connectée, marque inconnue comprise.
  Nouveau `resolveCaptureTarget(manual, fallbackAdb)` résout la cible par priorité : **override manuel** →
  **marque connue en cours** → **générique** (`adb devices` via l'adb d'une marque ou l'adb bundlé) →
  marque installée-mais-éteinte. `targetScriptArgs` produit les `-Device`/`-Adb` partagés dev+prod.
- **Override « Manual device »** — `loadManualDevice`/`saveManualDevice` (fichier `manual-device.json` sous
  `.cache` en dev / `userData` en prod, [`paths.ts`](../apps/desktop/src/paths.ts) `MANUAL_DEVICE`) + endpoints
  `GET`/`POST /api/capture/manual-device` (miroir [`server.ts`](../apps/desktop/src/server.ts) +
  [`vite.config.ts`](../apps/renderer/vite.config.ts)). Court-circuite l'auto-détection : adb path + device
  saisis à la main pour forcer un émulateur hors-profil.
- **`preflight` cible-aware** — réécrit pour honorer override + générique tout en gardant les 4 checks
  (installed / running / adb / root) ; le check « running » TCP-probe le port pour un `host:port`, sinon
  considère un serial listé comme présent. `captureScriptArgs`/`detectArgs` passent par le même resolver.
- **UI wizard** ([`SettingsModal.tsx`](../apps/renderer/src/design/SettingsModal.tsx)) — section repliable
  **Manual device** (champs adb.exe + device, Save & re-check / Clear, badge « active »/« using manual
  override »), copies d'install mises à jour (« autres émulateurs supportés — auto-détectés ou via Manual
  device ; physique pas encore »). Typecheck renderer + desktop, build, 244 tests verts. **À valider en
  runtime sur un vrai émulateur non-LDPlayer** (code desktop non testable hors app).

### Session 2026-06-28 — 🟢 Worklist : transaction ordonnée inter-entrées (Apply all)

La worklist signalait les conflits (« contested ») mais laissait l'utilisateur **arbitrer l'ordre à la
main** ; pas de « tout appliquer ». Ajout d'un **planificateur de transaction** pur + d'un **Apply all**
atomique multi-héros.

- **Planificateur** ([`lib/worklist/plan.ts`](../apps/renderer/src/lib/worklist/plan.ts),
  `planWorklist(list, inventory)`) — dérivé live du snapshot :
  - **Contention** : un uid ciblé par ≥2 héros distincts = une seule copie physique disputée → `contended`,
    **insoluble par l'ordre** (l'utilisateur retire/retarge une entrée). Bloque Apply all.
  - **Ordre free-before-use** : arête A→B quand A **libère** (`fromUid` sur son héros) une pièce que B
    **réclame** (`toUid`) ; tri topologique (Kahn, ties par ordre d'origine) → `order` + `position` 1-based.
  - **Cycles** : A libère ce que B veut *et* réciproquement → aucun ordre humain valide ; marqués `cyclic`
    (« ↻ »), **toujours applicables atomiquement** (sémantique de vol d'`equipItem` rend l'état final
    indépendant de l'ordre pour un batch cohérent). +7 tests `worklistPlan.test.ts`.
- **Apply atomique multi-héros** ([`equip.ts`](../apps/renderer/src/equip.ts) `equipAssignments`) — fold
  d'`equipItem` sur des moves `{uid → heroUid}` hétérogènes en **une** réécriture de snapshot.
- **UI** ([`WorklistScreen.tsx`](../apps/renderer/src/screens/WorklistScreen.tsx)) — barre d'en-tête
  « N changes across M heroes » + bouton **Apply all** (désactivé tant qu'il y a contention), bannière
  ambre listant les pièces contestées, badge d'ordre par carte (numéro cyan « step N » quand des
  dépendances existent, « ↻ » pour un cycle). Le « Apply locally » par carte reste pour le grain fin.
  Typecheck + build + 244 tests verts.

### Session 2026-06-28 — ⚪ Tint doré d'un sub : seuil réel = 6 reforges

Le tint doré de [`SubstatRow`](../apps/renderer/src/design/GearDetail.tsx) utilisait
`isMax = s.lv >= stars` : un sub se dorait quand son LV total atteignait le nombre d'**étoiles** — donc à 5
ticks pour un 5★, etc. Faux : le cap par-sub est de **6 ticks totaux (base + reforges), fixe quel que soit
le rang**, pas le rang lui-même → `isMax = s.lv >= 6`. (`s.lv` = la somme entre parenthèses `(N base + X
reforge)`.) Le socle d'un 6★ étant 4/4/3/3, un sub n'atteint 6 qu'après reforges, jamais au socle. `stars`
n'est plus nécessaire (prop retirée de `SubstatRow`). Purement cosmétique. Typecheck + build verts.

### Session 2026-06-28 — 🟡 Onboarding : Setup pane → wizard linéaire brand-aware

Le Setup pane (auto-ouvert au 1er lancement) était une **checklist plate** de 4 checks (emulator
installed/running · ADB · root) — du jargon technique balancé d'un coup. Transformé en **wizard guidé**
qui ne montre que le **blocage courant**, avec instructions **par marque** d'émulateur.

- **Stepper** ([`SettingsModal.tsx`](../apps/renderer/src/design/SettingsModal.tsx) `SetupPane`) : barre de
  progression `N/4`, étapes franchies repliées (✓), étape courante en carte cyan « step N of 4 » + fix +
  détail live, étapes à venir grisées. **Re-check** (footer) fait avancer le wizard.
- **Brand-aware** (`BRAND_FIX`) : les étapes ADB / root affichent le **chemin de menu exact** selon
  `result.emulator.type` (LDPlayer / MuMu / Nox) au lieu d'un texte générique.
- **Cas « pas d'émulateur »** : l'étape install liste les 3 émulateurs supportés (LDPlayer recommandé) +
  note honnête « root requis, Google Play Games KO, mobile/autre émulateur pas encore supporté — roadmap »
  (le mobile reste l'item séparé « Support Mobile et émulateur »).
- **Étape finale** (`ReadyCard`, quand `ready`) : les **vraies next-steps** de capture (Arm capture →
  ouvrir Outerplane → lobby → Disarm pour codex/geas), au lieu de simplement « tout est vert ».
- **Accès fiable** : le bouton **Setup** (header, seul point d'entrée) ouvre désormais **toujours** sur
  l'onglet Setup (= le wizard), pas le dernier onglet. Pas de toggle dédié : l'auto-ouverture au lancement
  reste pilotée par `gs.onboarding.done` (réarmable via Settings → Data → « Reset onboarding prompt »).
  Build + 237 tests verts.

### Session 2026-06-28 — 🟡 Garde-fou cartésien estimé AVANT le clic SOLVE

Le bandeau « ~X combinaisons » n'apparaissait qu'**après** le clic (les `poolSizes` venaient du
precompute au démarrage du solve) : on cliquait, on attendait, *puis* on apprenait que ce serait lent.
Désormais il s'affiche **avant**, et se met à jour à mesure qu'on règle les filtres.

- **Mécanisme** ([`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)) : un
  `precomputeContext` **debounced (250 ms)** tourne sur le main thread quand le héros/filtres/mode
  changent **à l'idle** → `estimatePools`. `cartesianEstimate` lit le **live** `poolSizes` pendant un
  solve, l'**estimation** sinon. Réutilise exactement le precompute de l'orchestrator (mêmes pools).
- **Mode-aware** : le prune diffère (Score+sans-priorité = cartésien complet, CP = budget borné), donc
  l'estimation prépare les pools pour le **mode du bouton SOLVE qui va partir**. Le `solveMode` du split
  button a été **remonté** dans le corps du Builder (threadé `BuilderToolbar` → `SolveButton`).
- Helper `buildSolveFilters` extrait (reducer `SolverFilters` → engine `SolveFilters`), partagé solve +
  estimation. Estimation droppée hors-héros / pendant un solve. Build + 237 tests verts.

### Session 2026-06-28 — 🟢 Exclusion globale de pièces (Inventory → solver)

Clic-droit sur une pièce (Inventory) → **« exclure du solve »** (typiquement des rolls éclatés) → tous
les solves la sautent. Distinct du multi-select « Exclude equipped » (qui exclut le gear d'un *héros*) :
ici c'est une propriété de la **pièce**, account-wide.

- **Storage** ([`lib/storage/excludedPieces.ts`](../apps/renderer/src/lib/storage/excludedPieces.ts),
  `gs.solver.excludedPieces`, **durable** — « cette pièce est nulle » survit à la session), possédé par App.
- **Engine** : `excludedPieceUids` threadé comme `heroPriority` (SolveArgs → SolveRequest → worker) ;
  `allow()` rejette `excludedPieces.has(g.uid)` **en premier**, donc la pièce n'entre dans **aucun** pool
  (couche dure, phase 2 — compose proprement avec l'auto-prune mou phase 3).
- **UI Inventory** : **clic-droit** sur une tile (raccourci power-user) **+** bouton « Exclude from solver »
  dans le panneau de détail (surface découvrable). Tile exclue = liseré rose + icône dimmée + badge ⊘.
  Handler `toggleExclude` stable (`useCallback`, App) → le memo des `GearTile` reste effectif.
  `App.tsx` (state + wiring Inventory↔Builder), `InventoryScreen.tsx`, engine `types`/`orchestrator`/`engine`.
  Build + 237 tests verts.

### Session 2026-06-28 — 🟡 Persistance des filtres par héros (Builder, session-scoped)

Changer de héros **résettait** les filtres (« j'avais mis quoi comme réglage ? »). Désormais les filtres
sont **mémorisés par héros** : on snapshot ceux du héros sortant et on restaure ceux de l'entrant.

- **Storage** ([`lib/storage/heroFilters.ts`](../apps/renderer/src/lib/storage/heroFilters.js),
  `gs.solver.heroFilters`, **sessionStorage** — reset au lancement, comme les autres états de vue ;
  distinct des **Filter presets** nommés/durables). Seul `excludedHeroes` (Set) est converti.
- **Mécanisme** (`BuilderScreen`) : `filtersRef` (miroir live, évite de re-déclencher l'effet à chaque
  édition), `prevHeroRef` (héros chargé), `heroFiltersRef` (map). Sur changement de héros : save sortant
  (`cloneFilters`) → `dispatch(loadPreset)` du snapshot entrant **ou** `resetAll` si aucun. **Les résultats**
  restent vidés (per-hero, stale autrement). Build + 237 tests verts.

### Session 2026-06-28 — 🔴 Fix mirroring : chance de contre affichée brute (« 187 » → « 18.7% »)

Le passif accessoire **Punishment** affichait « Has a **187** chance to Counterattack » au lieu de
**18.7%** (15/18.7/22.5/26.2/30% selon le tier). Vérifié en jeu : le client affiche bien le **%**, donc
c'est un **bug de mirroring chez nous** (et chez outerpedia-v2, qui a la même logique `_is_permille`).

- **Cause** : le buff de contre (`Type = BT_RUN_FIRST_SKILL_ON_TURN_END_DEFENDER`) stocke sa **chance de
  proc en permille** (1000 = 100% → 187 = 18.7%) mais porte `StatType ST_NONE` / `ApplyingType OAT_NONE`,
  donc aucune des règles `isPermille` de [`build.mjs`](../data/build.mjs) ne le captait → valeur brute.
- **Fix** : `isPermille` traite ce `Type` comme permille (tous ses buffs stockent une chance permille ;
  seul Punishment alimente un passif gear via `[Value]`). **Même fix appliqué en amont** dans le
  `_is_permille` d'outerpedia-v2 (on réimplémente la logique en JS depuis les tables brutes → les deux
  copies doivent le porter pour rester synchrones). `npm run data:build` régénère `equipment-passives.json`
  (+ `version.json`). Scan : 0 passif « [N] chance » brut restant.

### Session 2026-06-28 — 🟡 Home : chiffres du dashboard cliquables → Inventory filtré

Les chiffres du dashboard étaient du texte mort. Cliquer sur un facet **draille** désormais vers
l'onglet Inventory **pré-filtré** sur exactement ce sous-ensemble.

- **Cibles** ([`HomeScreen.tsx`](../apps/renderer/src/screens/HomeScreen.tsx)) : les **5 tiers de qualité**
  (« Poor · 150 » → quality=Poor), la répartition **par slot** (« Boots · 12 » → slots=boots), et les
  **top armor sets** (→ armorSets=set). Boutons (hover + tooltip « click to see… »), désactivés à count 0.
- **Mécanisme** : `HomeScreen.onDrill(facet)` → `App` pose un `invDrill` + bascule sur l'onglet Inventory →
  `InventoryScreen` **consomme** le drill (remplace les filtres par le seul facet — donc le grid montre
  exactement le compte cliqué —, reset tab « all », vide la sélection), puis `onDrillConsumed` le nettoie
  (un retour ultérieur ne ré-applique pas un filtre périmé). Type `InventoryDrill` exporté par l'Inventory.
- `App.tsx` (state `invDrill` + wiring Home↔Inventory). Build + 237 tests verts.

### Session 2026-06-28 — 🟡 Défauts solver alignés sur le jeu réel

`INITIAL_FILTERS` ([`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)) — deux défauts
qui trompaient l'utilisateur lambda corrigés :

- **Reforge `disable` → `classic`** : chaque solve note le gear au **+10 endgame** (la norme ; le +15
  coûte des ressources rares), au lieu du gear **capturé** (+0/+9) — un classement sur un état jamais joué.
- **Equipped scope `all` → `lower`** : le solver ne pioche que chez les héros **strictement moins**
  prioritaires (auto-rangés par CP à la capture via `fillUnrankedByOrder`) → ne déshabille **jamais** un
  héros égal/supérieur. Sans ranking, dégrade en own+free (`isLowerPriority` ∞>∞ = false) — sûr partout.
  L'ancien `all` (vol silencieux possible) reste un choix **explicite**.
- **Badge Options recalé** sur la nouvelle baseline (`equippedScope !== "lower"`) → 0 par défaut, se lève
  sur `None`/`All`. Fallback d'affichage du segment → `"lower"`. Engine inchangé (fallbacks API intacts).
- Test de régression #7 ([solver.md](solver.md)) annoté : **Reforge Off** requis pour matcher la card Builds
  (le défaut Classic projette à +10). Tests verts (237 renderer + 22 core).

### Session 2026-06-28 — 🟢 Onglet Worklist (file de changements de gear inter-héros)

Ferme la boucle « optimise N héros → récap de quoi faire ». Nouveau **onglet Worklist**
([`screens/WorklistScreen.tsx`](../apps/renderer/src/screens/WorklistScreen.tsx)) + storage
([`lib/storage/worklist.ts`](../apps/renderer/src/lib/storage/worklist.ts), blob `gs.worklist`, possédé
par App). Bouton **« + Worklist »** dans le Builder (à côté d'Equip build) pousse le **diff par slot**
(slots changés only) du build sélectionné.

- **Cartes par héros**, chaque changement = **ligne cochable** (`fromName → toName`) + bouton
  **Apply locally** (`equipPieces` réécrit le snapshot local ; jamais d'écriture vers le jeu).
- **États dérivés live de l'inventaire** (rien n'est figé) : `applied` (pièce déjà sur le héros → vert),
  `stale` (toUid absent → grisé, exclu de l'apply), `conflict` (`claimCount` > 1 → deux builds réclament
  la même pièce). **Self-healing**.
- **Auto-prune à chaque refresh d'inventaire** (recapture/reload/apply/sync) : `reconcileWorklist` retire
  les changements faits pour de vrai (pièce désormais sur le héros) + les entrées vidées (App `useEffect[inv]`).
- **Libellés player-facing** (`toDesignSlot` : `ooparts`→Talisman, `shoes`→Boots) + **main stat affichée
  sur les lignes talisman** (`toMain`) pour lever l'ambiguïté des noms qui se ressemblent.
- `Shell.tsx` (onglet + `TabCounts.Worklist` = changements restants), `App.tsx` (state possédé + wiring),
  `BuilderScreen.tsx` (prop `onAddToWorklist` + handler + bouton). Build + typecheck verts.

### Session 2026-06-28 — 🟢 Diff avant/après par slot (Builder)

Répond à « qu'est-ce que je change, et ça vaut le coup ? » — la brique réutilisée par la Worklist.

- **StatsPanel** : **Δ numérique signé** par axe (`proj − current`, arrondi) en plus du tint vert/rouge.
- **BottomGearBand** : **liseré cyan** + ligne `← <pièce remplacée>` (ou `+ new slot`) sur chaque slot qui
  **change** vs l'équipé (définition alignée sur `upg` via une Map `currentLoadout` slot→pièce équipée).
- **Header de la band** : **`N slots change`** + **`ΔCP ±X`** (`build.cp − currentCp`, `currentCp` =
  `calcBattlePower` du loadout équipé ajouté à `composition`). Données déjà calculées → surtout du rendu.
  `BuilderScreen.tsx`. Typecheck vert.

### Session 2026-06-28 — Builder : déclencheur « Equip build »

Branchement de l'étape 3 de Equip/Unequip côté **Builder** (le core + endpoint writer + client
`src/equip.ts` étaient déjà livrés). Au-dessus du **bottom gear band** (le build sélectionné), bouton
**« Equip build → \<héros\> »** : applique les 8 pièces du build au héros sélectionné en réécrivant le
snapshot capturé.

- **Atomique** — nouveau `equipPieces(game, uids, charUid)` (client) : fetch du snapshot **1×**, fold de
  `equipItem` sur chaque uid, write **1×** (`POST /api/captured/user-item`). Pas de round-trip par pièce.
- **Plan d'équipement** (`equipPlan`, mémo) : ignore les pièces déjà sur ce héros (`moving`), compte celles
  actuellement sur un autre héros (`steal`, seraient « volées »).
- **Popup de confirmation** (`EquipConfirm`, même style que `RecoBuildPicker`) — au lieu d'un bouton 2-temps
  jaune ambigu : récap « moves N pieces onto \<héros\> », ⚠ ambre si `steal > 0`, **Cancel / Equip**.
  Pendant l'écriture → *Equipping…* (fermeture/Escape/clic-fond bloqués) ; échec/**409 (capture armée)** →
  message rose inline « disarm first » + **Retry**, la popup reste ouverte.
- **Succès** → `App.refreshInventory("Equipped build")` (barre de statut + ré-import ; le band repasse les
  pièces en « sur ce héros », le bouton se désactive). Désactivé quand rien ne bouge.

`equip.ts` (+`equipPieces`), `App.tsx` (prop `onAfterEquip`), `BuilderScreen.tsx` (prop, `equipPlan`,
`equipSelectedBuild`, `EquipBuildButton` + `EquipConfirm`). Typecheck vert (fichiers touchés).

### Session 2026-06-27 — ⚪ `version.json` idempotent (fini le dirty perpétuel) + committé au release

`data/derived/version.json` (`{hash, builtAt}`) était réécrit avec un nouveau `builtAt` à **chaque**
`data:build` / release → toujours dirty, et [`release.mjs`](../scripts/release.mjs) ne stageait que
`apps/desktop/package.json` (step 6) → le stamp de la release n'était **jamais** dans le commit.

- **Écriture idempotente** ([`build.mjs`](../data/build.mjs)) — on ne réécrit version.json **que si
  le hash de contenu change**. Le build étant déterministe, un rebuild sans changement de données
  laisse le fichier byte-identique → working tree propre. `builtAt` devient la **date du dernier vrai
  changement de données** (le millésime), pas l'heure d'horloge du build.
- **Release stage `data/derived`** (step 6) — le snapshot dérivé réellement buildé+publié atterrit
  dans le commit `chore: release vX.Y.Z` (no-op si rien n'a changé grâce à l'idempotence).

### Session 2026-06-27 — 🟠 Projection reforge ascended : passif de singularité manquant + visibilité des ticks

Deux trous sur le preview de mode reforge ([`engine.ts`](../apps/renderer/src/lib/solver/engine.ts) +
[`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)) :

- **Passif de singularité absent** — la projection ascended basculait la pièce en `+15 · ascended`
  mais n'ajoutait **jamais** le passif inconditionnel de singularité (le bonus *définissant* de
  l'ascension). `addProjectedSingularity` l'ajoute désormais en mode ascended : DMG+ sur
  arme/accessoire, DMG- sur les 4 armures, à la **meilleure valeur** de `singularity-options.json`
  (DMG+ 50 %, DMG- 25 %). Route via `fromBuff` → compte dans **score + CP + carte**, pas juste
  l'affichage. Une pièce **déjà ascended** conserve son **vrai roll** (jamais écrasé par le plafond).
  +5 tests (slots DMG+/DMG-, classic = pas de passif, non-écrasement d'un vrai roll, Talisman/EE
  intouchés).
- **Visibilité des ticks de reforge** — sur une carte projetée, impossible de voir *quel* sub avait
  proc ni de *combien*. Le `BottomGearBand` calcule le **delta de ticks** (projeté − capturé, aligné
  1:1 car `simulateReforges` clone les subs dans l'ordre) → badge cyan `+N` par sub reforgé.

### Session 2026-06-27 — 🟡 UX Builder : état d'équipement sur les cartes, reset au changement de héros, save build+preset fusionnés

Trois nits UX sur le Builder ([`BuilderScreen.tsx`](../apps/renderer/src/screens/BuilderScreen.tsx)) :

- **État d'équipement sur les gear cards de résultat** — chaque carte du `BottomGearBand` affiche
  désormais un badge : 🟠 `[portrait] <nom>` quand la pièce est **équipée sur un autre héros**
  (appliquer le build la lui retirerait), 🟢 `equipped` si déjà sur le héros courant, `free` sinon.
  Résolu via une map `charsByUid` + `selfUid`, sur l'`equippedBy` de la pièce **originale** (pas le
  clone reforge). Le portrait à 14px (< `PORTRAIT_OVERLAY_MIN`) = face icon nue, propre.
- **Reset au changement de héros** — un effet sur `selectedUid` annule le solve en cours, remet les
  **filtres** à `INITIAL_FILTERS` (`resetAll`) et vide **tous les résultats** (table, sélection,
  displayFilter, reforge, progress, debug, mode). `useRef` skippe le mount initial. L'annulation
  empêche un `onResult` asynchrone de repeupler la table pour le mauvais héros.
- **Save build + filter preset fusionnés** — « Save build » persiste désormais **les deux** (SavedBuild
  + FilterPreset, même nom + `createdAt`) en une confirmation ; bouton + handler `saveCurrentPreset`
  séparés supprimés. Le panneau « Filter presets » reste pour charger/supprimer.

### Session 2026-06-27 — 🟡 unification des clés de stats (registre source-de-vérité)

**Le problème** : le même concept portait 2 noms selon la couche — ENGINE (`critRate`/`critDmg`/
`effRes`/`dmgReduce`/`critDmgReduce`, sur les rolls/gems/tokens/`ROLL_NORMS`) vs USER (`crc`/`chd`/
`res`/`dmgRed`/`critDmgRed`, sur `FinalStats`/`priority`/`STAT_NORMS`), pontés ad-hoc par
`STAT_TO_PRIORITY`. Rien ne **garantissait** que le pont couvrait toutes les clés → bug-surface
silencieux (une stat ajoutée pouvait no-op sans bruit).

**Le fix** — unification sur les noms ENGINE (le plus large) + **registre unique**
[`apps/renderer/src/lib/statRegistry.ts`](../apps/renderer/src/lib/statRegistry.ts) (`STAT_AXES`,
typé contre `StatType` de core) **d'où dérivent** `ROLL_NORMS`/`STAT_NORMS`/`STAT_TO_PRIORITY`/
`FINAL_STAT_KEYS` — plus de littéraux dupliqués (`ratings.ts` ré-exporte les dérivés). Les champs
`FinalStats` renommés (`crc→critRate`, `chd→critDmg`, `res→effRes`, `dmgRed→dmgReduce`,
`critDmgRed→critDmgReduce`) → le compilateur a guidé tous les lecteurs typés (cp, ratings, dmgValue,
buildAdvice, engine, Builds/Builder). `STAT_TO_PRIORITY` se réduit au seul repli flat/%→axe
(`atkPct→atk`…). La dualité `atk`/`atkPct` (flat vs %) **reste** (deux variants d'un axe). La
fusion `atk`/`atkPct` collapse toujours en `atk`.

**Hors périmètre (volontaire)** : le namespace **baseline** (`chc`/`dmgInc`) + `ScalingMap`
(`res`/`eff`) + la clé **data** `dmgSec.stat: "crc"` (dans `characters.json`, générée) restent —
mappés au bord (ex. `crc → s.critRate` dans `computeCheapRatings`), pour ne pas régénérer `data/derived`.

**Persistance migrée** (idempotent) : `filterPresets.fromSerialized` (priority + statFilters) et
`savedBuilds.loadSavedBuilds` (build.finalStats + reforge.priority) réécrivent les anciennes clés via
`renameLegacyStatKeys` → presets/builds sauvés avant l'unif continuent de marcher.

**Tests** : +`statRegistry.test.ts` (11 — FinalStats ↔ axes, couverture du pont, tokens, **snapshot
numérique** ROLL_NORMS/STAT_NORMS = parité, migration legacy). Suites existantes mises à jour.
219 → **232** (renderer) ; core 22 ; **254** total. Typecheck + CP 0-diff verts (renames purs).

### Session 2026-06-27 — 🟠 budget combos unifié (Score AVEC priorité n'était PAS borné) + instrumentation

**Le bug** (diagnostiqué via le nouveau « Copy Debug Info », cf. ci-dessous) : un solve **SOLVE (Score)
avec priorité** sur un vrai compte = **703 836 000 combos / 142 s**. Le budget-combos absolu n'existait
que pour le **mode CP sans priorité** ; toutes les autres branches passaient par `topPctPrunePreserving`,
un prune **en pourcentage par slot** qui **ne borne pas le PRODUIT** (30 % de sept pools ~40-50 = encore
~7e8 combos). Le ⏱ ne le montrait pas non plus (il démarrait au fan-out, masquant le precompute).

**Le fix** — `precomputeContext` ([engine.ts](../apps/renderer/src/lib/solver/engine.ts)) : le prune Top% est
**unifié sur `allocateComboBudget`** (`∏ keep ≤ COMBO_BUDGET × topPct/30`) pour **toutes** les branches ;
seul le **classement par slot** diffère :
- **priorité explicite** (Score ou CP) → `priorityScoreOf` (score par-roll pondéré, combat-only exclus) ;
- **CP sans priorité** → proxy CP (`cpEval` sur le build courant) + pin de la pièce équipée (inchangé) ;
- **Score sans priorité** → `magnitudeScoreOf` (magnitude brute des rolls) — pas d'objectif mais le produit
  doit rester borné (sinon cartésien complet).

`topPctPrune` / `topPctPrunePreserving` supprimés (morts) ; `CP_COMBO_BUDGET` → `COMBO_BUDGET` (général).
La protection des sets requis + le pin passent par `keepTopN` pour les trois objectifs identiquement.
**Effet attendu** : Score+priorité 142 s → ~1-2 s (budget 8 M @ Top% 30). +4 tests `cpPrune.test.ts`
(`priorityScoreOf`/`magnitudeScoreOf` : pondération, exclusion combat-only, magnitude). 237 → **241**.

**Instrumentation** (commit précédent, même session) : ⏱ honnête (démarre à l'entrée de `solve()`, inclut
le precompute) + bouton **« Copy Debug Info »** dans le footer Builder (visible si `gs.debug.solver`),
qui copie un snapshot JSON par solve : `precomputeMs` vs `searchMs`, mode, topPct, `hasPriority`,
`equippedScope`, tailles de pools, P/S, détail par worker, et (CP) top-CP vs CP équipé (`debugCurCp`).

### Session 2026-06-27 — Builds advice : lot restant (1)/(2) + tolérance crit cap

Trois affinages de `computeAdvice` (`lib/buildAdvice.ts`, module pur testé standalone) :

- **(1) Bruit Missing supprimé sur persos WIP** — `Missing: …` ne sort plus que quand le héros est
  **quasi-complet** (`≤ MISSING_ADVICE_MAX = 2` slots vides). Au-delà (banc / work-in-progress) la ligne
  reste silencieuse — lister 4-5 slots vides est du bruit, pas un conseil actionnable. Le reste des règles
  reste différé dès qu'une pièce manque (layout d'armure non figé).
- **(2) Pièces sous le cap d'enhance** — nouvelle ligne agrégée `N pieces below max enhance` (tone `info`),
  dans la boucle existante de la règle 6 (upgrade headroom). Cap = **+10** normal, **+15** une fois ascended
  (miroir du contrat `GearPiece.enhanceLevel` 0..10/10..15). Gear principal seulement (gemmes exemptées).
- **Tolérance crit cap (règle 4)** — le crit chance ne warn plus qu'au-delà de **102 %** (marge anti
  crit-resist : on overcap volontairement 1-2 pts, donc 100-102 % n'est pas gaspillé). PEN reste à 100 %.
  `capWaste` prend désormais le cap en paramètre ; le message reflète le seuil réel (`… over the 102% cap`).

`buildAdvice.test.ts` 11 → **16 tests** (missing quasi-complet vs WIP silencieux, under-enhance agrégé +
non-flag d'une pièce max, crit toléré à 101 / warn à 103.5). **Reste — (3) lot secondaire** (off-scaling
main vs `meta.dmgStat`, basse qualité, « 4pc dispo en inventaire ») : différé, nécessite de threader
`inventory.gear` + `meta.dmgStat` dans `AdviceInput`.

### Session 2026-06-27 — Home : vues Gear breakdown (Class / All sets / Talisman) + toggle

La carte **Gear breakdown** (Home) gagne un **toggle** segmenté 4 vues (`gearView`) : **Overview** (inchangé :
par slot + top 5 sets), **Class**, **All sets**, **Talisman**. Les compteurs d'état (Ascended / +15 / Locked)
restent épinglés en bas dans chaque vue. Tout est dérivé de `inventory` + `game` dans `computeStats` (aucun fetch).

- **Class** — par classe (Striker/Ranger/Mage/Defender/Healer), deux colonnes **arme / accessoire** (en-têtes =
  icônes d'onglet inventaire `SLOT_BY`), chaque cellule liste en chips les **effets de passif uniques**
  (icône `effectIcon`, badge de count si >1, hover = nom + description). **Catalogue complet** des effets *à
  restriction de classe* (séédé depuis `equipment.json`, count 0 superposé par l'inventaire) → un effet non
  possédé apparaît grisé, **count 0 en rouge**. Tri : possédés d'abord. Unicité par **nom de passif** (pas
  l'icône, réutilisée entre effets distincts).
- **All sets** — grille de **tous les sets d'armure existants** (21, depuis `equipment.json`, pas seulement le
  possédé), chips icône + count, triés par possédé d'abord, non possédés grisés / 0 rouge. Unicité par **nom de set**.
- **Talisman** — table croisée **type de talisman (lignes) × main-stat (colonnes)**. Lignes = catalogue des
  15 talismans (art de l'item `image` encadré du fond de rareté `TI_Slot_Unique` comme l'inventaire, hover =
  nom + nom de l'effet via `multiTierPassives`), colonnes = les **9 main-stats** ooparts (`atkPct/hpPct/defPct/
  critRate/critDmg/dmgUp/dmgReduce/eff/effRes`, en-têtes = icônes `STAT`). Cellules = count possédé (heatmap
  cyan, `·` si 0) + colonne `Σ` + ligne `Total` ; main-stat lue depuis `p.main`.

`HomeScreen.tsx` only (helpers `Segmented`, `EffectChipView`/`ChipWrap`, `ClassEffectRow`/`SlotHead`,
`OopartsTable`). Typecheck vert (HomeScreen).

### Session 2026-06-27 — 🔴 principe de priorité des héros (scope d'items « ≤ inférieure »)

Nouveau modèle de **priorité par héros** : un **entier unique** par perso (`HeroPriority` = `charUid → int`,
`gs.priority.rank`), **rank 1 = priorité la plus haute** (nombre plus petit = plus important), `null` par défaut
= non-classé = priorité la plus basse. Store pur `lib/storage/heroPriority.ts` : `setHeroRank` garantit
l'**unicité** (poser un rank déjà pris **échange** les deux héros), `rankOrder` (rank, +∞ si non-classé) /
`isLowerPriority` (strict ; deux non-classés ne se volent pas). +11 tests `heroPriority.test.ts`.

**Solveur** : le toggle binaire `includeEquippedOnOthers` devient un **scope 3-états** `equippedScope` (`none`
= héros seul + libre · `lower` = **+ héros strictement moins prioritaires** (jamais un égal/supérieur) · `all`
= tout, défaut legacy). `allow()` (`engine.ts`) et `buildGemPool` (`gems.ts`) lisent le scope + `heroPriority`
(porté dans `SolveRequest`). Presets migrés (`includeEquippedOnOthers` true/absent → `all`, false → `none`).
+1 test gem-pool « lower ».

**UI** : `App` possède `heroPriority` (persisté) et le passe à **Builds** (édition) + **Builder** (solve, live
car le Builder reste monté). **Builds** : colonne **Rank** à gauche du portrait — poignée de **drag-to-reorder**
(`⠿`, visible en tri `# Rank`) + champ éditable. Modèle **positionnel contigu 1..N** (`reorderRank` /
`moveRankBefore`) : taper N ou déposer une row place le héros en position N, tout se renumérote ; vider = non-classé.
Toggle **# Rank** dans la barre de filtres pour trier par priorité (rang 1 d'abord). **Normalisation hybride**
(`fillUnrankedByOrder`) : les rangs **manuels sont préservés** (compactés, sans trou) et les héros **non-classés
reçoivent un défaut par CP**, ajoutés à la suite (renumérotation contiguë 1..N). No-op si tout est déjà classé →
ne se déclenche qu'à la 1re utilisation ou après une nouvelle capture, sans jamais écraser un classement géré.
Marqueur d'insertion **cyan en haut de la row** survolée pendant un drag.
**Builder → Options** : contrôle segmenté **Equipped items** Aucun / ≤ Lower / Tous. Suite : 232 tests verts.

### Session 2026-06-27 — refonte de la toolbar Builder (2 lignes, SOLVE fusionné, portrait)

La toolbar (héros + actions + filtres) tenait sur **une seule ligne** qui wrappait. Repassée en **2 lignes** dans
le même cadre : **ligne 1** = portrait du héros sélectionné (`CharacterPortrait`) + recherche + action SOLVE +
Filter ; **ligne 2** = Reforge / Maxed only + popovers de filtres + reset. Les boutons **SOLVE / SOLVE CP fusionnés**
en un **split button** `SolveButton` : le bouton principal lance le mode mémorisé, le ▾ ouvre un menu (Score /
Combat Power) — choisir un mode le mémorise **et** lance le solve. Mode persistant (`gs.builder.solveMode`, défaut
CP) ; pendant un solve le bouton devient Cancel. Typecheck + 188 tests verts.

### Session 2026-06-27 — log de confirmation codex + geas/quirk au disarm

`capture.ps1` confirmait l'inventaire + les héros, mais le **codex** (`/archive/info`) et les **geas/quirk**
(`/gift/info`) — capturés *après* sa sortie (pipeline armé, le joueur ouvre les écrans Codex/Gift) — n'avaient
aucune confirmation côté app. `disarm.ps1` décode et résume maintenant ces deux catchs (best-effort python,
streamé dans le log au clic Disarm) : `codex captured + decoded: N reward tiers (levels …)` /
`geas/quirk captured + decoded: N gift nodes`, ou un message « NOT captured — ouvre l'écran … puis disarm » si
le fichier manque.

### Session 2026-06-27 — talisman inclus dans le budget combos CP (cut du dernier multiplicateur)

Après le budget combos sur les 6 slots gear, le **talisman restait non-capé** (mesuré sur D.Luna : pools gear
10-14 mais talisman **68/68** → cartésien `~3,4M × 68 ≈ 230M`, ~20 s). Le talisman était exempté car ses gemmes
viennent de l'alloc globale — mais en mode CP **tous les talismans du même nombre de slots reçoivent le même delta
de gemmes**, donc ils ne diffèrent quasi que par leur **main (ATK flat)** : les dominés sont droppables. `ooparts`
est maintenant inclus dans `allocateComboBudget` / le CP-prune (candidat = aussi l'arg ooparts de `cpEval` pour son
ooBp ; pin du talisman courant). Le cartésien repasse sous le budget (~8M, ~1 s). EE toujours exempt (1 pièce).
Tests verts (188).

### Session 2026-06-27 — CSP stricte sur le serveur prod (warning Electron)

Electron râlait en console (`Insecure Content-Security-Policy` / `unsafe-eval`) parce que le renderer
n'avait aucune CSP. En dev c'est purement Vite (HMR via `eval`) et c'est inévitable ; en **prod**, le
serveur HTTP embarqué (`apps/desktop/src/server.ts`) sert maintenant le document HTML avec une CSP
serrée au plus juste de la surface réelle :
- `script-src 'self'` (build prod = scripts externes, zéro inline/eval) → **le warning disparaît dans la
  build packagée**.
- `style-src`/`font-src` ouvrent **Google Fonts** (Geist + Geist Mono) ; `'unsafe-inline'` sur les styles
  couvre les `style={{…}}` de React.
- `img-src` autorise `https://outerpedia.com` pour le **302 de secours** de `/img/*` (img-cache.ts) — la
  CSP re-vérifie la cible du redirect — plus `data:`/`blob:` (canvas/capture).
- Tout le reste (gamedata, captured JSON, API reco/update, solver worker) est same-origin → `'self'`.
- Durcissement : `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action 'none'`.

En-tête posé uniquement sur les réponses `text/html` (root + fallback SPA), seul document que la CSP régit.

### Session 2026-06-27 — cartes de gear Builder (gems, passifs singularité, extrapolation)

Lot de lisibilité sur la `BottomGearBand` (`GearCard`) :
- **Gems en double supprimés** — les cartes Talisman/EE affichaient les gemmes **socketées** (en tant que
  « substats ») **ET** l'allocation recommandée du build → bruit. Désormais une seule section **Gems** = les
  gemmes que le build pose : la reco du solver (badge **swap** si différente) ou, s'il n'a pas réalloué, les
  socketées (label **current**). `GemRecommendation` → `GemsSection`.
- **Passif Singularité +15 affiché + labellisé** — les pièces ascensionnées portent un passif +15 qui
  n'apparaissait pas sur les cartes (seul le `GearDetail` Inventory le montrait). Rendu via les entrées `main`
  `source === "singularity"`. **Distinction conditionnel/appliqué** : l'inconditionnel « DMG Increase to target »
  (`BT_STAT_PREMIUM/NONE`, `combatOnly:false`) compte dans le sheet → **ambre** ; les variantes conditionnelles
  (« vs Earth » `TARGET_ELEMENT`, « vs singularity buff » `TARGET_HAS_BUFF`, `combatOnly:true`) sont exclues du
  calcul → affichées **grisées + tag `cond`** avec leur propre libellé, pour ne jamais être prises pour des stats
  appliquées (le calcul/CP, lui, les excluait déjà via `if (s.combatOnly) continue` — vérifié, pas un bug calc).
- **Extrapolation plus claire** — quand une pièce est projetée (reforge classic/ascended), badge **▲ projected /
  classic / ascended** sur la ligne d'enhance (au lieu d'un badge discret « Substats »), valeur de main stat en
  **cyan**, substats teintés cyan. Tooltip explicite « re-scalé / reforgé vers cette cible, pas tes rolls actuels ».
- **Vérifié (pas un bug)** : le panneau **Projected** tient déjà compte des stats extrapolées — `precomputeContext`
  projette le pool (`projectPieceForReforge`) **avant** le solve, donc `build.finalStats` est composé sur les pièces
  projetées. Talisman/EE non projetés (gems), cohérent côté carte.

### Session 2026-06-27 — 🔴 sets conditionnels (lost-HP) faussement aplatis en stats flat

**Bug** : les sets « comeback » dont le bonus scale avec les **PV perdus du porteur** étaient distillés en stat
plate et appliqués **inconditionnellement à leur valeur MAX** → Swiftness (19) doublait la SPD (`floor(base·100/100)`,
d'où le build à 338 SPD repéré en jeu), Revenge (15) ajoutait **+160% ATK** et Patience (16) **+160% DEF**. Tous les
trois passent par un buff de Type `BT_STAT_OWNER_LOST_HP_RATE` (L1) / `_HALF` (6★), `StatType=ATK/DEF/SPEED`,
`Value=1600/1000` — la valeur au max de PV manquants, pas un bonus garanti. **Fix** (`data/build.mjs`,
`resolveSetEffectEntry`) : ces Types conditionnels renvoient désormais `p2/p4 = null` (aucun bonus numérique, comme
les sets-effet booléens type Immunity) ; la prose « proportional to missing Health » porte le sens côté UI. Le moteur
n'a pas de modèle de PV en combat, donc on n'estime rien plutôt que de gonfler. `sets.json` régénéré (sets 15/16/19
→ p2/p4 null). Impacte le stat-sheet, le solver (plus de sur-valorisation de ces sets) **et** la tab Builds. Tests
verts (stat-locks inclus → aucun héros locké n'utilisait ces sets).

### Session 2026-06-26 — SOLVE CP jouable par défaut (auto-prune CP-pondéré + garde-fou)

**Diagnostic (vrai compte)** — un SOLVE CP sans réglage tournait >100 s pour **2,4 milliards** de combos,
`S ≈ P` (quasi aucun élagage). Cause : le Top% prune était gardé derrière `hasPriority && topPct < 100`, et le
défaut (Top% 100, pas de priorité) le sautait → cartésien complet. Le dominance prune (exact) ne mord pas sur un
inventaire Pareto-divers (presque aucune pièce dominée sur **tous** les axes).

**Auto-prune CP-pondéré + budget combos** (`engine.ts`) — en **SOLVE CP sans priorité**, chaque slot est
désormais classé par **le CP qu'une pièce donne posée dans le build courant du héros** (`cpEval(computeFinalStats(
baseline, scaling, [autres pièces équipées, candidat]))`). Le baseline = les pièces équipées des autres slots → la
chaîne crit/pen/spd qui scale l'ATK est réaliste (un baseline mono-pièce sous-classerait l'ATK). C'est la **forme
*soft* du dominance prune** (classer par un scalaire CP au lieu d'exiger ≥ sur tous les axes). **Correctif clé** :
un *pourcentage* ne borne pas le **produit** — 30 %/slot laissait encore **1,25 G** combos (mesuré sur vrai compte,
>100 s). Le cap se fait donc par **budget combos absolu** : `allocateComboBudget` water-fill un nombre de pièces à
garder par slot pour que `∏ ≤ budget` (petits slots entiers, surplus vers les gros slots armor), puis `keepTopN`
garde le top-K CP. Budget défaut `CP_COMBO_BUDGET = 8 M` (~1 s), scalé par le slider Top% (`8M × topPct/30` ;
`100` = exhaustif). Priorité explicite prioritaire ; SOLVE Score sans priorité inchangé (prune sauté) ; Talisman/EE
+ slots `keepCurrent` exemptés ; sets requis préservés. **Limite assumée** : notation *standalone*, un membre qui
ne brille qu'en complétant un set peut être sous-classé (monter Top% ou exiger le set). `keepTopN` /
`allocateComboBudget` exportés + testés. +12 tests `cpPrune.test.ts`.

**Pin du build courant + debug CP** — suite : un solve rendait un CP **inférieur** au build équipé (le cap top-K
pouvait élaguer une pièce actuelle). `keepTopN` accepte des `pinUids` : la pièce **actuellement équipée** de chaque
slot est désormais **toujours gardée** → le build courant reste atteignable, donc le solver ne peut jamais rendre
pire que l'équipé. Plus un bloc **debug** (`gs.debug.solver`) dans `precomputeContext` qui loggue `cp-current-build`
= le CP que **notre moteur** calcule pour le build équipé (gems socketés) + la survie de chaque pièce au prune ;
l'orchestrator loggue `topCp`/`topScore` du meilleur résultat. Tranche **recall** (pièce élaguée) vs **calc** (notre
CP ≠ celui du jeu).

**🔴 Scoring de gemmes CP-aware (la vraie cause du CP < équipé)** — le debug l'a prouvé : `curCp = 315 492` (= le
jeu, notre calc est juste) mais `topCp = 292 530` avec **toutes** les pièces actuelles dans le pool. Cause : en
SOLVE CP sans priorité, `scoreGemPool` rankait les gemmes par **`value / norm` brut** (magnitude), pas par leur
apport CP → l'allocateur préférait des gemmes **dmg-reduce / flat** (gros chiffres, ~0 CP) aux gemmes **atk/crit/pen**
qui font le CP, et **baissait l'ATK** du build (9819 → 8919) donc le CP réel. Fix : `cpStatWeights` calcule un poids
CP par stat (= ΔCP d'un bump ROLL_NORM de la stat, évalué **au build courant** — une stat déjà à son cap CP, ex.
CRC ~100 %, retombe à ~0) et sert de priorité aux gemmes en mode CP. Priorité utilisateur explicite toujours
prioritaire ; SOLVE Score sans priorité inchangé (fallback gems socketés). `cpStatWeights` exporté + 2 tests
(offensif ≫ dmg-reduce, poids ≥ 0). Suite : core 22 + renderer 188 = 210.

**Défaut Top% 100 → 30** (`INITIAL_FILTERS`) — le slider garde son sens (100 = garde tout = exhaustif), mais le
défaut élague à 30 %/slot. Warning du panneau Priority corrigé (le Top% mord en SOLVE CP même sans priorité).

**Garde-fou cartésien** (`BuilderScreen`) — estime `∏ poolSizes` (post-prune ; les `poolSizes` arrivent dès le
départ du solve, avant la recherche réelle) et affiche un bandeau ⚠ au-dessus de `CARTESIAN_WARN` (50 M) qui
propose de baisser Top% / poser une priorité / exiger un set. Non-bloquant.

### Session 2026-06-26 — Timer de solve dans le footer Builder

**Durée du dernier solve affichée** — l'orchestrator mesurait déjà le wall-clock (`startedAt` →
flush) mais ne le loggait que sous `gs.debug.solver`. Il le remonte maintenant à l'UI : `onResult`
gagne un `durationMs`, `BuilderScreen` le stocke (`lastSolveMs`, remis à null au lancement d'un solve),
et le `FilterFooter` affiche **⏱ N ms / N.NN s** une fois le run fini (caché pendant `solving…`). But :
donner une mesure exacte de la vitesse du solver (au lieu de chronométrer à la louche) pour décider si
le SOLVE CP demande encore du travail. Aucun changement de la logique de calcul.

### Session 2026-06-26 — Snapshot data versioning (stamp + expo)

**Stamp de version des données dérivées** — `data/build.mjs` accumule un hash de contenu (`sha256` sur
nom+corps de chaque fichier dérivé, ordre fixe) et écrit `data/derived/version.json` `{ hash, builtAt }`.
Le `hash` est **stable tant que la donnée est inchangée** (un re-build no-op ne le bouge pas) → base d'une
future invalidation de cache ; `builtAt` est informatif. Renderer : `loadDataVersion()` (`data.ts`) +
ligne read-only « Game data version » dans **Settings → Data** (`SettingsModal`). **Invalidation des
caches localStorage différée** (compare le hash au boot + élague les SavedBuild aux `pieceUids` disparus —
touche la couche storage Builder-adjacente, cf. « Snapshot data versioning » dans Reste à faire).

### Session 2026-06-26 — Equip/Unequip : méthodes core + plomberie

**`equipItem` / `unequipItem`** — module pur `packages/core/src/equip.ts` qui réécrit un
`RawUserItem` capturé (champ `CharUID`, `"0"` = libre) : equip pose l'owner + **déplace** la pièce
qui occupait le même slot du perso (un slot = une pièce) ; unequip remet à `"0"`. Immuables (jamais
de mutation de l'entrée), no-op clone sur item inconnu / non-gear / déjà dans l'état voulu. +11 tests
`equip.test.ts`.

**Plomberie de persistance** — endpoint writer `POST /api/captured/user-item` (`server.ts` prod +
miroir dev `vite.config.ts`) qui valide `{ ItemList[] }` et `writeFileSync` `out/user_item.json`
(refus 409 si pipeline armé, mirror du wipe). Le **transform tourne côté renderer** (déjà core + game
data chargée) → serveur writer bête, **pas de couplage desktop→core**. Client `apps/renderer/src/equip.ts`
(`equipPiece`/`unequipPiece`) : fetch raw → core transform → POST. **Reste** : le déclencheur UI
(Builder/Builds) + vérif round-trip live (cf. « Equip / Unequip » dans Reste à faire, étape 3).

### Session 2026-06-26 — Builds advice (lot prioritaire) + dedup reforge budget

**`computeAdvice` extrait + enrichi** — sorti de `BuildsScreen` vers le module pur `lib/buildAdvice.ts`
(testable standalone, mirror `subValue`/`dmgValue`), +11 tests `buildAdvice.test.ts`. Règles ajoutées :
caps gaspillés (`crc`/`pen` > 100), gem slots vides sur Talisman/EE (+ tip « reach +5 »), upgrade agrégé
(reforges non utilisés + 6★ non ascensionné). Le budget de reforge n'est plus dupliqué : `maxReforgesOf`
**exporté depuis le solver** `engine.ts` (extrait de `simulateReforges`, comportement inchangé) et importé
par l'advice. `ComposedEntry` satisfait structurellement `AdviceInput`.

### Session 2026-06-26 — view-state session-scoped + optims Inventory

**Reset des tris/filtres au lancement** — `useSessionState` (sessionStorage) ajouté à
`hooks/usePersistedState.ts`. Inventory (tab/sort/dir/filters) + Builds (roster filters) session-scoped :
stables au switch d'onglet, réinitialisés au lancement. `gs.builds.notes` reste durable.
**Optims Inventory** — `contentVisibility:auto` retiré (résidu pré-virtualisation) + 7 `useMemo`
d'availability fusionnés en une passe sur `scopedForStats`.

### Session 2026-06-26 — 🔴 exclusion de pièce par set (pré-filtrage du pool)

**Pré-filtrage du pool armor par set requis + setting « Allow broken sets »** — quand les sets contraignent
**entièrement** l'armor (ex. `2pc A + 2pc B` ou `4pc A` → 0 slot libre), les pièces hors-set étaient
quand même énumérées. Désormais `armorSetWhitelist` (`setPlans.ts`, pur) calcule la whitelist de sets
admissibles et `precomputeContext` élague les pools helmet/armor/gloves/boots avant le cartésien
(énorme réduction sur les recherches sets-contraintes). Un set requis seul (`2pc A`, slots libres)
n'élague rien par défaut — il faut de quoi compléter. Nouveau toggle **Options → « Allow broken sets »**
(`SolverOptions.allowBrokenSets`, défaut **true** = comportement legacy) : à **false**, chaque pièce
d'armor doit appartenir à un set complété (2pc/4pc, pas de singleton ni de pièce set-less), ce qui (a)
restreint la whitelist aux sets *formables* (présents dans ≥2 slots armor) + requis, et (b) ajoute un
check leaf `allSetsComplete(setCount)` à la profondeur boots. Les slots verrouillés par **Keep current**
sont exemptés de l'élagage. Rétro-compat presets (`allowBrokenSets ?? true`) + payloads worker. +13 tests
`setPlans.test.ts` (`planSlots`, `armorSetWhitelist` 8 cas, `allSetsComplete` 4 cas).

### Session 2026-06-26 — onglet Home + panneau d'inspection partagé

**Home — nouvel onglet landing (update center + dashboard)** (ports « Home Directions » de Claude Design,
direction A) — onglet par défaut (`gs.tab` → `"Home"`). **(1) Update center** : carte inline pilotée par
état (uptodate / checking / downloading % / downloaded→Install / offline→Retry) qui **remplace les 2
dialogs natifs** ; auto-download dans le main process, le renderer poll `/api/update/status` et n'expose
que l'action restante (« Install new version »). Nouveaux : `apps/desktop/src/updater.ts` (state machine
electron-updater, `autoDownload=true`, `autoInstallOnAppQuit=false`), routes `/api/update/{status,check,install}`
(`server.ts`), miroir statique dev (`vite.config.ts`, ne peut pas importer electron-updater), `lib/update.ts`.
**(2) Dashboard** dérivé de l'inventaire/game déjà chargés (aucun fetch sauf le poll) : Account snapshot
(2×2, héros×★ à côté de Heroes owned) · Library · System health · Gear quality distribution (hero,
couleurs `QUALITY_COLOR` partagées avec le filtre Inventory, tooltip par tier) · breakdowns Roster
(icônes élément/classe réelles) + Gear (slots / top armor sets via `armorSetIcon` / tuiles
Ascended·+15·Locked). Empty state = CTA capture seule (la carte update reste). `App.tsx` : handler
`syncGameData`, props passées à `<HomeScreen>`.

**Panneau d'inspection partagé `GearDetailBody`** (`fc927ec`→`4f9d5b5`) — extraction du panneau gauche de
l'Inventory dans `design/GearDetail.tsx` (exporte `GearDetailBody`, `QUALITY_TONE`, `computeQuality`), pour
que d'autres surfaces rendent un détail **identique** sans dupliquer. `InventoryScreen` consomme l'export
(helpers locaux supprimés) ; la tab **Builds** inspecte les pièces équipées au survol (`RichTooltip` +
`GearDetailBody`). Au passage : **fix doublon de gems** (EE/talisman affichaient subs ET gems → désormais
`gemSlots ? GemPanel : subs`, mutuellement exclusif) + ajout du **passif Singularity** et du **passif
d'item**. `GearTooltip.tsx` (intermédiaire) supprimé.

**`RichTooltip placement="right"`** (`a1355d4`) — popover à droite du curseur (flip à gauche + clamp
vertical en 2 passes rAF) pour les listes denses où un tooltip au-dessus/dessous masque les voisins.

**Builder monté en permanence entre onglets** (`0d0ccde`) — plus de démontage à chaque changement
d'onglet (caché en `display:none`) : résultats / filtres / héros sélectionné conservés et un solve
continue en fond. `initialHeroUid` consommé sur changement de prop (plus seulement au mount).

**Lisibilité globale** (`87c2b94`) — sweep app-wide : plus de texte gris sombre illisible sur le fond
très foncé (bump des tons `muted`/`zinc` vers des valeurs lisibles).

### Session 2026-06-26 — solver tuning, reforge/gems, settings, assets sync

**Settings — refonte left-rail à onglets + section Solver** (`85b8a86`) — onglets Setup · Solver · Data ·
Backup · Debug avec footer contextuel (Re-check sur Setup seulement). Section **Solver** : worker count
Auto/Manual (dispose+rebuild du pool au changement), result count (topN), per-worker depth (topK, derrière
« Show advanced » + warning recall), heatmap on/off. Réglages persistés App `usePersistedState`,
`resolveWorkerCount(override)` + footer réactif, topN/topK dans `startSolve`, heatmap gate `ResultsTable`
(`EMPTY_RANGES`). Brief design : `docs/design/settings-redesign-brief.md`.

**Solve sous-utilise le CPU → pool adaptatif + send-once** (`f532d42`, `2022df4`, `c8e93c4`) — plafond fixe
8 → `hardwareConcurrency − 1` (1 cœur pour l'UI, override `gs.solver.workerCount`, plafond dur 64) ;
`game` + inventaire envoyés à chaque worker **une fois** (`init`, cachés worker-side) au lieu d'à chaque
solve ; compteur « ⚙ N workers » dans le footer Builder.

**Reforge 3 modes + gems cap-reaching** (`20ab51e`) — `reforgeMode` disable / classic (+10, 6 ticks) /
ascended (+15, 9 ticks) remplace le bool `useReforged` ; projection complète = main re-scalé
(`projectMainToCeiling`, validé in-game) + substats (`simulateReforges` budget), centralisé dans
`projectPieceForReforge`. Gems étagées : cap CHC à 100 % d'abord (gems crit) puis priorité
(`allocateGemsReachingCap` / `gemDeltaEquals`).

**Images + game-data sourcés du repo `Sevih/outerpediaV2` (sync au lancement)** — déclencheur : 404 sur
`CT_Slot_Lock.png` → `/img/*` ne venait pas du projet (checkout local en dev, 302 outerpedia.com en prod,
bundle d'images cassé). Nouveau modèle : handler `/img/*` partagé (`img-cache.ts`)
checkout→cache disque→CDN jsDelivr/raw→fallback webp→302 ; `data-sync.ts` dual-mode (checkout mtime-gated /
download CDN SHA-gated via `api.github.com/commits/main`) ; `build.mjs` dirs via env ; `main.ts` seed
derived + pin SHA + préfetch fond ui/equipment ; coords centralisées `repo-source.ts` ; cache
`.cache/outerpedia` (dev) / `<userData>/outerpedia-cache` (prod). Refs `.png` → `.webp`. extraResources :
images cassées retirées, `build.mjs`/`calc-stats.mjs` shippés. → l'app suit les patchs **sans nouveau
build**, dépendance internet/site minimisée (1 fetch par asset à vie).

**Builder — table & filtres** — colonne Set par build (icône + tier 2/4) (`500fb26`) · colonnes arme +
accessoire (effet icône + nom) toggleables (`a08f9b6`) · menu « Columns » show/hide (stats/ratings/score/upg,
persistant, colonne filtrée forcée visible) (`c8808d4`) · tooltips d'en-tête (nom complet + def TextSystem)
(`5fa5037`) · abréviations stats alignées sur outerpedia + en-têtes en icônes (CDR→CDMG RED%) · bouton
« Filter » (re-filtre client-side sans re-solve) (`44170ae`) · filtre « Min quality » (seuils partagés
`lib/quality.ts`) (`d06f06f`).

**Builder — polish direction-B** — toggles Reforged/Maxed dé-dupliqués (`a4108db`) · popovers + header de
table opaques (`bg-elev-1`) (`a4108db`) · main-stat EE masquée dans la gear band (`a4108db`). Layout
direction B (toolbar + popovers) : brief `docs/design/builder-redesign-brief.md` ; logique
(reducer/solve/persistance) préservée.

### Session 2026-06-25 — gros chantiers (détail dans git)

**🔴 Stat de dégâts** (`fcfce9c`, `67996e4`) — `dmg/dmgs/mcd` scalent sur la vraie stat du héros
(main `dmgStat` def/hp + secondaires `dmgSec` `[{stat,ratio}]`), source = `damage-calc/buffs/{id}.json`
d'outerpedia ; Caren=DEF, D.Stella=ATK+HP×0.03.

**🔴 Overcap crit** (`5521258`) — alloc gemmes **par combo** consciente du cap : `allocateGemsCapped`
stop crit à 100 % CHC (overshoot ≤102), hot-loop fast/slow-path (slow uniquement si `fs.crc > 102`).

**🔴 Détection items / effets** (`216ebf5`, `2ed0d3c`, `d35031f`) — filtre d'effets sur `setId`
(identité unique, Recklessness × 5 distincts) ; `effectIcon` sourcé de `ItemSpecialOptionTemplet.IconName`
(complet, 645/645) ; placeholder à initiales si pas d'icône.

**SetPlan — sets OR-de-AND** (`e4ce42a`, `cb49a48`) — contrat `setPlans: SetPlan[]` + `excludedSets`,
moteur `setsFeasible`/`planFeasible`, **UI éditeur OR** (modes Require/Exclude, onglets de plans, résumé
« Match »), helpers purs + 13 tests. → on peut saisir « 4pc A OU (2pc A + 2pc B) ».

**Get Preset — import recos outerpedia** (`5e03232`, `cfdad7e`) — proxy `/api/reco/:id` (dev+prod),
`fetchReco`, traducteur pur `reco→RecoFilterPatch` (mains/effets/sets/priorité, 10 tests), action
`mergePreset` (overlay), bouton + `RecoBuildPicker`.

**Sync data au lancement + bouton** (`c1bdc94`) — `data-sync.ts` (port Node de `sync.ps1`), auto au
démarrage desktop (gardé par fraîcheur) + bouton « Sync game data » dans Settings.

**JSON backup** (`9040725`) — export/import des builds+presets en JSON (Settings), module pur
`transfer.ts` + 8 tests.

**Logger gaté** (`b2c0dd5`, `ccaba4d`) — `gs.debug.*` renderer (solver fan-out) + `GS_DEBUG` desktop
(lifecycle serveur/capture, `dwarn` toujours-on), toggle Settings.

**Builder polish** — colonnes tail-stats révélées quand filtrées (`c77ed1f`) · heatmap valeur affichée
+ gradient interpolé (`8be2c70`, `7216d77`) · a11y combobox (`3d27f1d`) · Top% no-op hint + slider de
hauteur de table (`299a400`) · empty state Builds (`f4543da`) · error boundary global (`6901f69`) ·
footgun filtre warn-once (`2bfb42a`).

### Session 2026-06-25 — antérieur (détail dans git)

**🔴 Correctness solver/UI** — recall filtre CP/upg in-loop (`a6aa67b`) · échecs silencieux +
`restoreBuild`/`solveError` (`2e6def2`) · gem allocation affichée (`20d3ce9`) · bandeau stats reforgées
(`8b1df0e`). **Trous Builds** — Optimize→ câblé (`6f0617b`) · roster « N equipped · M total » (`b832c7b`)
· `computeAdvice` data-driven (`7700456`). **Inventory** — recherche restaurée (`51a489e`).
**Perf solver** — workers idle cappés (`35bf809`) · table virtualisée (`197fc61`) · hoist
`computeSetBonuses` (`92e84ca`). **Desktop robustesse + sécu** — orphelin mitmdump, I/O, liveness
(`c0f039c`) · gardes Host/Origin, redirect `/img/*`, cap body (`9f8fefe`). **Perf Builds** (`87306fe`).
**Polish** — `useClickOutside` (`5f6bb79`) · modal Esc+autofocus (`4f0649a`) · Builds responsive
(`611c49f`) · footer (`8203c25`) · doc-comments (`a46ba66`). **Data** — split BuffID EE virgule, +50% CHD
d'Eris récupéré (`a6dfb16`). **Docs** — passe de cohérence (data-schema, reference, STATUS, solver,
roadmap, architecture, capture README).

### Antérieur (rappel — détail dans roadmap.md)

Solver M6.5 : cancel mid-solve · panneau Library (Save/Remove) · Exclude-equipped multi-select · colonne
Upg · simulation de reforge · tri de colonnes. — Persistence M7 : Save Build / Filter presets per hero. —
Tests : stat-lock · gem override · top-K heap. — Hygiène : stubs morts `solver.ts`/`score.ts` supprimés.
