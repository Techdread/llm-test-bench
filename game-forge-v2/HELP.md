# Game Forge V2 — Help

Game Forge V2 fuses the **Prompt Gallery** (a curated library of build prompts you can
run and compare) with the **Tool Calling Lab** (an agentic loop that writes real
files). Here the model builds a **complete, multi-file game project** — then you run,
rate, and compare the results.

## The demo

The top of the **Library** has a finished game to play: a survivors-style arena built by Claude Opus 5 through Claude Code from the brief shown on the card. **Play** opens it full-window, with its prompt beside it; close the player to come back. Then pick a brief, choose a model and press **Build** to make your own. The **×** hides the card, and it stays hidden.

## Setup

1. Pick a provider/model. Every in-app model build uses the multi-file tool
   workflow. Use the model dropdown; the gear opens provider settings.
2. Connect a **data root** (folder icon). Every build is written to disk under
   `<root>/game-forge-v2/projects/<game>/<runId>/` — nothing is ever overwritten.
   New run folders begin with the local start date and time (`YYYY-MM-DD_HH-mm-ss`),
   keep their unique run ID, and end with a short model name (or the CLI agent
   plus `default` when no model was selected). Existing folders still open normally.
3. Open **Budgets** before a build if you want to change the hard limits for
   turns, agent time, idle time, files, bytes, images, tokens, cost, or native
   validation.

## Library

- Browse 415 curated game prompts, from 1980 arcade classics to modern indies,
  each under the real name of the game it is based on.
- Pick one of 17 **genres** along the top, then a **subgenre** from the row that
  opens below it: Racing splits into arcade racer, combat and kart, futuristic,
  circuit, and top-down. Clicking the genre on a card jumps to that subgenre.
- Filters for **platform** (normal screen or VR headset), collection, target
  stack, tag, **library** and **kind** (originals only, variants only, or both)
  work together with the genre and with search, so "every Three.js variant" or
  "every VR racing game" is two clicks.
- Every prompt has one genre and one subgenre from a fixed list, kept in
  `data/categories.json` (with a copy in `services/promptGenres.js`; change both).
  In **New prompt**, leave either on **Choose for me** to have it picked by the drafter
  or from the tags. Prompts you saved under the older categories are shown under the new
  genres, and your saved file is not rewritten.
- Each card shows the target stack and a **"watch for"** note — the mechanics a lazy
  implementation tends to skip.
- **New prompt** adds your own. Custom prompts and visibility state are kept in
  the connected data root; older browser-only prompts migrate automatically.
- Use the pencil on **any** card to **Save new version**. Editing a curated seed
  adopts it into your library: the curated wording becomes version 1 and your
  change lands on top as version 2, so `data/library.json` in the repository is
  never rewritten and the original is always recoverable from the version list.
  Earlier versions stay in the library document, and every run pins the exact
  version and prompt text it used.
- The bin icon **hides** a prompt; it never deletes one. Every version stays on
  disk, a bar above the grid lists what is hidden, and one click restores it —
  hiding a prompt with variants leaves the variants reachable in the meantime.
- **Add games with another AI.** Press **AI guide** to download a guide that
  holds the format, the genre list, two finished examples and every title you
  already have. Give it to any AI with the games you want, save its answer as a
  `.json` file, and press **Import** (you can pick several files). Each game is
  checked: good ones are added, and any that are not are listed with the reason,
  which you can paste back to the AI. A game you already have is never replaced.
- **Import / Export** moves the complete custom library, including versions and
  hidden state, as a portable JSON file. Curated seeds are never modified.
- **Guided prompt wizard** is the default because you do not need to understand
  prompt engineering. Describe the game in plain English, choose who should
  draft it, then review ordinary editable fields before saving.
- Drafter choices include the local **Claude Code**, **Codex**, and
  **Antigravity** CLIs, with a searchable optional CLI-model field. Agent jobs
  use the path-jailed local bridge, a short budget, and append-only
  `<data-root>/game-forge-v2/prompt-drafts/` request/response records.
- **Provider / local model** opens the suite's searchable model selector,
  including LM Studio, Unsloth Studio, Lemonade, any OpenAI-compatible endpoint,
  OpenRouter, and custom model IDs. This drafting choice remains independent from the model used to build
  the game.
- **Full editor** retains the advanced **Draft**, **Improve**, **Review**, and
  **Watch-for** operations plus partial-field application.
- AI-authored versions record the provider, model, operation, timestamp, and
  applied scope. The card receives an AI badge and the same provenance is
  copied into every run's immutable prompt snapshot.
- Clicking outside the prompt dialog deliberately does nothing. Use Cancel or
  the close button, so an accidental backdrop click cannot discard the idea.
- A card that has been built carries a **run count** badge. It shows that prompt's
  own runs; a prompt with variants shows `4+2`, meaning four of its own and two
  more across its lanes — variants build into their own folders, so the two
  numbers are never added together. Click the badge to open that game in **Runs**.
  Lane rows in the variant strip carry their own counts.
- Hit **Build** to load a game into the Build view.

### Prompt levels: Sketch, Brief, Design doc

Some games come in three levels of detail, chosen with the switch on the card:

- **Sketch:** the short library prompt, the mechanics in a paragraph.
- **Brief:** about a dozen numbered requirements, each of which must be visible
  on screen, covering one finished slice of the game (for example one maze, with
  levels that get harder), plus art direction, sound, screens, controls and a
  **Done when** list. Tuning numbers go in a config file.
- **Design doc:** a full design document with every number (difficulty and
  timing tables), all the content (every maze or level), art and sound specs,
  the file layout, a **build order** where each stage leaves a playable game,
  and numbered **acceptance tests**.

Brief and Design doc describe an **original game** in the same genre, with its
own world, characters, art and levels, inspired by the library game. So they
have their own titles and build into their own run folders. Ten games have
levels so far:

| Library game | Brief and Design doc |
|---|---|
| Pac-Man | Lantern Burrow |
| After Burner | Kestrel Rush |
| Sonic the Hedgehog | Rollick |
| Diablo | Emberdeep |
| Hades | Undertide |
| Dragon's Lair | Clockwork Keep |
| Dune II | Saltwind |
| Doom (Web) | Coldiron Station |
| Myst | Lumen Isle (built with three.js) |
| StarCraft | Riftfall |

Where a level hands the model data, such as mazes, sector maps, platformer
stages, strategy maps, scene timings, adventure node graphs or boon tables,
Game Forge's tests check it, so a level is never impossible to finish. Smaller
models do better with more detail and a fixed scope; the build order means a model that
runs out of budget still leaves a working game. Levels live in `data/levels/`:
`index.json` lists them, and each level is a Markdown file. Editing a level with
the pencil saves your version in your library; it still shows in the card's
switch.

### Project libraries

The prompt editor and guided wizard can choose one engine/renderer, one
physics library and one audio library. Available foundations include p5,
Phaser, PixiJS, Three.js, Babylon.js, PlayCanvas, KAPLAY, Kontra and melonJS,
with Matter.js, Planck or Rapier physics and Tone.js or Howler audio. Choose
**None / Vanilla Canvas** when a dependency would add more weight than value.

Selections are version-pinned and portable. Before a build starts, Game Forge
copies the verified files into that run's own `lib/` folder; it never gives a
generated game a `shared/lib` or CDN dependency. File sizes and SHA-256 hashes
are checked before and after generation, and the model is not allowed to
rewrite Forge-owned runtime files. A conflict stops preparation with a clear
failure. The selected versions and integrity evidence are preserved in the
prompt snapshot, run metadata and trace.

The **Brief & libraries** button on the Build screen keeps the technical choice
and the written brief together. You can edit the title, prompt and watch-for
notes directly. **Adapt brief uses the backend and model selected on the Build
screen**: Claude Code, Codex or Antigravity use their CLI model (including CLI
default), while In-app model uses the provider model selected in the toolbar.
After changing libraries, **Adapt brief** offers two AI modes:
**Preserve concept** integrates the runtime without changing the presentation,
while **Transform concept** may make a larger change such as turning a
sprite-based game into a Three.js 3D scene. An optional intent box makes that
choice explicit.

Review the field-level before/after diff, then choose **Use for this run**,
**Save as variant**, or—for a custom prompt—**Save new version**. Variants are
append-only child prompts containing a complete resolved snapshot plus parent,
library-change and model provenance. Curated seeds remain immutable. Revisions
inherit their source brief and libraries so a repair or fork cannot silently
switch its runtime.

Classic-script and ES-module profiles are both supported. The in-app preview
handles acyclic static relative module imports; workers, runtime fetches,
`import.meta` assets and cyclic module graphs require serving the exported
project locally.

## VR games for Quest 3

Choose **VR headset (Quest 3)** in the Library's Platform filter, or **Quest 3
Browser VR** in the Collection filter. VR games also appear under their own
genre: VR racing is in Racing. The collection has 17 build briefs: archery,
underwater submersible exploration, a Beat Saber-inspired rhythm game, an
Elite-inspired space cockpit, lunar landing, car racing, flight simulation,
tabletop city building, and nine more games to discover.
The Platform filter also includes the existing Half-Life: Alyx brief.

These are prompts for generating games. Each selects the portable Three.js
runtime and asks for immersive WebXR, Quest Touch controller input, menus you
can use inside the headset, comfort settings, and a keyboard/mouse desktop
mode. Build a brief as usual, then playtest the generated result; inclusion in
this list does not certify a model's output on a headset.

Open the generated game's **index.html** on Quest Browser from a trusted
**HTTPS** address, then press **Enter VR** and accept the browser's request.
An ordinary `http://192.168.…` LAN address is not a secure context for immersive
VR. Export the project and serve the complete folder, including `lib/`, to
keep it portable. No native Quest application or PC VR streaming is required
by these briefs.

Desktop Preview is useful for checking the basic game loop. For a headset
test, prefer the game in its own tab; if using **Open in new tab** from Preview,
keep Forge open while its temporary preview URLs are in use. If Enter VR is
unavailable, check HTTPS, headset/browser support and permissions. Test both
controllers, in-world pause/restart, seated height and exiting/re-entering VR.

The rhythm game uses original synthesised music and artwork; it is inspired
by Beat Saber's mechanics, not the commercial game or its song catalogue.
The cockpit game similarly uses its own world and assets.

## Library variants and lanes

One prompt, built several times against different provisioned libraries, so the effect of
the library on the resulting game is visible rather than guessed at.

- A **lane** is a named library set — *Vanilla Canvas*, *Phaser*, *Three.js 3D*,
  *Phaser + Howler*. Thirteen ship in `data/lanes.json`; your own live beside the prompt
  library in the data root and are hidden rather than deleted. A lane is validated by the
  same rules as any library choice, so it can never name two engines.
- **Vanilla Canvas is a lane like any other**, not "the original". A baseline you cannot
  place in the grid is a baseline you cannot compare against.
- **Create variants** in the Library derives one prompt per (game × lane). Pick the games
  from the current filter, pick the lanes, pick how the text is produced, and the preview
  tells you the grid size and how many model calls it will cost before you spend anything.

Three ways to produce the variant's text, and they answer different questions:

| Mode | What happens | Cost |
| --- | --- | --- |
| **Held constant** | The prompt text is copied **byte for byte**; only the provisioned library changes. The library's own constraints still reach the build, because they are injected into the build task rather than the prompt. | Free — no model is called |
| **Adapted · preserve** | The brief is rewritten to use the library while keeping the concept, genre and presentation intent. | One model call per cell |
| **Adapted · transform** | The brief may change presentation substantially — a sprite game can become a 3D scene. Needed for a 2D-worded brief on a 3D lane. | One model call per cell |

**Held constant is the controlled comparison** — the one mode where the library really is
the only thing that changed. The adapted modes trade that comparability for a brief the
library can be good at. Leave Mode on *Each lane's default* and 2D lanes preserve while 3D
lanes transform.

Variants are ordinary prompts, so they build from the Build screen and through Batch with
no special handling, and each lane gets its own runs folder. In the Library they collapse
under their parent behind a **⑂ N lanes** chip, so the grid keeps its 127 cards; the
**Lane** filter flattens to a single lane across every game ("show me everything built on
Phaser"), and **Variants as cards** restores a flat list.

Re-running a sweep over cells that already exist **adds a new prompt version** rather than
a second prompt — the earlier text stays readable, and ids are deterministic
(`variant-<game>--<lane>`), so a sweep can never duplicate a cell. Every sweep leaves an
append-only record in `<data-root>/game-forge-v2/library/variant-sweeps/`, and every
adapted cell also leaves its request and response in `brief-reconciliations/`.

## Matrix

The **Matrix** tab is the payoff: games down the side, lanes across the top, each cell
showing that pair's best run — its screenshot, status, and one metric you choose (rubric,
files, turns, time or cost). An empty cell offers **Build**; a row opens up to six lanes
side by side with live previews. Runs made before variants existed sit in a **Base prompt**
column and are never attributed to a lane.

Read it carefully, because it will otherwise imply more rigour than it has:

- **One run per cell proves nothing.** Nondeterminism between two runs of the same cell is
  routinely larger than the difference between two lanes. Cells show their run count and a
  single-run cell is labelled **provisional**.
- **Only held-constant cells are a controlled comparison.** An adapted variant differs from
  its parent in prompt text *as well as* library.
- **Fewer turns is not better.** Phaser supplies scenes, input and physics, so it finishes
  in fewer turns than Kontra by construction. That measures the library's scope, not the
  model's competence.
- **The rubric is LLM-judged** — a consistent reader, not an objective one, and it has no
  way to feel whether a game is fun.

The Matrix is an instrument for noticing differences worth looking at by hand. It is not a
benchmark table and is deliberately not styled as one.

## Batch builds

Open **Batch** to build selected games one after another with the current in-app model or a local CLI agent (Claude Code, Codex, Antigravity and the others). A CLI batch can optionally name a CLI model; leave it empty to use that CLI’s default. Every game remains an independent append-only run with its own trace, budgets and validation evidence. **Add to every game** asks each game in the batch for a level editor, music and sound, gamepad or Quest 3 controls; it starts as your Build ticks, and the batch keeps its own choice when resumed. **Skip existing** matches the complete executor identity, and only skips a game whose earlier run was asked for the same add-ons. CLI batches require the Hub’s `serve.py` agent bridge.

The batch starts in the **Batches** tab and keeps running whichever tab you are on. The tab shows its progress (`▶ 12/40`), and so does the browser tab title.

- **Review at any time.** Every batch is saved to `game-forge-v2/batches/<id>/batch.json` and updated after every game, so it is still there after a reload or days later. Each row shows the game’s status, screenshot, files, time, cost and error. **Open** (or **Watch** for the game being built) jumps to that exact run in Runs.
- **Pause after this game** lets the game in flight finish, then stops. **Stop now** cancels the game in flight; Resume builds it again.
- **Usage / credit limits pause the batch.** When a CLI prints its usage-limit notice, or the provider answers out of credits / rate limited (HTTP 402 or 429), the batch pauses. It does not mark every remaining game as failed. The banner says what was detected and, when the message gave one, when the limit resets. Tick **Resume automatically** to have it carry on at the reset time, or on a 15 → 30 → 60 minute backoff when no time was given. Otherwise press **Resume** once you have topped up.
- **A local decision model reads the wordings the detector doesn’t know.** When a CLI game fails (or writes nothing) and no known limit notice matched, the hub asks its decision service why the run ended: usage limit, out of credit, rate limited, signed out, or a real failure. It uses d3-mini on this machine first, then an LM Studio model. A limit pauses the batch as above. **Out of credit** and **signed out** never auto-resume: top up or sign the CLI in, then press **Resume**. The banner names the model and how sure it was. Every decision is kept in `_decisions/` in the data folder. With the service off, batches behave as before. Setup: `tools/decision-service/README.md`.
- **Empty failures in a row pause it too.** An account that is out of credit, logged out or rate limited in words the detector doesn’t know usually fails every game instantly without writing a file. After 3 such failures in a row (set in the New batch dialog; 0 = off) the batch pauses, and Resume retries those games.
- **Bridge down.** If `serve.py` stops answering, the batch pauses instead of failing the rest. Restart the hub, then Resume.
- **Page closed mid-batch.** The batch shows as *interrupted*. Resume carries on. A CLI run that kept going (or finished) on the bridge is picked up and completed, not started again.
- **HTML ZIP (N)** downloads every game the batch built, each as its own named
  HTML file, in one ZIP. It works the same as **Download all as HTML ZIP** in Runs.
- **Retry the failures.** **Retry N that need it** rebuilds every failed, limited, cancelled or interrupted game. The ↻ button on a row rebuilds just that game. A retry is a new run: earlier runs are kept, and the row shows `×2`, `×3`… with each attempt’s outcome on hover.

Limit detection reads each CLI’s wording, which changes between releases. The signatures are best guesses until a real sample confirms them, which is why the empty-failure guard exists as a backstop.

## Build

- Every in-app build is a real **multi-file tool build**. The model writes the
  entry point, separate source/style files, `README.md`, and
  `forge-project.json`. **Hard stop** ends the current run immediately: the
  in-flight model request is aborted at the socket rather than waited out, and
  everything already written to the project is kept.
- **Pause / Resume.** Next to Hard stop, **Pause** parks the run *without losing
  anything*, and **Resume** carries on from exactly where it stopped. It is the
  button for "I want to read the trace before it writes another file", or "stop
  spending tokens for ten minutes", when a hard stop would be too final.
  - For an **in-app model build** the pause is cooperative, like the Prompt
    Gallery's batch runner: the call or tool already in flight is allowed to
    finish, and the build then parks at the next safe boundary — between two
    tool calls, or before the next model turn. The banner says *Pausing…* while
    it is still finishing, and *Paused* (with the tool or turn it is about to
    run next) once nothing is running at all. No new model call is made until
    you press Resume.
  - For an **external CLI agent** the bridge suspends the agent's whole process
    tree with a job-control signal. The agent keeps its context, its files, and
    its place in the task — it is frozen mid-instruction, not stopped — and
    continues on Resume. This needs a `serve.py` new enough to advertise it; if
    the bridge is older, no Pause button is offered rather than one that cannot
    work. A caveat: a request the agent had in flight to its model provider can
    be dropped by that provider while the process is stopped, and the CLI then
    retries or errors on resume, exactly as it would after any network stall.
  - Paused time is not charged to the run: the trace's elapsed figure excludes
    it (`pausedMs` records how long it was parked), and a suspended agent's idle
    and total-time budgets are held while it sleeps. Every other budget still
    applies. Pause is per run — a second build started while this one is parked
    keeps generating — and a **Hard stop** on a paused run always works: the
    process is continued first, then stopped. Starting another build while one
    is parked releases the parked one first, since the Pause button follows the
    run on screen and a frozen run with no button left is worse than a resumed
    one.
- Fresh builds deliberately offer only writing/editing/completion tools. Because
  the directory starts empty, withholding `read_file` and `list_files` prevents
  small local models from wasting turns inspecting files they just created.
  Revisions receive both read tools because they must inspect the copied parent.
- `write_file` is create-only during a build. An existing path is preserved and
  the model is directed to use a targeted `edit_file` call, preventing overwrite
  loops from repeatedly destroying otherwise-good files.
- Older tool turns are compacted into status summaries without modifying the
  original tool arguments. The newest turn remains verbatim. This avoids both
  context overflow and the local-model failure where a placeholder such as
  “1.2 KB written” gets copied into the next source file.
- If a model emits prose instead of a tool call, Game Forge gives it two bounded
  retries with the exact missing project evidence. A premature `report_done` is
  rejected until the manifest, entry point, README, and at least one separate
  source/style file exist. Conversely, a complete project can finish even when
  the model forgets the final `report_done` call.
- Tool-capable local requests require a tool choice at the API layer. Fresh
  builds also finish as soon as the host verifies every declared manifest asset
  and the required multi-file evidence, avoiding a wasteful final model turn.
- Common local-model argument aliases such as `file_path` are accepted, fenced
  JSON and trailing commas are repaired conservatively, and an omitted
  `list_files.path` means the project root. Failed calls receive a focused retry
  instruction instead of encouraging a complete rewrite.
- The active domain adapter grants only the capabilities needed for this build.
  Every tool call records its permission, timeout, outcome, duration, and a
  bounded argument summary in `capability-audit.json`.
- **Loop detection.** Smaller local models often get stuck re-writing the same files
  instead of finishing. The build watches for this: a turn that only re-writes files
  with identical content (or churns one file endlessly) counts as "no progress". After
  a couple of unproductive turns the model gets one nudge to finish or make a real
  change; if it keeps spinning the build stops early and says so — rather than burning
  the whole turn budget. The **turn cap** is now just a safety net, not the main limit.
  Unproductive turns are badged **no progress** in the trace, and the telemetry row
  shows how many **redundant** rewrites happened.
- **Watching a CLI agent work.** Claude Code and Grok stream their partial output, so
  the agent panel shows a live row of the text, reasoning or file contents being
  written right now, growing token by token. It is replaced by the ordinary trace row
  the moment the block completes, and it is never written to `trace.jsonl`. When the
  agent is thinking rather than writing, the row shows the thinking-token count
  instead — extended thinking usually arrives redacted, so the count is the only
  progress there is, and a five-minute think looks like work rather than a hang.
  Codex and Antigravity report per-item, so they have no live row.
- **Heal a failed run.** When validation fails (or passes with warnings) and the run
  actually wrote files, the status row grows a **Heal** button. One click copies the
  project into a brand-new run and hands the backend the failures the validator recorded,
  so it repairs rather than rebuilds. **The failed run is never modified** — its files,
  trace and evidence stay exactly as they were, so a heal that makes things worse costs
  you nothing. Heal again on the result to chain attempts. The Runs view's **Fix preview**
  does the same thing when you want to add your own guidance first.
- **Reading the trace.** Each turn is a collapsible row. Expand it to see the model's
  text plus, for every tool call, the full **Arguments** it sent and the **Result**
  (or error) it got back — with `OK` / `FAILED` badges. If a local model emits
  malformed argument JSON, the raw text it produced is shown instead of a silent
  empty call, so you can see exactly why the call failed. A row stays visible while
  the model call is in flight (`calling model…`), so a mid-turn API error (e.g. a
  context-overflow 400) doesn't vanish.
- **Wire inspector** (below the trace) shows the raw request/response JSON for any
  turn — the exact **Messages** sent, the **Request**, the raw **Response**, or the
  whole trace to **Export**. Copy or download any of them. This is the fastest way to
  work out why a model isn't calling tools the way you expect. The full trace is also
  saved to `trace.json` in each run folder for later review.
- **The live preview costs something.** A generated game runs in the same browser
  process as Game Forge, so a half-written game with a runaway loop can make the
  whole page unresponsive. Two things keep that in check: the preview only
  reboots when the files on disk have actually changed (an agent writing 16 files
  used to restart the game 16 times; it now restarts once or twice), and the
  preview bar has a **Pause** button during a build. Pause keeps whatever is on
  screen and stops re-running the game — use it the moment the page feels
  sluggish mid-build. Validation still runs the finished game in its own
  short-lived frame regardless.
- When it finishes, the **preview** boots the project in a sandboxed iframe — a small
  in-browser file server rewrites the entry `index.html`'s relative links to the
  built files. Rate the build out of 10 with the stars.
- **AI assets** (checkbox, in-app model only): when on, the build model gets a
  `generate_image` tool that renders real sprites / backgrounds / tiles via Wan2GP and
  saves them into the project as image files it references by relative path. Sprites
  are generated on a magenta field and the tool keys that out to a transparent PNG.
  Each image takes several seconds (progress shows in the trace), so the model is told
  to make only a few key assets. Needs a Wan2GP node configured in media settings.
- **Ask Coach** opens the AI mentor (Ask / Quiz / Explain) seeded with the task and
  a compact project manifest, validation report, runtime errors, recent trace,
  key source files, and the saved screenshot evidence. Validator and tool-call
  failures have **Explain** buttons that open the grounded coach directly.

### Trust status

Finishing generation does not automatically mean a project works. Every run
moves through **Created → Generating → Stopped → Validating**, then receives one
of three evidence-based results:

- **Passed** — required files, local references, and runtime diagnostics passed.
- **Passed with warnings** — the project may work, but has portability,
  preview-runtime, screenshot, early-stop, or native-verification warnings.
- **Failed validation** — required files are missing, local references are
  broken, the runtime raised errors, or a native build command failed.

Web validation captures console errors, uncaught exceptions, rejected promises,
resource-load failures, render dimensions, and `preview.png`. Native projects
use the local bridge to run a restricted stack-specific build check. The full
report is saved as `validation.json`.

Build limits are hard stops rather than suggestions. The remaining budget is
shown in the trust panel, and the final budget decision is recorded in
`forge.json`. External-agent limits continue to run in the bridge if the tab is
closed.

**No timeout** (build bar, or `0` in either time field of the Budgets dialog)
removes the two *time* budgets — the idle timeout and the agent time cap — for
builds where no wall-clock number is honest. It is **on by default**: hard
builds were being killed by the old 15-minute / 3-minute limits. A local model can spend many
minutes on prompt processing before its first token, and killing the turn at
that point throws away work that was progressing normally. With it ticked, the
turn ends when the model finishes or when you press **Hard stop**, and nothing
else. Every other budget — turns, files, bytes, images, tokens, cost — still
applies unchanged, so a runaway build is still bounded.

The setting reaches all the way down: the build loop arms no idle timer, it
tells the provider adapter to disable its own stream watchdog (which would
otherwise cut in at ten minutes regardless), and the `serve.py` bridge skips
both time checks for external CLI agents. Un-ticking switches on 180s idle and
900s agent time, which you can then change in Budgets.

For CLI-agent builds the bridge is a separate long-lived process, so the page
can easily be newer than the `serve.py` answering it. An older bridge clamps an
unlimited budget *up* to its ten-second floor — "no timeout" would become the
tightest limit in the system. Game Forge therefore asks the bridge what it
supports first: if it cannot do unlimited budgets, the run is sent that bridge's
maximum instead (2h agent time, 30min idle) and says so in the status row.
Restart the hub with `serve.py` to lift the limit entirely.

## Improve a finished build

Click **Improve** beside the rating stars under a finished preview, including a
successful build. Enter your own changes, or click **Suggest improvements** to
ask the toolbar's selected model or CLI agent for ideas based on the saved spec,
current code excerpts, and available validation results. Suggestions stream as
they arrive; **Stop suggestions** cancels the request.

Completed suggestions are appended to your own instructions. Edit, remove, or
add items in **Spec additions** before clicking **Fork & improve**. This creates
a new run, copies the entire project, and applies the changes to that copy with
the normal build budgets, progress, cancellation, and validation. The parent
run keeps its files, trace, validation, and rating.

The original spec remains in force. Accepted changes are saved as ordered spec
additions, alongside the original brief and parent-run link, and carry forward
when you improve the child again. AI suggestions become requirements only when
you apply the edited instructions. You can also select a saved run in **Runs**,
choose **Improve**, prepare the changes, and then press **Improve copy** in Build.

### Visual reference guides (Build & Improve)

Every game can optionally keep its own **Visual Reference Catalogue** of
screenshots under `<data-root>/game-forge-v2/references/<game>/` (shared across
all prompt levels and library lanes for that game). Open the catalogue from the
images button on any **Library** card, or drop/paste/add screenshots directly in
the **Visual guide** strip in **Build** or inside the **Improve** dialog (or send
captures directly from **Arcade Playtest Lab**).

Before clicking **Build** or **Fork & improve**, click `0–10` thumbnails to
attach them for that run (1–4 focused shots work best). References are passed as
a **visual style & graphics guide only** — staged in `.agent-inputs/` for CLI
agents (cleaned up automatically) or sent as inline images to vision-capable
models — and are never bundled into the generated game or used in **Batch**
builds. Selected reference metadata is recorded in `forge.json` and `spec.json`
without changing the frozen prompt text.

## Runs

- Every build is saved. Pick a game, then select **up to two runs** to preview side
  by side — the same game built by different models, or re-runs of one model.
- Ratings persist per run. Ones made out of 5 stars, before the change to 10,
  stay on disk as they were and count double.
- Every game and run shows when it was built (hover for the exact time). **By game**
  sorts games by latest run (default), longest untouched, name A–Z / Z–A, most runs,
  best rated or most passed runs. **All runs** lists every run from every game in one
  list, sorted newest/oldest, best (stars, then rubric, then status), rubric score,
  status, model, game, fastest build or most files. Click a run to open it in its game.
  The filter box matches every word you type against the game, model and status
  (`codex passed`). Your chosen sort is remembered.
- Select one run to use the project-workbench actions:
  - **Fork** creates an exact new copy without spending a model call.
  - **Terminal** opens a copy of the run in a real terminal (Agent Terminal):
    Claude Code, Codex, Antigravity or a plain shell, in the copy's project folder,
    with the agent's own sandbox and approval prompts. Press **Copy and open
    terminal** in the Build view, pick the agent (optionally with a first prompt)
    and work. When the session ends, Game Forge checks the copy and records which
    terminal session changed it (`agent-terminal.json` in the run). Closing the
    dialog doesn't stop the session: the **Terminal** button in the corner reopens
    it, and the check still runs when it ends while Game Forge is open. Its replay,
    what the agent did and the AI Coach are in the Agent Terminal app. Needs
    `serve.py`, with the hub's data folder being the one Game Forge uses.
  - **Improve** copies the project and prepares a focused model/agent revision.
  - **Fix preview** attaches the saved validation and runtime failures to a
    repair task.
  - **Continue** adds the latest durable trace to the continuation task.
  - **Open in agent** prepares the copied project for the external coding-agent
    backend.
- Select two runs to **Diff** their full file trees or **Merge ideas** into a
  new attempt. The first selected run is the editable base; the second is
  attached as source/design context.
- **Download HTML** saves the selected run as **one HTML file under a name you
  choose**, so you can keep versions side by side or collect games in a folder.
  It offers `game_model_day.html` (`xevious_claude-opus-5-5_2026-11-13.html`);
  type over it with any name. **Download** puts it in your Downloads folder;
  **Save to folder…** lets you pick the folder, and the next save opens in that
  same folder. A multi-file game becomes one page: its local scripts and
  stylesheets go inside the HTML, and small images, sounds and fonts go in as
  data URIs. Deferred scripts move to the end of the page, so they still run
  after the page is built. **ES modules are packed too**: every module the game
  imports (static, multi-line, `import()` with a fixed path, and JSON modules)
  goes into one import map as a `data:` URL, and its relative imports are
  rewritten to match, so cycles and shared modules still load once. The game's
  own import map (`"three": "./lib/three.module.js"`, `"three/addons/"`) is
  kept and pointed at the packed copies. If the page still loads other files
  (a `fetch()`ed level, a model, a worker, or an import with a computed path),
  the dialog names them and warns it may not work on its own, with a link to
  **Files / ZIP** for the whole project.
  Nothing in the run is changed.
- **Download all as HTML ZIP** (top right, inside a game) puts every run listed,
  with the filter applied, into one ZIP, each as its own named `.html` file. A run
  whose page still needs other files goes in as a folder of its whole game
  instead, so nothing in the ZIP is a page that silently breaks. `manifest.json`
  lists each file's game, model and run, and how it was packed. A batch has the
  same **HTML ZIP** button for every game it built (see Batch builds).
- **Files / ZIP** opens the project browser. Inspect text files, download the
  complete portable project with vendored `fflate`, or send all portable text
  files to Code Morph Lab V3 as an editable local snapshot.
- **Bundle / Port** creates an immutable `.gameforge.zip` contract. A source
  bundle contains the complete project, creative brief, structured game
  inventory, validation/evaluation evidence, screenshot, provenance,
  acceptance criteria and a per-file integrity inventory.
- **Promote to Studio** deliberately ends exploration for the selected run and
  starts a new production lineage. It creates a fresh refinement project every
  time, copies the run byte-for-byte as an immutable baseline, preserves its
  validation and screenshot evidence, calculates a baseline SHA-256 inventory,
  and opens the Refinement Intake audit in a new tab. Promotion never changes or
  re-runs the source. Failed runs remain failed and show a warning, but can still
  be promoted when you want a later Studio revision to attempt a repair.
- A **Port handoff bundle** adds a reusable target request for Godot, Unity,
  Unreal Engine, Android native or a desktop wrapper, plus target-agent
  instructions and a conversion-report template. Game Forge does not claim to
  translate or compile the game in-browser: a strong agent must work inside the
  selected target environment, build and run the new project, and return honest
  mechanic-parity evidence and known gaps.
- Every bundle export is append-only under
  `<run>/exports/<exportId>/game.gameforge.zip` and is downloaded for transfer.
  Source runs and earlier exports are never overwritten.
- **Evaluate** keeps the quick star rating and adds optional 0–5 scores for
  completeness, playability, visuals, structure, performance, originality,
  and reliability, plus review notes.
- Every iteration creates a unique run folder. Its `forge.json` records
  `parentRunId`, `sourceRunIds`, `sourcePromptVersion`, `iterationKind`, and
  `requestedChange`; source projects are never overwritten.
- Run rows show their final validation status. Each run folder preserves
  `forge.json`, a compact `trace.json`, the append-as-it-happens `trace.jsonl`,
  `validation.json`, `capability-audit.json`, and (for successful browser
  capture) `preview.png`.
- If an external agent survives a reload, Game Forge V2 restores the saved
  activity and reattaches after the last persisted event.

## Project manifests and preview adapters

New builds are instructed to write `forge-project.json`, declaring the project
kind, entrypoint, runtime adapter, assets, and controls. Validation checks the
declared entry and assets. Older projects remain readable: Game Forge infers an
adapter and reports the missing manifest as a warning.

The preview surface now routes through explicit adapters for static web,
module-web, workers, WebAssembly, C compiled in the browser (`c-wasm`),
native/archive, and document/data projects.
Static web is fully assembled with blob rewriting. Module, worker, and WASM
adapters surface their remaining runtime constraints instead of silently
pretending every project follows the static-web contract.

## C games (compiled and played in the browser)

Briefs whose target is **C** are compiled in the browser by xcc, a C compiler
that is itself WebAssembly, and played in the preview like a web game. No local
compiler or server toolchain is involved. Thirty-six briefs written for this runtime
are in the **C in the Browser** collection, each titled with the game's own name
and **(C)** (searching for an older title such as "Falling Blocks" still finds it), and **New prompt → Target → C game**
makes your own.

- **What the model writes.** Ordinary multi-file C: `src/main.c`, more `.c`/`.h`
  files, optional data files under `data/`. Every `.c` file is compiled
  (except under `tests/`, `tools/`, `examples/`); `forge-project.json` declares
  `"runtime": "c-wasm"`. A Makefile is ignored.
- **`<gf.h>`.** The one API for the outside world: `gf_init(w, h, title)`, a
  framebuffer of `0x00RRGGBB` pixels shown with `gf_present(fb)` (paced to 60
  frames a second), `gf_key_down` / `gf_key_pressed`, the mouse, `gf_text` (a
  built-in 5×7 font), `gf_sound` / `gf_sound_slide` (square, triangle, saw,
  sine, noise) and `gf_time` / `gf_sleep`. `printf` goes to a console under the
  game; `fopen` reads project files by relative path.
- **Not available with plain `<gf.h>`.** SDL, raylib, OpenGL, curses, terminal
  raw mode, threads and sockets. A call to one is a link error that says what to
  use instead. For real graphics libraries, use **Graphics** below.
- **Playing.** Click the game to give it the keyboard. **Console** shows
  stdout/stderr (and a line input when the program reads stdin), **Restart**
  starts again from `main()`, **Stop** ends it. The game runs in a worker, so a
  game stuck in a loop never freezes Game Forge: after 3 s without a frame the
  preview says so and offers Stop.
- **Compile errors** show in the preview as `file:line` rows with the offending
  source line. During a live build this is expected until every file has landed.
- **The model can test its own game.** In-app model builds of C briefs get the
  `run_project` tool. It compiles exactly as the preview does, runs the game
  headless twice with the same seed (untouched, then with scripted Enter,
  Space, a click, arrows, WASD and Z/X), and reports compile errors, crashes,
  the text drawn, whether input changed the screen, and a sketch of the last frame.
- **Validation** runs the same check. Errors: compile failures, crashes, a hang
  (30 s without finishing the test frames), nothing drawn or printed. Warnings:
  a blank or never-changing screen, no response to input, a text-only program.
  The trust panel's screenshot is the last frame of the scripted run.
- **Older C runs** that declared `runtime: "native"` (written for gcc and a
  terminal) stay archived; they are not recompiled.
- Needs a current Chrome: the runtime suspends WebAssembly with JSPI.

### Build options: level editor, controls, graphics API, UI library

A row of options sits under the Build header. They change what the model is
asked for and are recorded with the run; the brief text itself is never edited.

- **Level editor** (every game, web or C). Adds a requirement: an editor reached
  from the title screen that edits the same levels the game plays, with a
  palette, a cursor, playtest-and-return, validation, and save/load (web:
  localStorage plus JSON export/import; C: `data/custom.txt` plus the level
  printed to the console between `--- LEVEL BEGIN ---` and `--- LEVEL END ---`).
- **Gamepad** and **Quest 3** (web games). See *Gamepad and Quest 3* below.
- **Graphics** (C games): **`<gf.h>`**, **raylib** 6.2, **SDL2** 2.32.10,
  **SDL3** 3.4.20, or **OpenGL ES / WebGL** (GLFW + OpenGL ES 3.0, WebGL 2).
- **UI library** (C games): **No library**, **Nuklear** 4.13.4, **sokol**
  (sokol_app + sokol_gfx; it owns the window, so it needs OpenGL ES / WebGL),
  **Clay** 0.14, **LVGL** 9.6.0, or **raygui** 5.0 (raylib only). A library
  that cannot work with the chosen graphics is greyed out with the reason.
- Plain `<gf.h>` with no UI library builds exactly as described above (xcc in
  the page). **Any other choice** is compiled by the Hub's own emscripten with
  the real libraries, through `serve.py`'s build service, so it needs the hub
  started with `python3 serve.py 8084`. The manifest then says
  `"runtime": "c-emscripten"` and `"build": {"graphics": …, "ui": …}`; the
  Hub links from those names only.
- The C briefs say "through `<gf.h>`"; with another graphics choice the model
  is told that the choice replaces `<gf.h>` for this build and everything else
  in the brief stands.
- **Revisions** (Improve, Repair, …) keep the source run's graphics and UI
  library, because its code is written for them. You can still tick Level
  editor to have one added.
- **Playing** a `c-emscripten` game: the canvas scales to fit, **Console**
  shows stdout/stderr, **Restart** reloads it. Data files under the project are
  copied into the program's working directory before `main`.
- **Checks.** `run_project` (in-app builds) and validation compile through the
  build service (errors with `file:line`), then start the game in a hidden,
  separately sandboxed page, wait, press Enter, Space, a click, arrows, WASD,
  Z/X and Escape, and report crashes, a frozen loop (a hung game cannot freeze
  Game Forge here), console output, whether the screen changed, and a sketch of
  the last frame. `main` returning 0 is fine (sokol and
  `emscripten_set_main_loop` programs keep running on browser frames).
- **Batch builds** can add the level editor, Music & sound, Gamepad and Quest 3
  to every game (**Add to every game** in the New batch dialog). C games in a
  batch always use plain `<gf.h>`.
- The libraries live in `shared/lib/<lib>/<version>/`, prebuilt by
  `node tools/vendor-cgame-libs.mjs`; `shared/native/game-libs.json` lists them.

### Gamepad and Quest 3

Two ticks in the options row, for web games. **Both are on for new builds**
until you untick them, and your choice is remembered. The brief text is never
edited, and the run records what was asked for, so you can tell runs with and
without them apart. To build a brief exactly as written, untick both.

- **Gamepad:** the whole game, menus included, plays on a standard pad, with
  analogue sticks, rumble, on-screen button hints, and pads that can be plugged
  in at any time. Keyboard and mouse still work.
- **Quest 3:** the game gets an **Enter VR** button and Touch controller
  controls. First-person and cockpit games put you inside the world; others play
  on a big virtual screen. It is still a normal game on a PC. This is a bigger
  job for the model, so builds take longer and cost more. It is greyed out for
  briefs that are already VR games.
- **Revisions** (Improve, Fix preview, …) keep what the source run had. The
  default does not apply to them, so fixing an old game never adds VR unless
  you tick it for that revision.
- A headset only offers **Enter VR** on an `https://` or `localhost` address.
- **Still try it yourself.** Nothing presses pad buttons automatically, and the
  VR check below is a simulation.
- C, Rust and Python games do not have these options.

### The simulated Quest 3 check

After a build that asked for Quest 3, and after every build of a VR brief,
validation also plays the game on a simulated Quest 3 (the one VR Forge uses).
It presses **Enter VR**, lets the game run, pulls a trigger and leaves again. It
takes a few seconds, and works with the tab in the background.

- **What it checks:** the game enters VR, keeps drawing, gives each eye its own
  picture, the picture is not blank, nothing throws an error, and VR ends
  cleanly. The panel shows what the left eye saw.
- **A game with Quest 3 added** gets warnings when its VR is broken, because the
  flat game may be fine. **A VR brief** fails.
- **Heal** and **Fix preview** pass the problems on to the model.
- **Check an older run:** select it in **Runs** and press **Quest 3 check**. The
  run is not changed; the result is saved beside it as `quest-check-<time>.json`.
  If it found problems, **Fix preview** or **Improve** on that run passes them on
  and ticks Quest 3 for the new copy.
- **What it cannot tell you:** comfort, speed on the real headset, or whether
  every action can be reached on the controllers.

### Music & sound

Tick **Music & sound** in the options row to add a music-and-sound requirement
to the prompt. As with the level editor, the brief text is never edited, and
the run records the option. Revisions (Improve and the rest) can switch it on
for a run that didn't have it.

**What every game is asked for:**
- **A sound plan** in README.md: each game event with its effect, and each
  scene with its music.
- **Effects** for every action and every piece of feedback: menu, the main
  action, pickup, hit, death and level clear.
- **Music:**
  - a title theme;
  - in-game songs, at least three patterns long, with bass, lead and drums;
  - short jingles for game over and level clear.

  The music changes with the scene.
- **Balance**, so effects are heard over the music, and **M** to mute.

**Web games** synthesise everything with the Web Audio API, with no audio
files and no libraries.

**C games** use `<forge_audio.h>`, the Hub's own audio library, which works
with every graphics choice. The game names its sounds (`audio_sfx("jump")`,
`audio_music("title")`), and text files in `data/audio/` say what they sound
like:

```
sfx jump: wave=square freq=260..720 hold=0.03 decay=0.16 volume=0.5
instrument bass: wave=triangle decay=0.1 sustain=0.8 release=0.05
song title
tempo 128
pattern A
  bass:  C3 - . C3 G2 - . G2
  drums: kick . hat . snare . hat .
order A A B A
end
```

- **Effects** are shaped like a classic retro sound-effect generator: a
  waveform, a pitch slide, an envelope, vibrato, an arpeggio jump and filters.
- **Songs** are tracker patterns: one column per instrument, played in an
  order that loops.
- **The full format** is in `shared/native/audio/FORMAT.md`, with a complete
  example in `shared/native/audio/examples/demo.txt`.
- **One engine everywhere.** The same engine plays the sound in the page, in
  emscripten builds and in Windows/Linux exports, so a game sounds the same
  everywhere. In the browser, sound starts on the first key press or click.
- **The checks:** validation and `run_project` add an **AUDIO** section:
  - errors in the sound files, with `file:line`;
  - every sound's length and loudness;
  - every song's length, notes and peak;
  - which effects and songs the game actually played during the check;
  - names the code asks for that no file defines.

  Clipping, near-silent effects and songs that loop every few seconds are
  flagged.
- **Changing sounds later is safe.** They're data, so you can edit
  `data/audio/*.txt` without touching the game's code.

#### Sound pass: music and sound for an existing game

In **Runs**, pick one run and press **Sound pass**. It's a revision, like
Improve, with three differences:
- It switches on the Music & sound requirement.
- It passes on only the sound problems the last check found.
- It tells the model to change nothing but the audio: the sound files, the
  calls that play them, the mute key and the README's Sound section. The
  gameplay, visuals, controls and levels stay as they are.

The instruction box is optional, e.g. "darker boss music". The result is a new
run; the original is kept. This is how your existing games get sound.

#### Sounds panel: listen, tweak, remake, keep

In **Runs**, pick a C game run and press **Sounds**:
- **The list** shows every song, effect and instrument with its length and
  level. Press ▶ to play one; the first click starts sound.
- **Edit by hand:** pick a sound to see its definition, edit it, press **Play**
  to hear the edit, and **Keep my edit** to keep it.
- **Remake with the model:** describe the change ("punchier", "minor key, more
  urgent") and press **Remake with the model**. The model chosen in the
  toolbar writes a new version, and the engine checks it before you hear it.
  Then **Play the new one** and **Keep it**, or ask again.
- **Add to Sound Bank** renders the sound or song to a WAV and saves it, with
  its source and the run it came from, in the Hub's **Sound Bank**.
- **Save as new run** copies the run with your kept changes, with no model
  call. The panel never changes the run itself.

The sound check's findings (errors, clipping, names with no sound) are listed
under the sounds.

The **Sound Bank** is a separate Hub app. It's where songs and effects from
any game go, to be listened to, downloaded, and copied into other games.

### Export for Windows / Linux

Any C game run can become a real desktop program. In **Runs**, pick one run of
a C game and press **Windows / Linux**, then **Build** for one target or
**Build both**. The Hub builds the run's own source. It never edits the run.

- **What you get.** Windows gives a `.zip` with an `.exe`. Linux gives a
  `.tar.gz` with a program. Inside each:
  - the game itself, with its data files beside it (it starts in its own
    folder, so `fopen("data/level1.txt")` works however it is launched);
  - a `README.txt` with the controls from the manifest;
  - `LICENSES/`, the licences of the libraries in the program;
  - `source/`, the C source, a `CMakeLists.txt`, the prebuilt libraries, and
    `BUILDING.txt` for rebuilding it yourself.

  Libraries are linked into the program, so there are no DLLs to ship.
- **Where it is kept.** Each build is saved in the data root under
  `game-forge-v2/exports/desktop/<game>/<run>/`, with a `.json` note of how it
  was made. A new export never replaces an older one. **Download** sends a
  copy to your Downloads folder.
- **Libraries.** Each graphics choice uses the same library, built for the
  desktop:

  | Graphics choice | Desktop version |
  | --- | --- |
  | `<gf.h>` | SDL2: a window scaled up in whole-pixel steps, the same 5×7 font, and the same `gf_sound` synth |
  | raylib | raylib on desktop OpenGL 3.3 |
  | SDL2, SDL3 | SDL2, SDL3 |
  | OpenGL ES / WebGL | GLFW with OpenGL ES 3.0. If the driver has no OpenGL ES, it falls back to desktop OpenGL 4.3, which runs the same `#version 300 es` shaders. |

  UI libraries come along. **sokol** games are switched from `SOKOL_GLES3` to
  `SOKOL_GLCORE` (desktop OpenGL) in the exported copy, and the README says so.
- **Browser-only code.** A small desktop layer covers calls that only make
  sense in a browser:
  - `emscripten_set_main_loop` and requestAnimationFrame loops become a normal
    60 Hz loop, and close when the window closes;
  - `emscripten_sleep` becomes a sleep;
  - `<emscripten/html5.h>` callbacks never fire;
  - `EM_JS` JavaScript functions are skipped (the console says which).
- **F11 or Alt+Enter** toggles full screen in `<gf.h>` games.
- **Limits:**
  - Linux builds need glibc 2.39 or newer (Ubuntu 24.04, Fedora 40, and later
    releases).
  - The `.exe` is not code-signed, so Windows may warn before it runs it (More
    info › Run anyway).
  - A run that does not compile in the browser will not compile here either.
    The dialog shows the compiler's errors.
- **Needs** the Hub started with `python3 serve.py 8084`, plus mingw-w64 for
  Windows (`gcc-mingw-w64-x86-64`, `g++-mingw-w64-x86-64`) and the SDL/X11
  development packages for Linux. The libraries are built with
  `node tools/vendor-cgame-libs.mjs --target desktop`.
  `node tools/desktop-export-verify.mjs` builds every test game for both
  targets, plays each one in a hidden X server (Windows ones under Wine), and
  takes screenshots.

## Record video

Use **Record** in the toolbar to capture a game preview, build trace, Runs review
or any other Forge screen. Chrome lets you choose the current tab, another
window or a display and can include supported tab/system audio. The floating
controls provide pause, resume and stop before opening a video preview.

Choose **MP4 · H.264** for the default upload-friendly output, or WebM when you
prefer it. Browsers without native MP4 encoding fall back to WebM automatically.

Download works without a Data Root. With one connected, recordings save
append-only under `<root>/game-forge-v2/recordings/<recording-id>/`, with the
current game, run, build lifecycle, backend and model recorded as provenance.

## Notes & limits

- The previewer targets the **web stack** (HTML/Canvas/WebGL). It rewrites plain
  `<script src>`, `<link>`, `<img>` and CSS `url()` references. ES-module `import`
  specifiers, worker URLs, and runtime `fetch()` of project files are validated
  but are not yet rewritten; their adapters show a runtime warning.
- C games compile and play in the browser (see **C games** above). Prompts pinned
  to other non-web stacks (e.g. Elite in Rust), and older C runs declaring
  `runtime: "native"`, are checked through the local bridge with a restricted
  stack-specific build command. Without the bridge they are retained with a
  verification warning.
- Models must generate art procedurally unless **AI assets** is enabled — there
  are no external image/audio assets.
