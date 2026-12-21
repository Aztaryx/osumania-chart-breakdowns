# Mania breakdown: feature plan

Everything stays 4K. No build step: plain `<script>` tags, ES5 style like the existing files, and anything that doesn't touch the page lives in a pure file that also runs in node so it can be tested.

Snippets marked **(tested)** were run against the demo chart. The rest are sketches meant to show the shape, not to paste in.

**Workspace implementation status (2026-12-20):** roadmap steps 0–2 are implemented in `engine.js`, `ui.js`, `index.html` and `tests/`. The engine now supports `speedMode: 'bpm*sv' | 'sv'`, per-hand strain, and per-column strain; diagnostic series are excluded from the composite. The default is BPM × SV, while SV-only reproduces the original demo ratings. Golden snapshots cover both modes. `replay.js`, `judge.js`, `patterns.js`, `profile.js` and `md5.js` remain working drafts not yet wired into `index.html`; `store.js` and later roadmap items are still pending. The LZMA decoder is vendored and used by Node tests directly, so no `npm install` is needed. Run `npm test`; replay tests need the `xz` command and skip without it.

---

## 1. Build order

Order matters here. Engine changes come first because they change the numbers, and the profiler stores data built from those numbers.

| # | Feature | Size | Needs |
|---|---|---|---|
| 0 | Tests and golden file | S | nothing |
| 1 | BPM changes count as speed | S | 0 |
| 2 | Per-hand and per-column strain | S | 0 |
| 3 | Compare mode | M | 0 |
| 4 | Audio and playhead | M | nothing |
| 5 | Named patterns | M | 0 |
| 6 | Hit windows panel | S | nothing |
| 7 | Replay loading | M | LZMA decoder, MD5 |
| 8 | Judging | M | 6, 7 |
| 9 | Profiler | L | 1, 2, 8 |
| 10 | Batch table | M | 0 |
| 11 | Practice export | S | nothing |
| 12 | Polish | S | nothing |
| 13 | Calibration | M | 9 helps |

Do 1 and 2 before you collect any replays. If the strain numbers change later, old profile data goes stale (see section 9 for how to avoid that).

Suggested new files, next to the existing ones:

```
replay.js    reads .osr files
judge.js     turns key presses into 320/300/200/100/50/miss
patterns.js  named pattern finder
profile.js   fits and applies a player profile
store.js     IndexedDB wrapper
md5.js       small MD5 (WebCrypto doesn't have one)
vendor/lzma-d-min.js   LZMA decoder, about 7 KB, MIT
tests/       node --test files
```

---

## 0. Tests and golden file

**In plain English.** Every feature after this one will nudge the numbers. A golden file tells you when it happened by accident. `engine.js` already runs in node and `demo.js` makes a chart with known sections, so this is cheap.

```js
// tests/golden.test.js
const test = require('node:test'), assert = require('node:assert');
const E = require('../engine.js'), { makeDemoOsu } = require('../demo.js');
const gold = require('./golden.json');

test('demo chart ratings did not move', () => {
  const a = E.analyze(E.parseOsu(makeDemoOsu()), 1);
  a.skills.forEach(s => assert.ok(Math.abs(s.rating - gold[s.id]) < 0.05, s.id));
});
```

Run `node --test`. Regenerate `golden.json` on purpose when you change the model, and say so in the commit.

**Recommendation.** Also drop two or three real charts in `tests/charts/` (a stream map, a jack map, an LN map) and snapshot those too. The demo is synthetic, so it can't catch a real-chart edge case.

---

## 1. BPM changes count as speed

**In plain English.** Right now only green lines (SV) count as scroll speed changes. In most mania setups a BPM change also changes how fast notes travel, so a 120 to 240 BPM jump is a 2x speed swing the SV skill never sees.

**How.** In `analyze`, work out the BPM that covers the most time, then multiply each SV by `mainBeatLength / currentBeatLength`.

```js
// sketch, inside analyze() where svRaw is built
var mainBl = reds.reduce(/* beat length with the longest total duration */);
var curBl = reds[0].bl;
tps.forEach(function (p) {
  if (p.unin && p.bl > 0) { curBl = p.bl; sv = 1; }
  else if (!p.unin && p.bl < 0) sv = clamp(-100 / p.bl, 0.1, 10);
  else return;
  var speed = clamp(sv * mainBl / curBl, 0.1, 10);   // was just sv
  /* push { to: p.t, sv: speed } as before */
});
```

**Watch out.** Games differ on this. Make it a switch (`speedMode: 'sv' | 'bpm*sv'`) and default it to whatever matches how you play. The timeline's SV lane then shows the combined speed, which is the number the player actually sees.

**Done when.** A chart with a 2x BPM jump and no green lines shows a 2x step in the SV lane and a nonzero SV rating.

---

## 2. Per-hand and per-column strain

**In plain English.** Column counts tell you what is *hit*, not what is *hard*. Splitting strain by hand shows when one hand is carrying the section, which is a common reason a chart feels harder than its composite.

**How.** Reuse `ema`. For each row, give the row's difficulty to the hand (or column) in proportion to how many of its notes land there.

```js
// sketch, in the per-row loop next to ev.stream etc.
var rowD = Math.max.apply(null, CLASS_IDS.map(function (id) { return ev[id][ev[id].length - 1].d; }));
var left = pop(r.mask & 3), right = pop(r.mask >> 2);
evHand.L.push({ t: r.t, d: rowD * left / r.n });
evHand.R.push({ t: r.t, d: rowD * right / r.n });
// after the loop
series.handL = ema(evHand.L, 1500, GAP, nb);
series.handR = ema(evHand.R, 1500, GAP, nb);
```

Do the same with four lists for columns if you want per-finger.

**UI.** Two thin lanes under the heat lanes, plus a small "hand balance" number (share of total strain on each hand) in the facts panel.

**Don't** feed these into the composite. They're a view of the same strain, not new difficulty.

---

## 3. Compare mode

**In plain English.** Two charts, or the same chart at two rates, side by side. You already load several difficulties from one `.osz`, so the data is there.

**How.**
- Add `state.b`, a second analysis. A "Compare with" dropdown fills it from the same file list. A "vs DT" button runs the same parsed chart at a second rate.
- Radar: draw a second polygon in a different style (dashed, not a second color). Colors are already spoken for.
- Skill table: add a delta column.
- Timeline: draw B's composite strain as a thin dashed line over A's. Lanes stay A only.

```js
function deltas(a, b) {
  return a.skills.map(function (s, i) { return { id: s.id, d: b.skills[i].rating - s.rating }; });
}
```

**Watch out.** The two charts have different lengths. Align on the first note, not on 0:00.

---

## 4. Audio and playhead

**In plain English.** Play the song and watch a cursor travel across the timeline. Strain heat is much easier to judge when you can hear what's happening.

**How.**
1. `zip.js` only keeps `.osu` entries. Make `readOsz` return the audio entry too (the file named in `AudioFilename`). Same `extract` function, nothing new.
2. Decode with `AudioContext.decodeAudioData`.
3. Play with an `AudioBufferSourceNode`. Its `playbackRate` is your rate slider, so audio and timeline stay locked.

```js
// sketch
var ctx = new AudioContext(), src, t0Ctx, t0Tl;
function play(fromMs) {
  src = ctx.createBufferSource(); src.buffer = audioBuf;
  src.playbackRate.value = state.a.rate;
  src.connect(ctx.destination);
  src.start(0, fromMs * state.a.rate / 1000);       // file position = timeline time * rate
  t0Ctx = ctx.currentTime; t0Tl = fromMs;
}
function playheadMs() { return t0Tl + (ctx.currentTime - t0Ctx) * 1000; }   // wall clock = timeline time
```

The timeline already uses scaled time (`t / rate`), so the playhead is just wall-clock time since you pressed play. Draw it in `draw()` and request a frame while playing.

**Watch out.** Pitch rises with rate, like NC. That's fine for analysis. Mention it in a tooltip so nobody thinks it's a bug. Start offset may be a few tens of ms off in some charts; add a nudge control if you notice.

**UI.** Space to play and pause, click the overview to seek, a "follow" toggle that keeps the playhead centered.

---

## 5. Named patterns

**In plain English.** Today there are five classes (stream, jumpstream, ...). Players think in smaller words: trills, rolls, anchors, minijacks. A pattern list that you can click to jump to the spot is more useful than another bar chart.

**How.** `patterns.js`, one function over `a.rows` that returns spans `{ type, t0, t1, rows, ... }`. Rules, kept simple on purpose:

| Pattern | Rule |
|---|---|
| Trill | two row shapes taking turns, A B A B, at least 4 rows (jumptrills count) |
| Roll | single notes stepping one column in one direction, 0 1 2 3 0 or 3 2 1 0 3, at least 5 notes |
| Minijack | one column hit 2 or 3 times in a row |
| Jack run | one column hit 4 or more times |
| Anchor | one column hit every other row while the rest moves, at least 4 hits |
| Chord burst | 4 or more rows in a row with 2+ notes each, within 150 ms of each other |

Rows further apart than about 260 ms never join one pattern.

```js
// (tested) trill detector
for (i = 0; i + 3 < N;) {
  j = i + 1;
  if (rows[i].mask === rows[j].mask || !tight(j)) { i++; continue; }
  while (j + 1 < N && tight(j + 1) && rows[j + 1].mask === rows[j - 1].mask) j++;
  if (j - i + 1 >= 4) { out.push(span('trill', rows, i, j)); i = j; } else i++;
}
```

On the demo chart this found trills, minijacks, jack runs, anchors and bursts in the right sections, and hand-made sequences for each rule came back with the right label.

**Expect overlap.** One stretch can be a trill and a minijack at once. That's fine; list them separately and let the user filter by type.

**UI.** A card with one row per type (count, total time), click to filter, click a span to call `focusOn(t0, t1)`. Draw spans as thin marks on the overview strip.

---

## 6. Hit windows panel

**In plain English.** The tool ignores OD. Showing the windows costs nothing and the judging step needs them anyway.

```js
// (tested) stable ScoreV1 windows in ms
function windows(od) {
  var d = 3 * od;
  return { MAX: 16, w300: 64 - d, w200: 97 - d, w100: 127 - d, w50: 151 - d, miss: 188 - d };
}
```

HR multiplies the windows by 1/1.4, EZ by 1.4. Show them as a small table in "Speed and timing", and next to each the 1/4-snap spacing at the chart's main BPM, so "±30 ms" has some meaning.

**Not sure about.** How windows behave under DT in your game version. Keep it as one function (`windowScale(rate)`, default 1) so it's a one-line fix once you compare against a real DT replay.

---

## 7. Replay loading

**In plain English.** A replay (`.osr`) has no notes in it. It has who played, which map (by MD5), their score, and a list of "which keys were held at this time". You need the matching `.osu` to make sense of it.

**What's in the file.** In order: mode (byte), version (int), map MD5, player, replay MD5 (strings), then six shorts: 300, 100, 50, MAX, 200, miss. After those: score (int), max combo (short), perfect (byte), mods (int), life bar (string), date (long), data length (int), then the LZMA data. Strings are `0x00` for empty, or `0x0b`, a variable-length size, and the UTF-8 bytes.

The data decompresses to text: `w|x|y|z,w|x|y|z,...`. `w` is ms since the previous frame, `x` is the keys held (bit 0 is the left column). The first frames are skip frames with bit 8 set, so mask with `& 15`. The last frame has `w = -12345` and holds the random seed; skip it.

```js
// (tested) frames to press and release times per column
function keyEvents(frames) {
  var down = [[], [], [], []], up = [[], [], [], []], prev = 0;
  frames.forEach(function (f) {
    for (var c = 0; c < 4; c++) {
      var now = (f.keys >> c) & 1, was = (prev >> c) & 1;
      if (now && !was) down[c].push(f.t); else if (!now && was) up[c].push(f.t);
    }
    prev = f.keys;
  });
  return { down: down, up: up };
}
```

**LZMA.** Browsers can't do it natively (`DecompressionStream` has no LZMA). Vendor the decoder from the `lzma` npm package (`lzma-d-min.js`, 7 KB, MIT). It sets a global `LZMA` and takes a callback, so wrap it in a Promise. This worked against a real `xz --format=lzma` stream in node.

**MD5.** The replay names its map by MD5 of the `.osu` file bytes. `zip.js` currently decodes to text, so change `readOsz` to also return the raw bytes. A small MD5 function (about 25 lines) matched Node's `crypto` on files of every length around the block boundaries. Use it for two things: pairing a replay with a loaded chart, and warning "this replay is for a different version of the map".

**Mods.** Read them from the header: DT or NC means rate 1.5, HT means 0.75. Run the analysis at that rate so the strain bins line up. Mirror flips the chart's columns, not the keys. Random can't be undone, so show a notice and skip that replay.

**Not sure about.** Whether frame times are in song time for DT replays. The usual understanding is yes, which is why the judging step matches on unscaled chart times. The reconcile check in step 8 will show it if that's wrong.

---

## 8. Judging

**In plain English.** For each note, find the press that hit it, measure how early or late, and grade it. This is the piece that turns a replay into "where did this player lose accuracy".

**The rule, per column.** For each press `p`, in order:
1. Every unjudged note whose time plus the miss window is already behind `p` is a miss.
2. Take the first unjudged note. Error is `p - note.t`.
3. If the error is earlier than minus the miss window, it's a stray press and hits nothing. Otherwise grade by the absolute error.

```js
// (tested) core of it
for (;;) {
  while (ni < notes.length && out[ni].g !== null) ni++;
  if (ni < notes.length && notes[ni].t + W.miss < p) { out[ni].g = 'miss'; ni++; } else break;
}
var err = p - notes[ni].t;
if (err < -W.miss) continue;
out[ni].g = grade(Math.abs(err), W);
```

Long notes: the press grades the head, then the first release after it grades the tail against the end time, with windows about 1.5x wider. No release, or one far outside the window, is a tail miss. A long note counts as the worse of its head and tail.

**Points per note** follow the game the replay came from. Stable: MAX 1, 300 1, 200 2/3, 100 1/3, 50 1/6, miss 0. Lazer: MAX 305, 300 300, 200 200, 100 100, 50 50, miss 0, all divided by 305.

**One behavior to expect.** If a player skips a note, their next press in that column can land on the skipped note, as a bad hit, and the note after it is then a miss as well. That's how the game works, but it means one missed note often shows up as two bad judgements.

**Self-check, built in.** The replay header stores the player's 300/200/100/50/miss counts. After judging, compare them with yours and show the gap. A few percent is normal (the LN rule above is a guess). A big gap means a wrong assumption, probably window scaling, LN tails, or time offset, and you'll see which grade is off. Don't let the profiler use a replay that fails this check by more than, say, 5%.

**Output the profiler needs.** Roll results into the engine's 250 ms bins, so they line up with the strain series:

```js
// (tested)
a.notes.forEach(function (note, i) {
  var b = Math.min(a.nb - 1, Math.floor(note.t / a.binMs));
  n[b]++; pts[b] += per[i].pts;
});
```

On a synthetic replay built from the demo chart (every fifth note skipped, ±10 ms noise) the pipeline read the file, decompressed it, rebuilt the key times, judged all 1048 notes, and binned every one.

---

## 9. Profiler

**In plain English.** Every player has a point where each skill falls apart. Stream might hold up to 5★, jacks only to 3★. With enough replays you can estimate those points, then run any chart through them and predict where that player drops and why.

**The model.** For each 250 ms bin you have the strain of every skill, and how many points the player earned there. Give each skill a "breaking point". A bin's load is how close its hardest skill is to the player's breaking point for it:

- load = the 6-norm of (strain / breaking point) across skills (same blend the composite uses)
- predicted accuracy there = high when load is well under 1, falling off as it passes 1

```js
// (tested on simulated data)
function load(v, ceil) { var s = 0; for (var k = 0; k < K; k++) s += Math.pow(v[k] / ceil[k], 6); return Math.pow(s, 1 / 6); }
function predict(v, ceil, top, w) { return 0.3 + (top - 0.3) / (1 + Math.exp((load(v, ceil) - 1) / w)); }

function loss(bins, ceil, top, w) {
  var s = 0;
  bins.forEach(function (b) { var d = b.pts / b.n - predict(b.v, ceil, top, w); s += b.n * d * d; });
  for (var k = 0; k < K; k++) s += 2 * Math.pow(Math.log(ceil[k] / 6), 2);   // pulls unseen skills toward 6
  return s;
}
```

**Fitting.** Nothing fancy: nudge each breaking point up and down by a shrinking step and keep any change that lowers the loss. About 20 lines, no libraries.

```js
function fit(bins) {
  var ceil = new Array(K).fill(6), top = 0.97, w = 0.15, best = loss(bins, ceil, top, w), step = 0.4;
  while (step > 0.02) {
    var moved = false;
    for (var k = 0; k < K; k++) [1, -1].forEach(function (dir) {
      var old = ceil[k]; ceil[k] = old * Math.exp(dir * step);
      var l = loss(bins, ceil, top, w);
      if (l < best) { best = l; moved = true; } else ceil[k] = old;
    });
    if (!moved) step /= 2;
  }
  return ceil;
}
```

**How it did.** I simulated a player with known breaking points, generated noisy results over the demo chart at four rates (886 usable bins), and fitted. It recovered stream, jumpstream, handstream, stamina, SV and jacks within 0.1, long notes within 0.2, and chordjack within 0.5 (it shares columns with jacks, so the two are harder to pull apart). It took 94 ms. Two skills (release, rhythm) came back at the neutral 6.0 because the demo barely tests them. That's the right behavior with thin data, and it's why you want the next point.

**Show confidence.** Per skill, add up how much of the "load" in the bins came from that skill. If it's small, the UI should say "not enough data" instead of showing a number. Without this the profiler will confidently report breaking points for things the player has never been tested on.

**Predicting a new map.** Run `analyze` (at the replay rate you care about), apply `predict` to each bin, and give back:
- expected accuracy (note-weighted mean)
- the stretches where predicted accuracy is under some line (say 90%), shaded on the timeline
- for each of those stretches, the skill with the highest strain/breaking-point ratio. That's the "this is what will get you" label

**What to store.** Don't store strain vectors. If you change the engine later they're wrong and you can't rebuild them. Store the `.osu` text (once per MD5) and, per play, the per-note timing errors. Rebuild the bins on load. A few hundred KB per play is fine for IndexedDB, and an engine change then costs one re-run, not a lost profile.

```js
// store.js shape
maps:  { md5, text }
plays: { replayMd5, mapMd5, player, mods, rate, date, errs: Int16Array }   // errs[i] = ms error for note i, or a miss flag
```

**Watch out.**
- Skills overlap. A player who only plays jumpstream maps will have unreliable jack numbers, which is what the confidence line is for.
- A bad day pulls the profile down. Weight recent plays a bit more and show the spread between plays.
- Don't mix players. Key the profile on the name in the replay and let the user pick.
- Let the user export and import the profile as JSON.

---

## 10. Batch table

**In plain English.** Drop a folder of `.osz` files, get one sortable table: title, difficulty, composite, each skill, length, notes per second. Click a row to open it.

`loadFiles` already accepts several files. Analyze them one at a time with a pause between each so the page doesn't freeze:

```js
for (var i = 0; i < charts.length; i++) {
  rows.push(summary(E.analyze(E.parseOsu(charts[i].text), 1)));
  if (i % 5 === 4) await new Promise(function (r) { setTimeout(r, 0); });   // let the UI breathe
}
```

Keep only the ratings in memory, not the full analysis, then re-analyze the chart you open. Past roughly a hundred charts, move this into a Web Worker.

**Nice extra.** Once the profiler exists, add a "predicted acc" column. That turns the table into "what should I play next".

---

## 11. Practice export

**In plain English.** Take a hard section and save it as its own small `.osu` so you can drill it in game.

**Version 1 (easy).** Copy the chart, keep only the hit objects inside the section, add `PreviewTime` at its start. Keep every timing point and the original audio. Times stay as they are, so the game plays the real song, with notes only in your section; the intro skip gets you there.

```js
var keep = objs.filter(function (o) { return o.t >= t0 - 500 && o.t <= t1 + 500; });
// write [HitObjects] from `keep`, set PreviewTime: Math.round(t0)
```

**Version 2 (later).** Cut the audio to the section (decode, slice, encode to WAV, about 25 lines), shift all times by `-t0 + 2000`, and save it all as a new `.osz`. Same zip format you already read, so you only need a writer for it.

Skip pre-baked rates. In game, DT and HT already do that.

---

## 12. Polish

Small, independent, do them whenever:

- **Skill toggles** in the timeline legend, so you can look at one skill's heat on its own.
- **Pinned tooltip.** Click to pin, Escape to release. Right now the tooltip vanishes when the mouse leaves.
- **Export PNG.** Draw the radar SVG and the timeline canvas into one canvas, `toBlob`, download.
- **Export JSON** of the full breakdown. This is the real way to share results; the chart itself can't go in a URL.
- **URL hash** for rate, difficulty index and view window. Useful for reloading, not for sharing, since the chart still has to be loaded by hand.
- **Keyboard:** space play/pause, arrows pan, `f` fit.

---

## 13. Calibration

**In plain English.** The scale is arbitrary on purpose, but the skills still need to be on the same footing. If 8★ stream and 8★ jacks aren't equally hard, the composite and the profiler both drift.

**How.**
1. The profiler already tells you something: if most players break at similar strain for stream and jumpstream, the `ref` values in `CLASS_PARAMS` are about right. If one skill's breaking point is always far from the others, its `ref` is off.
2. For an outside anchor, collect 20 to 30 charts whose difficulty you trust (a ranking you agree with is enough, it doesn't have to be a real star rating), and nudge each `ref` until the engine's order matches. Put the script in `tools/calibrate.js` so it's repeatable.
3. Re-run the golden test and commit the new numbers on purpose.

Do this last. It matters more once there's real replay data to check it against.

---

## Things I'd confirm against a real replay before trusting the output

These are the guesses in the plan. Each one shows up in the reconcile check in step 8 if it's wrong:

1. Frame times for DT/HT replays are in song time, not real time.
2. Hit windows don't change with rate (or how they do).
3. Long-note release windows are about 1.5x the head windows, and a long note scores as the worse of its two ends.
4. HR/EZ scale the 300 to 50 windows but not the 16 ms MAX window.
5. BPM changes alter scroll speed in the game version you play.

The first replay you load should be one you remember playing, ideally a clean one and a messy one, so you know what the output should look like.

---

## Implementation status (workspace pass)

The roadmap modules are now wired into the no-build browser page. `addon.js` adds the UI for compare, audio/playhead, named patterns, timing windows, replay judging, player profiling, batch analysis, practice export, and exports. `store.js` adds an IndexedDB wrapper with a Node memory fallback; `calibration.js` fits the five pattern-class reference values against a trusted ordering.

| Roadmap item | Current workspace status |
|---|---|
| 0 Tests and golden file | Implemented; both BPM×SV and SV-only baselines are covered. |
| 1 BPM-aware speed | Implemented with SV-only compatibility switch. |
| 2 Hand/column strain | Implemented as diagnostic lanes, excluded from composite. |
| 3 Compare mode | Skill delta table and dashed composite timeline overlay; aligns at first note. |
| 4 Audio/playhead | Reads the chart's `AudioFilename` from an `.osz`, decodes it, plays/seeks, and follows the playhead. |
| 5 Named patterns | Pattern spans are listed, filtered, and clickable. |
| 6 Hit windows | OD-based ScoreV1 table and quarter-beat spacing. |
| 7 Replay loading | `.osr` parser, bundled LZMA, map MD5 check, and mod rate detection. |
| 8 Judging | Per-column head/tail judging and replay-header reconciliation. The LN and rate-window assumptions still need real replay validation. |
| 9 Profiler | Fitting, evidence display, chart prediction, and under-90% limiter stretches. In-session fitting is supported; durable replay rehydration/rebuild from stored errors is not yet complete. |
| 10 Batch table | Multi-file chart analysis with UI yields every five input files. No Web Worker yet. |
| 11 Practice export | Exports the selected time window with a 500 ms margin and original timing/audio references. |
| 12 Polish | Skill-lane toggles, pinned tooltip, keyboard play/pause, URL view state, JSON and timeline PNG export. PNG currently contains timeline + overview, not the radar. |
| 13 Calibration | Rank-fit helper for loaded charts, exported class refs. Use 20–30 trusted charts as recommended; the tool accepts three or more for experimentation. |

Known validation limits: browser playback, real `.osr` reconciliation (especially LN tails and rate behavior), and a visual browser pass have not been verified against the user's actual game/version. Do not treat profiler or calibration output as authoritative until those checks are done.

---

## To-do list (2026-12-21)

Numbers match the ones used in discussion, so keep them stable.

### Previously completed before the 2026-12-21 enhancement pass
- Lazer replays score MAX as 305
- "Synthetic demo" label no longer shows on real charts
- 4. Judged replays are kept after a reload
- 6. Sidebar to jump to sections and choose which show
- Saved profiles per player, with a player picker and removable plays

### Known issues before the 2026-12-21 enhancement pass
- Imported profiles could be lost if you changed speed model or refit with no saved plays. **Fixed:** a saved/imported profile is retained when no included plays are available to rebuild it.
- SUPERNOVA replay: was 19 judgements off, now 5 of 6132 after fixing lazer miss timing and hold re-presses. The Macropolis fixture moved from 1 to 2 of 1445.
- Hit windows previously ignored DT/HT rate, and HR/EZ did not change the MAX window. **Implemented, awaiting game-version replay validation:** stable and lazer timing windows now apply their respective rate/mod scaling assumptions.

### Approved QoL
- [x] 1. Set the chart rate from the replay
- [x] 2. Pick the matching difficulty automatically
- [x] 3. Accept several replays at once
- [x] 7. Remember speed model and tool tab
- [x] 8. Recent charts list
- [x] 9. Add a second file for comparison without replacing the first
- [x] 10. Shortcut list on `?`
- [x] 11. Pinch to zoom and zoom buttons on phones
- [x] 12. Wider skill bars on phones
- [x] 13. Sortable batch table
- [x] 14. Mention `.osr` in the drag-and-drop overlay
- [x] 15. Keep "SV only" as default and correct the README

### Lazer-inspired UI
- [x] 16. Results card with grade ring, accuracy, combo and judgement counts (replaces 5)
- [x] 17. Settings-style sidebar with icons, current-section marker and search
- [x] 18. Song-select style difficulty panels
- [x] 19. Song-select style chart header

### Profile (proposed, not yet picked)
- [x] 20. Player card: play count, average accuracy, grade counts, best plays, recent activity
- [x] 21. Local ranking for each chart
- [x] 22. Exclude a play from the fit without deleting it
- [x] 23. Full backup and restore, including plays
- [x] 24. Accuracy and skill graphs over time
- [x] 25. "What to play next"
- [x] 26. Weak-skill summary linking to practice sections
- [x] 27. Suggest charts for skills without enough data

Profile data covers only replays loaded into the page. Reading an osu! account would need a server.

### Big changes (proposed)
Suggested order: 28, 30, 29, then 32. 31 can happen at any time.

- [x] 28. HP graph for replays, including near-fails. Follow lazer's `ManiaHealthProcessor` (no passive drain). Accept partial replays saved from a failed play
- [x] 29. "Most likely to fail" detector. Needs predicted judgement spread, not just points per note
- [x] 30. Fatigue: per-hand load that builds up and recovers in breaks
- [x] 31. Better patterns: jumptrills, split trills, gluts, shields, inverse
- [x] 32. Predicted grade and accuracy range (builds on 29)

### Test material wanted
- The issue's `exports.zip`
- The LORELEI [MIDDLE] replay and `.osz` (in game: 90.87%)
- Long plays that faded near the end, and failed replays
- Charts with patterns named where they occur


---

## Implementation status (2026-12-21 enhancement pass)

All approved QoL, Lazer-inspired UI, profile, and proposed big-change items above now have an implementation in the workspace. The status below distinguishes implemented behavior from validation that still needs external replay material.

| Item | Implementation status |
|---|---|
| 1. Replay chart rate | Reads DT/NC/HT and lazer speed-change mod settings, then analyzes at that rate. |
| 2. Matching difficulty | Stable replays use exact beatmap MD5. Full lazer replays use judgement count. For partial/ambiguous cases, a manually selected difficulty is trusted; otherwise the app asks the user to select one rather than guessing. |
| 3. Multiple replays | Multiple `.osr` files can be queued and judged in sequence. |
| 7. Remember settings | Stores speed model and selected tool tab in IndexedDB. |
| 8. Recent charts | Stores recently opened chart text by MD5 and restores it locally. Restoring a recent `.osu` does not recreate `.osz` audio. |
| 9. External compare | Loads a second `.osu` or `.osz` comparison without replacing chart A. |
| 10. Shortcuts | `?` opens the shortcut dialog; Space, arrows, plus/minus, F, and Escape are wired to their documented timeline/playback actions. |
| 11–12. Phone timeline | Pinch zoom, zoom buttons, and wider mobile skill bars are implemented. |
| 13. Sortable batch | Chart, composite, length, NPS, and individual skill columns sort in either direction. |
| 14. Replay drop overlay | Mentions `.osr` and multiple replay support. |
| 15. SV-only default | Browser UI defaults to SV-only; README now documents the UI default separately from the engine API default. |
| 16–19. Lazer-style UI | Results grade ring/card, settings-style searchable sidebar, active section marker, song-select difficulty panels, and chart metadata header are present. |
| 20–27. Player profile | Player statistics and grade counts, best plays, local ranks (same map/rate/scoring), fit exclusion, full backup/restore, accuracy and skill-limit history, weak-section links, local next-chart suggestions, and insufficient-evidence guidance are present. Suggestions operate on charts currently loaded in the page; there is no server-side osu! account lookup. |
| 28. Health | Adds a no-passive-drain lazer health simulation, including partial plays. This is computed from judged results, not read as an exact live health trace from every replay. |
| 29. Failure prediction | Learns judgement distributions from saved plays and estimates misses and worst-window risk. This is an empirical local prediction, not a guaranteed fail detector. |
| 30. Fatigue | Adds left/right load accumulation and recovery as an explicitly labelled heuristic. |
| 31. Extra patterns | Adds jumptrill, split-trill, glut, shield, and inverse heuristics. These can overlap and are not claimed as an official taxonomy. |
| 32. Grade prediction | Adds an empirical grade estimate and an accuracy interval from saved judgement outcomes. |

### Validation limits after this pass

- `npm test` passes **50 tests** in the supplied workspace.
- The included real lazer replay fixture validates an unmodded 1.0x replay. The new HR/EZ and rate window scaling, long-note tail assumptions, partial replay detection, and custom-rate frame-time convention still need more real replays from the user's exact osu!stable/lazer version.
- The reported SUPERNOVA 19-judgement mismatch cannot be resolved without its `exports.zip` and the source replay/chart. Those assets were not in the uploaded workspace.
- The requested LORELEI [MIDDLE] replay/chart, long near-fails, failed replays, and named-pattern examples were also not supplied.
- A complete visual browser pass and real audio playback pass could not be verified in this workspace. The automated Node tests and JavaScript syntax checks cover the pure analysis modules, not every browser-specific interaction.
