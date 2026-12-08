Build **Rollick**, an original momentum platformer inspired by Sonic the Hedgehog, as a multi-file web game (index.html, style.css, src/*.js with classic script tags, Canvas 2D, no libraries, no image or sound files). This is a brief: every numbered requirement must work and be visible on screen, not just described in a comment. Keep to this scope: ONE act, played from start to goal, with momentum physics that make slopes and loops matter.

**The game.** Rollick is a pangolin courier who curls into an armoured ball and rolls. Professor Whirr, a weasel tinkerer, has turned the garden creatures of Marigold Cliffs into wind-up tin clank-bugs. Rollick races through the cliffs collecting glints, the shiny pebbles that protect Rollick, and pops the clank-bugs open to set the creatures free.

**Requirements**
1. **The act is this data, exactly.** Units are pixels with y pointing down. `ground` is a polyline: between points the ground height is linear, and everything below it is solid. A `pits` entry removes the ground from x to x + w (falling in costs a life). A `loops` entry is a full vertical loop of radius r standing on the ground at x. Springs, platforms (one-way, from below), spikes, enemies, glints, the checkpoint, the start and the goal are placed by x. A glint row starts at x and repeats every dx. A glint row without `y` floats 32 px above the ground; with `y` it sits at that height. Load this from `src/stage.js`; do not change it.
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
2. **Ground physics: speed along the surface.** Simulate at a fixed 60 steps a second; these numbers are per step. On the ground Rollick has one value, ground speed `gsp`, and the surface angle θ (the segment's slope, positive uphill to the right; within 24 px of a vertex, blend the two segments' angles so corners do not jerk). Each step:
    1. Slope: `gsp −= 0.125·sin θ`.
    2. Input: holding the direction of motion adds 0.046875 up to 6. Holding against motion subtracts 0.5 (braking, with a skid puff). With no input, friction 0.046875 brings it toward 0.
    3. Move: `x += gsp·cos θ`, then snap y to the ground height at x.

    Never cap the speed that slopes give, apart from a hard limit of 16. Downhill makes you fast; uphill slows you, and slope gain is how you clear loops.
3. **Leaving and landing.** Going over a crest where the next segment drops more steeply than the current one by over 0.35 rad, at |gsp| > 6, launches Rollick along the surface tangent. In the air:
    - gravity adds 0.21875 to the vertical speed;
    - input adds 0.09375 horizontally;
    - while the vertical speed is between −4 and 0, the horizontal speed loses 1/32 of itself (air drag).

    On landing, project the velocity onto the surface to get the new `gsp`.
4. **Jumping.** Space or Z jumps with speed 6.5 along the surface normal, added to the current motion, so a jump on a slope goes off at an angle. Releasing the button while the upward speed is over 4 cuts it to 4, which gives a variable height. Rollick is a spinning ball while airborne. Landing on a clank-bug while spinning pops it and bounces Rollick up at speed 4.
5. **Rolling and the spin dash.** Pressing Down while moving faster than 1 curls Rollick into a ball. Rolling cannot accelerate; its friction is 0.0234375, braking is 0.125, and its slope factor is 0.078125 uphill and 0.3125 downhill. It uncurls below 0.5. Standing still, hold Down and press jump to charge a spin dash: each press adds 2, to a maximum of 8, and the charge decays by charge/32 each step. Releasing Down launches at `gsp = 8 + floor(charge)/2`, with a revving sound and dust that grows with each press.
6. **Loops, with the maths.** Moving right on the ground across a loop's x enters loop mode. Use an angle φ starting at 0:
    - position = (x + r·sin φ, groundY − r + r·cos φ);
    - the surface angle is φ, so the same slope rule applies (`gsp −= slope·sin φ`);
    - each step, φ += gsp / r.

    At φ = 2π, Rollick exits at the loop's foot still moving right. If |gsp| falls below 2.5 while φ is between π/2 and 3π/2, Rollick falls off inside the loop into the air. If gsp turns negative, Rollick rolls back down and out to the left. Moving left across a loop's foot does not enter it. Running in from the flat at top speed is not enough to get round; a downhill run-up or a spin dash is.
7. **Glints are your health.** Touching a glint collects it. If Rollick is hit while holding any glints, up to 32 of them scatter in rising arcs with gravity and bounces; they can be re-collected after 0.5 s and vanish 4.3 s later, flashing in their last second. Rollick is then invulnerable and blinking for 2 s. A hit with no glints costs a life, and so do falling into a pit and being crushed. Every 100 glints gives an extra life. Spikes always hurt from above.
8. **Clank-bugs.** Popping any of them frees a creature that flutters off, and scores 100, 200, 400, 800 and then 1000 for each one in a single bounce chain.
    - **Tinwheel** is a wind-up beetle on a wheel. It rolls back and forth over 160 px at 1 px/step.
    - **Hopspring** is a tin frog that hops 64 px forward every 1.2 s, toward Rollick when Rollick is within 200 px.
    - **Buzzcog** is a clockwork wasp that floats 96 px above the ground, follows Rollick slowly, and drops a pellet every 2 s.

    Touching one while not spinning or rolling counts as a hit.
9. **Springs, checkpoint, goal.** An `up` spring launches Rollick upward at its power; a `right` spring sets gsp to its power. Both squash and bounce in their animation. Passing the checkpoint post spins it and makes it the respawn point. Passing the goal signpost spins it, stops the timer and shows the tally: score, time bonus (under 0:30 is 50,000; under 1:00 is 10,000; under 1:30 is 5,000; under 2:00 is 2,000; under 3:00 is 1,000), and glints × 100.
10. **Camera.** The view is 426 × 240 logical pixels scaled up by a whole number, with crisp pixels. Horizontally, keep Rollick between x = 192 and x = 208 on screen. Vertically, keep Rollick within ±32 px of y = 120 when airborne and centred when grounded, moving the camera by at most 16 px a step. Look-ahead shifts the view up to 64 px in the direction of travel at high speed.
11. **Look.** Everything is drawn procedurally:
    - Sunny Marigold Cliffs: a sky gradient #6fc3ff → #c9ecff, three parallax layers (far blue-grey cliffs at 0.2, green hills dotted with orange marigolds at 0.5, near bushes at 0.8), and drifting clouds.
    - The ground is filled below the polyline with a two-tone checker of soil #c98a4b / #b5763b, with a 12 px grass strip (#4cb84a, lighter top edge) following the slope.
    - Loops are a 24 px checkered ring with a grass inner edge.
    - Rollick is a round golden-brown pangolin #c8913f with overlapping scale plates, a pale face and a little blue satchel. Rollick has frames for standing, walking (4), running (4, legs a blur at speed over 6), rolling (a spinning scaled ball) and skidding, and is rotated to the surface angle while running.
    - Glints are small gold diamonds that twinkle, all in the same phase.
12. **Sound.** Synthesise everything with the Web Audio API:
    - a glint chime (two quick high sines, alternating left/right pan);
    - a jump whoosh;
    - the spin-dash rev rising with charge;
    - a skid;
    - a pop for clank-bugs;
    - the glint-scatter jingle;
    - a spring boing;
    - the checkpoint ding;
    - an original upbeat chiptune loop at 140 BPM (square lead, triangle bass, noise drums).

    M toggles mute.
13. **Screens and HUD.** There is a title screen with the name, controls and the best time. The HUD shows SCORE, TIME m:ss, GLINTS (flashing red at 0) and lives. P or Esc pauses. After the goal tally, Enter replays the act. Game over returns to the title. Save the best time and score in localStorage.
14. **Tuning in one place.** Every physics number above, the scores and the timings live in `src/config.js`, and the game reads them from there.

**Done when:** the game loads without console errors; Rollick builds speed rolling down the slopes and slows going up; running from a standstill on flat ground cannot clear a loop but a spin dash or the downhill run-up does, and Rollick visibly runs upside down at the loop's top; jumping on a slope jumps at an angle; a hit scatters glints that can be re-collected; a hit with no glints costs a life; clank-bugs pop and free creatures; the checkpoint becomes the respawn point; and the goal shows the time bonus.
