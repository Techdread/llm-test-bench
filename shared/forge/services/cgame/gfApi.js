// gfApi — the contract between a C game and the in-browser C runtime.
//
// A C game is compiled by xcc (shared/lib/xcc, a C compiler that is itself
// WebAssembly) and talks to the page through <gf.h>: a framebuffer it fills
// itself, keyboard/mouse state, overlay text, simple synth sound and a clock.
// gf_present() *suspends* the WebAssembly until the next display frame (JSPI),
// so a game keeps an ordinary `while (running) { update; draw; present; }` loop.
//
// DOM-free: the compiler, the live player, the headless runner and node tests
// all read the same header text and key table from here.

/** Bump when the header's functions or meaning change; recorded with each build. */
export const GF_API_VERSION = 1;

export const GF_LIMITS = Object.freeze({ minSize: 16, maxWidth: 1280, maxHeight: 960, defaultWidth: 320, defaultHeight: 240 });

export const GF_KEYS = Object.freeze({
  GF_KEY_BACKSPACE: 8,
  GF_KEY_TAB: 9,
  GF_KEY_ENTER: 13,
  GF_KEY_ESCAPE: 27,
  GF_KEY_SPACE: 32,
  GF_KEY_LEFT: 256,
  GF_KEY_RIGHT: 257,
  GF_KEY_UP: 258,
  GF_KEY_DOWN: 259,
  GF_KEY_SHIFT: 260,
  GF_KEY_CTRL: 261,
  GF_KEY_ALT: 262,
});

export const GF_WAVES = Object.freeze({ GF_SQUARE: 0, GF_TRIANGLE: 1, GF_SAW: 2, GF_SINE: 3, GF_NOISE: 4 });
export const WAVE_NAMES = Object.freeze(['square', 'triangle', 'sawtooth', 'sine', 'noise']);

const defines = (table) => Object.entries(table).map(([name, value]) => `#define ${name} ${value}`).join('\n');

export const GF_HEADER = `// gf.h: the Game Forge C runtime (compiled in the browser by xcc).
// Fill your own framebuffer of 0x00RRGGBB pixels and hand it to gf_present().
#pragma once
#include <stdint.h>

// --- screen -----------------------------------------------------------------
// Call once, before anything else. ${GF_LIMITS.minSize}..${GF_LIMITS.maxWidth} x ${GF_LIMITS.minSize}..${GF_LIMITS.maxHeight} pixels; the page scales it up crisply.
void gf_init(int width, int height, const char *title);
// Shows width*height pixels (row-major, 0x00RRGGBB) and waits for the next
// frame, pacing the loop to 60 frames a second. Returns 1 to keep going, 0 once
// the player has stopped the game (then return from main).
int gf_present(const uint32_t *pixels);
#define GF_RGB(r, g, b) ((uint32_t)((((r) & 255) << 16) | (((g) & 255) << 8) | ((b) & 255)))

// --- text -------------------------------------------------------------------
// Draws text over the NEXT presented frame with the built-in 5x7 font. Each
// character is a 6x8 cell times scale (scale <= 0 means 1); '\\n' starts a line.
void gf_text(int x, int y, const char *text, uint32_t color, int scale);
static inline int gf_text_width(const char *text, int scale) {
  int n = 0, best = 0;
  if (scale <= 0) scale = 1;
  for (; *text; text++) { if (*text == '\\n') { n = 0; continue; } if (++n > best) best = n; }
  return best * 6 * scale;
}

// --- input (state as of the last gf_present) -------------------------------
// key: an uppercase letter 'A'..'Z', a digit '0'..'9', a punctuation char, or:
${defines(GF_KEYS)}
int gf_key_down(int key);      // held right now
int gf_key_pressed(int key);   // went down since the previous frame
int gf_char(void);             // next typed character (for name entry), 0 if none
// Mouse in framebuffer pixels; returns held buttons (1 left, 2 right, 4 middle).
int gf_mouse(int *x, int *y);
int gf_mouse_pressed(void);    // buttons that went down since the previous frame

// --- sound (fire and forget) -------------------------------------------------
${defines(GF_WAVES)}
void gf_sound(int wave, double freq_hz, double seconds, double volume);
void gf_sound_slide(int wave, double from_hz, double to_hz, double seconds, double volume);

// --- time -------------------------------------------------------------------
double gf_time(void);          // seconds since the game started
void gf_sleep(double seconds); // pause without freezing the page
`;

// xcc's libc lacks the float maths and the sleeps games reach for. They are
// appended to the toolchain's copies of the system headers (in memory only —
// the vendored sysroot is untouched). pow() is wrapped because xcc's returns
// NaN for a negative base even with an integer exponent, and pow(dx, 2) is
// everywhere in game code.
export const MATH_ADDENDUM = `
// --- Game Forge runtime additions -------------------------------------------
static inline double __gf_pow(double b, double e) {
  if (b < 0 && e == (double)(long long)e) { double r = pow(-b, e); return ((long long)e & 1) ? -r : r; }
  return pow(b, e);
}
#define pow(b, e) __gf_pow((b), (e))
static inline float sinf(float x) { return (float)sin(x); }
static inline float cosf(float x) { return (float)cos(x); }
static inline float tanf(float x) { return (float)tan(x); }
static inline float asinf(float x) { return (float)asin(x); }
static inline float acosf(float x) { return (float)acos(x); }
static inline float atanf(float x) { return (float)atan(x); }
static inline float atan2f(float y, float x) { return (float)atan2(y, x); }
static inline float sqrtf(float x) { return (float)sqrt(x); }
static inline float powf(float b, float e) { return (float)__gf_pow(b, e); }
static inline float expf(float x) { return (float)exp(x); }
static inline float logf(float x) { return (float)log(x); }
static inline float floorf(float x) { return (float)floor(x); }
static inline float ceilf(float x) { return (float)ceil(x); }
static inline float roundf(float x) { return (float)round(x); }
static inline float fmodf(float x, float m) { return (float)fmod(x, m); }
static inline double trunc(double x) { return x < 0 ? ceil(x) : floor(x); }
static inline float truncf(float x) { return (float)trunc(x); }
static inline double fmin(double a, double b) { return a < b ? a : b; }
static inline double fmax(double a, double b) { return a > b ? a : b; }
static inline float fminf(float a, float b) { return a < b ? a : b; }
static inline float fmaxf(float a, float b) { return a > b ? a : b; }
static inline double hypot(double x, double y) { return sqrt(x * x + y * y); }
static inline float hypotf(float x, float y) { return (float)sqrt((double)x * x + (double)y * y); }
static inline long lround(double x) { return (long)round(x); }
static inline long lroundf(float x) { return (long)round(x); }
`;

export const UNISTD_ADDENDUM = `
// --- Game Forge runtime additions (they pause without freezing the page) ---
int usleep(unsigned int usec);
unsigned int sleep(unsigned int seconds);
`;

/** env imports a compiled game may use. Anything else undefined is a link error. */
export const GF_FUNCTIONS = Object.freeze(new Set([
  'gf_init', 'gf_present', 'gf_text', 'gf_key_down', 'gf_key_pressed', 'gf_char',
  'gf_mouse', 'gf_mouse_pressed', 'gf_sound', 'gf_sound_slide', 'gf_time', 'gf_sleep',
  'usleep', 'sleep',
  // <forge_audio.h> (audio/api.js); audio_errors is C (FORGE_AUDIO_XCC_SOURCE) over __fa_errors.
  'audio_init', 'audio_load', 'audio_sfx', 'audio_sfx_ex', 'audio_music', 'audio_music_stop',
  'audio_volume', 'audio_exists', '__fa_errors',
]));

/** Compiled with every xcc game: audio_errors returns a string in the game's own memory. */
export const FORGE_AUDIO_XCC_SOURCE = `#include <forge_audio.h>
int __fa_errors(char *buffer, int capacity);
const char *audio_errors(void) {
  static char buffer[4096];
  __fa_errors(buffer, (int)sizeof buffer);
  return buffer;
}
`;

/** Imports that wait (JSPI), so a loop calling them never blocks the page. */
export const GF_SUSPENDING = Object.freeze(new Set(['gf_present', 'gf_sleep', 'usleep', 'sleep']));

// Hints for the functions models most often reach for that this runtime has no
// equivalent of — a link error that names the way forward, not just the gap.
const MISSING_HINTS = [
  [/^SDL_|^IMG_|^Mix_|^TTF_/, 'there is no SDL here; draw into your own pixel buffer and call gf_init/gf_present from <gf.h>'],
  [/^(Init|Close)Window$|^(Begin|End)Drawing$|^DrawRectangle|^IsKeyDown$/, 'there is no raylib here; use <gf.h>'],
  [/^gl[A-Z]|^glfw/, 'there is no OpenGL here; draw into your own pixel buffer and present it with gf_present'],
  [/^(initscr|endwin|getch|mvprintw|wrefresh|refresh|noecho|cbreak|nodelay|keypad|curs_set)$/, 'there is no curses here; use <gf.h> for keys and gf_text for text'],
  [/^(tcgetattr|tcsetattr|ioctl|select|poll|fcntl|kbhit)$/, 'there is no terminal raw mode here; read keys with gf_key_down / gf_key_pressed'],
  [/^(nanosleep|clock_nanosleep|SDL_Delay)$/, 'use gf_sleep(seconds) or usleep()'],
  [/^pthread_/, 'there are no threads; run everything in the main loop'],
  [/^gf_/, 'that is not a <gf.h> function — check the spelling against the header'],
  [/^audio_/, 'that is not a <forge_audio.h> function — check the spelling against the header'],
];

export function missingFunctionHint(name) {
  for (const [pattern, hint] of MISSING_HINTS) if (pattern.test(name)) return hint;
  return 'is it misspelt, defined in a .c file that was not compiled, or missing its #include?';
}

// KeyboardEvent.code → the gf key code. `code` (the physical key) rather than
// `key`, so Shift+1 is still '1' and a non-QWERTY layout keeps WASD where it is.
const CODE_TABLE = {
  Backspace: 8, Tab: 9, Enter: 13, NumpadEnter: 13, Escape: 27, Space: 32,
  ArrowLeft: 256, ArrowRight: 257, ArrowUp: 258, ArrowDown: 259,
  ShiftLeft: 260, ShiftRight: 260, ControlLeft: 261, ControlRight: 261, AltLeft: 262, AltRight: 262,
  Comma: 44, Period: 46, Slash: 47, Semicolon: 59, Quote: 39, Minus: 45, Equal: 61,
  BracketLeft: 91, BracketRight: 93, Backslash: 92, Backquote: 96,
};

export function gfKeyFromCode(code) {
  if (CODE_TABLE[code] !== undefined) return CODE_TABLE[code];
  let match = /^Key([A-Z])$/.exec(code);
  if (match) return match[1].charCodeAt(0);
  match = /^(?:Digit|Numpad)([0-9])$/.exec(code);
  if (match) return match[1].charCodeAt(0);
  return 0;
}

/** A key code as a C program passes it: lower-case letters mean their key. */
export function normalizeGfKey(key) {
  const k = Number(key) | 0;
  return k >= 97 && k <= 122 ? k - 32 : k;
}

/** Keys whose browser default (scrolling, focus moves) a running game must suppress. */
export const CAPTURED_CODES = Object.freeze(new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'Tab', 'Backspace',
]));
