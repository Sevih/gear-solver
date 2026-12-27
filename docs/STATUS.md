# STATUS — où on en est / comment reprendre

Dernière mise à jour : 2026-12-27. Le point d'entrée pour reprendre le projet à froid : ce qu'il fait, où ça vit, les
pièges. Rien de daté ici : ce qui est livré est dans [changelog.md](changelog.md), ce qui reste dans [todo.md](todo.md).

## But du projet

Optimiseur d'équipement pour **OUTERPLANE** (façon Fribbels) : lire l'équipement et les héros du compte, puis chercher
les meilleurs builds par héros ou pour une équipe. App de bureau (Windows, Linux), données importées toutes seules.

## Les morceaux

1. **Capture** (`tools/capture-steam/`) : un plugin BepInEx dans le client Steam (Unity Mono) écrit les réponses du jeu
   dans le dossier de capture. L'app l'installe (Settings › Setup) et suit ensuite les gestes faits en jeu. Lecture
   seule. Voir [son README](../tools/capture-steam/README.md).
2. **Données du jeu** (`data/derived/`) : tables émises par outerpedia (`datagen/generators/solver.ts`), rafraîchies par
   `npm run data:sync` et chaque jour par la CI. L'app installée suit outerpedia au lancement, sans nouvelle version.
3. **Moteur de stats** (`packages/core/`) : lecture de l'inventaire, fiche d'un héros, édition locale. Ni DOM ni Node.
4. **Interface et recherche** (`apps/renderer/`) : onglets Heroes, Gear (Overview, Pieces, Scrap), Optimizer, Presets,
   Teams (et le plan World Boss), Worklist, Settings. La recherche tourne dans des Web Workers (`src/lib/solver/`).
   Elle est décrite dans [solver.md](solver.md).
5. **Bureau** (`apps/desktop/`) : Electron, serveur local, capture, synchronisation, sauvegardes, mises à jour.

## Comment lancer

```powershell
npm install                    # première fois
npm run capture-steam:build    # une fois, avec le SDK .NET et le jeu installé
npm run dev                    # puis Settings > Setup > Install plugin, et entrer dans le jeu

npm run typecheck; npm run lint; npm test
npm run data:sync              # rafraîchit data/derived depuis outerpedia
```

## À retenir

- **Le jeu n'est jamais modifié** : « Apply to snapshot » et la Worklist réécrivent la copie locale, jeu fermé.
- **Le plugin installé est verrouillé** tant que le jeu tourne : fermer le jeu pour le mettre à jour.
- **Données du compte** (`.cache/capture-out/` en dev, `<userData>/capture-out/` installé) : jamais commitées.
- **`data/derived` est généré** : ne pas l'éditer à la main.
- **Une fiche de héros se compose à un seul endroit** : `apps/renderer/src/lib/composeHero.ts`.
- **Commentaires TS** : pas de `*/` littéral dans un bloc `/** */`.

## Docs liées

- [README.md](../README.md) — vue d'ensemble et commandes
- [architecture.md](architecture.md) — découpage des couches
- [data-schema.md](data-schema.md) — données capturées et correspondances
- [reference.md](reference.md) — traitements, calculs et sources, en dense
- [solver.md](solver.md) — l'Optimizer : étapes, panneaux, optimisations, limites
- [todo.md](todo.md) · [changelog.md](changelog.md) · [roadmap.md](roadmap.md)
