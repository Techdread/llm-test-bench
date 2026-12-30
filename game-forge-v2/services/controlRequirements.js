// controlRequirements — what the "Gamepad" and "Quest 3" build options add to
// a web game's prompt. They ride beside the brief, whose own text is never
// edited, so one wording here serves every game in the library. DOM-free.

/** The brief addition for the "Gamepad" option. */
export const GAMEPAD_REQUIREMENT = `GAMEPAD (required)
- The whole game plays on a standard gamepad (Xbox / PlayStation layout) as well as on keyboard and mouse: every action, and every menu, pause, game-over and restart screen, from start to finish without touching the keyboard.
- Read it with navigator.getGamepads() every frame (never keep an old Gamepad object). With mapping "standard": buttons 0 A, 1 B, 2 X, 3 Y, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back, 9 Start, 10 and 11 stick clicks, 12-15 D-pad up/down/left/right; axes 0/1 left stick, 2/3 right stick.
- Choose a layout that suits THIS game: what the player does most goes on A or the triggers, the left stick and the D-pad both move, Start pauses, A confirms and B goes back.
- Sticks have a dead zone of about 0.15, rescaled so movement starts from zero, and are analogue wherever that helps (steering, aiming, walking speed). One press is one action: detect the press, not the held button, and give held menu directions a sensible repeat.
- A game played with a pointer (strategy, puzzle, management) gets a cursor or a moving selection on the stick that is quick and precise enough to play well, with shoulder buttons for common commands.
- A pad may be plugged in or pulled out at any moment: it works at once, and losing the pad in use pauses the game. Keyboard and mouse always keep working. In a local multiplayer game each pad is its own player.
- Rumble on hits, crashes and big moments through gamepad.vibrationActuator?.playEffect('dual-rumble', …), short, guarded for pads without it, and possible to turn off.
- Button hints on screen follow the device last used (pad buttons or keys). List the pad controls on the in-game controls screen, in the README controls table and in declaredControls.`;

/** The watch-for line that goes with the requirement. */
export const GAMEPAD_WATCH_FOR = 'Gamepad: the game can be started, played, paused and restarted with a pad alone, sticks have a dead zone and are analogue where it helps, one press is one action, a pad plugged in mid-game works, and keyboard and mouse still work.';

/** The brief addition for the "Quest 3" option. */
export const QUEST_REQUIREMENT = `QUEST 3 / VR (required)
- The game stays a normal flat game on a PC. It can ALSO be played in VR on a Meta Quest 3, in Quest Browser, with the two Touch controllers. Same game, same rules, same levels: VR is another way to see and control it, not a cut-down mode.
- Choose the view that suits THIS game. Seen from inside (first person, a cockpit, driving): put the player in the world at real scale, with head tracking. Seen from outside (2D, side-on, top-down, board, arcade): show it on a large screen or tabletop in front of the player, with real depth in stereo where the game has depth.
- An "Enter VR" button on the title screen: a real HTML <button data-forge-id="enter-xr">, whatever else the game draws on its canvas, shown only when navigator.xr?.isSessionSupported('immersive-vr') says yes. Without it (no headset, or an address that is neither https nor localhost) the game plays flat with no errors. Request the session inside the click: requestSession('immersive-vr', { optionalFeatures: ['local-floor'] }), and fall back to the 'local' reference space.
- If Three.js is provisioned, use renderer.xr and renderer.setAnimationLoop. Otherwise use WebXR directly: a WebGL context made XR compatible, an XRWebGLLayer, and one draw per view with that view's own viewport, projection and transform. A Canvas 2D game keeps drawing to its canvas and shows it as a texture on the big screen.
- While in VR the frame loop runs on the XR session's requestAnimationFrame (the window's stops). Step the simulation by elapsed time so speed is the same at 60, 72, 90 and 120 Hz, and hand the loop back cleanly when the session ends, so the player can leave and enter again.
- Controllers: read session.inputSources every frame and use handedness, never the array order. With the "xr-standard" mapping: buttons[0] trigger, [1] grip, [3] stick click, [4] A or X, [5] B or Y; axes[2] and axes[3] are the stick. Dead zone about 0.15. Every action has a comfortable place, and menus work by pointing a ray and pulling the trigger or with the stick. Vibrate a controller on hits with gamepad.hapticActuators?.[0]?.pulse(…), guarded.
- Everything needed to play is visible inside the headset: score, health, menus, pause, game over and restart, at a readable size about 2 m away. HTML drawn over the page is NOT visible in VR.
- Comfort: never shake, tilt or roll the player's view (shake the screen or the vehicle instead); playable seated; stick clicks recentre the view; where the player walks, offer snap turning. Pause when session.visibilityState is not "visible".
- Keep it light enough to hold 72 frames a second in both eyes on the headset: few draw calls, and no new objects made every frame.
- README: a Quest 3 section with the controller table and how to open it (https, or localhost through adb reverse). You cannot test on a headset, so say plainly what is untested. The Hub plays the finished game on a simulated Quest 3: it presses that button, checks that each eye gets its own picture, pulls a trigger and ends the session.`;

/** The watch-for line that goes with the requirement. */
export const QUEST_WATCH_FOR = 'Quest 3: Enter VR appears only where VR is available and the flat game is unharmed without it; in VR both eyes are drawn, every action is on the Touch controllers by handedness, the HUD, menus and restart are visible inside the headset, and leaving VR returns to a working flat game.';
