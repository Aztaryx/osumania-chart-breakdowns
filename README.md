# Mania Chart Breakdown

A browser-based **4K osu!mania chart analyzer**. Load an `.osu` difficulty or an `.osz` beatmap set to inspect its skill profile, strain timeline, note patterns, timing, and chart statistics. The project is plain HTML, CSS, and JavaScript: there is no build step or application server.

> **Scope:** Only 4K osu!mania difficulties are supported. The displayed composite and skill ratings are estimates from this project's analysis model; they are not official osu! difficulty or star ratings.

## Features

- **Skill breakdown:** sustained and peak estimates for Stream, Jumpstream, Handstream, Chordjack, Jack, Stamina, Long Notes, Release, Scroll Velocity (SV), and Rhythm.
- **Composite estimate:** a rough combined rating built from the skill model, with stamina weighted at 85%.
- **Interactive timeline:** skill strain lanes, hardest sections, note density, notes per second, BPM/SV information, and per-hand/per-column diagnostic strain. Hand and column diagnostics are not added again to the composite.
- **Speed model selector:** choose `BPM × SV` (the default) or `SV only`.
- **Chart inspection:** BPM and SV changes, note counts, long-note share, columns, chord sizes, snap divisions, density, and timing information.
- **Named pattern detection:** trills, rolls, minijacks, jack runs, anchors, and chord bursts. Select a pattern to focus the timeline on it.
- **Chart comparison:** compare another loaded difficulty or compare the same chart at a different playback rate.
- **Audio playback:** play, pause, seek, and follow the playhead when the loaded `.osz` includes the audio file referenced by the selected difficulty.
- **Replay analysis:** load `.osr` replays, estimate note judgements and accuracy, and compare the calculated grade counts with the replay header.
- **Player profile tools:** fit a player profile from replay data that passes the reconciliation check, predict chart accuracy, and import/export profile JSON.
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

1. Load the exact chart difficulty used for the play.
2. Set the chart rate to match the replay's rate.
3. In **Replay and player profile**, choose the `.osr` file and select **Judge replay**.
4. Review the accuracy, grade counts, and reconciliation gap before using the play for profile fitting.

Stable replays are matched using the `.osu` file's MD5. Lazer replays are paired using the judgement count because lazer may rewrite chart data when exporting. Random-mod replays cannot be mapped to the original four columns and are rejected. Mirror is accounted for when mapping columns.

Only replays with a reconciliation gap of 5% or less are accepted by the current profile-fitting flow. Use multiple representative plays; a profile based on limited or narrow chart data may not have enough evidence for every skill.

## Tests

The analysis modules also run in Node.js. From the project directory:

```bash
npm test
```

The test suite uses Node's built-in test runner, so no package installation is needed. Replay fixture tests use the system `xz` command when available and skip the external decompression check when it is not.

The included tests cover the analysis engine, golden rating snapshots, BPM-aware speed, per-hand/per-column strain, pattern detection, replay parsing and judging, profile fitting, calibration, MD5, and browser-store fallback behavior. The project snapshot this README was prepared from passed all 31 tests.

## Project structure

```text
.
├── index.html                 Main page and styles
├── ui.js                      Chart loading, analysis display, and timeline UI
├── addon.js                   Comparison, audio, patterns, replay/profile UI, exports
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
- Replay judging is an approximation of game rules. The included lazer fixture validates one real replay at 1.0x with no mods, but hit-window behavior under HR/EZ and rate changes has not been fully verified across game versions. Long-note and custom-rate edge cases should be checked against replays from the version you play.
- Lazer replay matching uses judgement count rather than a map hash. Confirm that the selected difficulty is the one used for the play.
- Player profiling and calibration need a broad, trustworthy sample. Low-evidence skills are marked as lacking enough data; calibration is only as reliable as the chart ordering supplied.
- The batch analyzer runs on the browser's main thread, yielding periodically between groups of files. It does not currently use a Web Worker.
- PNG export currently includes the timeline and overview, not the radar chart.
- Browser audio playback requires an `.osz` containing the chart's referenced audio file and a browser that supports the Web Audio API.

Chart parsing, analysis, and replay processing happen in the browser; the project does not include a server-side API or account system. Browser-local storage is used for supported preferences and records.

## License

No top-level project `LICENSE` file is included in this repository snapshot. The bundled LZMA decoder has its own notice in [`vendor/LZMA-LICENSE.txt`](vendor/LZMA-LICENSE.txt). Add a project license file before redistributing the project under a particular license.
