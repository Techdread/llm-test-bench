Build **Emberdeep**, an original isometric action RPG inspired by Diablo, as a multi-file web game (index.html, style.css, src/*.js with classic script tags, Canvas 2D, no libraries, no image or sound files). This is a brief: every numbered requirement must work and be visible on screen, not just described in a comment. Keep to this scope: a small town and FOUR procedurally generated crypt floors, with a boss on the fourth.

**The game.** Under the burned abbey of Hollowmere, something keeps the old fires lit. A Warden, a Ranger or a Hexer goes down into the Emberdeep crypts floor by floor, clicking to move and fight, gathering loot whose stats are rolled, until they face the Cinder Prior.

**Requirements**
1. **Isometric world, with the maths.** Tiles are 64 × 32 diamonds. A tile (tx, ty) is drawn with its top corner at screen `sx = (tx − ty)·32 − camX`, `sy = (tx + ty)·16 − camY`. The mouse picks a tile with `tx = floor((mx/32 + my/16)/2)`, `ty = floor((my/16 − mx/32)/2)`, where mx and my are mouse coordinates plus the camera offset. Draw floor tiles, then walls, actors and items in order of (tx + ty) so nearer things cover farther ones. Walls are blocks 64 wide and 48 tall. A wall that covers the player turns 70% transparent. The camera centres on the player. The canvas is 960 × 540, scaled to fit the window.
2. **Click to move with A\*.** Left-clicking a floor tile walks the hero there along an A* path over 8 directions (diagonals cost 1.414 and may not cut wall corners). Holding the button keeps re-targeting the cursor. The speed is 4 tiles/s, with smooth movement between tile centres and the sprite facing one of 8 directions. A clicked tile that cannot be reached walks to the nearest reachable one. Draw a small marker where you clicked.
3. **Procedural floors.** Each floor is a 48 × 48 grid generated from a seed (mulberry32, seeded by the run seed + the floor number):
    1. Place 8–13 rectangular rooms (5–11 tiles a side) that do not overlap with a 1-tile margin.
    2. Join the room centres with a minimum spanning tree plus 15% extra edges for loops, carving L-shaped corridors 1 tile wide (2 on floors 3–4).
    3. Put the stairs up in the first room and the stairs down in the room farthest from it by path distance.
    4. Check that every floor tile can be reached, and regenerate if not.

    Floors are kept for the run, so going back up shows the same floor with the same explored state.
4. **Darkness and memory.** Only tiles within a light radius of 6 tiles (with line of sight) are drawn at full brightness, fading to dark at the edge. Tiles you have seen stay drawn at 25% brightness without monsters. Tab toggles an automap overlay of explored tiles in thin lines, with you, the stairs and the town portal.
5. **Three classes that play differently.**

    | Class | Str | Dex | Mag | Vit | Starting weapon | Starting skill (right click) |
    |---|---|---|---|---|---|---|
    | Warden | 30 | 20 | 10 | 25 | Short sword and buckler | **Shield Bash**: 6 mana, stuns 1.5 s, knocks back 1 tile |
    | Ranger | 20 | 30 | 15 | 20 | Short bow (fires an arrow projectile) | **Volley**: 8 mana, 3 arrows in a 30° fan |
    | Hexer | 15 | 15 | 35 | 20 | Staff | **Ember Bolt**: 5 mana, a fire projectile dealing 4–10 + level |

    Life = 2·Vit + 2·(level − 1). Mana = Mag + level. Physical damage is the weapon's roll × (1 + Str/100) for melee and × (1 + Dex/100) for bows, and spells scale by (1 + Mag/100). Life regenerates 1% a second out of combat, and mana 2% a second.
6. **Click to attack.** Left-clicking a monster walks into range and attacks it repeatedly while the button is held. Melee range is 1 tile and bow range 10 tiles. Hit chance = clamp(75 + 2·(your level − monster level) + (Dex − monster AC)/2, 5, 95)%. A miss shows "miss"; damage numbers float up; a hit flashes the monster white and staggers it for 0.2 s. Shift + click attacks in place.
7. **Monsters that notice you.** A monster sees you within 7 tiles in line of sight, shouts and alerts others within 5 tiles. It then paths to you with A*, repathing every 0.5 s, and gives up and returns home after chasing 20 tiles out of sight.
    - **Crypt rat:** fast, weak, in packs of 4–6.
    - **Hollow:** a skeleton swordsman with a slow, strong swing that winds up for 0.4 s.
    - **Bone archer:** keeps 5–7 tiles away and fires arrows.
    - **Cinder imp** (floors 3–4): throws fireballs and flees when you close in.

    Monster level = floor × 2, scaling life, damage and AC by 15% a level. Monsters drop gold 40% of the time and items 15%.
8. **Rolled loot.** An item has a base type and a quality: normal 70%, magic 27% (a prefix, a suffix, or both), or unique 3% (two fixed uniques you design). Affixes are drawn only from those whose minimum item level is at or below the item's level (the level of the monster that dropped it), and their values roll inside their range. Roll from at least these:
    - **Prefixes:**
        - Keen (+20–35% damage, item level 1) / Savage (+36–60%, item level 6);
        - Stout (+15–30% armour, 1) / Bulwark (+31–50%, 6);
        - Lucent (+8–15 mana, 1);
        - Hale (+8–16 life, 2).
    - **Suffixes:**
        - of the Ox (+2–6 Str, 1);
        - of the Fox (+2–6 Dex, 1);
        - of the Owl (+2–6 Mag, 1);
        - of Embers (+1–6 fire damage, 3);
        - of Leeching (3–5% life steal, 5);
        - of Lamplight (+1 light radius, 2).

    Names combine as "Keen Mace of the Fox". Magic items are blue, uniques gold, normal white. Hovering shows a tooltip with every stat and its required strength.
9. **Inventory and equipment that change your numbers.** I opens a 10 × 4 grid in which items take 1 × 1 to 2 × 3 cells. There are equipment slots for weapon, off-hand, armour, helm, ring and amulet. Items are picked up by clicking them on the ground, moved by click-and-drop, and equipped by dropping them on a slot. The character panel (C) shows every derived stat (damage range, armour, hit chance, life, mana and resistances) and updates the moment equipment changes. Below the main bar sits a belt of 4 slots holding potions, used with keys 1–4: red heals 40% over 1 s and blue restores 40% mana.
10. **Levelling.** XP per kill = monster level × 10 × (monster XP factor). Levels need 100·level^1.5 XP. Each level gives 5 stat points to spend in the character panel (+ buttons). A level-up plays a golden column of light, a sound, and fully restores life and mana.
11. **Town and the floors.** The town is a small fixed map with a well, the crypt entrance, a healer (heals for free, sells potions) and a smith (buys at 25% of value and sells 6 random items per visit). Gold is shown in the inventory. Stairs move between floors. A town portal scroll (sold by the healer, and every hero starts with 2) opens a portal to town and back to the same spot.
12. **The Cinder Prior.** On floor 4 the farthest room is a large chamber of 13 × 13 tiles holding the boss: 400 life × the level scale, a slow walk, and a fire ring every 6 s that expands to 4 tiles and must be outrun or walked through at a gap. It summons 3 Hollows at 50% life and drops 2 guaranteed magic items and a unique. Beating it shows "The fires dim" and lets you keep playing on deeper, endless floors of rising level.
13. **Look and sound.** The crypt is dark grey-brown stone with flagstone floors, and torches on walls that flicker as small light sources. Heroes and monsters are drawn with canvas shapes in 8 facings, with a 2-frame walk and an attack swing, and the colours of a hero change with the armour worn (rags, leather, mail). The HUD has a red life orb and a blue mana orb at the bottom corners, filled by level, a belt, an XP bar and the hotkeyed skill. Synthesise every sound with the Web Audio API: footsteps, swings, hits, bow twang, fire, potion gulp, gold clink, item drop, a level-up chime, monster shouts, and a low ambient drone with dripping water. M toggles mute.
14. **Saving and tuning.** Autosave the hero (class, level, stats, inventory, gold) to localStorage when entering town. There is a title screen with New hero (class choice, with a portrait and the stat table) and Continue, and death shows "You have fallen" and returns to town losing 10% of gold. Every number above lives in `src/config.js`, and the game reads it from there.

**Done when:** the game loads without console errors; the view is isometric with correct overlap; clicking walks along a path around walls; each new run makes different floors and every room is reachable; only the area around the hero is lit; each class's right-click skill is different; monsters wake, chase and return; loot drops with rolled prefix and suffix names whose stats change the character panel when equipped; potions in the belt work; stairs and the town portal work; and the Cinder Prior's fire ring can be dodged.
