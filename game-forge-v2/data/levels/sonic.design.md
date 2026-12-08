Build **Rollick**, an original momentum platformer inspired by Sonic the Hedgehog, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
Rollick, a pangolin courier, curls into an armoured ball and rolls through Marigold Cliffs and into Professor Whirr's Tinwork Mill. Whirr, a weasel tinkerer, has shut the garden creatures inside wind-up tin clank-bugs. The fun is pure momentum: the ground speed you carry is the whole game, slopes are fuel or brakes, a loop is a test of whether you came in fast enough, and the best route sits high above the safe one for players who keep their speed up.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `stages.js`, `audio.js`, `input.js`, `terrain.js`, `physics.js`, `player.js`, `objects.js`, `enemies.js`, `boss.js`, `camera.js`, `render.js`, `hud.js`, `screens.js`, `game.js`, `main.js`. No ES modules, no libraries, no external files.
- The view is 426 × 240 logical pixels. Render to an off-screen canvas of that size and draw it to the visible canvas scaled by the largest whole number that fits, with `imageSmoothingEnabled = false`.
- The physics runs at a fixed 60 steps per second with an accumulator; every number in this document is per step at 60 Hz. Render every animation frame, interpolating positions between steps.
- Pause when the tab loses focus. Keyboard (arrows or WASD, Space/Z/K jump, Down/S roll) and the standard gamepad mapping (d-pad or left stick, A jump).

## 3. Stage format
Units are pixels; y points down. `ground` is a polyline: the ground height between points is linear, and everything below it is solid. `pits` remove the ground from x to x + w. `loops` are full vertical loops of radius r standing on flat ground at x. Springs (`up` launches upward at its power, `right` sets the ground speed to its power in its direction of facing, which is right), one-way platforms (solid from above only), spikes (x to x + w), enemies, glint rows (n glints from x every dx, 32 px above the ground unless `y` is given), checkpoints, start, goal and an optional boss arena are placed by x. Load these three stages from `src/stages.js` exactly as given; do not change them. A `terrain.js` module answers `groundY(x)`, `angleAt(x)` (blended within 24 px of vertices), `inPit(x)` and `platformUnder(x, y)`.

## 4. Ground physics
On the ground the player has one value, the ground speed `gsp`, and the surface angle θ (positive uphill to the right). Each step:
1. **Slope:** `gsp −= slp·sin θ`, with slp = 0.125 running, 0.078125 rolling uphill, and 0.3125 rolling downhill.
2. **Input** (running only):
    - holding the direction of motion adds acc = 0.046875 while |gsp| < top = 6; it never reduces a speed above 6;
    - holding against motion subtracts dec = 0.5, with a skid animation, dust puffs and a skid sound when |gsp| > 4;
    - with no input, friction frc = 0.046875 moves gsp toward 0.
3. **Move:** `x += gsp·cos θ`; y snaps to `groundY(x)`. The hard limit is |gsp| ≤ 16.
4. **Slip:** if |θ| > 35° and |gsp| < 2.5, input is ignored for 30 steps and the player slides with the slope.
5. **Crest launch:** if the next segment drops away more steeply than the current one by more than 0.35 rad and |gsp| > 6, the player leaves the ground along the current tangent.
6. **Pit:** over a pit there is no ground, so the player falls. Below the bottom of the stage (y > the lowest ground point + 400), lose a life.

Speed comes from slopes, so the hard limit is the only cap besides the input rule. The fun depends on it.

## 5. Air and jumping
- Tangent t = (cos θ, −sin θ), normal n = (−sin θ, −cos θ). The velocity on the ground is gsp·t.
- **Jump** (pressed on the ground): v = gsp·t + 6.5·n. Releasing the button while the upward speed is over 4 sets it to 4.
- **Air:**
    - gravity 0.21875 per step, with a maximum fall speed of 16;
    - horizontal input 0.09375 per step, up to |vx| = 6, which only accelerates and never caps a faster speed;
    - air drag: when −4 < vy < 0, `vx −= vx/32` (skip it when |vx| < 0.125).
- **Landing:** when the player's foot passes below `groundY(x)` (not over a pit) or lands on a platform from above, `gsp = vx·cos θ − vy·sin θ` (velocity projected onto the surface).
- **Spring launch:** a `up` spring sets vy = −power and keeps vx; a `right` spring sets gsp = power and makes the player run.
- **Hurt knockback:** vx = −2 × facing, vy = −4, control lost until landing, and gravity 0.1875 while hurt.
- The player is a spinning ball while airborne after a jump; airborne after a crest launch or a spring, it keeps its running pose with the arms out.

## 6. Rolling and the spin dash
- **Roll:** pressing Down on the ground with |gsp| > 1. Rolling has no acceleration, friction 0.0234375, braking 0.125 against motion, and the rolling slope factors from §4. It uncurls when |gsp| < 0.5. Jumping from a roll keeps the roll's control lock (no air steering) for a jump that is committed but fast.
- **Spin dash:** standing still, hold Down to crouch and press jump to rev: each press adds 2, to a maximum of 8. The charge decays by charge/32 each step (when not pressing). Releasing Down launches a roll at `gsp = 8 + floor(charge)/2` in the facing direction. Show it as dust that grows with each rev and a pitch that rises; the camera holds still for 16 steps after the release, then catches up, so the burst of speed is felt.
- **Look up:** hold Up while standing for 1 s to pan the camera up 104 px. Crouching for 1 s pans it down 88 px.

## 7. Loops
Moving right on the ground across a loop's x with gsp > 0 enters loop mode. With an angle φ starting at 0:
- position = (x + r·sin φ, groundY − r + r·cos φ);
- the surface angle is φ, so the same slope rule applies (`gsp −= slp·sin φ`);
- each step, φ += gsp / r.

At φ ≥ 2π the player exits onto the ground at the loop's foot, moving right. If |gsp| < 2.5 while φ is between π/2 and 3π/2, the player falls off into the air with velocity gsp·(cos φ, −sin φ). If gsp turns negative and φ returns to 0, the player rolls back out to the left. Moving left across a loop's foot does not enter it; the player passes in front.

The player is drawn rotated by the surface angle all the way round. The back half of the loop's ring is drawn behind the player and the front half in front of it on the way in, then swapped on the way out, so the player visibly runs inside the ring.

These numbers are chosen so that running in from flat ground at the top speed of 6 is not enough to get round (a loop of radius 128 needs about 8.4), while a downhill run-up or a spin dash is. Keep them.

## 8. Camera
- Horizontal window: keep the player between screen x 192 and 208. Vertical: grounded, keep them at y 120 ± 0; airborne, within 120 ± 32. The camera moves at most 16 px a step (6 when the player's |gsp| < 8 and grounded).
- **Look-ahead:** up to 64 px in the direction of travel, ramping in once |gsp| > 6.
- The camera clamps to the stage bounds and, in the boss arena, locks to the arena once the player enters it.
- Parallax layers scroll at 0.15, 0.4 and 0.75 of the camera's x and 0.1, 0.25 and 0.5 of its y.

## 9. Stages
Three stages, played in order: Marigold Cliffs Act 1, Marigold Cliffs Act 2, and Tinwork Mill, which ends in the boss arena (the camera locks between `boss.x0` and `boss.x1`, and the goal capsule appears only once the boss is beaten).
```stage
{
  "name": "Marigold Cliffs, Act 1",
  "width": 8000,
  "start": 120,
  "goal": 7800,
  "ground": [[0,600],[640,600],[900,520],[1200,520],[1600,700],[2000,700],[2400,700],[2700,560],[2760,560],[2960,600],[3400,600],[3800,380],[4100,380],[4600,760],[5200,760],[5600,640],[6000,640],[6400,820],[7000,820],[7400,600],[8000,600]],
  "loops": [{"x":1800,"r":128},{"x":4900,"r":160}],
  "pits": [{"x":2760,"w":200}],
  "springs": [{"x":3050,"dir":"up","power":10},{"x":6560,"dir":"up","power":10}],
  "platforms": [{"x":3000,"y":500,"w":192},{"x":6600,"y":700,"w":192},{"x":6850,"y":620,"w":160}],
  "spikes": [{"x":5750,"w":48},{"x":7100,"w":64}],
  "enemies": [{"type":"tinwheel","x":1000},{"type":"tinwheel","x":2200},{"type":"hopspring","x":3250},{"type":"buzzcog","x":4250},{"type":"tinwheel","x":5400},{"type":"hopspring","x":6200},{"type":"buzzcog","x":7250}],
  "glints": [{"x":300,"n":5,"dx":40},{"x":1300,"n":6,"dx":40},{"x":3020,"n":4,"dx":40,"y":470},{"x":4150,"n":8,"dx":48},{"x":5650,"n":3,"dx":40},{"x":6620,"n":4,"dx":40,"y":670},{"x":7500,"n":6,"dx":40}],
  "checkpoints": [4000]
}
```
```stage
{
  "name": "Marigold Cliffs, Act 2",
  "width": 11000,
  "start": 120,
  "goal": 10700,
  "ground": [[0,500],[600,500],[1000,760],[1600,760],[1900,640],[2200,640],[2400,660],[2800,660],[3300,380],[3500,380],[3900,700],[5200,700],[5600,520],[5800,520],[6020,560],[6400,560],[6800,820],[8000,820],[8400,600],[8800,600],[9300,880],[10000,880],[10300,760],[11000,760]],
  "loops": [{"x":1300,"r":144},{"x":4200,"r":144},{"x":4850,"r":144},{"x":9650,"r":176}],
  "pits": [{"x":2200,"w":180},{"x":5800,"w":220}],
  "springs": [{"x":3420,"dir":"up","power":12},{"x":6450,"dir":"right","power":12},{"x":7450,"dir":"up","power":10}],
  "platforms": [{"x":3380,"y":200,"w":160},{"x":7500,"y":700,"w":160},{"x":7720,"y":620,"w":160},{"x":7950,"y":540,"w":192}],
  "spikes": [{"x":2600,"w":64},{"x":7700,"w":96},{"x":8600,"w":48}],
  "enemies": [{"type":"tinwheel","x":800},{"type":"buzzcog","x":1800},{"type":"hopspring","x":2700},{"type":"tinwheel","x":3700},{"type":"buzzcog","x":5400},{"type":"hopspring","x":6200},{"type":"tinwheel","x":7300},{"type":"buzzcog","x":8500},{"type":"hopspring","x":9200},{"type":"tinwheel","x":10200}],
  "glints": [{"x":200,"n":6,"dx":40},{"x":1150,"n":8,"dx":40},{"x":3400,"n":4,"dx":32,"y":170},{"x":4100,"n":10,"dx":96},{"x":6100,"n":5,"dx":40},{"x":7520,"n":3,"dx":40,"y":670},{"x":7970,"n":5,"dx":36,"y":510},{"x":9500,"n":8,"dx":40}],
  "checkpoints": [3500,7600]
}
```
```stage
{
  "name": "Tinwork Mill",
  "width": 9000,
  "start": 120,
  "goal": 8850,
  "ground": [[0,600],[500,600],[900,800],[1500,800],[1800,680],[2100,680],[2300,700],[2700,700],[3100,460],[3400,460],[3800,760],[4400,760],[4800,600],[5000,600],[5160,600],[5600,600],[6000,820],[6600,820],[7000,620],[7400,620],[7700,700],[9000,700]],
  "loops": [{"x":1200,"r":128},{"x":4100,"r":160}],
  "pits": [{"x":2100,"w":200},{"x":5000,"w":160}],
  "springs": [{"x":5200,"dir":"up","power":10},{"x":3300,"dir":"right","power":12}],
  "platforms": [{"x":5250,"y":480,"w":160}],
  "spikes": [{"x":2500,"w":64},{"x":6200,"w":96},{"x":7200,"w":48}],
  "enemies": [{"type":"tinwheel","x":700},{"type":"buzzcog","x":1700},{"type":"hopspring","x":2600},{"type":"tinwheel","x":3500},{"type":"buzzcog","x":4600},{"type":"hopspring","x":5450},{"type":"tinwheel","x":6400},{"type":"buzzcog","x":7300}],
  "glints": [{"x":200,"n":5,"dx":40},{"x":1050,"n":8,"dx":40},{"x":2800,"n":6,"dx":40},{"x":4000,"n":10,"dx":36},{"x":5270,"n":3,"dx":40,"y":450},{"x":6700,"n":6,"dx":40},{"x":7800,"n":4,"dx":200}],
  "checkpoints": [3350,7500],
  "boss": {"x0":7800,"x1":8700}
}
```

## 10. Rollick
- **Hitbox:** 18 × 38 px standing, 18 × 28 px when rolling or jumping (the centre lowers by 5).
- **States:** `stand`, `walk` (|gsp| < 4), `run` (4–9), `dash` (≥ 9; the legs become a figure-eight blur), `skid`, `crouch`, `lookUp`, `roll`, `spindash`, `jump`, `airborne`, `spring`, `hurt`, `dead`, `victory`.
- **Animation speed** follows the ground speed: frame duration = max(1, 8 − |gsp|) steps.
- **Idle:** after 4 s standing still, Rollick taps a foot, then sits and checks the satchel.
- The **sprite** is drawn rotated to the surface angle in `walk`, `run` and `dash`; upright otherwise. The roll is a scaled ball with plates spinning at a speed proportional to gsp.

## 11. Glints, items and lives
- **Glint:** touching one collects it. Every 100 gives an extra life.
- **Hit with glints:** up to 32 of them scatter in two rings of 16:
    - initial speeds 4 and 2, angles stepping 22.5° from straight up;
    - gravity 0.09375, bouncing on the ground with 0.75 restitution;
    - collectable after 64 steps, vanishing after 256 and flashing in the last 64.

  The player is then invulnerable and blinking for 120 steps.
- **Hit with 0 glints, a pit or a crush:** lose a life and restart from the last checkpoint with the time it was passed at and 0 glints.
- **Item pods**, wooden seed-pods on a stalk, are broken by jumping or rolling into them:
    - Ten glints.
    - **Bark shield:** absorbs one hit without scattering glints, shown as a ring of bark plates.
    - **Swift-moss** (20 s): top 12, acc 0.09375, air acc 0.1875, friction 0.09375, and faster music.
    - **Sunburst** (20 s): invulnerability, sparkles and its own melody.
    - **Extra life.**

  Place 6 pods in each stage in the places marked as follows: on a platform, after each loop's exit, and on the high route. Choose their contents from that list with at least one shield per stage.
- **Gilded acorns:** three hidden per stage on high routes, behind spring paths or past the far side of a pit. Collecting all nine shows the true ending.
- **Score:** clank-bug chain 100, 200, 400, 800, 1000 (consecutive bops without touching the ground); boss hit 100; boss destroyed 1,000; goal tally as in §16.

## 12. Clank-bugs
Each is drawn as tin with a key on its back that turns as it moves. Popping one bursts it into four tin pieces and frees the creature inside (a ladybird, moth, cricket or finch, chosen at random), which flutters up and away.
- **Tinwheel:** a beetle on a wheel, patrolling 160 px at 1 px/step and turning at pits and walls.
- **Hopspring:** a tin frog that hops 64 px every 72 steps (jump speed 4), toward the player when within 200 px.
- **Buzzcog:** a clockwork wasp that hovers 96 px above the ground, drifts toward the player at 0.5 px/step, and drops a pellet (gravity 0.1) every 120 steps.

Contact while not rolling, spinning or invulnerable is a hit. A Buzzcog's pellet is a hit too. Enemies start only once within 320 px of the camera; they reset when they go 512 px off screen and the player is not near.

## 13. Boss: the Grindstone
Professor Whirr in a tin walking machine with a glass dome, in Tinwork Mill's arena (x 7800–8700). The camera locks; the music changes.
- **Hit points:** 8. Any contact with the dome by a spinning or rolling player is a hit: the dome flashes white for 32 steps and the player bounces back (vx −4 away, vy −4). During the flash it cannot be hit.
- **Phase 1 (8 to 5 hits left):** walks from one side of the arena to the other at 1 px/step while swinging a wrecking acorn on a 140 px chain as a pendulum (period 3 s, amplitude 60°). Touching the acorn is a hit on the player.
- **Phase 2 (4 to 1 left):** walk speed 1.5. Every 4 s it stomps, sending a shockwave along the ground on both sides at 4 px/step (24 px tall); jump over it. Gears fall from the ceiling at random every 1.5 s, with shadows warning 1 s before.
- **Defeat:** 2 s of explosions, Whirr flies off in an escape pod shaking a fist, and a capsule drops at x 8850. Jumping on its button frees every creature in a burst, and the stage tally follows.

## 14. Art direction
Bright, sunny and readable at speed: strong silhouettes, saturated colour and contrast between the playfield and the background layers (which are paler and less saturated).
- **Marigold Cliffs:**
    - sky #6fc3ff → #c9ecff with drifting clouds;
    - far cliffs #8fa6c4, hills #6dbf5a dotted with orange marigolds #ff9d1f, near bushes #3f9a3c;
    - ground with a soil checker #c98a4b / #b5763b in 16 px squares that follow the slope (shear the checker along the polyline), and a 12 px grass strip #4cb84a with a #8ee07a top edge and tufts every 24 px.
- **Tinwork Mill:**
    - dusk sky #ffb38a → #6a5a8c;
    - far chimneys and water wheels, mid-layer gears that rotate slowly;
    - ground of riveted copper plates #b0703f / #9a5f34 with a dark line under a brass strip #e0b44c.
- **Loops:** a 24 px ring in the ground's checker with a grass (or brass) inner edge.
- **Springs:** red (power 12+) and yellow (10) coils with a plate that squashes.
- **Spikes:** silver triangles. **Platforms:** floating turf or plank strips.
- **Rollick:** golden-brown #c8913f plates, a pale cream face #f3dfc0, dark eyes with highlights, a blue satchel #3b6fd6. 4-frame walk, 4-frame run, figure-eight dash legs, and the roll ball.
- **Glints:** gold diamonds #ffd23f with a white glint, all twinkling in the same phase.
- **HUD** in a chunky italic sans font with a dark outline: SCORE, TIME, GLINTS (flashing red at 0), and lives with a small Rollick head.

## 15. Sound
Everything is synthesised with the Web Audio API and goes through one master gain. M toggles mute and the setting persists.
- **Sounds:**
    - glint: two high sines (E6, then B6), panned alternately left and right;
    - glint scatter: a descending jingle of 8 notes;
    - jump: a quick upward square sweep;
    - spin-dash rev: a rising filtered noise and square, with pitch by charge;
    - skid: noise with a high-pass;
    - pop: noise plus a pitch drop; the creature freed chirps;
    - spring: a "boing" (a sine with a pitch wobble);
    - checkpoint: a two-note ding;
    - shield: a woody knock;
    - boss hit: a metallic clang (two inharmonic sines);
    - extra life: a short fanfare.
- **Music:** original chiptune loops (square lead, triangle bass, noise drums):
    - Marigold Cliffs: bright, at 140 BPM;
    - Tinwork Mill: a syncopated, mechanical groove at 128;
    - the boss: urgent, in a minor key at 160;
    - Sunburst: a sparkling loop.

  Swift-moss plays the current music at 1.25× tempo.

## 16. Screens and flow
States: `TITLE → STAGE_CARD → PLAYING ⇄ PAUSED`, `PLAYING → DEAD → STAGE_CARD` (or `GAME_OVER`), `PLAYING → TALLY → STAGE_CARD`, `TALLY(3) → ENDING → TITLE`.
- **Title:** the logo with Rollick rolling across, "Press Enter", controls, the best times per stage and the high score.
- **Stage card:** the stage name sweeps in with "ACT 1" for 2 s, while the stage appears behind it.
- **Tally** at the goal signpost (it spins and stops on Rollick's face):
    - time bonus: under 0:30 is 50,000; under 0:45 is 10,000; under 1:00 is 5,000; under 1:30 is 4,000; under 2:00 is 3,000; under 3:00 is 1,000;
    - glint bonus: glints × 100;
    - acorns found: shown as icons.

  Numbers count up with a ticking sound.
- **Ending:** with all nine acorns, the freed creatures plant a marigold field and Rollick delivers the last parcel. Otherwise, Whirr escapes over the horizon with a "Find all the gilded acorns" hint.
- **Time over:** at 9:59, lose a life.
- **Save** best times, high score and the acorns found in localStorage (`rollick-save`).

## 17. Configuration and debug
`src/config.js` holds every number in this document: the physics constants, hitboxes, camera windows, item durations, enemy speeds, boss timings, scores, palettes and the time bonus table. Nothing else hard-codes these values.

Append `?debug` to show:
- the player's gsp, θ, φ (in a loop), state and position;
- hitboxes and the terrain polyline in thin lines.

`?stage=2` starts on that stage. In debug, `[` and `]` change the speed of time (0.25× to 1×) to inspect loops.

## 18. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Terrain and running:** the canvas, Act 1's polyline drawn with checker and grass, ground physics with slopes, the camera, and the player as a coloured capsule. *Playable: run down hills, slow on climbs.*
2. **Jumping, rolling, loops:** air physics, variable jump, crest launch, roll, spin dash, loop mode with the correct ring layering, pits and death. *Playable: Act 1 can be finished.*
3. **The act as a game:** glints and scatter, springs, platforms, spikes, the three clank-bugs, the checkpoint, the goal tally, the HUD, lives and game over. *Playable: a complete act.*
4. **Presentation:** Rollick's sprite and animation states, parallax layers, all sounds and music, title, stage cards and pause. *Playable: a finished-looking act.*
5. **Content:** Act 2 and Tinwork Mill, item pods, gilded acorns and saving.
6. **Boss and finish:** the Grindstone, the capsule, the endings, the `?debug` overlay and `?stage=`.

## 19. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors, and the pixels stay crisp at every scale.
2. Rolling down the slope before Act 1's first loop raises gsp above 8 (visible in `?debug`), and climbing the next hill slows it.
3. From a standstill on the flat just before a loop, running at top speed fails the loop (falls off inside it), while a full spin dash clears it.
4. In a loop, Rollick is drawn upside down at the top, and the ring is in front of Rollick on one side and behind on the other.
5. Jumping on a slope launches perpendicular to the slope, not straight up.
6. Releasing jump early gives a visibly lower jump.
7. Being hit with glints scatters them; they can be re-collected and then vanish.
8. Being hit with no glints, or falling into a pit, costs a life and restarts at the checkpoint once it has been passed.
9. Each clank-bug behaves differently; bopping three in one chain scores 100, 200 and 400.
10. A `right` spring sends Rollick off at full speed; an `up` spring reaches the platform above it.
11. The goal tally shows the time bonus from the table.
12. The Grindstone takes 8 dome hits, changes pattern at 4, and its defeat drops the capsule.
13. Swift-moss raises the top speed to 12 for 20 s, with faster music.
14. Best times are kept after reloading. M mutes, P pauses, and switching tabs pauses.
