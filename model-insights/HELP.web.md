# Model Insights

**Model Insights** charts how language models have changed over time, using real results saved by three apps on this site:

- **Prompt Gallery**: web pages and small apps
- **SVG Benchmark**: still and animated drawings
- **Game Forge**: complete multi-file games

It never calls a model by itself. Only the optional AI Coach does, with your own key.

## Whose results?

Use the switch at the top.

- **Peter's results** is a snapshot of results from my own runs, bundled with the site.
- **Your results** reads what you have generated on this site, from your browser's storage or from the folder you connect. It stays on your device. The only thing written back is a rating you give. Runs cut short by a usage limit or service error are hidden; **Show stopped early** in the filter bar brings them back.

## How to read Peter's results

These are working notes, not a benchmark.

- **Ratings are one person's opinion.** I gave them by hand, out of 10, and chose which results to rate. Most results have no rating.
- **The quality score needs a rating.** It combines the rating with automatic checks, such as whether the page loads without errors.
- **Averages need at least five values.** Below that, the chart or table leaves a gap.
- **Models were not given equal work.** Some ran every prompt and some ran a few, so compare models on the same app, and ideally on the same prompt.
- **Pass rates differ between apps.** Prompt Gallery and SVG Benchmark mostly keep results that came back. Game Forge also keeps failed builds.
- **Speed is what was recorded at the time.** For coding agents it includes the time they spent using tools. "Local GPU" covers several different machines.

Left out of the snapshot: runs cut short by usage limits or service errors, results where the model was not recorded, models with fewer than ten results, and my own unpublished prompts.

## Views

### Overview
The first chart places each model by the month it was first run; its menu also has month-by-month trends. The others cover speed against quality, thinking tokens, output size, ways of running models, and reliability. Use the filters above them to pick an app, model or date range. Clicking a model in a chart filters to it.

### Play & Inspect
Run a result next to its details. In Peter's results this lists the pieces published in the showcase.

### Compare
Prompts with two or more results, side by side, in date order or by quality.

### Models
One row per model and way of running it. Click a heading to sort. The number in brackets after a rating is how many results were rated.

## Coach and Notebook

- **Coach** answers questions about the numbers on screen. It needs an OpenRouter key, added in this site's Settings.
- **Notebook** copies the current table, chart and rows into a new Notebook Lab notebook.
