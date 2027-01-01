# Release notes — Outerpedia Gear Solver

> **Player-facing notes**, in English. This is the source the release script
> publishes to GitHub. Keep it short and about what changed for the *user* — no
> file names, no test counts, no dev tooling. The detailed engineering journal
> lives in [changelog.md](changelog.md) (French).
>
> Write the next version's notes under **`## [Unreleased]`** as you ship; the
> release script stamps it into `## [X.Y.Z] — date` and posts it on GitHub.

---

## [Unreleased]

_Nothing yet — user-facing notes for the next release go here._

## [2.14.0] — 2027-01-01

### A clearer look
- **Every screen has been redrawn to be easier to read**: larger text, names in full instead of short codes, thin dark scrollbars, and a visible
  outline when you move with the keyboard.
- **Heroes**: under each hero you now see only what is left to raise, in green when your stock covers it, in orange when it almost does.
- **Optimizer**: the settings you change at each solve stay at the top; the others open with **More**, and **Also set: …** reminds you of what is set
  there. The result columns have real names (EHP, Damage, DPS…).
- **Presets**: one line per preset, with its hero, its pieces, its result and whether its gems are set. Click it to open the card. **Optimize** is on the
  line; when it is greyed, hover it to see why.
- **Re-optimize presets**: a sentence says first what changes, only the stats that move are shown, and **Skip** and **Apply** are always in view.
- **Gear**: each piece shows its main stats and substats without a click.
- **Teams**: the modes running now come first.
- **Settings**: Presets and Heroes are one page, **Presets & heroes**, and the loss from which a hero turns orange is set there. **Copy debug info**
  is in **Advanced**.

### Fixes
- **Damage against a boss was wrong when its DEF was changed twice**: by the boss itself or a Geas, and by Decreased Defense. The two now add up, as
  in the game, except on Tyrant Toddler, whose own DEF loss doesn't stack with Decreased Defense. When the boss loses DEF both ways (Gornolf), the
  Optimizer could also pick the wrong pieces.
- **Scrap value** now counts the gold of the Astral Prisms on your Chaos pieces.
- **On Windows, a new capture could fail to be saved** while the app was reading the previous one. It is now retried.
- **Teams** now says when the World Boss screen can't be opened: outside a season, and in its last two weeks if you didn't fight in the first ones.

## [2.13.0] — 2026-12-30

### Presets
- **Re-optimize presets: try another weapon without leaving the pass.** **Change what it requires…** opens the weapon, accessory,
  Talisman and set filters of the preset on screen, then solves it again. On Apply the preset keeps the new filters for its next
  solves; untick the box to use them this once.
- **Re-optimize presets picks the Chaos reactor and module too**, like the Optimizer. One already taken by an earlier preset, or
  marked "Never use", is left out. Apply adds them to the Worklist with the rest. The window, now wider, shows the reactor's lines
  and the module's effect before and after, each with its rank, and reminds you to move the Astral Prisms of a replaced one.
- **A preset's card counts the Chaos pieces the preset holds**, and its **+ Worklist** queues them.
- **A preset with a Rogue's Charm (or a Sharp Adventurer's Talisman, same effect) now goes for 100% CHC** in Re-optimize presets, even when it is under it today: its Chain Points
  come from critical hits. When no outfit gets there, you see the best one without it, and the window says so.
- **A minimum on EHP or Damage no longer hides builds** that reach it with the right gems: the gems are now chosen before the build is ruled out.
- **Better outfits found**: the search could miss the best outfit for Ehp, Dmg and the like, depending on your processor. It now looks at far more
  of them with the right gems, and a preset's own pieces are always tried.
- **"Don't take from…" covers gems everywhere**: a preset is no longer offered gems from the Talisman or EE of a hero its filters leave out.
- **Stop** in Re-optimize presets now cuts the search in progress. What you applied stays.
- **A hero whose EE is in your bag** is no longer solved without it: it is counted, with its gems, and the app tells you to equip it in the game.
- **Re-optimize presets is faster when your presets have minimums**, for the same outfits.
- **A preset can always find its own outfit again**: with no filters of its own, a preset now accepts the main stats its pieces have, not only the
  reco's. When a slot is empty, the message says if it is the main stat.
- **Re-optimize order** is now in Settings › Presets. Your order is unchanged. The preset count left the Presets header.
- **Associated heroes' EE gems** now go first to what the preset asks: the CHC its reference hero reaches, and the stat minimums the EE can reach. The card says what is still short, and Re-optimize presets keeps these gems when you apply.
- **Associated heroes**: the list no longer offers a hero already on another preset. The reference list still has everyone.
- **A hero on several presets is flagged** on their cards, with the other presets: keep each hero on one.
- **No outfit found?** When it is because presets ranked above hold a piece or a set this one asks for, the app now says which piece and which preset.
- **A gem is promised once**: Re-optimize presets, **Optimize preset →** and the preset cards can use any gem you own, except those a preset
  ranked above holds on its Talisman or its heroes' EE, and those on heroes in "Don't take from…" or on "Never use" pieces. Heroes in none of your presets lend theirs, whatever "Equipped items" says.
- **Level 6 gems only**: builds and the gems proposed on preset cards no longer use gems under level 6. A socket with no useful level 6 gem
  left for it keeps the gem it has. To count every level, turn off "Level 6 gems only" in Settings › Solver.
- **The gems in your bag count**: the Optimizer, Re-optimize presets, the EE gems of the preset cards and Build team now pick from the gems
  free in your inventory too, not only from those already socketed.
- **The app remembers the gems of your presets.** The game doesn't, so when you apply an outfit in Re-optimize presets, its gems are
  kept here: the preset's card shows them, counts them, and **+ Worklist** queues them. **Forget** goes back to what is socketed.
- **Optimize preset →** starts from the reco's Chaos reactor and module, and no longer takes the ones a preset ranked above holds. When no free module has the effect asked for, the results say so.
- **Re-optimize presets leaves alone the pieces of every preset ranked above**, the ones without a reference hero and the ones it solves later included.

### Optimizer
- **Buff Enhancement** joins the **Buffs in force** (Context): it doubles the hero's stat buffs, whether ticked there, given by the weapon or
  the accessory, or carried by the hero's own attacks. What is on the boss doesn't change.

### Gear
- **New tab, Sort out** (Gear › Pieces, next to Special Gear): your Chaos reactors and modules sorted into what can be dissolved
  (**Outclassed**, **Weak**, **Extra**), what to **reroll**, and what to **keep**. One group
  shows at a time; click a piece to compare it line by line with the better ones. Modules are lined up by class and effect, those you keep next to the extra ones.
  A piece you wear, locked, use anywhere or put an Astral Prism in is never offered, and nothing is ticked for you.
  When the app hasn't read a mode's lineups yet, an alert at the top names the mode; open it for the screen to visit in the game.
  World Boss and Guild Raid only have that screen while they are running: until then, check the pieces you use there yourself.
- **Teams you haven't saved yet keep their pieces**: Sort out and Scrap's "Not in a preset" no longer offer them.

## [2.12.0] — 2026-12-28

### Optimizer
- **Opens on your last hero**, and **Enter** starts the solve (not while you type in a field or have a window open).
- **Ember's team bonus counts**: +5% damage per debuff on the boss, for her whole team. Pick a boss in Target, then give the number
  of debuffs in Context.
- **Ame's damage per turn was too low**: part of the hits of her S1 after her S3 was missing.
- Typing a hero's full name puts them first in the list: "Fran" then Enter picks Fran, not Francesca.
- **Save filters**: save a hero's filters without calculating a build first.
- **"Never use" covers the gems too**: the gems set in a piece you marked "Never use" are no longer offered in builds.
- A line tells you when the hero has no rank, so nothing is taken from your other heroes.
- **To do** tells you to ascend first when a piece is +10 with its 9 reforges.
- **Solve** is greyed out while Build team is running, and says why.

### Gear
- **Search above the grid**, without opening the filters.
- **Your filters are no longer lost**: Escape or a click outside the filter window now applies what you picked. Cancel and the X
  still drop it.
- **Never use only**: a new filter to list the pieces you marked.
- Opening a piece from another tab scrolls to it, and after a click in Overview a link brings your previous filters back.
- The tick of a selected piece no longer covers its set icon.

### Teams
- **Drop-down lists are readable**: in "Move to…" and the other lists, what you can pick is white and what you can't is gray.
- In a World Boss plan made in an older version, changing the build order no longer moves the heroes' positions.

### Heroes, Presets and Worklist
- **All the presets of the same gear are listed** on a hero, unnamed ones too. Click one to open it in Presets.
- **Presets show their name without the game's number**: it is fixed and read like a wrong place once you moved a preset. It
  stays in the hover text, and shows for presets with no name or the same name.
- **The game's lock** shows on the small gear pictures.
- **Remove in the Worklist takes two clicks**, and a line you ticked no longer counts as left to do.

### Settings
- **Import files** is always available in Settings › Data & updates.
- A message tells you when your account comes in by itself for the first time.

## [2.11.0] — 2026-12-28

### Optimizer
- **Tell the solver which buffs are up**: a new **Context** button, next to Target, with the **Buffs in force** (ATK, PEN, CHC, CHD, SPD,
  the boss's Decreased Defense or Marked). They count for every build, with or without a boss, whether an ally or the hero puts them
  on. The same buff from a weapon or an accessory doesn't add up. With the CHC buff on, the search aims for 100% with it, so no gear
  is spent on crit chance you don't need.
- **Target is shorter**: the conditions of the fight and the weapon and accessory effects moved to **Context**. Both panels now fit
  small screens, and scroll when they have to.
- **A pinned build stays pinned**: change your filters, solve again, and it is still there to compare, with its numbers updated. The
  comparison tells you when the new filters would rule it out.
- **Clearer weapon and accessory lines**: each one names the piece first, and only the pieces your filters let the
  search use are listed.
- **Fixed damage a little too high** for Stella, Dianne, Ember, Fortuna, Iota, Skadi and Rin: the Increased Penetration of a weapon
  or an accessory was added to the one their own attacks give. The game keeps only one.
- **Maximums work better**: when the gems of your priority push a build past a maximum you set, the solver now swaps some of them
  instead of dropping the build.
- **No wasted crit gem**: a crit gem that adds nothing past 100% is always replaced, small ones too.
- **Results stay when a search breaks**: if a second search fails, you keep the builds of the first and a line says so. The next
  solve starts fresh.

### Teams
- **CHC from team is gone**: use the CHC buff in the Optimizer's **Context** instead. The values you typed are kept there, for each
  member.
- **Your in-game teams follow every change**: swapping a hero, opening a hero's page from the team screen, then fighting could leave
  the old team in the app until your next login. The team now updates a few seconds after you change it. The same goes for a
  Dimensional Singularity lineup you load. Update the plugin from Settings › Setup.
- **Build team keeps your pick**: a build you choose by hand while it runs is no longer replaced.
- **Keep current** no longer keeps a Talisman whose main stat a teammate already brings, and Talismans are ranked on what they add to
  the team.
- **+ Worklist** no longer leaves a build out only because its Chaos piece is worn by someone else.

### Gear and Worklist
- **Pieces too new for the game data are announced** instead of being silently missing.
- **Scrap**: a +0 piece that already took some enhancement is no longer counted as sellable, and two Reactor rules with different
  numbers of better copies each keep their own number.
- **Worklist**: Apply is greyed out while the game is open, with the reason.
- **You're told when something can't be saved**, for example when the disk is full.

### Capture plugin and data
- **Remove plugin leaves BepInEx in place** when another mod uses it.
- **Fewer details in the World Boss ranking files**: the teams you open no longer keep the game's internal numbers. Update the plugin
  from Settings › Setup.
- **Safer game data updates**: an update cut halfway no longer leaves mixed tables behind.

## [2.10.1] — 2026-12-27

### Gear
- **Scrap keeps the pieces of your saved lineups**: a piece used by a lineup saved in the game (Dimensional Singularity, Pursuit
  Operation, World Boss, Guild Raid) is no longer offered, even when nobody wears it. **Not in a preset** in the filters does the
  same. The app knows a mode's lineups once you have opened its screen in the game with the capture plugin on: Scrap names the
  modes still to open.

### Capture plugin
- **Other players' names stay out of your capture files**: the end of an arena fight could leave your next opponents' names and ids in
  a file on your PC until your next login. The plugin now writes only what the app reads. Nothing was ever sent anywhere. Update the
  plugin from Settings › Setup.

### Optimizer
- **Fewer empty results under several minimums**: the Reactor is picked before the search, on Combat Power or your priority. When that
  leaves no build above your minimums, the search now runs again with the Reactor your hero wears, then with the one that helps the
  most. Searches that already found builds give the same ones, in the same time. A search that finds nothing can take longer: the
  bottom bar says when it is trying again, and **Cancel** stops it.

### Teams
- **Build team keeps the filters you set while it runs**: a priority or a limit set on a member waiting for their turn is no longer
  overwritten when the pass reaches them.
- **Import backup no longer mixes two World Boss plans**: if you already have a plan for a boss, it stays as it is, and the file's
  plan for that boss is left out whole. The import report names the boss: to take the file's plan, use **Clear** on yours, then import again.

## [2.10.0] — 2026-12-26

### Launch
- **The app tells you when it starts offline**: a short notice says it uses the game data already on your PC, which may be older
  than the latest patch.

## [2.9.0] — 2026-12-26

### Settings
- **Processor cores, in Settings › Solver** (Windows): try it if the app crashes during long solves. **Efficiency cores only**, on a
  processor that has them: solves take longer, but the processor runs cooler. **All but one** leaves out the core you choose, for a
  processor with one faulty core.

### Optimizer
- **CP mode finds higher Combat Power**: gems and Chaos pieces are now chosen for the build it found, not for the gear the hero
  wears today. It searches twice, so a solve takes longer.
- **CP mode ignores your substat priorities**, for pieces as well as gems. Your filters still apply.

### Heroes
- **A new hero shows up right away**: recruited, bought, traded for its pieces, or received from a mail, a box or a mission,
  without logging in again. For a hero traded for its pieces, update the plugin: Settings › Setup › **Update plugin**, game closed.

### Teams
- **World Boss plan: one build order for your two teams**: the heroes of Team 1 and Team 2 are in a single list. Drag them, or use
  ▲▼, to choose who picks among your gear first, whatever their team. Positions and turn order in the fight don't change.
- **Builds no longer marked « Stale » by mistake**: when a gem of the build is loose in your inventory, it now counts,
  and building a team no longer holds back a socketed copy for it.
- **Importing a team from the game keeps its gear**: what each hero wears now, Chaos pieces included, becomes their build, for
  your in-game teams and for the World Boss plan. Your gems stay where they are.

## [2.8.0] — 2026-12-23

### Optimizer
- **Better builds found**: sorting the results on Damage, DPS or EHP now shows the best builds the search met for that
  column, not only those among the best Scores. You no longer need a minimum to bring out a build with more damage.
- **A second search for what the hero is built for**: with a lot of gear, the search tried the pieces your priorities
  rank first and could miss the ones that hit hardest. It now searches again with the best pieces for Damage (Strikers,
  Rangers, Mages) or EHP (Defenders), or for the **Pick** of the preset or team member. A solve takes about twice as
  long.
- **Your in-game teams and saved lineups, in the Teams tab**: the teams of the preparation screen and the lineups you saved
  in Dimensional Singularity, Pursuit Operation, World Boss and Guild Raid, with the pieces worn back then. Import one to
  work on it here; nothing changes in the game. Needs the capture plugin updated (Settings › Setup), then the mode's
  screen opened once in the game.
- **World Boss plan, in Teams › World Boss**: your two teams and your four supporters for the current boss, imported from
  the game or picked here. **Build all** goes through the twelve in order, the supporters by Combat Power, and never uses
  a hero or a piece twice. Each supporter position shows its bonus and whether your hero gets it, with the damage K deals
  when the boss breaks, now and with the new builds. **Suggest supporters** builds every 3★ hero left and finds four that raise it; you decide.
  Nothing changes in the game.
- **Start from a ranked player's World Boss team**: open the World Boss ranking in the game, then **Ranked team** in the
  plan: the ten first players with their score, Global or Server. Open one in the game and **Use this team** lights up.
  **Hide** leaves a player out for good. Your Team 1 and Team 2 take their heroes, set up like theirs: sets, effects, main stats,
  priorities, speed and turn order. **Build all** then looks in your own gear, and each hero says what it couldn't match.
  Needs the capture plugin updated (Settings › Setup).
- **A gem serves once in a team**: a build could count on a gem another member already took from a hero outside the team.
- **Cancel stops a team build at once**, instead of waiting for the hero being solved.
- **Rift plan, in Teams › Chaos Rift**: the bosses of your current Rift, wave by wave, with their effects, what each fight
  gives at your tier and your teams under each boss. Pick one team per wave: each hero is counted against the limit of two
  waves, and **Suggest** goes through the plans that work. The Depths show when they are open, their progress until then.
  A team is saved only once it has the heroes its boss asks for: until then it stays a draft that says who is missing.
  Needs the capture plugin updated (Settings › Setup).
- **Your Chaos Rift teams, kept as you play**: a team you send into a wave is filed under its boss, marked **Played**, then
  **Won** when you clear it. Turn it off in Settings › Display. Needs the capture plugin updated (Settings › Setup).
- **Who can still enter**: during a Rift, each hero shows the waves they already won (**1/2**). At **2/2** a red cross covers them and
  their teams can't be planned for the waves left.
- **Higher CP found**: a CP solve on a hero wearing little or nothing could leave out the pieces that give the most CP
  once their set is formed. It no longer does.
- **Faster solves**: about a third less time for the same builds.
- **Solve without gems**: tick **Gems** in Empty slots and the build counts no gem at all, neither those already socketed
  nor those you own; the Talisman and the EE stay. The result says so, and the Worklist asks for no gem.
- **Compare**: large numbers (EHPS, DPS…) and their difference no longer run into the next column.
- **Gems for what the hero is built for**: the best builds for Damage or EHP now get the gems that raise it, within your
  filters. The best Scores keep the gems of your priorities, so the same pieces can show up twice.
- **Team passives count in Teams**: a member's stats now include what the rest of the team gives them through
  transcendence, skills and EE (ATK, DEF, SPD, Crit Chance, damage…), even from a hero who may die. The banner lists
  them. Your minimums and maximums are compared with these stats, SPD included (**Stat filters** shows what the team adds), so check them, and lower **CHC from
  team** if you had typed a passive there. The CP is unchanged, like in the game.
- **Target: build for a boss**: pick a Dimensional Singularity boss and the EX Buff you fight it with, next to **Empty
  slots**. Damage is then counted against that boss (its DEF and damage reduction, the element, the EX Buff, your +15
  passives that work there), tick what happens in the fight, and the results come sorted by damage: what pays most on
  this boss with this buff. A team placed at a boss uses it for its members. **World Boss and Guild Raid**
  are there too: pick the league and phase, or the main boss or a sub-boss, then the rank or stage and the Geas taken. What
  these bosses give the team (damage per Striker or Mage, element advantage…) counts, and your World Boss Astral Prisms.
- **Damage closer to the game**: the penetration and damage a hero's attacks have on their own (skills, transcendence, EE)
  now count, so penetration gear is worth less on a hero who already has plenty. Against a boss, your Geas, Personal Gift,
  affinity and Astral Prisms count too, and the day's Quirk Infusion has its box under
  **Target**, like the states some skills ask for (Rush, a burning enemy…).
  Damage Chaos Modules count too, except fixed damage and Dual Attack damage, and the solver picks the module that does
  the most against that boss. The unique effects of weapons and accessories count too: always-on ones by themselves, the others once you tick or type them in Target. So do the kits' bonuses per buff or debuff: type how many in Target; the debuffs the attack puts on itself and the boss's hidden buff are counted for you. Saeran and Demiurge Luna can be rated transformed; for Luna in Polar Night, give how many allies are missing.
- **Damage over time counts**: Bleed, Burn, Poison and the like, from the hero's own skills, are now part of the damage
  columns, over their whole duration, with what raises them (transcendence, EE). Gnosis Beth is at last rated on her
  Effectiveness. Not counted: Curse, detonations, and the enemy's resistance.
- **Damage from a second stat** is now counted as in the game: heroes whose damage grows with Speed, HP, DEF,
  Effectiveness or Crit Chance get a damage bonus of up to +100%, where the app used to add to their ATK. Damage numbers
  change for those heroes, and the builds that win can too.
- **Same names and numbers on every screen**: Crit Chance is CHC and Crit DMG is CHD everywhere, and numbers read 4,230,188 whatever
  the PC's language is.
- **Core Fusion heroes: the right skill levels**: their skills are those of the fusion tier, not of the hero underneath. Their CP
  was up to 1,600 too low, and a stat given by a skill could be missing.
- **Equip or take off a piece from Heroes**: in Stats and gear, click a slot to pick another piece for it or take off the one
  worn. Like "Apply to snapshot", it changes the app's copy of your account, never the game.
- **New advice in Heroes**: a weapon or accessory whose ATK%, DEF% or HP% main stat isn't the one the hero's damage scales on.
- The team rules tooltip is no longer cut off at the top of the window.

- **"No build" when there was one**: with several minimums at once, the search could drop the pieces that reach them
  together. It now searches again with those. Rating and CP minimums don't guide that second search yet.
- **A minimum or maximum CP** no longer hides the best build of a column.

### Worklist
- **Apply all no longer empties the list**: it changes the app's copy only, so the lines stay, marked **to do in game**, until your
  next login shows them done.

### Presets
- **Re-optimize presets** no longer stops at a minimum the preset itself doesn't reach: that minimum is lowered to what
  the preset has. When nothing better fits the minimums, it shows the best outfit without them and what you would give
  up.
- **Re-optimize presets** can now be applied when only the gems change: the gems alone go to the Worklist.
- **Re-optimize presets** only counts the Chaos reactor and module the hero wears.
- **Master League presets are their own**: one with the same number as a regular preset no longer shares its rank, hero
  and rule.

### Teams
- **Game modes and bosses look like Outerpedia's hubs**: each boss art is shown whole in its own shape (the World Boss
  and Guild Raid banners, the Chaos Rift portraits, the Dimensional Singularity icons) instead of cut to a square, with
  the boss's element in the corner.

### Gear
- **Scrap non-legendary**: Gear › Scrap has a third rule, every Normal, Superior and Epic piece (weapon, accessory, armor),
  unequipped, at +0, T0 and never reforged, whatever its stars and rolls. Scrap 5★ and Scrap 6★ are unchanged. If Scrap
  opened on these two, it now opens on the three; a choice of your own stays as it is.
- **Scrap no longer offers good gear once a rule finds nothing**: with no 5★ left, the active "Scrap 5★" rule lost its 5★
  and listed every untouched 6★. A rule now keeps what it was written with, also when you visit Special Gear.
- **Scrap rules for Special Gear**: Gear and Special Gear now have their own list of Scrap rules, and a rule only judges its
  own kind. **All** shows both. Special Gear opens on five: **Scrap 5★ talismans** (+0, no gem),
  **Scrap extra talismans** (same, beyond 4 copies of the same talisman with the same main stat),
  **Scrap useless reactors** (Epic, every line being Crit DMG Reduction or Resilience at any rank, or
  DMG Increase or DMG Reduction against an element below rank A), **Scrap outclassed reactors** (Epic, when you own 2 others with the same lines at the same rank or better) and
  **Scrap extra modules** (Epic ones beyond the 5 best copies of the same effect for the same class). Equipped
  and locked copies count among those kept. They never offer a Legendary Reactor or
  Module, nor an EE.
- **See what a Scrap rule picks**: each rule shows how many pieces it offers; click it to outline them in the grid and dim
  the others, click again to stop. Your selection doesn't change.
- **Scrap's slot buttons only filter what you see** ("12 of 59 pieces"); they no longer change the active rule. **Select all shown**
  takes the visible pieces. A rule's own slots are now in its Filter window.
- **Scrap never offers a piece you use**: every built-in rule, for Gear and Special Gear, leaves out the pieces that are
  equipped, locked, or in an in-game preset, a local preset, a saved build, a team or the Worklist. They still count among the
  copies kept. If those can't be read, the rules offer nothing. Hover a tile to see where a piece is used.
- **The Scrap value card only counts what Scrap still offers**: a selected piece you equipped, locked or put in a preset since is
  left out, and the card says how many. It also says how many the slot buttons hide.
- **Astral Prisms can't be missed**: in Scrap, a Reactor or Module carrying one has a bright pink frame and badge. **Select all
  shown** leaves it out and says so, and the Scrap value card warns when one is selected.
- **An empty Scrap list, or a rule with nothing picked, offers no piece**, where it used to offer all of them.
- **New filters**: **Hide locked**, **Not in a preset**, **No gems**, **Reactor line ranks** (which lines, how many at which rank, and the stats you find useless),
  **Outclassed Reactors** and **Extra copies** (Talismans and Modules).
- **Filters made for Special Gear**: the Filter window only shows what makes sense for the tab and the slots you picked.
  Talismans can be filtered by effect, EE by element, and **Class** speaks of the Modules there.
- **Special Gear no longer comes up empty** because of a filter left from Gear (Base rolls, Singularity only). A filter that
  doesn't apply to the slots shown is named above the grid.
- **A main stat and a Reactor line picked together** show the talismans or EE with one and the Reactors with the other, where
  they used to show nothing.
- **Search** finds a talisman or an EE by its effect, and a Module by its full text.

### Startup
- **Never opens empty any more**: when another program held the app's port, Gear Solver opened without your builds, teams and
  Worklist. It now says so, with **Retry** and **Quit**.
- **Opens faster on a slow connection**: the fonts are in the app, nothing is asked of the internet to show the window.

### Comfort
- **Heroes** keeps your search and your place in the list when you come back to it, and shows a long roster at once.
- **Deleting a saved build or a filter set** takes a second click.
- **A message when a solve ends** while you are on another tab, and when **Reload** is done.
- **Keyboard**: Tab stays inside the open window.
- **Help › Open logs folder**: a log file to send along when something goes wrong.

### Capture (plugin 0.8.0)
- **Presets reordered in the game** follow at once, instead of at the next login.
- **Nothing kept that isn't used**: the plugin no longer writes the game's other responses (friends, mail, purchases) to the
  capture folder. **Wipe captured data** in Settings removes what an earlier version left there.
- **Uninstalling on Windows** now tells you the plugin stays in the game, and how to remove it first.
- **Rewards followed live**: the Chaos gear of a Rift, and what missions, passes, Pursuit Operation, Terminus Isle or a World Boss
  run give, reach Gear Solver at once instead of at the next login. A Core Fusion and affinity gifts too.
- **No more lost captures**: when an antivirus or a file sync was holding a file, what the game had just sent was dropped
  without a word. The plugin now tries again.
- **Capture broken by a game update**: the header now says **Capture broken** instead of **Live** when a patch stops the plugin
  from reading the game, and **Apply to snapshot** works again meanwhile.
- **A change made in the app is no longer undone** by a move made in the game just before it.
- **The inventory no longer goes blank** when another program holds the capture file: the app keeps it and tries again.
- **Files imported by hand** (without the Steam game) are still there the next time you open the app, unless a capture is
  already in place.
- **A stalled download of the plugin's loader** stops after 30 seconds with a message, instead of hanging.
- **A failed plugin install says why** (game still open, download refused…), and its button is greyed out while the game runs.

## [2.7.0] — 2026-12-18

### Heroes
- **Progress**: the Heroes tab opens on a new view, where each hero stands against the maximum (level, skills or Core
  Fusion, affinity, transcendence, Exclusive Equipment), read from your capture. The heroes of your presets come first.
  The hero cards are unchanged, under **Stats and gear**.
- **What is left to farm**: the cost of each step, and one list of what you need, have and miss, for your preset heroes
  or for every hero you follow. Your stock goes to the heroes in the list's order. Selection chests are counted;
  for the random ones, only what they always give (like gold) is.
- **Marks under each hero**: one small icon per step (level, skills, affinity, Personal Gift, Exclusive Equipment,
  transcendence), always in the same place. Green: your stock maxes it now. Dashed amber: almost (at least 80 % of
  every cost in stock). Dim green: maxed (in a dotted box: at the target you set below the maximum). Grey: stock short.
  Struck through: left out.
- **Personal Gift in Progress**: the three trees, each node to its last level, with what it costs (Tokens of
  Potential and gold). In a hero's detail, leave a whole tree or single nodes out.
- **Aim below the maximum, or leave a step out**: in a hero's detail, each line has an **Aim for** list: Max, a lower
  target (level 100, affinity 50, a transcendence star…), or Not counted. Costs and icons follow your choice. Saved
  with your backup.
- **Less XP and affinity wasted**: the XP items and presents counted for a hero are the mix that goes the least past
  what they need, smaller items filling in instead of one big item too many.
- **Choose the heroes to follow** in Settings › Heroes: by rarity (1★, 2★, 3★), then hero by hero.

### Presets
- **Re-optimize order follows your preset order**: the presets are now processed in the order you see them, the game's,
  and every change you make in the game counts. Before, that order was copied once and could drift without a word. If you
  had set your own, it is kept: turn off **Same order as the presets** in **Re-optimize order** to use it. The button
  turns amber while the two orders differ.

### Optimizer
- **One line above the results**: what you are optimizing and under which rule, e.g. *Optimizing preset #18 Tank Hp
  (rank 21) — same rules applied*. The detail (effects required, substats and where they come from, sets, pieces
  left out) is in the **(?)** next to it. The same for a hero alone, a team member and each Re-optimize presets step.
- **ATK @50%, DEF @50%, SPD @50%**: Revenge, Patience and Swiftness grow with the hero's missing HP. When a result
  carries one of them, a new column next to its stat shows that stat with the hero at 50% HP. The Score, the sort,
  the filters and CP now always read the normal stats, as the game's stat sheet does. The **Simulate 50% HP**
  setting is gone (Settings › Solver).
- **Results follow the game**: when a piece is levelled, moved, sold or dissolved in game, the rows already shown are
  scored again on your pieces as they are now and sorted again; a build that lost a piece goes. A line above the table
  says so, with **Solve again for new candidates** (a new solve can find builds the old one never saw).
- **The window no longer goes blank on a huge search**: with a Min on several stats and billions of combinations,
  the solve used more and more memory until the window died. Its memory is now capped; the results are the same.

### Capture (plugin 0.6.0)
- **More of the game followed live**: a hero levelled, a skill, transcendence, affinity, limit break or Personal Gift
  raised or geas reset, special enhance and Singularity, prisms, boxes opened and consumables sold now reach Gear Solver without
  going back to the lobby, with your gold and materials. Presets written or deleted in game follow too (their order
  still waits for the lobby). Update the plugin from **Settings › Setup**.

### App
- **Sync settings between PCs** (Settings › Backup, off by default): pick a folder your file sync shares
  (Syncthing…), then turn it on as the reference PC or waiting for another PC's settings. When another PC's settings
  differ, the app says what importing them changes (added, gone, changed): **Import** or **Not now**. Nothing is
  imported without your yes; this PC's settings are kept first (the last five, each with **Restore**), and the
  worker count stays per PC.
- **Reload after a crash**: if the window stops working, the app says so and offers to reload it, instead of leaving
  it blank.

## [2.6.0] — 2026-12-16

### Teams
- **Teams by game mode**: the Teams tab opens on the game modes (World Boss, Guild Raid, Chaos Rift, Dimensional
  Singularity), then a mode's bosses, then a boss's teams, with « Live now » on the boss of the current rotation.
  Custom modes for the other fights, **Move to…** in each team, **Unsorted** for the teams made before, and a
  **Compact** view (one line per team). The modes and bosses arrive with a game data update.
- **Build team picks by role**: each member has a **Pick** rule (Damage, DPS, EHP, EHP × SPD or Score, by default
  the class's: Damage for Strikers, Rangers and Mages, EHP for Defenders, Score for Healers), and Build team keeps
  the result it picks.
- **Crit chance from the team**: each member has a **CHC from team +…%** field for the crit chance the rest of the
  fight brings them (another member's buff, say). The Optimizer then aims for 100 % minus it, and the damage
  columns count it. The other members' Talismans are still counted on their own.

### Presets
- **Re-optimize presets**: one button solves again every preset that has a reference hero (the one its card shows:
  the hero you picked, else its only current wearer), as **Optimize preset →** does, on your pieces' current rolls.
  Each preset gets the best outfit on its rule (**Pick** on the card: Damage, DPS, EHP, EHP × SPD or Score, by
  default the class's), and never takes the pieces of a preset solved before it. With no preset to solve, the
  button is greyed and says why.
- **One preset at a time**: a window shows each preset in turn, with its reference hero, its outfit today and the
  new one in the game's 5 × 2 grid (the pieces that change highlighted) and the stats before → after with their
  icons: the rule's value first, then the CP, then every stat, PEN and CDMG RED included. **Apply** sends the new
  outfit to the Worklist at once, **Skip** keeps the preset as it is; then the next preset is solved. A preset that
  lost a piece to one you applied says so. **Stop** ends the pass; a summary lists every preset.
- **100 % CHC kept**: a preset at 100 % crit chance is only given an outfit that keeps it, unless it lost a piece to
  a preset you applied and no outfit left can: it then gets the best one left, and the window says so. The hero's
  minimum Speed is kept too.
- **Re-optimize order**: the order presets are processed in, set in its own panel (header): drag the presets (the
  list scrolls when you hold one near its edge), or use the arrow keys on the handle. Each hero's presets come
  together, at the place of their best one. The cards keep the game's order: the Class and Rank sorts and the rank
  box on each card are gone.
- **No more preset lock**: the Lock button is gone from the preset cards. A preset's rank alone decides which pieces
  **Optimize preset →** and Re-optimize presets may take; an old backup still imports.
- **Reference and associated heroes of the preset's class**: the Reference and Associated pickers offer only the
  heroes who can wear the preset's class weapon and accessory; one of another class is flagged, and Re-optimize
  presets says why it skips it.

### Optimizer
- **Unique gear**: the Mains, Weapons, Accessories and Talismans buttons become one panel, with the Weapon, the
  Accessory and the Talisman side by side. Each column starts with its main stats, then lists every unique piece
  your hero's class can wear, owned or not: the ones you can use first, then, greyed, the ones you own only with
  another main stat, then the ones you don't own. Picking a main stat re-sorts the list. A piece you picked that you
  can no longer use shows amber; a click drops it.
- **Chaos filter without a reco**: the Chaos popover is no longer read-only. Reactor lines and module effects are
  two lists: tick what you want and drag to order it by preference, first = best. The letter beside each is the
  best rank you own; what you don't own sits at the end, greyed. **Load reco** in the panel fills it from the
  hero's reco, and you can adjust what it set.
- **No more duplicate builds**: pieces identical but for their gems (several Rogue ATK talismans of the same
  level, for instance) count once. The results no longer repeat the same build for each copy, and the solve skips
  the copies. The card shows a **+N equivalent** badge; hover it to see who holds the others.
- **Empty slots**: a new button after Transistone potential picks the slots a hero leaves empty in every build, for
  a hero meant to fall early whose gear does more on the others. Sets count on the remaining pieces. **Apply to snapshot** and
  the Worklist take off what the hero wears there.
- **Heroes who can't crit** (Rhona, K.Tamamo, G.Nella): crit chance and crit damage no longer count in their
  score, and the solve no longer aims crit gems at 100 %. Their sliders are greyed in Priority; a stat filter you
  set on crit still applies.
- **+15 passives, all of them**: the panel lists every passive a +15 piece can roll, one line per kind (all
  targets, Singularity, Singularity Ultimate, then vs each element) aligned across Weapon, Accessory and Armor, so
  it no longer moves. The ones you don't own are greyed (hover says so). The minimum grade beside a required
  passive: left click one up, right click one down.
- **Five result rows by default** (was twelve); a height you set yourself stays (except twelve, the old default).
- **Result cards all the same height**, full and compact.

### Heroes
- **Hero ranks come from the presets**: the heroes who are the reference of a ranked preset are ranked in the order
  of their best such preset; every other hero is unranked. Reorder them in **Presets › Re-optimize order**. The
  Heroes tab shows each card's rank but no longer edits it (no Edit ranks, no drag), and new heroes no longer get a
  rank by CP. The Optimizer's **≤ Lower** reads these ranks: a ranked hero may take the pieces of every unranked
  one.
- **Sorted by rank by default.**

### Gear
- **Astral Prisms by their picture**: on a Reactor or a Module, each prism shows its icon (its element and its game
  mode) and just its stat and amount; the prism's name and level on hover.
- **Bigger gem and prism icons**, about a third larger.

### Layout
- **Gear laid out as in the game**: a hero's ten slots follow the game's equipment screen — Weapon, EE, Reactor,
  Helmet, Armor, then Accessory, Talisman, Module, Gloves, Boots — on Heroes, Presets, Teams, the
  Optimizer's result cards (five per row at most; the compact cards no longer pair EE with Talisman and Reactor with
  Module) and in the Empty slots popover. Compare uses the game's narrow layout: Weapon, Helmet, Armor / Accessory,
  Gloves, Boots / EE, Reactor / Talisman, Module.
- **Optimizer side panels**: each panel of the right column folds onto its title, and **Hide ›** hides the whole
  column so the result cards get its width (two rows of five on a wide window). Kept from one launch to the next.

## [2.5.1] — 2026-12-13

### Inventory
- **Scrap value**: Chaos Reactors and Modules are priced like the other pieces (sell gold, dissolve gold and
  materials) once the game data update that carries their prices reaches the app. Until then they count as
  without price data, as before.

## [2.5.0] — 2026-12-13

### Chaos Reactor and Module as regular gear
- **Special Gear**: the Chaos tab is gone. Reactors and Modules are under Gear › Pieces › Special Gear, next to the
  EE and the Talisman, each with its own slot filter and the game's own icons. They are tiles like the others, and
  their card shows their lines (or the module's effect) and their Astral Prisms.
- **On a hero's grid**: the Reactor and the Module have their own slots, a third row under the gear grid, in Builds,
  Presets, Compare, Teams and the Optimizer's result cards (sharing one card in the compact layout). The Effects card
  is back to sets and passives.
- **Teams**: a reactor or module used by one member is no longer offered to the members after them.
- **Chaos filter**: the Filter window has a Chaos section, after the game's own: Reactor lines (any or all of
  ATK%, Crit DMG, DMG+ vs Fire…), Module effects by class, and a minimum rank (A+, S+, SSS).
- **Ranks**: each reactor line shows its rank (SSS to E) in the game's color, as in the game. Module effects will
  show theirs once the next data update carries it.
- **Module pick**: with that update, the Optimizer picks the module by its rank, so a Rare module no longer counts as
  much as a Unique one of the same level.

### Presets
- **Optimize preset →** now offers the sets to require before opening the Optimizer: the ones the preset already
  forms are checked, those of Outerpedia's reco are there to tick. Several checked means any one of them; none
  checked leaves the sets open, as before.

### Inventory
- **Scrap**: the built-in "Scrap candidates" set is now two, **Scrap 5★** (every 5★) and **Scrap 6★** (the 6★ not at
  least 3/3/3/X), both on unequipped gear at +0, T0, never reforged, and Gear › Scrap opens on both. A Scrap default
  that named "Scrap candidates", or a backup that does, now opens on the two.
- **Who wears it**: a worn piece shows its wearer's portrait in the top-left corner of its tile, the same one as on
  the Optimizer's result cards, with the hero's name on hover, in place of the "E". The "E" stays when the wearer is
  missing from the capture.
- **Selection tick**: the tick of a selected piece is now in the top-right corner, clear of the portrait.

### Personal Gift
- **Counted in stats and CP**: the Personal Gift levels of each hero are read from your capture, and the nodes that
  show on the character sheet are added like the Geas: Damage Dealt, Penetration, Damage Reduction, Speed,
  Effectiveness and Resilience. The battle-only nodes (elemental advantage, Broken targets, AoE and DoT damage taken,
  Priority, starting AP) are not counted. A hero without Personal Gift in the capture gets none; capture again after
  raising a node so the app sees the new level.
- Needs the game data update that adds the Personal Gift table: until it reaches the app, nothing changes.

### Fixes
- **Chaos pieces missing after the update**: if the app had already fetched the latest game data before updating to
  2.4.0, the Chaos tables were never downloaded, and the Chaos Reactors and Modules stayed out of the inventory. The
  app now fetches them on its own at launch, and a game data sync takes them into account without restarting the app.
- **Astral Prisms**: with more prisms of one element than the bonus has levels, the level shown now stops at the last
  one, like the bonus itself.

## [2.4.0] — 2026-12-11

### Chaos Reactor and Chaos Module
- **Read from your captures**: Chaos Reactors and Chaos Modules are back in the inventory, under a new **Chaos** tab
  of Gear › Pieces (worn ones first, with who wears them).
- **Counted in stats and CP**: a reactor's lines add to the hero's stats like a main stat, and the CP follows. The
  element lines ("against Fire targets"…) apply in battle only and are not counted; neither are the module effects,
  except the Defender's damage taken reduction. Both kinds are shown, the battle-only ones greyed.
- **Astral Prisms**: the prisms set in a reactor or module are shown with their bonus and level, marked with the
  content they apply in ("Singularity only", "Chaos Rift only"). They don't count in the general stats or CP, and
  the Optimizer never moves or suggests them: a prism stays on its piece.
- **Builds**: the worn reactor and module sit under each hero's gear, their details on hover.
- **Optimizer**: each solve puts a reactor and a module on the hero, shown in the Effects card ("swap" when the hero
  doesn't wear it yet). With an Outerpedia reco (**Load reco**), the reactor whose lines best match the reco and the
  module with the first recommended effect you own, at its best level; the new **Chaos** filter shows what the
  reco asks for. Without a reco, the reactor that scores best on the hero's current gear, and the module of best
  level. Keep current keeps the worn ones. The Worklist and presets don't move Chaos gear.

## [2.3.2] — 2026-12-08

### Steam setup — game update of December 8

- The app now knows game version 1.4.23: the Steam setup page no longer says your game build differs from the one Outerpedia read.

## [2.3.1] — 2026-12-08

### Capture — game update of December 8

- Captures made after the December 8 update read correctly: Singularity passives on ascended gear are kept (the game renamed the field that carries them).
- Chaos Reactors, Chaos Modules and Astral Prisms are left out of the inventory for now; they are not modelled yet.
- Presets keep working with the two new Chaos gear slots (those slots are ignored).

## [2.3.0] — 2026-11-26

### Settings — Simulate 50% HP
- **Revenge, Patience and Swiftness can now count**: these sets scale with missing HP, so the Optimizer counted
  nothing for them. A new switch in **Settings › Solver** counts them as if the hero were at 50% HP: a tier 4 set
  gives its full bonus (ATK or DEF +160%, SPD +100%), a tier 0 to 3 set half of it. When it is on, it counts in stats, Min/Max
  bounds and Score, and a line above the Optimizer results says so. CP is unchanged: the game doesn't count combat
  buffs in CP. Off by default.

## [2.2.1] — 2026-11-26

### Optimizer
- **A Min under a Max on the same stat no longer empties the results**: with a Top % below 100, setting a Min on a
  stat that already had a Max (for example SPD between 162 and 164) could return no build, although the Max alone
  found builds in that range. The Min now keeps the builds that already meet it.

## [2.2.0] — 2026-11-21

### Teams — Talismans
- **One Talisman main stat per team**: a Talisman's main stat applies to the whole team and doesn't stack, so a
  member can no longer take a Talisman with the same main stat as the Talisman of a member placed before it. A kept
  build that breaks the rule is marked **Stale** ("same talisman main stat as …").
- **Teammates' Talismans count in a member's stats**: when a member is optimized in team mode (or by Build team),
  the main stats of the other members' Talismans are added to its stats, bounds and Score — the strongest one per
  stat, as in game. The banner lists them ("Team talismans: ATK% +15% (…)"). CP is unchanged: the game doesn't
  count team buffs in a hero's CP.

## [2.1.1] — 2026-11-21

### Teams
- **Gems stay with their team member**: when a team member is optimized (or built by Build team), the gems socketed
  in a Talisman or Exclusive Equipment kept by another member of the team are no longer counted. Before, a member
  could be given a gem that sits in a teammate's kept build. Gems held by heroes outside the team still count.

## [2.1.0] — 2026-11-21

### Teams — one team per fight
- **New Teams tab** (between Presets and Worklist): build a team of 1 to 4 heroes for a given fight — a guild raid
  composition, a World Boss or Singularity team — in the order you choose, each hero with its own filters for that
  fight. Your heroes' usual Optimizer filters are left untouched.
- **A team only competes with itself**: a member may take any piece of your account (worn by another hero, held by
  an in-game preset or reserved by the Worklist), except the pieces you set to Never use and those kept by the
  members placed before it.
- **Optimize →** on a member opens the Optimizer in team mode (a banner names the team, Equipped items is fixed on
  All); **Use for team** keeps a result for that member. A kept build is marked **Stale** when one of its pieces is
  gone or taken by an earlier member.
- **Build team** solves every member in team order in one click, and can be cancelled; **+ Worklist** queues the
  whole team.

### Optimizer
- **Min ≥ / Max ≤ from a result cell** always keeps the row it was read from, and the solve restarts right away.
  Before, the display rounding (or the Top % pruning) could exclude that very build and return nothing.
- **Compare two builds**: pin a result from its right-click menu, then select another row to see both side by side.
- **"Why this piece?"**: hovering a card of the gear band shows its weighted gain over the equipped piece.
- **Denser gear cards**: main stats next to the icon, Never use at the top right, quality and +15 effect on one line,
  no more "‹Class› Exclusive" line.
- The **To do** column now counts the ascension a +10R9 reforge needs.
- Fixes: the selected row after clearing a Filter, Restore now cancels a running solve, a solve always reads the
  filters as they are when it starts.

### Solver
- **Faster solves** on large inventories.
- Gem fixes: SOLVE CP keeps the gem allocation with the best CP, socketed gems count at their fixed value, and stat
  thresholds no longer flip when a bound is raised by one.
- Equipment enhancement thresholds and the Hit AP / Kill AP lines of Exclusive Equipment now match the game.

### Other
- Game data of the 20/11 patch.
- Backup import: the default Scrap filter set is kept right after merging filter sets.
- Gear › Pieces: filter chips are no longer pruned before the inventory has loaded.
- The local server only answers the app itself.
- Electron 45 (Chromium and Node.js runtime update); no visible change expected.

## [2.0.0] — 2026-11-05

**Gear Solver 2.0 is a redesign of the whole app**: five tabs in the order of a session (**Heroes**,
**Optimizer**, **Presets**, **Worklist**, **Gear**), one word per notion, one place per action, screens that
remember where you were, and a rewritten [user guide](https://github.com/Sevih/gear-solver/wiki/Using-the-App).
Your data, builds, filter sets and settings carry over; the old tab and panel choices are migrated.

### Navigation
- **Five tabs, task order**: Builds is now **Heroes**, Builder is **Optimizer**, Inventory is **Gear** (Overview /
  Pieces / Scrap). Home is gone: its cards live in **Gear › Overview** (snapshot line, quality distribution,
  roster, gear breakdown), the capture status and the plugin / game action in the **header**, the update center in
  **Settings**. The app opens on Heroes; a fresh install says what to do on Heroes and Gear.
- **One header**: a single capture badge (Steam not found / Plugin needed / Plugin update available / Game closed /
  Waiting for game / Live) with Install / Update plugin / Launch game right next to it, the "update ready" badge
  visible from every tab, one game-data version.
- **Screens link to each other**: a Worklist card's hero opens the Optimizer, "on ‹hero›" and "in Gear" on a piece
  open the right screen on that hero or piece, and the Worklist says which pieces it reserves from the solves.
- **Views survive a tab switch**: Gear selection and open piece, Presets filters, sort and open cards, and the
  Optimizer filters of each hero (now kept between launches too).
- **Settings in six panels**: Setup, Data & updates, Solver, Display, Backup, Advanced. Reset restores every
  setting, Esc closes, the last panel reopens. The default **reforge mode** and **Transistone potential** live in
  Settings › Solver (a hero's own choice stays with its filters); **Result rows** (5–15) in Display.
- **Menu bar**: File / View / Help — zoom, full screen, developer tools (F12), user guide, report an issue, About.
  Ctrl+R / F5 no longer reload the window in the middle of a solve.
- **Wording unified** everywhere: Never use, Hide equipped, Don't take from…, Load reco, Filter set, Rank,
  Singularity, tier.

### Optimizer
- **Guided first result**: in Score mode with no priority set, Solve loads the outerpedia recommendation's priority
  first ("Loading reco…"); a **No priority** banner shows outside the popover; CP mode is a plain button.
- **+15 passive filters**: new **Weapons**, **Accessories**, **Talismans** and **+15 passives** popovers (talismans by
  their picture on their rarity plate, grades as colored letters). Require or exclude a Singularity passive by
  family and minimum grade, e.g. "a weapon with DS DMG+ grade A or better". A **required passive is counted** in the
  DMG UP% / DMG RED% of the results, marked **+15** with a tooltip.
- **"To do" column** after Swaps: how many pieces of the build still need enhancing, reforging or ascending (hover
  for the detail); hidden with reforge Off.
- **Toolbar**: the nine filter popovers on one line next to the hero, Options first on the Reforge line, more
  compact buttons; result cards in fluid width with a two-line header.
- **One piece card**: the Optimizer's result cards are the same card as Gear (quality title, help and bar, rarity /
  slot line, +15 title).
- **One hero picker**: search, portraits and keyboard in every hero list (Options › Don't take from… included), the
  same hero order everywhere; a Core Fusion hero is found by its displayed name.
- **Default ranks** of heroes and presets are set at each import: "Equipped items ≤ Lower" and preset holds apply
  from the very first solve, without opening Heroes or Presets first.

### Presets
- **Loss in real rolls**: a preset's loss compares it with your saved build on the pieces as captured (no projected
  reforges), so a preset identical to the saved build reads 0. The loss threshold sits at the top of the screen.
- **Lock = pieces only**: a locked or better-ranked preset no longer reserves its gems — gems move freely in the
  Optimizer and in Presets.

### Gear
- **Scrap**: pick any filter set as the default of Gear › Scrap (persistent, in your backups), and stack **several
  rules** shown as a union — "6★ not at least 3/3/2/X" plus "5★, all".
- **Quality bar** of Gear › Overview is clickable and opens Gear › Pieces filtered on that tier.
- **Filter › +15 passive** by family and minimum grade.

### Capture (plugin 0.5.4)
- Pieces obtained in game — stage drops, sweeps, equipment summons, mail, shop, custom crafts, gem merges — and a
  restored team (Lineup Record › Restore Team) enter Gear right away, without going back to the lobby. Close the
  game and click **Update plugin** in the header (or Settings › Setup).

### Backup
- **Full backup**: the export carries everything but the capture — ranks, locks, notes, never-used pieces, worklist,
  settings, presets — and lists what it contains; an import merges with what is already there.

### Fixes
- The game version in the header is now served by the app itself: the packaged app's security policy blocked the
  direct fetch, so it was never shown.

## [1.28.0] — 2026-11-01

- **Preset quality and +15 grades**: each preset card now shows its **Quality** out of 138 (the six
  pieces' rolled substat ticks, 23 per piece when ascended and fully reforged — hover for the cap at
  the pieces' current investment), the **Offensive** +15 roll grades of its weapon and accessory, and
  the **Defensive** ones of its four armor pieces, in the game's colors.
- **Preset card tidied**: under each tile, the icon and value of the main stat that matters (the
  weapon's second main, the accessory's and talisman's main; nothing under the armor pieces and the
  EE), the quality lines sit between the pieces and the heroes, the reference hero's name is no longer
  shown twice, and Score / Dmg / DmgS explain themselves on hover.

## [1.27.1] — 2026-10-31

- **Compact result cards**: each card is now as tall as its own content. Cards no longer stretch to the
  tallest card of their row (the EE + talisman card was pulling the whole first row down).

## [1.27.0] — 2026-10-31

- **Logs moved to Settings**: the status banner under the header and its "Show log" drop-down are gone.
  Everything they showed now lives in a new **Settings › Logs** tab (timestamped, kept for the session,
  with Copy and Clear), and the results that matter — plugin installed or failed, Steam launched, game
  data updated, import done — show up as toasts.
- **Compact result cards**: the EE and the talisman now share one card (seven cards in the band, four
  then three), and the talisman's multi-tier passive is hidden like the EE's effects — hover the
  talisman's name to read it. The regular cards are unchanged.

## [1.26.1] — 2026-10-31

- **Fixes from a code audit**: a single corrupted saved build no longer makes the app forget every saved
  build; a backup import that runs out of storage halfway keeps what it managed to write; the plugin
  config is written correctly when the capture folder path contains a `$`; a few screens reset their
  state without a flash. No change to solver results. The 1.26.0 installers were built with some of these
  fixes already in; this release makes the installers match the published source again.

## [1.26.0] — 2026-10-31

- **Presets › Expand all / Collapse all**: two buttons next to the sort open or close every preset card at
  once, in-game and local ones alike, filtered or not. A card you open or close by hand afterwards keeps
  its state until the next Expand all / Collapse all.

## [1.25.0] — 2026-10-31

- **Builder › Compact result cards › +15 bonus**: the Singularity bonus of a piece now reads as a short
  label with its grade and value instead of the truncated game name — "S+ DS DMG+ +12%" for damage within
  Dimensional Singularity, "vs Fire DMG-" for damage taken from Fire targets, "DMG+" / "DMG-" for the
  unconditional ones. The full in-game wording stays on hover. Normal cards are unchanged.

## [1.24.0] — 2026-10-31

- **Builder › Compact result cards** (Settings › Solver): the compact gear cards under the results are
  now much shorter and narrower. No item icon (the enhance level, breakthrough and stars sit next to the
  name), substats two per row as icon + value (level, reforges and Transistone detail on hover), gems as
  a row of icons, quality and Singularity effects on one line, and a small ⊘ icon with a hover label
  instead of the full-width "Exclude from solver" button. Four cards fit side by side from 1232 px.
  Turn the setting off and the cards are exactly as before.

## [1.23.0] — 2026-10-30

- **Builder › gems vs stat filters**: a stat filter's minimum is now served before the substat
  priority when the solver picks gems. Before, with a priority set, the solver could swap the hero's
  socketed gems for the priority's gems, drop a filtered stat under its minimum and return no result at
  all (ATK ≥ 12,000 with a CHD priority, for instance). Now the gems of the short stat go on first, the
  priority fills the remaining sockets; a build that only passes with its socketed gems keeps them (the
  gear band then shows the pieces' own gems). Builds that already passed are unchanged.

## [1.22.0] — 2026-10-30

- **Inventory › Scrap value card**: the scrap value now sits under the piece panel as a card, with the
  gold icon and the material icons. Pick the pieces you mean to scrap: **Select pieces** (a click on a
  tile then selects it; Ctrl+click always does), **Select all shown**, **Select excluded**, **Clear** —
  the card prices your selection, or the filtered view when nothing is selected.

## [1.21.0] — 2026-10-30

- **Linux (AppImage)**: the app is now also published as an AppImage for Linux, next to the Windows
  installer. Native Steam with the game under Proton is supported: Settings › Setup tells you the
  launch option BepInEx needs (`WINEDLLOVERRIDES="winhttp=n,b" %command%`). Auto-update works when the
  AppImage sits in a writable folder; the Home card says otherwise. See the README for the steps.
- **Inventory › scrap value**: with a filter set, a line under the sort header says what the shown
  pieces would return in-game — gold if sold, gold and materials if dissolved (ranges when the game
  rolls them). Information only.
- **Presets › Local presets**: save a build from the Builder, or copy an in-game preset, as a local
  preset kept in the app; rename and delete them from the Presets tab.

## [1.20.0] — 2026-10-29

_Nothing yet — user-facing notes for the next release go here._

## [1.19.2] — 2026-10-29

_Nothing yet — user-facing notes for the next release go here._

## [1.19.1] — 2026-10-29

- **Builder › filter presets**: one damaged entry in a restored backup no longer hides every other
  preset (and no longer gets them overwritten at the next save).
- **Settings › Backup** and **Home › Export roster**: the file name carries your local date, not
  the UTC one (an export just after midnight was dated the day before).
- **Home → Inventory**: clicking a quality tier, slot or set on Home opens the Inventory filtered on
  it again, whatever sub-tab you had left it on.
- **Inventory › Filter › Presets**: a preset holding a slot of another sub-tab switches the view to
  **All** so its slot chip shows; a selected value no piece of the view carries stays in the modal,
  dimmed, so you can remove it; **Load** keeps the search you typed.
- **Settings › Backup › Import**: the preset counts only include the presets that actually load.

## [1.19.0] — 2026-10-29

- **Inventory › Filter › Base rolls**: the operators read in words (at least, more than, exactly,
  at most, less than), a **not** box keeps the pieces that don't match (e.g. "not at least
  3/3/3/X"), and Talismans / EE no longer slip through.
- **Inventory › Filter**: new **+0 only**, **T0 only** and **Not reforged** boxes.
- **Inventory › Filter › Presets**: save your filters under a name and load them back in one
  click; a built-in **Scrap candidates** preset lists the 5★ / 6★ pieces worth scrapping.
  Inventory presets are part of the Settings › Backup export.

## [1.18.0] — 2026-10-29

- **Inventory**: the gear grid scrolls on its own, the header stays put, and scrolling is smooth
  again on big inventories.
- **Inventory › Filter › Base rolls**: pick an operator (≥, >, =, ≤, <) and use X for a free line;
  every line must match (e.g. "< 2/2/2/2" never shows a 3 or a 4, "≥ 4/3/X/X" for the keepers).

## [1.17.0] — 2026-10-28

- **Dissolving a piece in-game now removes it from the app live**; update the capture plugin
  (0.5.1): Settings › Setup › **Update plugin** with the game closed.
- **Inventory › Filter › Base rolls**: filter pieces on the initial tiers of their substats, best
  line first (e.g. "at least 3/3/3/0" for the keepers, "worse than 3/3/3/0" for the pieces to sell).

## [1.16.0] — 2026-10-28

- **Selling or locking a piece in-game now reaches the app live**: a sold piece leaves the
  inventory, a locked one shows the padlock within a few seconds. Update the capture plugin
  (0.5.0): Settings › Setup › **Update plugin** with the game closed.
- **Presets now have a priority rank and a lock, like heroes**: optimizing a preset never takes
  pieces from a higher-ranked or locked preset, and a locked preset's pieces are never proposed to
  any other solve. Rank and lock on each card of the Presets tab (new **Sort: Priority**); result
  cards say **from preset ‹name›** when a piece comes from another preset.

## [1.15.0] — 2026-10-23

- **Upgrades you do in-game — enhance, limit break, smelting, reset, merge, craft, dissolve — now
  reach the app live**: the inventory shows the new +N within a few seconds and the pieces eaten as
  fodder disappear, no lobby needed. Update the capture plugin (0.4.0): Settings › Setup ›
  **Update plugin** with the game closed.
- Electron 44 (Chromium and Node.js runtime update); no visible change expected.
- **Presets**: cards in the game's order, class filter and sort, Optimize → per hero, hero
  dropdown no longer hidden by the next card.
- **Presets: Optimize preset →** opens the Builder with the preset's weapon / accessory / talisman
  effects required and up to five priority substats from the outfit and outerpedia's reco.
- **Presets and Worklist use the whole window**; preset pieces laid out as in-game, with the
  reference hero's EE; a hero whose crit rate or penetration overshoots 100 % on a preset is flagged.
- **Builder: crit rate past 100 % shows its raw value (+N)** in the results and the stats panel.
- **Builder**: CP before / after at the top of « Current → Projected »; the « Upg » column is now
  **Swaps** (slots that change vs the current loadout, not upgrades to do); right-click a value in the
  results to set it as a **Min ≥ / Max ≤** threshold and solve again.
- **Builder**: the selected build's gear cards follow the in-game layout, like Builds and Presets.
- **Builder**: a **Compact result cards** setting (Settings › Solver) — set names, icon + value
  stats, one-line effects.

## [1.14.0] — 2026-10-22

- **Gems you socket or remove in-game, and substat changes, now reach the app live too** — the
  Worklist's gem lines tick themselves whichever socket the game used, and a reforged piece shows
  its new substats without going back to the lobby. Update the capture plugin (0.3.0):
  Settings › Setup › **Update plugin** with the game closed.
- **Builder › Mains: a main stat can now be excluded per slot** — e.g. rule out ATK talismans
  when a teammate already brings one. Click a main-stat icon to cycle allowed → excluded → off;
  saved filter presets keep the exclusions.

## [1.13.0] — 2026-10-22

- **The app now follows the gear you move in-game, live — no need to go back to the lobby.**
  Equip, swap or take off a piece in the hero screen and, within a few seconds, the inventory
  shows it on its new hero and the matching Worklist line turns **applied**. Needs the updated
  capture plugin: Settings › Setup › **Update plugin** with the game closed (it then shows
  "plugin 0.2.0 live" while the game runs).
- **Worklist: one entry per hero** — queuing a new build replaces the hero's previous one; the
  gems to socket on the Talisman / EE are listed too; a toast tells you when lines clear
  themselves as you move gear in-game.
- **Presets tab**: your in-game equipment presets, who wears them, a reference hero and the
  heroes you plan to share the set with — with a warning when one of them loses too much
  versus their own build (threshold in Settings › Solver). It suggests the EE gems for each
  associated hero and queues the outfit to the Worklist; scores survive a relaunch (the
  priority of the hero's latest saved build is used), and the groups are part of the backup.

## [1.12.0] — 2026-10-22

- **Per-turn damage columns (DmgS / McdS) now use the hero's cooldown rotation**: the
  average skill factor per turn when the hero casts its strongest ready skill every turn
  (S3, then S2, then S1), instead of repeating its best hit. Dmg and Mcd still show the best
  hit. The column tooltip gives the rotation (e.g. "S3 ×1, S2 ×2, S1 ×1 over 4 turns"); a
  single hero's build ranking does not change.

## [1.11.1] — 2026-10-20

- **Game data 1.11.500 (patch of 2026-10-20, client 1.4.19).** Tamamo-no-Mae's rework is in:
  her 8th skill at level 2 now adds +100 % Effectiveness rate to the sheet, her best-skill
  damage (S3) goes up, and her Exclusive Equipment's tier-2 passive is the new one (Unbuffable
  on all enemies with Bite 'Em, Kitsu!). Delta's Gentle Moon Bunny costume and Origin Hard
  stay on the wiki side; no other hero's numbers move. Settings → Data shows client 1.4.19.

## [1.11.0] — 2026-10-19

- **Speed 4-piece follows the game.** The Speed set's % bonus is now computed on base + evolution
  + awakening speed only, as the game does — not on the +10 SPD some heroes get from their 8th
  skill. Heroes like Claire, Faenan or Delta show 2–3 SPD less in a 4-piece Speed set than before;
  that is the number you see in game, not a bug.
- **Crit Chance stops at 100 %.** The sheet, the filters and the "Crit DMG per 1 %" panel read the
  capped value; the solver still sees the raw total when it decides whether crit gems are wasted.
- **CP matches the game to the point.** CP is now computed with the game's own single-precision
  arithmetic, so the occasional ±1 difference against the in-game number is gone. Saved builds
  may shift by 1 when re-opened.
- **Weapon and accessory uniques count.** Phantasm Necrosis (−30 % SPD) and Briareos's Ambition
  (+20 % to +40 % RES by breakthrough) now enter the sheet and the CP, so "Max CP" no longer
  elects that weapon by mistake.
- **Core Fusion passive at your fusion tier.** A Core Fusion hero gets the core passive of the
  tier you actually reached (Notia's +50 % EFF only at fusion 5, not from fusion 1), and the
  core's speed bonus is applied as a rate on the whole speed, like the game — Snow's speed moves
  by 1 at some levels, and gear speed now benefits from it.
- **Set combat effects are shown.** Sets whose bonus only acts in battle (Pulverization, Weakness,
  Immunity, Revenge…) show a "combat" badge next to the description, in gear details and in the
  build's Effects panel, listing the actual values. They are never added to the sheet or the CP.
- **Data refresh.** Pulverization's 4-piece at tier 4 is now 50 % (it read 70 %), so the full set
  totals 120 % with the 2-piece. Best-skill damage updated: Sterope's S1 at burst 3, Regina and
  Luna without burst, Dahlia on S1, Saeran's combat form — the Dmg column of these heroes changes.
- **"Maxed only" means each piece's own ceiling.** A 5★ piece at +10 R5, or a non-Unique 6★ at
  +10 R6, is already maxed and stays in a +10R6 / +15R9 "Maxed only" solve instead of being dropped.
- **Gems picked by real CP gain.** In SOLVE CP without a priority, each gem slot takes the gem
  that raises the CP the most, re-evaluated after each pick (crit cap included), instead of a
  fixed stat order — builds reach the CP they should.
- **Stable ranking.** Ties between builds are broken the same way every time, whatever the number
  of workers; the Score keeps its decimals internally and is rounded only on screen.
- **Talisman variants.** A worker no longer fills its top results with the same six pieces under
  different talismans; distinct builds survive to the final list.
- **Clearer empty results.** With "Allow broken sets" off, a solve that finds no armor combination
  completing its sets says so and suggests raising Top %. A client-side Filter that hides every
  build shows "No build passes the current filter." A hero without an Exclusive Equipment is no
  longer blamed for an empty pool. A worker crash shows its error alone, without a partial table.
- **Builder fixes.** SOLVE CP with a priority keeps your currently equipped piece in the running
  (it could drop below the worn CP); a recommended build on an excluded set un-excludes it; a
  recommended talisman matches every piece of its family; the "N slots change" header updates after
  Equip; a fused hero shows its fused portrait and name in the hero picker.
- **Advices (Builds).** A 3/4 set now tells you when a free matching piece sits in your inventory
  ("a free Boots of this set is in your inventory"), and worn pieces of poor quality are listed.
- **Builds tab.** Reset keeps your sort order; stat locks saved by older versions for Crit Chance,
  Crit DMG, RES and DMG reduction are read again.
- **Inventory search is faster.** Typing in the search box no longer re-scores every piece on
  each keystroke; gear quality is computed once per import.
- **Game data update is all-or-nothing.** Every table (20 now) is downloaded and checked before
  anything is written; a bad download or a failed write keeps your current data and tells you why.
  Settings → Data shows the game version next to the data hash.
- **After a patch.** Presets and per-hero filters that still named a set or an effect the game
  removed are pruned when the data changes, so they no longer silently return "no builds". Your
  saved builds are untouched.
- **Images refresh.** Cached icons older than a week are re-checked against the server in the
  background; nothing waits on it.
- **Steam capture.** Captured files are written in the order they arrive; the roster re-imports
  when your characters, geas or archive change, not only your inventory; a PvP opponent's geas can
  no longer overwrite yours. Wipe captured data is refused while the game is running, and Settings
  → Steam shows the client build the data was read from and warns when yours differs.
- **Settings without pop-ups.** Export, import, sync, plugin removal and wipe report in the status
  bar instead of blocking dialogs; destructive buttons ask to "Click again to confirm". The worker
  count is capped to your CPU cores everywhere.
- **Game rules read from the data.** Gem slots, reforge caps and budgets and evolution levels now
  come from the synced game data instead of being hard-coded, so a balance change reaches the app
  with a data update. Exclusive-equipment mains that only act in battle (Accuracy) are shown as
  combat-only instead of being dropped.
- **Small fixes.** A piece reserved in the Worklist for another hero is no longer offered as
  "free" in Advices; the "upg" column follows what you actually wear; Settings messages show in
  the dialog's footer; the "combat" badge tooltip in Builds can be hovered; Phantasm's −30 % SPD
  no longer counts as −30 flat in the Score pre-sort.
- **Under the hood.** Builder, Inventory, Home and Settings were split into smaller modules with no
  change in behaviour; dead code and unused data were removed.

## [1.10.0] — 2026-10-17

- **Emulator capture removed.** OUTERPLANE is on Steam, so the app now captures only through
  the Steam plugin; importing your files by hand still works. Settings → Setup no longer asks
  for a source, and an earlier "Emulator" choice simply reads as Steam.
- **Cleanup.** On first launch the app deletes the capture certificate it had generated for the
  emulator (private key included), the downloaded mitmproxy and its own emulator leftovers;
  your snapshots stay.
- **If you used an emulator:** the certificate the app had trusted there lived only until the
  instance restarted — restart it once and it's gone. The pushed files (`/sdcard/c8750f0d.0`,
  `/sdcard/bind_cert.sh`, `/sdcard/redir.sh`) can be deleted by hand, and you can turn the
  emulator's Root setting back off.

## [1.9.0] — 2026-10-16

- **Set bonuses follow the game's rule.** A set mixing Breakthrough 4 and lower pieces now
  gets the bonus the game gives: the 2-piece reads the level of your 2 best pieces, the
  4-piece the level of your 4 best (Attack 4/4/3: 35 %, not 30 %). Speed, Penetration and
  Bursting no longer stack their 2-piece on top of a lower-level 4-piece. The solver also
  stops discarding a better Breakthrough 4 piece in favour of a lower one of the same set.
- **Combat-effect sets no longer inflate CP.** Pulverization, Weakness, Augmentation and the
  Immunity 4-piece act in battle only; they no longer add stats to the sheet or the CP.
  The Mitigation set's Crit DMG Reduction is counted.
- **Fused heroes and stat rounding.** Core Fusion heroes are composed on their real character
  everywhere, and main stats round the way the game does.
- **Reforge projection.** Each piece is projected to its own ceiling, gems are filled with a
  stat your hero actually uses, and "+15R9 Maxed only" keeps a +10 talisman.
- **Builder and Worklist.** ΔCP says what it compares against; the Worklist keeps a hero's
  most recent build; the recommended talisman is shown as preferred; a Get preset that lands
  after you switched hero is ignored; a hero's filters and a cleared rank are remembered.
- **Emulator capture.** The capture certificate is now generated on your PC the first time you
  arm a capture and replaced in the emulator automatically — the installer no longer ships
  one. Settings → Data → Wipe captured data clears the whole capture folder; raw traffic is
  only kept with the new Settings → Debug option.
- **Steam capture.** Your account imports once at launch with no overlapping checks, and gear
  edits are refused while the plugin is live.
- **Startup and data.** The window opens before the data update, which only downloads when the
  data changed. If the data comes in a newer format than this version reads, the app keeps
  your current data and asks you to update. Backup import keeps your builds and presets, and a
  bad manual import file no longer breaks the import.

## [1.8.1] — 2026-10-08

- **Stat icons are back.** The stat icons (ATK, HP, Crit Chance…) had stopped loading after
  they moved on the image server — most visibly as broken images in Home → Gear breakdown →
  Talisman, and as missing icons next to stats everywhere else. They show again across the
  app: Home, Inventory, gear details, Builder, Builds and the worklist.

## [1.8.0] — 2026-09-05

- **Capture from the Steam client — no emulator, no root.** OUTERPLANE is on Steam now, and
  the app can read your account straight from that client: pick **Steam** as the capture
  source in Settings → Setup, click **Install plugin** once (a small BepInEx plugin goes into
  the game folder), then just play — your roster and gear import on their own when the lobby
  loads, no Arm / Disarm. The emulator pipeline stays available as the other source.
- **Element and class icons match the game again.** The Steam update changed the in-game
  icon set; Home, Inventory, Builds and the gear cards now use the new icons.
- **Damage column = your hero's strongest skill.** Builder's Dmg / DmgS (and the Mcd /
  McdS filters) now show the expected hit of the hero's best skill — S1, S2 or S3 at max
  level, burst states included — instead of a generic 100 % hit. Numbers are comparable
  across heroes; the ranking of builds for a given hero is unchanged. The column header
  shows which skill won (hover for the factor); heroes without skill data fall back to
  ×1 and say so. DoT-based kits are under-estimated (not modeled).

## [1.7.0] — 2026-08-13

- **Export your roster** — a new Export button next to the Roster heading on
  Home saves your hero progression as a JSON file: level, skill levels,
  affinity, transcendence, exclusive equipment and core fusion, one entry per
  hero you own. It's meant to be fed to planning tools; it contains no gear,
  stats or inventory.

## [1.6.0] — 2026-08-12

- **Game-data updates work again** — the app now pulls its game data from
  Outerpedia's new home, so new heroes and items show up automatically after
  a game patch (the old source had stopped receiving updates). This release
  ships with the latest data: Lambda, Homunculus Delta, Saeran and the new
  gear are all in.
- **Images load from Outerpedia's new image host** — icons and portraits keep
  working (and load a bit faster once cached).
- Update to this version to keep receiving game data — older versions are
  stuck on the old, frozen source.

## [1.5.6] — 2026-07-10

- **Fixed the first-capture mitmproxy download failing to install** — the
  downloaded archive was extracted with the wrong step and errored out right
  after the checksum passed ("Expand-Archive failed"). Capture now provisions
  mitmproxy correctly on a fresh machine.

## [1.5.5] — 2026-07-10

- **Smaller, cleaner installer** — the download is ~80 MB lighter, and it no
  longer bundles the mitmproxy tool that some antivirus programs mistook for
  unwanted software. The first time you run a capture, the app downloads
  mitmproxy from its official site (checksum-verified) into your app data. You
  need an internet connection for that first capture (already required for the
  game-data sync at launch).
- **Verify your download** — each release now publishes the installer's SHA-256
  so you can confirm the file is intact. The app still isn't code-signed, so
  Windows may warn on install — see the README for why and how to check the hash.

## [1.5.4] — 2026-07-05

- Renamed the "Effect Resistance" stat label to **Resilience**, matching the
  in-game name.

## [1.5.3] — 2026-07-03

- **Top % now defaults to 60** (was 30) — the search covers twice as many
  combinations out of the box, so the best builds show up without having to
  stack stat filters first. Set it to 100 for a fully exhaustive search.
- **Less talisman noise in the results** — the table no longer fills up with
  the same gear combo repeated across dozens of near-identical talismans: at
  most 3 talisman variants are kept per gear combo, freeing the list for
  genuinely different builds.

## [1.5.2] — 2026-07-03

- **The solver now respects your Worklist** — pieces already reserved by a queued
  build are treated as if equipped on that hero. Solving your next hero won't
  propose gear a higher-priority hero's pending build has claimed (same
  priority-rank rules as for actually-equipped gear).
- **"Maxed only" reworked** — it now means *no extrapolation*: the solver only
  uses pieces already at the selected reforge mode's investment level (or
  better), scored on their real rolls. Off: any piece as-is · +10R6: +10 with 6+
  reforges · +10R9: +10 with 9+ reforges · +15R9: +15 with 9+ reforges.
  Previously it always demanded +15, which wrongly excluded +10 endgame gear.
- Fixed the "≤ Lower" button wrapping onto two lines in the Options panel.

## [1.5.1] — 2026-07-03

_Nothing yet — user-facing notes for the next release go here._

## [1.5.0] — 2026-07-03

_Nothing yet — user-facing notes for the next release go here._

## [1.4.0] — 2026-07-02

- **Solver honours demanding stat minimums** — setting a high minimum (e.g. a
  steep Effectiveness or Speed floor) no longer returns "no builds" when a valid
  build actually exists. The pre-search filtering was dropping the very pieces
  needed to reach the floor; it now keeps them.
- **Clearer roster sort in Builds** — a "Sort: CP / Rank" selector makes both
  orderings explicit (CP was the default hidden behind a single toggle).

## [1.3.0] — 2026-06-30

- **Readable Worklist** — each pending gear change now shows the item's image,
  its stats, and where that piece currently lives (on which hero, or in your
  inventory). The item name alone wasn't enough to tell similar copies apart.
- **More reliable first capture** — capture now waits longer for the game to
  reach the lobby, so a slow first launch (patch + login) no longer times out.
- **Solve always starts on "Solve"** — the button no longer remembers a previous
  "Solve CP"; every session opens on the default mode.
- **Damage / +1% ties highlighted** — when several stats give the same damage
  gain, they're all highlighted, not just one.
