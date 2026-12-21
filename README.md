# Mania Chart Breakdown

A browser-based **4K osu!mania chart analyzer**. Load an `.osu` difficulty or an `.osz` beatmap set to inspect its skill profile, strain timeline, note patterns, timing, and chart statistics. The project is plain HTML, CSS, and JavaScript: there is no build step or application server.

> **Scope:** Only 4K osu!mania difficulties are supported. The displayed composite and skill ratings are estimates from this project's analysis model; they are not official osu! difficulty or star ratings.

## Features

- **Skill breakdown:** sustained and peak estimates for Stream, Jumpstream, Handstream, Chordjack, Jack, Stamina, Long Notes, Release, Scroll Velocity (SV), and Rhythm.
- **Composite estimate:** a rough combined rating built from the skill model, with stamina weighted at 85%.
- **Interactive timeline:** skill strain lanes, hardest sections, note density, notes per second, BPM/SV information, and per-hand/per-column diagnostic strain. Hand and column diagnostics are not added again to the composite.
- **Speed model selector:** choose `SV only` (the app default, preserving the original demo scale) or `BPM × SV`. The engine API still defaults to `BPM × SV` when called without an explicit mode.
- **Chart inspection:** BPM and SV changes, note counts, long-note share, columns, chord sizes, snap divisions, density, and timing information.
- **Named pattern detection:** trills, jumptrills, split trills, rolls, minijacks, jack runs, anchors, chord bursts, gluts, shields, and inverse phrases. These are transparent pattern heuristics and may overlap.
- **Chart comparison:** compare another loaded difficulty or compare the same chart at a different playback rate.
- **Audio playback:** play, pause, seek, and follow the playhead when the loaded `.osz` includes the audio file referenced by the selected difficulty.
- **Replay analysis:** load one or several `.osr` replays together. The app reads the replay rate, matches stable replays by beatmap MD5, and matches full lazer replays by judgement count. Partial replays can be paired to the selected difficulty; ambiguous matches ask you to select a difficulty. The judge leaves notes after a partial replay unjudged instead of turning them into misses.
- **Results and diagnostics:** show estimated grade, accuracy, combo, judgement counts, reconciliation gap, a lazer-style health simulation, and a clearly labelled per-hand fatigue heuristic.
- **Health prediction:** before playing, simulates the lazer HP bar over the chart for a chosen skill level or your fitted profile: median and 10–90% HP band, fail chance, typical fail time and the most draining stretch. The gameplay preview shows the same HP bar. The judgement curve used without replay data is an assumption, not a measurement.
- **Player profiles:** fit from included plays, manually exclude or remove plays, view per-chart/rate/scoring local ranks, player totals and judgement counts, accuracy/skill-limit history, weak sections, and empirical grade/accuracy/miss-risk predictions. “What to play next” ranks charts currently loaded in the app.
- **Local records:** recent chart list, remembered speed model and tool tab, and full JSON backup/restore of maps, plays (including replay bytes), profiles, recent charts, and settings.
- **Batch analysis:** analyze multiple `.osu` and `.osz` files in a sortable summary table.
- **Exports:** copy a text summary; export a breakdown as JSON, the timeline/overview as PNG, or the selected timeline section as a practice `.osu` file.
- **Calibration:** fit the model's pattern-class reference values against a trusted ordering of charts. This produces a relative scale, not an official star rating.

## Getting started

### Run the app

1. Download or clone this repository.
2. Open `index.html` in a modern browser.
3. The app starts with a synthetic demo chart. Use **Open .osz / .osu** or drag a chart file onto the page to analyze your own map.

No `npm install`, bundler, or build command is required. If you prefer to serve the folder locally, run:

```bash
python -m http.server 8000
```

Then open <http://localhost:8000>.

### Load a chart

- `.osu` files load an individual difficulty.
- `.osz` files are unpacked in the browser; supported 4K difficulties are listed for selection.
- You can load multiple files. Use the difficulty selector when a set contains more than one supported 4K difficulty.
- Non-mania charts and mania charts with a key count other than 4 are not analyzed.

Adjust the rate and speed model controls to explore how the chart is evaluated. The timeline can be zoomed and panned; use **Fit** to return to the full chart. Clicking a skill's peak or a named pattern jumps to the relevant section.

### Analyze a replay

1. Load the chart or `.osz` containing the difficulty used for the play.
2. In **Replay and player profile**, choose one or several `.osr` files and select **Judge replay** (dropped replay files are judged automatically).
3. The replay sets its own mod rate. Stable replays are matched by beatmap MD5; full lazer replays are matched by their judgement count. For an ambiguous or partial match, select the correct difficulty panel and judge again.
4. Review the results and reconciliation gap. Plays within 5% are included in profile fitting; larger gaps are saved but excluded until you explicitly opt them in. Partial/failed plays are stored when judged and can still be reviewed.

Accuracy follows the game the replay came from: lazer weights MAX as 305 and 300 as 300, while stable counts them equally. Predicted accuracy uses the same formula as the replays the profile was fitted from. Refit any profile saved before this change.

Random-mod replays cannot be mapped back to the original four columns and are rejected. Mirror is accounted for when mapping columns. Use multiple representative plays; a profile based on limited or narrow chart data may not have enough evidence for every skill. Lazer prediction learns grade distributions from the saved plays and reports uncertainty; it is a local empirical estimate, not an official grade prediction.

## Tests

The analysis modules also run in Node.js. From the project directory:

```bash
npm test
```

The test suite uses Node's built-in test runner, so no package installation is needed. Replay fixture tests use the system `xz` command when available and skip the external decompression check when it is not.

The included tests cover the analysis engine, golden rating snapshots, BPM-aware speed, per-hand/per-column strain, pattern detection, replay parsing and judging, partial replays, modded timing windows, profile fitting, calibration, MD5, health/fatigue/outcome estimates, and backup/restore. The current workspace passes all 53 tests.

## Project structure

```text
.
├── index.html                 Main page and styles
├── ui.js                      Chart loading, analysis display, and timeline UI
├── addon.js                   Comparison, audio, patterns, replay/profile UI, exports
├── tabs.js                    Tabs and loading feedback
├── ux.js, ux.css              Skill row details, mini player, phone layout
├── insights.js                Health, fatigue, and judgement-distribution estimates
├── health.js                  HP prediction by simulation
├── engine.js                  4K chart parser and difficulty/strain analysis
├── patterns.js                Named pattern detection
├── replay.js                  .osr parsing and key-frame decoding
├── judge.js                   Replay judgement and reconciliation
├── profile.js                 Player profile fitting and chart prediction
├── calibration.js             Relative rank calibration
├── store.js                   IndexedDB storage with a Node memory fallback
├── zip.js                     .osz reading
├── md5.js                     MD5 helper for stable replay/map matching
├── demo.js                    Synthetic demo chart
├── vendor/
│   ├── lzma-d-min.js           Bundled LZMA decoder
│   └── LZMA-LICENSE.txt        License notice for the bundled decoder
├── tests/                     Automated tests and replay/chart fixtures
├── package.json               Test script
└── PLAN.md                    Development notes and implementation status
```

## Notes and limitations

- The app currently supports **4K only**. Other osu!mania key counts are skipped.
- The composite and skill scales are project-specific estimates. They should be interpreted comparatively, not as official osu! star ratings.
- Replay judging is an approximation of game rules. The included lazer fixture validates one real replay at 1.0x with no mods. HR/EZ and DT/HT window scaling has been implemented, but still needs confirmation against replay files from the exact game versions being analyzed. Long-note tails and custom-rate time conventions also need broader real-replay checks.
- When a lazer replay has a partial count or multiple loaded difficulties have the same object count, there may not be enough data in the `.osr` header to identify the chart automatically. Select the intended difficulty before judging.
- The health chart applies the documented lazer Mania health model to the page's estimated judgements. It is a simulation, not an extracted in-game health trace. The fatigue curve is an adjustable heuristic, not an osu! mechanic.
- Player profiling and calibration need a broad, trustworthy sample. Low-evidence skills are marked as lacking enough data; calibration is only as reliable as the chart ordering supplied. Local ranking compares the same map hash, rate, and scoring system.
- The batch analyzer runs on the browser's main thread, yielding periodically between groups of files. It does not currently use a Web Worker.
- PNG export currently includes the timeline and overview, not the radar chart.
- Browser audio playback requires an `.osz` containing the chart's referenced audio file and a browser that supports the Web Audio API.

Chart parsing, analysis, and replay processing happen in the browser; the project does not include a server-side API or account system. IndexedDB is used for local maps, plays, profiles, recent charts, and preferences. Full backup/restore is provided from the replay/profile panel. Recent chart restore reloads the stored `.osu` text; it does not reconstruct the original `.osz` audio archive.

## License

No top-level project `LICENSE` file is included in this repository snapshot. The bundled LZMA decoder has its own notice in [`vendor/LZMA-LICENSE.txt`](vendor/LZMA-LICENSE.txt). Add a project license file before redistributing the project under a particular license.
