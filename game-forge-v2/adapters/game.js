import { validateProject } from '../services/validator.js';
import { buildProjectPreview } from '../services/previewAdapters.js';
import { buildCoachContext } from '../services/coachContext.js';
import { EVALUATION_CRITERIA } from '../services/projectWorkbench.js';
import { libraryBriefing, normalizeLibraryIds } from '../services/projectLibraries.js';
import { assertDomainAdapter, DOMAIN_ADAPTER_CONTRACT_VERSION } from './contract.js';
import { GF_HEADER } from '../../shared/forge/services/cgame/gfApi.js';
import {
  normalizeBuildOptions, cRuntimeFor,
} from '../../shared/forge/services/cgame/emgame/options.js';
import {
  cEmscriptenRules, cManifestLine, levelEditorRequirement, LEVEL_EDITOR_WATCH_FOR, soundRequirement, SOUND_WATCH_FOR,
} from '../../shared/forge/services/cgame/emgame/prompts.js';
import { effectiveOptions, gameOptionsRecord } from '../services/buildOptions.js';
import {
  GAMEPAD_REQUIREMENT, GAMEPAD_WATCH_FOR, QUEST_REQUIREMENT, QUEST_WATCH_FOR,
} from '../services/controlRequirements.js';
import { PLAYTEST_HOOK_REQUIREMENT, PLAYTEST_HOOK_WATCH_FOR } from '../../shared/forge/services/playtestContract.js';
import { buildVisualReferenceGuideBlock } from '../services/referenceCatalogue.js';

const WEB_SYSTEM_PROMPT = `You are an expert game engineer building a COMPLETE, PLAYABLE game as a multi-file web project inside a sandbox directory. You author the project entirely through tool calls.

RULES
- The entry point MUST be a file named "index.html" at the project root. Split logic into multiple files (e.g. index.html, styles.css, src/*.js) — do not cram everything into one file; multi-file structure is the point.
- The game must be fully SELF-CONTAINED: vanilla HTML/CSS/JS, Canvas 2D or WebGL plus only the project libraries explicitly provisioned below. Do NOT reference any external URL, CDN, network resource or Hub-relative path.
- Prefer classic <script src="..."> project scripts so the project opens directly. When a provisioned library explicitly requires ES modules, declare runtime:"module-web" and follow its exact import instructions.
- Generate any art procedurally (draw with canvas / shapes / simple sprite data) — you cannot fetch image or audio files.
- Make it actually playable: real controls, win/lose states, and the specific mechanics named in the task. Address every point in the task's "watch for" note.
- For animated canvas games, clear or paint the full drawable area every frame with non-zero dimensions so sprites never leave trails.
- For smooth grid movement, keep logical cells and rendered pixel positions separate; do not snap rendered positions to each new cell before tweening.
- For a literal maze/grid array, derive row and column counts from the array after declaring it (for example ROWS = MAZE.length and COLS = MAZE[0].length). Never loop over hard-coded dimensions that can exceed the actual data.
- If the brief requests edge/tunnel wrapping, ensure the collision map's boundary cells are passable at the wrap points.
- Write a short README.md describing controls and how to run it.
- Write a root forge-project.json manifest with schemaVersion:1, kind:"game", entry:"index.html", runtime:"static-web", build:null, run:null, an assets array, and a declaredControls array. Keep it accurate when files change.

EFFICIENCY
- Use only the tools actually offered in this request. A fresh build starts empty and may intentionally omit read_file/list_files: write the planned files directly without trying to inspect them first.
- Write each file ONCE. On revisions, use read_file only when you genuinely need existing content; reading every file after writing it is not a required finishing step.
- Tool acknowledgements and compact history summaries are status text, never source code. Never copy them into a file's content.
- Prefer one complete file-writing tool call per turn. After its success, move to the next planned file.
- For changes use edit_file instead of rewriting a whole file.
- Never repeat an identical write. Once complete, call report_done.

WORKFLOW
1. Plan the file layout. 2. Author files. 3. Call report_done as soon as the game is complete.

Keep going autonomously until the game is finished. Do not ask the user questions.`;

const nativeSystemPrompt = language => `You are an expert game engineer building a COMPLETE, PLAYABLE game as a multi-file ${language} project inside a sandbox directory. You author the project entirely through tool calls.

RULES
- Use an idiomatic multi-file structure and include a build manifest.
- Remain fully self-contained and buildable offline with the standard library.
- Implement the requested mechanics, a real game loop, and keyboard input.
- Write README.md with exact BUILD and RUN commands.
- Write forge-project.json with schemaVersion:1, kind:"game", runtime:"native", the real entry, build/run commands, assets, and declaredControls.
- Inspect existing files before focused revisions. Call report_done once complete.

Keep going autonomously until the game is finished. Do not ask questions.`;

// C games are compiled in the browser by xcc and played in the preview, so the
// prompt describes that runtime exactly: what it compiles, the one API it
// offers, and the C it does not have (no terminal, no SDL, no threads).
export const C_RUNTIME_RULES = `THE C RUNTIME (read carefully — this is not a desktop toolchain)
- The Hub compiles EVERY .c file in the project (except under tests/, tools/, examples/) with xcc, a C11 compiler that runs in the browser, and links them into one WebAssembly program. Exactly one file defines int main(void). No Makefile or build script is needed; any you write is ignored.
- Headers: <stdio.h> <stdlib.h> <string.h> <math.h> <stdint.h> <stdbool.h> <time.h> <ctype.h> <limits.h> <assert.h> <unistd.h>, plus <gf.h> below. There is NO SDL, raylib, OpenGL, curses, termios, ioctl, select, pthreads, sockets or signals. Do not include or call them.
- Graphics, input and sound go through <gf.h> only. Keep your own framebuffer (static uint32_t fb[W * H]; 0x00RRGGBB, row-major), draw into it with your own code (rects, lines, sprites from arrays, raycasting…), and call gf_present(fb) once per frame. gf_present waits for the next frame at 60 fps, so a plain loop is right:
    gf_init(W, H, "Title");
    while (running) { update(); draw(fb); if (!gf_present(fb)) break; }
  Never busy-wait or spin without calling gf_present — the page shows the game as stuck.
- Text on screen: gf_text(x, y, "SCORE 120", GF_RGB(255,255,255), 1) draws over the next presented frame (6x8 pixel cells times scale). Use snprintf to format numbers.
- Pick a modest resolution (320x240 or 400x300 is ideal; at most 1280x960); the page scales it up crisply.
- Input: gf_key_down(GF_KEY_LEFT) for held keys, gf_key_pressed('Z') for one-shot presses (letters are uppercase 'A'..'Z'). Support arrow keys AND WASD for movement, and Enter or Space to start.
- printf/fprintf(stderr) go to a console under the game — use them for diagnostics, not as the display. fopen works for read-only project files by relative path (e.g. "data/level1.txt"); anything you write lasts only until restart.
- Notes on this compiler: long is 32-bit (use long long / int64_t for big values); float maths functions (sinf, sqrtf, …) and usleep/sleep are provided; keep big arrays static, not on the stack.
- Randomness: rand() with srand((unsigned)time(NULL)) is fine.

THE COMPLETE <gf.h> HEADER (already available; never write your own gf.h):
${GF_HEADER}`;

const C_SYSTEM_PROMPT = `You are an expert game engineer building a COMPLETE, PLAYABLE game in C, as a multi-file project inside a sandbox directory. You author the project entirely through tool calls. The game is compiled and played in the browser, in the preview beside this conversation.

${C_RUNTIME_RULES}

RULES
- Split the game into several .c/.h files (e.g. src/main.c, src/game.c, src/game.h, src/render.c, src/render.h, src/level.c) — multi-file structure is the point. Declare shared functions in headers; define each function in exactly one .c file; mark file-local helpers static.
- Generate all art in code (shapes, sprite bitmaps as arrays, palettes). Level data may live in text files under data/.
- Make it actually playable: a title screen, real controls, the specific mechanics named in the task, score/lives or progress shown with gf_text, win/lose states and restart. Address every point in the task's "watch for" note.
- Clear or repaint the whole framebuffer every frame.
- Write a short README.md with the controls.
- Write a root forge-project.json manifest: {"schemaVersion":1, "kind":"game", "entry":"src/main.c", "runtime":"c-wasm", "build":null, "run":null, "assets":[data files you read], "declaredControls":[...]}. Use the real path of the file holding main().

EFFICIENCY
- Use only the tools actually offered in this request. Write each file ONCE; for changes use edit_file instead of rewriting a whole file.
- If run_project is offered, call it once the files are written: it compiles the project exactly as the preview does, runs it headless with no input and then with scripted input, and reports compile errors with file:line, crashes, the text you drew, whether input changed the screen, and a luma sketch of the last frame. Fix what it reports, run it again, then call report_done.
- Tool acknowledgements and compact history summaries are status text, never source code. Never copy them into a file.

Keep going autonomously until the game is finished. Do not ask the user questions.`;

// A C game that links real libraries (raylib, SDL2, SDL3, GLFW + GLES3, a UI
// library) is compiled by the Hub's emsdk instead of xcc: same structure rules,
// the runtime section comes from the chosen options (emgame/prompts.js).
const cEmscriptenSystemPrompt = options => `You are an expert game engineer building a COMPLETE, PLAYABLE game in C, as a multi-file project inside a sandbox directory. You author the project entirely through tool calls. The game is compiled by the Hub and played in the browser, in the preview beside this conversation.

${cEmscriptenRules(options)}

RULES
- Split the game into several .c/.h files (e.g. src/main.c, src/game.c, src/game.h, src/render.c, src/render.h, src/level.c) — multi-file structure is the point. Declare shared functions in headers; define each function in exactly one .c file; mark file-local helpers static. A single-header library's IMPLEMENTATION define goes in exactly one .c file.
- Make it actually playable: a title screen, real controls, the specific mechanics named in the task, score/lives or progress on screen, win/lose states and restart. Address every point in the task's "watch for" note.
- Clear or repaint the whole screen every frame.
- Write a short README.md with the controls and which libraries the game uses.
- Write a root forge-project.json manifest: ${cManifestLine(options)}.

EFFICIENCY
- Use only the tools actually offered in this request. Write each file ONCE; for changes use edit_file instead of rewriting a whole file.
- If run_project is offered, call it once the files are written: it compiles the project exactly as the preview does (reporting errors with file:line), starts it in a hidden page, presses keys and clicks, and reports crashes, a frozen loop, console output, whether the screen changed, and a luma sketch of the last frame. Fix what it reports, run it again, then call report_done.
- Tool acknowledgements and compact history summaries are status text, never source code. Never copy them into a file.

Keep going autonomously until the game is finished. Do not ask the user questions.`;

const cOptions = task => normalizeBuildOptions(task?.buildOptions);
const usesEmscripten = task => isCStack(task) && cRuntimeFor(cOptions(task)) === 'c-emscripten';

const IMAGE_ASSETS_ADDENDUM = `

IMAGE ASSETS
- generate_image is available for a few key local sprites/backgrounds/tiles.
- Reference generated files by project-relative path and wait for image loading.
- Prefer procedural drawing for incidental art and UI.`;

const STACK_LANGUAGE = {
  c: 'C', cpp: 'C++', 'c++': 'C++', rust: 'Rust', go: 'Go',
  python: 'Python', py: 'Python', java: 'Java', zig: 'Zig',
};

const GAME_CAPABILITY_POLICIES = Object.freeze({
  'project.file.write': { permission: 'project-write', timeoutMs: 10_000, audited: true },
  'project.file.edit': { permission: 'project-write', timeoutMs: 10_000, audited: true },
  'project.file.read': { permission: 'project-read', timeoutMs: 10_000, audited: true },
  'project.file.list': { permission: 'project-read', timeoutMs: 10_000, audited: true },
  'media.image.generate': { permission: 'media-generation', timeoutMs: 180_000, audited: true },
  'workflow.complete': { permission: 'run-control', timeoutMs: 5_000, audited: true },
  // A C game's run_project: one compile plus two headless runs, each run in its
  // own worker with a 30 s ceiling.
  'project.run': { permission: 'project-run', timeoutMs: 120_000, audited: true },
});

const isCStack = task => String(task?.targetStack || '').toLowerCase() === 'c';

function gameBuildTask(task, { backend = 'model' } = {}) {
  const libraries = normalizeLibraryIds(task.libraries);
  const options = effectiveOptions(task);
  // The level editor and the rest are build options, not part of the frozen brief: the
  // brief text stays as published and the requirements ride alongside it.
  const watchFor = [task.watchFor || 'Make it genuinely playable.', options.levelEditor ? LEVEL_EDITOR_WATCH_FOR : '',
    options.sound ? SOUND_WATCH_FOR : '', options.gamepad ? GAMEPAD_WATCH_FOR : '', options.quest ? QUEST_WATCH_FOR : '',
    task.playtestHook && !isCStack(task) ? PLAYTEST_HOOK_WATCH_FOR : ''].filter(Boolean).join(' ');
  const editor = (options.levelEditor ? `\n\n${levelEditorRequirement(task.targetStack || 'web')}` : '')
    + (options.sound ? `\n\n${soundRequirement(task.targetStack || 'web')}` : '')
    + (options.gamepad ? `\n\n${GAMEPAD_REQUIREMENT}` : '')
    + (options.quest ? `\n\n${QUEST_REQUIREMENT}` : '')
    + (task.playtestHook && !isCStack(task) ? `\n\n${PLAYTEST_HOOK_REQUIREMENT}` : '');
  const visualGuide = Array.isArray(task.referenceGuides) && task.referenceGuides.length
    ? `\n\n${buildVisualReferenceGuideBlock(task.referenceGuides, { backend })}`
    : '';
  // The published C briefs say "through <gf.h>"; a build with another graphics
  // API says plainly that the choice replaces it for this run.
  const cLibraries = isCStack(task) && usesEmscripten(task)
    ? `\n\n[C libraries] Build it with graphics "${options.graphics}" and UI library "${options.ui}" exactly as described in your instructions.${
      options.graphics !== 'gf' ? ' This build uses that graphics API INSTEAD of <gf.h>: wherever the brief mentions <gf.h>, gf_present, gf_text or its framebuffer, use the equivalent from your instructions. Everything else in the brief (mechanics, levels in data files, controls) stands.' : ''}${
      options.ui !== 'none' ? ' Use the UI library for the menus, HUD, settings and (if any) editor panels, not just one button.' : ''}`
    : '';
  return `${task.prompt}${editor}${visualGuide}${cLibraries}\n\n[Acceptance / watch for] ${watchFor}${
    libraries.length
      ? `\n\nProvisioned project libraries: ${libraries.join(', ')}. They already exist in the project; use the exact paths in your instructions.`
      : ''
  }\n\nBuild it now as a multi-file project. Follow the target stack described in your instructions.`;
}

export const GAME_PROMPT_SCHEMA = {
  schemaVersion: 1,
  required: ['id', 'title', 'prompt'],
  fields: {
    id: { type: 'string' },
    title: { type: 'string' },
    prompt: { type: 'string' },
    era: { type: 'string', default: 'Custom' },
    targetStack: { type: 'string', default: 'web' },
    tags: { type: 'array', items: 'string', default: [] },
    category: { type: 'string', default: 'uncategorized' },
    subcategory: { type: 'string', default: '' },
    collections: { type: 'array', items: 'string', default: [] },
    libraries: { type: 'array', items: 'string', default: [] },
    watchFor: { type: 'string', default: '' },
    authoring: { type: 'object', default: { source: 'human' } },
  },
};

export const GAME_ADAPTER = assertDomainAdapter({
  contractVersion: DOMAIN_ADAPTER_CONTRACT_VERSION,
  id: 'game',
  title: 'Game Forge',
  artifactLabel: 'game',
  promptSchema: GAME_PROMPT_SCHEMA,
  capabilityPolicies: GAME_CAPABILITY_POLICIES,
  systemPromptForTask(task, { imageAssets = false } = {}) {
    const stack = String(task?.targetStack || 'web').toLowerCase();
    const base = stack === 'web' || !stack
      ? WEB_SYSTEM_PROMPT
      : stack === 'c' ? (usesEmscripten(task) ? cEmscriptenSystemPrompt(cOptions(task)) : C_SYSTEM_PROMPT)
        : nativeSystemPrompt(STACK_LANGUAGE[stack] || stack.toUpperCase());
    // generate_image writes PNGs a C program has no decoder for.
    const withImages = imageAssets && stack !== 'c' ? base + IMAGE_ASSETS_ADDENDUM : base;
    const briefing = stack === 'web' || !stack ? libraryBriefing(task?.libraries) : '';
    return briefing ? `${withImages}\n\n${briefing}` : withImages;
  },
  buildTask(task) {
    return gameBuildTask(task);
  },
  snapshotTask(task) {
    return {
      id: task.id,
      version: task.promptVersion || 1,
      title: task.title,
      prompt: task.prompt,
      ...(task.originalPrompt !== undefined ? {
        originalPrompt: task.originalPrompt,
        specAdditions: (task.specAdditions || []).map(item => ({ ...item })),
      } : {}),
      era: task.era || '',
      watchFor: task.watchFor || '',
      targetStack: task.targetStack || 'web',
      libraries: normalizeLibraryIds(task.libraries),
      buildOptions: gameOptionsRecord(task),
      tags: [...(task.tags || [])],
      category: task.category || 'uncategorized',
      subcategory: task.subcategory || '',
      collections: [...(task.collections || [])],
      authoring: task.authoring ? { ...task.authoring } : { source: 'human' },
      ...(task.basedOn ? { basedOn: task.basedOn } : {}),
    };
  },
  metadataForTask(task, { artifactSlug }) {
    return {
      gameId: task.id,
      gameTitle: task.title,
      gameSlug: artifactSlug,
      era: task.era || '',
      targetStack: task.targetStack || 'web',
      libraries: normalizeLibraryIds(task.libraries),
      buildOptions: gameOptionsRecord(task),
      category: task.category || 'uncategorized',
      subcategory: task.subcategory || '',
      collections: [...(task.collections || [])],
      prompt: task.prompt,
      ...(task.originalPrompt !== undefined ? {
        originalPrompt: task.originalPrompt,
        specAdditions: (task.specAdditions || []).map(item => ({ ...item })),
      } : {}),
      promptVersion: task.promptVersion || 1,
      watchFor: task.watchFor || '',
      ...(task.basedOn ? { basedOn: task.basedOn } : {}),
      ...(Array.isArray(task.referenceGuides) && task.referenceGuides.length
        ? { referenceImages: task.referenceGuides.map(ref => ({ ...ref })) }
        : {}),
      // Denormalised from the prompt's derivation so the Matrix can place a run
      // in its (game, lane) cell without reopening the prompt library — which a
      // run must survive without anyway, since prompts can be hidden or edited
      // long after the run that used them (spec 327).
      variantOf: task.derivation?.laneId ? task.derivation.parentPromptId || null : null,
      laneId: task.derivation?.laneId || null,
      variantMode: task.derivation?.variantMode || null,
    };
  },
  externalAgentTask(task, { revisionTask = '' } = {}) {
    const web = String(task?.targetStack || 'web').toLowerCase() === 'web';
    const stackLine = web
      ? 'Build a complete, playable, portable multi-file web project with root index.html and forge-project.json. Use vanilla HTML/CSS/JS with no network dependencies.'
      : usesEmscripten(task)
        ? `Build a complete, playable multi-file C game with README.md and forge-project.json ${cManifestLine(cOptions(task))}. The Hub compiles it with its own emscripten and the libraries below and plays it in the browser, so follow these rules exactly:\n\n${cEmscriptenRules(cOptions(task))}\n\nNever download, vendor or copy the library sources or headers into the project: the Hub supplies them. You may syntax-check locally if you have emcc, but the Hub's build is the target.`
      : isCStack(task)
        ? `Build a complete, playable multi-file C game with README.md and forge-project.json (runtime "c-wasm", entry = the file with main()). It is compiled and played in the browser by the Hub, not by a local compiler, so follow these rules exactly:\n\n${C_RUNTIME_RULES}\n\nYou may syntax-check with a local compiler if you have one, but the browser runtime above is the target; never vendor SDL or any library.`
        : `Build a complete portable ${String(task?.targetStack || '').toUpperCase()} project with README, build/run commands, and forge-project.json runtime "native".`;
    const directoryState = revisionTask
      ? 'The current directory is copied from a saved run. Inspect and revise existing files; preserve working features.'
      : normalizeLibraryIds(task.libraries).length
        ? 'The current directory contains only the forge-provisioned library files described below; everything else is yours to write.'
        : 'The current directory is empty.';
    return `${directoryState} ${stackLine} Work only inside the current directory.\n\n${gameBuildTask(task, { backend: 'agent' })}${revisionTask ? `\n\n${revisionTask}` : ''}`;
  },
  capabilitiesForTask(task, { imageAssets = false, revision = false } = {}) {
    return [
      ...(revision ? ['project.file.read', 'project.file.list'] : []),
      'project.file.write',
      'project.file.edit',
      ...(imageAssets && !isCStack(task) ? ['media.image.generate'] : []),
      // A C game can be compiled and run headless, so the model can read its
      // own compiler errors and see whether the game draws and responds.
      ...(isCStack(task) ? ['project.run'] : []),
      'workflow.complete',
    ];
  },
  async projectRunner(projectHandle, options = {}) {
    // Run what the manifest declares (a model may not have written it yet, so
    // fall back to the task's options).
    const { readProjectManifest } = await import('../services/previewAdapters.js');
    const info = await readProjectManifest(projectHandle, { stack: 'c' }).catch(() => null);
    const runtime = info?.exists && info.declaredRuntime ? info.manifest.runtime : cRuntimeFor(options.task?.buildOptions);
    if (runtime === 'c-emscripten') {
      const { runEmGameForAgent } = await import('../../shared/forge/services/cgame/emgame/check.js');
      return runEmGameForAgent(projectHandle);
    }
    const { runCGameForAgent } = await import('../../shared/forge/services/cgame/client.js');
    return runCGameForAgent(projectHandle, options);
  },
  preview(projectHandle, options) {
    return buildProjectPreview(projectHandle, options);
  },
  validator(params) {
    return validateProject(params);
  },
  evaluator: 'rubric',
  evaluationRubric: EVALUATION_CRITERIA,
  coachContext(params) {
    return buildCoachContext(params);
  },
  coachSystemPrompt: 'You are a game-development reviewer. Ground every claim in the attached project, validation evidence, mechanics brief, and trace. Be concrete about playability, feel, bugs, and focused fixes.',
});
