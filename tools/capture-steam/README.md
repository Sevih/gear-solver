# Outerplane — Steam capture plugin (BepInEx)

The gear solver's capture source, for the **Steam (PC) client** of OUTERPLANE (released
2026-08-27): a **plugin that runs inside the game** — no root, no proxy, no certificate. The
game decrypts its own server responses; the plugin copies the decoded JSON to the app's
capture folder as they arrive. Players without the Steam client can still import the same
JSON files by hand in the app.

**Status: working end-to-end** (validated in-game 2026-09-05, see "Validation" below).

## How it works

The Steam build is Unity 2022.3 **Mono** (not IL2CPP), so the game's C# is plain .NET the
Harmony library can patch at runtime. It talks to `glb-game…:38001` / `glb-login…:38002`
exactly like the Android build (same hosts, ports, endpoints, XOR key — the `Hosts` file
lives in `%LOCALAPPDATA%Low\com_vagames\OUTERPLANE\`). The networking class is `CWebManager`:

```
HTTPRequest callback (BestHTTP/2)
  └─ CheckResponse(_response)            // status / error code
  └─ Content = DecryptMsg(DataAsText)    // {"msg":"<hex>"} → XOR("ASLDKGFJASPODIFJSOWEI") → JSON
  └─ Log2InternalWeb(Content, _request.CurrentUri.LocalPath)   // EMPTY stub left by the devs
```

Harmony **postfixes**, all read-only (`src/Plugin.cs`):

| Hook | Role |
|------|------|
| `CWebManager.Log2InternalWeb(string message, string cmd, bool request)` | **Primary.** Called on every successful response with the decrypted JSON and the path (`/user/item`). Path → file name (the files the renderer reads). `request == true` (outgoing) is skipped. |
| `CWebManager.DecryptMsg(string)` (static) | **Fallback.** The stub above is tiny and Mono's JIT may inline it into its caller, in which case the patch never fires. `DecryptMsg` is too big to inline; its postfix identifies the payload by its **top-level keys** (`ItemList`+`PresetList` → `user_item`, `CharList`+`SlotList` → `user_character`, …) and stays silent once the primary hook has fired. `GiftList` alone is `user_gift` (`CWebRES_GiftInfo`); the PvP start response (`CWebRES_PVPStart`) carries the opponent's `GiftList` next to `TicketData`/`CharList`/`ItemList` and is skipped. |
| `CWebRES_ItemSell.OnApply(CWebRequestBase _req)`, `CWebRES_ItemDissolve.OnApply`, `CWebRES_ItemLock.OnApply`, `CWebRES_ItemGemMerge.OnApply` | **Sale, dissolve, lock and gem merge** (since 0.5.0; dissolve since 0.5.1, gem merge since 0.5.4). Copies the client's request (`ItemList`; `ItemList`; `ItemUID` + `IsLock`; `ItemUIDList` + `IsSingle`) and writes the journal line for the gesture, see below. A missing class, method or request field logs a warning and leaves that path out (no line at all), nothing else changes. |

Both targets are resolved **by name at runtime** (`AccessTools.TypeByName`, no reference to
`Assembly-CSharp.dll`), so a game update that renames them logs an error instead of crashing
the plugin. Every hook body is wrapped in try/catch: a plugin bug can never bubble into the
game's network callback.

Gear moved **in-game** never re-sends `/user/item` (only the lobby does), but each move comes back
through the same primary hook as `/item/equip` (one piece: `CharUID`, `ToEquipUID`, `ToInvenUID`,
`UnEquipCharUID`) or `/item/equipAll` (`CharUID`, `ToEquipList`, `ToInvenList`, `UnEquipList`).
A team restored from Lineup Record (Restore Team) answers `/singularity/loadDeck`,
`/worldBoss/loadDeck`, `/guild/raid/loadDeck` or `/irregular/chase/loadDeck`: one equipAll per hero,
in `ItemEquipAllList` (each entry with its own `CharUID`; a null entry or `CharUID` 0 is skipped, as
the client does); journaled since 0.5.2.
Since 0.2.0 the plugin appends those two to a journal, `equip-events.ndjson`, and the app folds it
into `user_item.json` on its 5 s status poll (`apps/desktop/src/equip-events.ts`): the inventory
follows the moves live, no lobby needed. Since 0.3.0 the journal also takes the gem and substat
changes, which carry the whole updated item (`WSItemData`, the fields of a `/user/item` entry):
`/item/gemInsert` (`Item`, the piece), `/item/gemRemove` (`Item` + `ItemGem`, the gem item put back
into the inventory), `/item/gemChangeOption` (`Item` + `ItemGem`) and `/item/subOptionChange`
(`ItemData`, reforge / Transistone); the app replaces the entry of the same uid, or adds it. The gem
stack `gemInsert` consumes isn't in its response (the client decrements it from its own request), so
it stays as is until the next lobby. Since 0.4.0 the upgrades follow too. Their responses carry
whole items (upserted as above) and "simple" entries: an uid plus the stack's new `Quantity`, which the
app writes, removing the entry at 0, as the client's `CItemInventory.UpdateItem` does:

| Path | Whole items | Simple entries (uid + new count) |
|------|-------------|----------------------------------|
| `/item/enchant` | `Item` (the enhanced piece) | `ItemList` (the fodder and materials consumed) |
| `/item/enchantReset` | `ResetItemData` (the piece back to +0) | `UseItemData` (the reset item), `GetItemList` (the materials given back) |
| `/item/breakLimit` | `Item`, `ItemList` (the items it creates) | — |
| `/item/smelting`, `/item/smeltingReset` | `Item` | `srcItem` (the source stack) |
| `/item/merge` | `getItem` (created) | `useItem` (the source stack) |
| `/item/craft` | `CraftItemList` (created) | `AdditionItem`, `MaterialItemList` |
| `/item/customCraft` | `ItemData` (created, `Quantity` forced to 1 as the client does) | — |
| `/dungeon/complete`, `/mail/getItem` | `RewardList[RT_TOTAL].ItemList` | — |
| `/dungeon/useSweepTicket` | `RewardList[RT_TOTAL].ItemList` | `ItemData` (the sweep ticket) |
| `/recruit/equip/recruit` | `RewardList[RT_TOTAL].ItemList` | `UseItemList` (the recruit items) |
| `/event/boss/reward`, `/monadGate/route/complete` | `RewardList[*].ItemList` | — |
| `/shop/buy` | `GetItem` (when its uid > 0) | `UseItem` (when its uid > 0) |
| any other response with a `RewardList` (0.7.0) | `RewardList[RT_TOTAL].ItemList`, or `RewardList.ItemList` when it is one reward | `MaterialItemList`, `UseItemList`, `UpdateItemList` |

Since 0.10.4 a response of that last kind is journaled with the fields the app reads only (`src/JournalFields.cs`), not
whole: the end of an arena fight, for one, lists other players. A field the app starts to read there has to be added to
that list, or `apps/desktop/test/journal-fields.test.ts` fails.

Since 0.5.3 a piece obtained follows too: a stage drop (`/dungeon/complete`), a sweep
(`/dungeon/useSweepTicket`), a gear recruit (`/recruit/equip/recruit`), a mail (`/mail/getItem`),
a shop purchase (`/shop/buy`), an event boss (`/event/boss/reward`) or a Monad Gate route
(`/monadGate/route/complete`). The pieces are whole items in the `ItemList` of the response's
`RewardList` entries (only the `RewardType` `RT_TOTAL` one, `0` on the wire, except for the event
boss and Monad Gate, whose every entry is applied — as the client's `CItemInventory.CreateItems`),
or `GetItem` for the shop; the ticket or item the gesture consumed is a simple entry (table above).

Since 0.5.4 a custom craft (`/item/customCraft`) follows too: `CWebRES_ItemCustomCraft` carries
the piece in `ItemData`, which the client creates with `Quantity` set to 1 (the rest of its
`OnApply` is the Custom Craft state and the gold, nothing to fold).

Since 0.5.0 a sale and a lock toggle follow too, but their responses don't name the pieces:
`CWebRES_ItemSell` only carries the new gold (`Asset_0`) and the client removes the pieces from
its own request (`CWebREQ_ItemSell.ItemList`, uids); `CWebRES_ItemLock` is empty and the client
reads `ItemUID` / `IsLock` off `CWebREQ_ItemLock`. Since 0.5.1 a dissolve too: `CWebRES_ItemDissolve`
only carries the materials received (`RewardList`, entries at `ItemUID` 0, no piece) and the client
removes the pieces from `CWebREQ_ItemDissolve.ItemList` (0.4.0 to 0.5.0 journaled the response alone,
which names no piece: those lines are skipped). Since 0.5.4 a gem merge too: the client takes the
merged gems off its own request (`CWebREQ_ItemGemMerge.ItemUIDList`: 1 per uid listed when
`IsSingle`, a stack of two listed twice; the whole stack otherwise), then creates `UseItemList` (the
used stacks' new state) and the `ItemList` of the `RT_NORMAL` entry (`1` on the wire) of
`RewardList` (the gems obtained). So for these four the line carries the request:

| Path | Request journaled | Line written by | The app |
|------|-------------------|-----------------|---------|
| journaled paths above | no | the response (`Log2InternalWeb`) | folds `res` |
| `/item/sell` | yes, `{"ItemList":["<uid>",…]}` | `CWebRES_ItemSell.OnApply` | removes each uid (presets included) |
| `/item/dissolve` | yes, `{"ItemList":["<uid>",…]}` | `CWebRES_ItemDissolve.OnApply` | removes each uid (presets included); the materials received aren't folded |
| `/item/lock` | yes, `{"ItemUID":"<uid>","IsLock":true}` | `CWebRES_ItemLock.OnApply` | sets the entry's `IsLock` to 1 / 0 |
| `/item/gemMerge` | yes, `{"ItemUIDList":["<uid>",…],"IsSingle":true}` | `CWebRES_ItemGemMerge.OnApply` | −1 per uid listed (`IsSingle`) or removes each stack, then upserts `UseItemList` and `RewardList[RT_NORMAL].ItemList` (an entry at `Quantity` 0 removes the stack, creates nothing) |

Why not the `request == true` call of `Log2InternalWeb`: the client only makes it on its
coroutine request path (`CRequestCommand<TReq, TRes>`, with the path spelled `item/sell`), and
these gestures go through the callback one (`CNetwork.Request(req, callback)` →
`CWebManager.CRequestCommand<T>`), which never logs the request. `OnApply` runs on both paths,
on success only, right after the response went through `Log2InternalWeb`. The response of these
paths writes nothing by itself: it is kept and embedded as `res` in the next line of its path
(`{}` when none was seen). So one line per gesture, never a `res`-only line; a request the server
refused (no `OnApply`) writes nothing either.

Since 0.6.0 the journal also takes the hero gestures (`/character/levelup`, `levelExtend`,
`skillEnchant`, `transcendent`, `trustEnchant`, `pieceTransform`), the geas and Personal Gift levels
(`/gift/enchant`, with its request: the response carries no level; a geas reset `/gift/restore`), special enhance and Singularity
(`/item/enchantSpecial`, `/item/singularity/*`), the Chaos option change, prisms (`/item/prismInsert`,
`prismMerge`, `prismChangeOption` with its request's `ItemUID`), boxes opened (`/item/useBox`),
consumables sold (`/item/sell/consumable`) and presets edited in game (`/item/presetUpdate` and
`presetDelete`, request only). The app folds the items and presets into `user_item.json`
(equip-events.ts) and the heroes, hero pieces, currencies and gift levels into `user_character.json`,
`user_asset.json` and `user_gift.json` (account-events.ts). A hero obtained (the applied `RewardList` entry's `CharList`,
the shop's `GetCharacter`, and since 0.10.3 the `Character` of `/character/summon`, a hero for its pieces) is added to
`user_character.json`; with an older plugin the hero traded for its pieces comes with its first gesture, or at the next login. Interaction gifts (`/character/interactionGift`) are journaled too.

Since 0.10.2 a ranking or a team is dropped when a second one comes before the first is applied: nothing would say which
player each belongs to (`RankedFiles.Answers`). Opening the player again reads it.

Since 0.10.1 every hook takes the client's parameters by position (`__0`), never by name: `OnApply` spells its own
`_req`, `_Req`, `_reqBase` or `request` depending on the class, and Harmony refuses a hook whose name differs, in game
only. `apps/desktop/test/plugin-hooks.test.ts` checks it. Before that, `/chaosRift/wave/start` was never journaled.

Since 0.10.0 the World Boss ranking follows, and the teams the user opens in it (`src/RankedFiles.cs`). The postfix on
`CWebRES_WorldBossRankingList` reads the request's `LeagueID`: rank, score and profile hero of each player go to
`lineups_world_boss_ranking.json`, one entry per league. `/worldBoss/getUserDeck` has no `OnApply` of its own, so the
base class's is filtered on the request's type: the twelve heroes, their gear and what their account adds to their
stats go to `lineups_world_boss_ranked.json`, newest first (40 teams, 14 days, one per player and league).
No name and no id is written: a player is a code, HMAC-SHA256 of their id with `RankingKey`, a random key the plugin
puts in its own config the first time.

Since 0.9.0 the team sent into a Chaos Rift wave follows: the postfix on `CWebRES_ChaosRiftWaveStart` reads the
request (`DungeonID`, `Deck`) and appends it to `chaos_rift.ndjson` as `{"at","path","req"}`; the answer, which is the
fight itself, is dropped. Without the request or one of the two fields nothing is written.

Since 0.8.0 the preset order follows (`/item/presetOrderUpdate`, sent when the player leaves the in-game
sort mode, or creates a preset): `CWebRES_ItemPresetOrderUpdate` has no `OnApply`, so the postfix is on the
empty virtual one of `CWebResponseBase`, which the client calls on success with the request, filtered on
`CWebREQ_ItemPresetOrderUpdate`. The request carries the whole order. A World Boss run (`/worldBoss/complete`)
is journaled too: its rewards are in `GradeRewardList` and `ClearRewardList`.

Since 0.7.0 the teams of the preparation screen follow too: `/user/deckUpdate` answers nothing, its
request (`CWebREQ_UserDeckUpdate.DeckList`) carries the teams that changed, whole; the app folds them into
`user_character.json › DeckList` by `Num` (account-events.ts). The player's saved lineups get their own files
(table below), written only when the response holds their list. Other players' teams
(`/singularity/getUserDeck`, `/dungeon/clearDeckInfo`) are left out.

Since 0.10.5 those teams are read in the client too (`src/TeamFollow.cs`): the game only sends what differs from a copy taken
when the team screen opens, so a change made before opening a hero's page and coming back is played but never sent, and so is a
Singularity lineup loaded. From the login's teams on, `CPlayer.Deck` is read once a second on the main thread; a change that
holds for 3 seconds is journaled as a `/user/deckUpdate` line, without a name. No request is sent. A friend's hero is written as an
empty position, as the game does. On leaving the screen the game may send the same team again: a second line, same heroes.
The names it needs are checked when the game starts (`TeamFollow.Missing`): one gone is a warning in BepInEx's log, and the teams aren't
followed. A read that fails later turns it off until the next login.
Known limit: the World Boss team is another one, read only from `/worldBoss/info`, when its screen opens.

The Custom Gear responses (`/item/customUpdate*`) aren't journaled: out of the solver's scope. Since
0.6.0 the login's first snapshot (`/user/info`) truncates the journal, as a new `/user/item` already did
(the snapshots are the truth again). The shape fallback has no path, so it
can't journal: with only the fallback active, moves still wait for the lobby. The hooks only enqueue; disk writes happen on one background writer
thread (a 5 MB inventory would otherwise hitch a frame), in arrival order (two close
`/user/item` responses can't swap), atomically (`.tmp` + replace) so the app never reads a
half file.

## Output

| File | Source | Notes |
|------|--------|-------|
| `user_item.json`, `user_character.json`, `user_asset.json`, `user_info.json`, `user_lobby.json`, `user_etc.json`, `item_customInfo.json`, `user_archive.json`, `user_gift.json` | `/user/item`, `/user/character`, … `/archive/info`, `/gift/info` | Rewritten on every fetch (lobby load, screen open). |
| `lineups_singularity.json`, `lineups_pursuit.json`, `lineups_world_boss.json`, `lineups_guild_raid.json` | `/singularity/info`, `/irregular/chase/saveDeckInfo`, `/worldBoss/info`, `/guild/raid/saveDeckInfo` | The player's saved lineups, rewritten when their screen opens (0.7.0). |
| `lineups_world_boss_ranking.json` | `/worldBoss/rankingList` | The World Boss ranking, by league, without names or ids (0.10.0). |
| `lineups_world_boss_ranked.json` | `/worldBoss/getUserDeck` | The World Boss teams of the ranked players opened (0.10.0). |
| `chaos_rift.ndjson` | `/chaosRift/info`, `/buy/entrance`, `/start`, `/wave/finish`, `/complete`, `/depth/reward/reroll`, `/depth/reward/confirm` | The player's Chaos Rift (0.7.0): one line per answer, `{"at","path","res"}`; `/chaosRift/info` (login, daily reset) starts the file again. Since 0.9.0, `/wave/start` too: `{"at","path","req"}`, the boss and the team sent. |
| `.captured` | after `/user/item` | Sentinel the app's status endpoint reports. |
| `equip-events.ndjson` | `/item/equip`, `/item/equipAll`, `/item/gemInsert`, `/item/gemRemove`, `/item/gemChangeOption`, `/item/subOptionChange`, `/item/enchant`, `/item/enchantReset`, `/item/breakLimit`, `/item/smelting`, `/item/smeltingReset`, `/item/merge`, `/item/craft`, `/item/customCraft`, `/singularity/loadDeck`, `/worldBoss/loadDeck`, `/guild/raid/loadDeck`, `/irregular/chase/loadDeck`, `/dungeon/complete`, `/dungeon/useSweepTicket`, `/recruit/equip/recruit`, `/mail/getItem`, `/event/boss/reward`, `/monadGate/route/complete`, `/shop/buy`; `/item/sell`, `/item/dissolve`, `/item/lock`, `/item/gemMerge` | One line per response, appended: `{"seq":n,"at":"<ISO UTC>","path":"/item/equip","res":{…response as is…}}`, `seq` monotone since game start; one line per sale / dissolve / lock / gem merge, with the request before the response: `{"seq":n,"at":…,"path":"/item/sell","req":{"ItemList":[…]},"res":{…}}`. Emptied whenever `/user/item` lands. |
| `.equip-events.applied` | written by the **app** | What the app already folded (`first`/`last` seq + the snapshot mtime it left), so a restart doesn't rewrite the snapshot for nothing. |
| `.steam-plugin.json` | plugin start + every capture | Heartbeat: `{version, pid, startedAt, hooked, pathHook, captures, lastPath, lastCaptureAt, outDir}`. The app matches `pid` against the running `OUTERPLANE.exe` to show **Live**, or **Capture broken** when `hooked` is false: no hook took, the game changed (0.7.0). |
| `_unknown/<path>.json`, `seen-paths.log` | any other endpoint | `seen-paths.log` lists the paths of the answers kept, nothing else. `_unknown/` only with `KeepUnusedResponses = true` (off by default since 0.8.0: friends, mail and purchase numbers are in there; the former `KeepUnknown` is no longer read); not for the journaled paths; `/account/*` and `/server/*` are ignored. |

## Install (what the app does on "Install plugin")

`apps/desktop/src/steam-capture.ts`, driven by `POST /api/steam/install` (Settings → Setup,
or the header button):

1. Find the game: registry `HKCU\Software\Valve\Steam\SteamPath` → `steamapps/libraryfolders.vdf`
   → `appmanifest_4247320.acf` → `<lib>/steamapps/common/OUTERPLANE`.
2. If `winhttp.dll` + `BepInEx/core/BepInEx.dll` are absent, download **BepInEx 5.4.23.5
   win x64** from the official GitHub release (SHA-256 pinned in `game-client.json`) and copy
   the zip over the game folder. Needs the game closed (winhttp.dll is mapped by the process).
3. Copy `dist/GearSolverCapture.dll` to `BepInEx/plugins/GearSolverCapture/`. Allowed while the
   game runs as long as the plugin isn't loaded yet (it loads on the next launch); refused when
   the heartbeat says it's live (file locked).
4. Write `BepInEx/config/outerpedia.gearsolver.capture.cfg` with `OutDir = <the app's capture
   folder>` (`.cache/capture-out` in dev, `<userData>/capture-out` packaged).

Manual equivalent: same three files. Config keys (`[Capture]`): `Enabled` (bool), `OutDir`
(string, empty = `%APPDATA%\Outerpedia Gear Solver\capture-out`), `KeepUnusedResponses` (bool, off).

Steam's folder ACL lets the current user write there without elevation (that's how Steam
itself installs), so no UAC prompt.

**Linux (Steam + Proton).** The OS-specific steps go through `apps/desktop/src/platform.ts`:
Steam roots under `HOME` (`.local/share/Steam`, `.steam/steam`, `.steam/root`, Flatpak), the game
found in `/proc/<pid>/cmdline` (the Wine process carries `OUTERPLANE.exe`; its heartbeat `pid` is
Wine's own, so the app matches the heartbeat by the process start time instead), BepInEx unzipped
by `unzip`, and `OutDir` written as Wine reads it (`Z:\home\…`, translated back for the status).
The loader needs the Steam launch option `WINEDLLOVERRIDES="winhttp=n,b" %command%`; the app
reads it from `<steam>/userdata/<id>/config/localconfig.vdf` and Settings → Setup shows the line
to paste when it's missing (Steam must be restarted after editing it).

## Build

```powershell
npm run capture-steam:build        # = dotnet build tools/capture-steam -c Release  →  dist/GearSolverCapture.dll
```

Needs the **.NET SDK** (8+) and the game installed: references (`BepInEx.dll`, `0Harmony.dll`,
`UnityEngine*.dll`, `Newtonsoft.Json.dll`) are read from the game folder so we compile against
exactly what it loads. `GameDir` is auto-detected; override with `-p:GameDir=…`. BepInEx must
already be in the game for the build (the app installs it; or unzip the release by hand).

`npm run capture-steam:test` runs the file writes (`src/CaptureFiles.cs`: retries, atomic swap, journal emptied at login; `JournalFields.cs`, `RankedFiles.cs`: what is written; `TeamFollow.cs`: the teams the game doesn't send)
for real, against a file held open; it needs the SDK only, not the game, so the CI runs it too.

Packaging: `apps/desktop/scripts/fetch-binaries.mjs` builds the plugin and stages it under
`apps/desktop/resources/capture-steam/`, which electron-builder ships as
`<resources>/capture-steam/GearSolverCapture.dll`. BepInEx itself is **not** bundled.
`npm run release` runs it before every build (`dotnet` on Windows and Linux alike) and stops
unless `Plugin.Version` (`src/Plugin.cs`), `<Version>` in the `.csproj` and the built DLL agree —
bump both together.

## Validation

- [x] Builds (14 KB DLL), typechecks, app-side detection returns the real install (build 24947556, BepInEx 5.4.23.5 present).
- [x] Installed into the game folder through `installSteamPlugin()`.
- [x] **In-game** (2026-09-05, build 24947556): `LogOutput.log` shows both hooks applied, then
      `/user/info`, `/user/asset`, `/user/character`, `/user/item` (618 881 chars), `/user/etc`,
      `/user/lobby`, `/item/customInfo`, `/gift/info`, `/archive/info` → all nine files written.
      Heartbeat: `"pathHook": true, "captures": 9` — the **primary** hook fired, the stub was
      NOT inlined by Mono's JIT; the shape fallback stayed silent as designed.
- [x] Lobby reached → the app re-imported on its own (5 s poll on `user_item.json` mtime).
      Codex + Gift screens also imported without any click.

## Caveats

- **Game updates.** A patch that renames `CWebManager` / the two methods breaks the hooks
  (soft failure, logged, and shown by the app as **Capture broken**). The game ships the Beebyte obfuscator but leaves the network
  classes unobfuscated (`[Skip]`); if that changes, this plugin needs a rebuild against the
  new assembly — the same exposure as any BepInEx plugin for this game.
- **Read-only, still a mod.** Nothing is sent to the server and gameplay is untouched, but it
  is a third-party DLL loaded into the client.
- **Account.** The Steam client uses the same account system (link via the in-game account
  menu); whether an existing mobile account can be played on Steam is MAJOR9's policy, see
  their Steam FAQ — not something the plugin changes.
