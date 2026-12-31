# Using the App

How to drive gear-solver day to day. New here? Start with [Getting Started](Getting-Started)
to import your account first.

The window has six tabs, in the order of a session — **Heroes**, **Optimizer**, **Presets**,
**Teams**, **Worklist**, **Gear** — plus a **Settings** modal. The header, top-right, holds:

- the **capture pill** — one word for where the capture stands (Checking… · Steam not found ·
  Plugin needed · Plugin update available · Game closed · Waiting for game · Live · Capture broken, when a game update stops the plugin from reading); hover it for
  the detail and the game folder;
- next to it, the one button that unblocks you, when there is one: **Install plugin** / **Update
  plugin** / **Launch game** (the same as in **Settings › Setup**);
- **Reload** (the round-arrow icon): re-imports the latest snapshot from disk;
- when an app update is waiting, a **vX ready** (or **vX available**) badge, whatever the tab;
  click it to open the update center in **Settings › Data & updates**;
- the **Settings** button (the sliders icon), which opens the Settings modal.

The app opens on **Heroes** the first time, then on the tab you last left. On the first launch,
before anything is captured, **Heroes** and **Gear** show the capture steps instead: "No account
captured yet", which step is next (in the capture pill's words), a **Step by step in Settings ›
Setup** link, and the install plugin → launch game → reach the lobby path. The install / launch
button itself is the header's (or Setup's).

---

## A typical session

1. Launch the app — with the game open or not.
2. The snapshot reloads itself: the latest capture imports on launch, and while the game runs
   every lobby load and every move you make in-game reaches the app within seconds. **Reload**
   re-reads it on demand.
3. On **Heroes**, click **Optimize →** on the hero to work on: the **Optimizer** opens on them,
   with the filters you left them with.
4. Set what you want, or let the reco do it: with no priority set, **Solve** takes the weights of
   the hero's Outerpedia reco; **Load reco** (Library) loads the whole reco (main stats, unique
   pieces, sets, priority); the **Priority** popover sets the weights by hand; **CP** needs none.
5. Add rules if you need them — **Sets**, **Unique gear**, **+15 passives**, **Stat filters**…
6. Click **Solve**.
7. Read: click a row of the table; **Current → Projected** shows the stat change, the line above
   the cards gives **ΔCP**, the cards show the pieces.
8. **+ Worklist** to queue the changes, or **Apply to snapshot** (game closed) to rewrite your
   local snapshot only — nothing is ever sent to the game.
9. Make the changes in-game, from the **Worklist** tab.
10. The Worklist cleans itself: the lines you did leave on the next capture (or as soon as the
    app sees the move, with the game open), and a notice says so.

---

## Heroes — your roster

Two views: **Progress** (opened first) and **Stats and gear**.

### Progress

Where each hero stands against the maximum, read from your capture: level, skills (or the Core
Fusion tier), affinity, transcendence and Exclusive Equipment. The heroes of your presets come
first, in rank order, then the others, the closest to done first. Click a hero to see each step
and what it still costs.

- Under each hero, only what is **left to raise**, in words (Level, Skills, Affinity, Gift, EE,
  Transcend): green when your stock covers it, orange when it almost does, plain otherwise. The
  legend is above the list. Something the app can't read in your stock (hero pieces, for instance)
  is marked **?** in the hero's panel, which shows what is left first and what is maxed at the bottom.
- **To farm** — what you need, have and miss, for the **Presets** heroes or for **All followed**.
  The stock goes to the heroes in the list's order: what one takes is gone for the next.
- **Chests** — the ones where you pick the content are counted. For the random ones, only what
  they always give, like gold, is counted; they are listed under the table.
- **Heroes followed** — click the count at the top right, or open **Settings › Presets & heroes**: a switch
  per rarity (1★, 2★, 3★), then hero by hero.

### Stats and gear

One card per **equipped** hero, showing their **composed final stats** — computed exactly the
way the game does (validated to match the in-game character sheet) — their **CP**, and the
in-game preset they wear when their loadout matches one (EE aside).

- **Rank** — the roster is in rank order by default (1 = most important); a ranked hero's card shows
  **Rank n** under the portrait. Ranks aren't set here: they come from the presets. The heroes who are the
  **reference** of a ranked preset are ranked in the order of their best such preset (preset ranks
  1, 2, 5 give hero ranks 1, 2, 3); every other hero is unranked = lowest. Set them in **Presets › Re-optimize
  order**. The rank is what the Optimizer's **Equipped items ≤ Lower** reads: a hero only takes pieces
  from heroes ranked below them, so a ranked hero may take the pieces of every unranked one, and two
  unranked heroes take nothing from each other.
- **Advice** — each card auto-flags notable things: missing gear, a lone set piece (no bonus),
  3/4 of a set (one piece away from the 4-pc — and when a free piece of that set for the missing
  slot sits in your inventory, not reserved in the Worklist for another hero, it says so),
  **wasted caps** (crit rate or penetration over 100%), **empty gem slots** on the Talisman / EE,
  **upgrade headroom** (pieces with unused reforges, 6★ pieces not yet ascended) and
  **poor-quality** pieces (Gear's quality tier).
- **Inspect a piece** — hover an equipped piece to see the same piece card as in Gear.
- **Optimize →** — opens the **Optimizer** on that hero.
- **Roster filters** — **Search hero…** (the same search as every hero picker: the name shown,
  nickname, base name or id; "fusion" finds the Core Fusion heroes), element and class chips,
  **Sort** by **Rank** (the default: rank 1 first, unranked last, then CP) or by **CP**, and
  **Reset** (clears the search and the chips, keeps the sort). They stay when you switch tabs and
  reset on the next launch. (A lock-state pill
  also appears if you enable the stat-lock tooling in **Settings › Advanced**.)
- **Notes** — jot a per-hero note (kept across relaunches).

---

## Optimizer — optimize a hero

The heart of the app: pick a hero and it searches *your* gear for the best combinations. The
layout: one row of controls at the top (**More** opens a second one), the results table under it,
the selected build's piece cards under the table, a column of panels on the right and a status
footer at the bottom. Each hero keeps their own filters (priority, sets, mains, effects, bands,
options, reforge mode), saved as you change them and kept across relaunches.

### Toolbar, first row: hero and Solve

- **Hero** — the portrait, then the picker: type in **Search hero…** (name shown, nickname, base
  name or id; "fusion" finds the Core Fusion heroes), ↑/↓ then Enter or a click. The list follows
  your hero **Rank** (rank 1 first, unranked last, then capture order) — the same list, search
  and order as in **Don't take from…** and the Presets tab's **Reference** / **Associated**
  pickers.
- **Score | CP** — the mode, next to the **Solve** button (picking one doesn't start a solve;
  back to Score on each launch).
  - **Score** maximizes a **Score** weighted by the hero's substat **priority**. Use it when you
    know which stats you want.
  - **CP** maximizes the in-game **Combat Power** number. One objective, no tuning needed.
- **Solve** — runs the mode shown. In **Score** with no priority set, it first loads the hero's
  Outerpedia reco (the button reads **Loading reco…**) and takes its weights (only its priority,
  from its first build); the priority then stays with the hero like one you set. If the hero has
  no reco (or it can't be loaded), that solve goes by Combat Power instead and a toast says so.
- **Cancel** — the Solve button turns into **Cancel** while a solve runs. You usually get no
  partial results — only work chunks that had already fully finished are kept (most cancels
  happen mid-chunk, so typically none).
- **Filter results** — shown after a solve: re-applies the **Stat filters** and **Ratings** bands to the
  results you already have, without solving again (instant). **✕** next to it shows every result
  again, the selected build staying selected.

### The priority banner

Under the first row, while the hero has no priority of their own, a banner says what Solve will
do: "No priority set — Solve will use the outerpedia reco's weights" (or, for a hero without a
reco, "— Solve will use Combat Power"), with **Load reco** (the whole reco, as in the Library),
**Set priority** (opens the **Priority** popover) and **Use CP** (switches to CP and solves).
Once Solve has set the reco's weights, it reads **Priority from outerpedia reco · Edit · Clear**
until you change them (**Clear** puts every weight back to 0).

### Toolbar, second row: More

**More**, at the right end of the first row, opens and closes this row; it stays the way you left it. Closed,
**Also set: …** says what is set in it. It holds **Options**, **Reforge**, **Maxed only**, **Transistone potential**,
**Ratings**, **Empty slots**, **Target**, **Context** and **Reset filters**.

- **Reforge** — four modes: **Off** / **+10R6** (preview pieces at +10, not ascended — 6
  reforge ticks) / **+10R9** (preview at +10 ascended — 9 ticks, same main stat as +10R6, no
  Singularity passive) / **+15R9** (preview at +15 fully ascended — 9 ticks plus the
  Singularity passive). Lets you compare builds as if the gear were maxed — each piece up to
  its own ceiling: a piece under 6★, or a 6★ that isn't Unique, stops at +10 with its own
  number of reforges and no Singularity passive, whatever the mode. The default for a hero's
  first solve is set in **Settings › Solver**, **+10R6** out of the box; the mode you pick for a
  hero stays with their filters.
- **Maxed only** — no extrapolation: only pieces **already at their own ceiling in the reforge
  mode (or better)**, scored on their real rolls (no projection). Off: any piece as-is ·
  +10R6: +10 with ≥ 6 reforges done · +10R9: +10 with ≥ 9 reforges · +15R9: +15 with ≥ 9
  reforges (the talisman, which stops at +10, only needs +10; a piece that can't ascend only
  needs +10 and its own reforges — a 5★ at +10 with 5 reforges counts as maxed). Use it to
  answer "what's my best build with zero further investment?".
- **Transistone potential** — on a 6★ Legendary with no tier-4 substat, a Transistone can
  reroll one line up to tier 4 (a 5 % draw per pass, reforges kept); a piece already holding a
  tier-4 line can't get a second one but can still raise a line to tier 3 (a 3/3/3/3 can become
  4/3/3/3, a 4/4/3/2 can become 4/4/3/3). This toggle previews the best case: the hero's
  highest-priority line (else the largest roll) raised that far, marked `T+n` on the result
  cards. Works with or without a reforge mode; ignored under **Maxed only**. The default for a
  hero's first solve is set in **Settings › Solver**, off out of the box; the choice you make for
  a hero stays with their filters.
- **Gems**, at the bottom of **Empty slots** — tick it to solve without any gem: neither those socketed on the Talisman
  and the EE nor those you own count, both pieces stay. Stats, Score and CP are then the gear's alone, the result says
  « No gems counted » and **+ Worklist** asks for no gem. ΔCP still compares with your equipped gear and its gems.
- **Empty slots** — click the slots this hero leaves empty in every build, laid out like the game's
  equipment screen (Weapon, EE, Reactor, Helmet, Armor / Accessory, Talisman, Module, Gloves,
  Boots; a slot left empty shows red): for a hero meant to fall early in a fight,
  whose gear does more on the others. The sets count on the remaining pieces (three armor
  pieces can still make a 2-piece set, not a 4-piece one), and the result card says « Helmet
  left empty ». **Apply to snapshot** and **+ Worklist** take off what the hero wears there (a
  « take off » line in the Worklist). Kept per hero with their filters, and per member in a
  team.
- **Target** — the boss this build is for. **World Boss**: pick the league and phase, and the rank reached. **Guild
  Raid**: the main boss or a sub-boss, the stage, and the Geas taken against the main boss (only those that change the
  damage are listed). Unless you pick, it is the last phase of the hardest league, or the main boss, at the highest rank
  or stage; a member given per class or element (« per Striker in the team ») is counted from the team, or typed without
  one. The +15 passives of Dimensional Singularity do nothing there. **Dimensional Singularity**: the boss and the EX Buff you fight it with
  (★ = the boss's own; a green one boosts this hero; **None** = up to rank SSS). **Damage**, **DPS**,
  **Max crit**, **Max crit DPS** and **Damage (HP)** are then counted against that boss: its DEF and damage reduction, the
  element, the EX Buff, and the +15 passives that work there (DMG in Dimensional Singularity, its
  Ultimate one, DMG against the boss's element), marked **+15** on the damage. Under **In this
  fight**, tick what applies (boss enraged, broken, a debuff on it, a state this hero's own skills or EE ask for, the Quirk Infusion of the day…). For a hero who transforms, **Form rated** picks which form the damage is
  counted for; its name is on the damage columns. A bonus per ally missing (Demiurge Luna transformed) asks how many are, 0 to 3, empty places included. A bonus per buff or debuff (on the hero, the team or the boss) asks how many there are: count the game's buffs, not the icons. The debuffs the attack puts on before it hits and the buff every Dimensional Singularity boss always has are added for you. The Chaos Module's damage counts, except fixed damage and
  Dual Attack damage, as the panel reminds you. The unique effects of weapons and accessories count: always-on ones by themselves (Thumping Odyssey…); under **Weapon and accessory effects**, tick a state or a named effect (Increased Attack, Marked…), or type stacks, Health missing or buffs, for the pieces this hero's class can wear. A named effect counts once, even on two pieces. What a piece gives the other members only isn't counted, and the panel says so. In a team, the conditions on its
  members are checked for you, and a team placed at a boss gives it to its members. The results come
  sorted by damage, and say which boss they are counted against. A minimum on a damage rating is
  compared with those numbers, usually much lower: lower an old one, or it may leave no build. Stats, CP, Score and EHP don't
  change, and damage taken isn't counted. Use the numbers to compare builds: they haven't all been
  checked in battle.

### The filter popovers

The buttons on the right of the first row, on one line (below the hero in a narrow window) —
**Stat filters**, **Priority**, **Sets**, **Unique gear**, **+15 passives**, **Chaos** — and
**Options** and **Ratings**, on the second row, open one popover each; the number on a button
is how many rules it holds. Esc or a click outside closes it.

- **Priority** — a slider per stat (−1 to 3): higher = the solver values it more; **(clear)**
  puts them all back to 0. Under the sliders, **Top %**: a speed / quality dial (5 to 100, 100 =
  search everything). Lower = faster but may skip the absolute-best build — a warning above the
  table says when a search would take minutes. When pieces are left out, **Solve** searches a second
  time with the pieces that do most for what the hero is built for: the preset's or the team member's
  **Pick**, else Damage for a Striker, Ranger or Mage, EHP for a Defender (a Healer keeps one search).
  A hero who can't crit (a passive zeroes their crit for good — Rhona, K.Tamamo, G.Nella) gets
  their **CHC** and **CHD** sliders greyed: the score ignores them, crit gems aren't aimed for, and
  the popover says so. A stat filter you set on them still applies.
- **Sets** — two modes. **Require**: click an armor-set icon to cycle off → 2pc → 4pc → off in
  the active plan; a plan is an AND group (2pc A + 2pc B), **+ OR** adds an alternative plan, and
  a build matches if any plan holds (the **Match:** line spells it out). Steps your gear can't form
  are skipped. **Exclude**: click a set to keep it out of every build, whatever the plans. Pair a
  required set with **Allow broken sets** (Options) to still let the remaining slots be anything.
- **Unique gear** — the Weapon, the Accessory and the Talisman in three columns, for the hero's
  class (named in the title). At the top of each column, its **main stats**: click one to cycle
  off → wanted → excluded. Wanted = the mains you'll accept for that slot (several = any of them);
  excluded = never use a piece with that main — e.g. rule out ATK talismans when a teammate already
  brings one (talisman mains are shared by the team and don't stack). A main none of your pieces
  has is greyed; one still picked (from a filter preset, say) shows amber: a click drops it. Below, **every unique piece** the class can wear, in the game's order: click one to
  cycle off → required → excluded (several required = any of them; a talisman counts with all its
  stars, and a filter preset that picked only one star counts for all of them; hover a piece to
  see the other names its lower stars carry). The pieces you can use come first; then, greyed, the ones you own only with another
  main stat (« Owned, not with ATK% »), then the ones you don't own. Picking a main stat re-sorts
  the list. A piece you picked that you can no longer use shows amber: a click drops it. A
  talisman advised by **Load reco** shows violet (*preferred*): used if you own one (any star of
  the same family), otherwise any talisman is. **Clear** empties the panel.
- **+15 passives** — every Singularity passive a +15 piece can roll, as a grid: one line per kind
  (**All targets**, **In Singularity**, **Singularity Ult**, then **vs Earth** … **vs Dark** last), one column
  per group, **Weapon**, **Accessory** and **Armor** (the four armor pieces together). A kind sits
  on the same line in every column: **DMG+** on a weapon or accessory, **DMG−** on armor (armor
  can't roll the Ultimate one: a dash). A passive none of your pieces carries is greyed and can't
  be clicked; hovering it says so. Click one to cycle off → required → excluded. A required
  passive gets its minimum grade beside it (**≥C** at first, in the color a piece's card shows the
  letter in): left click one grade up, right click one down, from C (any grade) to S+; only the
  pieces carrying the passive at that grade or better stay, e.g. **In Singularity** required on
  the weapon at **≥A** keeps the weapons with DS DMG+ in A, S or S+. A pick kept by a filter
  preset on a passive you no longer own shows amber: a click drops it. Several required passives in a
  group = any of them. A piece without a passive (below +15) is dropped as soon as its group has
  a required one — the filter never guesses the passive a piece would roll at +15 — and an
  excluded passive drops the pieces carrying it at any grade. When a slot ends up empty, the
  footer names the pieces the passive filter dropped. A required passive also **counts**: asking
  for DS DMG+ (or vs Fire DMG+, DMG-…) means building for that content, so the value of the
  passive each piece carries goes into **DMG UP%** (weapon, accessory) or **DMG RED%** (armor) —
  and into the ratings and stat filters. The cell then shows a small cyan **+15**; hover it for
  the passives counted. With a **Target**, the passives that work on the boss count in its damage
  instead of **DMG UP%**, and one against another element still picks the pieces but adds nothing.
- **Chaos** — the Chaos Reactor and Module the solve puts on the hero, for the hero's class (named
  in the title), as two lists: **Reactor lines** (ATK%, C.DMG, DMG+ vs element…) and **Module
  effects** (the effects of the class, in the game's words). Tick what you want and drag the ⠿
  handle to order it by preference, first = best (↑ / ↓ on the handle work too; dropping an
  unticked line among the ticked ones ticks it there). The number beside a ticked line is its
  place, as the solver weighs it: the owned reactor whose lines best fill the places wins (place 1
  weighs 3, place 2 weighs 2, the others 1); lines a reco set on the same level share a number and
  weigh the same, and a line you don't own takes no place. For the module, the solver takes the
  module carrying the first effect you own, at its best level. The letter on the right is the best rank you own (SSS to E);
  what you don't own sits at the end, greyed, and can't be moved. Something you ticked that you
  don't own (from a reco, or another class's effect) shows amber: untick it to drop it. **Load
  reco** in the panel fills it from the hero's reco (its Chaos part only; the Library's Load reco
  still loads everything). **Clear** empties it: the solver then wears the reactor that scores best
  and the module of best level.
- **Stat filters** — min / max on any final stat (e.g. SPD ≥ 200). Gems: a stat filter's minimum
  is served before the priority — a build short of it gets that stat's gems first, the priority
  fills the remaining slots; a build that only passes with its socketed gems keeps them (its
  cards then show the pieces' own gems).
- **Ratings** — the same on the computed ratings (CP, HP × SPD, EHP, EHP × SPD, Damage, DPS, Max crit, Max crit DPS,
  Damage (HP)), on **Score** and on **Swaps** — hover a name for what it measures.
- **Options** — **Equipped items**, which gear worn by *other* heroes the solver may take:
  **None** (only the hero's own gear + free gear), **≤ Lower** (default — also gear on heroes
  ranked strictly lower, the ranks coming from the presets; with no ranks set this falls back to own +
  free gear) or
  **All** (any equipped gear). Pieces **reserved by a Worklist entry** count as worn by the
  queued hero, so solving your next hero respects what earlier queued builds already took
  (under **All**, reservations are ignored like equipment is). Opened from a team member
  (**Teams** tab), the scope is pinned to **All** and greyed out (hover it for why). **Keep current** keeps the slots
  the hero already wears (gems are still re-allocated). **Allow broken sets** (on by default):
  off, every armor piece must complete a 2pc / 4pc. **Min quality** drops pieces below a
  quality tier (Talisman / EE are always kept). **Don't take from…** keeps the gear worn by the
  heroes you tick out of the solve (same hero list and search as the hero picker; the button
  shows how many are ticked, ✕ clears them).

Pieces you marked **Never use** (in Gear, or on a result card) never enter a solve.

**Reset filters**, at the right end of the second row, puts every filter back to the defaults (the
reforge mode and Transistone potential of **Settings › Solver**).

### The results table

- One row per build, each column shaded in green: the greener, the higher in its column (**Settings › Display** turns it
  off): sets, the stats, the ratings, **Score**, **Swaps** (how many slots change vs the
  hero's loadout — not upgrades to do) and **to do** (how many of the six gear pieces still have
  to be enhanced, reforged or ascended to reach the build in the solve's reforge mode — talisman
  and EE not counted; 0 = the build is reached as is; hover for the detail, e.g. *3 pieces — 2 to
  enhance (+10 → +15), 5 reforges, 1 to ascend*; hidden with reforge **Off**). The first row is
  selected after a solve.
- Besides the best Scores, a **Score** solve lists the 100 best builds of each rating column (HP × SPD, EHP,
  EHP × SPD, Damage, DPS): sort on one to see the best the search found for it. For the column the hero is
  judged on (Damage for Strikers, Rangers and Mages, EHP for Defenders, or the **Pick** of the preset or team
  member), the best builds also get the gems that raise it, within your filters: the same pieces can then show
  up twice, with the gems of your priority and with those (a small gem beside the row's sets; the line above the table says which column they were picked for).
- Click a column header to sort; **right-click** a header (or the **columns** button) to show or
  hide columns. **Right-click a value** (a stat, a rating or CP) → **Min ≥** / **Max ≤** that value:
  the bound lands in the filter popovers and the solve re-runs, the row you clicked kept in the results
  (a SOLVE you run again later with the same bound may drop it at Top % below 100).
- **Compare two builds** — right-click a row → **Pin for compare** (a pin in its first cell; one pin at
  a time, the same entry on the pinned row unpins it). A **Compare** panel opens above the piece
  cards: the pinned build on the left, the selected row on the right — or the hero's current
  loadout (gear as captured) with **vs loadout**, or when no row is selected. Every stat, Score, CP
  when known and the table's ratings, with the change (green better, red worse); each side's eight
  slots as tiles, the pieces that differ outlined, the identical ones dimmed; and a line
  "N pieces differ, M swaps vs loadout" (M: the right-hand build's swaps, the pinned one's against
  the loadout). The tiles follow **Compact result cards**. × closes the panel and unpins; the next
  solve drops the pin.
- **ATK @50%**, **DEF @50%**, **SPD @50%** — Revenge (4pc), Patience (4pc) and Swiftness (2pc) grow with
  the hero's missing HP. When a result carries one of them, a column next to its stat shows that stat
  with the hero at 50% HP (— on the rows without the set). The Score, the sort, the Min / Max filters
  and CP read the normal stat, as the game's stat sheet does.
- **height**, above the table, sets how many rows show before it scrolls (5 to 15; the same value
  as **Settings › Display › Result rows**).
- A crit rate past the in-game 100 % cap shows as **100% ⁺42** (the overflow in amber; hover for
  the raw value and how much is wasted past the 2 % buffer), and the column shades and sorts on
  the raw value — the **Current → Projected** panel shows it the same way.
- No result? The table says why: which slot dropped to zero pieces after the filters (and how
  many a main exclusion removed), or that **Allow broken sets** off rejected every armor
  combination.

### The right column

Each panel folds onto its title with the ▾ before its name (**Fold all** at the top folds them all),
and **Hide ›** hides the whole column behind a thin « Panels » strip on the right edge: its width
goes to the result cards, which then fit the game's two rows of five on a wide window. Both
choices are kept from one launch to the next.

- **Current → Projected** — the hero's stats and CP with their loadout today, next to the
  selected build's, with the signed change per stat.
- **Effects** — the selected build's weapon / accessory passives and set bonuses.
- **Sub tick value** (is a flat or a % substat tick worth more for this hero?) and **Damage /
  +1%** (which stat gives the most damage per +1% — ATK / DEF / HP vs Crit Damage vs DMG
  increase).
- **Library**, for the hero on screen:
  - **Load reco** — loads the hero's Outerpedia reco into the filters (mains, sets, effects,
    priority); when the reco has several builds, you pick one.
  - **Save build + filter set** — keeps the selected build under a name you type, and the filters
    that produced it as a **filter set** under the same name.
  - **Save as local preset…** — type a name (12 characters max) and **Save**: the selected build's
    7 pieces (the EE left out) become a **local preset** on the Presets tab, with this hero as its
    reference. Nothing is sent to the game.
  - When the Optimizer was opened by **Optimize preset →**, a line says which preset is being
    optimized and what it keeps out.
- **Saved builds** — click one to load it back into the table and the cards (a solve still running is
  cancelled); ✕ deletes it.
- **Filter sets** — click one to load it into the popovers (switch between, say, a crit build
  and a tank build without re-clicking every chip); ✕ deletes it.

### The selected build

Above the cards (and the **Compare** panel, when a build is pinned), a line sums up the selected build: **N slots change** and **ΔCP** against the
hero's loadout (outside **Off**, "ΔCP +X vs equipped (build at +10R6)": the build is counted in the
reforge mode, your loadout as it is now). Then two ways out:

- **+ Worklist** — queues the build's changes (the pieces, and the gems to socket on its
  Talisman / EE) on the **Worklist** tab, to do in-game. One entry per hero: if the hero is
  already queued, the button reads **Replace in worklist** and the new build replaces the old one.
- **Use for team** — only when the Optimizer was opened from a team member (**Teams** tab):
  retains the build for that member and goes back to **Teams** (also on a row's right-click menu).
- **Apply to snapshot** — applies the build's pieces to the hero in your captured snapshot. A
  confirmation says how many pieces move (and how many are taken off other heroes); on **Apply**
  it rewrites the snapshot and re-imports. Only the local capture changes, never the game: equip
  the pieces in-game yourself. Greyed out while the game runs with the capture plugin loaded
  (hover it for the reason: in-game moves already reach the app on their own).

### The piece cards

One card per slot, laid out like the game's equipment screen (Weapon, EE, Helmet, Armor /
Accessory, Talisman, Gloves, Boots). Each card is a denser take on the Gear tab's piece card: the
name with **Never use** at its top right, then the piece icon with, beside it, the main stat(s) (no
rarity, slot or « Striker Exclusive » written out: the frame and the name's color give the rarity,
the icon and the card's place the slot), the substats, then quality
and the Singularity +15 effect on one line (« 14/20 →17 Exc. » at the left, the effect as grade +
short label + value at the right, details on hover, no quality bar). The weapon / accessory passive
and the set bonuses aren't there: the **Effects** panel lists them for the whole build. On top:

- the **recommended gem allocation** on the Talisman / EE (with a **swap** badge when it differs
  from what's socketed);
- with a reforge mode on, the **projected** stats, with the ticks the projection added (`+n`) and
  the Transistone line (`T+n`);
- who wears the piece now (another hero — applying takes it off them —, this hero, or free), the
  piece it replaces when the slot changes, and **preset ‹name›** under **Never use** when it sits
  in an in-game preset (the full names on hover when they don't fit);
- **Never use**, top right of the card, which keeps the piece out of every solve from now on
  (**Never used — click to allow** brings it back).
- **+N equivalent**, on the card's top edge, when you own other pieces identical to this one but
  for their gems (the same talisman at the same level with the same main, or the same piece with
  the same main, substats, reforges and +15 passive). The solver counts them once — one build
  instead of N with the same numbers — and shows the one this hero wears, else a free one, else
  the one of the lowest-ranked hero; hover the badge to see who holds the others.

**Why this piece?** Rest the pointer on a card for a moment (or move the keyboard focus onto it):
a popover tells what the piece brings **over the one the hero wears in that slot today**, in your
priority. The first line gives the score it adds (« +12.4 score vs the worn piece »); a negative
one (« −3.1 score — kept for its set / effect ») means the solver kept the piece for something the
score doesn't see — a set, a required effect, a main stat. Below, one row per weighted stat:
worn → this, the difference, its weight and its share of the score, then the total. Stats your
priority doesn't weight are summed up as « +N stats not weighted ». Both pieces are counted the way
the solve counted them (projected with a reforge mode on, the Talisman / EE with the build's gems);
set bonuses aren't, as they depend on the other pieces — the **Effects** panel shows them. A piece
the hero already wears just says « Already equipped ». The same in compact mode.

**Settings › Display › Compact result cards** shortens them: no piece icon (enhance, breakthrough
and stars next to the name), set names instead of piece names (« EE » for the exclusive), icon +
value stats with the substats two per row, gems as icons, one-line quality and effects (the
Singularity +15 bonus as grade + short label + value, e.g. « S+ DS DMG+ +12% » for DMG within
Dimensional Singularity or « vs Fire DMG- » for DMG taken from Fire targets; details on hover),
the talisman's passive moved to the hover text of its name, and a small **Never use** icon
at the top right instead of the button (**preset ‹name›** right under it). A slot
the build leaves empty says so on its card (« No weapon in this build »).

### The footer

Pinned at the bottom: per slot, how many pieces survive the filters out of how many you own;
**P** (combinations explored), **S** (combinations that passed the filters and got scored),
**Results**; while solving, **solving…** (and a line in amber when nothing passes your Mins yet and it tries again), then the last solve's duration; and the number of
**workers** searching in parallel (**Settings › Solver**).

---

## Presets — your in-game equipment presets

One card per equipment preset saved in-game, in the **same order as the game's preset editor**
(favorites first): its number, name and ★ (favorite), its class icon, its pieces laid out like
the game's equipment screen — Weapon, EE, Reactor, Helmet, Armor / Accessory, Talisman, Module,
Gloves, Boots — and
the heroes **currently wearing** it (**Worn by**: a loadout identical to the preset, EE aside). The
EE is never part of a preset — each hero keeps their own: its cell shows the reference hero's EE,
dimmed. On a wide window an open card shows the pieces on the left and the heroes on the right.
Hover a tile for its main stats, substats and set. Between the pieces and the heroes, three lines: **Substat rolls** (the
six pieces' rolled substat ticks out of 6 × 23 = 138, each piece ascended and fully reforged;
hover for the cap at the pieces' current investment), **+15 weapon, accessory** (the grade of their
+15 roll) and **+15 armor pieces** (helmet / armor / gloves / boots), **none** for a piece without a
+15 roll. Nothing is sent to the game.

- **One line per preset**, closed at first: its name, its hero and what they wear of it (**Equipped**,
  **2 of 9 pieces on**, **Worn by …**), its pieces, the result on its rule, and whether its gems are set.
  **Optimize** at the end of the line is **Optimize preset →** below; greyed, hover it for the reason. Click the
  line to open the card.
- **Class filter** — the cards always come in the game's order; the class chips show only the
  presets of the ticked classes (**Clear** resets them). A preset's class comes from its class-restricted weapon
  or accessory, else from its reference hero, its wearers or its associated heroes.
- **Expand all / Collapse all** — open or close every card at once (in-game and local, filtered or
  not). A card you open or close by hand afterwards keeps it until the next Expand all / Collapse
  all. The chips and the open cards stay when you switch tabs, and reset on the next
  launch.
- **Hero** — its reference: the hero the preset was built for (solve them in the Optimizer as usual). The
  picker (and the **Shared with** one) offers only the heroes of the preset's class, read from its class-restricted weapon and
  accessory (all heroes when neither is restricted, or they disagree); a reference of another class
  picked earlier stays, flagged (« … can't wear this preset's Striker weapon and accessory »), and
  Re-optimize presets leaves that preset as it is with the same reason. If a
  single hero wears the preset, they're proposed by default.
- **Shared with** — the associated heroes: those you plan to share the preset with (add with the picker, which leaves out
  those already on another preset; remove with ✕). They wear it as-is and adjust through their own EE gems.
- **EE gems** — the Talisman and its gems are part of the preset, but each hero keeps their own
  EE: the line lists the **EE gems** that score best for that hero with this preset (picked from
  every gem the presets ranked above don't hold, this preset's own Talisman and other heroes aside). A gem already in the right socket stays there.
  An **associated** hero's gems go first to what the preset asks: the CHC its reference hero reaches, then the stat minimums of
  the preset's filters that the EE can reach. **Still short** names what is missing. Re-optimize presets keeps these gems on **Apply**.
- **Scores** — for the reference and each associated hero: the preset's **Score** (with that
  hero's priority and the EE gems proposed for them — the score with the gems as socketed today
  is shown in brackets when it differs), **Damage** and **DPS** — hover each for what it measures.
  An associated hero also shows how much they lose versus their own best known build — their
  latest **saved build**, or their current loadout without one. Both sides are scored on their
  real rolls: the saved build is rebuilt from its pieces as they are in your capture today (not
  the projected stats it was solved with), with the gems it allocated; if one of its pieces is
  gone (sold, dissolved), the current loadout is the comparison instead. Past the loss set in
  **Settings › Presets & heroes** (15 % by default) the line turns orange: "Ame loses 23 % vs their saved build". The priority is the one set in the
  Optimizer for that hero — kept across relaunches, and a weight you change there counts here
  right away — else the one the hero's latest saved build was solved with ("priority from saved
  build"); a hero with neither gets no score — open them in the Optimizer and set one.
- **Overcap** — when the preset pushes a hero's **crit rate** past 102 % or their **penetration**
  past 100 %, the line shows a badge, the same as on the Heroes tab: "Crit rate 142% — 40% wasted
  over the 102% cap". From 10 points wasted the line turns orange; below, the badge alone. The
  badge's tooltip says when the proposed EE gems add to it.
- **+ Worklist** — on each hero's line: queues the preset's pieces that hero doesn't wear yet
  and the EE gems to socket as that hero's **Worklist** entry (replacing their previous one). A
  piece no longer in your inventory is left out, and the toast says so.
- **Optimize preset →** — on the reference hero's line: opens the Optimizer on that hero with the
  preset's weapon, accessory and talisman effects **required**, and up to five priority substats
  taken from what the preset already rolls and from Outerpedia's reco for the hero (its weapon
  and accessory main stats too). Before the Optimizer opens, the line offers the sets to
  require: the ones the preset already forms (checked) and those of Outerpedia's reco (unchecked).
  Several checked means any one of them; none checked leaves the sets open. Your stat bands and
  options stay as they were. The Optimizer's Library says where the substats come from; offline, or without a
  reco, they come from the preset alone. The filters and priority you then set are kept **for that
  preset**: opening it again brings them back, and optimizing the same hero on their own, in a team or
  on another preset doesn't change them. **Start over** replaces them with the preset's effects and
  sets and the reco.
- **Optimize →** — on an associated hero's line: opens the Optimizer on that hero, like on the
  Heroes tab.
- **Rank** — each preset has a **rank**, the order presets are processed in (1 = most
  important; unranked = lowest). By default it is the order of the cards, the game's: favorites
  first, then your own order. **Settings › Presets & heroes › Re-optimize order** lists the in-game presets by rank,
  with the hero Re-optimize would solve each for. Turn **Same order as the presets** off there to
  set another order: drag the ⠿ handle (or ↑ / ↓ on it) to reorder, ✕ to unrank. While the two
  orders differ, that pane and the Re-optimize window say so.
  **Optimize preset →** never takes a piece from a preset ranked above or equal to it, Chaos reactor and
  module included (unranked counts as lowest). A preset without a reactor or module of its own holds those its reference hero wears. **Gems** follow the same ranks, one copy
  at a time: a preset can take any gem but those a better-ranked preset holds (on its Talisman and on its heroes' EE: the ones the
  app keeps for it, else the socketed ones). The bag, free pieces and heroes in no preset are all on offer, whatever **Equipped
  items** says; **Never use** pieces and excluded heroes keep theirs. An EE used by two presets follows the better-ranked one. In the Optimizer, a proposed piece that sits in another preset says **preset ‹name›**
  under its card's **Never use**.
- **Warnings** — a piece no longer in your inventory (**missing**), or a piece that sits in
  **two** presets (**shared** — two presets can't be worn in the same fight), is marked on the
  piece and in the card's banner. A hero on several presets (reference or associated) is said there too, with the other presets. Empty presets are listed collapsed.
- **Local presets** — presets kept in GS only, to prepare a preset without touching the game:
  a name (12 characters, the in-game limit) and the 7 pieces, no EE. Make one from an Optimizer
  result (**Save as local preset…**, the Optimizer's hero as its reference) or with **Copy as
  local preset** on an in-game card (same pieces, the hero shown as reference, the name cut to 12
  characters). They're listed under the in-game presets, most recent first, on the same card
  with a **Local** badge: the pieces (a missing one is marked), the reference hero's line with
  their score and **Optimize →**. No rank, associated heroes, Worklist or **Optimize preset
  →**; **Rename** in place, **Delete** asks for one more click (**Delete?**). They keep no piece
  away from a solve, and the class filter applies to them too.
- **Re-optimize presets** (header) — solves again every in-game preset that has a reference hero
  (the one its card shows: the hero you picked, else its only current wearer), as **Optimize preset →** would (the outfit's weapon, accessory and Talisman
  effects required, its sets, the reco's main stats, priority from the outfit and the reco), with
  the hero's own Optimizer filters (stat filters, crit and speed included, and required +15
  passives) — or, on a preset you already tuned in the Optimizer, with the filters and priority you set
  there (its line says **Your filters**; **Start over** on the card goes back to the outfit and the reco) —, on today's stats: the pieces' current rolls, no reforge projection, and the best
  outfit on the rule read in real rolls. A preset at **100 % CHC** today (real rolls) keeps it: it is
  solved with CHC ≥ 100 % on top of those filters (not for a hero who can't crit), and with no outfit at
  100 % it has no new outfit, with the reason — unless a preset applied before it took one of its pieces:
  then it gets the best outfit left, and the window says the CHC was dropped. A preset with a **Rogue's
  Charm** or another talisman with the same effect (Sharp Adventurer's Talisman…) goes for 100 % CHC even when it is under it today (its Chain Points come from critical hits): an outfit that
  gets there is recommended even with less damage; with none, the window shows the best one without it and says so. A **minimum the preset
  doesn't reach today** is lowered to what it has (the window says which); the others stay. When nothing
  better comes out within the minimums, the window shows the best outfit without them and what it gives
  up (*+67% EHP, but SPD 183 (minimum 260)*): you can apply it, Skip stays the recommended button.
  The reactor's lines and the module's effect are written out on both sides, each with its rank: most module effects move no stat.
  When today's Reactor or Module holds more Astral Prisms than the new one, a line reminds you to move them in the game; the pick stays the same.
  The **Chaos reactor and module** are picked too, as in the Optimizer and under the same rules as the other
  pieces; *Before* counts the ones the preset holds, or the ones the hero wears when it holds none. Presets go by hero rank,
  then preset rank (**Settings › Presets & heroes**; a hero's rank is their best preset's place, so each hero's
  presets come together). Each preset gets the best result on its rule: **Best by** on
  the card, shown as soon as it has a reference (Damage, DPS, EHP, EHP × SPD or Score; by default the
  reference hero's class's — Striker, Ranger, Mage: Damage; Defender: EHP; Healer: Score).

  **One preset at a time.** A window opens on the first preset: its name, the reference hero (portrait
  at the top right), its rule; a sentence saying what changes; its outfit today and the new one side by side (one outfit when nothing changes), in the game's grid
  (5 × 2: Weapon, EE, Reactor, Helmet, Armor / Accessory, Talisman, Module, Gloves, Boots), the
  pieces that change highlighted (amber leaving, cyan coming); the stats below, each with its icon,
  before → after: the rule's value first, then the CP and the stats that move; the others unfold under them. **Apply** queues the new outfit in the Worklist at once and
  keeps its pieces for the presets after it; **Skip** leaves the preset as it is and keeps its pieces.
  **Change what it requires…** opens the Optimizer's Unique gear, Sets and Chaos panels on the preset at hand: pick another
  weapon, accessory, Talisman, set or Chaos effect, then **Solve again** — the pass stays where it is, and the outfit found shows even
  when it does worse than today's. **Back to its own filters** undoes it. On **Apply**, those filters become the preset's own:
  untick **On Apply, keep these filters for this preset's next solves** to use them this once (ticked again at the next preset).
  **Gems**: the window lists those of the new outfit. The game keeps none in a preset, so **Apply** makes the app
  remember them for that preset and its reference hero: its card shows them (*Gems kept for it*), scores the preset with them
  and **+ Worklist** queues them, and the next pass counts them in *Before*. They hold as long as the preset has the
  same Talisman and the hero the same EE; **Forget** on the card goes back to the gems as socketed.
  Then the next preset is solved. The recommended button is highlighted: Apply when the new outfit
  changes something and does no worse on the rule (and keeps 100 % CHC when the preset had it), Skip
  otherwise. A preset whose piece was taken by a preset you applied before it says so (*Lost its
  Weapon to ‹preset›*, the piece marked in red): Skip then leaves it without that piece. A second preset
  of a hero you already applied isn't solved and can only be skipped (the Worklist holds one entry per
  hero). The window shows the presets as they were when the pass started; Apply's Worklist entry is made
  against what the hero wears when you click it. A preset
  never takes a piece that a preset before it keeps (the new outfit you applied, or the one you
  skipped), that a preset ranked above holds (one without a reference hero, or one solved later, included), or that a Worklist entry holds for another hero. **Stop** ends the pass
  at once, the search in progress included; what you applied stays in the Worklist. A summary then lists every
  preset: applied, already worn, skipped, no outfit, or not reached. Nothing is written to the game:
  once the hero wears the new outfit, save the preset again in-game, or the next pass starts from the
  old one. Not while a team is being built or the Optimizer solves;
  with no preset to solve, the button is greyed and says why beside it.

---

## Teams — one team per fight

For the fights that call for their own team and builds (a World Boss, a Dimensional Singularity,
a guild raid boss…): build each hero for that fight without regard for the rest of your roster.

**Game mode › boss › teams.** The tab opens on one card per game mode — **World Boss**, **Guild
Raid**, **Chaos Rift**, **Dimensional Singularity**, **Pursuit Operation** — the ones running now first, with how many teams it holds and the boss
of the current rotation (« Live now: Drakhan »). A mode shows its bosses as cards, those with a team
first, « Live now » on the current one (Chaos Rift and the Pursuit Operation have no rotation); a boss shows its teams. The breadcrumb at the top
(« Teams › World Boss › Drakhan ») goes back up. The modes and bosses come with the game data
(Settings › Data); until the update that brings them, the tab says so.

- **Custom mode** (a link on the hub, under the modes) adds a mode of your own for a fight the list doesn't have (Arena,
  a tower floor…). Give it bosses (**+ Add boss**), or keep its teams in the mode itself. **Delete
  mode** and a boss's ✕ ask for one more click; their teams go to **Unsorted**.
- **In-game teams** (on the hub, under the modes) shows the teams of the game's preparation screen:
  name, CP, each hero at their position. **Import** makes a team of the same heroes here, without
  builds, under **Unsorted**. They come with the game's login; a team you change in the game follows
  within seconds with the capture plugin 0.10.5 or later (**Settings › Setup** updates it; an older one misses some changes).
- **Saved lineups** (below) shows the lineups you saved in the game after a fight, by content
  (**Dimensional Singularity**, **Pursuit Operation**, **World Boss**, **Guild Raid**) and boss: the
  damage, the heroes at their position with their rank in the chain order, and how many of the
  pieces they wore are no longer in your inventory or on another hero now. **Show pieces** lists
  them hero by hero. **Import** makes a team of it under its boss (two for a World Boss), the
  saved pieces as the builds. They need the plugin
  0.7.0 or later, and the content's screen opened once in the game. Some of the game's saves lack a
  part of the pieces: the line says how many slots, and so do the imported build and its Worklist entry
  (*3 slots missing*: what the hero wears there stays). Both blocks are read only: nothing is written to
  the game.
- **Chaos Rift teams** are saved only with the heroes the boss asks for (two of an element). Until then the team is a draft,
  marked « Not saved »: add the missing heroes, then **Save team**. Removing a hero the boss needs from a saved team opens a
  draft too, and the saved team stays as it was until you save. Drafts are lost when the app closes.
- **Rift plan** (in **Chaos Rift**, above the bosses) shows the fights of your current Rift: two bosses to choose from in
  waves 1 and 2, one in wave 3. Each has the elements it asks for, its effects (or how many, until the game draws them),
  what it always gives at the tier of your current Rift (pick another to compare), and your teams placed at it. Click a team to plan it for the wave. The heroes
  of the plan are listed with their count: a hero plays two waves at most in one Rift. **Suggest** picks teams that keep
  the limit and can enter, wave 3 first, then the best rewards; click again for the next plan. It makes no team. The
  **Depths** get their own tab once open; until then you see their progress. A new Rift starts a new plan. It needs the plugin
  0.7.0 or later; a second entry bought in the game shows without going back to the lobby.
  During a Rift, each portrait shows the waves its hero already won (« 1/2 »), here, in the team's card and in its hero list. At
  « 2/2 » a red cross covers the hero and a team that has them can't be planned or suggested for the waves left; you can still edit
  it. A wave lost doesn't count, and a new Rift starts from 0. When a wave was won with a team Gear Solver didn't see, or
  a hero's count was read again during the Rift, the plan says so and the counts read « 1+/2 » or « ?/2 ».
- **Teams you play in the Chaos Rift** are filed under their boss, marked « Played », then « Won » once the wave is cleared, with
  the pieces your heroes wear at that moment. Each boss gets a team once: one you already have there stays as it is, and one
  you delete doesn't come back until you play it again. Turn it off in **Settings › Display**. It needs the plugin 0.9.0 or later.
- **Unsorted** (on the hub, when it holds any) gathers the teams without a boss: imported from the
  game, made before modes, or whose mode or boss is gone. **Move to…**, in each team's header, puts a team under any boss or
  custom mode.
- **Normal / Compact**, next to **+ New team**: Compact shows each team on one line (its heroes,
  « 2/4 built · 1 stale », **Build team** and **+ Worklist**); a click on its name unfolds it
  (several can be open at once), ⌄ folds it back.
- **+ New team** (with the name you type — 40 characters at most, « New Drakhan team » when you
  type none) adds a team under the boss (or the custom mode) you are on. **Rename** in place; **Delete team** asks for one more click.
- **+ Add hero** picks from your roster: 1 to 4 heroes (the in-game team size), a hero already in
  the team greyed out. A hero can be in several teams. A new member starts on blank filters
  (Settings › Solver's reforge mode and Transistone potential), never on the filters you use for
  them elsewhere — and what you set for them here stays in the team.
- **The order matters**: drag the ⠿ handle or use ▲ / ▼. Member 1 may take any piece of your
  inventory — worn by a hero outside the team, held by an in-game preset or reserved by the
  Worklist included — but your **never-use** pieces; member 2 the same minus member 1's build;
  and so on. Hero ranks play no part. A Talisman's main stat applies to the whole team and
  doesn't stack, so member 2 doesn't get a Talisman of the main stat of member 1's (ATK% after an
  ATK% one), and so on; the banner of **Optimize →** names the main stats taken.
- In return, a member's stats count the main stats of the Talismans the **other** members keep
  (before or after them), once per stat, the strongest — their own Talisman's included, as in a
  fight: ATK% 12 % on their own Talisman under a team mate's 15 % reads 15 %, not 27 %. Their
  bounds and Score follow; their **CP** doesn't, like the game's (the in-game Combat Power counts
  the hero's own gear only). The banner of **Optimize →** lists them (*Team talismans: ATK% +15%
  (Akarie)*), and its Current column counts them too. **Build team** uses the Talismans just kept
  for the members before and the current ones of the members after.
- A member's stats also count the **passives the team gives them**: what the other members'
  transcendence, skills and EE give everyone for the whole fight, most of it even once they are dead.
  Unlike Talismans they stack, two heroes with the same one included. Some serve one class or element
  only. Permanent damage bonuses show in DMG UP%, permanent damage reductions in DMG RED%. The CP doesn't
  count them, like the game's, and the in-game sheet doesn't show them either: a minimum or a maximum
  typed for a member, SPD included, is compared with the stat **in the fight**. **Stat filters** shows
  what the team adds under each stat (*+15 from team*), and a search that finds nothing names the
  maximums concerned. The banner of
  **Optimize →** lists them (*Team passives: CHC +12% (Maxwell, Titia)*), says which ones are *lost if* their hero
  dies, and names the members whose
  passives are left out: the ones that need a condition (a barrier, a burning target…) or a boss.
- **CHC from team +…%** on a member's line: the crit chance the rest of the fight brings them that
  the app can't read (another member's skill buff…), typed by hand. It counts in full, on top of the
  team's Talismans and passives, so leave those out of it: the Optimizer aims for 100 % minus it, the damage columns count it (capped at
  100 %), the banner says it (*CHC from the team +41%*); the CP doesn't, like the game's.
- **Optimize →** on a member opens the Optimizer on them with their filters for this team, under a
  banner (**Team: ‹name› · ‹hero› (2/4)**, **← Back to Teams**). Every filter you change goes to the
  team only, **Equipped items** is pinned to **All**, and **Use for team** (next to **+ Worklist**,
  or a row's right-click menu) keeps the build for the member and comes back here. Picking another
  hero in the Optimizer, or opening it from another tab, leaves the team.
- **Build team** rebuilds the whole team at once, member 1 first: each member is solved with
  their own filters and mode (the one of their kept build, Score if they have none; without a
  priority, Score takes the weights of the hero's reco — or goes by CP when there are none — as
  **SOLVE** does; filters you change during the pass are kept, for the next one), on everything but your never-use pieces and the builds just kept for the members
  before them (and without a Talisman of the main stat a member before them just got), and the
  result their **Pick** rule chooses becomes their build: the best Damage, DPS, EHP or EHP × SPD
  among the results, or the first by Score — by default the class's (Striker, Ranger, Mage:
  Damage; Defender: EHP; Healer: Score), changed on the member's line. Build team never touches
  your presets. The member being solved says
  **Solving…**; **Cancel** stops after that member (what was kept stays, the others keep their
  previous build). A member with no possible build gets **No build** and the reason. A notice
  sums it up (*GR PCU Ep1 built — 4/4 members*). One team at a time, and not while the Optimizer
  solves (the button is greyed out, the reason on hover).
- Each member shows their kept build: the pieces (hover for the card), the CP and the solve mode.
  A build turns **stale** when one of its pieces left your inventory, when a member placed
  before (after a reorder or a new build) took one of them, or when its Talisman has the same
  main stat as the Talisman of a member placed before (a Talisman's main stat applies to the
  whole team and doesn't stack): it stays shown with the reason — run **Optimize →** again.
- **+ Worklist** queues one entry per member with a build that isn't stale (each replaces the
  entry the hero already had; one notice for the team, e.g. *Added to worklist — GR PCU Ep1 (4
  heroes, 1 replaced)*); next to it, the members it leaves out and why. Nothing is written to the
  game.

---

## Worklist — queued gear changes

A cross-hero to-do list of gear swaps, fed from the Optimizer's **+ Worklist** button (and the
Presets tab's, labeled **Preset** on the card). Each queued build becomes a card for its hero (one
card per hero — a newer build replaces it), with one checkable line per changed slot — the target
piece's image, stats, and where it currently lives (which hero wears it, or Gear) — and one line
per gem to socket on the Talisman / EE, under its piece (gem, stat, and the gem it replaces). The
tab uses the whole window: on a wide one the cards sit two per row. The top line counts the
changes ("N changes across M heroes") and says whether their order matters.

- **Queued pieces are reserved** — a line above the cards says so. Until a piece line shows as
  **applied** (the snapshot has the piece on the hero) or you remove the card, the Optimizer treats
  the piece as already worn by the card's hero, so solving your next hero respects what earlier
  queued builds took: under **Equipped items ≤ Lower** only a higher-ranked hero can take it,
  under **None** nobody else, under **All** reservations are ignored. Ticking a line doesn't lift
  its reservation; gem lines and pieces gone from the inventory reserve nothing.
- **Links** — a card's hero (portrait and name, **Optimize →**) opens the **Optimizer** on that
  hero; on a line, **on ‹hero›** opens it on the hero wearing the piece now, and **in Gear**
  opens **Gear** with the piece shown in the detail panel (the view is kept when it shows the
  piece, reset to All without filters when it hides it).
- **Work through it in-game** — tick each line off as you equip it for real; on your next
  capture (or as soon as the app sees the move, with the game open), changes that are done are
  pruned automatically and a notice in the bottom-right corner says so.
- **Apply to snapshot** — per card, applies that hero's swaps to your captured snapshot (the same
  rewrite as the Optimizer's **Apply to snapshot**, never the game itself), so the rest of the app
  reflects them. The lines stay, marked **to do in game**, until your next login shows them done: the
  game doesn't have those changes yet. Gems aren't socketed by the app: socket them in-game. If it fails, the card says
  why (game open, no snapshot, write error).
- **Apply all** — applies every queued change across all heroes in one snapshot rewrite, in an
  order that frees a piece before the build that reuses it.
- **Remove** — drops a card (no confirmation).
- The list stays truthful on its own: lines flip to **applied** when the piece lands on the
  hero (for a gem, once the piece holds it — in any socket), **contested** when two queued builds
  want the same single copy (resolve one before Apply all), and **piece gone** (amber) when the
  piece left your inventory — eaten as fodder, sold or dissolved in-game; a notice says so when it
  happens, and the line no longer counts in the tab's badge. Each line names its piece (and a
  Talisman's main) as it is now, so an enhance done in-game shows right away.

---

## Gear — browse your pieces

Three views, under a bar at the top: **Overview**, **Pieces** and **Scrap**. The view you picked
stays when you switch tabs, back to Overview on the next launch.

### Overview

A read of your captured account:

- **Snapshot line** — heroes owned, gear count, and when the snapshot was captured ("3h ago (14:32)").
- **Gear quality distribution** — how much of your gear is Perfect / Excellent / Good /
  Decent / Poor, by tier (same colors as the Pieces quality filter). Click a tier to open
  **Pieces** filtered on it.
- **Roster** — your heroes by element and by class, and **Export**, which saves your hero
  progression as a JSON file for outerpedia's hero tracker.
- **Gear breakdown** — a toggle with four views: **Overview** (count by slot + your top armor sets;
  click a slot or a set to open **Pieces** filtered on it), **Class** (per class, the unique
  weapon/accessory effects you own as chips — hover for name + effect), **All sets** (the full set
  catalog, owned-first; unowned are dimmed with a red `0`), and **Talisman** (a talisman × main-stat
  cross-tab — each talisman framed like in Pieces, cells are a heatmap of how many you own with that
  main stat, with row/column totals), plus the Ascended / Singularity / Locked counts. The view you
  picked stays when you switch tabs, back to Overview on the next launch.

The capture state and its button are in the header, **Sync game data** and the app updates in
**Settings › Data & updates**, your saved builds and filter sets in the **Optimizer**.

### Pieces

A searchable grid of every gear piece you own. Each one is a small card with its enhancement, main stats and substats (its lines for a
Reactor, its effect for a Module, its gems for a Talisman or an EE) and its wearer. Click one to open its panel on the left.

- **Sub-tabs**: **All**, **Gear** (the six rolled-substat slots), **Special Gear** (Talisman, EE,
  Chaos Reactor and Module) and **Sort out** (below).
- **Filters** (the Filter button, top-right): slot, rarity, star, **quality**, main stat, sub
  stats (AND/OR), armor set, class-restricted, **Hide equipped**, and three boxes next to
  it: **+0 only**, **T0 only** (no breakthrough) and **Not reforged**. Chips that can't
  match anything in the current view are greyed out so you never zero out the grid by accident.
- **The Filter modal follows the slots**: it shows the filters that make sense for the tab, or for the
  slot chips you ticked. Special Gear has **Talisman effect**, **Primary Stat** (an EE's also by
  element: DMG Increase vs Fire…), **Gems**, the class of the Modules and the Chaos section; Base rolls,
  Quality, +15 passive… stay with Gear. Talismans and EE on one side, Reactors and Modules on the other
  are each judged on their own filters: ATK% as a main and ATK% as a Reactor line keep both kinds.
  Switching tab or slot drops the filters that no longer apply; one brought by a filter set stays, named
  above the grid and at the top of the modal, where a click removes it.
- **Reachable quality** (in the Filter modal, right after Quality): the tier a piece would reach
  if a Transistone raised its best substat line to tier 4 — the "→ N reachable" of the piece
  card. Only a 6★ Legendary with four lines has that potential: one line can go up to tier 4,
  or up to tier 3 when the piece already has a tier-4 line (a 3/3/3/3 can become 4/3/3/3, a
  4/4/3/2 can become 4/4/3/3); a 4/3/3/3 or a 4/4/3/3 has nothing left to gain. Any other piece
  counts at its current tier. A **Good** piece that a reroll would push past 85 % shows under
  **Excellent** here and not under Quality's Excellent. Talismans and EE have no quality score and
  never match.
- **+15 passive** (in the Filter modal, after Secondary Stat): one pill per Singularity passive a
  piece of the current view carries (DS DMG+, vs Fire DMG+…, the full name on hover); ticking
  several keeps the pieces carrying any of them, and the grade letters (**C B A S S+**, in the
  card colors, C = any) keep only those at that grade or better. No pill ticked = the section is
  off, its grade letters grayed out. A piece below +15 has no passive and never passes; a Scrap
  rule shows the section as e.g. `DS DMG+ ≥ A`.
- **Chaos (Reactor / Module)** (in the Filter modal, when the view holds a Reactor or a Module): the
  game's own Chaos filter. **Reactor lines** — one pill per line the view carries (ATK%, C.DMG,
  DMG+ vs Fire…), **OR** keeps the Reactors with any of them, **AND** those with all; **Module
  effect** — one pill per effect, by class, its value shown as X (it depends on the rank); **Minimum
  rank** — **A+**, **S+** or **SSS**, the rank each line or effect shows on the card (SSS, SS, S,
  AAA, AA, A, B, C, D, E). Lines pick Reactors, effects pick Modules (both: each by its own); the
  rank applies to the lines or effect picked, or to any line or the effect when none is. Any of
  them active leaves out the other pieces, unless a filter of theirs is on too.
- **Reactor line ranks** (same section): which lines (any, **DMG+ / DMG- vs an element**, other stats;
  **no other line** leaves out the Reactors that also have another kind), and how many of them reach a rank:
  **all**, **at least one**, **not all** or **none**. E.g. element lines, no other line, **none** at **A+** keeps the
  Reactors holding nothing but element lines below A. **Useless at any rank** sets some stats aside: a line of
  theirs neither keeps a Reactor out nor counts as another line.
- **Outclassed Reactors** (same section): the Reactors when you own at least N others **as good or better**: each
  line has its own match in the other, same stat or same element, at the same rank or better. Counted on
  your whole inventory, equipped and Legendary ones too; between two with the very same lines, one stands
  first. In Scrap, a Reactor another rule offers doesn't count: selling all that is listed still leaves N.
- **Extra copies** (Talismans and Modules): the pieces **beyond N copies** — the same talisman with the same
  main stat, or the same Module effect for the same class, Legendary then best rank kept first. An equipped, locked, preset,
  enhanced or gemmed copy counts among the N and never shows; a 5★ talisman never counts among the 6★. Copies are
  counted on your whole inventory: the other filters and the search don't change which ones are extra.
- **Not in a preset** (top of the modal) leaves out the pieces held by an in-game preset, a lineup saved in the game
  (Dimensional Singularity, Pursuit Operation, World Boss, Guild Raid), a local preset, a saved
  build, a team or a Worklist line; a tile's tooltip names them. If one of these can't be read, it hides every piece.
  The app knows a mode's lineups once you have opened its screen in the game with the capture plugin on; until then,
  Scrap names the modes still to open.
- **Hide locked** (top of the modal) leaves out locked pieces; **No gems** keeps the Talismans and EE without a gem.
- **Base rolls** (in the Filter modal): the initial tiers of a piece's substats, best line first,
  before reforge and enhancement — the same "3/3/3/1" as the Transistone reroll. Pick an operator
  (at least, more than, exactly, at most, less than) and four values (X = any): every line must
  match. E.g. **less than 2/2/2/2** keeps the pieces with no line at 2 or above (the ones to sell),
  **at least 4/3/X/X** the ones whose best line is 4 and second at least 3, **exactly 3/3/3/1**
  that pattern. Tick **not** to keep the pieces that do NOT match: **not at least 3/3/3/X** keeps
  everything without three lines at 3 (a 3/2/2/1 stays, which "less than 3/3/3/X" would drop). A
  piece with three lines has a 4th line at 0; Talisman and EE (gems, no substats) never pass an
  active Base rolls filter, with or without not.
- **Filter sets** (top row of the Filter modal): pick a filter set and **Load** it into the modal
  (adjust, then **Apply**); **Save as…** saves the current filters under a name (1–24 characters; an
  existing name is overwritten); **Delete** removes one of yours. A filter set keeps every filter
  except the search and the sub-tab (All / Gear / Special Gear): **Load** leaves your search in
  place, and a filter set holding a slot the current sub-tab doesn't show switches the view to **All**
  on Apply. A selected value no piece of the view carries stays in the modal, dimmed, so you can
  remove it, also when the filter set changes the slots or the sub-tab: nothing is dropped
  without a click of yours, and a line above the grid counts them ("2 filters without an
  available piece", in Pieces only). The built-in sets (always first, can't be deleted) all leave out the
  pieces equipped, locked or in a preset (as **Not in a preset** above). Three keep the gear
  (weapon, accessory, armor) at +0, T0, never reforged: **Scrap 5★** every such 5★ piece, **Scrap
  6★** the 6★ ones with Base rolls **not at least 3/3/3/X** — the pieces without three lines at 3 —,
  **Scrap non-legendary** every Normal, Superior and Epic one, whatever its stars and rolls. Five more
  are for Special Gear: **Scrap 5★ talismans** (at +0, without a gem), **Scrap extra
  talismans** (at +0, without a gem, beyond 4 copies), **Scrap
  useless reactors** (Epic, every line a Crit DMG Reduction or Resilience at any rank, or a DMG Increase or
  DMG Reduction against an element below rank A),
  **Scrap outclassed reactors** (Epic, 2 others as good or better) and **Scrap extra modules** (Epic, beyond the 5 best copies; neither lists a Legendary, whose effects can be rerolled).
- **Sort**: by enhance level, stars, breakthrough, or by a specific substat's value.
- **Scrap value** (a card under the piece card, once a filter is set or pieces are selected): what
  the pieces would return in-game — the gold from selling them, and the gold and materials from
  dissolving them (a min–max range, from the game data), with the gold and material icons; hover a
  material for its name, and past six materials hover **+n more** for the rest. The card prices
  your **selection** when there is one (every selected piece, even those outside the current view),
  the pieces on screen otherwise; its header says which (**2 selected** or **37 shown**). Only free
  pieces count: equipped or locked pieces neither sell nor dissolve, and an enhanced piece doesn't
  sell but still dissolves; it then also refunds part of its enhancement materials, which the card
  does not estimate (it says how many such pieces there are). Information only — nothing is sold
  from here. The card appears once the synced game data carries the sell and dissolve values; Chaos
  Reactors and Modules are priced once it carries theirs too.
- **Selecting pieces** (in the Scrap value card): **Select pieces** turns on selection mode, where
  a click on a tile selects or unselects it and shows its card; outside the mode a click only
  shows it, and **Ctrl+click** always selects or unselects. **Select all shown** adds the pieces on
  screen, **Select never used** the pieces marked **Never use**, **Clear** empties the selection.
  A selected tile carries an amber check in its top-left corner. Leaving the mode keeps the
  selection; it lasts until you clear it or close the app (switching tabs keeps it, the mode and
  the piece shown too), and a piece that leaves the inventory leaves it too.
- **Click any piece** → the left panel shows its piece card: main stat(s), substats with their
  tick counts (or gems for Talisman/EE), reforge / breakthrough / Singularity state, a
  **quality score**, and the piece's own and set passives. **Never use** at the card's top right (or
  a right-click on the tile) keeps the piece out of every solve, marked ⊘ on its tile; **Never used
  — click to allow** brings it back. **Optimize wearer →**, under the card, opens the **Optimizer**
  on the hero wearing the piece (greyed out on a free piece); a click on the wearer's portrait in the
  card does the same.

> Sorts and filters reset to their defaults each time you relaunch the app — so you always
> start from a clean view. Filter sets are kept.

#### Sort out

The last sub-tab of Pieces: your Chaos **Reactors** or **Modules**, each in one group. The buttons at the top pick the
group shown, with its number of pieces; the reason is written above them. The numbers on the tab, on **Reactors** and on **Modules**
count the pieces offered to dissolve, the first three groups:

- **Outclassed** — an Epic Reactor when another free one has the same lines at the same rank or better. Of two the same, one stays.
- **Weak** — an Epic Reactor with every line at rank D or E.
- **Extra** — a Module when two others of the same class and effect are as good or better, those in use included.
- **To reroll** — a Legendary Reactor with every line at C or lower; and Legendary Modules that would be extra, the worst first, as many
  as their class is short of (two of each of its effects at C or better).
- **Keep** — the rest, and any piece whose lines or effect aren't known yet.
- **Protected** — worn, locked, in a preset, a team, a lineup, a saved build or the Worklist, or holding an Astral Prism: never offered.

Click a piece to see it on the left, with the better ones under it, line facing line. Modules are in rows by class and effect: the copies
you keep on the left, the extra ones on the right.

Nothing is ticked for you: tick pieces one by one (the box on the tile, or the button on the left), a row (**Tick these …**), a whole
group (**Tick all …**), and the Scrap value card
says what they return. The app dissolves nothing, you do it in the game. While your presets, teams or lineups can't all be read, nothing
is sorted and the tab says why. A mode whose lineups were never read doesn't stop the sort: an amber alert at the top names it and says its
pieces can be offered; open the alert for the screen to visit in the game. The rules of Gear › Scrap are separate.

### Scrap

The same grid, set up to pick what to sell or dissolve:

- **Gear** and **Special Gear** each have their own list of rules, and a rule only judges its own kind.
  **All** shows both, each chip saying which (`Gear 1 · …`, `Special 1 · …`). A list without a rule, or a
  rule with nothing picked yet, offers no piece. An EE is never offered.
- Special Gear opens on **Scrap 5★ talismans**, **Scrap extra talismans**, **Scrap useless reactors**, **Scrap outclassed reactors** and **Scrap extra modules**.
- Gear opens on three rules, the built-in **Scrap 5★**, **Scrap 6★** and **Scrap non-legendary** filter
  sets above (every 5★, the 6★ not at least 3/3/3/X, everything below Legendary), and keeps its own filters, apart from Pieces'. They are
  **rules**: a row of chips under the slot bar shows one per rule (`1 · 5★ · not in use · …`,
  `2 · 6★ · not ≥ 3/3/3/X · …`). Click a chip to make it the active rule, the one
  **Filter** edits (its slots included, under **Slots of this rule**); **+ Rule** adds an empty rule and opens Filter on it; **×** removes a
  rule. With two rules or more the grid shows the pieces matching **any** rule (the line "Pieces
  matching any rule" says so), and the Scrap value card prices them together: for example
  "6★, not ≥ 3/3/2/X" plus "5★".
- The slot buttons only choose **what you see** (the count reads "12 of 59 pieces"): no rule changes. **Select all
  shown** then takes the visible pieces only. Changing tab shows everything again.
- Each chip ends with the number of pieces its rule offers. Clicking a chip also outlines them in **green** and
  dims the others, which stay clickable; a second click stops. It never changes the selection (amber check).
- A Reactor or Module carrying an **Astral Prism** has a **pink frame** and the prism's badge. **Select all shown**
  and **Select never used** leave it out and say how many they left: tick it yourself if you mean to. The Scrap
  value card warns as soon as one is selected.
- The link at the right of the slot bar puts the rules Scrap opens on back. To choose them, pick a
  filter set in **Filter › Filter sets** and click **Use for Scrap**: it is added as one more rule, in the list of the kind it is about
  (marked "(Scrap default)" in the list); on a set already in, the button reads **Drop from Scrap**
  and removes it. The link carries the names of these sets (`Scrap 5★ + Scrap 6★ + Scrap non-legendary`).
  Deleting a set drops it; when none is left that list goes back to its built-in ones. A Scrap
  left on the former two (5★ and 6★) gets the third by itself; drop it and it stays dropped.
- **Selection mode is on**: a click on a tile selects or unselects it (and shows its card).
  The selection, the sub-tab, the sort and the piece shown are the same as in Pieces. Only the selected
  pieces the rules still offer on the open tab count here: one you equipped, locked or put in a preset since,
  or of another tab, is left out, and the card says how many. Those the slot buttons hide do count, and the
  card says so too.
- The **Scrap value** card is always there: it prices your selection, or the pieces on screen when
  nothing is selected. When the synced game data has no sell / dissolve values, a line above the
  grid says so instead (sync game data in **Settings › Data & updates**).

An estimate only: nothing is sold or dissolved from the app — you do it in the game.

---

## Settings

The **Settings** button (top-right) opens a tabbed modal with eight panes, in this order. **Esc**
closes it; it reopens on the last pane you visited (on **Setup** until the first setup check has
passed).

- **Setup** — the capture plugin checklist (game found in Steam · plugin installed · plugin
  loaded in the game), with Install / Update / Remove plugin and Launch game. The header shows
  your game build next to the loaded game-data version (same format as in Data & updates), with a
  warning line when your build differs from the client outerpedia last read (informational: capture
  still works).
- **Data & updates** — the **update center** first: the app version, the update state (up to date,
  checking, downloading with its progress, ready → **Install new version**, offline → **Retry**,
  manual → the reason) and **Check again**; app updates come from the GitHub releases, checked in the
  background whatever the tab (no native pop-ups). Then the current **game-data version** (game
  version of the data, hash and date — so you can see which snapshot is loaded), **Sync game data**
  (download the latest game data published by outerpedia after a patch; also done at launch, and
  without a network a short notice says the data already on this PC is used) and **Wipe captured data**
  (with the game closed).
- **Solver** — what the next solve reads (*Solver tuning · applies next solve*): worker count
  (Auto = use your CPU; or pin a number), how many results to return and, under *Show advanced*, the
  per-worker depth. Then the *Hero defaults* (*for a hero's first solve*): **Default reforge
  mode** (Off / +10R6 / +10R9 / +15R9, +10R6 out of the box) and **Transistone potential by
  default** (off out of the box) — what a hero with no filters of their own opens on in the
  Optimizer; a hero who already has filters, and the hero open, keep theirs. **Level 6 gems only** (on out of the box): no build, and no gem
  proposed on a preset card, uses a gem under level 6; a socket with no useful level 6 gem left for it
  keeps the gem it has. Turned off, gems of every level count. **Reset solver settings to defaults**
  puts these six back (+10R6, Transistone off, level 6 gems only).
- **Display** — applied at once: results heatmap on/off, compact result cards (shorter piece cards
  under the Optimizer's results; Gear and tooltips unchanged) and **Result rows**, the height of the
  Optimizer's results table (5 to 15 rows, 5 by default — the **height** slider above the table sets
  the same value). **Reset display settings to defaults** puts these three back.
- **Presets & heroes** — applied at once: **Re-optimize order**, the order Re-optimize presets works in. It follows the
  game's; turn **Same order as the presets** off to set your own. **Orange past a loss of (%)**: from how much a hero losing on a
  shared preset is flagged (15 % by default, 5 to 50 %). Then the heroes followed in **Heroes › Progress**: a switch per rarity, then hero by hero.
- **Backup** — **Export backup / Import backup**: one JSON file with everything you set up in the
  app — saved builds, filter sets (Optimizer and Gear), local presets, the heroes of your in-game
  presets, preset ranks (and the hero ranks set by hand before they came from the presets), never-use pieces, the worklist, your teams, hero notes, the followed heroes, the
  last filters per hero, the Optimizer layout, the Scrap default and your Solver, Display and
  developer settings (and the Presets loss threshold). The list is shown under the Export button.
  Never the captured gear: that comes from the game (re-capture it on the other PC). Import merges:
  builds and presets already present are kept (a filter set whose name you already use is
  skipped, and so is a World Boss plan when you have one for that boss: the report names it; **Clear** that plan and import again to take the file's); ranks, worklist entries, notes, the Scrap default and settings from the file replace
  yours (settings held within their bounds; the Scrap default points at your own set where the
  file's set of the same name was skipped, and stays yours when none of its sets is here). A file exported by
  an older version (builds & presets only) still imports.
  **Sync between PCs** (off out of the box): pick a folder your file sync shares (Syncthing…), as a
  full path (`~` for your home folder works: *~/Sync/gear-solver*); the folder used is shown below the field,
  or why a path is refused. Then turn it on: **this PC is the reference** (its settings go to the folder at
  once) or **wait for another PC** (nothing goes to the folder before another PC's settings arrived and you
  chose). On, this PC writes `settings-<PC name>.json` there whenever its settings change. When another PC's
  file there holds different settings, a line at the top of the app says what importing them changes (e.g.
  *Saved builds +3 −1 · Teams ~1*: added, gone, changed) and asks **Import** or **Not now** (**Keep this PC's**
  while this PC has written nothing yet). Import replaces this PC's settings with that PC's (what was deleted
  there goes here too); this PC's are kept first, the last five copies listed under the switch, each with
  **Restore**. The worker count stays per PC. Between two versions of the app, only the settings both know
  are compared and replaced. A file holding nothing you made (a fresh install's) is never offered over yours.
- **Advanced** — developer toggles (stat-lock tooling on Heroes, solver fan-out logging; safe to
  ignore), **Copy debug info** (the last solve, as text for a bug report), **Reset onboarding prompt** (shows Settings as the setup wizard on next launch), then the
  app journal (**Logs**: plugin install lines and every status message, kept for this session only)
  with **Copy** and **Clear**.

---

## The menu bar

Hidden until you press **Alt**; its shortcuts work either way.

- **File** — **Quit**.
- **View** — **Zoom in** / **Zoom out** / **Reset zoom**, **Toggle full screen**, and **Toggle
  developer tools** (**F12** or **Ctrl+Shift+I**; that is where the solver fan-out logging of
  Settings › Advanced prints).
- **Help** — **User guide** (this wiki), **Report an issue** (the GitHub issues) and **About
  gear-solver**, with the app, Electron and Chromium versions.

There is no reload: **Ctrl+R** and **F5** do nothing, so a running solve or plugin install can't be
killed by a stray keypress. To pick up new game data, use **Settings › Data & updates › Sync game
data**.

---

## Keeping things up to date

- **App updates** — checked automatically; a **vX ready** badge appears in the header once one is
  downloaded, whatever the tab. Click it (or open **Settings › Data & updates**) and click
  **Install new version**. On Linux the AppImage needs to sit in a folder you can write to;
  otherwise the card reads **Manual** with the reason, and you download the new AppImage by hand.
- **Game data** — after an OUTERPLANE patch, the app refreshes its game data on launch. You can
  also force it from **Settings › Data & updates › Sync game data**, then re-capture your account.
- **The capture plugin** — after a game update, the capture pill reads **Plugin update
  available** when the plugin needs a refresh: close the game and click **Update plugin** in the
  header (or in **Settings › Setup**).

Stuck? → **[FAQ & Troubleshooting](FAQ)**
