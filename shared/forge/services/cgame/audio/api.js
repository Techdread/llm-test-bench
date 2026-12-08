// api — the ONE definition of <forge_audio.h>: music and sound effects for
// Game Forge C games, whatever their graphics (gf.h, raylib, SDL2/3, GLES,
// sokol) and wherever they run (xcc in the page, emscripten, desktop exports).
//
// The game names sounds; text files under data/audio/ say what they sound like
// (shared/native/audio/FORMAT.md), played by the Forge Audio Engine
// (shared/native/audio/fae.c; in the browser as fae.wasm in an AudioWorklet).
// tools/build-forge-audio.mjs writes shared/native/audio/forge_audio.h from this.

export const AUDIO_API_VERSION = 1;

export const FORGE_AUDIO_HEADER = `// forge_audio.h: music and sound effects for Game Forge C games.
// Sounds live in text files under data/audio/ (every *.txt there is loaded):
//   sfx jump: wave=square freq=260..720 hold=0.03 decay=0.16 volume=0.5
//   instrument bass: wave=triangle decay=0.1 sustain=0.8 release=0.05
//   song title / tempo 128 / pattern A / bass: C3 - . C3 G2 - . G2 / order A / end
// Works the same in the browser and in Windows/Linux exports.
#pragma once
#ifdef __cplusplus
extern "C" {
#endif

// Loads every data/audio/*.txt. Call once at start-up (after the window
// exists). Returns how many sounds and songs are defined (0 if none).
int audio_init(void);
// Defines more sounds from text in the same format (e.g. a string in code).
// Returns how many were added; problems are listed by audio_errors().
int audio_load(const char *text);

// Plays a sound effect by name (several can overlap). Unknown names are ignored.
void audio_sfx(const char *name);
// The same with volume 0..1, pitch (1 = as written, 2 = an octave up) and pan -1..1.
void audio_sfx_ex(const char *name, float volume, float pitch, float pan);

// Starts a song (looping unless it says "loop off"). Asking for the song that
// is already playing changes nothing; another song crossfades in.
void audio_music(const char *name);
void audio_music_stop(void);          // fades the song out

// Master, music and effects volume, each 0..1 (defaults 1, 0.8, 1).
void audio_volume(float master, float music, float sfx);

int audio_exists(const char *name);   // 1 if a sound or song has that name
// Problems found in the audio files ("data/audio/sfx.txt:3: error: …"), "" if none.
const char *audio_errors(void);

#ifdef __cplusplus
}
#endif
`;

/** The functions a C game may call (the xcc runtime provides them as imports). */
export const AUDIO_FUNCTIONS = Object.freeze([
  'audio_init', 'audio_load', 'audio_sfx', 'audio_sfx_ex', 'audio_music', 'audio_music_stop',
  'audio_volume', 'audio_exists', 'audio_errors',
]);

/** Where a game's sounds live. */
export const AUDIO_DIR = 'data/audio/';

/** The project's audio files, in load order: data/audio/*.txt, sorted. */
export function audioFilePaths(paths) {
  return [...paths].filter(p => p.startsWith(AUDIO_DIR) && /\.txt$/i.test(p) && !p.slice(AUDIO_DIR.length).includes('/')).sort();
}

/**
 * The sound file format, as a model is told it (and as FORMAT.md shows it).
 * Kept short enough for a prompt; the engine's own messages cover the rest.
 */
export const AUDIO_FORMAT_GUIDE = `FORGE AUDIO FORMAT (data/audio/*.txt; '#' starts a comment)

Sound effects, one line each:  sfx NAME: key=value …
Instruments for songs:          instrument NAME: key=value …
  wave=square|triangle|saw|sine|noise   (square has duty=0.5, or a sweep duty=0.5..0.125)
  freq=440 or freq=C5, a slide freq=260..720 (Hz or note names; for an instrument, freq= makes
       it a drum at a fixed pitch, otherwise the song's notes give the pitch)
  attack= hold= decay= release= seconds; sustain=0..1 (instruments: level while the note is held)
       An sfx lasts attack+hold+decay. Give sounds a shape: short attack, a hold, a decay.
  vibrato=SEMITONES@HZ (0.2@6)   arp=SEMITONES@SECONDS (jump up after a moment: coin = arp=5@0.06)
  bend=SEMITONES@SECONDS (start off-pitch and glide in)   lowpass=HZ or a sweep 3000..200
  highpass=HZ   resonance=0..0.95   volume=0..1   pan=-1..1

Songs (tracker style; each row is one step, rows=4 means four steps a beat):
  song NAME
  tempo 128
  rows 4
  pattern A
    lead:  C5 - - . G4 - C5 - | D#5 - - - D5 - C5 .
    bass:  C3 - . C3 C3 - . C3 | G#2 - . G#2 G#2 - . G#2
    drums: kick . hat . snare . hat hat | kick . hat kick snare . hat .
  pattern B
    …
  order A A B A
  loop 0            # order position to return to; "loop off" plays once (game over, victory)
  end
  A channel line is NAME: tokens. A channel named after an instrument plays its notes ("lead:",
  "lead#2:" for a second lead channel). Tokens: a note (C4, F#3, Bb5, optional :0.7 for volume),
  "-" holds, "." stops the note, a sound's name hits it (kick, snare, hat), "|" is only for reading.
  Up to 8 channels; all channels of a pattern should have the same number of rows.

Example sounds that work:
  sfx jump:    wave=square freq=260..720 hold=0.03 decay=0.16 duty=0.5..0.25 volume=0.5
  sfx coin:    wave=square freq=B5 arp=5@0.06 hold=0.06 decay=0.22 duty=0.25 volume=0.45
  sfx shoot:   wave=saw freq=1400..180 hold=0.02 decay=0.14 lowpass=6000..800 volume=0.4
  sfx explode: wave=noise freq=420..40 hold=0.05 decay=0.7 lowpass=3000..200 volume=0.8
  instrument lead:  wave=square duty=0.25 decay=0.15 sustain=0.55 release=0.08 vibrato=0.15@5.5 volume=0.42
  instrument bass:  wave=triangle decay=0.1 sustain=0.8 release=0.05 volume=0.6
  instrument kick:  wave=sine freq=150..42 hold=0.02 decay=0.2 volume=0.9
  instrument snare: wave=noise freq=2600 hold=0.01 decay=0.14 highpass=900 volume=0.45
  instrument hat:   wave=noise freq=9000 decay=0.035 highpass=6000 volume=0.22`;
