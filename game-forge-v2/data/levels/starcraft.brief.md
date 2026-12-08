Build **Riftfall**, an original real-time strategy game inspired by StarCraft, as a multi-file web game (index.html, style.css, src/*.js with classic script tags, Canvas 2D, no libraries, no image or sound files). This is a brief: every numbered requirement must work and be visible on screen, not just described in a comment. Keep to this scope: ONE skirmish map, three races with small rosters, and one computer opponent. What makes it Riftfall is that the three races **produce in genuinely different ways**, not that they have different stats.

**The game.** A rift has torn open over the moon Calder, and three peoples have come through it for its crystal and vent gas. The Wardens are hard-bitten human frontier engineers. The Skein are a hive that grows out of the ground. The Lattice are crystalline machines that warp their buildings in from elsewhere. Pick one, build an economy, and destroy every enemy building.

**Requirements**
1. **The map is this grid, exactly** (64 × 48 tiles of 24 px). `.` low ground, `,` high ground, `^` cliff (impassable), `/` ramp (joins low and high ground), `m` crystal field (impassable, mined from beside it), `g` vent geyser, `1` and `2` the start positions (a town hall is placed centred on them), `x` expansion sites. Load it from `src/map.js`; do not change it. High ground is drawn lighter with a cliff edge and a shadow below it.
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
2. **Two resources.** Each crystal tile holds 1,500. A worker mines 5 per trip (2 s of mining) and carries it to the nearest town hall. Vent gas can be collected only after building the race's extractor on a geyser. A worker carries 4 gas per trip and only one worker can be inside at a time, so about 3 workers saturate it. Each geyser holds 2,500 and then gives 1 per trip. Crystal and gas are shown at the top of the screen beside supply.
3. **Wardens build with their workers.** A Warden **rigger** must stay at the site to build: the structure rises while the rigger works and stops if it leaves, and another rigger can resume it. Riggers repair mechanical units and buildings, costing a fraction of their price. Supply comes from **supply depots** (+8 each, plus +10 from the Command Hub). **Lift-off:** the Command Hub, Barracks and Factory can lift off (L), fly slowly at 0.5 tiles/s and land anywhere legal, but they produce nothing while airborne. A **medic** automatically heals nearby wounded biological units at 2 HP/s, using her energy.
4. **The Skein grow from larvae.** Each **brood nest** holds up to 3 **larvae**, gaining one every 11 s until it has 3. **Every** Skein unit, including workers, is a larva morphing into it: select the nest, choose a unit, and one larva becomes a cocoon that hatches when done. A **tender** (worker) builds by morphing into the building and is used up. Skein buildings may only be placed on **creep**: purple living ground that spreads from nests (radius 10) and creep nodes (radius 6) by 1 tile every 2 s until it reaches its radius, and recedes slowly when its source dies. Supply comes from **overseers** (+8 each, plus +1 per nest), which are slow flying units, so supply can be shot down.
5. **The Lattice warp in.** A Lattice **shaper** starts a building with one click: the shaper is then free, and the building completes on its own as a glowing outline filling in. Every Lattice building except the Nexus and Pillars must be placed inside the power field of a **Pillar** (radius 6.5, drawn as a soft blue disc while placing). A building whose Pillar dies goes dark, stops working and shows a "no power" icon until it is powered again. Pillars give supply (+8, plus +9 from the Nexus). Every Lattice unit and building has **shields**: a separate blue bar that absorbs damage first and regenerates at 2 per second after 7 s without damage, while their health never regenerates.
6. **Rosters.** Costs are crystal/gas; speed is in tiles/s; weapons are damage / range in tiles / cooldown in seconds.

    | Race | Unit | From | Cost | Supply | HP (+shield) | Speed | Weapon | Bio/Mech |
    |---|---|---|---|---|---|---|---|---|
    | Wardens | Rigger | Command Hub | 50 | 1 | 60 | 2.8 | 5 / 0.5 / 1.1 | mech |
    | Wardens | Rifleman | Barracks | 50 | 1 | 45 | 2.3 | 6 / 5 / 0.9 | bio |
    | Wardens | Medic | Barracks | 50/25 | 1 | 60 | 2.3 | heals | bio |
    | Wardens | Walker tank | Factory | 150/100 | 3 | 150 | 2.0 | 30 / 7 / 1.9 | mech |
    | Skein | Tender | larva | 50 | 1 | 40 | 2.8 | 5 / 0.5 / 1.1 | bio |
    | Skein | Skitterlings ×2 | larva | 50 | 1 | 35 each | 3.6 | 5 / 0.5 / 0.6 | bio |
    | Skein | Spitter | larva | 75/25 | 1 | 80 | 2.3 | 10 / 4 / 1.1 | bio |
    | Skein | Overseer | larva | 100 | 0 | 200 | 0.6 | none, flies | bio |
    | Lattice | Shaper | Nexus | 50 | 1 | 20+20 | 2.8 | 5 / 0.5 / 1.1 | mech |
    | Lattice | Sentinel | Gateway | 100 | 2 | 100+60 | 2.3 | 8×2 / 0.5 / 1.3 | bio |
    | Lattice | Lancer | Gateway | 125/50 | 2 | 100+80 | 2.6 | 20 / 6 / 1.8, hits air | mech |

    Structures:

    | Race | Structure | Cost | Requires | Does |
    |---|---|---|---|---|
    | Wardens | Command Hub | 400 | — | riggers, drop-off, lifts off |
    | Wardens | Supply depot | 100 | — | +8 supply |
    | Wardens | Rig | 75 | — | extractor |
    | Wardens | Barracks | 150 | hub | riflemen, medics, lifts off |
    | Wardens | Factory | 200/100 | barracks | walker tanks, lifts off |
    | Skein | Brood nest | 300 | — | larvae, creep, drop-off |
    | Skein | Vent sac | 25 | — | extractor |
    | Skein | Spawning pit | 200 | nest | allows skitterlings |
    | Skein | Spitter den | 100/50 | pit | allows spitters |
    | Skein | Creep node | 75 | — | creep radius 6 |
    | Lattice | Nexus | 400 | — | shapers, drop-off |
    | Lattice | Pillar | 100 | — | +8 supply, power field |
    | Lattice | Siphon | 75 | — | extractor |
    | Lattice | Gateway | 150 | Pillar | sentinels and lancers |
    | Lattice | Resonance core | 150 | gateway | allows lancers |

    Production queues hold 5 items, apart from the Skein's larvae. Units appear at a rally point, set by right-clicking with the building selected.
7. **Supply is a hard cap.** Supply used is shown as "used / max" (maximum 200). An order that would exceed the cap is refused with a "supply blocked" alert and sound.
8. **High ground matters.** Units on low ground cannot see onto high ground: high tiles are hidden from them unless one of your units is up there or flying. A unit cannot target what it cannot see. Shots fired from low ground at a target on high ground miss 30% of the time (show the miss as a ricochet). Ramps count as low ground.
9. **Control and fog.** Units are selected by click or box, up to 12 at once. Shift adds to the selection, Ctrl + digit stores a group and the digit recalls it. Right click orders a move, an attack, mining (on a crystal or extractor) or repair (a rigger on mechanical things). A + click is an attack-move and S stops. Paths use A* on the tile grid with local steering so groups flow round each other. Fog of war: unexplored tiles are black, explored tiles out of sight are dim with buildings as last seen, and visible tiles are in full colour, with sight radii given per unit (7–9 for buildings). The minimap in the lower left shows terrain, fog and blips.
10. **An opponent that plays by its race's rules.** The AI plays one of the two races the player did not pick, at random, using that race's real production model: Wardens build with riggers that stay, the Skein spend larvae and keep to creep, and the Lattice warp in inside Pillar fields. It mines both resources (saturating 16 workers on crystal and 3 on gas), keeps its supply ahead, and builds defenders. It sends attack waves at 5 minutes and then every 2.5 minutes, each 30% larger. It never gets free resources or units.
11. **Look.** A dusty purple moon:
    - low ground #4a4258, high ground #5f5670, cliffs #2c2636 with highlighted edges;
    - crystals as faceted cyan shards #6fe3ff, geysers as vents puffing green gas #8fe36f;
    - creep as an animated purple organic layer #6a2a6a with veins, drawn over the ground with an irregular edge.

    Each race has its own shape language: Wardens boxy and riveted in olive #7a8a4a, Skein organic and segmented in purple-brown #8a4a6a, Lattice smooth gold #d8b45a with cyan glows. Selected units show green circles, health bars and blue shield bars.
12. **Sound.** Synthesise everything with the Web Audio API:
    - acknowledgements per race: Wardens as radio-like square chirps, Skein as wet gurgles from filtered noise with pitch bends, Lattice as harmonic chimes;
    - weapons, deaths, construction, warp-in shimmer, larva hatching;
    - alerts for "supply blocked", "not enough crystal", "not enough gas" and "under attack";
    - an original ambient pulsing loop that differs per race.

    M toggles mute.
13. **Setup, winning and tuning.** A setup screen chooses your race and the AI's (or random). The game starts with the town hall and 4 workers, 50 crystal and the matching supply. You win by destroying every enemy building and lose when all of yours are gone. A summary shows resources gathered, units produced and lost, and time. P pauses. Every number above (costs, stats, timings, radii, regeneration, AI waves) lives in `src/config.js`, and the game reads it from there.

**Done when:** the game loads without console errors; a Warden building stops rising when its rigger walks away and resumes when one returns; a Warden building lifts off, flies and lands; Skein units can only be made by spending larvae and the nest refills them one at a time; Skein buildings cannot be placed off creep, and creep visibly spreads from a new node; Lattice buildings cannot be placed outside Pillar power, and go dark when their Pillar dies; Lattice shields regenerate but health does not; supply blocks production at the cap; units on low ground cannot see or target onto high ground without a spotter; the AI plays its own race's production model; and destroying every enemy building wins.
