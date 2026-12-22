# STATUS — où on en est / comment reprendre

Dernière mise à jour : 2026-10-16. Ce fichier est le point d'entrée pour reprendre le
projet à froid. Les détails sont dans les autres docs (liens en bas).

## But du projet

Optimiseur de gear pour **OUTERPLANE** (façon Fribbels) : capturer le gear + persos de ton
compte, puis calculer les meilleures combinaisons par héros. Web app, données auto-importées.

## Ce qui est FAIT et fonctionne

1. **Capture des données du jeu** (`tools/capture-steam/`) — plugin BepInEx dans le client Steam.
   - Le jeu parle à `glb-game.outerplane.vagames.co.kr:38001` (compte/inventaire) et
     `glb-login…:38002` via le client Unity **BestHTTP/2** ; réponses = `{"msg":"<hex>"}` → hex →
     **XOR clé répétée `ASLDKGFJASPODIFJSOWEI`** → JSON.
   - Le client Steam (Unity **Mono**) est hooké par un plugin BepInEx — postfix sur
     `CWebManager.Log2InternalWeb` (JSON déjà déchiffré + path), fallback `DecryptMsg` par forme —
     qui écrit `user_item.json`, `user_character.json`, … dans le dossier de capture. Ni root ni
     proxy : l'app installe le plugin (`steam-capture.ts`, `/api/steam/install`) et auto-importe en
     polling. **Validé en jeu le 2026-09-05** (hook primaire actif, 9 endpoints, auto-import au lobby).
   - Seule source de capture depuis le 2026-10-16 (l'ancienne voie Android par proxy est retirée —
     cf. changelog) ; l'import manuel de fichiers reste.

2. **Données statiques du jeu** (`data/`)
   - La distillation vit **côté outerpedia** (`datagen/generators/solver.ts`, port de l'ancien
     `build.mjs`/`calc-stats.mjs`) : elle émet 21 artefacts committés à `data/generated/solver/`.
   - `data/derived/` : miroir committé de ces artefacts (tables compactes `options`, `equipment`,
     `sets`, `characters`, `sub-ticks`, … que le moteur consomme), rafraîchi via `npm run data:sync`
     depuis le checkout outerpedia, et chaque jour par `.github/workflows/data-sync.yml` (poussé
     directement sur `main`, sans PR, après typecheck et tests quand les tables ont changé ;
     l'app packagée n'attend pas ce commit, elle suit outerpedia à l'exécution en mode REPO).
     `version.json` `{ hash, builtAt }` — `hash` = hash de contenu
     **stable** (affiché dans Settings → Data).
   - **Sync au lancement depuis le repo public `Sevih/outerpedia`** (`apps/desktop/src/data-sync.ts`,
     dual-mode checkout/repo, gated sur le SHA) : les tables suivent les patchs **sans nouveau
     build** de l'app. Images servies depuis le bucket R2 `img.outerpedia.com` — handler `/img/*`
     partagé (`img-cache.ts`) cascade sprites bundlés→checkout→cache disque→R2.

3. **Moteur** (`packages/core/`, `@gear-solver/core`)
   - Parse l'inventaire capturé en modèle propre avec **vraies valeurs de stats résolues**.
   - Mappings validés par tests : `ItemID`→équipement (slot/set/rareté/nom),
     `OptionID`→stat, `CharID`→perso. Échelle stats validée vs jeu (% stockés ×10).
   - Tests verts : `npm test`.

4. **Renderer** (`apps/renderer/`, Vite + React, embarqué dans Electron)
   - **Auto-import** : au démarrage, charge `data/derived` + le dossier de capture (servis en
     direct par un middleware Vite) et affiche l'inventaire parsé. Fallback fichier manuel.
   - **Onglet Home** (par défaut) : dashboard — snapshot du compte (2×2), répartition qualité
     par tier (couleurs partagées avec l'Inventory), répartition étoiles, Library, et
     **update center inline** (check/apply des updates repo, sans popups natifs). Les chiffres du
     dashboard (tiers qualité, par slot, top sets) sont **cliquables** → ouvrent l'Inventory
     pré-filtré sur ce facet (`InventoryDrill`, consommé une fois).
   - **Onglet Inventory** : table + filtres + détail pièce (mains, subs, ticks, reforge,
     breakthrough, singularity), score par pièce, indicateur de qualité. Tris/filtres/onglet
     **session-scoped** (`useSessionState`/sessionStorage) → stables au switch d'onglet, remis
     au défaut au lancement. **Exclusion globale** d'une pièce du solver : clic-droit sur une tile
     (ou bouton dans le détail) → liste durable `gs.solver.excludedPieces`, sautée par tous les solves.
   - **Onglet Builds** : carte par héros avec stats composées (`composeBuild` mirror
     in-game CalcFinalStat), comparaison vs locks régression (`data/stat-locks.json`). **Advices**
     auto par carte (`lib/buildAdvice.ts`, pur + testé) : missing/sets (3/4 : pièce libre du set
     en inventaire signalée), caps gaspillés (crc/pen >100), slots de gem vides (Talisman/EE),
     reforges non utilisés + 6★ non ascensionné, pièces de qualité `poor`, stat principale en % hors des dégâts. Filtres
     roster session-scoped.
   - **Onglet Builder** : optimiseur de gear Fribbels-style. Voir [docs/solver.md](solver.md)
     pour le détail. Worker pool en renderer, partition embarrassingly parallel, gem
     sub-solver, modes SOLVE (par Score pondéré) et SOLVE CP (par Combat Power).
     **Câblé end-to-end** : cancel mid-solve (`MessageChannel` yield), colonne Upg
     (calculée, triable, filtrable), Exclude-equipped multi-select, simulation de reforge,
     allocation de gemmes recommandée, Save/Remove build + Filter presets par héros
     (localStorage) + **mémoire auto des filtres par héros** (localStorage depuis U4 : écrite à
     chaque changement, restaurée au retour et au relancement), bouton Optimize → depuis l'onglet Builds. **Reste monté entre onglets**
     (`display:none`) → résultats / filtres / héros conservés + solve qui tourne en fond.
     Deux encadrés d'aide par héros : *Sub tick value* (rentabilité flat vs % d'un tick de sub,
     `lib/subValue.ts`) et *Damage / +1%* (gain de dégâts pour +1% des stats de scaling /
     CHD / DMG inc, calculé à 100% crit, SPD/EFF/CHC en secondaires, no-crit détecté,
     `lib/dmgValue.ts`). Table de résultats : colonnes Set / arme / accessoire, menu
     show/hide colonnes, bouton Filter (re-filtre client-side), filtre Min quality, hauteur
     plafonnée (15 lignes). **Reforge 4 modes** (Off / +10R6 / +10R9 / +15R9 — enhancement +
     nb de reforges ; +10R9 = +10 ascended pour les 3 reforges, sans passif +15) + gems cap-reaching.
     **Gear cards résultat** = la carte de pièce de l'Inventaire (`GearCard.tsx`, `effects="none"`,
     substats `LV n (Base+Actuelle+Extrapolé)`, étoiles
     violettes à +9 reforges) + **carte « Effects »** sous le panneau stats (passif arme/acc +
     sets actifs, desc au survol via `HoverCard`).
     **Pré-filtrage du pool armor par set** : un set qui contraint tout l'armor (2pc+2pc / 4pc)
     élague les pièces hors-set avant le cartésien ; toggle Options « Allow broken sets » (off →
     chaque pièce armor doit compléter un set, leaf reject des singletons).
   - **Onglet Worklist** : file inter-héros de changements de gear. Le Builder (« + Worklist »)
     y pousse le diff par slot du build sélectionné ; chaque changement = ligne cochable **avec image +
     stats + localisation actuelle** (perso qui porte l'item ou Inventory, résolu live par `toUid`) +
     **Apply locally** / **Apply all** (`equipPieces` / `equipAssignments` réécrivent le snapshot, jamais le
     jeu). États applied / stale / conflict / gone dérivés live de l'inventaire ; **auto-prune à chaque
     recapture** (`reconcileWorklist`) (`screens/WorklistScreen.tsx`, `lib/storage/worklist.ts`).
   - **Onglet Settings** : modal left-rail à onglets (Setup · Solver · Data · Backup · Debug). **Setup =
     wizard d'onboarding guidé** (auto-ouvert au 1er lancement) : stepper linéaire qui focalise le blocage
     courant (jeu trouvé dans Steam · plugin installé · plugin chargé dans le jeu), boutons Install
     plugin / Launch game, retrait du plugin ; étape finale = vraies next-steps de capture. Section Solver (worker count Auto/Manual, result/per-worker
     count, heatmap), backup JSON import/export, sync « game data » manuelle, **version des données dérivées**
     affichée (hash + date, lue depuis `data/derived/version.json`).
   - **Édition d'équipement (méthodes)** : `equipItem`/`unequipItem` (`packages/core/src/equip.ts`,
     réécrivent le `CharUID` du JSON capturé, déplacement de slot, immuables, +tests) + endpoint
     writer `POST /api/captured/user-item` (`server.ts` + miroir Vite) + client `src/equip.ts`.
     **UI déclencheur livrée** : bouton **« Equip build »** côté Builder (popup de confirmation →
     `equipPieces` réécrit le snapshot → re-import) + **Apply locally / Apply all** de l'onglet
     Worklist.
   - **Perf solver** : pool dimensionné à la machine (`hardwareConcurrency − 1`), `game` +
     inventaire envoyés aux workers **une fois** (init), compteur « ⚙ N workers » dans le footer.

5. **Desktop Electron** (`apps/desktop/`) — `main.ts` + serveur local (`server.ts`) +
   capture Steam (`steam-capture.ts` : détection du jeu, install BepInEx + plugin, statut/heartbeat). Le
   **packaging** prod est **livré** : installeur (electron-builder), données embarquées
   (`extraResources`), mise à jour automatique (`setupAutoUpdate`) et releases (1.9.0 du 16/10,
   1.10.0 du 17/10). La sync repo en prod packagé est vérifiée sous Linux (banc G126 du 14/11) ; reste le
   même banc sur l'installeur Windows (`docs/todo.md`).

## Comment lancer

```powershell
# 1. Capture : npm run capture-steam:build (une fois, .NET SDK), lancer l'app,
#    Settings → Setup → Install plugin, puis jouer jusqu'au lobby — l'import est automatique.

# 2. Lancer l'app (auto-importe la dernière capture)
npm install        # première fois
npm run dev        # http://localhost:5173

# Autres
npm test                 # tests du moteur
npm run data:sync        # rafraîchit data/derived depuis le checkout outerpedia (solver artifacts)
```

## À RETENIR (gotchas)

- **Clé XOR** : `ASLDKGFJASPODIFJSOWEI` (même pour tous les endpoints, Android et Steam).
- **Plugin Steam** : `tools/capture-steam/dist/` = sortie `dotnet build` (gitignoré, compile contre les
  DLL du jeu installé + BepInEx présent dans le jeu). Le DLL installé est verrouillé tant que le jeu
  l'a chargé → fermer le jeu pour le mettre à jour (l'install le refuse via le heartbeat).
- **Données perso** (dossier de capture : `.cache/capture-out/` en dev, `<userData>/capture-out/`
  packagé) : **gitignore**, jamais commitées.
- **`data/derived` est généré** : ne pas l'éditer à la main — la distillation vit dans
  outerpedia (`datagen/generators/solver.ts`), modifier là-bas puis `npm run data:sync`.
- **Commentaires TS** : éviter `*/` littéral dans un bloc `/** */` (ça ferme le commentaire).

## Ce qui RESTE (voir docs/roadmap.md + docs/todo.md pour le détail)

> Le polish solver, la persistance (Save build / Filter presets) et le wrapper Electron
> de base sont **livrés** (voir « Ce qui est FAIT »). Reste :

- **Perf hot-path solver** : l'accumulateur de buckets incrémental, le hoist des set bonuses,
  la virtualisation de la table et les optims SOLVE CP (évaluateur CP préparé + ratings différés)
  sont **livrés**. Reste **structurel** : réduire le **nombre** de combos atteignant le compose/CP
  (pré-filtre de pool plus agressif, borne CP par upper-bound) — demande un profilage sur vrai compte.
- **Packaging desktop (M8)** : **livré** (installeur, données embarquées, mise à jour
  automatique, releases 1.9.0 et 1.10.0). **La sync repo en prod packagé est vérifiée sous Linux**
  (banc G126 du 14/11, build `--dir`) : 1er lancement en ligne sur la graine (hash égal à outerpedia
  main, rien à télécharger, 2,6 s), 2e lancement 0,55 s sans écriture, images R2 une fois puis
  cache, patch simulé (`OUTERPEDIA_REF`) 22 tables en 4,8 s et retour, offline à cache froid sans
  plantage. **Reste le même banc sur l'installeur Windows** (item « Vérif sync repo en prod
  packagé » de `docs/todo.md`).
- **Édition d'équipement** : les méthodes core (`equipItem`/`unequipItem`), l'endpoint writer
  `POST /api/captured/user-item`, le client renderer **et l'UI déclencheur** (bouton « Equip
  build » du Builder + Apply locally / Apply all du Worklist) sont **livrés** — édition du JSON
  capturé local uniquement, on n'écrit jamais vers le jeu (API inexistante). Reste (optionnel) :
  un unequip par slot côté Builds.
- **Invalidation de cache au patch** : le stamp `version.json` (`{ hash, builtAt }`) est **livré**
  (affiché Settings → Data) ; reste à **comparer le hash** au lancement pour élaguer les caches
  localStorage (SavedBuild aux `pieceUids` disparus).
- **Robustesse/sécu desktop** : cleanup process orphelins, garde Host étendue aux GET `/captured/*` et `/api/*` (cf. todo, section « sécurité / robustesse desktop »).

## Carte du repo

```
apps/renderer/    UI React + Vite (renderer process Electron) ; le SOLVER vit ici
                  (src/lib/solver/: engine.ts, orchestrator.ts, gems.ts, cp.ts,
                  ratings.ts, setPlans.ts, worker ; composeBuild.ts une couche au-dessus)
apps/desktop/     Electron : main.ts, server.ts (serveur local), steam-capture.ts
packages/core/    moteur stats : raw.ts, types.ts, gamedata.ts, stats.ts, parse.ts,
                  compose-stats.ts, equip.ts (édition locale), index.ts
tools/capture-steam/ plugin BepInEx = la capture (csproj + src/Plugin.cs → dist/GearSolverCapture.dll)
data/derived/     tables distillées (kebab-case) — consommées par le moteur ;
                  émises par outerpedia (datagen solver), resync via data/sync.mjs
docs/             architecture.md, data-schema.md, reference.md, roadmap.md, solver.md,
                  todo.md, STATUS.md (ce fichier)
```

## Docs liées

- [README.md](../README.md) — vue d'ensemble + commandes
- [docs/roadmap.md](roadmap.md) — plan détaillé + garde-fous
- [docs/architecture.md](architecture.md) — découpage des couches
- [docs/data-schema.md](data-schema.md) — schéma des données capturées + mappings
- [docs/reference.md](reference.md) — **doc dense unifiée** : traitements (capture→parse→compose→solve), calculs (CalcFinalStat, CP, ratings, score, gems, reforge), sources (tables jeu, locks, RVAs, conventions stat)
- [docs/solver.md](solver.md) — solver Builder : pipeline, panneaux UI, optimisations, limites
- [docs/todo.md](todo.md) — backlog **actionnable** (tâches ouvertes uniquement)
- [docs/changelog.md](changelog.md) — **journal des livraisons** (ce qui est livré, par session)
- [tools/capture-steam/README.md](../tools/capture-steam/README.md) — plugin de capture en détail
