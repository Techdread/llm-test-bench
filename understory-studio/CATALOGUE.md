# Understory Studio — prompt catalogue

Context for whoever writes or edits these briefs (Prompt Vault reads this file).
The catalogue follows `docs/agents/llm-progress-tracking.md`.

## What a brief is here

Understory turns 1–3 reference pictures into an editable 3D asset. So a brief
is not just text. It is:

- `brief`: the short written brief the user would type (sent verbatim);
- `inputs.references`: 1–3 repo-relative pictures under
  `understory-studio/catalogue/refs/` (both apps read the same files);
- `inputs.subject`: `object`, `character` or `scene`;
- `inputs.rigging`: `none`, `mixamo` or `animated` (characters only);
- `inputs.rounds`: automatic refinement rounds, 0–3.

`inputs` freezes with the brief, like its text: changing a picture or a
setting is a new version.

## Target

Every brief is `studio`: the model builds in the app's own **design contract**
(the parametric JSON design described by `RECIPE_GUIDE` in
`services/recipeSchema.js`), through the app's own loop: generate → build all
five levels → render front/side/back → the same model reviews its renders →
refine. The result is a normal project that opens in the editor. Any provider
works (API, local, CLI agent); nothing edits the repo.

## Two apps, one set of briefs

`understory-studio/` (design contract **1**) and `understory-studio-v2/`
(contract **2.x**: blended and rounded shapes, painted regions, surface-quality
review) run the **same briefs** — `tests/catalogue.test.mjs` in v2 fails if the
two catalogues differ. Each run records its contract and a hash of the guide
and review wording it was given (`harness.sentSha256`), so results from the two
apps, or from before and after a wording change, are never mixed up.

## Constraints

- `c1` probe `builds-all-levels`: all five levels built without an error.
- `c2` probe `final-review-approved`: the building model's own last review
  approved. It is the model judging itself, not a blind judge; read it as such.
- `c3`, `c4`, `c5`: marked by you in the Catalogue tab (recognisable; not
  stacked primitives; the subject's defining features).

## Runs

Started only from the Catalogue tab, one brief after another, with Pause
(holds the next model call) and Stop. Each run builds a **new project** named
`<title> · <model>` and writes, append-only:

`<data root>/<app>/catalogue-runs/<id>@v<n>/<runId>/`
`started.json`, `prompt.json`, `run.json` (format `hub-catalogue-run/1`),
then a `review-<time>.json` per later mark. The project keeps a `catalogue`
field naming its brief and run.
