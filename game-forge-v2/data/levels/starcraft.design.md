Build **Riftfall**, an original real-time strategy game inspired by StarCraft, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
A rift has torn open over the moon Calder, and three peoples have come through it for its crystal and vent gas:
- **the Wardens:** human frontier engineers who build by hand, repair what breaks and pick up their whole base and move it;
- **the Skein:** a hive that grows: every creature hatches from larvae, every building is a worker transformed, and nothing grows off the living creep;
- **the Lattice:** crystalline machines that warp their structures in from elsewhere and shield themselves in light, but go dark without their Pillars.

The fun is asymmetry you feel in your hands. Each race asks a different question of the player, and the counters that matter (detection against cloak and burrow, vision against high ground, and upgrades that reach every unit on the field) are real.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `rng.js`, `data/maps.js`, `data/wardens.js`, `data/skein.js`, `data/lattice.js`, `data/campaigns.js`, `grid.js`, `pathfind.js` (A* plus flow fields), `steering.js`, `fog.js`, `creep.js`, `power.js`, `audio.js`, `input.js`, `entities.js`, `production.js` (one model per race), `economy.js`, `combat.js`, `abilities.js`, `upgrades.js`, `detection.js`, `ai.js`, `render.js`, `minimap.js`, `hud.js`, `campaign.js`, `screens.js`, `save.js`, `game.js`, `main.js`. No ES modules, no libraries, no external files.
- Canvas: the window size (minimum 1024 × 640). The map view fills it, with a console bar 160 px tall at the bottom (minimap, selection panel, command card). Tiles are 24 px; units move in continuous coordinates over the tile grid.
- A deterministic simulation at 16 ticks per second (seeded); render at the frame rate with interpolation. Speeds slower / normal / faster = 12 / 16 / 22 ticks per second.
- Pause on blur in single-player, and with P or F10.

## 3. Maps
Legend:

| Tile | Meaning |
|---|---|
| `.` | low ground |
| `,` | high ground |
| `^` | cliff, impassable |
| `/` | ramp |
| `m` | crystal field, impassable, mined from an adjacent tile |
| `g` | vent geyser, the extractor is built over it |
| `1` `2` | starts, the town hall is centred there |
| `x` | expansion site, drawn as a faint marker for town hall placement |

Load these maps exactly from `src/data/maps.js`.

**Shatterline (2 players):** mains in opposite corners on high ground with one ramp each, a natural expansion below each ramp, a western third base and a watchtower ledge.
```rift-map
.^^^^^^^^^^^^^^^^^^^............................................
^,,,,,,,,,,,,,,,,,,,^...........................................
^,,,m,m,,,,,,,,,,,,,^...................^^^^^^^.................
^,,mmm,,,,,,,,g,,,,,^...g..............^,,,,,,,^................
^,,m,,,,,,,,,,,,,,,,^...........mm.....^,,,,,,,^................
^,,m,,,,,,,,,,,,,,,,^............mm....^,,,,,,,^................
^,,m,,,,,,,,,,,,,,,,^.............m....^,,,,,,,^................
^,,m,,,,,,,,,,,,,,,,^.............m....^,,,,,,,^................
^,,m,,,,,1,,,,,,,,,,^.............m....^,,,,,,,^................
^,,,,,,,,,,,,,,,,,,,^......x............^^^/^^^.................
^,,,,,,,,,,,,,,,,,,,^...........................................
^,,,,,,,,,,,,,,,,,,,^...........................................
^,,,,,,,,,,,,,,,,,,,^...........................................
^,,,,,,,,,,,,,,,,,,,/...........................................
^,,,,,,,,,,,,,,,,,,,/...........................................
^,,,,,,,,,,,,,,,,,,,^...........................................
.^^^^^^^^^^^^^^^^^^^............................................
.......g........................................................
...m............................................................
...m.........................^^.................................
...m.........................^^.................................
...m......x..................^^.................................
....m........................^^.................................
....mm..........................................................
..........................................................mm....
.................................^^........................m....
.................................^^..................x......m...
.................................^^.........................m...
.................................^^.........................m...
............................................................m...
........................................................g.......
............................................^^^^^^^^^^^^^^^^^^^.
...........................................^,,,,,,,,,,,,,,,,,,,^
.........................................../,,,,,,,,,,,,,,,,,,,^
.........................................../,,,,,,,,,,,,,,,,,,,^
...........................................^,,,,,,,,,,,,,,,,,,,^
...........................................^,,,,,,,,,,,,,,,,,,,^
...........................................^,,,,,,,,,,,,,,,,,,,^
.................^^^/^^^............x......^,,,,,,,,,,,,,,,,,,,^
................^,,,,,,,^....m.............^,,,,,,,,,,2,,,,,m,,^
................^,,,,,,,^....m.............^,,,,,,,,,,,,,,,,m,,^
................^,,,,,,,^....m.............^,,,,,,,,,,,,,,,,m,,^
................^,,,,,,,^....mm............^,,,,,,,,,,,,,,,,m,,^
................^,,,,,,,^.....mm...........^,,,,,,,,,,,,,,,,m,,^
................^,,,,,,,^..............g...^,,,,,g,,,,,,,,mmm,,^
.................^^^^^^^...................^,,,,,,,,,,,,,m,m,,,^
...........................................^,,,,,,,,,,,,,,,,,,,^
............................................^^^^^^^^^^^^^^^^^^^.
```

**Ashfall Crossing (2 players):** mains east and west, with a central high-ground mesa reached by two ramps that controls the middle.
```rift-map
................................................................
........mm......................................................
...mmmmm..............................mmmmm.....................
...............g...........................mm...................
..................................g.............................
................................................................
..........x.....................................................
................................................................
.......................................x........................
................................................................
....................^^^.........................................
....................^^^.........................................
....................^^^.........................................
................................................................
.^^^^^^^^^^^^^^^^..............................^^^^^^^^^^^^^^^^.
^,,,,,,,,,,,,,,,,^............................^,,,,,,,,,,,,,,,,^
^,,m,,,,,,,,,,,,,^............................^,,,,,,,,,,,,,,,,^
^,,mm,,,,,,,g,,,,^........^^^^^/^^^^^^......../,,,,,,,,,,,,,,,,^
^,m,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^......./,,,,,,,,,,,,,,,,^
^,m,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,,,^
^,m,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,,,^
^,m,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,,,^
^,m,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,,,^
^,m,,,,,1,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,,,^
^,,,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,2,,,,,m,^
^,,,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,m,^
^,,,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,m,^
^,,,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,m,^
^,,,,,,,,,,,,,,,,^.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,m,^
^,,,,,,,,,,,,,,,,/.......^,,,,,,,,,,,,^.......^,,,,,,,,,,,,,,m,^
^,,,,,,,,,,,,,,,,/........^^^^^^/^^^^^........^,,,,g,,,,,,,mm,,^
^,,,,,,,,,,,,,,,,^............................^,,,,,,,,,,,,,m,,^
^,,,,,,,,,,,,,,,,^............................^,,,,,,,,,,,,,,,,^
.^^^^^^^^^^^^^^^^..............................^^^^^^^^^^^^^^^^.
................................................................
.........................................^^^....................
.........................................^^^....................
.........................................^^^....................
................................................................
........................x.......................................
................................................................
.....................................................x..........
................................................................
.............................g..................................
...................mm...........................g...............
.....................mmmmm..............................mmmmm...
......................................................mm........
................................................................
```

## 4. Economy
- **Crystal:** each `m` tile holds 1,500. A worker mines for 2 s next to a crystal tile, takes 5, carries it to the nearest town hall and drops it off on touching. Only one worker can mine a crystal tile at a time; others wait or move to the nearest free one. A drained tile becomes low ground (passable). Mineral lines of 8+ tiles near a town hall therefore saturate at about 16–20 workers.
- **Gas:** build the race's extractor on a geyser (Rig / Vent sac / Siphon, all 75 crystal except the Vent sac at 25). One worker at a time enters it for 1.5 s and leaves with 4 gas, so about 3 workers saturate it. Each geyser holds 2,500, then gives 1 per trip.
- **Display:** crystal, gas and supply at the top right, with icons. Spending fails with an alert ("Not enough crystal", "Not enough gas", "Supply blocked" or "Additional Pillars needed", whichever fits) and a race-specific tone.
- **Starting state:** a town hall, 4 workers, 50 crystal, and for the Skein 1 overseer and 3 larvae.

## 5. The three production models
### Wardens: build in person, repair, lift off
- **Construction:** select a rigger and choose a structure, then place it. The rigger walks to the site and builds, and the structure rises as a scaffold, only while a rigger is constructing it. If the rigger is ordered away or killed, construction halts and the half-built scaffold remains. Any rigger right-clicking it resumes it.
- **Repair:** riggers right-clicking a damaged mechanical unit or building repair it at the build rate, for 25% of its price in proportion to the HP restored. Auto-repair can be toggled per rigger.
- **Lift-off:** the Command Hub, Barracks, Factory and Starport can lift off (L) after 1.5 s and fly at 0.5 tiles/s. They cannot produce while airborne and land (L, then a target) on a legal footprint.
- **Supply:** supply depots give +8 each and the Command Hub +10. Depots can be lowered (to let units walk over them) and raised.
- **Medics:** heal biological units within 3 tiles at 2 HP/s, using 1 energy per 2 HP. Energy is 200 maximum, regenerating 0.6/s.
- **Survey flare:** a Command Hub ability, 50 energy. It reveals and detects a radius of 10 anywhere for 8 s.

### Skein: larvae and creep
- **Larvae:** each brood nest keeps up to 3, spawning 1 every 11 s while below 3. **All** Skein units come from larvae: select the nest (or a larva) and choose a unit; a larva becomes a cocoon that hatches when the build time ends. Skitterlings hatch in pairs. Larvae wriggle beside their nest and can be selected. With several nests selected, the order takes a larva from the nest with the most.
- **Buildings:** a tender morphs into a building where you place it, and is used up (refunded if cancelled). Skein buildings, except the brood nest and vent sac, can only be placed on creep.
- **Creep:** spreads from brood nests (radius 10) and creep nodes (radius 6), one tile further every 2 s until the radius is reached. When its source dies, it recedes 1 tile every 4 s from its outer edge. Skein ground units move 30% faster on creep. Creep blocks enemy construction (except on its edge) and is drawn over the terrain.
- **Supply:** overseers give +8 each and each nest +1. Overseers are slow flying units (0.6 tiles/s) and are **detectors** (radius 8). Losing them loses supply.
- **Regeneration:** Skein units and buildings regenerate 0.27 HP/s.
- **Burrow** (research at a nest, 100/100): Skein ground units can burrow (B) and become invisible except to detection. Burrowed units cannot attack, apart from the Lurker (see the roster).

### Lattice: warp-in, power and shields
- **Warp-in:** a shaper chooses a building and places it, and is free at once; the building warps in by itself over its build time as a glowing outline filling in. Several can warp at once.
- **Power:** every Lattice building except the Nexus, Pillars and Siphons must be placed within the radius-6.5 power field of a Pillar, shown as blue discs while placing. When no Pillar powers it, it goes dark: no production, no research, turrets inactive, and a "no power" icon until it is powered again.
- **Supply:** Pillars give +8 each and the Nexus +9.
- **Shields:** every Lattice unit and building has a separate shield bar that takes damage first, regenerating at 2/s after 7 s without damage. Health never regenerates (only at a Shield battery, see the roster). Shields take full damage from every attack, ignoring the unit's armour type (shield armour comes from its own upgrade).
- **Warp gates** (research at the Resonance core, 50/50): a Gateway can warp a unit in at any powered tile in sight instead of producing it at the building, with a 20 s cooldown per gate.

## 6. Rosters
Costs are crystal/gas, time in seconds, speed in tiles/s, and weapons as damage / range in tiles / cooldown in seconds. Armour types are light, armoured and massive; damage types are normal, explosive (×0.5 light, ×0.75 medium, ×1 armoured) and concussive (×1 light, ×0.5 medium, ×0.25 armoured).

**Wardens**

| Unit | From | Cost | Time | Supply | HP | Armour | Speed | Weapon | Notes |
|---|---|---|---|---|---|---|---|---|---|
| Rigger | Hub | 50 | 13 | 1 | 60 | light, mech | 2.8 | 5 / 0.5 / 1.1 | builds, repairs |
| Rifleman | Barracks | 50 | 15 | 1 | 45 | light, bio | 2.3 | 6 / 5 / 0.9 | Stim (research): +50% fire rate, −10 HP |
| Medic | Barracks (Academy) | 50/25 | 19 | 1 | 60 | light, bio | 2.3 | heals | energy |
| Flamer | Barracks (Academy) | 50/25 | 15 | 1 | 50 | light, bio | 2.3 | 8 concussive in a cone / 2 / 1.5 | hits everything in the cone |
| Walker tank | Factory | 150/100 | 32 | 3 | 150 | armoured, mech | 2.0 | 30 explosive / 7 / 1.9 | Siege mode (research): 70 explosive / 12 / 3.0, splash 1.5, minimum range 2, immobile |
| Wraithwing | Starport | 150/100 | 40 | 2 | 120 | armoured, mech, air | 4.0 | 20 / 5 / 1.8 against air, 8 against ground | Cloak (research): 25 energy, then 1 energy/s |
| Survey drone | Starport | 100/225 | 50 | 2 | 200 | armoured, mech, air | 2.6 | none | detector, radius 9 |
| Dropship | Starport | 100/100 | 37 | 2 | 150 | armoured, mech, air | 3.4 | none | carries 8 supply, heals bio inside |

Structures: Command Hub 400; Supply depot 100; Rig 75; Barracks 150 (needs Hub); Engineering bay 125 (infantry upgrades); Missile turret 100 (needs bay; air attack 20 / 7 / 1.5; detector radius 7); Bunker 100 (needs barracks; holds 4 infantry, +1 range); Academy 150 (needs barracks; medic, flamer, Stim); Factory 200/100 (needs barracks); Armory 100/50 (vehicle and ship upgrades); Starport 150/100 (needs factory).

**Skein**

| Unit | From | Cost | Time | Supply | HP | Armour | Speed (creep ×1.3) | Weapon | Notes |
|---|---|---|---|---|---|---|---|---|---|
| Tender | larva | 50 | 13 | 1 | 40 | light, bio | 2.8 | 5 / 0.5 / 1.1 | becomes buildings |
| Skitterlings ×2 | larva (Spawning pit) | 50 | 18 | 1 | 35 each | light, bio | 3.6 | 5 / 0.5 / 0.6 | Adrenal (research): +40% speed |
| Spitter | larva (Spitter den) | 75/25 | 20 | 1 | 80 | light, bio | 2.3 | 10 explosive / 4 / 1.1, hits air | range +1 research |
| Rampager | larva (Rampager cavern) | 200/200 | 40 | 4 | 400 | armoured, bio | 2.5 | 20 / 1 / 0.9, splash 0.8 | massive |
| Lurker | morph from Spitter (Lurker den) | +50/100 | 25 | 2 | 125 | armoured, bio | 2.6 | spines in a 7-tile line, 20 / 6 / 2.0 | attacks only while burrowed |
| Gloomwing | larva (Spire) | 100/100 | 33 | 2 | 120 | light, bio, air | 4.2 | 9 bouncing to 3 targets / 3 / 1.5 | air-to-ground and air |
| Overseer | larva | 100 | 25 | −8 | 200 | armoured, bio, air | 0.6 | none | detector, radius 8; Speed (research): 1.6 |

Structures: Brood nest 300 (larvae, creep, burrow research); Vent sac 25; Spawning pit 200; Creep node 75 (creep radius 6; can morph into a Spore stalk for 75: air attack 15 / 7 / 1.2, detector radius 7, or a Spine stalk for 75: ground attack 25 / 7 / 1.5); Evolution pit 75 (upgrades); Spitter den 100/50 (needs pit); Lurker den 100/150 (needs den); Rampager cavern 150/250 (needs den); Spire 200/200 (needs den).

**Lattice**

| Unit | From | Cost | Time | Supply | HP + shields | Armour | Speed | Weapon | Notes |
|---|---|---|---|---|---|---|---|---|---|
| Shaper | Nexus | 50 | 13 | 1 | 20+20 | light, mech | 2.8 | 5 / 0.5 / 1.1 | warps buildings |
| Sentinel | Gateway | 100 | 27 | 2 | 100+60 | light, bio | 2.3 | 8×2 / 0.5 / 1.3 | Charge (research): leaps 4 tiles to its target |
| Lancer | Gateway (Resonance core) | 125/50 | 30 | 2 | 100+80 | armoured, mech | 2.6 | 20 explosive / 6 / 1.8, hits air | |
| Shade | Gateway (Shade archive) | 125/125 | 36 | 2 | 40+80 | light, bio | 2.8 | 45 / 0.5 / 1.7 | permanently cloaked |
| Eye | Robotics bay | 25/75 | 20 | 1 | 40+20 | light, mech, air | 2.0 | none | permanently cloaked detector, radius 9 |
| Skyray | Stargate | 250/150 | 43 | 3 | 120+60 | armoured, mech, air | 3.3 | beam 14, ramping to ×3 over 4 s on one target / 6 / 0.3 | |
| Shield battery | Shaper (building) | 100 | 30 | — | 150+150 | building | — | restores 3 shields/s to friendly units within 6, using its 100 energy | |

Structures: Nexus 400; Pillar 100; Siphon 75; Gateway 150 (needs Pillar); Forge 150 (ground upgrades; allows the Spire cannon); Spire cannon 150 (ground and air 20 / 7 / 1.25; detector radius 7; needs Forge); Resonance core 150 (needs gateway; Lancer, warp gates); Shade archive 125/160 (needs core); Robotics bay 150/100 (needs core); Stargate 150/150 (needs core).

- **Supply cap:** 200 for every race. Used / maximum is shown at the top, and production that would exceed it is refused with the race's "need supply" alert.
- **Tech:** a locked item on the command card is greyed out, with its requirement on hover.

## 7. Combat rules
- **Damage:** `max(0.5, damage × type multiplier − armour)`. Upgrades add +1 damage per level per weapon (+2 for Walker tanks in siege and Rampagers) and +1 armour per level. **Upgrades apply at once to every existing and future unit of their category.**
- **Shields:** absorb damage before HP with only the shield upgrade's armour. Spillover goes to HP after armour.
- **High ground:**
    - low-ground units cannot see high-ground tiles; they need a unit up there, an air unit, a flare or a detector-flier;
    - a unit cannot be attacked by something that cannot see it;
    - shots from low to high ground miss 30% of the time (shown as a ricochet spark), and ramps count as low ground.
- **Cloak and burrow:** cloaked and burrowed units are untargetable and invisible to an enemy unless inside one of that enemy's detectors' radii. They still show a faint refractive shimmer that the player can notice but not click. Detection lasts while in the radius; when it lapses, attacks in progress stop.
- **Splash** damage falls off from 100% at the centre to 50% at the edge, and siege tanks hurt friendly units in the splash.
- **Behaviour:** idle units auto-acquire targets in range, preferring units that attack over workers and buildings. Attack-move engages anything on the way; Hold position never moves.
- **Spellcasters** (medics, Wraithwing cloak, Survey drone, Shield battery, Survey flare) use energy: 200 maximum (Hub 200), regeneration 0.6/s, starting at 50.

## 8. Upgrades
Each race has three upgrade lines with 3 levels (costs 100/100, 175/175, 250/250; times 160, 190 and 220 s). Level 2 needs the race's mid-tech building (Armory, Lurker den or Resonance core), and level 3 its high-tech building (Starport, Spire or Stargate).
- **Wardens:** Infantry weapons, Infantry armour (Engineering bay), Vehicle and ship plating (Armory).
- **Skein:** Melee claws, Spitter acid (missile), Carapace (Evolution pit).
- **Lattice:** Ground weapons, Ground armour, Shields (Forge).

Show the upgrade level as small icons in the selection panel of every affected unit, and confirm on completion with a race-specific alert.

## 9. Controls and interface
- **Selection:** click; box; Shift to add or remove; double-click or Ctrl-click to select all of a type on screen; up to 24 units at once.
- **Groups:** Ctrl + 1–0 stores a group and the digit recalls it (twice centres the camera).
- **Orders:**
    - right click acts by context: move, attack, mine, return cargo, repair, enter a bunker or dropship, set the rally;
    - command card hotkeys: A attack, S stop, H hold, P patrol, M move, B build menu, V advanced build, and one key per unit or ability as shown on the card;
    - Shift queues orders (draw queued waypoints as a line).
- **Smart casting:** with several casters selected, an ability is cast by one caster only, the nearest with enough energy.
- **Console bar:**
    - the minimap at the left, with terrain, fog, units and alert pings;
    - the selection panel in the middle: one unit's portrait and stats, or a grid of up to 24 icons with health and shield bars;
    - the command card at the right: a 3 × 3 grid of buttons with hotkeys, drawn as simple glyph icons.
- **Production:** a building's queue holds 5. Nests show larvae and cocoons. Buildings show progress bars, and a rally flag when selected.
- **Alerts:** "Your base is under attack" (with a red ping on the minimap; Space jumps to it), "Research complete", "Upgrade complete", "Not enough …", "Supply blocked", "Larva available" (Skein, subtle) and "Building powered down" (Lattice).

## 10. Fog of war and vision
- **Three states:** unexplored (black), explored (dim terrain, buildings as last seen) and visible.
- **Sight radii:** workers 7, most ground units 8–9, air 9–11, buildings 9, overseers 11. Recompute per player every 4 ticks with a grid stamp, applying the high-ground rule: a unit on low ground sees no high-ground tiles; a unit on high ground sees both.
- **Hiding:** enemy units outside visibility are not drawn. The AI follows the same fog.

## 11. Computer opponents
The AI uses only the commands a player has, with the same rules and the same production model as its race.
- **Economy:**
    - workers to 16 on crystal per base, plus 3 per geyser;
    - expands to its natural at 6 minutes on Normal (4 on Hard), and to a third at 12;
    - Skein: keeps larvae in use, keeps supply 8 ahead with overseers, and spreads creep nodes toward its expansions;
    - Lattice: places Pillars to power new buildings, and backup Pillars once it has 3 gates;
    - Wardens: keeps riggers on scaffolds until they finish, and repairs.
- **Build:** a per-race build order to its mid-tech, then reactive production. It counters what it has seen (Flamers or Spitters against swarms of light units, Lancers or tanks against armour, anti-air when it sees air). It builds detectors after seeing cloak or burrow, and gets every upgrade line.
- **Army:**
    - holds at its natural until the attack timer;
    - waves at 5 minutes, then every 2.5 minutes, each 30% larger, attack-moving to the nearest known enemy base;
    - retreats when its strength falls below 40% of the defenders it sees;
    - Wardens siege tanks on high ground and lift off threatened buildings; Skein burrow wounded units on creep; Lattice warp in at Pillars near the front.
- **Difficulty:**

  | | Easy | Normal | Hard |
  |---|---|---|---|
  | APM limit | 30 | 90 | 180 |
  | Uses counters | no | yes | yes |
  | First wave | 7 min | 5 min | 4 min |

  There are no resource bonuses at any level.

## 12. Campaigns
Each race has its own campaign of 3 missions with briefings told from its side, on the two maps with scripted conditions. There is no shared campaign; the three can be played in any order.
- **Wardens, "Hold Calder Station":**
    1. Build a base and survive 3 Skein waves.
    2. Lift your base off a collapsing plateau and land it at the natural before the creep reaches it.
    3. Destroy the Skein hive on Ashfall's mesa, with a Survey drone to find its burrowed Lurkers.
- **Skein, "The Grove Wakes":**
    1. Start with one nest and 4 tenders, and grow to 3 nests.
    2. Destroy a Warden mining outpost without losing your overseers.
    3. Overrun a Lattice fortress by killing its Pillars to cut its power.
- **Lattice, "Return of the Light":**
    1. Warp in a base far from home and defend the first Pillar.
    2. Escort a Shield battery convoy across Shatterline.
    3. Crack a Warden siege line on high ground with Shades and Eyes.

Each briefing is 3–5 sentences with an objective panel. Progress per campaign goes to localStorage, and finishing all three shows a short shared epilogue.

## 13. Art direction
A dusty purple moon under a torn sky: clear terrain levels, glowing resources, and three races with unmistakable shape languages.
- **Terrain** is pre-rendered into an off-screen canvas:
    - low ground #4a4258 with speckle noise, high ground #5f5670;
    - cliffs #2c2636 with a highlighted top edge and a drop shadow onto low ground, ramps as sloped strips;
    - crystal shards #6fe3ff in faceted clusters with a pulse;
    - geysers as vents with green gas #8fe36f puffs, and extractors drawn over them.
- **Creep:** an animated purple layer #6a2a6a with darker veins and a soft irregular edge that grows and recedes tile by tile.
- **Races:**
    - Wardens: olive #7a8a4a and steel, boxy, riveted shapes, with lights blinking;
    - Skein: purple-brown #8a4a6a, organic, segmented, breathing (scaled ±2% on a sine);
    - Lattice: gold #d8b45a with cyan glows, smooth curves, units hovering slightly with a shadow; shields flash as a hexagonal shimmer when hit.
- **Player colours** are tinted on trim (blue, red, teal, yellow).
- **Units:** silhouettes readable at 24 px, with weapon effects: tracers, acid globs, siege shells with a visible arc, flame cones, lancer bolts, skyray beams, lurker spine lines erupting along the ground.
- **Effects and selection:** cloaked units are drawn as a distorted outline at 15% alpha with a ripple. Selection circles are green (own), red (enemy) or yellow (neutral). Health bars are green, then yellow, then red; shields blue; energy purple.

## 14. Sound
Everything is synthesised with the Web Audio API through a master gain. M toggles mute and the setting persists. World sounds are panned and attenuated by distance from the view centre.
- **Acknowledgements** per unit type, one of 3 variants:
    - Wardens: radio-like band-passed square chirps with a click;
    - Skein: wet gurgles (filtered noise with pitch bends);
    - Lattice: harmonic chimes (sines in fifths).
- **Weapons:** rifles (noise ticks), the siege boom (low sine plus noise), flame (shaped noise), acid (a splat), lancer bolt (a descending sine zap), beam (a sustained buzz rising with the ramp), and spines (a crackle travelling along the line).
- **Construction and production:** construction ratchets, the warp-in shimmer (a rising chord with noise), larva hatching (a squelch), lift-off (an engine hum).
- **Alerts:** distinct tone patterns for each alert in §9, per race.
- **Music:** original ambient loops per race: Wardens a slow, gritty blues-rock pulse, Skein a dark organic drone with heartbeat percussion, Lattice a choir-like pad with bells. Tension rises when combat is on screen.

## 15. Screens and flow
States: `TITLE → (CAMPAIGN_SELECT → BRIEFING) | SKIRMISH_SETUP → GAME ⇄ MENU → SCORE → TITLE or next mission`.
- **Title:** Campaigns, Skirmish, Settings (game speed, scroll speed, volume, hotkey sheet) and Credits.
- **Skirmish setup:** map, your race and colour, opponent race (or random) and difficulty.
- **Score screen:** units produced, killed and lost; structures built and razed; resources gathered and spent per type; APM; time; and a timeline graph of army supply.

## 16. Configuration and debug
`src/config.js` holds every number in this document: tick rates, mining amounts and times, larva timer, creep radii and spread rates, power radius, shield regeneration and delay, supply values, energy, the damage table, high-ground miss chance, sight radii, upgrade costs, AI timings and difficulty tables. The race rosters live in `src/data/`. Nothing else hard-codes these values.

Append `?debug` to show:
- the frame rate and tick time;
- unit paths and flow fields, power fields and creep sources for all players;
- AI state and the next wave timer;
- detector radii.

F toggles fog off in debug. `?map=ashfall&race=skein&vs=lattice` starts a skirmish directly.

## 17. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Map and control:** terrain from Shatterline with high ground and ramps, camera, selection, groups, A* plus steering, and one race's worker and two combat units fighting. *Playable: a battle sandbox.*
2. **Economy and the Wardens:** crystal and gas mining, supply, the Wardens' full production model (rigger construction that halts and resumes, repair, lift-off, medics), fog of war and the high-ground rule. *Playable: build and fight as the Wardens.*
3. **The Skein and the Lattice:** larvae and cocoons, tender morphing, creep spread and recession, overseers as supply; then warp-in, Pillar power fields, dark buildings and shields with regeneration. *Playable: all three races in skirmish.*
4. **Opponent:** the AI with its per-race production model, expansion, waves and retreat; win, loss and score screen. *Playable: a full skirmish.*
5. **Depth:** the full rosters, detection with cloak and burrow, splash and siege mode, upgrades that apply at once to every unit, abilities and energy, and Ashfall Crossing.
6. **Campaigns and finish:** three campaigns with briefings and scripted objectives, saving, sound polish and debug.

## 18. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors, and the maps match the given grids.
2. A Warden scaffold stops rising when its rigger leaves and resumes when another rigger clicks it.
3. A Warden Barracks lifts off, flies, lands elsewhere and produces again.
4. A Skein nest holds at most 3 larvae, refilling one every 11 s, and every Skein unit consumes one.
5. A Skein building cannot be placed off creep, a new creep node spreads creep tile by tile, and creep recedes after its source dies.
6. A Lattice Gateway cannot be placed outside Pillar power and goes dark when its Pillar is destroyed.
7. A Lattice unit's shields regenerate after 7 s without damage, while its health does not.
8. Supply blocks production at the cap, and each race raises its cap differently (depots, overseers, Pillars).
9. Units on low ground cannot target enemies on high ground without a spotter, and with one they miss about 30% of shots.
10. Cloaked Shades and burrowed Lurkers cannot be targeted until a detector is near.
11. Finishing a weapons upgrade raises the damage of units already on the field.
12. The AI plays its race's production model and attacks in growing waves.
13. Each race's campaign has its own missions, and progress survives a reload. M mutes, P pauses, and switching tabs pauses.
