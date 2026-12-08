// prompts — what a model is told about a C game built in the wasm-game lane
// (real raylib / SDL2 / SDL3 / GLES / UI libraries, compiled by the Hub's
// emsdk), and the level-editor requirement any game (web or C) can be given.
//
// Every statement here is about the build the Hub actually makes
// (native_lanes.py resolve_game_flags, the vendored versions in
// shared/native/game-libs.json); keep them in step. DOM-free.

import { AUDIO_FORMAT_GUIDE, FORGE_AUDIO_HEADER } from '../audio/api.js';
import { GF_HEADER } from '../gfApi.js';
import { GAME_LIBS, normalizeBuildOptions, cRuntimeFor } from './options.js';

const lib = (name) => GAME_LIBS.libraries?.[name] || {};
const v = (name) => lib(name).version;

const EMSCRIPTEN_BASE = () => `THE C RUNTIME (read carefully)
- The Hub compiles EVERY .c file in the project (except under tests/, tools/, examples/) with emscripten ${GAME_LIBS.emscripten} (clang, -std=gnu11) and links it with the libraries named below into one WebAssembly program that runs on a canvas in the browser. Exactly one file defines the entry point. No Makefile, CMake or build script is needed; any you write is ignored. Never vendor, download or rewrite the library headers: they are on the include path already.
- The full C standard library is there (float maths like sinf/sqrtf, snprintf, qsort, time). There are NO threads (pthreads), sockets, fork/system or blocking stdin.
- A normal game loop works: the Hub links with JSPI, so the frame call named below hands control back to the browser and resumes. EVERY loop iteration must reach that call; a loop that spins without it freezes the page. (emscripten_set_main_loop(frame, 0, 1) from <emscripten.h> also works.)
- Files: every non-source project file (e.g. data/level1.txt) is copied into the program's working directory before main runs, so fopen("data/level1.txt", "r") works. Files you write last until the page reloads.
- printf / fprintf(stderr) go to a console under the canvas: use them for diagnostics, not as the display.
- Pick a fixed size (e.g. 640x480, 800x600 or 960x540; at most 1280x960); the page scales the canvas to fit.
- Input: support arrow keys AND WASD for movement, and Enter or Space to start. Art is generated in code (shapes, sprite bitmaps as arrays, palettes); there are no image or font files unless you write them.`;

const GRAPHICS_RULES = {
  gf: () => `GRAPHICS: <gf.h> (the Hub's tiny API, here built with emscripten so the UI library can link)
- Keep your own framebuffer (static uint32_t fb[W * H]; 0x00RRGGBB, row-major), draw into it, and call gf_present(fb) once per frame: it shows the frame and waits for the next display frame (this is the frame call). gf_init(W, H, "Title") first.
- Text: gf_text(x, y, "SCORE 120", GF_RGB(255,255,255), 1) draws the built-in 5x7 font over the next presented frame.
- Input with gf_key_down / gf_key_pressed / gf_mouse; sound with gf_sound; time with gf_time; pause with gf_sleep (not usleep, which busy-waits here).

THE COMPLETE <gf.h> HEADER (already available; never write your own gf.h):
${GF_HEADER}`,
  raylib: () => `GRAPHICS: raylib ${v('raylib')} (#include <raylib.h>; <raymath.h>, <rlgl.h> and <rcamera.h> are available too)
- InitWindow(W, H, "Title"); SetTargetFPS(60); SetExitKey(KEY_NULL) so Escape can open menus;
  while (!WindowShouldClose()) { update(GetFrameTime()); BeginDrawing(); ClearBackground(BLACK); draw(); EndDrawing(); }
  CloseWindow(); — WindowShouldClose()/EndDrawing() are the frame call (on the web WindowShouldClose never returns true, so also leave the loop from your own quit flag if you have one).
- The backend is OpenGL ES 2 / WebGL 1: 2D shapes, DrawText/DrawTextEx with GetFontDefault(), render textures, 3D (Camera3D, DrawCube, GenMesh*/LoadModelFromMesh) all work. Custom shaders must be GLSL ES 1.00 ("#version 100", precision mediump float;).
- Textures come from images you make in code (GenImageColor, GenImageChecked, ImageDrawPixel… then LoadTextureFromImage) or from PNG files you write into the project.
- Audio: InitAudioDevice(); build a Wave from your own samples (Wave w = { frameCount, sampleRate, 16, 1, samples }; LoadSoundFromWave) or use an AudioStream. No ToggleFullscreen.
- Input: IsKeyDown(KEY_LEFT), IsKeyPressed(KEY_ENTER), GetMousePosition(), IsMouseButtonPressed(MOUSE_BUTTON_LEFT).`,
  sdl2: () => `GRAPHICS: SDL ${v('sdl2')} (#include <SDL.h>)
- Plain int main(int argc, char *argv[]). SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO | SDL_INIT_EVENTS); SDL_CreateWindow("Title", SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED, W, H, 0); SDL_CreateRenderer(window, -1, SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC).
- Loop: while (running) { SDL_Event e; while (SDL_PollEvent(&e)) {...} update(); draw with SDL_SetRenderDrawColor / SDL_RenderClear / SDL_RenderFillRect / SDL_RenderDrawLine / SDL_RenderCopy; SDL_RenderPresent(renderer); SDL_Delay(16); } — SDL_Delay is the frame call.
- Pixel art: an SDL_TEXTUREACCESS_STREAMING texture (SDL_PIXELFORMAT_ARGB8888) updated with SDL_UpdateTexture.
- There is NO SDL_image, SDL_mixer, SDL_ttf or SDL_net: draw text with your own bitmap font; make sound with SDL_OpenAudioDevice + a callback (or SDL_QueueAudio) filling samples you synthesise.
- Keys: e.key.keysym.scancode (SDL_SCANCODE_LEFT, SDL_SCANCODE_A…) or SDL_GetKeyboardState(NULL).`,
  sdl3: () => `GRAPHICS: SDL ${v('sdl3')} (#include <SDL3/SDL.h>)
- Plain int main(int argc, char *argv[]) (or the SDL3 callback entry points with #define SDL_MAIN_USE_CALLBACKS and #include <SDL3/SDL_main.h>). SDL_Init(SDL_INIT_VIDEO | SDL_INIT_AUDIO) returns bool; SDL_CreateWindowAndRenderer("Title", W, H, 0, &window, &renderer).
- Loop: while (running) { SDL_Event e; while (SDL_PollEvent(&e)) { if (e.type == SDL_EVENT_KEY_DOWN) … e.key.scancode / e.key.key } update(); SDL_SetRenderDrawColor; SDL_RenderClear; SDL_RenderFillRect(renderer, &(SDL_FRect){x, y, w, h}); SDL_RenderDebugText(renderer, x, y, "SCORE 10"); SDL_RenderPresent(renderer); SDL_Delay(16); } — SDL_Delay is the frame call.
- SDL3 names changed from SDL2: SDL_EVENT_QUIT, SDL_EVENT_KEY_DOWN, SDL_FRect everywhere, SDL_RenderLine, SDL_RenderTexture, functions return bool. Use SDL3 names only.
- There is NO SDL_image, SDL_mixer or SDL_ttf: SDL_RenderDebugText (8x8 font, SDL_SetRenderScale to enlarge) or your own bitmap font for text; sound with SDL_OpenAudioDeviceStream + SDL_PutAudioStreamData of samples you synthesise.`,
  gles: () => `GRAPHICS: GLFW 3 + OpenGL ES 3.0 / WebGL 2 (#define GLFW_INCLUDE_ES3 then #include <GLFW/glfw3.h>; or #include <GLES3/gl3.h>; #include <emscripten.h>)
- glfwInit(); glfwWindowHint(GLFW_CLIENT_API, GLFW_OPENGL_ES_API); glfwWindowHint(GLFW_CONTEXT_VERSION_MAJOR, 3); window = glfwCreateWindow(W, H, "Title", NULL, NULL); glfwMakeContextCurrent(window);
- Drive frames with emscripten_set_main_loop(frame, 0, 1) where frame() polls (glfwPollEvents), updates and draws; or a while loop that ends each iteration with glfwSwapBuffers(window); glfwPollEvents(); emscripten_sleep(0); (the frame call).
- Core OpenGL ES 3.0 only: VAOs, VBOs, shaders written as "#version 300 es" strings with precision qualifiers, glDrawArrays/glDrawElements, textures from pixel arrays you generate. NO fixed-function GL (glBegin, glMatrixMode, glVertex) and no GLU: write your own matrix maths.
- There is no font: draw text from your own bitmap-font texture or quads.
- Input: glfwGetKey(window, GLFW_KEY_LEFT) == GLFW_PRESS, glfwSetKeyCallback, glfwGetCursorPos, glfwGetMouseButton.`,
};

const UI_RULES = {
  none: () => '',
  nuklear: (graphics) => `UI LIBRARY: Nuklear ${v('nuklear')} (single header, already on the include path)
- In EVERY file that includes it, use the same defines first, e.g.
    #define NK_INCLUDE_FIXED_TYPES
    #define NK_INCLUDE_STANDARD_IO
    #define NK_INCLUDE_STANDARD_VARARGS
    #define NK_INCLUDE_DEFAULT_ALLOCATOR
    #define NK_INCLUDE_VERTEX_BUFFER_OUTPUT
    #define NK_INCLUDE_FONT_BAKING
    #define NK_INCLUDE_DEFAULT_FONT
    #include <nuklear.h>
  and #define NK_IMPLEMENTATION (plus the backend's *_IMPLEMENTATION) in exactly ONE .c file before including it. Put the defines in a ui.h so they cannot differ.
- ${({
    gf: 'Backend: <nuklear/nuklear_rawfb.h> (add #define NK_INCLUDE_SOFTWARE_FONT everywhere and #define NK_RAWFB_IMPLEMENTATION in the one file) renders into a pixel buffer. struct rawfb_pl pl = { 4, 16, 8, 0, 24, 0, 0, 0, 8 }; (4 bytes, 0x00RRGGBB) then struct rawfb_context *ui = nk_rawfb_init(fb, tex_scratch, W, H, W * 4, pl); with static unsigned char tex_scratch[512 * 512] for the font atlas; the nk_context is &ui->ctx, and struct rawfb_context is only complete in the file with NK_RAWFB_IMPLEMENTATION, so keep the Nuklear code in that one ui.c and give other files plain functions (ui_frame(), ui_wants_input()). Each frame: nk_input_begin(&ui->ctx); feed nk_input_motion/nk_input_button/nk_input_key from gf_mouse/gf_key_*; nk_input_end; build windows; nk_rawfb_render(ui, nk_rgb(0,0,0), 0) to draw the UI over the game you already drew into fb; then gf_present(fb).',
    raylib: 'No raylib backend ships: feed input with nk_input_begin/nk_input_motion/nk_input_button/nk_input_key/nk_input_end from raylib\'s input functions, and draw by walking nk_foreach(cmd, ctx) (NK_COMMAND_RECT_FILLED → DrawRectangle, NK_COMMAND_TEXT → DrawText, …), then nk_clear(ctx). Use a user font whose width callback calls MeasureText.',
    sdl2: 'Backend: <nuklear/nuklear_sdl_renderer.h> (#define NK_SDL_RENDERER_SDL_H <SDL.h> before it, and #define NK_SDL_RENDERER_IMPLEMENTATION in the one file): struct nk_context *ctx = nk_sdl_init(window, renderer); { struct nk_font_atlas *atlas; nk_sdl_font_stash_begin(&atlas); nk_sdl_font_stash_end(); } then per frame nk_input_begin(ctx); while (SDL_PollEvent(&e)) nk_sdl_handle_event(&e); nk_input_end(ctx); build windows; nk_sdl_render(NK_ANTI_ALIASING_ON) before SDL_RenderPresent.',
    sdl3: 'Backend: <nuklear/nuklear_sdl3_renderer.h> (#define NK_SDL3_RENDERER_IMPLEMENTATION in the one file): struct nk_context *ctx = nk_sdl_init(window, renderer, nk_sdl_allocator()); nk_sdl_font_stash_begin(ctx); nk_sdl_font_stash_end(ctx); per frame nk_input_begin(ctx); while (SDL_PollEvent(&e)) nk_sdl_handle_event(ctx, &e); nk_input_end(ctx); build windows; nk_sdl_render(ctx, NK_ANTI_ALIASING_ON) before SDL_RenderPresent.',
    gles: 'Backend: <nuklear/nuklear_glfw_gl3.h> (#define NK_GLFW_GL3_IMPLEMENTATION in the one file; it uses "#version 300 es" shaders, so it works on WebGL 2): nk_glfw3_init, nk_glfw3_font_stash_begin/end, nk_glfw3_new_frame each frame, nk_glfw3_render(…) before swapping. Read its header for the exact signatures.',
  })[graphics] || ''}`,
  clay: (graphics) => `UI LIBRARY: Clay ${v('clay')} (#include <clay.h>; #define CLAY_IMPLEMENTATION in exactly ONE .c file before it)
- Set up once: uint64_t size = Clay_MinMemorySize(); Clay_Arena arena = Clay_CreateArenaWithCapacityAndMemory(size, malloc(size)); Clay_Initialize(arena, (Clay_Dimensions){W, H}, (Clay_ErrorHandler){ handleErrors }); Clay_SetMeasureTextFunction(measure, userData).
- Each frame: Clay_SetLayoutDimensions, Clay_SetPointerState(position, down), Clay_BeginLayout(); declare elements with CLAY({ .id = CLAY_ID("Menu"), .layout = { .sizing = { CLAY_SIZING_GROW(0), CLAY_SIZING_FIT(0) }, .padding = CLAY_PADDING_ALL(8), .childGap = 4, .layoutDirection = CLAY_TOP_TO_BOTTOM }, .backgroundColor = {40, 40, 60, 255} }) { CLAY_TEXT(CLAY_STRING("Play"), CLAY_TEXT_CONFIG({ .fontSize = 16, .textColor = {255, 255, 255, 255} })); } — this is the v0.14 API (the config is ONE struct literal with .id inside). Clay_Hovered()/Clay_PointerOver(id) for buttons. Clay_EndLayout() returns Clay_RenderCommandArray.
- ${graphics === 'raylib'
    ? 'Renderer: #include <clay/clay_renderer_raylib.c> in the ONE .c that has CLAY_IMPLEMENTATION, after <raylib.h>; Clay_Raylib_Initialize(W, H, "Title", flags) opens the window; Font fonts[1] = { GetFontDefault() }; Clay_SetMeasureTextFunction(Raylib_MeasureText, fonts); each frame Clay_Raylib_Render(commands, fonts) between BeginDrawing/EndDrawing.'
    : 'Renderer: write your own — walk the array and draw CLAY_RENDER_COMMAND_TYPE_RECTANGLE / _BORDER / _TEXT / _SCISSOR_START/_END with the graphics API above; measure text with your own font metrics.'}`,
  lvgl: (graphics) => `UI LIBRARY: LVGL ${v('lvgl')} (#include <lvgl.h>; prebuilt and linked — never compile LVGL sources or write lv_conf.h)
- The Hub's build: 32-bit colour (pixels XRGB8888, i.e. 0x00RRGGBB in a uint32_t), the C library's malloc, no OS, no display or input drivers, fonts lv_font_montserrat_12/14/16/20/24/28/32 and lv_font_unscii_8, default theme.
- Set up: lv_init(); lv_tick_set_cb(ms_function); lv_display_t *d = lv_display_create(W, H); lv_display_set_buffers(d, buf, NULL, sizeof buf, LV_DISPLAY_RENDER_MODE_PARTIAL); lv_display_set_flush_cb(d, flush) where flush copies the area's rows into ${({
    gf: 'your gf framebuffer',
    raylib: 'a pixel array you upload with UpdateTexture and draw with DrawTexture',
    sdl2: 'a streaming SDL_PIXELFORMAT_ARGB8888 texture',
    sdl3: 'a streaming SDL_PIXELFORMAT_XRGB8888 texture',
    gles: 'a pixel array you upload with glTexSubImage2D and draw as a full-screen quad',
  })[graphics] || 'your framebuffer'} and calls lv_display_flush_ready(d).
- Input: lv_indev_t *in = lv_indev_create(); lv_indev_set_type(in, LV_INDEV_TYPE_POINTER); lv_indev_set_read_cb(in, read) filling data->point and data->state from the mouse (a KEYPAD indev + lv_group for keyboard focus).
- Each frame call lv_timer_handler() before showing the pixels. Widgets: lv_button_create, lv_label_create, lv_slider_create, lv_dropdown_create, lv_list_create… with lv_obj_add_event_cb(obj, cb, LV_EVENT_CLICKED, NULL).`,
  raygui: () => `UI LIBRARY: raygui ${v('raygui')} (#define RAYGUI_IMPLEMENTATION in exactly ONE .c file, then #include <raygui.h> after <raylib.h>; other files include <raygui.h> without the define)
- Immediate mode, between BeginDrawing/EndDrawing: if (GuiButton((Rectangle){x, y, w, h}, "Play")) …; GuiCheckBox, GuiSlider, GuiSpinner, GuiTextBox, GuiListView, GuiToggleGroup, GuiWindowBox, GuiPanel; icons via "#ICON_ID#Label" text.
- Styles ship as headers: #include <styles/style_dark.h> then GuiLoadStyleDark() (also amber, cyber, jungle, lavanda, terminal, candy, bluish, …).`,
  sokol: () => `APP FRAMEWORK: sokol (sokol_app + sokol_gfx; it owns the window, the WebGL 2 context and the frame loop)
- In exactly ONE .c file: #define SOKOL_IMPL and #define SOKOL_GLES3 before #include <sokol_app.h>, <sokol_gfx.h>, <sokol_glue.h>, <sokol_log.h> (and any of <sokol_gl.h>, <sokol_debugtext.h>, <sokol_shape.h>, <sokol_audio.h>, <sokol_time.h>). Other files include the headers without SOKOL_IMPL.
- There is NO main(): define sapp_desc sokol_main(int argc, char *argv[]) { return (sapp_desc){ .init_cb = init, .frame_cb = frame, .cleanup_cb = cleanup, .event_cb = event, .width = W, .height = H, .window_title = "Title", .logger.func = slog_func }; } — frame_cb runs once per display frame (that is the loop; never write your own while loop). The manifest entry is the file with sokol_main.
- init: sg_setup(&(sg_desc){ .environment = sglue_environment(), .logger.func = slog_func }); then sgl_setup / sdtx_setup if used. frame: sg_begin_pass(&(sg_pass){ .action = …, .swapchain = sglue_swapchain() }); draw; sg_end_pass(); sg_commit();
- Shaders are GLSL ES 3.00 source strings in sg_shader_desc (there is no sokol-shdc): for 2D prefer sokol_gl (sgl_begin_quads, sgl_v2f_c3b…) and sokol_debugtext for text (sdtx_font_c64() etc.).
- Input in event_cb: SAPP_EVENTTYPE_KEY_DOWN with ev->key_code (SAPP_KEYCODE_LEFT, SAPP_KEYCODE_A…), mouse events with ev->mouse_x/y. Audio: saudio_setup with a stream_cb filling float samples.`,
};

function entryPoint(options) {
  if (options.ui === 'sokol') return { file: 'the file with sokol_main', rule: 'the file that defines sokol_main' };
  return { file: 'src/main.c', rule: 'the file holding main()' };
}

/** The full runtime + library rules for a C game built with these options. */
export function cEmscriptenRules(rawOptions) {
  const options = normalizeBuildOptions(rawOptions);
  const graphics = GRAPHICS_RULES[options.graphics]?.() || '';
  const ui = UI_RULES[options.ui]?.(options.graphics) || '';
  return [EMSCRIPTEN_BASE(), graphics, ui].filter(Boolean).join('\n\n');
}

/** The forge-project.json the model must write for these options. */
export function cManifestLine(rawOptions) {
  const options = normalizeBuildOptions(rawOptions);
  if (cRuntimeFor(options) === 'c-wasm') {
    return '{"schemaVersion":1, "kind":"game", "entry":"src/main.c", "runtime":"c-wasm", "build":null, "run":null, "assets":[data files you read], "declaredControls":[...]}';
  }
  return `{"schemaVersion":1, "kind":"game", "entry":"src/main.c", "runtime":"c-emscripten", "build":{"graphics":"${options.graphics}", "ui":"${options.ui}"}, "run":null, "assets":[data files you read], "declaredControls":[...]}. "build" must say exactly graphics "${options.graphics}" and ui "${options.ui}": that is what the Hub links. Use the real path of ${entryPoint(options).rule} as "entry"`;
}

// ── level editor ────────────────────────────────────────────────────────────

/** The brief addition for "include a level editor". Same requirement for every stack; storage differs. */
export function levelEditorRequirement(targetStack = 'web') {
  const stack = String(targetStack || 'web').toLowerCase();
  const storage = stack === 'web'
    ? '- Save and load: keep custom levels in localStorage, and offer Export (download a .json file) and Import (file picker) so a level survives and can be shared. Built-in levels live in project files (e.g. levels/*.json) loaded at startup.'
    : stack === 'c'
      ? '- Save and load: built-in levels live in text files under data/ (e.g. data/level1.txt) read with fopen. Save writes data/custom.txt (it lasts until the page reloads) AND prints the level text to stdout between the lines "--- LEVEL BEGIN ---" and "--- LEVEL END ---", so it can be copied from the console into a data file. Load reads data/custom.txt back.'
      : '- Save and load: write levels to plain text/JSON files under data/ and read them back.';
  return `LEVEL EDITOR (required)
- The game ships with a built-in level editor, reachable from the title screen (an "Editor" menu entry and the E key) and listed in the README controls.
- It edits the SAME level format the game plays: a grid (or the game's natural layout) of tiles and entities. A palette shows every placeable tile/entity (walls, floors, hazards, pickups, enemies, the player start, the exit/goal…). Click or press a key to place, right-click/Delete to erase; arrow keys/WASD move a cursor so it works without a mouse.
- Shown on screen: the selected tool, the cursor position, the level name/number and a one-line key help.
- Playtest: one key (P or Enter) plays the level being edited immediately and returns to the editor when the player dies, wins or presses Escape, with the edit intact.
- Validate before playtest/save: exactly one player start, a reachable goal where the game needs one; say what is wrong instead of crashing.
- New/clear, resize if the format allows it, and switch between the built-in levels to edit them.
${storage}
- The editor must not break the normal game: title → play still works exactly as without it.`;
}

/** The watch-for line that goes with the requirement. */
export const LEVEL_EDITOR_WATCH_FOR = 'Level editor: it must edit the level that is then played (not a separate toy grid), playtest must return to the editor with edits kept, save/load must round-trip, and the editor must be reachable from the title screen.';

// ── music and sound ─────────────────────────────────────────────────────────

const SOUND_PLAN = `- Plan it first, in README.md under "Sound": every game event and the effect it plays, every scene and its music. Then make exactly those.
- Effects: one for every player action and every piece of feedback, at least menu move and confirm, the main action(s) (jump, shoot, dig…), pickup/score, hit/damage, death/fail and level clear/win. Make them recognisable from each other (different waveforms, pitches, slides) and short (most under 0.4 s). Vary repeated ones a little (pitch) so they do not grate.
- Music: a title theme; in-game music (one per world/area type if the game has them); short jingles that play once for game over and for level clear/victory (and a boss/danger theme if the game has a boss or a climax). In-game songs: at least three patterns played in an order such as A A B A C, bass + lead + drums at the least, 16 or more rows a pattern, 20–60 s before they loop. Pick a key, tempo and waveform palette that fit the game's mood and pace.
- Switch music when the scene changes (title → play → boss → game over), not every frame; jingles then return to the right music.
- Balance: effects clearly audible over the music; nothing clips.
- M mutes and unmutes everything (list it in the controls).`;

/** The brief addition for "music and sound". Web games synthesise with Web Audio; C games use <forge_audio.h>. */
export function soundRequirement(targetStack = 'web') {
  const stack = String(targetStack || 'web').toLowerCase();
  if (stack === 'c') {
    return `MUSIC & SOUND (required)
- Use <forge_audio.h> (on the include path for every graphics choice, in the browser and in Windows/Linux builds). #include <forge_audio.h>, call audio_init() once at start-up after the window exists, then audio_sfx("name") / audio_music("name") by name. Do not synthesise audio in C, and do not use gf_sound, raylib's or SDL's audio for anything <forge_audio.h> does.
- The sounds are text files: data/audio/sfx.txt for the effects, data/audio/music.txt for the instruments and songs, in the format below. List them in forge-project.json "assets".
${SOUND_PLAN}
- run_project reports an AUDIO section: errors in the files with file:line, every sound's length and loudness, every song's length and notes, what the game played while it ran, and names the code asks for that no file defines. Fix every ERROR and WARNING it lists.

THE <forge_audio.h> HEADER (already available; never write your own):
${FORGE_AUDIO_HEADER.replace(/^\/\/ forge_audio\.h:.*\n/, '')}
${AUDIO_FORMAT_GUIDE}`;
  }
  return `MUSIC & SOUND (required)
- All sound is synthesised in code with the Web Audio API: no audio files, no external libraries or CDNs. Put it in its own module (e.g. audio.js): a small synth (oscillators and a noise buffer, an envelope per sound, a filter, pitch slides) and a music sequencer that schedules notes ahead on the AudioContext clock (a look-ahead scheduler), never by setInterval timing alone.
- Browsers block sound until the player interacts: create/resume the AudioContext on the first key press or click; the game works silently before that.
${SOUND_PLAN}
- Keep the volume setting (and mute) in localStorage.`;
}

/** The watch-for line that goes with the requirement. */
export const SOUND_WATCH_FOR = 'Music and sound: every action has its own effect, music plays from the title screen and changes with the scene, game over and level clear have their own jingles, the sound plan in README.md matches what plays, and M mutes.';
