Build **Emberdeep**, an original isometric action RPG inspired by Diablo, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
The abbey of Hollowmere burned forty years ago, but its crypts never cooled. Now the town's dead walk up the stairs at night. A Warden, a Ranger or a Hexer descends through four crypt floors and four floors of the Ember Caves beneath them to put out the Hearth Mother, the fire that will not die. The fun is the loop: click into the dark, fight what wakes, and pick through rolled loot for the one item that changes how your hero plays.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `rng.js`, `data/items.js`, `data/affixes.js`, `data/monsters.js`, `data/spells.js`, `iso.js`, `dungeon.js` (generators), `pathfind.js`, `fov.js`, `audio.js`, `input.js`, `entities.js`, `combat.js`, `ai.js`, `loot.js`, `inventory.js`, `spells.js`, `town.js`, `render.js`, `ui.js`, `save.js`, `game.js`, `main.js`. No ES modules, no libraries, no external files.
- Canvas: 960 × 540 logical pixels, scaled to fit the window (whole numbers when possible). UI panels are drawn on the canvas, not as DOM, so the game is one surface.
- Fixed-step simulation at 60 Hz; render each animation frame.
- A seeded random generator (mulberry32). The run seed is chosen at New hero; each floor uses hash(runSeed, floor), and loot uses a separate stream so the floor layouts stay reproducible.
- Pause when the tab loses focus, or when a full-screen panel (Esc menu) is open.

## 3. Isometric view
- Tiles are 64 × 32 diamonds. Tile (tx, ty) has its top corner at `sx = (tx − ty)·32 − camX`, `sy = (tx + ty)·16 − camY`. Inverse (mouse to tile): `tx = floor((mx/32 + my/16)/2)`, `ty = floor((my/16 − mx/32)/2)` with the camera added to mx and my.
- **Draw order:** all floor tiles first, then everything else (walls, doors, actors, items, effects) sorted by (tx + ty), then by sub-tile depth for actors between tiles. Walls are blocks 64 wide and 48 tall, drawn with lit faces facing south-west and south-east.
- **Cutaway:** a wall within 2 tiles in front of the player (larger tx + ty) that overlaps the player's sprite draws at 30% opacity.
- **Camera:** it centres on the player, eased at 10 /s. Shake on boss attacks.
- **Hover:** the tile under the cursor gets a faint diamond outline. Under a monster, the monster's name, life bar and modifiers appear at the top centre. Under an item, its name appears in its quality colour.

## 4. Movement and pathfinding
- Left click on floor walks there by A* over 8 directions. Diagonals cost 1.414 and may not cut a wall corner. Use octile distance as the heuristic, and the nearest reachable tile if the target is blocked. Holding the button re-targets every 0.2 s.
- Walk speed 4 tiles/s. Movement is continuous between tile centres; actors occupy a tile and reserve the next one, so they do not stack.
- **Doors** open when walked into. Barrels and urns break on attack and may drop gold or potions (20%).
- **Facing** is one of 8 directions from the last step or attack target.

## 5. Dungeon generation
Every floor is 56 × 56. Check connectivity with a flood fill from the stairs up; regenerate with seed + 1 if any floor tile is unreachable or if fewer than 7 rooms fit.
- **Crypt floors 1–4** (rooms and corridors):
    1. Place 8–14 rooms of 5–11 tiles a side, with no overlap and a 1-tile margin.
    2. Build a minimum spanning tree over the room centres plus 15% extra edges, and carve L-shaped corridors (1 wide on 1–2, 2 wide on 3–4).
    3. Put doors on 30% of room entrances.
    4. Put the stairs up in the first room and the stairs down in the room farthest from it by path distance.
    5. Add 1–2 special rooms per floor: an ossuary (bones, an extra pack), a chapel (a shrine) or a sealed vault (a locked door opened by a lever elsewhere on the floor, holding a chest).
- **Ember Caves floors 5–8** (cellular automata):
    1. Fill 45% of cells as wall at random, apply the 4-5 rule (a cell is wall if 5 or more of its 8 neighbours are walls) 5 times, and keep the largest open region.
    2. Place lava pools: blobs of 4–12 tiles that block movement, glow and are a light source.
    3. Put the stairs down at the open tile farthest from the stairs up.
- **Fixed rooms:** the boss chambers on floors 4 and 8 (§11) are pre-authored 15 × 15 chambers stamped into the farthest room, with the corridor joined to their entrance.
- **Population:** packs of monsters placed in rooms away from the stairs up (none within 8 tiles of it). The number of packs is 6 + floor. One champion pack per floor from floor 2, and two from floor 5.

## 6. Light, sight and the automap
- **Light radius:** 6 tiles, +1 per "of Lamplight", +2 within 3 tiles of a torch or lava. Use recursive shadowcasting for field of view. Tiles in view are lit with brightness falling linearly from 100% at the centre to 15% at the edge. Seen tiles stay drawn at 20% with no monsters or effects.
- **Monsters** are drawn only in lit tiles. Their sounds still play in the dark, panned by direction.
- **Automap (Tab):** an overlay of explored walls in thin lines, with the stairs, shrines, portal and chests as symbols and the player as an arrow. Shift-Tab cycles it between overlay, a corner minimap and off.

## 7. Heroes
| Class | Str | Dex | Mag | Vit | Life per Vit | Mana per Mag | Starting gear | Class skill |
|---|---|---|---|---|---|---|---|---|
| Warden | 30 | 20 | 10 | 25 | 2 | 1 | Short sword, buckler, rags | **Shield Bash** |
| Ranger | 20 | 30 | 15 | 20 | 2 | 1.5 | Short bow, rags | **Volley** |
| Hexer | 15 | 15 | 35 | 20 | 1.5 | 2 | Staff (+10 mana), rags | **Ember Bolt** (also known as a spell) |

- Life = Vit × class factor + 2 × (level − 1); mana = Mag × class factor + level.
- **Stats:**
    - Str raises melee damage by 1% per point and is required for heavy gear.
    - Dex raises bow damage by 1% per point, hit chance by 0.5% and block chance (with a shield) by 0.25%.
    - Mag raises spell damage by 1% per point and adds mana.
    - Vit adds life.
- Each level gives 5 stat points; stats are capped at 150. The level cap is 30, and XP to the next level is `100·level^1.5`.
- **Class skills** (right click when selected, or hotkey Q):
    - Shield Bash: 6 mana; needs a shield; 150% weapon damage, stuns 1.5 s, knocks back 1 tile.
    - Volley: 8 mana; 3 arrows in a 30° fan, each doing 80% bow damage.
    - Ember Bolt: 5 mana; a fire projectile for 4–10 + level fire damage.
- **Regeneration:** life 1%/s and mana 2%/s when nothing has hit you or been hit by you for 4 s. Mana also regenerates 0.5%/s in combat.

## 8. Combat
- **Attack speed:** each weapon has a swing time (sword 0.5 s, axe 0.6, mace 0.65, staff 0.55, short bow 0.5, long bow 0.6), divided by (1 + attack speed%).
- **Hit chance:** clamp(75 + 2·(attacker level − defender level) + (attacker Dex − defender AC)/2 + bonuses, 5, 95)%. Spells always hit, but resistances apply.
- **Damage:** weapon roll × (1 + stat bonus% + item damage%) + flat elemental damage. The defender's armour reduces physical damage by AC/(AC + 50 + 10·attacker level). Resistances (fire, cold, spark) are percentages capped at 75 and can go negative.
- **Block:** with a shield, block chance = shield block% + Dex/4, capped at 50%. A block negates the hit and plays a clang.
- **Hit reaction:** the target flashes white for 0.1 s. A hit over 1/8 of maximum life staggers it for 0.3 s.
- **Floating numbers:** white for physical, orange for fire, blue for cold, yellow for spark, red for damage to you.
- **Leech:** life steal heals that percentage of physical damage dealt.
- **Death:** monsters collapse into a body that remains for the floor. The hero's death is shown in §14.

## 9. Spells
Spells are learned by reading a tome, which drops from floor 2 onward or is sold by the sage, or from a class start. Reading a tome again raises the spell's level (max 10). Q, W, E and R hold four selected spells for right click; S opens the spell list to assign them.

| Spell | Mana | Effect at level 1 | Per level | Requires |
|---|---|---|---|---|
| Ember Bolt | 5 | fire projectile 4–10 + char level | +2 damage | Mag 15 |
| Frost Nova | 12 | ring expanding to 4 tiles, cold 3–8, slows 50% for 3 s | +1 damage, +0.3 s | Mag 25 |
| Mend | 8 | heals 10 + 2·char level | +4 heal | Mag 15 |
| Chain Spark | 14 | spark jumps to 4 targets within 4 tiles, 1–16 each | +1 jump per 3 levels | Mag 35 |
| Phase Step | 15 | teleport to the cursor tile within 8 tiles, in sight | −1 mana | Mag 30 |
| Firewall | 20 | 5-tile wall of fire for 5 s, 6 fire per second | +1.5/s | Mag 45 |
| Bone Ward | 10 | absorbs the next 20 + 3·level damage | +3 | Mag 20 |

Spell projectiles collide with walls. Fire leaves a short glow and lights the area around it.

## 10. Monsters
Monster level = floor × 2 (+2 for champions). Life, damage and AC scale by 1.15^(level − base level).

| Monster | Floors | Base level | Life | Damage | AC | Speed | Behaviour | XP factor |
|---|---|---|---|---|---|---|---|---|
| Crypt rat | 1–3 | 1 | 6 | 1–3 | 2 | 6 | packs of 4–6, surround | 0.5 |
| Hollow | 1–4 | 2 | 18 | 3–7 | 8 | 3 | 0.4 s wind-up swing | 1 |
| Bone archer | 1–4 | 3 | 14 | 2–6 | 5 | 3.5 | keeps 5–7 tiles away, retreats | 1.2 |
| Grave hound | 2–5 | 4 | 22 | 4–8 | 10 | 6 | lunges 3 tiles every 3 s | 1.3 |
| Shroud | 3–6 | 5 | 26 | 5–9 | 12 | 3 | fades in and out; hit only when visible | 1.6 |
| Cinder imp | 3–7 | 6 | 20 | fireball 6–12 | 8 | 4.5 | flees when you are within 3 tiles, throws from 6 | 1.6 |
| Grave brute | 4–8 | 8 | 70 | 10–20 | 20 | 2.5 | slow ground slam, 1 tile area | 2.5 |
| Magma crawler | 5–8 | 10 | 40 | 8–14 fire | 15 | 3 | leaves burning tracks for 3 s | 2.2 |
| Ash wraith | 6–8 | 12 | 45 | 12–18 cold | 18 | 4 | drains mana on hit | 2.6 |
| Kiln golem | 7–8 | 14 | 120 | 18–28 | 30 | 2 | immune to fire, shrugs off stagger | 3.5 |

- **Senses:** sight 7 tiles with line of sight (4 for rats in the dark), alerting allies within 5 tiles with a shout. Hearing: combat within 4 tiles wakes them even out of sight.
- **Pursuit:** A* repathing every 0.5 s, with a leash of 20 tiles out of sight or 12 s without seeing the player, then a return home at walking pace while healing.
- **Champion packs:** a named leader (generated: adjective + name, for example "Sootfang the Hungry") with 3× life, the pack in a tinted colour, and 1–2 modifiers from: Fast (+50% speed), Fire-touched (fire damage +50%, fire resistance 75), Stoneskin (+100% AC), Thorned (reflects 20% of melee), Vampiric (25% leech), Splitting (spawns 2 smaller ones on death).
- **Drops:** gold 40% (floor × 5–15), an item 15% (champions 60%, bosses guaranteed). Potions 10%.

## 11. Bosses and quests
- **The Lost Bell** (floor 2): the town crier asks you to bring back the abbey bell's clapper from the floor 2 ossuary, guarded by the champion "Warden Ossic". The reward is a ring with a guaranteed suffix and +10% XP for the run.
- **The Cinder Prior** (floor 4, chamber 15 × 15 with pews and braziers):
    - 400 life (× level scale), resistances fire 75 and cold 0, slow walk.
    - **Fire ring:** every 6 s, a ring expands from him to 5 tiles at 3 tiles/s with one gap that faces away from you. Touching it deals 20% of maximum life as fire.
    - **Summon:** at 66% and 33% he calls 3 Hollows from the pews.
    - **Melee:** sweeping censer swings for 12–24.
    - On death the braziers go out. He drops a guaranteed unique and 2 magic items.
- **The Hearth Mother** (floor 8, a cavern chamber 15 × 15 ringed by lava):
    - 900 life, immune to fire.
    - **Phase 1:** she sits in a molten pool, launching 3 slow lava globs at your tile every 3 s, each leaving fire on the ground for 4 s. Embers (weak 1-hit adds) crawl out every 8 s.
    - **Phase 2 (50%):** she rises and pursues. Every 10 s she slams, turning 4 random 3 × 3 floor areas to lava after a 1.5 s glow warning.
    - Her death collapses the lava into rock, plays the ending, and opens endless floors 9+ (caves, level +2 per floor).

## 12. Items and the loot generator
**Base types** (min–max, requirements, cells):

| Base | Slot | Stats | Req | Cells |
|---|---|---|---|---|
| Short sword | weapon | 2–6 | — | 1×3 |
| Falchion | weapon | 4–9 | Str 25 | 1×3 |
| Mace | weapon | 3–8 | Str 20 | 2×2 |
| War axe | weapon | 6–14 | Str 40 | 2×3 |
| Short bow | weapon | 1–5 | Dex 15 | 2×3 |
| Long bow | weapon | 3–9 | Dex 35 | 2×3 |
| Staff | weapon | 2–5, +10 mana | Mag 15 | 1×3 |
| Buckler | off-hand | AC 3–5, block 20% | — | 2×2 |
| Kite shield | off-hand | AC 8–12, block 30% | Str 35 | 2×3 |
| Rags | armour | AC 2–4 | — | 2×3 |
| Leather coat | armour | AC 8–12 | Str 15 | 2×3 |
| Ring mail | armour | AC 16–22 | Str 30 | 2×3 |
| Plate | armour | AC 30–40 | Str 60 | 2×3 |
| Cap / Helm | helm | AC 2–4 / 6–9 | — / Str 25 | 2×2 |
| Ring | ring | — | — | 1×1 |
| Amulet | amulet | — | — | 1×1 |

- **Item level** = the level of the monster that dropped it (shops use char level + 2). The base must have a requirement ≤ item level × 4 to drop.
- **Quality:** normal 65%, magic 30%, unique 3%, and 2% "fine" (a normal item with +10–20% base stats). Magic items have a prefix 50%, a suffix 30% or both 20%. Rings and amulets are always magic or unique.
- **Affixes** are chosen uniformly from those allowed on the slot with minimum item level ≤ the item's level, and the value is rolled uniformly in the range.

| Prefix | Effect | ilvl | Slots |
|---|---|---|---|
| Keen / Savage / Merciless | +20–35 / 36–60 / 61–100% damage | 1 / 6 / 14 | weapon |
| Stout / Bulwark / Adamant | +15–30 / 31–50 / 51–80% AC | 1 / 6 / 14 | armour, helm, off-hand |
| Lucent / Radiant | +8–15 / 16–30 mana | 1 / 8 | any |
| Hale / Stalwart | +8–16 / 17–30 life | 2 / 10 | any |
| Ember-warded / Frost-warded / Spark-warded | +10–30% resistance | 3 | armour, helm, off-hand, ring, amulet |
| Precise | +10–25 hit chance | 2 | weapon, ring |

| Suffix | Effect | ilvl | Slots |
|---|---|---|---|
| of the Ox / Fox / Owl / Bear | +2–6 Str / Dex / Mag / Vit (×2 at ilvl 10+) | 1 | any |
| of Embers / Rime / Sparks | +1–6 fire / +1–4 cold (slows) / +1–10 spark | 3 / 5 / 7 | weapon, ring |
| of Leeching | 3–5% life steal | 5 | weapon, ring, amulet |
| of Haste | +10–20% attack speed | 6 | weapon |
| of Lamplight | +1–2 light radius | 2 | helm, amulet, ring |
| of Thorns | reflects 1–6 melee damage | 4 | armour, off-hand |
| of the Sage | −10% mana costs | 9 | amulet, helm |

- **Names:** prefix + base + suffix ("Savage Falchion of Embers"). **Colours:** normal white, fine pale grey with a "Fine" prefix, magic blue #6f8fff, unique gold #c9a14a.
- **Uniques** (fixed; design these six):
    - **Prior's Censer** (mace): 6–12, +40% fire, adds a small fire ring on kill.
    - **Hollowmere Bell** (amulet): +20 life, monsters within 3 tiles are slowed 15%.
    - **Thornwake** (leather coat): AC 20, reflects 8, +2 Vit.
    - **The Lantern-eye** (cap): +3 light, +15% hit.
    - **Ashstring** (long bow): 4–11, arrows pierce one target.
    - **Kiln-heart** (ring): +25 fire resistance, +10 Mag, −5 life.
- **Identification:** magic and unique items drop unidentified, showing only the base name in blue or gold. Reading an identify scroll (the sage sells them) or asking the sage in town (free) reveals them. Unidentified items can still be worn, but their affixes do not apply until identified.
- **Durability:** none (left out on purpose to keep the loop fast).

## 13. Inventory, belt and character panel
- **Inventory (I):** a 10 × 4 grid. Click an item to pick it up on the cursor and click again to place it; it swaps with an overlapping item when exactly one overlaps. Drop on the ground by clicking outside the panel. Equipment slots are shaped by the slot's cells. A red tint on a slot means its requirements are not met (the item cannot be equipped).
- **Gold** stacks to 5,000 per cell. Picking up gold puts it on the next free stack.
- **Belt:** 4 slots for potions (1–4 to use; they auto-refill from inventory potions of the same type). Potions: red (40% life over 1 s), blue (40% mana), and gold (full both, rare), all 1 × 1.
- **Character panel (C):** level and XP, the four stats with + buttons when points are free, and every derived number: damage range per hand, attack time, hit chance against a monster of your level, AC, block, life, mana, resistances, light radius and life steal. Recompute derived stats in one function whenever equipment, stats or level change.
- **Tooltips:** every line of an item with its rolled values, the requirement lines red when not met, and a comparison with the equipped item ("+3 damage" in green, "−5 AC" in red).

## 14. Town and the flow of a run
- **Town of Hollowmere:** a fixed 32 × 32 map of muddy streets, the burned abbey with the crypt stairs, a well (drinking restores life and mana), and three NPCs you talk to by clicking:
    - **Maudry the healer:** heals for free, and sells potions, town portal scrolls and identify scrolls.
    - **Corran the smith:** sells 8 items rolled at char level + 2, refreshed each time you return from below, and buys items at 25% of their value (uniques 50%).
    - **Sister Ysel the sage:** identifies items, sells spell tomes (Mend, Bone Ward, Ember Bolt; the others drop below) and gives the quests.
- **Shrines** (one per floor from floor 2), a stone altar activated once by a click:
    - Shrine of Ash: +10% damage for the floor.
    - Shrine of Tallow: refills mana and +1 light for the floor.
    - Shrine of Bone: +2 to a random stat permanently, −10 life permanently.
    - Shrine of Echoes: duplicates a random belt potion.
    - Cursed shrine: wakes every monster on the floor and drops a magic item.
- **Waypoints:** a stone circle at the start of floors 3, 5 and 7 lets you travel to them from the well.
- **Death:** the screen greys out with "You have fallen". You return to town with full life and lose 10% of gold. Your body stays on the floor holding your equipped gear (not the inventory). Walking to it and clicking restores the gear, and it stays until you collect it, even across a save.
- **Hardcore option** at New hero: death deletes the save.

## 15. Art direction
Dark, warm and heavy: low light, firelit browns and greys, with strong colour reserved for magic, fire and loot.
- **Crypt:** flagstones in #3a332d / #332c27 with a darker grout grid, walls of dark stone #4a423b with a lighter #6a5e52 top edge, wall torches with a flickering orange glow (radius 3 tiles, intensity jitter ±10% at 10 Hz).
- **Ember Caves:** rough rock #3b2b25, cave floor #2e2420, lava #ff6a1a with slowly scrolling #ffb347 highlights and a glow.
- **Town:** a dusk sky, mud #5b4a38, timber houses with lit windows.
- **Heroes and monsters** are drawn from canvas shapes: a body ellipse, head, limbs and weapon, in 8 facings with a 4-frame walk, a 3-frame attack and a cast pose. The hero's colours follow the equipped armour (rags brown, leather tan, mail grey, plate steel blue-white), and the weapon's shape follows its type.
- **Effects:** projectiles with trails, spark arcs as jagged lines, frost rings in pale blue with a fade, and the fire ring as a band of flickering flames.
- **Loot labels:** a dropped item shows a small icon and, while Alt is held, its name in its quality colour on a dark plate.
- **HUD:**
    - a red life orb at bottom left and a blue mana orb at bottom right, filled by level with a wavy surface;
    - between them, a stone bar with the belt, the 4 spell slots, the XP bar and the gold;
    - panels as stone frames with parchment interiors.

## 16. Sound
Everything is synthesised with the Web Audio API through one master gain. M toggles mute and the setting persists.
- **Combat:**
    - footsteps (short filtered noise taps, softer in town);
    - swings (noise sweeps); hits (a thump plus noise); misses (a whoosh); a block clang;
    - bow twang (a plucked string, Karplus–Strong); fire (crackling noise); frost (a glassy shimmer); spark (a buzz).
- **Feedback:**
    - potion gulp; gold clink (two metallic pings); item drop (a thud with a pitch by item type);
    - a magic item drop with a soft chime, and a unique with a deep bell;
    - the level-up chord; the shrine's choir pad.
- **Monsters:** a shout per type, given pitch and timbre variation; death sounds.
- **Ambience:** in the crypt, a low drone with random water drips and distant stone grinding; in the caves, a lava rumble; in town, wind and a slow, original, melancholy guitar-like melody played on plucked synthesised strings.

## 17. Configuration, saving and debug
- `src/config.js` holds every number in this document: speeds, generation parameters, radius values, formulas' constants, scaling, drop rates, quality odds, XP curve, regeneration, stat caps, prices and palettes. The data tables live in `src/data/`. Nothing else hard-codes these values.
- **Saving:** autosave to localStorage (`emberdeep-save`) on entering town and every floor change: hero, inventory, quests, waypoints, run seed, floors visited with their explored maps and the corpse. There is one save slot per class.
- **Debug:**
    - `?debug` shows the frame rate, the A* path as dots, monster states (idle, alert, chase, return) as letters over their heads, and the room graph on the automap.
    - `?floor=5` starts on that floor.
    - In debug, G drops a random item at the cursor.

## 18. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Iso and movement:** projection, tile picking, a generated crypt floor drawn with correct ordering and cutaway, click-to-move A*, the camera, and field of view with darkness and memory. *Playable: explore a floor.*
2. **Fighting:** the hero with one class, click-to-attack, hit chance and damage, three monster types with sight, alert, chase and leash, death and life orbs. *Playable: a dungeon crawl.*
3. **Loot:** the item generator with bases, qualities and affix tables gated by level, drops, the inventory grid, equipment changing derived stats, the belt, gold, tooltips and comparisons. *Playable: the loot loop.*
4. **Run structure:** stairs and four crypt floors, town with the three NPCs, buying and selling, the town portal, levelling with stat points, all three classes, the save, and the Cinder Prior. *Playable: a complete short game.*
5. **Depth:** spells and tomes, champion packs, shrines, the Lost Bell quest, identification, waypoints, and corpse recovery.
6. **Caves and finish:** the cellular-automata caves, lava, the deeper monsters, the Hearth Mother, the ending and endless floors, uniques, hardcore, sound polish and the debug options.

## 19. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors, and actors standing behind walls are covered by them while walls in front fade.
2. Clicking a tile across a room walks around the walls on a shortest path. Clicking a wall walks to the nearest reachable tile.
3. Two new heroes get different floor 1 layouts. Going up and down the stairs keeps a floor's layout and explored state.
4. In `?debug`, every floor's room graph is connected and the stairs down are in the farthest room.
5. Only tiles within the light radius are bright, and walls block light. "of Lamplight" visibly enlarges the radius.
6. A monster that sees you alerts its pack, chases you, and walks back home after losing you.
7. A dropped magic item's name and stats change between kills; affixes above the item level never appear on floor 1 drops.
8. Equipping a "Keen" weapon raises the damage shown on the character panel immediately, and unequipping lowers it.
9. Stat points spent in Str raise melee damage and allow heavier gear.
10. The three classes start with different weapons, stats and right-click skills.
11. Potions on the belt heal and auto-refill from the inventory.
12. The town portal returns you to the same spot on the floor.
13. The Cinder Prior's fire ring has a gap that can be walked through, and he summons Hollows at 66% and 33%.
14. Dying returns you to town, and the corpse on the floor gives your gear back.
15. Reloading the page continues the hero from the save. M mutes, and switching tabs pauses.
