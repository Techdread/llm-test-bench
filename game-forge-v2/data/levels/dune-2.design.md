Build **Saltwind**, an original real-time strategy game inspired by Dune II, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
On the salt planet Kessra, glowing brine crystal powers every engine in the sector. Three factions fight for the salt flats: the Ostrava Combine (heavy, slow industrial armour), the Vey Kindred (fast desert raiders with sonic weapons) and the Halcyon Trust (artillery and drones bought with money). The player picks one and conquers Kessra territory by territory. The fun is the economy you can see and the risk on top of it: crawlers trundle out across open sand to the brine and back, every trip is a gamble against thrashers and raiders, and the base you build on scarce rock is both your factory and your fortress.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `rng.js`, `data/maps.js`, `data/factions.js` (structures, units, upgrades), `data/campaign.js`, `grid.js`, `pathfind.js` (A* plus flow fields for groups), `fog.js`, `audio.js`, `input.js`, `entities.js`, `units.js`, `combat.js`, `economy.js`, `construction.js`, `thrashers.js`, `ai.js`, `render.js`, `minimap.js`, `sidebar.js`, `campaign.js`, `screens.js`, `save.js`, `game.js`, `main.js`. No ES modules, no libraries, no external files.
- Canvas: the window size (minimum 960 × 600). The map view is to the left and a sidebar 220 px wide on the right. Tiles are 24 px; zoom ×1 or ×1.5 with the mouse wheel.
- A fixed-step simulation at 20 ticks per second (deterministic, seeded); render at the frame rate with interpolation. Game speed slow / normal / fast = 15 / 20 / 30 ticks per second.
- Pause on blur in single-player, and with P.

## 3. Maps
Legend:

| Tile | Meaning |
|---|---|
| `.` | sand: drivable, not buildable, thrashers roam |
| `#` | rock: drivable and buildable |
| `^` | ridge: passable to infantry only |
| `:` | brine field |
| `*` | brine bloom |
| digits | start positions, on rock |

Load these maps exactly from `src/data/maps.js`.

**Skirmish map 1, Corridor Flats (2 players)**
```desert-map
......###.......................................
.....#####......................................
....#######.....................................
...###########..................................
..##############..........:...*.................
.################.::...:::::.......#............
.######1#########:::::::::::.....#####..........
.################:::::::::::.....#####..........
.################::::::..:.......#####..........
..###############:::::.............#............
..##############................................
..#############........................:::......
.^^###########.*...................::::::::.....
...^^^^^............................:::::::.....
......................#^^^#..........:::::......
......................######..........::::......
.....................#######....................
......:::::...........######....................
......::::::...........##.............##^^^^^...
.....:::::::.........................########^^.
......::::::....................*##############.
.......::......................#################
..............................##################
.............#...........:::::#################.
...........#####......::.::::::################.
...........#####....::::.::::::#########2#####..
...........#####....:::::::::::.#############...
.............#.....:::::::.:::....###########...
..................................###########...
.................*.................##########...
.....................................########...
................................................
```

**Map 2, Kessra Flats (2 players)**
```desert-map
................................................................
.......####.....................................................
......######................................................:::.
.....########............................................:::::::
....############......................*..................::::::.
...################....::......::::.......................::::..
..###################.::::...::::::............#^^^^^#.....:::..
.####################::::::::::::::............########.........
.########1###########:::::::::::::::...........########.........
.####################::::::::..::::............#######..........
.####################:::::::....................####............
..###################.::..........................##......*.....
..##################............................................
..##################............................................
...###############*...............................:::::::.......
...##############................................:::::::::......
..^^^#####............:.......#..................::::::::.......
.....^^^^^^^.........:::.....###..................::::::........
....................:::::....#^^^^^##..............:::::........
....................::::::..##########..:::..........:::........
........::..........:::::...##########..::::::..................
.......:::::::......::.::...##########..::::::..................
.......::::::::..............########...::::::.....#^^^^^^^^....
.......::::::::...............###........::.......######....^^..
.......::::::::................##...............#########.......
........:::::..................................###########......
.........::..................................*################..
.............................................##################.
......*.....................................####################
..........#######....................:::::::####################
.........#########...................:::::::####################
.........########.............:::....::::::::#########2#########
..::.::...######.............:::::...:::::::.###################
..::::::...^^^^^............:::::::...::::...##################.
..::::::.....###............:::::::.....::...#################..
..:::::.....................::.:::...........#################..
...:::...................*...................###############....
....:.........................................######............
................................................................
................................................................
```

**Map 3, Thrasher Basin (3 players)**
```desert-map
................................................................
.......##.......................................................
......#####...................:::.:..............####...........
.....#######..................::::::............#######.........
....#########................:::::::............##############..
...##############....::.......::::::....::.....################.
..################..::::......:::......:::::::.################.
.##################::::::::............::::::::#################
.#######1##########::::::::............:::::::#########2########
.##################::::::::.....*......:::::::##################
.##################:::::::..............:::::.##################
..#################.::...................::...##################
..################...........#^^^^^#...........################.
..###############...........#########...........##############..
..###############...........########.............#########......
...#######...#..*............######.............*.######........
....####......................#####................#####........
..^^^^^^^.......................###.................##.^^^^^^^..
................................:...............................
...............................:::..............................
........:::::::..............::::::::.............:::::::.......
........::::::::.............::::::::............:::::::::......
........::::::::.........*...:::::::...*.........::::::::.......
........:::::::..............:::.::...............::::::........
.........::::....###.........................###...:::::........
...........::...#####...........*...........#####....:::........
...............#######...#^^^^^...###......#######..............
................#####...################....#####...............
.................###...##################....###................
.......................###################......................
..:::::................####################...............:::::.
..::::::..............:####################::............:::::::
..::::::............:::####################:::...........::::::.
..:::::...........::::::########3##########:::............:::::.
...:::...........:::::::##################:::::............::::.
...:::...........::::::::###############:::::::.............::..
....................:::::#############..::::::..................
.....................:.....##########...........................
.............................#######............................
...............................####.............................
```

## 4. Controls
- **Camera:**
    - edge scrolling (20 px margin, 600 px/s), arrow keys, middle-drag, minimap click and drag;
    - Space jumps to the last alert;
    - Home centres on the construction yard.
- **Selection:**
    - click to select, box drag, Shift to add, Ctrl-click to select all of a type on screen;
    - double-click on a unit selects all of its type on screen;
    - Ctrl + 1–9 stores a group and 1–9 recalls it (twice centres the camera on it).
- **Orders:**
    - right click moves, attacks an enemy, harvests brine (crawlers), docks at a refinery or repairs at a pad;
    - A + click is an attack-move; S stops; G guards (holds position and engages within range);
    - D deploys a rig; R toggles repair on a building; Delete sells a building for 50%.
- **Feedback:**
    - a move order shows a short green marker at the destination, and an attack shows a red flash on the target;
    - units answer with a voice chirp (§14).

## 5. Economy
- **Brine:**
    - each `:` tile starts with 300; it shows three crystal densities and becomes sand when empty;
    - a bloom `*` erupts when any unit drives over it, or by itself 5–12 minutes into a game, spraying a new circular field of radius 3 with 200 per tile; the bloom tile becomes sand, and a unit standing on it takes 50 damage.
- **Crawlers** (harvesters):
    - harvest rate 25 per 0.5 s on a tile, capacity 700;
    - they move to the next nearest brine tile in the same field automatically;
    - when full, they drive to the nearest refinery with a free dock;
    - unloading takes 100 per 0.5 s, and only one crawler docks at a time;
    - they then return to the last field.

  An idle crawler (no field reachable) beeps and shows an icon over itself.
- **Credits** are added only at unloading. Storage is 1,000 per refinery and 1,500 per silo; brine unloaded beyond capacity is lost with a warning.
- **Carryalls** (Ostrava and Halcyon only): an air transport from the hangar. With "auto-ferry" on, it carries full crawlers home and empty ones out when the trip is longer than 12 tiles, and takes damaged units to the repair pad. They fly over thrashers.

## 6. Construction
- **Construction yard:** the starting rig deploys on rock into the yard (3 × 3). Only the yard builds structures, one at a time. The sidebar lists every structure available now. Clicking one starts it; the cost is deducted gradually as it progresses, and building pauses if credits run out. A finished structure shows READY; clicking it shows a footprint ghost that snaps to tiles, green where legal and red where not. Right click cancels placement (keeping it ready), and cancelling a build in progress refunds what was spent.
- **Placement rules:** every footprint tile must be rock (or slab), free of units and buildings, and the footprint must be within 2 tiles of one of your buildings.
- **Slabs:** 1 × 1 (5 credits) or 2 × 2 (20). Buildings on full slab start at 100% health. Every footprint tile without slab costs 25% of starting health, down to a minimum of 25%. Unslabbed buildings lose 1% health every 20 s in the wind until repaired.
- **Repair:** while toggled on, a building restores 2% of its health per second at a cost of 1 credit per 1%.
- **Selling:** refunds 50% of the price.
- **Building speed:** build time = cost / 25 seconds, halved by a second yard (a captured one, see §8).

## 7. Factions, structures and tech
**Shared structures:**

| Structure | Size | Cost | HP | Power | Requires |
|---|---|---|---|---|---|
| Slab | 1×1 / 2×2 | 5 / 20 | — | 0 | yard |
| Condenser | 2×2 | 300 | 400 | +100 | yard |
| Refinery | 3×2 | 400 | 900 | −30 | condenser |
| Silo | 2×2 | 150 | 300 | −5 | refinery |
| Barracks | 2×2 | 300 | 600 | −20 | condenser |
| Light factory | 2×2 | 400 | 700 | −20 | refinery |
| Outpost (radar) | 2×2 | 400 | 600 | −30 | barracks |
| Heavy factory | 3×2 | 600 | 1000 | −35 | light factory and outpost |
| Hangar | 3×2 | 500 | 800 | −25 | heavy factory |
| Repair pad | 3×2 | 500 | 800 | −20 | heavy factory |
| Gun turret | 1×1 | 150 | 450 | −10 | outpost |
| Rocket turret | 1×1 | 300 | 500 | −20 | outpost and heavy factory |
| Research lab | 2×2 | 600 | 600 | −40 | heavy factory |
| Palace | 3×3 | 1000 | 1600 | −50 | research lab |

- **Locked items** show greyed out with their missing requirements on hover.
- **Upgrades:** each factory has one upgrade (at 50% of the factory's cost) that unlocks its higher units, as in the unit table.
- **Power:** a bar shows produced and used. When usage exceeds production:
    - every production and building runs at half speed;
    - turrets fire at half rate;
    - the minimap goes dark;
    - an alert sounds.

**Units:** speeds are in tiles/s, damage per shot, range in tiles, reload in seconds.

| Unit | Faction | From | Cost | HP | Armour | Speed | Weapon | Sight |
|---|---|---|---|---|---|---|---|---|
| Trooper squad | all | barracks | 60 | 50 | light | 1.0 | rifle 6 / 3 / 1.0 | 3 |
| Rocket squad | all | barracks | 100 | 50 | light | 0.9 | rocket 25 / 5 / 2.5 | 4 |
| Engineer | all | barracks (upgrade) | 400 | 40 | light | 1.0 | captures a building it enters (if under 50% health) | 3 |
| Scout trike | all | light | 150 | 100 | light | 3.0 | twin guns 5 / 3 / 0.4 | 6 |
| Raider buggy | Vey | light | 180 | 110 | light | 3.4 | twin guns 7 / 3 / 0.4 | 6 |
| Quad | Ostrava, Halcyon | light (upgrade) | 220 | 160 | light | 2.5 | double cannon 9 / 3.5 / 0.6 | 5 |
| Crawler | all | heavy | 300 | 400 | heavy | 1.0 | — | 3 |
| Battle tank | all | heavy | 350 | 300 | heavy | 1.3 | cannon 30 / 4 / 1.4 | 4 |
| Launcher | all | heavy (upgrade) | 450 | 150 | light | 1.1 | rockets 40×2 / 8 / 4.0, minimum range 3 | 5 |
| Siege crawler | Ostrava | heavy (upgrade) | 700 | 600 | heavy | 0.8 | heavy cannon 60 / 5 / 2.5, double barrel | 4 |
| Shrieker | Vey | heavy (upgrade) | 550 | 200 | light | 1.6 | sonic wave 35 / 5 / 2.0, hits every unit in a line, including your own | 5 |
| Mortar drone | Halcyon | hangar | 500 | 120 | air | 2.2 | shell 30 in a 1-tile area / 6 / 3.0, flying, hit only by rockets and turrets | 6 |
| Deploy rig | all | heavy (upgrade) | 900 | 600 | heavy | 0.8 | deploys into a new yard on rock | 3 |
| Carryall | Ostrava, Halcyon | hangar | 800 | 300 | air | 4.0 | — | 4 |

- **Damage modifiers** (weapon against armour): rifles 1.0 light, 0.3 heavy, 0.5 building; rockets 0.5 light, 1.5 heavy, 1.3 building, can hit air; cannons 0.6 light, 1.0 heavy, 1.0 building; sonic 1.0 everything, 0.6 building.
- **Turrets:** a gun turret does 20 / 5 / 1.2 (cannot hit air); a rocket turret 40 / 8 / 3.0 (hits air).

**Palace superweapons** (charge 6 minutes, then wait to be fired by clicking a target):
- **Ostrava "Hammerfall":** a ballistic missile hitting a 3-tile radius for 800 at the centre, falling off, and inaccurate by up to 3 tiles.
- **Vey "Call of the Deep":** summons a thrasher at a sand tile you choose, which hunts there for 40 s.
- **Halcyon "Contract Squad":** 6 rocket squads drop by carryall at a chosen explored tile.

Factions also differ in passives: Ostrava buildings have +20% HP, Vey units +10% speed, and Halcyon factory production costs −10%.

## 8. Units in the field
- **Movement:** A* on the tile grid (8 directions, no corner cutting), with groups sharing a flow field toward a common goal and arriving in a loose formation (spread into a grid of tiles around the target). Units occupy one tile and reserve the next. Blocked units wait 0.5 s, then repath. Infantry may cross ridges; vehicles may not.
- **Turrets and facing:** tanks have a hull that turns at 180°/s and a turret at 360°/s. Firing needs the turret to face the target within 10°.
- **Behaviour:** idle units engage enemies that enter their range and return to their spot when no enemy is left within 8 tiles (unless on Guard). Damaged units below 25% health show sparks. Vehicles that die leave a burning wreck for 10 s.
- **Infantry crushing:** a tank or crawler driving onto enemy infantry kills it (except Halcyon troopers, who dive aside 50% of the time).
- **Veterancy:** units gain a chevron at 3 kills (+15% damage, +10% HP) and a second at 8 (+30%, +20%).
- **Capture:** an engineer entering an enemy building under 50% health captures it (it changes colour and keeps its function, including a captured yard building that faction's structures).

## 9. Thrashers
- Each map starts with one thrasher per 600 sand tiles (rounded). They live under the sand and can never enter rock or ridge.
- **Visibility:** a thrasher is shown as a moving ripple of sand only within a unit's sight. On the minimap it shows only with a powered outpost.
- **Hunting:** it targets the nearest **moving** unit on sand within 12 tiles (crawlers count double in its priority, being heavy and loud), approaching at 1.5 tiles/s. A unit that stops for 4 s loses its attention, and so does a unit on rock.
- **Attack:** next to its target, it surfaces with a 1 s warning (the ground bulges, a rumble sound, screen shake) and swallows every unit on that tile and the tiles around it with 30% chance each. It then sinks and sleeps for 30 s.
- **Driving off:** a thrasher that takes 400 damage (sonic weapons do double) dives and flees for 60 s.
- Thrashers ignore aircraft and buildings.

## 10. Fog of war
- **Three states per player:** unexplored (black), explored but not visible (terrain dimmed, enemy buildings as last seen, no units) and visible.
- **Sight:** a radius per unit and building, blocked by nothing (the salt flats are open). Update the visible set every 5 ticks.
- **Outpost:** the minimap needs a powered outpost and shows terrain, explored areas, and blips for units and buildings in the colours of their owners.
- **Hiding:** the AI obeys the fog. It acts only on what its own units and buildings have seen, and remembers enemy buildings it has seen.

## 11. Computer opponents
The AI is a set of managers running every 1 s, using the same commands and rules as the player.
- **Build manager:** follows a build order per faction, then reacts:
    - order: condenser, refinery, barracks, condenser, light factory, outpost, silo, heavy factory, turrets at the base edge facing the enemy, then the repair pad and research lab;
    - it adds condensers when power is above 85% used;
    - it lays slabs under buildings when credits are above 500;
    - it rebuilds destroyed structures.
- **Economy manager:**
    - keeps 2 crawlers per refinery, replacing losses at once;
    - builds a second refinery near the richest field reachable from its rock;
    - expands with a deploy rig to another rock plateau once it has 2,500 credits on Hard.
- **Army manager:**
    - keeps a defence squad of 4 units at home;
    - gathers attack waves at a rally point and sends them when the timer runs out: the first at 5 minutes (4 on Hard), then every 3 minutes, each wave 2 units bigger than the last, mixed by counters to what it has seen you build;
    - targets your crawlers first (if seen), then your nearest refinery, then the yard;
    - retreats units below 30% health to repair.
- **Difficulty:**

  | | Easy | Normal | Hard |
  |---|---|---|---|
  | AI build speed | 0.75× | 1× | 1× |
  | First wave | 7 min | 5 min | 4 min |
  | Wave growth | +1 | +2 | +3 |
  | Uses superweapon | no | yes | yes, aimed at crawlers |

  It never gets free units or credits.

## 12. Campaign
- **Territory map:** Kessra as a stylised map of 9 territories in a 3 × 3 arrangement. The player's faction starts in one corner and each AI faction in another; the last corner and the centre are neutral.
- **Choosing a battle:** after each mission, choose which bordering territory to attack next (with 1–3 choices). The territory decides the map (one of the three), the start position, the enemy faction or factions, and the difficulty (rising with each conquered territory).
- **Starting conditions** vary by mission: some start with only a rig, some with a small prepared base, and one is "Hold the line", where the enemy attacks every 90 s and you must survive 12 minutes.
- **Briefings:** short mentat-style text from your faction's advisor before each mission, 3–4 sentences, with the objective (destroy all, survive, or capture the enemy yard with an engineer).
- **Unlocks:** missions 1–2 limit the tech tree to the outpost; 3–4 add the heavy factory; 5–6 add the hangar and the upgrades; 7–9 add the palace.
- **Ending:** conquering the last enemy home territory (the corner) wins, with a short ending text per faction.
- **Saving:** campaign progress (faction, territories, mission number) goes to localStorage; missions themselves are not saved mid-battle.

## 13. Art direction
Top-down, clean and readable, with a sun-bleached salt world in which the brine and the faction colours glow.
- **Terrain** is generated once into an off-screen canvas from the map with seeded noise:
    - sand #d9b98a with darker ripple lines that follow a wind direction;
    - rock #7d6a58 with cracks and a lighter edge where it meets sand;
    - ridges as raised jagged rock with shadows to the south-east;
    - brine as clusters of turquoise crystals #44e0d0 with a soft glow, drawn in three densities by amount.
- **Faction colours:** Ostrava steel blue #4f78b8, Vey sand red #c85a3a, Halcyon gold-white #e6d38a with teal trim.
- **Buildings** have clear silhouettes:
    - condensers are domed with a spinning fan;
    - the refinery has a dock pad and a pulsing tank;
    - factories have big doors that open when a unit rolls out.

  Damage shows as smoke under 50% health and fire under 25%. A destroyed building leaves a scorch and rubble for 30 s.
- **Units:** distinct shapes (trikes, tanks with separate turrets, crawlers as wide tracked haulers with a scoop arm that moves while harvesting, infantry as small groups of 3 dots with rifles). Vehicles leave tracks on sand that fade over 10 s.
- **Effects:** muzzle flashes, tracer lines, rocket smoke trails, sonic waves as rippling translucent bands, and explosions with discs, debris and smoke.
- **Sidebar:** dark metal with a faction emblem, credits in a big counter whose digits roll, the power bar, the minimap, build buttons as icons drawn from the unit and building silhouettes with cost, and a radial progress sweep on the item being built.

## 14. Sound
Everything is synthesised with the Web Audio API through a master gain. M toggles mute and the setting persists. Positional sounds are panned and attenuated by distance from the view centre.
- **Acknowledgements:** short chirp sequences when ordering units; infantry high and quick, vehicles low and gruff, aircraft breathy. The three factions use different pitches and timbres.
- **Combat:** rifle (noise ticks), cannon (a thump plus noise), rockets (a whoosh), sonic (a wavering sine sweep), explosions (noise with a low boom).
- **Base and world:** construction (hammering ticks during builds), the factory door, a crawler unloading (a pouring noise), and the thrasher (a sub-bass rumble growing as it approaches a target, then a roar).
- **Alerts** use distinct tone patterns: "Construction complete", "Unit ready", "Low power", "Silos needed", "Our base is under attack", "Harvester under attack", "Thrasher sign". Under-attack alerts are rate-limited to once per 10 s.
- **Music:** an original sparse desert theme per faction (a drone, slow percussion and a modal melody), switching to a tense pulse when combat is near your base.

## 15. Screens and flow
States: `TITLE → (FACTION → CAMPAIGN_MAP → BRIEFING) | SKIRMISH_SETUP → BATTLE ⇄ PAUSED → RESULT → CAMPAIGN_MAP or TITLE`.
- **Title:** Campaign, Skirmish, Settings (game speed, scroll speed, volume) and Credits.
- **Skirmish setup:** map, your faction, opponents (1–2) with their factions and difficulties, starting credits (1,000 / 2,500 / 5,000), and thrashers on or off.
- **Result:** win or loss, time, units built, lost and killed, structures built and lost, brine harvested and spent, and a graph of credits over time.

## 16. Configuration and debug
`src/config.js` holds every number in this document: tick rates, tile size, harvest and unload rates, capacities, storage, slab penalties, build time divisor, power values, thrasher behaviour, sight radii, veterancy, damage modifiers, AI timings and difficulty tables. Faction data lives in `src/data/factions.js`. Nothing else hard-codes these values.

Append `?debug` to show:
- the frame rate and tick time;
- unit paths, AI manager states and the next wave timer;
- thrasher positions and targets (even unseen), and fog disabled with F.

`?map=2&faction=vey` starts a skirmish directly.

## 17. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Map and units:** terrain rendering from map 1, camera, selection, the A* move order, tanks with turret facing, and combat between two groups. *Playable: a battle sandbox.*
2. **Economy:** brine, crawlers with the full harvest-haul-unload loop, refinery docking, credits and storage, and the sidebar. *Playable: watch income come in.*
3. **Construction:** the yard, building with progress, placement rules with the ghost, slabs and decay, power, the tech tree, factories producing units, and fog of war. *Playable: build a base.*
4. **Opponent and danger:** thrashers, the AI with its build, economy and army managers, attack waves, win and loss. *Playable: a full skirmish.*
5. **Factions:** all three with their unique units, upgrades, passives, palaces and superweapons, plus engineers, carryalls and veterancy.
6. **Campaign and finish:** the territory map, briefings, missions with tech limits, maps 2 and 3, saving, sound polish and debug.

## 18. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors, and the maps match the given grids.
2. A crawler drives to brine, fills to 700, drives back, docks and unloads, and the credits rise only during unloading.
3. Destroying the only crawler stops income until a new one is built.
4. A thrasher ripple follows a moving vehicle on sand and swallows it, while units parked on rock are never attacked.
5. A building cannot be placed on sand or more than 2 tiles from your buildings, and the ghost shows red there.
6. A building placed without slab starts damaged and decays until repaired.
7. The heavy factory stays locked until the light factory and the outpost exist.
8. With power usage above production, production visibly slows and the minimap turns off.
9. Unexplored areas are black, and enemy buildings out of sight show as last seen.
10. The AI builds its own base, harvests with crawlers and sends its first wave at the configured time, with later waves larger.
11. The three factions have different unit lists and superweapons.
12. In the campaign, choosing a different territory leads to a different mission.
13. Campaign progress survives a reload. M mutes, P pauses, and switching tabs pauses.
