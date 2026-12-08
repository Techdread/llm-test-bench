Build **Clockwork Keep**, an original animated interactive adventure inspired by Dragon's Lair, as a multi-file web game. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
Wren, the town's apprentice lamplighter, climbs into the Clockwork Keep to rescue Master Tolliver the clockmaker from the Brass Wyrm, a mechanical dragon wound round the tower. It plays like an animated film the player steers: every room is a short, lively scene, and the player who watches closely sees the danger glint a moment before it strikes. The fun is learning to read the animation, the comedy of every mishap, and the shiver of a mirrored room that undoes what you memorised.

## 2. Technical frame
- Files: `index.html`, `style.css`, and classic `<script>` files in `src/`, loaded in this order: `config.js`, `scenes.js` (the data below), `ease.js`, `draw.js` (shape helpers: Wren, outlines, glows), `timeline.js`, `sets/` (one file per scene's set and animation, for example `sets/drawbridge.js`), `failures.js`, `audio.js`, `input.js`, `run.js` (flow, lives, score), `screens.js`, `game.js`, `main.js`. No ES modules, no libraries, no image, video or sound files.
- One canvas, 960 × 540 logical, scaled to fit the window with letterboxing.
- **The scene clock** is the master: it advances in real time (with dt capped at 50 ms to survive tab hiccups) and drives the animation, the input windows and the sound. Everything uses this clock, so a scene can be paused and resumed exactly.
- Pause on blur.

## 3. The scene data
Load this exactly from `src/scenes.js`.
- Each scene has `dur` seconds.
- Each move opens at `t` for `win` seconds and expects `input`, or, for a `branch` move, any of its keys, each leading to a different side scene.
- `cue` is what the animation shows at `t`, and `death` is that move's own failure.
- `side` scenes are entered only by a branch, then the run continues with the pool.
- A `variantOf` scene is the mirrored version of its base, with its own tighter windows.
- `flow` gives the order: the start scene, every pool scene once in a random order, then the finale chain via `next` to `end`.
```scenes
{
  "flow": {"start":"drawbridge","pool":["pendulum-hall","boiler-gallery","gear-pit","clock-face","tin-knights","ink-cistern","marionette-stage","belfry","mirror-gallery","bellows-lift","spring-corridor","orrery","furnace-bridge"],"finale":"wyrm-wakes","lives":5},
  "scenes": [
    {"id":"drawbridge","name":"The Cog Drawbridge","dur":6,"moves":[{"t":1.2,"win":1,"input":"up","cue":"the plank under Wren cracks and the far plank glints","death":"the plank gives way and Wren drops into the moat of turning cogs"},{"t":3,"win":0.9,"input":"sword","cue":"a brass crab claws up over the rail, its eyes flashing","death":"the crab snips the lamp-pole and drags Wren over the edge"},{"t":4.6,"win":0.9,"input":"up","cue":"the portcullis ahead starts to fall, its spikes glinting","death":"the portcullis slams down and pins Wren's cloak; the bridge folds up with Wren inside"}]},
    {"id":"pendulum-hall","name":"Pendulum Hall","dur":6.5,"moves":[{"t":1,"win":0.9,"input":"right","cue":"the first blade swings in from the left and the gap to the right shines","death":"the blade sweeps Wren off the walkway into the dark"},{"t":2.8,"win":0.8,"input":"up","cue":"two blades cross and a clear path ahead flashes between them","death":"the blades meet with Wren between them; only the lamp keeps swinging"},{"t":4.6,"win":0.9,"input":"left","cue":"the last blade comes from the right and the side door on the left glows","death":"Wren is knocked flat and the walkway tips into the machinery"}]},
    {"id":"boiler-gallery","name":"The Boiler Gallery","dur":6,"moves":[{"t":1.1,"win":0.9,"input":"down","cue":"a pipe at head height bulges and its rivets pop","death":"the pipe bursts and Wren is blasted back in a cloud of steam, cooked pink"},{"t":2.7,"win":0.8,"input":"up","cue":"the grate under Wren's feet starts to glow red","death":"the grate floods with scalding water and Wren hops about until it swallows them"},{"t":4.3,"win":0.9,"input":"right","cue":"the boiler groans and the hatch on the right swings open, shining","death":"the boiler explodes and Wren flies out of a window as a smoking silhouette"}]},
    {"id":"gear-pit","name":"The Gear Pit","dur":7,"moves":[{"t":1,"win":0.9,"input":"left","cue":"the gear under Wren tilts and the gear to the left lines up and glints","death":"the teeth close on Wren's boot and pull Wren down between them"},{"t":2.6,"win":0.8,"input":"up","cue":"a gear tooth rises like a step and flashes","death":"Wren mistimes the step and is flattened by the next tooth"},{"t":4.2,"win":0.8,"input":"up","cue":"a high gear swings past overhead, its axle glinting","death":"Wren misses the axle and drops onto a spinning gear, flung off like a coin"},{"t":5.8,"win":1,"branch":{"left":"oil-cellar","right":"chain-room"},"cue":"two ledges glow, one on each side, as the gears speed up","death":"the gears accelerate and spin Wren into a blur and a puff of feathers from the hat"}]},
    {"id":"clock-face","name":"The Clock Face","dur":6.5,"moves":[{"t":1,"win":0.9,"input":"up","cue":"the minute hand sweeps low toward Wren's ankles, flashing","death":"the minute hand sweeps Wren off the numeral into the night sky"},{"t":2.7,"win":0.8,"input":"down","cue":"the hour hand comes round at head height, its edge glinting","death":"the hour hand knocks Wren's hat off and then Wren after it"},{"t":4.5,"win":1,"input":"right","cue":"the shutters of the window by the numeral III swing open and glow","death":"the clock strikes and the vibration shakes Wren from the face"}]},
    {"id":"tin-knights","name":"The Tin Knights","dur":6,"moves":[{"t":1,"win":0.8,"input":"sword","cue":"the first suit of armour lifts its axe, the visor glowing","death":"the axe comes down and Wren folds up inside a helmet that clangs to the floor"},{"t":2.6,"win":0.8,"input":"sword","cue":"the second knight lunges with a spear, its tip flashing","death":"the spear pins Wren to a tapestry, legs kicking"},{"t":4.2,"win":1,"input":"left","cue":"a third knight assembles itself and the door on the left glows","death":"the third knight hugs Wren in a crushing tin embrace"}]},
    {"id":"ink-cistern","name":"The Ink Cistern","dur":6,"moves":[{"t":1,"win":0.9,"input":"up","cue":"black ink bursts from a valve and the stair ahead shines","death":"the ink wave swallows Wren and leaves only the lamp floating"},{"t":2.6,"win":0.9,"input":"right","cue":"the stair crumbles and a chain to the right glints","death":"Wren slides back into the ink, which closes like a mouth"},{"t":4.3,"win":0.9,"input":"up","cue":"an ink tentacle reaches for Wren's boot and the trapdoor above flashes","death":"the tentacle drags Wren down, leaving inky bubbles"}]},
    {"id":"marionette-stage","name":"The Marionette Stage","dur":6.5,"moves":[{"t":1,"win":0.8,"input":"sword","cue":"strings drop from the dark around Wren's wrists, glinting","death":"the strings lift Wren up and make Wren dance until the curtain falls"},{"t":2.6,"win":0.9,"input":"left","cue":"a giant puppet hand swings in from the right","death":"the hand swats Wren into the orchestra pit with a cymbal crash"},{"t":4.4,"win":0.9,"input":"sword","cue":"the puppet master's cross-bar lowers and its central string shines","death":"the master puppet sits Wren on its knee and the lights go out"}]},
    {"id":"belfry","name":"The Belfry","dur":6,"moves":[{"t":1,"win":0.8,"input":"right","cue":"a bell's rope snaps and its shadow grows on the left","death":"the bell drops over Wren and rings; muffled knocking follows"},{"t":2.5,"win":0.8,"input":"left","cue":"a second bell swings toward the right side, glinting","death":"the bell knocks Wren out of the belfry arches into the clouds"},{"t":4,"win":1,"input":"up","cue":"the beam above shakes and the ladder ahead flashes","death":"the floor gives way and Wren rides a falling bell all the way down"}]},
    {"id":"mirror-gallery","name":"The Mirror Gallery","dur":7,"moves":[{"t":1.2,"win":0.8,"input":"sword","cue":"a reflection steps out of a mirror; its lamp flickers where the real one does not","death":"the reflection pulls Wren into the glass, and now the reflection walks on"},{"t":3,"win":0.8,"input":"down","cue":"every mirror cracks at head height, shards glinting","death":"the shards fly and Wren is pinned like a butterfly in a frame"},{"t":4.8,"win":0.9,"input":"sword","cue":"the last mirror shows Wren from behind, with a hand reaching for the lamp","death":"the hand takes the lamp and the gallery goes black"}]},
    {"id":"bellows-lift","name":"The Bellows Lift","dur":6.5,"moves":[{"t":1,"win":0.9,"input":"up","cue":"the bellows inhale and the platform starts to rise; the rung above glints","death":"the bellows breathe out and blow Wren off the platform like a leaf"},{"t":2.7,"win":0.8,"input":"up","cue":"a beam swings across the shaft and the gap above it flashes","death":"the beam catches Wren and they spin round it like a weathervane"},{"t":4.5,"win":0.9,"input":"left","cue":"the lift jams and the landing on the left glows","death":"the lift drops all the way down the shaft with a long whistle"}]},
    {"id":"spring-corridor","name":"The Spring Corridor","dur":7,"moves":[{"t":1,"win":0.7,"input":"down","cue":"a coiled spring in the wall twitches at head height","death":"the spring boxes Wren's ears and Wren wobbles into the next one"},{"t":2.3,"win":0.7,"input":"right","cue":"the floor plate ahead clicks and the next safe tile glows","death":"a spring under the floor launches Wren into the ceiling"},{"t":3.6,"win":0.7,"input":"down","cue":"two springs aim from both walls, glinting","death":"both springs fire and Wren becomes a squashed accordion"},{"t":4.9,"win":0.9,"input":"right","cue":"the end of the corridor opens and glows","death":"every spring fires at once and Wren bounces back to the start, dazed"}]},
    {"id":"orrery","name":"The Orrery","dur":6.5,"moves":[{"t":1,"win":0.9,"input":"left","cue":"a brass planet swings in from the right on its arm","death":"the planet scoops Wren up and carries them round and round in orbit"},{"t":2.7,"win":0.8,"input":"down","cue":"a ringed planet whirls overhead, its rings glinting low","death":"the rings slice the lamp and Wren stumbles off the platform"},{"t":4.4,"win":0.9,"input":"up","cue":"the sun lamp in the centre flares and the stair above shines","death":"the sun lamp blazes and Wren is left a blinking silhouette that topples over"}]},
    {"id":"furnace-bridge","name":"The Furnace Bridge","dur":7,"moves":[{"t":1,"win":0.9,"input":"up","cue":"the rope bridge sags over molten brass and the next plank glints","death":"the plank burns through and Wren drops toward the glowing brass"},{"t":2.7,"win":0.8,"input":"sword","cue":"a brass serpent rises from the pool, mouth opening","death":"the serpent swallows Wren whole and the bridge swings empty"},{"t":4.4,"win":0.8,"input":"right","cue":"the bridge rope snaps on the left and the far post on the right flashes","death":"the bridge falls and Wren hangs on just long enough to wave goodbye"},{"t":5.8,"win":0.9,"input":"up","cue":"Wren swings on the rope toward the far ledge, which glows","death":"Wren swings back into the cliff face and slides down"}]},
    {"id":"oil-cellar","name":"The Oil Cellar","dur":5.5,"side":true,"moves":[{"t":1,"win":0.9,"input":"right","cue":"oil spreads across the floor and a dry barrel top to the right glints","death":"Wren skates across the oil and into the wine racks with a long crash"},{"t":2.8,"win":0.9,"input":"up","cue":"a spark falls from the lamp toward the oil, and a hatch above shines","death":"the oil ignites and Wren runs in circles with a smoking backside"}]},
    {"id":"chain-room","name":"The Chain Room","dur":5.5,"side":true,"moves":[{"t":1,"win":0.9,"input":"sword","cue":"a heavy chain swings down toward Wren, its hook flashing","death":"the hook catches Wren's belt and hoists Wren into the rafters"},{"t":2.8,"win":0.9,"input":"left","cue":"the counterweight drops on the right and a doorway on the left glows","death":"the counterweight lands with Wren under it; only the boots stick out"}]},
    {"id":"wyrm-wakes","name":"The Brass Wyrm Wakes","dur":7,"moves":[{"t":1.2,"win":0.8,"input":"left","cue":"the Wyrm's eye opens and its head swings toward the right","death":"the Wyrm's jaw snaps shut on Wren with a clank"},{"t":3,"win":0.8,"input":"down","cue":"the Wyrm breathes a jet of steam, its throat glowing","death":"the steam blows Wren against the treasure pile, cooked"},{"t":4.8,"win":0.9,"input":"right","cue":"the Wyrm's tail sweeps from the left and a pillar on the right glints","death":"the tail swats Wren across the hall into a pile of clocks"}],"next":"treasure-dash"},
    {"id":"treasure-dash","name":"The Treasure Hall Dash","dur":6.5,"moves":[{"t":1,"win":0.8,"input":"up","cue":"coins slide and the path ahead between two piles shines","death":"an avalanche of coins buries Wren up to the hat"},{"t":2.5,"win":0.7,"input":"right","cue":"the Wyrm's claw slams down where Wren stands, its shadow growing","death":"the claw pins Wren to the floor like a moth"},{"t":4,"win":0.9,"input":"sword","cue":"the master key hangs on a hook by Tolliver's cage and glints","death":"Wren grabs at the key, misses, and the Wyrm grabs Wren"}],"next":"last-spring"},
    {"id":"last-spring","name":"The Last Spring","dur":6,"moves":[{"t":1,"win":0.8,"input":"down","cue":"the Wyrm rears up and its chest plate opens to show the mainspring","death":"the Wyrm lunges and Wren is caught in its teeth"},{"t":2.6,"win":0.7,"input":"sword","cue":"the mainspring pulses gold","death":"Wren's blow glances off the plate and the Wyrm swallows the lamp and Wren with it"},{"t":4,"win":1,"input":"left","cue":"the Wyrm shudders and Tolliver's cage door on the left swings open","death":"the Wyrm collapses onto Wren in a heap of brass"}],"next":"end"},
    {"id":"pendulum-hall-mirrored","name":"Pendulum Hall (mirrored)","dur":6.5,"variantOf":"pendulum-hall","mirrored":true,"moves":[{"t":1,"win":0.72,"input":"left","cue":"the first blade swings in from the right and the gap to the left shines","death":"the blade sweeps Wren off the walkway into the dark"},{"t":2.8,"win":0.64,"input":"up","cue":"two blades cross and a clear path ahead flashes between them","death":"the blades meet with Wren between them; only the lamp keeps swinging"},{"t":4.6,"win":0.72,"input":"right","cue":"the last blade comes from the left and the side door on the right glows","death":"Wren is knocked flat and the walkway tips into the machinery"}]},
    {"id":"clock-face-mirrored","name":"The Clock Face (mirrored)","dur":6.5,"variantOf":"clock-face","mirrored":true,"moves":[{"t":1,"win":0.72,"input":"up","cue":"the minute hand sweeps low toward Wren's ankles, flashing","death":"the minute hand sweeps Wren off the numeral into the night sky"},{"t":2.7,"win":0.64,"input":"down","cue":"the hour hand comes round at head height, its edge glinting","death":"the hour hand knocks Wren's hat off and then Wren after it"},{"t":4.5,"win":0.8,"input":"left","cue":"the shutters of the window by the numeral III swing open and glow","death":"the clock strikes and the vibration shakes Wren from the face"}]},
    {"id":"belfry-mirrored","name":"The Belfry (mirrored)","dur":6,"variantOf":"belfry","mirrored":true,"moves":[{"t":1,"win":0.64,"input":"left","cue":"a bell's rope snaps and its shadow grows on the right","death":"the bell drops over Wren and rings; muffled knocking follows"},{"t":2.5,"win":0.64,"input":"right","cue":"a second bell swings toward the left side, glinting","death":"the bell knocks Wren out of the belfry arches into the clouds"},{"t":4,"win":0.8,"input":"up","cue":"the beam above shakes and the ladder ahead flashes","death":"the floor gives way and Wren rides a falling bell all the way down"}]},
    {"id":"orrery-mirrored","name":"The Orrery (mirrored)","dur":6.5,"variantOf":"orrery","mirrored":true,"moves":[{"t":1,"win":0.72,"input":"right","cue":"a brass planet swings in from the left on its arm","death":"the planet scoops Wren up and carries them round and round in orbit"},{"t":2.7,"win":0.64,"input":"down","cue":"a ringed planet whirls overhead, its rings glinting low","death":"the rings slice the lamp and Wren stumbles off the platform"},{"t":4.4,"win":0.72,"input":"up","cue":"the sun lamp in the centre flares and the stair above shines","death":"the sun lamp blazes and Wren is left a blinking silhouette that topples over"}]},
    {"id":"spring-corridor-mirrored","name":"The Spring Corridor (mirrored)","dur":7,"variantOf":"spring-corridor","mirrored":true,"moves":[{"t":1,"win":0.56,"input":"down","cue":"a coiled spring in the wall twitches at head height","death":"the spring boxes Wren's ears and Wren wobbles into the next one"},{"t":2.3,"win":0.56,"input":"left","cue":"the floor plate ahead clicks and the next safe tile glows","death":"a spring under the floor launches Wren into the ceiling"},{"t":3.6,"win":0.56,"input":"down","cue":"two springs aim from both walls, glinting","death":"both springs fire and Wren becomes a squashed accordion"},{"t":4.9,"win":0.72,"input":"left","cue":"the end of the corridor opens and glows","death":"every spring fires at once and Wren bounces back to the start, dazed"}]},
    {"id":"tin-knights-mirrored","name":"The Tin Knights (mirrored)","dur":6,"variantOf":"tin-knights","mirrored":true,"moves":[{"t":1,"win":0.64,"input":"sword","cue":"the first suit of armour lifts its axe, the visor glowing","death":"the axe comes down and Wren folds up inside a helmet that clangs to the floor"},{"t":2.6,"win":0.64,"input":"sword","cue":"the second knight lunges with a spear, its tip flashing","death":"the spear pins Wren to a tapestry, legs kicking"},{"t":4.2,"win":0.8,"input":"right","cue":"a third knight assembles itself and the door on the right glows","death":"the third knight hugs Wren in a crushing tin embrace"}]}
  ]
}
```

## 4. Run structure
- **Order:** play `flow.start`, then shuffle `flow.pool` with the run's seed (mulberry32, from the clock unless `?seed=`), and play each once. When a branch move is answered, play the chosen side scene immediately after, then continue with the pool. Then the finale chain.
- **Mirrors:** when a pool scene with a mirrored variant comes up, play the variant with a 40% chance (on loop 2, always).
- **Lives:** 5. A failure costs a life and replays the same scene from its beginning, or the same variant if it was mirrored. At 0 lives the game is over; with Continue, you resume the same scene with 5 lives and the score reset to zero (3 continues per game).
- **Second loop:** after the finale, the whole run repeats with every window × 0.85, mirrors always on, and a "Loop 2" badge. Score multiplier ×2.
- **Difficulty** (title screen):
    - Squire: windows × 1.25, Cue mode allowed;
    - Knight: as written;
    - Master: windows × 0.8, and inputs outside windows count as wrong.

## 5. Timing and input
- During a move's window, the first input decides it: correct (for a branch, any branch key) or wrong.
- **Early input:** on Squire and Knight, inputs before a window opens are ignored. On Master, any input while no window is open is a failure of the next move.
- **Missed window:** at its end, the failure plays.
- **Feedback:** a correct input freezes the frame for 60 ms, flashes a gold rim on Wren, plays the success "ting", and Wren performs the action (a leap, duck, slash, dash or climb) over the following 0.4 s, blended into the scene timeline. Each correct move scores 100 × (rooms played so far in this run, counting this one) × loop multiplier.
- **Input** is keyboard (arrows or WASD; Space, Enter or J for the sword) and gamepad (d-pad and A). Show the bindings on the title screen and in the pause menu.

## 6. Animation system
- **Timelines:** each scene's set file defines actors (Wren, hazards, props) as drawing functions with animated properties (x, y, angle, scale, alpha and frame). Properties are keyframed: `[time, value, easing]` lists, tweened with easing functions (linear, easeIn/Out/InOut quad and cubic, back, bounce, elastic). The timeline is sampled at the scene clock. Write one helper that evaluates a keyframe track at time t, and use it everywhere.
- **The success path:** the scene timeline is the success path. At each move's `t` the cue animates, and after a correct input the timeline continues into Wren's action.
- **Failures** (`failures.js`): for each move, a failure timeline 1.5–2.5 s long that starts from the scene's state at the moment of failure and plays exactly what `death` describes. Every failure is distinct; reuse helpers, not whole animations. End each failure on a held frame with a soft "lamp out" vignette.
- **Mirroring:** a mirrored variant uses the same set file drawn inside `ctx.scale(−1, 1)` about the vertical centre line. Text (room names) is drawn outside that transform, so it does not mirror.
- **Cue clarity:** each cue is a visual event at `t`: a glint (a 4-point star flash on the hazard, 0.25 s), a glow (an outline brightening from 0 to 100% over 0.3 s), a shadow growing, or a door or ledge lighting up. Cues must be noticeable to a watching player but must never be an arrow or a button symbol.
- **Camera:** each set can pan, zoom (up to 1.3×) and shake on timeline tracks, so the scenes feel staged, not static.

## 7. Wren
- A small, lively figure with outlines 3 px wide: a long brown coat #6b4a2f, a red scarf #c8423a that trails behind, a tall hat with a feather, a short sword at the belt, and a pole lamp held in the other hand that lights a soft circle of #ffd27a at 25% around Wren.
- **Poses**, each drawn from joint angles, so poses can be tweened into each other: idle, run (6 frames), leap (crouch, launch, tuck, land with squash and stretch), duck, slash (wind-up, swing with a smear arc, recover), climb, stumble, dizzy, and fall.
- **Failure poses** fit each mishap: flattened, sooty, inky, pinned, dangling, squashed into a helmet, and so on.

## 8. Rooms: art direction
A storybook keep at night: deep blues and brass, warm lamp light, bold outlines and exaggerated motion. Backgrounds are layered for parallax: far (tower silhouettes, stars), mid (room architecture) and near (foreground beams and gears that pass in front during camera pans).
- **Palette:** night #1b2340, stone #3a3f5c, brass #d8a644, copper #b5653a, lamp #ffd27a, danger glow #ff5a3c, magic and ink #2a1a3a.
- **Distinct looks per room:**
    - the drawbridge over a moat of turning cogs;
    - pendulum blades in a tall hall;
    - pipes and a red-hot grate in the boiler gallery;
    - interlocking gears from above in the gear pit;
    - the clock face outside under the moon;
    - suits of armour in a banner hall;
    - an ink cistern with a black glossy surface;
    - a marionette stage with velvet curtains;
    - a belfry with swinging bronze bells;
    - a mirror gallery with frames that reflect Wren (draw the reflections as offset, tinted copies);
    - a bellows lift in a shaft;
    - a spring corridor of coils in the walls;
    - an orrery of brass planets;
    - a furnace bridge over molten brass;
    - an oil cellar and a chain room;
    - the Wyrm's treasure hall heaped with clocks and coins.
- **The Brass Wyrm** is huge: a segmented brass body (each segment a plate with rivets), glowing furnace eyes, steam venting from its joints in puffs, gears turning visibly in its neck, and a chest plate that opens on the mainspring.

## 9. Screens, HUD and flow
States: `TITLE → (CUE/DIFFICULTY options) → TRANSITION → SCENE → (SUCCESS → TRANSITION | FAILURE → TRANSITION(same scene) | GAME_OVER) → … → VICTORY → INITIALS → TITLE`, with `PAUSE` in any scene.
- **Title:** the keep against the moon, the logo in brass letters, Start, Difficulty, Cue mode, Controls, High scores, and an attract loop that plays the drawbridge with a ghost Wren succeeding.
- **Transitions:** 1 s. Either an iris wipe from black or a curtain of falling gears (alternating), showing the room name in brass on a dark ribbon and "Room 5 of 18" (1 start room, 13 pool rooms, 1 side room, 3 finale scenes) beneath.
- **HUD:** a thin top bar with the score and lives (small lamps) that fades out 0.5 s into each scene and returns on success or failure, so the animation has the screen.
- **Pause** (P or Esc): freezes the scene clock; shows resume, Cue mode toggle, volume and quit.
- **Victory:** Tolliver freed from his cage, the Wyrm winding down with a falling whir and collapsing into parts, the tower clock striking twelve, dawn rising through the windows, and a short credits roll with the score tally: moves hit, rooms without a loss, lives left × 2,000.
- **High scores:** the top ten in localStorage (`clockwork-keep-scores`) with initials, difficulty and a lamp icon for Cue mode runs.

## 10. Cue mode and the practice room
- **Cue mode** (title option, or C in pause): while a window is open, a pale ring pulses on the cue spot and a faint icon of the expected input appears near Wren. Cue mode scores are halved.
- **Practice:** a menu of every room you have reached in any game (saved in localStorage) lets you replay any room on its own with unlimited lives. It shows the room's moves after each attempt as a timeline strip: hits in gold, misses in red, with how early or late you were in milliseconds.
- **Death reel:** a gallery of every failure animation you have seen, unlocked as you see them. It is a collection reward and makes the failures worth seeing.

## 11. Sound
Everything is synthesised with the Web Audio API and scheduled against the scene clock, so sounds land on the animation. M toggles mute and the setting persists.
- **Beds:** a ticking clock under every scene, at 2 ticks a second, with room-specific layers:
    - hissing steam for the boiler and the Wyrm;
    - wind for the clock face;
    - dripping ink;
    - the bells' hum.
- **Events:**
    - gear clanks (short metallic noise bursts with resonant band-pass);
    - bell clangs (inharmonic sine partials with a long decay);
    - sword swish (a noise sweep) and success ting (a high sine with a quick decay);
    - Wren's leap "hup" (a short formant-like square blip).
- **Failure stings,** one per type, chosen to fit the failure text:
    - falling whistle (a sine sliding down) and splash (noise burst plus low thud);
    - bonk (a short low sine with a pitch drop) and crash (noise cascade);
    - boing (a sine wobble), sizzle (high noise) and a sad "wah-wah" trombone (a sawtooth sliding down a semitone twice).
- **The Wyrm:** a roar (low noise plus two detuned sawtooths sweeping down) and a grinding mechanical heartbeat under the finale.
- **Music:** an original jaunty title tune in 6/8 (plucked string pattern and a flute-like sine melody), a tense pulse for the finale, and a triumphant reprise for the victory.

## 12. Configuration and debug
`src/config.js` holds every timing and number: transition length, mirror chance, window multipliers per difficulty, the loop-2 factor, scores, lives, continues, freeze lengths, and palettes. The scene data lives in `src/scenes.js`. Nothing else hard-codes these values.

Append `?debug` to show:
- the scene clock, the window bars on a strip at the bottom (each move's window as a coloured block, with the current time as a line), and input events as ticks;
- the frame rate.

`?scene=belfry` plays one scene in a loop.

## 13. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **The engine:** the scene clock, keyframe tracks with easing, input windows judged against the data, the success and failure branches with placeholder drawings, lives, scene restart, and the run flow with shuffling. *Playable: the whole game as boxes and labels.*
2. **First rooms for real:** Wren's figure and poses, then the drawbridge, pendulum hall and boiler gallery sets with every failure animation. *Playable: three finished rooms.*
3. **The finale:** the Brass Wyrm and its three scenes with failures, and the victory sequence. *Playable: start-to-finish with the first rooms.*
4. **Presentation:** title, transitions, HUD, pause, game over and continue, high scores, Cue mode, and every sound bed and sting. *Playable: a complete short game.*
5. **All rooms:** the remaining pool rooms and both side rooms with their branch, and the mirrored variants with flipped drawing.
6. **Polish:** difficulties, loop 2, practice room and timing strip, death reel, camera moves, debug overlay and `?scene=`.

## 14. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors; every scene plays as a continuous animation.
2. No arrow or button symbol is shown during play outside Cue mode.
3. Pressing the right input inside a window continues the scene; a wrong input or no input plays that move's own failure.
4. Every failure in the data is a different animation that matches its text.
5. A failed scene restarts from its beginning, costing a life.
6. Two games have a different pool order.
7. Answering the gear pit's last move with left leads to the oil cellar and with right to the chain room, then the run continues.
8. A mirrored room is drawn flipped, wants the opposite left and right inputs, and has tighter windows.
9. Cue mode shows the ring and the input icon, and halves the score.
10. The Wyrm finale plays its three scenes, and winning shows the rescue and the tally.
11. Loop 2 starts after the victory with mirrors always on and tighter windows.
12. The practice room replays a room and shows the timing strip.
13. High scores survive a reload. M mutes, P pauses, and switching tabs pauses.
