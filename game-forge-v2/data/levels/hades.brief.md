Build **Undertide**, an original isometric action roguelite inspired by Hades, as a multi-file web game (index.html, style.css, src/*.js with classic script tags, Canvas 2D, no libraries, no image or sound files). This is a brief: every numbered requirement must work and be visible on screen, not just described in a comment. Keep to this scope: ONE region of eight chambers and a boss, two patrons with their boons, and a home between runs that keeps what you earned.

**The game.** Nerys, daughter of the Drowned King, fights upward out of the Undertide, the sunken realm her father rules, toward the surface she has never seen. Each run she climbs through the Wreckfield, chamber by chamber, as the old sea powers lend her boons. When she dies she wakes back in the Drowned Hall, keeping the pearls she gathered.

**Requirements**
1. **Isometric arena, with the maths.** The world is flat, in metres. Draw it with `sx = 480 + (x − y)·0.866·S − camX`, `sy = 270 + (x + y)·0.5·S − camY`, where S = 28 px per metre, on a 960 × 540 canvas scaled to fit the window. WASD moves in screen directions: convert the screen direction to world space with the inverse of that transform before moving. The mouse aims: turn the cursor into a world point with the inverse transform. Sort actors by x + y. Chambers are polygons of floor about 16 × 16 m with pillars and pits as obstacles, plus 1–3 exit doors on the far edges.
2. **Nerys moves and dashes.** Movement is 6.5 m/s, with acceleration so fast it feels instant. **Dash** (Space) covers 4 m in 0.18 s in the move direction (or the aim direction if standing), and she is invulnerable for the whole dash plus 0.05 s. A dash can be used again after 0.35 s. Dashing over a pit is allowed when it ends on floor. A dust-and-bubble trail and afterimages show the dash.
3. **Three attacks with a weapon that feels heavy.** Her Tideblade has these moves:
    - **Attack** (left mouse) is a 3-hit combo: 20, 20 and then 35 damage, in a 100° arc 2.4 m long, 0.32 s per hit, stepping 0.4 m forward.
    - **Special** (right mouse) is a lunging thrust: 45 damage in a 0.8 × 4 m line with a 2 m knockback, 0.6 s.
    - **Dash-strike:** attacking within 0.15 s after a dash does a single sweeping strike for 30 damage.
    - **Cast** (Q) throws a brine crystal that does 50 damage and lodges in the first foe or wall it hits. She holds 2 crystals. A spent crystal must be walked over to pick up, and drops when the foe it lodged in dies.

    Hits freeze the game for 40 ms (hit-stop), knock foes back 0.3 m and flash them white.
4. **Foes that warn before they hurt.** Every attack is preceded by a visible ground telegraph (a red-tinted area that fills up), so damage is always fair.
    - **Reefhound** (60 HP) shows a red line for 0.7 s, then charges 9 m at 14 m/s.
    - **Spitcoral** (40 HP) is rooted. Its mouth glows for 0.5 s, then it fires 3 slow globs at 6 m/s in a 20° spread.
    - **Shellguard** (120 HP) carries a frontal shell that blocks every attack from the front. Hit it from behind or the side, or break the shell with 2 specials. It slams a 2.5 m circle with a 0.9 s telegraph.
    - **Brineling** (15 HP) comes in groups of 6, rushing and nipping for 5.

    Foes have damage numbers and health bars, and a chamber's waves get harder as the chamber number rises.
5. **Chambers, doors and rewards.** Clearing every wave in a chamber (2 waves, or 3 from chamber 5) opens the doors. Each door shows its reward as an icon above it before you choose:
    - a patron's sigil (a boon from that patron);
    - a pearl (meta currency, 10–20);
    - a coin (gold, 40–80);
    - a heart (+25 maximum health);
    - a hammer (a weapon upgrade: pick 1 of 2 from a list of 6 such as "the third attack hits twice" or "special +40% range").

    The reward appears in the centre of the chamber when the last foe dies. Chamber 4 is always a fountain room (heal 40%, no fight). Chamber 6 is a Coral Market where gold buys a boon, a heart or healing. Chamber 9 is the boss.
6. **Boons change actions, not stats.** Taking a patron's reward offers 3 of that patron's boons, each with a rolled rarity (common 70%, rare 25%, epic 5%) that sets its value. Each boon changes ONE action (attack, special, cast or dash) or is a passive, and taking a second boon for a slot you already have replaces the old one after a confirmation. These patrons' boons are the whole set, as data in `src/boons.js`:
```boons
{
  "slots": ["attack","special","cast","dash","passive"],
  "patrons": [
    {"id":"vael","name":"Vael of the Storm","status":"Jolt","colour":"#ffe14d"},
    {"id":"brannoc","name":"Brannoc of the Vents","status":"Scald","colour":"#ff8a3d"}
  ],
  "boons": [
    {"id":"vael-attack","patron":"vael","slot":"attack","name":"Stormcut","effect":"Your attack Jolts: lightning chains from the target to {v} more foes within 4 m for 8 damage each","values":[1,2,3]},
    {"id":"vael-special","patron":"vael","slot":"special","name":"Thunderthrust","effect":"Your special calls a bolt down on each foe it hits for {v} lightning damage","values":[40,60,80]},
    {"id":"vael-cast","patron":"vael","slot":"cast","name":"Rod Shot","effect":"Your cast becomes a lightning rod: every foe within 3 m of it takes {v} damage each second for 3 s","values":[10,15,20]},
    {"id":"vael-dash","patron":"vael","slot":"dash","name":"Static Wake","effect":"Your dash leaves a charge that bursts 0.3 s later for {v} damage within 2 m","values":[20,30,40]},
    {"id":"vael-p1","patron":"vael","slot":"passive","name":"Overcharge","effect":"Each Jolt bounce deals {v}% more damage than the one before","values":[10,15,20]},
    {"id":"brannoc-attack","patron":"brannoc","slot":"attack","name":"Searing Edge","effect":"Your attack adds {v} Scald stacks (each 3 damage per second for 4 s, up to 10 stacks)","values":[1,2,3]},
    {"id":"brannoc-special","patron":"brannoc","slot":"special","name":"Vent Burst","effect":"Your special erupts in a 3 m blast for {v} damage and adds 2 Scald","values":[30,45,60]},
    {"id":"brannoc-cast","patron":"brannoc","slot":"cast","name":"Magma Pearl","effect":"Your cast explodes where it lands for {v} damage within 2.5 m","values":[50,70,90]},
    {"id":"brannoc-dash","patron":"brannoc","slot":"dash","name":"Smoulder Trail","effect":"Your dash leaves fire for 2 s that adds {v} Scald per second to foes in it","values":[1,2,3]},
    {"id":"brannoc-p2","patron":"brannoc","slot":"passive","name":"Kindled Heart","effect":"Gain {v} maximum health","values":[15,25,35]}
  ],
  "duos": [
    {"id":"steamstorm","name":"Steamstorm","patrons":["vael","brannoc"],"requires":{"vael":["vael-attack","vael-special"],"brannoc":["brannoc-attack","brannoc-dash"]},"effect":"Jolt bounces add 2 Scald, and foes with 5 or more Scald take double Jolt damage"}
  ]
}
```
7. **Status effects that combine.** **Jolt** (Vael's lightning) bounces to nearby foes for the listed damage. **Scald** (Brannoc's fire) stacks up to 10 and deals 3 damage per second per stack for 4 s, refreshing on each new stack. Show the stacks as small icons above each foe. A **duo** boon appears among the three offered (in place of the third) only when you already hold one of each patron's required boons. The pause screen lists every boon held with its rarity and effect, so a build can be read at a glance.
8. **The boss: Captain Brack.** A drowned pirate captain with 1,200 HP in a round arena. He has three moves, each telegraphed:
    - a cutlass combo of three swings, the last a wide arc;
    - an anchor throw along a line, which he then reels back so it hits again on the way;
    - a cannon barrage of 6 marked circles that land 1 s after appearing.

    At 50% HP he calls 4 Brinelings and his speed rises by 20%. Beating him ends the run with "The way up opens…" and a tally.
9. **Health, death and the Drowned Hall.** Nerys has 60 HP and no healing except the fountain, hearts, the market and boons. At 0 HP the run ends: "The tide takes you back", then you wake in the Drowned Hall. It is a small calm room where you walk about, with a door that starts a new run and the **Shell Shrine**, where pearls buy permanent upgrades:
    - +10 maximum health per rank (3 ranks; 20, 40 and 60 pearls);
    - +1 cast crystal (60);
    - +1 death defiance, which revives you at 30% once per run (80);
    - +5% rare boon chance per rank (2 ranks; 30 and 50).

    Pearls and upgrades persist in localStorage. Gold does not survive a run.
10. **Someone notices.** In the Drowned Hall, Orla the old cook comments on the last run: how far you got, the boss if you met him, the patron you took most, and dying to a particular foe type. Write at least 12 short lines chosen by those conditions, never repeating one until all have been shown, and show them as a speech bubble.
11. **Look.** The world is underwater-dark and luminous:
    - deep teal floors #123a40 with tile seams;
    - wreck timbers and coral pillars;
    - caustic light drifting across the floor (overlapping slow-moving pale ellipses at low alpha);
    - bubbles rising.

    Nerys is a slim figure with a sea-green cloak #2fbfa0 and a pale glowing blade. Foes are drawn as distinct silhouettes: hound, plant, armoured crab-knight, small fish swarm. Patron colours mark their boons (Vael yellow, Brannoc orange), and the boon cards show the patron's sigil, name, rarity colour (white, blue or purple) and effect. The HUD shows health, cast crystals, gold, pearls, the chamber number and the boons as icons.
12. **Sound.** Synthesise everything with the Web Audio API:
    - blade swings (filtered noise sweeps) and hits (a thump plus a metallic ping);
    - the dash (a bubble whoosh);
    - telegraph warnings (a soft rising tone);
    - lightning (a sharp crackle) and scald (a hiss);
    - a pickup chime and the door opening;
    - an original underwater-rock loop: muffled drums, a low bass and a plucked melody through a low-pass filter that opens in boss fights.

    M toggles mute.
13. **Tuning in one place.** Every number above (speeds, damages, telegraph times, rewards, rarity odds, upgrade costs) lives in `src/config.js` and `src/boons.js`, and the game reads it from there.

**Done when:** the game loads without console errors; WASD moves along screen directions and the mouse aims; the dash passes through attacks without damage; every foe attack shows a telegraph before it lands; doors show their rewards before you choose; boons offered are only from the chosen patron and change the action named on the card; Scald stacks show above foes; the duo boon appears only after holding one of each required boon; Captain Brack has three telegraphed attacks and calls adds at 50%; dying returns you to the Drowned Hall; pearls spent at the Shell Shrine are still there after reloading; and Orla comments on the run.
