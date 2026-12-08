Build **Lumen Isle**, an original first-person puzzle adventure inspired by Myst, as a multi-file web game. Use three.js, which is provisioned in the project as `lib/three.min.js` (r128, a classic script that defines the global `THREE`); load it with a script tag, use only the core library, and load nothing from the network. This is a full design document: build what it specifies, use its numbers, and work through the build order so that the game is playable at the end of every stage. If you run short of budget, finish the stage you are on cleanly rather than starting the next.

## 1. Pitch
You wake on the jetty of Lumen Isle, alone in a still, silver sea. The island is full of machines built by Maud, a lens-maker who has vanished. In two great lenses on the library desk, her children Ilse and Orrin are imprisoned, each begging to be freed and each blaming the other. Four charts hidden on the island carry you to four Reaches, small worlds each built around a machine. The fun is the quiet pleasure of understanding: every puzzle is a mechanism you can watch and listen to until it makes sense, and the story is assembled from journals, logbook pages and what the siblings let slip.

## 2. Technical frame
- Files: `index.html`, `style.css`, `lib/three.min.js` (provisioned), and classic `<script>` files in `src/`, loaded in this order:
    1. `config.js` and `nodes.js` (the graph below);
    2. `texts.js` (journals, logbook, sibling lines, endings) and `puzzles.js` (puzzle answers and parameters);
    3. `textures.js` (canvas-generated textures), `materials.js` and `audio.js`;
    4. the world files `world/island.js`, `world/clockwater.js`, `world/glasshouse.js`, `world/bellstone.js` and `world/cinderrail.js`;
    5. the machine files `machines/tideclock.js`, `machines/lighthouse.js`, `machines/organ.js`, `machines/mill.js`, `machines/hearth.js`, and one per Reach puzzle;
    6. `navigation.js`, `cursor.js`, `books.js`, `lenses.js`, `endings.js`, `save.js`, `title.js` and `main.js`.

  No ES modules and no other libraries.
- One WebGLRenderer filling the window (pixel ratio capped at 2), a PerspectiveCamera with a 60° vertical FOV, and ACES tone mapping. Book pages and the title are drawn on a 2D canvas overlay.
- Each area is its own THREE.Scene, built on first visit and kept, so a return is instant. Render on demand: only while something moves (a transition, waves, machines animating), otherwise at 10 fps to idle the GPU.

## 3. The world graph
Load this exactly from `src/nodes.js`.
- `at` is the node position in metres (x, z) and `look` its default facing in degrees clockwise from north (north is −z).
- `to` lists its links. `when` gates a link on a flag. `oneway` marks a chart link to another world.
- `area` is the scene. Each Reach has its own area and its own local coordinates.
- `ending` nodes play an ending.
- `puzzles` are the machines: each one's `at` is the node where it is operated, `sets` is the flag it sets, and `clues` are the nodes where its solution can be observed.
```nodes
{
  "start": "dock",
  "nodes": [
    {"id":"dock","area":"island","at":[0,40],"look":0,"to":["path-fork","jetty"]},
    {"id":"jetty","area":"island","at":[8,46],"look":90,"to":["dock"]},
    {"id":"path-fork","area":"island","at":[0,28],"look":0,"to":["dock","library-door","clock-yard","lighthouse-path","chapel","mill-path"]},
    {"id":"library-door","area":"island","at":[-10,18],"look":300,"to":["path-fork","library-hall"]},
    {"id":"library-hall","area":"island","at":[-14,10],"look":0,"to":["library-door","library-shelves","library-map","library-desk",{"node":"library-fireplace","when":"hearth-open"}]},
    {"id":"library-shelves","area":"island","at":[-19,9],"look":270,"to":["library-hall"]},
    {"id":"library-map","area":"island","at":[-11,5],"look":90,"to":["library-hall"]},
    {"id":"library-desk","area":"island","at":[-15,4],"look":0,"to":["library-hall",{"node":"ending-ilse","when":"ilse-freed"},{"node":"ending-orrin","when":"orrin-freed"}]},
    {"id":"library-fireplace","area":"island","at":[-18,3],"look":315,"to":["library-hall",{"node":"ending-stillwater","when":"stillwater-touched"}]},
    {"id":"clock-yard","area":"island","at":[10,20],"look":45,"to":["path-fork","clock-tower"]},
    {"id":"clock-tower","area":"island","at":[14,12],"look":0,"to":["clock-yard",{"node":"causeway","when":"tide-low"}]},
    {"id":"causeway","area":"island","at":[24,8],"look":75,"to":["clock-tower","islet-vault"]},
    {"id":"islet-vault","area":"island","at":[32,4],"look":90,"to":["causeway",{"node":"cw-arrival","oneway":true}]},
    {"id":"lighthouse-path","area":"island","at":[0,12],"look":0,"to":["path-fork","lighthouse-base"]},
    {"id":"lighthouse-base","area":"island","at":[0,-2],"look":0,"to":["lighthouse-path","lighthouse-top",{"node":"sea-cave","when":"buoy-rung"}]},
    {"id":"lighthouse-top","area":"island","at":[0,-4],"look":135,"to":["lighthouse-base",{"node":"ending-home","when":"beam-home"}]},
    {"id":"sea-cave","area":"island","at":[-6,-10],"look":200,"to":["lighthouse-base",{"node":"gh-arrival","oneway":true}]},
    {"id":"chapel","area":"island","at":[-24,26],"look":270,"to":["path-fork",{"node":"chapel-crypt","when":"organ-played"}]},
    {"id":"chapel-crypt","area":"island","at":[-28,22],"look":180,"to":["chapel",{"node":"bs-arrival","oneway":true}]},
    {"id":"mill-path","area":"island","at":[14,32],"look":90,"to":["path-fork","mill"]},
    {"id":"mill","area":"island","at":[22,36],"look":90,"to":["mill-path",{"node":"mill-loft","when":"mill-turning"}]},
    {"id":"mill-loft","area":"island","at":[22,37],"look":0,"to":["mill",{"node":"cr-arrival","oneway":true}]},
    {"id":"cw-arrival","area":"clockwater","at":[100,0],"look":0,"to":["cw-boardwalk"]},
    {"id":"cw-boardwalk","area":"clockwater","at":[100,-10],"look":0,"to":["cw-arrival","cw-houses","cw-gates"]},
    {"id":"cw-houses","area":"clockwater","at":[92,-12],"look":270,"to":["cw-boardwalk"]},
    {"id":"cw-gates","area":"clockwater","at":[106,-18],"look":0,"to":["cw-boardwalk",{"node":"cw-wheel","when":"cw-first"}]},
    {"id":"cw-wheel","area":"clockwater","at":[106,-28],"look":0,"to":["cw-gates",{"node":"cw-chamber","when":"cw-second"}]},
    {"id":"cw-chamber","area":"clockwater","at":[106,-36],"look":0,"to":["cw-wheel",{"node":"library-desk","oneway":true}]},
    {"id":"gh-arrival","area":"glasshouse","at":[200,0],"look":0,"to":["gh-atrium"]},
    {"id":"gh-atrium","area":"glasshouse","at":[200,-10],"look":0,"to":["gh-arrival","gh-seedbook","gh-prisms"]},
    {"id":"gh-seedbook","area":"glasshouse","at":[192,-12],"look":270,"to":["gh-atrium"]},
    {"id":"gh-prisms","area":"glasshouse","at":[206,-18],"look":0,"to":["gh-atrium",{"node":"gh-bloom","when":"gh-first"}]},
    {"id":"gh-bloom","area":"glasshouse","at":[206,-28],"look":0,"to":["gh-prisms",{"node":"gh-chamber","when":"gh-second"}]},
    {"id":"gh-chamber","area":"glasshouse","at":[206,-36],"look":0,"to":["gh-bloom",{"node":"library-desk","oneway":true}]},
    {"id":"bs-arrival","area":"bellstone","at":[300,0],"look":0,"to":["bs-stair"]},
    {"id":"bs-stair","area":"bellstone","at":[300,-10],"look":0,"to":["bs-arrival","bs-windharp","bs-belfry"]},
    {"id":"bs-windharp","area":"bellstone","at":[292,-12],"look":270,"to":["bs-stair"]},
    {"id":"bs-belfry","area":"bellstone","at":[306,-18],"look":0,"to":["bs-stair",{"node":"bs-gong","when":"bs-first"}]},
    {"id":"bs-gong","area":"bellstone","at":[306,-28],"look":0,"to":["bs-belfry",{"node":"bs-chamber","when":"bs-second"}]},
    {"id":"bs-chamber","area":"bellstone","at":[306,-36],"look":0,"to":["bs-gong",{"node":"library-desk","oneway":true}]},
    {"id":"cr-arrival","area":"cinder-rail","at":[400,0],"look":0,"to":["cr-platform"]},
    {"id":"cr-platform","area":"cinder-rail","at":[400,-10],"look":0,"to":["cr-arrival","cr-signalbox","cr-cart"]},
    {"id":"cr-signalbox","area":"cinder-rail","at":[392,-12],"look":270,"to":["cr-platform"]},
    {"id":"cr-cart","area":"cinder-rail","at":[406,-18],"look":0,"to":["cr-platform",{"node":"cr-furnace","when":"cr-first"}]},
    {"id":"cr-furnace","area":"cinder-rail","at":[406,-28],"look":0,"to":["cr-cart",{"node":"cr-chamber","when":"cr-second"}]},
    {"id":"cr-chamber","area":"cinder-rail","at":[406,-36],"look":0,"to":["cr-furnace",{"node":"library-desk","oneway":true}]},
    {"id":"ending-ilse","area":"ending","at":[-15,2],"look":0,"to":[],"ending":true},
    {"id":"ending-orrin","area":"ending","at":[-15,2],"look":0,"to":[],"ending":true},
    {"id":"ending-home","area":"ending","at":[0,-4],"look":270,"to":[],"ending":true},
    {"id":"ending-stillwater","area":"ending","at":[500,0],"look":0,"to":[],"ending":true}
  ],
  "puzzles": [
    {"id":"tide-clock","at":"clock-tower","sets":"tide-low","clues":["library-shelves"]},
    {"id":"beam-bearing","at":"lighthouse-top","sets":"buoy-rung","clues":["library-map"]},
    {"id":"chapel-organ","at":"chapel","sets":"organ-played","clues":["jetty"]},
    {"id":"mill-sluices","at":"mill","sets":"mill-turning","clues":["mill"]},
    {"id":"hearth-marks","at":"library-hall","sets":"hearth-open","clues":["library-shelves","clock-tower"]},
    {"id":"cw-1","at":"cw-gates","sets":"cw-first","clues":["cw-houses"]},
    {"id":"cw-2","at":"cw-wheel","sets":"cw-second","clues":["cw-boardwalk","cw-wheel"]},
    {"id":"gh-1","at":"gh-prisms","sets":"gh-first","clues":["gh-seedbook"]},
    {"id":"gh-2","at":"gh-bloom","sets":"gh-second","clues":["gh-atrium","gh-bloom"]},
    {"id":"bs-1","at":"bs-belfry","sets":"bs-first","clues":["bs-windharp"]},
    {"id":"bs-2","at":"bs-gong","sets":"bs-second","clues":["bs-stair","bs-gong"]},
    {"id":"cr-1","at":"cr-cart","sets":"cr-first","clues":["cr-signalbox"]},
    {"id":"cr-2","at":"cr-furnace","sets":"cr-second","clues":["cr-platform","cr-furnace"]},
    {"id":"ilse-lens","at":"library-desk","sets":"ilse-freed","clues":["cw-chamber","gh-chamber","bs-chamber","cr-chamber"]},
    {"id":"orrin-lens","at":"library-desk","sets":"orrin-freed","clues":["cw-chamber","gh-chamber","bs-chamber","cr-chamber"]},
    {"id":"home-beam","at":"lighthouse-top","sets":"beam-home","clues":["cw-chamber","gh-chamber","bs-chamber","cr-chamber"]},
    {"id":"stillwater-chart","at":"library-fireplace","sets":"stillwater-touched","clues":["library-fireplace"]}
  ]
}
```

## 4. Navigation and the cursor
- **The camera** stands at the node at 1.7 m (or at the height the world file sets for that node: the lighthouse top is 14 m, the chamber nodes are close-ups), facing `look`.
- **Turning:** the outer 12% of the screen at either side turns the view by 90°, with a 0.4 s eased rotation. Clicking the top or bottom 10% tilts the view 30° up or down at nodes the world file marks as having something above or below.
- **Links:** a link is shown where its target's position projects into the current view: a 160 px wide zone around the projected point, clamped to the screen. The cursor over it becomes a forward hand. Clicking moves to the target over 0.6 s (position eased in-out cubic, quaternion slerp to the target's facing, an 8% fade at the midpoint). Footstep sounds match the surface (wood, gravel, stone, metal, water-splash).
- **Charts** (oneway links): the chart's moving view (a render of the destination from its arrival node into a texture) fills a framed panel on screen. Clicking it zooms into the panel, which dissolves into the new scene, with the link sound. Return charts in each Reach chamber link back to the library desk the same way.
- **Machines:** parts are meshes tagged with `userData.action`. Hover shows a grab hand, a click performs the action (turn, push, pull, ring, slide) with its animation and sound, and dragging works for wheels and rings that turn.
- **Cursor states** are the only interface: arrow, forward, turn left, turn right, tilt, grab, and carrying a page or shard (a small coloured glint beside the arrow). There is **no** HUD, inventory screen, map, hint system, timer or score.
- **Keyboard** (optional comfort): left and right arrows turn; Esc opens a small menu (Save, Load, Settings, Quit to title).

## 5. Art direction
Quiet, painterly and still: low warm light, soft fog and a limited palette per place. Every view is a composed picture.
- **Rendering:** MeshStandardMaterial with flat shading; one warm directional sun with soft shadows (PCF, 2048 map) and a hemisphere light; exponential fog matched to the sky; and a sky dome with a vertical gradient and a few painted clouds on a canvas texture.
- **Textures** are generated on canvases at start (seeded noise): stone, weathered wood planks, brass with patina, paper, grass, sand, water normal-ish shading by vertex colour. There are no image files.
- **Lumen Isle:**
    - silver-grey sea #8c9aa3 under a pale gold sky #f2dfb6 → #9fb3c8;
    - granite outcrops, sea pinks in the grass, gravel paths;
    - the library in warm stone with tall windows, and the lighthouse white with a brass gallery;
    - the clock tower in timber and brass, and the mill with a water wheel by a stream;
    - the chapel of grey stone with a round window.
- **Reaches:**
    - Clockwater: a grey-green lagoon at dusk, stilt houses with lanterns, wooden boardwalks and a great wheel turning slowly once the gates are open.
    - Glasshouse: a vast iron-and-glass conservatory in morning light, overgrown, with hanging vines, prisms on posts throwing coloured light, and a locked seed vault.
    - Bellstone: a stone tower on a cliff above clouds, wind-torn, with bells of different sizes in a belfry and a gong on a bridge.
    - Cinder Rail: an abandoned mine lit by embers, with rails, a cart, a signal box, and a furnace whose glow grows as it comes alive.
- **The lenses:** two large discs on the library desk, one amber and one green, refracting the room. A sibling's face appears within as a shaded portrait on a canvas texture that flickers and sharpens with each shard given.
- **Water:** animated sea and lagoon planes with gentle vertex waves and moving highlights. A tide change animates the water level over 4 s.

## 6. The island machines
Each machine works whether or not the player knows the answer, and shows its state clearly. The answers are in `src/puzzles.js`.
1. **Tide clock** (`tide-clock`, at the clock tower): an hour wheel (1-hour steps) and a minute wheel (5-minute steps) turn the hands on a large face, and a lever applies the time.
    - **Mechanism:** the sea level follows the set time on a smooth curve, lowest at 4:40 and highest at 10:40, so each pull visibly raises or lowers the water.
    - **Solution:** only 4:40 drains the causeway completely (`tide-low`).
    - **Clue:** Ilse's journal, page 3: "…we landed at low water, twenty minutes before five, and crossed to the islet dry-shod."
    - **Face symbols:** around the face, four brass symbols sit at 12, 3, 6 and 9 (a wave, a key, a bell and a flame). These are the clue for the hearth.
2. **Lighthouse lamp** (`beam-bearing`, at the lighthouse top): a bearing ring marked every 15°, turned by dragging or by clicking its arrows, and a shutter lever.
    - **Mechanism:** pulling the lever opens the shutter, so a visible volumetric beam (a long transparent cone with additive blending) shines across the sea at the set bearing.
    - **Solution:** at **135°** it strikes the bell buoy, which rings, lifts on its chain and opens the sea-cave door at the lighthouse base (`buoy-rung`).
    - **Clue:** the island plan in the library (`library-map`) shows a compass rose at the lighthouse and the buoy on a dotted line marked "135".
3. **Chapel organ** (`chapel-organ`): five keys sound five pipes: C4, D4, E4, G4, A4.
    - **Clue:** the five wind chimes on the jetty hang in a row from land to sea. Clicking each plays one of the same five pitches, in the order E, G, D, A, C.
    - **Solution:** playing that order on the organ opens the crypt stair (`organ-played`). Each wrong note plays and the sequence restarts quietly.
4. **Mill sluices** (`mill-sluices`): four levers, I to IV, each opening a sluice that adds 2, 3, 4 or 5 marks of flow to a gauge.
    - **Mechanism:** the needle shows the total. At exactly 9 the wheel turns and lifts the loft trapdoor (`mill-turning`). Above 9 the brake clamps, and the needle sits in a red zone with a groan of strained wood.
    - **Clue:** the gauge itself, observed while trying levers one at a time.
5. **Hearth** (`hearth-marks`, in the library hall): four dials on the fireplace, each turning through the four symbols.
    - **Solution:** setting them to wave, key, bell, flame (the clock face's order, clockwise from twelve) opens a niche behind the fire-back.
    - **Clue:** Orrin's journal, page 5: "Mother's hearth keeps the same hours as her clock."
    - **Inside the niche:** the Stillwater chart (the trap ending, §8).

## 7. The Reaches
Each Reach is solvable in any order and needs nothing from another. Each ends in a chamber with three things:
- a page of Maud's logbook, read like a journal;
- a stand with two lens shards, amber and green: taking one crumbles the other to sand, so each Reach is a choice;
- the return chart to the library desk.

The player can carry one shard at a time. Carrying a shard into the library and clicking its lens puts it in, and the sibling's image sharpens and speaks.
- **Clockwater** (lagoon village):
    - `cw-1` **gates:** three sluice wheels (north, east, south, each open or shut) send water along visible channels. Only north open, east open, south shut fills the wheel race. Clue: the note pinned in the stilt houses (`cw-houses`): "We drowned the east field to save the mill: north open, east open, south shut."
    - `cw-2` **water clock:** three numbered drums (0–9). The three stilt houses on the boardwalk have numbers painted on their doors, read in walking order: 3, 7, 1. Setting 3-7-1 opens the chamber.
    - **Log page:** "Home lies where the sun goes down."
- **Glasshouse** (conservatory):
    - `gh-1` **prisms:** three mirrors on posts, each turning in 45° steps, route a sunbeam from the roof lens. The beam is drawn as visible line segments that reflect live as mirrors turn, so the puzzle is solved by watching. When it reaches the crystal on the vault door, the door opens. Clue: the botanist's seed book (`gh-seedbook`) has a sketch of the three posts with arrows. It is a helpful clue, but the beam alone also suffices.
    - `gh-2` **dawn-flower:** in the vault, three coloured glass filters (red, blue and yellow) slide into the beam, which mixes their colours on a white flower. Under violet (red + blue) it opens and reveals the chamber stair. Clue: the atrium mural (`gh-atrium`) shows the flower open under a violet sun.
    - **Log page:** "…at the hour both hands point to the crown."
- **Bellstone** (cliff tower):
    - `bs-1` **bells:** six bells of different sizes and pitches (the pentatonic scale over two octaves) are rung by clicking their ropes. The wind harp at the stair (`bs-windharp`) plays a four-note phrase every 20 s when the wind gusts; playing that phrase on the bells lowers the bridge.
    - `bs-2` **gong:** a balance beam has three hooks at distances 1, 2 and 3 and three stone weights (1, 2 and 3). It must balance a counterweight marked 10, and the gong behind it strikes when it balances. A carving on the stair (`bs-stair`) shows, in pictures only, the heaviest stone on the farthest hook, the lightest on the nearest and the middle one on the floor. The solution is therefore 3 at 3 and 1 at 1 (9 + 1 = 10). The beam tilts visibly with each hang, so it can also be found by experiment.
    - **Log page:** "Light the lamp so my children's prisons are seen from home, and I will come."
- **Cinder Rail** (mine):
    - `cr-1` **cart:** the cart has three levers (L or R), one per junction, set before departure. Riding takes you through the dark, past three junction sounds: a bell, a whistle and a drum. A wrong route loops you back to the platform after a short ride, so there is never a failure state. The signal box (`cr-signalbox`) has the line map: "At the bell go left, at the whistle go right, at the drum go left." The junctions come in the order whistle, drum, bell, so the levers read R, L, L. The player must apply the rule to the order heard.
    - `cr-2` **furnace:** three valves with gauges (0–9) must match the pressures chalked on the depot board. The furnace roars to life and opens the chamber's door.
    - **Log page:** "Ilse and Orrin quarrelled over the lenses until each sealed the other in. Do not trust either alone."

## 8. Endings
- **Ilse freed** (`ilse-freed`): after four amber shards (one from each Reach), Ilse steps out of the lens, thanks you, then turns the lens on you. The final view is from inside the amber glass.
- **Orrin freed** (`orrin-freed`): the same with four green shards, inside the green glass.
- **Home** (`beam-home`), the true ending: having read all four log pages, set the tide clock to 12:00 and the lamp to 270° (west), then pull the shutter. The beam reaches across the sea at dusk, a small boat appears on the horizon, and Maud walks up the jetty, looks at the two lenses and says a few final lines. The siblings stay in their lenses for her to judge.
- **Stillwater** (`stillwater-touched`): the chart from the hearth niche carries you to Stillwater, an empty grey Reach with no return chart and only the sound of water. Ilse's and Orrin's voices tell you the hearth was the trap they built for their mother.

If the player has fewer than four shards of a colour, the lens says so through the sibling ("I need more of the light…"). Mixed colours never free anyone. Each ending is played from fixed cameras with quiet serif text, then credits and "Begin again". Endings seen are recorded on the title screen as four small lens icons.

## 9. Journals, logbook and the siblings
- **Books:**
    - Ilse's journal (7 pages) and Orrin's journal (7 pages) on the library shelves;
    - the botanist's seed book in the Glasshouse;
    - the note in Clockwater;
    - the four log pages in the chambers.

  Write them all in `src/texts.js`, in prose: family history, the building of the machines, the quarrel, and the facts the puzzles need, woven into the story.
- **Page view:** opening a book draws it on the overlay canvas: aged paper with a slight vignette, a hand-written style (an italic serif font family list), page numbers, and corners that turn with a short page-turn animation and a paper sound. A click outside closes it.
- **The siblings:** clicking a lens shows the face and a line. Each sibling has 10 lines, chosen by state:
    - first meeting;
    - each Reach visited;
    - carrying their colour, and carrying the other colour;
    - after reading Maud's last page (they grow anxious);
    - near the end.

  They accuse each other and contradict details in the journals.

## 10. Sound
Everything is synthesised with the Web Audio API through a master gain and a convolver reverb with an impulse response generated per area: open air, stone hall, glasshouse, belfry, mine. M toggles mute and the setting persists.
- **Ambience:**
    - sea wash (filtered noise with slow swells), with wind per area;
    - gulls on the island (sine chirps); creaks in Clockwater; drips and resonance in the Glasshouse; gusts and a howl at Bellstone; distant rumbles and ember crackle in Cinder Rail.
- **Machines:** clock ticks and gear trains; the lighthouse ring ratchet and shutter clunk; chimes and bells as inharmonic partials with long decays; organ pipes (sines with breath noise); water rushing; the wheel creaking; cart wheels on rails with the junction sounds; the furnace roar.
- **Interface:** footsteps per surface; the link sound (a deep swell and shimmer); a page turn; the shard crumbling (granular noise).
- **Music:** a sparse original ambient score of slow pads and soft bells, different per area and silent at times, so the world's own sounds lead.

## 11. Saving and settings
- **Autosave** on every node change to localStorage (`lumen-isle-save`): node, facing, flags, machine states (clock time, lamp bearing, lever and gate positions, drum numbers), carried shard, shards placed per lens, pages read and endings seen.
- **Esc menu:** Save to one of three slots, Load, Settings (volume, transition speed, mouse sensitivity for dragging, high or low quality, where low disables shadows and fog density changes) and Quit to title.
- **Title:** a slow camera fly-over of the island at dusk with "Lumen Isle" in a quiet serif, New, Continue, Load, and the endings seen.

## 12. Configuration and debug
`src/config.js` holds every number: camera height, FOV, transition times, turn angle, link zone width, fog and light settings, tide curve, quality presets. `src/puzzles.js` holds every answer and machine parameter, and `src/texts.js` every text. Nothing else hard-codes them.

Append `?debug` to show:
- the node id, flags and machine states in a small overlay;
- link zones outlined;
- G jumping to any node by id from a prompt drawn on the overlay (not `window.prompt`);
- F setting all flags.

## 13. Build order
Work in this order. At the end of each stage the game must load and be playable, so test each stage before starting the next.
1. **Navigation:** three.js from `lib/three.min.js`, the island scene with placeholder geometry at every node, the node graph with links, turning, eased transitions and the cursor states. *Playable: walk the island graph.*
2. **The island for real:** island geometry, sea, sky and light, the library, clock tower, lighthouse, chapel and mill, journals with page turning, and the tide clock and lighthouse machines with their gates. *Playable: two island puzzles.*
3. **First Reach:** chart transitions, Clockwater with its two machines, the chamber with the shard choice, the log page and the return chart, and the lenses with sibling lines. *Playable: one complete loop.*
4. **All Reaches:** Glasshouse, Bellstone and Cinder Rail with their machines, the organ and mill, all texts.
5. **Endings:** the four endings, the hearth, Stillwater, the title screen and saving.
6. **Polish:** per-area sound, reverb and music, the quality settings, the debug overlay and render-on-demand.

## 14. Acceptance tests
The game is done when every one of these is true:
1. It loads with no console errors, three.js comes only from `lib/three.min.js`, and nothing is requested from the network.
2. The player can stand only at the given nodes; there is no free movement, and every link in the data works where its target is in view.
3. Setting the tide clock to 4:40 drains the causeway, and other times only move the water partway.
4. The lighthouse beam at 135° rings the buoy and opens the sea cave; no other bearing does.
5. The organ opens the crypt only with the chimes' order, which can be heard on the jetty.
6. The mill turns only at exactly 9 marks.
7. Each Reach can be entered and completed first, in any order.
8. In each chamber, taking one shard crumbles the other.
9. Four shards of one colour free that sibling; mixed shards free no one.
10. With all four log pages read, the clock at 12:00 and the lamp at 270° plays the Home ending.
11. The hearth opens with the clock face's symbols and leads to the Stillwater ending.
12. There is no HUD, inventory, timer or death anywhere.
13. Reloading continues from the same node with every machine as it was. M mutes.
