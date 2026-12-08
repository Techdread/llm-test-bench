Build **Lumen Isle**, an original first-person puzzle adventure inspired by Myst, as a multi-file web game (index.html, style.css, src/*.js with classic script tags). Use three.js, which is provisioned in the project as `lib/three.min.js` (r128, a classic script that defines the global `THREE`). Load it with a script tag before your own scripts, use the core library only, and load nothing from the network. This is a brief: every numbered requirement must work and be visible on screen, not just described in a comment. Keep to this scope: the island, one linked world (the Clockwater Reach), and three endings.

**The game.** You wake on the jetty of a small island in a still, silver sea. A lighthouse stands on the north point, with a library below it. On the library desk sit two great lenses, and in each a face flickers: Ilse in amber light and Orrin in green, a brother and sister who each beg you to free them and blame the other for their prison. Their mother Maud, who built the island's machines, is nowhere to be found. There is no inventory, no health and no timer, and you cannot die: only look, listen and work out how things work.

**Requirements**
1. **Nodes, not walking.** The player stands only at the viewpoints in this graph:
    - `at` is the position in metres on the ground plane (x, z) and `look` is the facing in degrees clockwise from north (north is −z);
    - `to` lists the nodes reachable from here; a link with `when` opens only once that flag is set, and a `oneway` link is a chart that carries you to another world;
    - `puzzles` are the machines: each sets its flag, and its `clues` are the nodes where its solution can be observed.

    Load this from `src/nodes.js`; do not change it. Build the world around it.
```nodes
{
  "start": "dock",
  "nodes": [
    {"id":"dock","area":"island","at":[0,40],"look":0,"to":["path-fork","jetty"]},
    {"id":"jetty","area":"island","at":[8,46],"look":90,"to":["dock"]},
    {"id":"path-fork","area":"island","at":[0,28],"look":0,"to":["dock","library-door","clock-yard","lighthouse-path"]},
    {"id":"library-door","area":"island","at":[-10,18],"look":300,"to":["path-fork","library-hall"]},
    {"id":"library-hall","area":"island","at":[-14,10],"look":0,"to":["library-door","library-shelves","library-desk"]},
    {"id":"library-shelves","area":"island","at":[-19,9],"look":270,"to":["library-hall"]},
    {"id":"library-desk","area":"island","at":[-15,4],"look":0,"to":["library-hall",{"node":"ending-ilse","when":"ilse-freed"},{"node":"ending-orrin","when":"orrin-freed"}]},
    {"id":"clock-yard","area":"island","at":[10,20],"look":45,"to":["path-fork","clock-tower"]},
    {"id":"clock-tower","area":"island","at":[14,12],"look":0,"to":["clock-yard",{"node":"causeway","when":"tide-low"}]},
    {"id":"causeway","area":"island","at":[24,8],"look":75,"to":["clock-tower","islet-vault"]},
    {"id":"islet-vault","area":"island","at":[32,4],"look":90,"to":["causeway",{"node":"cw-arrival","oneway":true}]},
    {"id":"lighthouse-path","area":"island","at":[0,12],"look":0,"to":["path-fork","lighthouse-base"]},
    {"id":"lighthouse-base","area":"island","at":[0,-2],"look":0,"to":["lighthouse-path","lighthouse-top"]},
    {"id":"lighthouse-top","area":"island","at":[0,-4],"look":135,"to":["lighthouse-base",{"node":"ending-home","when":"beam-home"}]},
    {"id":"cw-arrival","area":"clockwater","at":[100,0],"look":0,"to":["cw-boardwalk"]},
    {"id":"cw-boardwalk","area":"clockwater","at":[100,-10],"look":0,"to":["cw-arrival","cw-houses","cw-gates"]},
    {"id":"cw-houses","area":"clockwater","at":[92,-12],"look":270,"to":["cw-boardwalk"]},
    {"id":"cw-gates","area":"clockwater","at":[106,-18],"look":0,"to":["cw-boardwalk",{"node":"cw-wheel","when":"cw-first"}]},
    {"id":"cw-wheel","area":"clockwater","at":[106,-28],"look":0,"to":["cw-gates",{"node":"cw-chamber","when":"cw-second"}]},
    {"id":"cw-chamber","area":"clockwater","at":[106,-36],"look":0,"to":["cw-wheel",{"node":"library-desk","oneway":true}]},
    {"id":"ending-ilse","area":"ending","at":[-15,2],"look":0,"to":[],"ending":true},
    {"id":"ending-orrin","area":"ending","at":[-15,2],"look":0,"to":[],"ending":true},
    {"id":"ending-home","area":"ending","at":[0,-4],"look":270,"to":[],"ending":true}
  ],
  "puzzles": [
    {"id":"tide-clock","at":"clock-tower","sets":"tide-low","clues":["library-shelves"]},
    {"id":"cw-1","at":"cw-gates","sets":"cw-first","clues":["cw-houses"]},
    {"id":"cw-2","at":"cw-wheel","sets":"cw-second","clues":["cw-boardwalk","cw-wheel"]},
    {"id":"ilse-lens","at":"library-desk","sets":"ilse-freed","clues":["cw-chamber"]},
    {"id":"orrin-lens","at":"library-desk","sets":"orrin-freed","clues":["cw-chamber"]},
    {"id":"home-beam","at":"lighthouse-top","sets":"beam-home","clues":["cw-chamber"]}
  ]
}
```
2. **Camera and moving.** At a node the camera stands at eye height (1.7 m) facing `look`. The left and right screen edges turn the view 90°; the cursor shows a turning hand there. A link is clickable where its target node's position falls on screen within the current view: project it, and make a zone about 160 px wide around it, with the cursor changing to a forward hand. Clicking it moves the camera to that node over 0.6 s (position eased, facing slerped) with a slight fade. Never allow free movement, strafing or mouse-look. A oneway chart link plays a special transition instead: the chart's moving image fills the screen, then dissolves into the new place, with a deep link sound.
3. **A world of real geometry.** Build everything with three.js primitives and generated textures (canvas textures drawn in code), not image files:
    - the island as a displaced plane with rock outcrops, paths and grass;
    - a sea plane with gentle animated waves;
    - the jetty with five wind chimes;
    - the library (a stone hall with shelves, the desk and the two lenses glowing amber and green);
    - the clock tower with a large readable face;
    - the causeway that rises from the water;
    - the islet vault;
    - the tapered lighthouse with a turning lamp.

    Use MeshStandardMaterial with flat shading, a low warm sun, a soft sky gradient and exponential fog, so the views feel painted. Each node's view must be composed: something interesting in frame, never a blank wall.
4. **The tide clock (island puzzle).** The clock tower's face has an hour wheel (1-hour steps) and a minute wheel (5-minute steps) below it, and a lever. Setting the hands and pulling the lever sinks or raises the sea by an animated amount. At **4:40** the water drains from the causeway (setting `tide-low`), and the walk to the islet vault opens. The clue is on the library shelves: a page of Ilse's journal reads, among other things, "We landed at low water, twenty minutes before five, and crossed to the islet dry-shod." At any other time the water rises or falls visibly but not enough. The clock always keeps the time you set.
5. **Journals, read page by page.** The library shelves hold two journals, Ilse's and Orrin's, each 5–7 pages of handwritten-style prose about the family, the island and the machines, with the useful facts woven into the story, not listed. Open a journal by clicking it. Turn pages by clicking the page corners. The pages are drawn as aged paper with a script-like font, and a click outside closes the book.
6. **The Clockwater Reach.** The chart in the islet vault carries you to Clockwater: a tidal village of stilt houses on a grey lagoon, with a great water wheel. It has two machines, each solvable by observation:
    - **The gates** (`cw-1`): three sluice wheels, north, east and south, each open or shut, fill channels with water that you can watch flowing. The right setting fills the wheel race. A note pinned in the stilt houses (`cw-houses`) says the villagers "drowned the east field to save the mill: north open, east open, south shut".
    - **The wheel** (`cw-2`): the water clock has three numbered drums. On the boardwalk, the three stilt houses have numbers painted on their doors (3, 7 and 1, read in the order you pass them), and setting the drums to 3-7-1 opens the chamber.

    The chamber holds a page of Maud's logbook, a return chart to the library desk, and two lens shards on a stand, one amber and one green. Taking one makes the other crumble to sand, and the shard you carry shows as a coloured glint on the cursor.
7. **Endings.**
    - **Ilse:** placing an amber shard in Ilse's lens frees her (`ilse-freed`). She thanks you, then locks you in the lens in her place.
    - **Orrin:** placing a green shard in Orrin's lens frees him (`orrin-freed`), with the mirror outcome.
    - **Home:** Maud's log page reads, in her words, that home lies "where the sun goes down, at the hour both hands point to the crown". Setting the tide clock to 12:00 and the lighthouse lamp to west (270°, by clicking its bearing ring in 15° steps) and pulling the shutter lever sends a beam across the sea that calls Maud home (`beam-home`). She returns, and the siblings are left in their lenses for her to judge. This is the true ending.

    Each ending is a short sequence played from fixed cameras with text in a quiet serif font, then credits and "Begin again".
8. **The siblings speak.** Clicking either lens shows the sibling's face in the glass (a simple shaded mesh or a canvas portrait mapped onto it), flickering, with a line of text: 4 lines each, accusing the other, asking for their colour of shard, and noticing when you carry one. They become clearer once you have been to Clockwater.
9. **Cursor and nothing else.** There is no HUD, inventory, map or hint text on screen. The cursor is the only interface: arrow, forward hand, turning hand, grab hand (over a machine part) and carrying a shard. The parts of machines are clickable through raycasting against meshes tagged with their action.
10. **Sound.** Synthesise everything with the Web Audio API:
    - sea wash, and wind that differs per place;
    - the five chimes, with distinct pitches;
    - clock ticks and the clock's mechanism;
    - water rushing through the gates and the creak of the wheel;
    - the deep link sound for charts, the shard crumbling, and footsteps on each transition (wood on the jetty, gravel, stone);
    - a sparse original ambient score (pads and soft bells) that changes per area.

    M toggles mute.
11. **Saving.** Save the current node, flags, clock setting, lamp bearing, the shard carried and the endings seen to localStorage, and offer Continue on the title screen. The title is a slow fly-over of the island with "Lumen Isle", New, Continue and a note on controls (click to move, edges to turn). Keep the numbers and texts (node data, puzzle answers, journal pages, lines) in `src/nodes.js`, `src/puzzles.js` and `src/texts.js`.

**Done when:** the game loads without console errors and with three.js loaded only from `lib/three.min.js`; the player moves only between the given nodes with eased transitions; edge clicks turn the view; setting the clock to 4:40 drains the causeway and nothing else does; the journals turn page by page; the islet chart carries you to Clockwater; both Clockwater machines can be solved from the clues in the world; the chamber's shards force a choice; each lens ending plays; setting the clock to 12:00 and the lamp to 270° calls Maud home; and progress is saved.
