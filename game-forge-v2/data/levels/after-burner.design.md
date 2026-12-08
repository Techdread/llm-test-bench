Build **Kestrel Rush**, an original pseudo-3D jet rail-shooter inspired by After Burner, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
Juno Vale, last pilot of Kestrel Squadron, flies five legs across the Saltglass Sea to the Pyre Spire, the floating fortress of the Ashen Wing. The world pours toward the camera, enemy jets grow from specks into full-size fighters, and the player weaves, sweeps the reticle across a formation to gather locks, unloads missiles and barrel-rolls through incoming fire. The fun is speed and spectacle with a real decision underneath: hunt locks for points, or keep the reticle clear and dodge.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `stages.js`, `audio.js`, `input.js`, `projection.js`, `scenery.js`, `entities.js`, `enemies.js`, `weapons.js`, `bosses.js`, `hud.js`, `screens.js`, `game.js`, `main.js`. No ES modules, no libraries, no image or sound files.
- One canvas with a logical size of 640 × 360. Scale it by the largest whole number that fits the window: size the canvas to the scaled size and scale the context, so lines stay crisp. If the window is smaller than 640 wide, scale by a fraction.
- Simulate at a fixed 120 Hz with an accumulator and render once per animation frame. Speeds are in m/s and angles in radians per second.
- Pause when the tab loses focus.
- Seeded random generator (mulberry32, seed in config) for every spawn variation, so a run can be replayed with `?seed=`.

## 3. Projection and camera
- World space in metres: x right, y up, z forward from the camera. The camera is at (camX, camY, 0) and looks along +z.
- Projection: `sx = 320 + (x − camX)·F/z`, `sy = 180 − (y − camY)·F/z`, `scale = F/z`, F = 420. Cull z < 3 and z > 1600. Alpha ramps from 0 at z = 1600 to 1 at z = 1300. Sort drawables by z every frame and draw far to near.
- The jet's forward speed V moves the world: each step every world object's z −= V·dt, plus its own velocity. Scenery and enemies are spawned at z = 1600 (or behind, see Harriers).
- **Bank.** bank = clamp(jet.vx·0.8°, −38°, 38°), eased at 8 /s. The world layer (sky, sea, scenery, enemies, shots) is drawn inside `ctx.rotate(−bank)` about the screen centre; the jet is drawn rolled by bank in the same space, and the HUD is drawn unrotated on top.
- **Camera follow.** camX → 0.6·jet.x and camY → 0.6·jet.y + 2, eased at 6 /s. On a hit or a big explosion within 80 m, shake by ±4 px, decaying over 0.3 s.
- The horizon is where z → ∞, so it is always at sy = 180 before rotation. Sea bands are drawn from it downward: the band at depth z has its screen row at `180 + camY·F/z`. Tilt comes only from the bank rotation. Draw the sky as a full rectangle larger than the canvas (900 × 900) so rotation never reveals corners.

## 4. The Kestrel
- Drawn at fixed depth z = 14 m. Movement box: x ∈ [−32, 32], y ∈ [5, 42] (canyon stage: the canyon walls narrow this, see §7).
- Steering acceleration 140 m/s², maximum lateral or vertical speed 48 m/s, damping 4 /s with no key held. Arrows or WASD; a gamepad's left stick if one is connected (axis dead zone 0.15).
- Throttle: cruise 160 m/s; Shift boosts to 230; Ctrl or B brakes to 110, changing at 120 m/s². Boost is limited by a heat gauge: it fills at 25%/s while boosting, drains at 15%/s otherwise, and at 100% forces cruise until it drops below 40%.
- Five drawing poses from hard-left to hard-right, chosen from bank, plus the roll animation. White fuselage #f2f4f8, steel-blue panels #4a6d8c, cockpit #7fd6ff, an afterburner flame of three stacked orange-yellow triangles whose length follows the throttle and flickers each frame.
- **Barrel roll:** double-tap left or right within 0.25 s, or C (rolls toward the held direction, or right). It takes 0.6 s for 360°, slides the jet 26 m to that side (clamped to the box) and makes it invulnerable throughout, with a 1.5 s cooldown shown as a small ring on the HUD. Enemy missiles homing on the jet and within 300 m when the roll starts lose their lock for good and fly straight on.
- One hit destroys the Kestrel. Respawn 2 s later with 2 s of blinking invulnerability. Lives: 3, plus one extra at 100,000 and another at 300,000.

## 5. Weapons
- **Reticle** is the jet's position projected at z = 300 (drawn as a pale green cross in a circle, size 22 px).
- **Locking:** every 0.15 s, the nearest unlocked enemy (or boss part) within 70 px of the reticle with z < 900 is locked, to a maximum of 4. Locks show as red brackets that rotate and shrink onto the target over 0.2 s, with a beep that steps up a fifth each time. A lock is lost when its target dies or leaves the screen.
- **Missiles:** Space or Z fires one missile per lock, staggered 0.06 s, from alternating wings. They fly at 380 m/s with a turn rate of 4 rad/s and leave a white smoke trail of fading puffs. One missile destroys any ordinary enemy, and counts as 3 Vulcan hits on bosses. Pressing fire with no locks launches one unguided missile straight ahead. The missile count is 60 at the start of each leg and refills at every refuelling. Pressing fire with no missiles left plays an empty click.
- **Vulcan:** hold X or J for 12 rounds/s, alternating wing roots, at 1000 m/s toward the reticle. A round hits when it passes the target's z within its projected radius. Unlimited.
- **Shooting down shots:** enemy missiles take 1 Vulcan hit (50 points); bullets take 1 (10 points); flak shells cannot be shot.

## 6. Enemies
All are polygon drawings in charcoal #2b2b33 with ember markings #ff7a2f, and each has a silhouette distinct at 12 px: wing shape, booms, rotors.

| Enemy | Behaviour | Hits | Fires | Points |
|---|---|---|---|---|
| Gnat | V of five from z 1500 at 60 m/s closing speed, sine weave 8 m | 1 | a missile from 1 of the 5, at z 500 | 100 |
| Harrier | appears at z 4 m at a screen edge, overtakes at +70 m/s, turns at z 400, fires | 1 | 1 missile | 300 |
| Gunboat | on the sea (y 0), lines of 3, slow | 3 | flak at your altitude, 1 per 2.5 s | 500 |
| Lancer | heavy fighter, holds at z 350 for 4 s, then breaks away | 4 | 5-bullet spread every 1.2 s | 800 |
| Kite | drone swarm of 12 in a helix, darts across | 1 | none, rams | 150 |
| SAM nest | canyon floor and cliff tops | 2 | 2 missiles, then reloads 4 s | 600 |
| Wraith | night stage only, visible only by twin engine glows unless lit by a flare or explosion | 2 | 1 missile | 1000 |

- Enemy missiles: 220 m/s closing, turn rate 1.6 rad/s (2.0 in leg 4+), a flickering orange exhaust, a lifetime of 6 s, and a 4 m hit radius.
- Missile warning: while any enemy missile is within 450 m, "MISSILE" flashes at the top centre, an alarm beeps at an interval of 0.5 s × (distance / 450), and a red arrow at the screen edge points to each one.
- Flak: a shell travels to a point 120 m ahead at the jet's current altitude and bursts as a grey puff 6 m across that lingers 0.8 s. Touching a burst destroys the jet.
- Formation spawns are data (§7); the seeded random generator only varies x offsets ±10 m and timing ±0.3 s.

## 7. The five legs
Each leg has a palette, scenery, hazards and a timeline in `src/stages.js` (time in seconds → spawn). Between legs comes a 10 s refuelling scene: the tanker flies ahead, the jet slides under it on its own, and missiles refill with a counting tick and the bonus tally. Legs 2 and 4 also start with a short takeoff from a carrier deck rushing past below.

**Leg 1 · Saltglass Sea (2:20).** Sunset palette: sky #ffb36b → #2a2350, sea bands #1d5c8a / #1a527d every 24 m. Rocky islets pass at x = ±60–140 m every 2–4 s.
- 6–40 s: Gnat Vs every 4 s.
- 40–62: Harrier pairs every 5 s, plus Gnats.
- 62–72: refuelling.
- 72–110: Gunboat lines with Gnats.
- 110–135: everything at 1.3× rate.
- 135+: boss **Cinder Gunship**.

**Leg 2 · Glass Canyon (2:30).** Red-rock palette. The ground is land: sand bands #c47a4a / #b56d40. Canyon walls rise at x = ±46 m, narrowing to ±30 between 60 and 90 s; touching a wall destroys the jet. Wall faces are drawn as vertical trapezoid strips every 30 m of z with ledges. The altitude ceiling is the canyon rim at y = 60. Below y = 3 the ground destroys the jet; the camera shows sand at a lower altitude, so flying low is visibly dangerous.
- 5–50: SAM nests on both walls and the floor, with Kites.
- 50–90: Lancers in the narrows.
- 90–120: mixed.
- 120+: boss **Dust Mantis**.

**Leg 3 · Night Crossing (2:20).** Moonlit: sky #0b1030 → #1c2450, sea bands #0d2238 / #0b1c30, a moon path of glittering streaks under the moon. Enemies are dark silhouettes. Wraiths are visible only by their engine glows. Pressing F drops a flare (3 per leg) that lights everything within 400 m for 2 s and breaks every enemy missile lock. Explosions light nearby enemies for 0.5 s. Searchlights on Gunboats sweep cones of light, and being in one for 1 s makes every enemy nearby fire.
- 5–70: Gnats and Wraiths.
- 70–80: refuelling under a lit tanker.
- 80–130: Gunboat searchlight lines and Wraith pairs.
- 130+: boss **Moonshade Carrier**.

**Leg 4 · Storm Front (2:30).** Grey-violet storm: sky #3b3550 → #191726, rain streaks as slanted 1 px lines at three depths, lightning every 4–9 s (a full-screen white flash at 60% fading over 0.2 s, a forked line to the sea, and thunder 0.5–1.5 s later). Turbulence nudges the jet ±6 m/s at random every 0.5–1 s, and the HUD shakes. Visibility: the fade range shortens to 900–700 m.
- Lancers, Harriers and Kites in heavy mixes.
- 70–80: refuelling.
- 140+: boss **Thunderhead Array**.

**Leg 5 · Pyre Spire (open-ended).** Dawn: sky #ffd59a → #6a7bbf, clouds below you. The fortress grows from a speck at z = 1600 over 60 s while waves of every type defend it.
- 0–60: all enemy types at 1.2× rate.
- 60+: the boss **Pyre Spire**.

## 8. Bosses
Bosses hold station at a z, drift across, and are made of parts. Locks can target parts. Each part has its own hit points and is drawn damaged (smoking, with darker panels) under 50%. A boss health bar at the top lists the parts left.
- **Cinder Gunship** (leg 1): a 60 m wide hull at z 260 drifting ±25 m. It has 4 flak turrets (8 hits, 2,000 points) and 2 missile pods (12 hits, firing pairs, 2,000). The core opens when all are gone: 30 hits, a 7-bullet spread every 2 s, 20,000 points.
- **Dust Mantis** (leg 2): a walking gunship striding the canyon floor at z 300. Two scythe-arm cannons (15 hits each) fire tracer lines that sweep side to side, and you must dodge by altitude. When both arms are gone, its head (25 hits) leaps toward the camera every 6 s; roll to dodge.
- **Moonshade Carrier** (leg 3): a dark carrier with 3 deck lights. Each light is a weak point visible only when lit (15 hits). It launches Wraith pairs every 8 s. Your flares light the whole ship.
- **Thunderhead Array** (leg 4): 3 floating lightning pylons in a triangle (20 hits each). A lightning arc joins any two living pylons, and flying through an arc is fatal. The arcs rotate slowly. Destroying a pylon breaks its arcs.
- **Pyre Spire** (leg 5), three phases:
  1. **Outer guns:** 6 turrets around the rim, 10 hits each.
  2. **Shield vanes:** 4 rotating vanes block missiles, but the Vulcan passes through the gaps. Hit each vane's hub (12 hits) when it faces you.
  3. **Heart:** the core rushes toward z 120, firing 12-bullet rings every 1.5 s, and backs off again. 60 hits.

  Defeat triggers a 6 s chain of explosions, the spire falling into the clouds, and the ending.

## 9. Scoring
- Points as in the tables.
- **Lock chain bonus:** destroying 4 locked targets from one missile volley adds 1,000.
- **Leg bonus:** hit rate (hits ÷ rounds and missiles fired) × 20,000, plus 5,000 for no lives lost.
- **Ranking at the end:** the total score and a letter (S ≥ 1.2M, A ≥ 900k, B ≥ 600k, C otherwise).
- **High scores:** the top ten with three-letter initials in localStorage (`kestrel-rush-scores`).

## 10. Difficulty
Choose Easy, Normal or Hard on the title screen; it is stored in the config at runtime.

| | Easy | Normal | Hard |
|---|---|---|---|
| Enemy missile turn rate | 1.2 | 1.6 | 2.1 |
| Spawn rate | 0.8× | 1× | 1.3× |
| Lives | 5 | 3 | 3 |
| Lock limit | 6 | 4 | 4 |
| Continues | unlimited | 3 | 0 |

After the ending, a second loop starts at leg 1 with Hard values plus 15% enemy speed.

## 11. Art direction
Arcade spectacle in vector form: big readable silhouettes, warm sunset light and strong contrast between the friendly white jet and the charcoal enemy.
- Sea and land as bands; scenery as polygon stacks (islets, mesas, carriers, storm columns). Scenery sizes are in metres and projected like everything else, so they swell convincingly.
- Clouds: soft white ellipses drawn into an off-screen canvas once at three sizes, placed at three depths.
- Explosions: a white flash disc expanding to 1.5× the target size, an orange fireball, 20 debris shards with gravity, and a grey smoke ring, all scaled by F/z.
- HUD in a monospace font, pale green #b8ffb0 with a 1 px dark shadow:
  - top: score left, high score centre, lives right;
  - bottom left: speed in km/h, the heat bar and the roll cooldown ring;
  - bottom right: `MISSILES 42` and `LOCK 3/4`;
  - an altitude ladder on the left edge.
- Colour is never the only signal: the missile warning has an icon, text and sound.

## 12. Sound
Everything goes through the Web Audio API to one master gain. M toggles mute and the setting persists.
- **Engine:** two detuned sawtooths through a low-pass filter. Pitch is 70 Hz at 110 m/s and 140 Hz at 230 m/s, and the cutoff opens with the throttle.
- **Weapons and locks:**
  - Vulcan: a noise burst every round, alternating stereo pan.
  - Missile launch: a noise whoosh with a rising band-pass.
  - Lock: a short square beep rising a fifth each lock; four locks play a chord.
  - Missile alarm: two-tone square, faster as it nears.
- **Explosions:** filtered noise with a pitch drop. Big ones add a sub-bass sine at 45 Hz.
- **Weather:** thunder as low noise rumbling 2 s. Rain as constant soft noise in leg 4.
- **Music:** an original driving synth-rock track per leg, 150–160 BPM. Bassline, square power chords, an arpeggio lead, and drums from noise and sine kicks. The boss music is a variation in a minor key; the refuelling music is a calm pad.

## 13. Screens and flow
States: `TITLE → DIFFICULTY → LEG_INTRO → PLAYING ⇄ PAUSED`, `PLAYING → BOSS → LEG_CLEAR → REFUEL → LEG_INTRO`, `PLAYING → CRASH → PLAYING`, `→ CONTINUE → GAME_OVER → INITIALS → TITLE`, `BOSS(5) → ENDING → INITIALS`.
- **Title:** the Kestrel banking across a sunset with the logo, "Press Enter", controls and the top-ten table. Idle for 20 s to run an attract demo of leg 1 driven by a simple autopilot.
- **Leg intro:** the leg name and number in large letters over the first 3 s.
- **Pause:** P or Esc, with a darkened screen.
- **Continue:** a 10 s countdown. Enter continues with the score reset to zero at the start of the current leg.
- **Ending:** the spire falls, a sunrise, and the credits scroll with the final rank.

## 14. Configuration and debug
`src/config.js` holds every number: F, cull ranges, speeds, accelerations, the box, roll timings, lock limits and ranges, missile speeds and turn rates, hit points, scores, difficulty tables, palettes and the seed. `src/stages.js` holds the five timelines, scenery rules and boss parameters. Nothing else hard-codes these values.

Append `?debug` to show:
- the frame rate, entity count and the jet's x, y and speed;
- each enemy's z as text;
- the lock radius as a circle;
- the current timeline time.

`?leg=3` starts at that leg.

## 15. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Flight over the sea:** canvas scaling, the projection, the sea bands, the sky and islets, the jet with steering, throttle, bank and horizon tilt, and the camera follow. *Playable: a flying toy that feels fast.*
2. **First enemies:** Gnats in formation, the Vulcan with hits, explosions, score, enemy missiles with warnings, crashes, lives and game over. *Playable: a shooter.*
3. **Lock-on and roll:** the reticle, locking, missile volleys, the barrel roll with lock-breaking, Harriers from behind, Gunboats and flak, the leg 1 timeline and refuelling. *Playable: the real game on one leg.*
4. **First boss and presentation:** the Cinder Gunship with parts, leg clear and bonuses, title, pause, continue, high scores and all sounds. *Playable: a complete arcade stage.*
5. **More legs:** Glass Canyon with walls and SAMs, Night Crossing with flares and Wraiths, their bosses, and the difficulty table.
6. **Finale and polish:** Storm Front with lightning and turbulence, Pyre Spire with three phases, the ending, ranks, the second loop, the attract demo, the `?debug` overlay and the `?leg=` start.

## 16. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors, and the canvas scales without blurring.
2. Boosting visibly speeds up the sea bands and raises the engine pitch, and the heat gauge forces cruise at 100%.
3. Steering left tilts the horizon clockwise as the jet banks, up to 38°, while the HUD stays level.
4. A Gnat drawn at z = 1500 is a few pixels across and grows smoothly to full size as it approaches; nothing pops in at full size.
5. Harriers enter from the screen edge near the camera and overtake before turning.
6. Sweeping the reticle across a Gnat formation shows up to 4 lock brackets, and one press destroys all four with a 1,000 lock-chain bonus.
7. With a missile homing in, a barrel roll within 300 m makes it miss, and the alarm stops.
8. The refuelling scene refills missiles to 60.
9. The Cinder Gunship's core takes no damage until its turrets and pods are destroyed.
10. In Glass Canyon, touching a wall or flying below 3 m destroys the jet.
11. In Night Crossing, a flare lights the scene and breaks enemy locks.
12. In the Thunderhead fight, flying through an arc is fatal, and destroying a pylon removes its arcs.
13. Pyre Spire goes through three phases and its defeat plays the ending and the rank.
14. A qualifying score is kept in the top ten after reloading. M mutes, P pauses, and switching tabs pauses.
