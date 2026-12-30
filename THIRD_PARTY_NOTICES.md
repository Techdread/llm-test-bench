# Third-party notices

The projects in this repository are MIT licensed, but the vendored runtime files under `shared/lib/` retain their upstream licences. The public build currently includes:

| Package | Version | Licence | Upstream |
|---|---:|---|---|
| Preact | 10.19.3 | MIT | https://github.com/preactjs/preact |
| HTM | 3.1.1 | Apache-2.0 | https://github.com/developit/htm |
| Font Awesome Free | 6.5.1 | Icons: CC BY 4.0; fonts: SIL OFL 1.1; code: MIT | https://github.com/FortAwesome/Font-Awesome |
| Ace | 1.32.6 | BSD-3-Clause | https://github.com/ajaxorg/ace-builds |
| Highlight.js | 11.9.0 | BSD-3-Clause | https://github.com/highlightjs/highlight.js |
| Marked | 11.1.1, 12.0.2 and 12.x browser bundle | MIT | https://github.com/markedjs/marked |
| DOMPurify | 3.0.9 and 3.x browser bundle | Apache-2.0 OR MPL-2.0 | https://github.com/cure53/DOMPurify |
| p5.js | 1.9.4 | LGPL-2.1 | https://github.com/processing/p5.js |
| gifenc | 1.0.3 | MIT | https://github.com/mattdesl/gifenc |
| Pyodide | 0.25.0, 0.25.1, 0.26.4 | MPL-2.0 (bundled Python packages keep their own licences, included inside each `.whl` file) | https://github.com/pyodide/pyodide |
| sql.js | 1.10.3 | MIT | https://github.com/sql-js/sql.js |
| JSCPP | 2.0.9 | MIT | https://github.com/felixhao28/JSCPP |
| xcc (C compiler, built for WebAssembly) | 0.1.13 at 631e318, with `xcc-notebook-lab.patch` | MIT | https://github.com/tyfkda/xcc |
| Wasmoon (Lua 5.4 for WebAssembly; bundles Lua 5.4.5, MIT, Lua.org, PUC-Rio) | 1.16.0 | MIT | https://github.com/ceifa/wasmoon |
| Scittle (Clojure in the browser; bundles ClojureScript, SCI and the Google Closure Library) | 0.8.33 | EPL-1.0 (Closure Library: Apache-2.0). Source code: see the upstream link | https://github.com/babashka/scittle |
| Acorn, acorn-walk, acorn-loose | 8.11.3, 8.3.2, 8.4.0 | MIT | https://github.com/acornjs/acorn |
| three.js | 0.185.1 and 0.128.0 (`three.min.js` only) | MIT | https://github.com/mrdoob/three.js |
| fflate | 0.8.2 | MIT | https://github.com/101arrowz/fflate |
| html2canvas | 1.4.1 | MIT | https://github.com/niklasvh/html2canvas |
| IWER (Immersive Web Emulation Runtime) | 2.3.0 | MIT | https://github.com/meta-quest/immersive-web-emulation-runtime |
| Mediabunny (single-file bundle built by esm.sh) | 1.66.5 | MPL-2.0. Source code: see the upstream link | https://github.com/Vanilagy/mediabunny |
| Vega (bundles D3 modules, ISC, Mike Bostock) | 5.33.1 | BSD-3-Clause | https://github.com/vega/vega |
| Vega-Lite | 5.23.0 | BSD-3-Clause | https://github.com/vega/vega-lite |
| Vega-Embed | 6.29.0 | BSD-3-Clause | https://github.com/vega/vega-embed |
| xterm.js, with addon-fit and addon-web-links | 6.0.0, 0.11.0, 0.12.0 | MIT | https://github.com/xtermjs/xterm.js |
| Mesh2Motion | 1.0.0 | Code: MIT; models, rigs and animations: CC0-1.0 | https://github.com/Mesh2Motion/mesh2motion-app |

Game Forge and VR Forge copy a pinned set of engine files into each generated
project. Only those files are published (see `shared/forge/services/projectLibraries.js`):

| Package | Version | Licence | Upstream |
|---|---:|---|---|
| Phaser | 3.80.1 | MIT | https://github.com/phaserjs/phaser |
| PixiJS | 7.4.0 | MIT | https://github.com/pixijs/pixijs |
| Babylon.js | 9.18.0 | Apache-2.0 | https://github.com/BabylonJS/Babylon.js |
| PlayCanvas Engine | 2.21.1 | MIT | https://github.com/playcanvas/engine |
| KAPLAY | 3001.0.19 | MIT | https://github.com/kaplayjs/kaplay |
| Kontra | 10.0.2 | MIT | https://github.com/straker/kontra |
| melonJS | 19.9.0 | MIT | https://github.com/melonjs/melonJS |
| Matter.js | 0.20.0 | MIT | https://github.com/liabru/matter-js |
| Planck.js | 1.5.0 | MIT | https://github.com/piqnt/planck.js |
| Rapier (rapier3d-compat) | 0.14.0 | Apache-2.0 | https://github.com/dimforge/rapier.js |
| Tone.js | 14.8.49 | MIT | https://github.com/Tonejs/Tone.js |
| howler.js | 2.2.4 | MIT | https://github.com/goldfire/howler.js |
| three.js | 0.187.0 | MIT | https://github.com/mrdoob/three.js |
| Rapier (rapier3d-compat, rapier3d-simd-compat) | 0.21.0 | Apache-2.0 | https://github.com/dimforge/rapier.js |
| JoltPhysics.js | 1.1.2 | MIT | https://github.com/jrouwe/JoltPhysics.js |
| cannon-es | 0.20.0 | MIT | https://github.com/pmndrs/cannon-es |
| Bounce | 1.10.0 | MIT | `codeberg.org/perplexdotgg/bounce` |
| postprocessing | 6.39.6 | Zlib | https://github.com/pmndrs/postprocessing |
| N8AO | 2.1.0 | CC0-1.0 | https://github.com/N8python/n8ao |
| three-good-godrays | 0.12.2 | Zlib | https://github.com/ameobea/three-good-godrays |
| three-gpu-pathtracer | 0.0.28 | MIT | https://github.com/gkjohnson/three-gpu-pathtracer |
| three-mesh-bvh | 0.10.0 | MIT | https://github.com/gkjohnson/three-mesh-bvh |
| three-bvh-csg | 0.0.19 | MIT | https://github.com/gkjohnson/three-bvh-csg |
| three.quarks | 0.18.0 | MIT | https://github.com/Alchemist0823/three.quarks |
| three-spritetext | 1.10.0 | MIT | https://github.com/vasturiano/three-spritetext |
| troika-three-text (includes bidi-js, MIT, Jason Johnston) | 0.54.0 | MIT | https://github.com/protectwise/troika |
| three-vrm | 3.6.1 | MIT | https://github.com/pixiv/three-vrm |
| recast-navigation | 0.44.0 | MIT | https://github.com/isaac-mason/recast-navigation-js |
| Yuka | 0.7.8 | MIT | https://github.com/Mugen87/yuka |
| meshoptimizer | 1.3.0 | MIT | https://github.com/zeux/meshoptimizer |
| camera-controls | 3.1.2 | MIT | https://github.com/yomotsu/camera-controls |
| anime.js | 5.0.0 | MIT | https://github.com/juliangarnier/anime |
| tween.js | 25.0.0 | MIT | https://github.com/tweenjs/tween.js |
| Tone.js | 15.1.22 | MIT | https://github.com/Tonejs/Tone.js |
| @tonejs/midi | 2.0.28 | MIT | https://github.com/Tonejs/Midi |
| Tonal | 6.19.1 | MIT | https://github.com/tonaljs/tonal |
| ZzFX | 1.4.0 | MIT | https://github.com/KilledByAPixel/ZzFX |
| bitECS | 0.4.0 | MPL-2.0. Source code: see the upstream link | https://github.com/NateTheGreatt/bitECS |
| d3-force-3d | 3.0.8 | MIT | https://github.com/vasturiano/d3-force-3d |
| simple-statistics | 8.0.0 | ISC | https://github.com/simple-statistics/simple-statistics |
| simplex-noise | 4.0.3 | MIT | https://github.com/jwagner/simplex-noise.js |
| Chart.js | 4.4.7, 4.6.2 | MIT | https://github.com/chartjs/Chart.js |
| uPlot | 1.6.32 | MIT | https://github.com/leeoniya/uPlot |
| lil-gui | 0.21.0 | MIT | https://github.com/georgealways/lil-gui |
| Tweakpane | 4.0.5 | MIT | https://github.com/cocopon/tweakpane |
| stats-gl | 4.2.3 | MIT (as declared in its npm package) | https://github.com/RenaudRohlinger/stats-gl |
| Fonts from Fontsource: Atkinson Hyperlegible, Bebas Neue, Cinzel, Inter, JetBrains Mono, Noto Sans, Orbitron, Press Start 2P | 5.3.0 | SIL OFL 1.1 | https://github.com/fontsource/font-files |
| Font from Fontsource: Source Serif 4 | 5.3.1 | SIL OFL 1.1 | https://github.com/fontsource/font-files |

`forge3d-kit`, `forge3d-anim`, `forge3d-sim` and `hub-bridge` in `shared/lib/` were written for
this project and are covered by its own MIT licence.

Every runtime dependency is vendored under `shared/lib/` and served from the same
origin as the site. The published site makes no requests to third-party CDNs.

The corresponding upstream licence texts are in `LICENSES/`, or in a `LICENSE` file beside the library in `shared/lib/`. The vendored files are kept replaceable, and unmodified except for small edits that keep them from loading files from a CDN:

- **HTM, Wasmoon and three.js add-ons:** import and WebAssembly paths point at the vendored files.
- **Pyodide** (`pyodide.js` and `pyodide.mjs`, MPL-2.0): the package address passed to `setCdnUrl(...)` is the page's own `indexURL` instead of the jsDelivr address. Nothing else is changed.
- **troika-three-text:** the fallback-font download is switched off, and missing characters use the first loaded font.
- **xcc:** see its entry above.

Corresponding source is available from each linked upstream repository at the version shown above. In particular, the p5.js 1.9.4 source is available from https://github.com/processing/p5.js/tree/v1.9.4.
