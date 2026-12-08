Build **Saltwind**, an original real-time strategy game inspired by Dune II, as a multi-file web game (index.html, style.css, src/*.js with classic script tags, Canvas 2D, no libraries, no image or sound files). This is a brief: every numbered requirement must work and be visible on screen, not just described in a comment. Keep to this scope: ONE skirmish on the map below, the player's faction against one computer opponent that builds its own base by the same rules.

**The game.** On the salt planet Kessra, glowing brine crystal is the only thing worth fighting for. The Ostrava Combine and the Vey Kindred each land a deploy rig on a rock plateau and race to harvest brine from the salt flats, while thrashers, burrowing eels the size of trains, hunt anything that rumbles across the sand. Wipe out every enemy building to win.

**Requirements**
1. **The map is this grid, exactly** (48 × 32 tiles of 24 px). `.` sand (drivable, cannot be built on, thrashers roam it), `#` rock (drivable and buildable), `^` ridge (infantry only), `:` brine field (sand holding brine), `*` brine bloom, `1` the player's start, `2` the opponent's start. Load it from `src/map.js`; do not change it. Draw the sand with soft procedural dune ripples, rock as darker cracked plates, ridges as raised jagged rock, and brine as glowing turquoise crystals on the salt, which fade as a tile is harvested.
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
2. **Camera, selection and orders.** The view scrolls by moving the mouse to the screen edge, by the arrow keys or by dragging the minimap, and the map is drawn top-down with a sidebar 200 px wide on the right. Units are selected by clicking or by dragging a box, and Shift adds to the selection. Ctrl + a digit stores a group and the digit recalls it. Right click orders a move, or an attack when on an enemy. Units find their way with A* over tiles in 8 directions, avoid each other, and turn their hulls and turrets to face their headings and targets.
3. **Brine is hauled, not trickled.** Credits come only from **crawlers**, the harvesters:
    1. A crawler drives to a brine tile, harvests 25 brine every 0.5 s, and is full at 700.
    2. It drives back to the nearest refinery, docks (one at a time, the others queue) and unloads at 100 per 0.5 s into credits.
    3. It goes back to the field.

    Each brine tile holds 300 and becomes plain sand when empty. Every refinery comes with one free crawler. A crawler destroyed or swallowed is income stopped, so protect it. Credits beyond storage are lost: each refinery stores 1,000 and each silo 1,500, and a flashing "SILOS NEEDED" warns of it.
4. **Thrashers.** Two thrashers roam under the sand. They can never cross rock. A thrasher is visible only as a moving ripple of sand when inside your sight.
    - It hunts the nearest **moving** vehicle or infantry on sand within 12 tiles, approaching at 1.5 tiles/s.
    - When it reaches the unit it surfaces with a 1 s rumble and shaking ground, then swallows the unit and anything else on that tile, and sinks.
    - It then sleeps for 30 s.
    - It can be driven off by dealing it 400 damage, after which it dives and flees for 60 s.

    Units on rock are always safe, and stopping on sand makes a thrasher lose interest after 4 s.
5. **Building from the construction yard.** Deploying the starting rig (select it, press D or double-click) turns it into a **construction yard**. The sidebar lists the structures that can be built now, with their prices. Clicking one starts building it while the price is taken gradually; when it is done it reads READY. Clicking READY shows a footprint ghost under the mouse, green where the placement is legal and red where it is not. A placement is legal only on rock, with every tile free, and within 2 tiles of one of your existing buildings. **Concrete slabs** (2 × 2, cheap) can be laid on rock first. A building placed without full slab under its footprint starts at 50% health and loses 1% of its health every 20 s until repaired, which costs credits and is toggled with a wrench on the building.
6. **Structures unlock structures.** The tech tree is:

    | Structure | Size | Cost | Power | Requires |
    |---|---|---|---|---|
    | Slab | 2×2 | 20 | 0 | yard |
    | Condenser | 2×2 | 300 | +100 | yard |
    | Refinery | 3×2 | 400 | −30 | condenser |
    | Silo | 2×2 | 150 | −5 | refinery |
    | Barracks | 2×2 | 300 | −20 | condenser |
    | Light factory | 2×2 | 400 | −20 | refinery |
    | Outpost (radar) | 2×2 | 400 | −30 | barracks |
    | Heavy factory | 3×2 | 600 | −35 | light factory and outpost |
    | Repair pad | 3×2 | 500 | −20 | heavy factory |
    | Gun turret | 1×1 | 150 | −10 | outpost |
    | Rocket turret | 1×1 | 300 | −20 | outpost and heavy factory |

    Locked items show greyed in the sidebar with "needs: …" on hover. Selecting a factory switches the sidebar to its units.
7. **Power.** Power is produced minus used, shown as a bar. When usage exceeds production, every build and production slows to half, the outpost's minimap goes dark, and turrets fire at half rate. Losing a condenser can cripple a base.
8. **Units.** These are the units, with their numbers:

    | Unit | From | Cost | HP | Speed | Weapon (damage, range, reload) | Notes |
    |---|---|---|---|---|---|---|
    | Trooper squad | barracks | 60 | 50 | 1.0 | rifle 6, 3, 1 s | crosses ridges; strong vs infantry |
    | Rocket squad | barracks | 100 | 50 | 0.9 | rocket 25, 5, 2.5 s | strong vs vehicles |
    | Scout trike | light | 150 | 100 | 3.0 | twin guns 5, 3, 0.4 s | fast, large sight 6 |
    | Crawler | heavy | 300 | 400 | 1.0 | none | harvester |
    | Battle tank | heavy | 350 | 300 | 1.3 | cannon 30, 4, 1.4 s | turret rotates |
    | Launcher | heavy | 450 | 150 | 1.1 | rockets 40×2, 8, 4 s | minimum range 3; cannot hit adjacent |
    | **Ostrava** Siege crawler | heavy | 700 | 600 | 0.8 | heavy cannon 60, 5, 2.5 s | only the Combine |
    | **Vey** Shrieker | heavy | 550 | 200 | 1.6 | sonic wave 35 in a line, 5, 2 s | hits all units in a line; only the Kindred |

    Speeds are in tiles per second. Damage against buildings is ×0.8 for rifles and ×1.5 for rockets and cannons. Units on sand trigger thrashers by moving.
9. **Fog of war.** Unexplored tiles are black. Explored tiles out of sight are drawn dimmed and show buildings as last seen, with no units. Sight comes from units (radius 3–6) and buildings (radius 4). The minimap appears only with a powered outpost, and shows terrain, explored areas and blips.
10. **An opponent that plays by the rules.** The AI (the Vey Kindred, at the `2` start) deploys its rig and builds its own base with the same costs, placement rules, tech tree and power. It harvests with real crawlers and replaces lost ones. It defends with turrets and units. It sends attack waves on a timer: the first at 4 minutes with 3 units, then every 3 minutes, each wave 2 units bigger and mixing types it can build, aimed at your crawlers or nearest buildings. It retreats damaged units to its repair pad. It never gets free units or credits.
11. **Look.** Top-down, clean pixel shapes drawn on the canvas:
    - sand #d9b98a with darker ripples, rock #7d6a58, brine crystals #44e0d0 with a soft glow;
    - Ostrava units and buildings in steel blue #4f78b8, Vey in sand red #c85a3a;
    - buildings with clear silhouettes (domed condensers, a refinery with a dock pad and a pulsing tank), damage smoke under 50% health, and fire under 25%;
    - explosions as expanding discs and debris, and tracks left in the sand that fade over 10 s.

    Selected units show green health bars and brackets.
12. **Sound and voice.** Synthesise everything with the Web Audio API: unit acknowledgements (short chirps that differ between infantry and vehicles), gunfire, cannon thumps, rocket whooshes, explosions, construction hammering, a deep rumble for the thrasher with the ground shaking, the "SILOS NEEDED" and "LOW POWER" alert tones, and an original sparse, droning desert music loop. M toggles mute.
13. **Winning and the HUD.** The sidebar shows credits counting up and down as they change, the power bar, the minimap, the build list and the progress of the current item. You win when every enemy building is destroyed and lose when all of yours are. Both end with a summary: time, units built and lost, and brine harvested. P pauses. Every number above (costs, HP, speeds, damages, timers, thrasher behaviour, AI wave schedule) lives in `src/config.js`, and the game reads it from there.

**Done when:** the game loads without console errors; crawlers visibly drive out, fill up, drive back and unload, and credits rise only when they unload; a thrasher ripple hunts a moving vehicle on sand and swallows it, while units on rock are safe; buildings can be placed only on rock near existing buildings, and unslabbed ones decay; locked structures unlock as their requirements are built; low power slows production; fog hides the unseen map; the AI builds a base, harvests, and attacks in growing waves; and destroying every enemy building wins.
