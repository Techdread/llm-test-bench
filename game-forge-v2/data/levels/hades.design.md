Build **Undertide**, an original isometric action roguelite inspired by Hades, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
Nerys, daughter of the Drowned King, fights her way up out of the Undertide toward the surface her father forbade. Four old sea powers, Vael of the Storm, Brannoc of the Vents, Ysolde of the Deep Cold and Corra of the Reef, help her in secret with boons. Every run climbs through three regions, the Wreckfield, the Kelp Cathedral and the Lantern Trench, to the Gate of Morvaunt. Every death sends her back to the Drowned Hall, where the household remembers what happened. The fun is fast, fair combat and a build that grows run by run out of choices: which door, which patron, which boon.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `rng.js`, `data/boons.js`, `data/foes.js`, `data/chambers.js`, `data/lines.js`, `iso.js`, `audio.js`, `input.js`, `entities.js`, `combat.js`, `status.js`, `foes.js`, `bosses.js`, `boons.js`, `run.js` (chamber sequence and rewards), `hall.js`, `meta.js`, `render.js`, `hud.js`, `ui.js`, `game.js`, `main.js`. No ES modules, no libraries, no external files.
- Canvas: 960 × 540 logical, scaled to fit the window. A fixed-step simulation at 60 Hz with an accumulator; render each animation frame.
- Seeded random generator (mulberry32). The run seed is set when a run starts, and the chamber layouts, rewards and boon offers all draw from separate streams of it, so `?seed=` replays a run.
- Pause on blur. Keyboard and mouse, plus a gamepad (left stick moves, right stick aims, A dash, X attack, Y special, RB cast).

## 3. View and space
- The world is flat and in metres. Projection: `sx = 480 + (x − y)·0.866·S − camX`, `sy = 270 + (x + y)·0.5·S − camY`, with S = 28. Height (for jumps, projectiles in flight and falling objects) subtracts `z·S` from sy.
- WASD moves in screen directions converted to world space by the inverse transform. The mouse aims through the inverse transform onto the floor.
- **Camera:** it follows Nerys, leading 15% toward the aim point, eased at 8 /s. Shake on heavy hits and boss slams (amplitude 3–8 px, 0.2–0.4 s).
- **Sorting:** actors and props by x + y. Floor, decals and telegraphs are drawn first, under everything.
- **Collision:** circles against circles for actors (Nerys r = 0.4 m), and circles against polygons for walls, pillars and pit edges. Pits make you fall (15 damage, respawn at the last safe spot) unless crossed by a dash.

## 4. Nerys
- 60 HP (plus meta upgrades). Move speed 6.5 m/s, reaching full speed in 0.05 s.
- **Dash:** Space; 4 m in 0.18 s toward the move direction (or aim if still). She is invulnerable for 0.23 s from its start. Recovery 0.35 s, with 1 charge (2 with the meta upgrade, recharging separately). It passes over pits if it ends on floor, and passes through foes but not walls.
- **Dash-strike:** attacking within 0.15 s of a dash ending does a sweeping strike (30 damage in a 120° arc of 2.6 m) in place of the first combo hit.
- **Death defiance** (meta): at 0 HP, revive at 30% with 1.5 s of invulnerability and a shockwave that knocks foes back 3 m.
- **Damage taken** flashes the screen edge red, plays hit-stop for 60 ms, and gives 0.6 s of invulnerability, shown as blinking.

## 5. Weapons
Two weapons, chosen at the weapon rack in the Drowned Hall. The Anchor is unlocked with 1 Tide Key, earned for the first Captain Brack victory.

| Move | Tideblade | Anchor |
|---|---|---|
| Attack | 3-hit combo: 20/20/35, 100° arc, 2.4 m, 0.32 s per hit, steps 0.4 m | 2-hit swing: 40/60, 160° arc, 2.8 m, 0.55 s per hit; the second has a 0.25 s wind-up |
| Special | lunge thrust: 45 in a 0.8 × 4 m line, knockback 2 m, 0.6 s | chain throw: the anchor flies 7 m, deals 50, stays 1 s, reeling in for 30 to anything between |
| Dash-strike | sweep 30 | ground slam 35 in 2 m |
| Cast | brine crystal: 50, lodges in the first foe or wall, 2 held, pick up to reuse | same for both weapons |

- **Hit-stop:** 40 ms on normal hits and 80 ms on the combo finisher. Foes flash white and are knocked back 0.3 m (light foes 0.6 m).
- **Weapon upgrades** come from hammer rewards: pick 1 of 2 random upgrades for the current weapon. No more than 2 per run.
    - Tideblade: the third hit strikes twice; special range +40%; dash-strike +100% damage; attack arc 160°; special pierces shields; each third hit adds a cast crystal back if both are spent.
    - Anchor: the special pulls foes to you; the attack's second hit leaves a 2 m shockwave; dash-strike −0.1 s recovery; the special stuns 1 s; attack +30% damage against armour; the chain hits twice.

## 6. Foes
Every foe attack has a ground telegraph: the shape of the danger area, tinted red, filling from 0 to full over the wind-up time. Projectiles show their glowing origin before firing. Health bars appear over foes once they are damaged.

| Foe | Regions | HP | Speed | Attack (telegraph) | Notes |
|---|---|---|---|---|---|
| Brineling | all | 15 | 5 | nip 5 (0.25 s, small circle) | groups of 6, surround |
| Reefhound | 1–2 | 60 | 4 | charge 9 m at 14 m/s, 18 (0.7 s line) | stuns itself 1 s if it hits a wall |
| Spitcoral | 1–2 | 40 | rooted | 3 globs, 20° spread, 6 m/s, 10 each (0.5 s mouth glow) | spawns from the floor |
| Shellguard | 1–3 | 120 | 2.5 | slam 2.5 m circle, 20 (0.9 s) | frontal shell blocks all; 2 specials break it |
| Kelp strangler | 2 | 70 | 3 | lashes 4 m line, roots you 1 s, 12 (0.6 s) | hides in kelp, reveals on approach |
| Siren acolyte | 2–3 | 50 | 3.5 | sings: an expanding ring 6 m, 14 (1.0 s); dash through it | heals other foes 10/s while singing |
| Lantern angler | 3 | 90 | 3 | lure light pulls you 2 m/s toward it for 1.5 s, then bite 25 (0.6 s circle) | dark rooms; its lure lights the room |
| Trench crusher | 3 | 220 | 2 | two-arm clap, 3 m line on each side, 30 (1.1 s) | armour 60 |
| Puffer | 2–3 | 30 | 2.5 | inflates and explodes, 3 m circle, 25 (1.2 s) | explosions hurt other foes too |

- **Armour:** some foes (elites, the Trench crusher) have a yellow armour bar above their health. Damage reduces armour first, and while it holds they cannot be staggered.
- **Elites:** from chamber 4 of each region, one foe per wave may be elite: armour +50% of its HP, a coloured aura, and one modifier: Hasty (+40% speed), Thorny (reflects 5 on melee), Resolute (immune to knockback) or Splintering (splits into 2 Brinelings on death).
- **Encounters** (`data/chambers.js`) are tables of waves by region and chamber depth. A wave spawns 1 s after the previous one is cleared, with spawn telegraphs (a swirling circle for 0.8 s) where each foe will appear.

## 7. Patrons, boons and duos
Boons change actions, not stats. Each patron's boons are listed below as data in `src/data/boons.js`, with values for common, rare and epic rarity (`{v}` in the effect text is replaced by the value).
```boons
{
  "slots": ["attack","special","cast","dash","passive"],
  "patrons": [
    {"id":"vael","name":"Vael of the Storm","status":"Jolt","colour":"#ffe14d"},
    {"id":"brannoc","name":"Brannoc of the Vents","status":"Scald","colour":"#ff8a3d"},
    {"id":"ysolde","name":"Ysolde of the Deep Cold","status":"Chill","colour":"#bfefff"},
    {"id":"corra","name":"Corra of the Reef","status":"Encrust","colour":"#ff6fa8"}
  ],
  "boons": [
    {"id":"vael-attack","patron":"vael","slot":"attack","name":"Stormcut","effect":"Your attack Jolts: lightning chains from the target to {v} more foes within 4 m for 8 damage each","values":[1,2,3]},
    {"id":"vael-special","patron":"vael","slot":"special","name":"Thunderthrust","effect":"Your special calls a bolt down on each foe it hits for {v} lightning damage","values":[40,60,80]},
    {"id":"vael-cast","patron":"vael","slot":"cast","name":"Rod Shot","effect":"Your cast becomes a lightning rod: every foe within 3 m of it takes {v} damage each second for 3 s","values":[10,15,20]},
    {"id":"vael-dash","patron":"vael","slot":"dash","name":"Static Wake","effect":"Your dash leaves a charge that bursts 0.3 s later for {v} damage within 2 m","values":[20,30,40]},
    {"id":"vael-p1","patron":"vael","slot":"passive","name":"Overcharge","effect":"Each Jolt bounce deals {v}% more damage than the one before","values":[10,15,20]},
    {"id":"vael-p2","patron":"vael","slot":"passive","name":"Storm Ward","effect":"When you take damage, lightning strikes up to 2 foes within 6 m for {v} damage","values":[30,45,60]},
    {"id":"brannoc-attack","patron":"brannoc","slot":"attack","name":"Searing Edge","effect":"Your attack adds {v} Scald stacks (each 3 damage per second for 4 s, up to 10 stacks)","values":[1,2,3]},
    {"id":"brannoc-special","patron":"brannoc","slot":"special","name":"Vent Burst","effect":"Your special erupts in a 3 m blast for {v} damage and adds 2 Scald","values":[30,45,60]},
    {"id":"brannoc-cast","patron":"brannoc","slot":"cast","name":"Magma Pearl","effect":"Your cast explodes where it lands for {v} damage within 2.5 m","values":[50,70,90]},
    {"id":"brannoc-dash","patron":"brannoc","slot":"dash","name":"Smoulder Trail","effect":"Your dash leaves fire for 2 s that adds {v} Scald per second to foes in it","values":[1,2,3]},
    {"id":"brannoc-p1","patron":"brannoc","slot":"passive","name":"Stoked","effect":"Scald deals {v}% more damage to a foe with 10 stacks","values":[30,45,60]},
    {"id":"brannoc-p2","patron":"brannoc","slot":"passive","name":"Kindled Heart","effect":"Gain {v} maximum health","values":[15,25,35]},
    {"id":"ysolde-attack","patron":"ysolde","slot":"attack","name":"Rime Edge","effect":"Your attack adds {v} Chill (each stack slows 10%, up to 5 stacks, for 4 s)","values":[1,2,3]},
    {"id":"ysolde-special","patron":"ysolde","slot":"special","name":"Glacier Lance","effect":"Your special leaves an ice spike that deals {v} damage and roots foes for 1 s","values":[35,50,65]},
    {"id":"ysolde-cast","patron":"ysolde","slot":"cast","name":"Frostbloom","effect":"Your cast freezes every foe within 3 m of where it lands for {v} s","values":[1.5,2,2.5]},
    {"id":"ysolde-dash","patron":"ysolde","slot":"dash","name":"Shiver Step","effect":"Your dash adds 2 Chill to foes you pass through and you take {v}% less damage for 1 s","values":[20,30,40]},
    {"id":"ysolde-p1","patron":"ysolde","slot":"passive","name":"Shatterpoint","effect":"Hitting a foe at 5 Chill shatters the ice for {v} damage within 2 m and clears its Chill","values":[60,90,120]},
    {"id":"ysolde-p2","patron":"ysolde","slot":"passive","name":"Cold Blood","effect":"Foes that hit you gain 3 Chill, and chilled foes deal {v}% less damage to you","values":[10,15,20]},
    {"id":"corra-attack","patron":"corra","slot":"attack","name":"Barnacle Blade","effect":"Your attack Encrusts: the foe takes {v}% more damage from every source for 4 s","values":[10,15,20]},
    {"id":"corra-special","patron":"corra","slot":"special","name":"Reef Slam","effect":"Your special raises a coral wall for 3 s that blocks shots and deals {v} damage to foes it rises under","values":[30,45,60]},
    {"id":"corra-cast","patron":"corra","slot":"cast","name":"Urchin Seed","effect":"Your cast plants an urchin that fires 3 spines a second at the nearest foe for {v} damage each, for 4 s","values":[5,8,11]},
    {"id":"corra-dash","patron":"corra","slot":"dash","name":"Shell Turn","effect":"For 1 s after you dash, the next hit against you is reduced by {v}%","values":[40,60,80]},
    {"id":"corra-p1","patron":"corra","slot":"passive","name":"Hardened Shell","effect":"Gain {v} armour, which absorbs damage before health and refills at the start of each chamber","values":[10,20,30]},
    {"id":"corra-p2","patron":"corra","slot":"passive","name":"Tidepool","effect":"All healing you receive is increased by {v}%","values":[20,30,40]}
  ],
  "duos": [
    {"id":"steamstorm","name":"Steamstorm","patrons":["vael","brannoc"],"requires":{"vael":["vael-attack","vael-special"],"brannoc":["brannoc-attack","brannoc-dash"]},"effect":"Jolt bounces add 2 Scald, and foes with 5 or more Scald take double Jolt damage"},
    {"id":"hailfront","name":"Hailfront","patrons":["vael","ysolde"],"requires":{"vael":["vael-attack","vael-cast"],"ysolde":["ysolde-attack","ysolde-cast"]},"effect":"Jolt bounces add 1 Chill, and a bounce that reaches a frozen foe shatters it for 60 damage"},
    {"id":"coral-conductor","name":"Coral Conductor","patrons":["vael","corra"],"requires":{"vael":["vael-special","vael-dash"],"corra":["corra-attack","corra-special"]},"effect":"Jolt can bounce 4 more times, but only between Encrusted foes"},
    {"id":"thermal-shock","name":"Thermal Shock","patrons":["brannoc","ysolde"],"requires":{"brannoc":["brannoc-attack","brannoc-special"],"ysolde":["ysolde-attack","ysolde-special"]},"effect":"Adding Scald to a foe with 3 or more Chill clears both and deals 80 damage"},
    {"id":"kiln-reef","name":"Kiln Reef","patrons":["brannoc","corra"],"requires":{"brannoc":["brannoc-cast","brannoc-special"],"corra":["corra-special","corra-cast"]},"effect":"Coral walls and urchin spines add 2 Scald with every hit"},
    {"id":"frozen-reef","name":"Frozen Reef","patrons":["ysolde","corra"],"requires":{"ysolde":["ysolde-dash","ysolde-special"],"corra":["corra-dash","corra-attack"]},"effect":"Each time a foe is frozen or shattered, your armour refills by 5"}
  ]
}
```
- **Status effects:**
    - **Jolt** (Vael): lightning bounces to the nearest unhit foe within 4 m, for the number of bounces given.
    - **Scald** (Brannoc): up to 10 stacks; each deals 3 damage per second for 4 s, and a new stack refreshes all.
    - **Chill** (Ysolde): up to 5 stacks, each slowing movement and attacks by 10% for 4 s. **Frozen** foes cannot act and take +20% damage.
    - **Encrust** (Corra): for 4 s, the foe takes extra damage from every source.

  Show statuses as small coloured icons with stack counts above each foe.
- **Offers:** opening a patron's reward shows 3 boons of that patron. Never offer one already held at the same or a higher rarity. Prefer slots you have not filled yet: weight empty core slots ×2.
- **Rarity:** common 70%, rare 25%, epic 5%; meta upgrades move the odds toward rare (see §10).
- **Duos:** if you hold at least one boon from each of a duo's `requires` lists and do not have that duo yet, a duo replaces the third offer with a 35% chance when either of its patrons is offering. Duos are drawn with both patrons' colours.
- **Replacing:** a boon for a slot you already filled replaces the old one after a confirmation that shows both cards.
- **Patrons in a run:** a run meets at most 3 patrons, so a build has an identity. Once three patrons have offered boons, the other patron no longer appears on doors.
- **Pom of the deep** (a reward on doors from region 2): raises the rarity of one held boon by one step, chosen from 3.

## 8. Run structure
- Three regions of 10 chambers each, plus the final gate:
    - **Wreckfield:** chambers 1–9, then the boss Captain Brack.
    - **Kelp Cathedral:** chambers 1–9, then the Choir of Three.
    - **Lantern Trench:** chambers 1–9, then Morvaunt at the Gate.

  Between regions there is a quiet stair chamber with a fountain (heal 40%) and an exit.
- Chamber 1 of each region always offers a patron boon, chamber 5 is always a Coral Market, chamber 7 always has an elite wave, and chamber 9 is always a calm "pre-boss" room with a fountain and a market stall.
- Chamber templates (`data/chambers.js`): 8 per region, floor polygons 14–20 m across, with pillars, pits and hazards:
    - Wreckfield: rolling barrels that crush 15;
    - Kelp Cathedral: spike-grass that hurts 8 when you stand still on it for 0.5 s;
    - Lantern Trench: darkness outside lantern pools.

  Each template has 1–3 door positions. Randomise template order without repeats inside a region.
- **Door rewards** are chosen when the chamber is generated and shown as icons over the doors from the start, so you can plan a route:

  | Reward | Weight |
  |---|---|
  | patron sigil | 40 (by a patron you have met, or a new one while fewer than 3) |
  | pearl 10–20 | 15 |
  | coin 40–90 | 15 |
  | heart (+25 max HP) | 10 |
  | hammer | 5 (max 2 per run) |
  | pom | 10 (from region 2) |
  | elite skull with a doubled reward | 5 |
- **Coral Market:** the stock is 3 items. A boon costs 150 gold, a heart 100, healing of 30% 60, a pom 120, and a random reward of a door type 80.

## 9. Bosses
Each boss has a health bar at the top with its name, telegraphs on every attack, and a phase change at 50%.
- **Captain Brack** (Wreckfield) has 1,200 HP in a round deck arena, 18 m across.
    - Moves:
        - cutlass combo: three swings, the last a 180° arc 3 m, 15/15/25;
        - anchor throw: a 10 m line that hits on the way out and again when he reels it back, 20;
        - cannon barrage: 6 marked circles of 2 m landing 1 s after they appear, 18.
    - **Phase 2:** 4 Brinelings, his speed +20%, and the barrage becomes 10 circles.
- **The Choir of Three** (Kelp Cathedral) are three sirens, each with 500 HP, on a circular stage. They take turns: one sings a ring wave you must dash through, one fires homing notes (4 at a time, 8 m/s, turn rate 2 rad/s), and one dives across the arena in a line. Killing one leaves the other two with +25% speed. The last one also summons acolytes.
- **Morvaunt, the Gate Eel** (Lantern Trench) has 2,400 HP and coils around the arena edge, surfacing from 4 holes.
    - Moves:
        - bite: a cone 4 m, 30, 0.8 s telegraph;
        - lantern beam: a slow-sweeping 1 m wide line across the arena, 10 per 0.2 s in it;
        - coil crush: the edge ring of the arena becomes dangerous, 2 m wide, for 3 s.
    - **Phase 2:** the light dims to lantern pools only, and he surfaces from two holes at once (one is a decoy that does not attack).
    - Beating Morvaunt shows the surface: a sunrise over the sea, Nerys breathing air, the tally, and then she sinks back (the story requires her to keep returning). Each escape adds a chapter of the story in the Hall.

## 10. The Drowned Hall and meta progression
- **The Hall:** a calm, walkable room with the household, the weapon rack, the Shell Shrine, a codex book and the door to a new run. Entering after a death plays "The tide takes you back" over a short fade.
- **Shell Shrine** (pearls):

  | Upgrade | Ranks | Cost per rank |
  |---|---|---|
  | Thick Scales: +10 maximum HP | 5 | 20, 30, 40, 55, 70 |
  | Second Wind: +1 dash charge | 1 | 120 |
  | Brine Store: +1 cast crystal | 2 | 60, 100 |
  | Defiance: +1 death defiance per run | 2 | 80, 160 |
  | Favour: +5% rare and +1% epic chance | 3 | 30, 50, 80 |
  | Fortune: +20% gold | 2 | 40, 70 |

  Upgrades can be refunded for free at the shrine, to try other mixes.
- **Tide Keys:** one for each first victory over a boss. They unlock the Anchor (1 key) and the codex entries of bosses.
- **Codex:** pages for every foe met (with HP and moves), every boon seen, and every patron, filled as you meet them.
- **Saving:** pearls, keys, upgrades, codex, story flags, run counts, victories and the last-run summary go to localStorage (`undertide-save`). A run in progress is not saved; leaving the page abandons it.

## 11. The household remembers
Four characters in the Hall each have a pool of lines chosen by conditions on the last run and on story flags. A line is never repeated until every eligible line of that speaker has been used. Click a character to talk; a speech bubble shows the line with their name.
- **Orla the cook:** the last run's depth, deaths to specific foes, a run with no boons from Corra, a run that never took damage in region 1.
- **Edric the gatekeeper:** the first time each boss is met, beaten or lost to.
- **The Drowned King** (seated on the throne, curt): reacts to escapes, to the weapon chosen and to repeated deaths.
- **Thessaly the archivist:** reacts to codex progress and to duo boons found.

Write at least 12 lines for Orla and 8 for each of the others, with conditions. The patrons also speak a single line when offering boons: 3 lines each, chosen at random, plus one line for the first time each of their duos appears.

## 12. Art direction
Underwater-dark and luminous: deep teals and blues, with light that seems to drift and every hazard and reward glowing so it reads instantly.
- **Floors:** Wreckfield in deep teal #123a40 with plank seams and wreck debris; Kelp Cathedral in dark green-black #0f2a22 with stone tiles and tall kelp swaying in sine waves; Lantern Trench in near-black blue #0a1424 with pools of lantern light.
- **Caustics:** overlapping slow pale ellipses at 6–10% alpha drifting over the floor. Bubbles rise at random. Silt motes drift.
- **Nerys:** slim, with a sea-green cloak #2fbfa0 that trails, a pale glowing weapon, and 8 facings with run, attack poses and the dash.
- **Foes:** distinct silhouettes and colours: hound (coral red), Spitcoral (purple), Shellguard (grey shell, blue body), kelp (dark green), siren (pale violet), angler (black with a yellow lure), crusher (rust), puffer (spotted yellow).
- **Telegraphs:** red #ff3b3b at 20% filling to 45%, with a bright outline. Player effects use patron colours, so the two never confuse.
- **UI:**
    - boon cards show the patron sigil, name, rarity border (common white, rare blue #5aa9ff, epic purple #b45cff, duo split in both patrons' colours), slot icon and effect;
    - door icons float and bob;
    - HUD: health and armour bars at bottom left, cast crystals and dash charges beside them, gold and pearls at top right, the chamber and region name at top left, and boon icons in a row at bottom right with tooltips on hover in pause.

## 13. Sound
Everything is synthesised with the Web Audio API through a master gain and a "water" low-pass that opens in calm rooms and closes in fights. M toggles mute and the setting persists.
- **Combat:** swings (noise sweeps), hits (a thump and a metallic ping, higher for the finisher), the dash (a bubble whoosh), telegraph tones (soft, rising with the fill), lightning (crackle), scald (hiss), chill (glassy chime), encrust (a crunchy click), shatter (breaking glass from noise and high sines).
- **Rewards:** a boon chime per patron (a different scale for each), a door unlocking (a stone grind plus a chord), gold, pearls.
- **Bosses:** a horn sting at the start, a phase change sting.
- **Music:** original loops per region, underwater rock: muffled drums, a low bass, a plucked minor-key melody. The Hall plays a slow harp-like theme. Bosses get faster, fuller arrangements with the filter fully open.

## 14. Screens and flow
States: `TITLE → HALL ⇄ (codex, shrine, rack) → RUN(chamber ⇄ reward ⇄ market) → BOSS → STAIR → … → SURFACE → HALL`; `RUN → DEATH → HALL`; `PAUSE` anywhere in a run.
- **Title:** the logo over drifting caustics, "Press Enter", and settings (volume, screen shake on or off, damage numbers on or off).
- **Pause** (Esc): the boon list with full card text, the current weapon upgrades, and the run stats.
- **Death and surface tallies:** chambers cleared, foes defeated, pearls earned, time, and the boons as a strip of icons.
- **Run timer:** shown on the HUD (it can be hidden in settings).

## 15. Configuration and debug
`src/config.js` holds every number in this document: movement, dash timings, invulnerability, weapon values, foe stats, telegraph times, reward weights, rarity odds, market prices, shrine costs, hit-stop and shake values, and palettes. The data tables live in `src/data/`. Nothing else hard-codes these values.

Append `?debug` to show:
- hitboxes and hurtboxes, foe states and the frame rate;
- the run seed and current reward table.

`?region=2` starts there. In debug, B opens a boon picker for any patron, to test combinations.

## 16. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Movement and the arena:** projection, a chamber polygon with pillars and pits, Nerys with WASD, mouse aim and the dash with invulnerability. *Playable: move and dash.*
2. **Combat:** the Tideblade's attack, special, dash-strike and cast with crystal pick-up, hit-stop, two foe types with telegraphs, waves, health and death. *Playable: fight in one room.*
3. **The run:** chamber sequence, doors with visible rewards, region 1 templates and encounter tables, all region 1 foes, the fountain, the market, and Captain Brack. *Playable: a full region.*
4. **Boons:** the boon data and offers, rarity, the four status effects, duos, pause listing and replacement confirmation. *Playable: builds.*
5. **Home:** the Drowned Hall, the Shell Shrine with saving, the household lines with conditions, Tide Keys, the Anchor, and the codex. *Playable: the roguelite loop.*
6. **Depth and finish:** regions 2 and 3 with their foes, hazards and bosses, elites, poms, the surface ending, story chapters, sound polish and debug.

## 17. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors. W moves straight up the screen and the mouse aims exactly where the cursor is.
2. Dashing through a Reefhound's charge or a Brack cannon circle takes no damage.
3. Every foe and boss attack shows its telegraph before it can hit.
4. Clearing a chamber reveals rewards over doors that match what you receive.
5. A patron's reward offers only that patron's boons. "Searing Edge" on the attack shows Scald stacks rising on foes you hit.
6. With Stormcut and Searing Edge held, the Steamstorm duo can appear, and never before holding one of each.
7. A Shellguard cannot be damaged from the front until its shell is broken.
8. Captain Brack, the Choir and Morvaunt each change phase at 50%.
9. Death returns you to the Hall, keeps pearls, and a shrine upgrade bought there applies to the next run (more HP is visible).
10. Orla's line after a run refers to that run (depth, killer or patron).
11. The surface ending plays after beating Morvaunt, and the next visit to the Hall has new lines.
12. Upgrades, keys and codex survive a reload. M mutes, Esc pauses, and switching tabs pauses.
