# Improvements backlog

From a review of the code, design and architecture on 2026-12-15 (at `c2a275a`; 197 tests
passing, `tsc` clean). Rough priority: bugs first, then architecture, data model,
performance and smaller points.

Status: `[ ]` open · `[x]` done.

**Where it stands** (2026-12-15): all 23 items of the first review are done; the second
review's items are at the end. 256 tests pass (197 at the review),
`tsc` is clean. `main.ts` went from 1,672 lines and 47 top-level `let`s to 1,060 lines and 14.

| Items | Commit |
|---|---|
| B1–B4 | `9a0361f` |
| A1–A6, S1, S2 | `0420009` |
| D1–D4 | `e9bf953` |
| P1–P2, and the measuring tools | `86c6325` |
| S3, S4 | `7ca5014` |
| A7, S5 | `49509b5` |
| P3 | `42ce035` |

(Line numbers in the done items are as of the review; the code has moved since.)

## Bugs

- [x] **B1. `beamEta` throws after you harvest a Husk the beam is draining.**
  `src/core/keeper.ts:150` (`lampEta`) reads the top of `world.stacks[lamp.husk]`. But
  `lamp.husk` is only cleared on the next simulation step (20 Hz), while the HUD runs every
  frame (~60 Hz). If you harvest that Husk while the Keeper can see you, `updateBeamUi`
  calls `lampEta` on an empty stack, and `entityEnergy(undefined)` throws a TypeError.
  It was reproduced in a throwaway test. three.js requests the next frame before calling
  ours, so the game doesn't freeze, but it skips a frame or two and logs the error.
  *Fix:* guard the top of the stack (`top?.kind === 'husk'`), or clear `lamp.husk` in
  `harvest()`. Add a regression test: hold a Husk, pop it, call `beamEta`.

- [x] **B2. Loading a play log can inject HTML, and it persists.**
  `isRun` (`src/playLog.ts`) checks only that `code` is a string. `levelName` in
  `src/statsScreen.ts:16`/`:122` puts it into `innerHTML` without escaping it. The same goes
  for `campaign`, `cause`, `relaysDrained` and `energyEnd`, which aren't validated at all.
  The imported data is saved to localStorage, so it's rendered again every time the stats
  screen opens. The stats screen invites loading logs "from another browser", so a log
  shared by someone else is a real way in.
  *Fix:* validate the type of every displayed field in `isRun`/`mergeLog`, and escape every
  value interpolated into HTML.

- [x] **B3. A bad `stars` value breaks the stats screen for good.**
  `stars(n)` (`src/statsScreen.ts:12`) does `'☆'.repeat(3 - n)`, so `stars: 4` (or a
  negative or fractional value) in an imported log throws a RangeError. That log is saved,
  so the stats screen throws every time until localStorage is cleared.
  *Fix:* clamp `stars` to an integer from 0 to 3 on import, and make `stars()` defensive.

- [x] **B4. Energy can quietly disappear.**
  `randomEmptyCell` (`src/core/sim.ts:282`) gives up after 64 random tries and returns -1.
  The drained energy then vanishes instead of becoming moss. That breaks the conservation
  invariant the energy star relies on (`energyStarFor`).
  *Fix:* fall back to a full scan of the empty tiles. If there truly are none, keep the energy
  somewhere (for example with the Wisp or the lamp) rather than dropping it.

## Architecture

- [x] **A1. Make the screen state explicit.**
  `src/main.ts` (1,672 lines, 47 top-level `let`s) spreads the screen state across separate
  booleans: `title`, `flyover`, `menuOpen`, `paused`, `tutorial`, `mode` and `world.status`.
  The keydown handler (`main.ts:1446`) works out which screen is active through a long
  chain of early returns, and each new screen has added another branch.
  *Proposal:* one `Screen` state (`title | flyover | playing | paused | won | lost`, plus
  overlays such as the menu, stats, browser, maker and lines panel), with input routed to
  the active screen.

- [x] **A2. Event subscribers instead of the `if` ladder.**
  `act()` (`main.ts:726`) tests each event type five or six times in a row: for sound
  effects, music, taunts, messages, the play log and effects. `simulate()` (`main.ts:956`)
  does the same.
  *Proposal:* `act()`/`simulate()` apply the change and dispatch `ActionEvent | SimEvent`.
  Audio, Keeper taunts, messages, effects and the run recorder each subscribe. This shrinks
  `main.ts` the most for the least risk, so do it first.

- [x] **A3. Move play-log recording into a `RunRecorder`.**
  Logging is mixed into the game loop: `countAction`, the `run.*` updates inside
  `simulate()`, `run.searches`/`run.refound` found by comparing `keeper.search` before and
  after each step, and the `wasLit` check for being spotted.
  *Proposal:* a `RunRecorder` that consumes events (it pairs with A2).

- [x] **A4. Let the simulation emit the facts the game loop works out today.**
  New `SimEvent`s: `searchStarted`, `refound` and `spotted` (entering a beam). Then
  `main.ts`, the play log and the playtest bot all count them the same way.

- [x] **A5. Keep the game's rules in the core.**
  `updateFlyover` (`main.ts:441`) and the title loop re-implement the beam's turning
  (`lamp.yaw += speed * dt`). The tutorial changes `world.hatchScale` directly
  (`main.ts:615`). Expose core helpers for these (for example `sweepLamp(world, lamp, dt)`,
  `setHatchScale`) instead.

- [x] **A6. Split up the rest of `main.ts`.**
  Candidates: the HUD and beam UI (`updateHud`, `updateBeamUi`, `describeTarget`), the menu
  (`openMenu`, `controlsHtml`, `creditsHtml`), the flyover, the title screen and the energy
  motes. Once A1–A3 are done, this is mostly moving code.
  *Done:* `main.ts` went from 1,672 to about 1,040 lines. The pieces now live in `src/game/`
  (events, run recorder, reactions, flyover, title screen), `src/ui/` (HUD, menu, messages,
  end screens) and `src/audio/keeperSpeech.ts`. What's left in `main.ts` is the wiring, the
  screen state, level loading, actions and the frame loop. Input routing has since moved to
  `src/input/router.ts` (S3). The other candidate is A7.

- [x] **A7. Group the level being played into one session object.**
  `main.ts` (1,085 lines, 21 top-level `let`s) still keeps the level being played in
  separate variables: `world`, `spec`, `levelSeed`, `tutorial`, `energyGoal`, `beams`, the
  run recorder and others. `loadLevel` resets each by hand, and forgetting one carries state
  over from the last level.
  *Proposal:* a `Session` built by `loadLevel` that holds them all, so a new level means a
  new object. It also gives the screen flow (S5) something to test without a browser.
  *Done:* `Session` (`src/game/session.ts`) holds the code, spec, world, energy goal,
  campaign index and tutorial progress; `startSession` builds it, and it is null on the
  title and in the flyover. The level's label, next level, start notices and page address
  are worked out from it. `main.ts` keeps 14 top-level `let`s (from 21).

## Data model

- [x] **D1. A type per entity kind.**
  `Entity` has optional `level?`, `fed?`, `grow?`, `lit?` and `drained?`, which only make
  sense for some kinds. A union per kind (`{kind:'seed', level, fed, grow}`, `{kind:'husk',
  drained}` …) would remove most of the `?? 0` and let the compiler check the code.
  *Done:* `MossEntity`, `ShardEntity`, `HuskEntity` and `SeedEntity` in
  `src/core/world.ts`, with `newEntity` setting the defaults.

- [x] **D2. Store resolved options on `World` once.**
  `World` copies `WorldOptions` as optional fields (`beamScale?`, `relayReach?`,
  `hatchScale?`, `drainScale?`, `searchTime?`, `keeperFade?`), with a `?? 1` default at
  every use. Store one resolved `Required<…>` options object instead.
  *Done:* `world.rules`, filled in by `rulesFor` when the world is created.

- [x] **D3. Store the tier on `LevelSpec`.**
  `tierOfSpec` (`src/core/levels.ts:104`) finds the tier by comparing
  `t.options === s.options`. A spread, a clone or a deserialised spec gives -1 without any
  error, which falls back to `ENERGY_SHARE` and logs tier 1. `relays` is also stored twice:
  in `LevelSpec.relays` and in `options.relays`.
  *Done:* `LevelSpec.tier` (null for the tutorial). A test copies, spreads and
  JSON-round-trips specs and checks they keep their tier. `relays` now lives only in
  `options.relays`.

- [x] **D4. Rename `seed` in `main.ts`.**
  The variable `seed` (the level code) still sits next to `kind: 'seed'` (the Seed object).
  Rename it to `levelSeed` or `code`, as the docs already do in what players see.
  *Done:* `levelSeed`.

## Performance

Measured on 2026-12-15 with two tools added for this:

- `npm run perf`: headless and deterministic. Each Peaks level is played idle for 60 s at
  60 frames and 20 steps a second, timing the simulation and the HUD's beam work.
- `__vantage.bench({ level, seconds })` in a dev build: replays a fixed scene frame by frame
  (the live loop paused) and times each part of a frame (`src/perf.ts`).

Before any change, a frame on level 46 (Peaks, 5 lamps) cost about 1.6 ms of CPU, out of a
16.7 ms budget at 60 fps; after P1 and P2 it is about 1.5 ms. The game is far from
CPU-bound on the machine measured. GPU time isn't measured, and on a weaker machine the GPU
is more likely to be the limit than these numbers.

- [x] **P1. Stop rebuilding every entity mesh on each change.**
  `EntityView.rebuild` now keeps each entity's object by id. It builds objects only for new
  entities, or ones whose look changed, and removes the gone ones.
  *Measured:* a refresh's mesh work dropped from 0.66 to 0.34 ms (level 46) and from 0.81
  to 0.24 ms (level 1). Objects built in 20 s dropped from 294 to 0 (level 46) and from
  1,148 to 20 (level 1), so far less garbage. Refreshes are rare (13–29 in 20 s), so the
  average frame gains under 0.02 ms.

- [x] **P2. Cache the per-frame sight tests.**
  `beamReport` (`src/core/keeper.ts`) works out what the beams mean for the Wisp once per
  simulation step and after each change. The HUD and the beam's hum read it every frame,
  with the same values as before (a test checks it step by step).
  *Measured:* headless, the HUD's beam work dropped from 0.123 to 0.022 ms a frame (mean of
  Peaks levels, 5.6× less). In the browser it dropped from 0.13 to 0.04 ms.

- [x] **P3. The beam volumes recompute their horizon every frame.**
  This is the largest CPU cost in a frame, and it wasn't in the review: the review guessed
  P1/P2. Each beam's light volume (`BeamVolume.update`, `src/render/beamVolume.ts`) samples
  the terrain 32 × 64 times every frame to shape its shadows, then uploads a texture. That
  costs about 0.15 ms per lamp. On level 46 that's 0.6 ms for the four Relay lamps plus
  about 0.15 ms for the Keeper's, nearly half of the frame's CPU.
  *Options:* recompute only when the beam has turned by a fraction of a slice. Or sample the
  terrain around each lamp once per level, in polar form, and read the horizon from that
  table each frame. Check that it looks the same, because it changes what you see.
  *Done:* each beam caches, around its lamp, the steepest rise of the land along 2,048
  directions at 128 distances, sampling a direction the first time the beam sweeps over it;
  each frame's shadow map is read from that, and not redone while the beam holds still.
  *Measured* (level 46): the Relay beams' shadows went from 0.60 to 0.06 ms a frame, the
  Keeper's view from 0.16 to 0.06 ms. The whole frame stayed at about 1.57 ms: the bench is
  GPU-bound on the machine measured, so the time saved went into waiting on the GPU. The
  first frame of a level costs 1–2 ms more while the caches fill.
  *Looks:* the shadow map is identical or within 2 of 255 for about 94% of its values
  (average under 1, worst 13), and the rendered frames differ less than the scene's own
  flicker. The exact method stays as the reference: `tests/beamVolume.test.ts` checks the
  cache against it, and `__vantage.beamShadows('exact')` switches to it in dev builds.

## Smaller points

- [x] **S1.** Remove the stale `// M8: adaptive music on top of M7…` header in `main.ts`.
- [x] **S2.** `faceNearestMoss` writes out hex distance by hand; use `hexDistance`.
- [x] **S3.** Add tests for the input routing and the menu and screen flow. They have none
  today, and A1 makes them testable.
  *Done for keys:* `routeKey` (`src/input/router.ts`) decides what each key does from the
  game's state, with 19 tests. The screen changes themselves are S5.
- [x] **S4.** `gamelogs/` is untracked: add it to `.gitignore` if the logs aren't meant to
  be committed.
- [x] **S5.** Test the screen changes: `loadLevel`, `showTitle`, `startTierFlyover` and
  `endTierFlyover` in `main.ts` set the screen, the menu, pause and the panels by hand, and
  nothing checks them outside a browser. Easier after A7.
  *Done:* the screen and what is open over it (menu, pause, end of level, view mode) is a
  `Flow` changed only by `nextFlow` (`src/game/flow.ts`); `main.ts` puts each change on the
  page in one place (`go`). Tests cover each change, the rules (what pauses, when the menu
  opens), a run through the screens by keyboard with `routeKey`, and the session.

## Suggested order

Done: bugs, then events and the run recorder, then the screen state and splitting
`main.ts`, then the data model, P1–P2 and S3–S4, then A7 and S5, then P3. Nothing is left.

Dev tools added along the way: `npm run perf` (headless timings), and in dev builds
`__vantage.bench`, `__vantage.beamShadows`, `__vantage.liveLoop` and `__vantage.drawFrame`
(draw one frozen frame, for still comparisons).

# Second review

From a second review on 2026-12-15 (at `0ba0a7f`; 256 tests passing), this time measuring
the GPU too. Measured on level 46, on the same machine as before:

| | Per frame |
|---|---|
| CPU | ~1.5 ms |
| GPU, as shipped (2515×2006 pixels) | 3.2–4.3 ms |
| GPU, effects off (no bloom or haze) | 2.7–3.0 ms |
| GPU, at 0.7× resolution (half the pixels) | 1.6–2.0 ms |
| Draw calls / triangles | 29–45 / 15–20k |

GPU time is measured with WebGL timer queries (`EXT_disjoint_timer_query_webgl2`) around
`__vantage.drawFrame`, median of 40 frames, three alternating rounds.

## Bugs

- [x] **B5. GPU memory leaks on every level load.**
  `KeeperView.build` and `RelayLampView.build` disposed their lit-tile `InstancedMesh` with
  `dispose()`, which in three.js frees only the instance buffers, not the geometry or the
  material. So each load leaked the Keeper's tiles, and on levels with Relay lamps theirs
  too. (The review's "3 per load" was 3 per pair of loads, alternating level 1 and
  level 46: the Keeper's tiles twice, the Relay lamps' once.)
  *Done:* both views build their tiles with `litTileMesh` and free them with
  `disposeInstanced` (`src/render/litTiles.ts`), which frees the geometry and material too.
  `tests/viewDisposal.test.ts` checks that rebuilding each view frees everything; it fails
  on the old code. In the browser, `renderer.info.memory.geometries` now stays flat across
  reloads (16 on level 1, 29 on level 46, title round trips included). Level 1 sits at 21
  instead of 16 once level 46 has been visited, and stays there: those 5 are all still in
  the scene (likely weather or sky objects level 46's palette created), so they are kept,
  not leaked.

## Performance

- [x] **P4. GPU time follows the pixel count.**
  Halving the pixels halves GPU time; draw calls and triangles are low. The machine
  measured has room to spare, but on high-resolution laptops and weaker integrated GPUs the
  cost grows with the screen. `antialias: true` on the page's canvas is likely wasted:
  everything is drawn into the composer's own 4× multisampled target first.
  *Options:* turn off the canvas's antialias and measure; a resolution scale that lowers
  itself when frames run slow, or a quality setting.
  *Done, step 1:* the canvas has no multisampling now. The picture is the same (no pixel of
  a full-resolution crop differs by more than 1/255; the scene's own flicker is up to 3),
  and the canvas no longer needs a multisampled buffer (by calculation about 160 MB of GPU
  memory at 2515×2006). GPU time didn't measurably change: the canvas's resolve happens when
  the frame is shown, outside what timer queries see. `__vantage.gpuTime()` is back in dev
  builds (`src/dev/gpuTime.ts`): it times the bench's fixed scene, one frame per refresh.
  Its frame times fall in two groups (about 3 and 11 ms here), so its median is noisy:
  compare before and after, and look at the 10th and 90th percentiles too.
  *Done, step 2:* a resolution setting in the menu: auto (the default), 100%, 75% or 50% of
  the screen's pixels across (`src/render/resolution.ts`). Auto judges frames half a second
  at a time: under ~54 fps it steps down (1, 0.85, 0.7, 0.6, 0.5); after 4 s at ~58 fps or
  more it tries a step sharper. A step that runs slow within 2 s is not tried again for
  10 s, then 20, 40, up to 2 minutes. Frames over 0.25 s, and those just after a change
  (the switch itself is slow), are not judged. Tested in `tests/resolution.test.ts`.
  *Measured* (level 46, GPU time per frame, 10th / 90th percentile): 100% 2.5 / 11 ms,
  75% 1.5 / 6.6 ms, 50% 0.8 / 3.4 ms. In the browser, with 30 ms of extra work per frame,
  auto went to 50% in 2 s, and back to 100% 17 s after the load stopped.
  *Limits:* auto can't tell a slow GPU from a slow CPU, and lowers the resolution either
  way; and it aims at 60 fps, so a 50 Hz screen reads as slow and drops to 50%.

- [x] **P5. Relay meshes are rebuilt on every world change.**
  `RelayView.rebuild` (called from `refresh`) throws away and rebuilds every Relay mesh,
  the pattern P1 fixed for entities. Few Relays, so it costs little.
  *Done:* `RelayView.build` builds the Relays of a new world; `refresh` keeps them and only
  gives a drained Relay's core the dark material (Relays don't move or appear during a
  level; another world, or Relays that moved, are built again). A test in
  `tests/viewDisposal.test.ts` checks that a refresh keeps every object and frees nothing,
  and fails on the old code. In the browser, draining a Relay darkens its core and the
  GPU's geometry count stays the same.

## Architecture

- [x] **A8. A common lifecycle for the render views.**
  Each view named its methods differently (`build`, `rebuild`, `update`, `animate`,
  `setVisibility`, `dispose`); `frameParts` called seven of them one by one, and each freed
  its resources its own way, which is where B5 hid.
  *Done:* every world view implements `WorldView` (`src/render/view.ts`): `build(world)` for
  a new world, `refresh?(world, sight)` after a change, `update(world, time, dt)` every
  frame, `dispose()`. `WorldViews` goes through them in order, timing each for `perf`;
  `main.ts` and the level maker's preview both use it. The Keeper's lit tiles moved into
  its own group (the title now scales `body`, the tower alone). Tests in
  `tests/viewDisposal.test.ts` run every view through the lifecycle, and check a new level
  leaves only its own objects (that test fails if a view's `build` forgets to clear).

- [x] **A9. Move the rest of the logic out of `main.ts`.**
  *Done:* 1,043 → 874 lines, 12 top-level `let`s.
  - Aiming (`src/game/aim.ts`): `aimAt`, `pickMoth`, `nearestMoss`, `yawToward`,
    `pitchToward`, plain functions of the world, tested in `tests/aim.test.ts`.
  - The tutorial's progress in the session (`stepTutorial`, `trackLook`,
    `wantsTutorialMoth`, `tutorialPanelStep` in `src/game/session.ts`, tested), and its
    panel in `src/ui/tutorialPanel.ts`.
  - Sound (`src/audio/gameAudio.ts`): effects, music and voice set up from the settings,
    unlocking on the first gesture, and the switches that save them.
  - Fullscreen (`src/ui/fullscreen.ts`): the button and the toggle.
  - The dev handle and the bench (`src/dev/devHandle.ts`), kept out of production builds.
  What stays is wiring: creating the parts, `loadLevel`, `act`, `simulate`, `go`, the key
  handler and the frame.

- [x] **A10. Finish the folder layout.**
  *Done:* nothing but `main.ts` and `version.ts` at the top of `src/`. Panels into
  `src/ui/` (`levelMaker`, `levelBrowser`, `statsScreen`, `difficultyWorker`); storage into
  `src/storage/` (`playLog`, `progress`, `settings`); `tutorial` into `src/game/`; `perf`
  into `src/dev/`. Imports rewritten by script; the moves are kept as renames in git.

## Code quality

- [x] **Q1. Add a formatter and a lint config.**
  *Done:* Biome (`biome.json`, one pinned dev dependency) formats and lints; `npm run check`
  runs both and CI runs it before the tests (`test.yml`, `deploy.yml`); `npm run format`
  fixes formatting. Set to the code's existing style (2 spaces, single quotes, 140 columns).
  The first format touched 55 files; three hand-aligned tables keep their layout with
  `// biome-ignore format:` (the palettes, the tiers, the weather streak points).
  Lint: Biome's recommended rules, less three style rules that don't fit this code
  (non-null assertions, which S7 tracks; `forEach` callbacks that return a value; `return`
  of a void call) and `useTemplate`. The ~15 findings were fixed: optional chains, a
  clamp, an assignment inside an expression, a comma operator, two locals shadowing the
  global `escape`; and the HUD set with `innerText` every frame (which forces a layout)
  now uses `textContent`, with `white-space: pre-line` keeping its lines. `Math.pow` → `**`
  in terrain generation changes no level (the fingerprint tests pass).
  `noFloatingPromises` is on, but Biome has no full type information: it catches a call to
  one of our own async functions left unhandled, not a browser API's promise.

- [x] **Q2. Build HTML through an escaping helper.**
  *Done:* `src/ui/html.ts`: the `html` template tag escapes everything inserted into it
  unless it is markup from another `html` (or `trusted`, for the code's own constant
  markup: two SVG icons and the level maker's explainer). `setHtml` is the only place that
  sets `innerHTML`; `tests/html.test.ts` fails if any other code does. All 21 sites in 11
  files converted. This also fixed a live case the review found: a key bound to `<` or `&`
  broke the menu's controls table; it now shows as the character.

- [x] **Q3. Name the shared mutable state.**
  *Done, after a closer look:* `settings` was never module state (main.ts loads it and
  passes it). `perf` and `BeamVolume.mode` are dev-only switches written only by the dev
  handle: left as they are. `access` was the real case: written by main.ts, read by 8
  render modules, writable by any of them. Readers now get a read-only view; only
  `setAccess()` changes it. Passing it through every renderer isn't worth it at this size.

## Smaller points

- [x] **S6.** Test the UI: no test imports from `src/ui/`. The HUD's pure parts
  (`beamHum`, `describeTarget`, the beam warnings) are easy to test.
  *Done:* the beam line and the HUD's bottom lines are worked out by plain functions,
  `beamLine` and `hudLines` (`src/ui/hud.ts`); the `Hud` only puts them on the page.
  `tests/hud.test.ts` covers every beam message, the glow and heat as energy runs low, the
  beam hum, the target line for each kind of tile, and the bottom lines with the player's
  keys. `tests/uiText.test.ts` covers the message line (hints, fading), the tier names and
  summaries, and the lost and tutorial end screens; `tests/endScreens.test.ts` (from G1)
  the win screen. The other panels (menu, level maker, browser, stats) build the page
  directly and would need a DOM to test.
- [x] **S7.** About 60 exports are used only in their own file (most are types; none is
  dead code), and there are 42 non-null assertions (`x!.y`).
  *Done:* no non-null assertion is left in `src/` (there were about 80), and Biome's
  `noNonNullAssertion` is on for `src/` (tests and scripts may still use them).
  - Elements the code looks up in its own markup go through `find`, `byId` and
    `context2d` (`src/ui/dom.ts`), which throw an error naming what is missing.
  - Sound: what exists once audio is unlocked is one object (`Unlocked` in `sfx.ts`), and
    the helpers that make sounds take it; music and voice pass their context or synth in.
  - The level maker's 3D view keeps its scene and controls together (`Stage`).
  - The rest by their types: `drainRelay` takes the Relay, `terrainFor` returns land that
    always has its shape, the dials are a record by letter, `sphereOf`/`boxOf`
    (`src/render/bounds.ts`), `colorsChanged` for lit tiles, `tintOf` for Moths.
  Exports: of the 63 used only in their own file, the 22 constants and functions are no
  longer exported. The types stay exported: each describes a signature something else
  exports (what a function returns or a constructor takes), so callers can name it. One
  constant, `VOICE_DIR`, turned out to be used nowhere at all, hidden by its export: it is
  gone.

## Suggested order

1. B5: done.
2. P4: done (no canvas antialias; a resolution setting, auto by default).
3. A8, A9, A10: done.
4. Q1, Q2, Q3: done.

# From play

Found in the play log of 2026-12-15 (v1.8.0, the campaign finished). Not started: for a
future session.

- [x] **G1. After level 50, the next level drops to tier II.**
  Winning the last campaign level and pressing Enter loads "a new level":
  `nextLevelCode` (`src/game/session.ts`) falls back to `randomCode()` when there is no
  next campaign level, and any code outside the campaign plays at `FREE_TIER`, which is
  Uplands (`src/core/levels.ts`). In the log: level 50 (Peaks) was followed by code
  254882 at tier II, won with 3 stars in 84 s and no energy lost.
  *Fix:* after the campaign, pick a random code that is fair at Peaks and play it at Peaks,
  with the tier carried as a dial (e.g. `254882-s5`, through `specFromCode`), so its stars,
  link, play log and stats record it as a Peaks level. The win screen's
  "[Enter] a new level" can say which tier. Note: `randomCode` in `main.ts` checks fairness
  with `specFor(0).options`, which is `FREE_TIER`'s options; the fairness check must use the
  tier the code will be played at (`randomFairCode(options, …)` already takes them).
  *Done:* `randomLevelAt(tier, random)` (`src/core/fair.ts`) gives a spec for a random code
  that is fair at that tier and not a campaign code, played at that tier. `nextLevel`
  (`src/game/session.ts`, was `nextLevelCode`) returns a spec: after the last campaign
  level, or a free level, a random one at its tier, so after level 50 its code reads
  `<code>-s5`. The win screen says "[Enter] a new Peaks level". Tests in
  `tests/session.test.ts` and `tests/endScreens.test.ts`.

- [x] **G2. The random-level key (N) follows the tier of the level being played.**
  Today N always loads a random code at `FREE_TIER` (Uplands). Decided 2026-12-15: it should
  give a random fair level at the tier of the level on screen (a campaign level's tier, or
  a free level's own tier dial), played at that tier with the tier as a dial, as in G1.
  Where there is no level (the title screen) or in the tutorial, it stays at `FREE_TIER`.
  Shares its code with G1: one helper, e.g. `randomLevelAt(tier)`, returning the spec.
  Tests: `nextLevelCode` after the last campaign level, and the tier N picks from a campaign
  level, a free level with an `s` dial, the tutorial and the title.
  *Done:* `randomTier(session)` (`src/game/session.ts`) is the tier of the level on screen,
  or `FREE_TIER` in the tutorial or with no level; N plays `randomLevelAt(randomTier(…))`,
  and `nextLevel` uses the same rule (G1). The old Uplands-only `randomCode` in `main.ts` is
  gone. Tests in `tests/session.test.ts`.

# Third review

From a third review on 2026-12-20 (at `2cf0674`; 331 tests passing, `tsc` and Biome clean).
The core rules (`world`, `actions`, `sim`, `keeper`, `visibility`) held up: nothing new
there. What turned up is in the glue around the end of a level, and in the new auto
resolution.

## Bugs

- [x] **B6. A key pressed within 1.6 s of winning loses the stars.**
  The `won` handler in `src/main.ts` waits 1.6 s before `showWin()`, so the light can pour
  from the summit. But `showWin()` is also where the result is saved: `recordStars(…)` and,
  for the tutorial, `markTutorialDone()`. Meanwhile the level's status is already `won`, so
  `wonKey` (`src/input/router.ts`) acts on Enter, R and M at once. Any of them within 1.6 s
  loads another world, the timer's `world === won` check fails, and nothing is saved. The
  play log still records the win (`recorder.end('won')` runs at once), so the stats screen
  shows the stars, but `progress` doesn't: the next campaign level stays locked, and the
  menu shows the level unwon.
  The likeliest way in: the summit is taken with **R** (transfer, by default), and **R** on
  a won level is replay. A double tap of R at the summit replays the level and drops its
  stars. Enter (next level, or the tier flyover) and M (title) do the same.
  *Fix:* save the result when the level is won (in the `won` handler, or in a small pure
  function the handler calls, testable without the DOM), and keep `showWin()` for showing
  it, passing it `newBest`. Also ignore the win screen's keys until it is on screen (e.g. a
  `Flow` flag set when `showWin` runs, or `wonKey` only once the end screen shows), so a
  second R at the summit doesn't replay. Test: route R and Enter on a level won 0.5 s ago;
  check the stars are saved before any key.
  *Done:* `recordWin(session, store)` (`src/game/session.ts`) saves the stars, or the
  tutorial as done, in the `won` handler, the moment the level is won; `showWin(newBest)`
  only shows them. `Flow` has `endShown`, set by an `endShown` event once the end screen is on
  the page (`showWin`, `showEnd`) and cleared by the next screen; until then `routeKey` gives
  a finished level only the sound and music keys. Tests in `tests/session.test.ts`,
  `tests/flow.test.ts` (R then Enter before the win shows do nothing) and
  `tests/router.test.ts`.

## Performance

- [x] **P6. Auto resolution drops to 50% whenever the frame rate is capped below ~54 fps.**
  `AutoResolution` (`src/render/resolution.ts`) judges frames against fixed times: slow
  above 1/54 s. It can't tell a slow GPU from a capped frame rate. Fed steady frames for
  20 s it settles on:

  | Frame rate | Settles on |
  |---|---|
  | 30 fps (Chrome Energy Saver, Safari Low Power Mode) | 50% |
  | 48 or 50 Hz display | 50% |
  | 60 Hz, 120 Hz | 100% |

  So on a laptop on battery with Energy Saver on, or on a 50 Hz screen, auto gives the
  softest picture while the GPU sits idle: drawing fewer pixels can't make a capped frame
  come sooner.
  *Fix:* judge frames against the rate the browser actually allows, not 60 fps. For
  example, learn the frame interval at full resolution (the shortest window average seen,
  which a cap holds steady), and call a window slow only when it runs clearly longer than
  that (e.g. 10%). Or, where `EXT_disjoint_timer_query_webgl2` exists
  (`src/dev/gpuTime.ts`), judge by GPU time against the frame interval. Tests: steady 1/30
  and 1/50 frames stay at full resolution; a GPU that is genuinely slow at 30 fps still
  steps down.
  *Done:* a step down is checked: if the next window's frames aren't at least 10% shorter
  (`AUTO.helped`), something other than the GPU holds the frame rate, so it steps back up
  and keeps that frame length as the cap. Frames within 10% of the cap count as on time;
  frames clearly shorter mean the cap has lifted, and it judges by 60 fps again. Now 30, 48
  and 50 fps stay at 100%. Tests in `tests/resolution.test.ts`: capped rates stay sharp, a
  GPU too slow for a 30 fps cap still steps down (to 0.85), and the cap lifting.

## From play

- [x] **G3. After level 50, the endless Peaks levels stop after one.**
  Winning level 50 offers "[Enter] a new Peaks level" (G1). But that level is a free level
  (`campaignIndex` −1), and on a free level's win screen Enter does nothing: `wonKey` only
  offers R and L (`free` in `src/input/router.ts`), and `wonHtml` says "[R] replay · [L] level
  maker". So `nextLevel`'s branch for a free level ("a random one at its tier",
  `src/game/session.ts`) can't be reached from the game, though its test passes.
  *Done:* every free level's win screen (random, typed or made) offers "[Enter] a new <tier>
  level", at the tier of the level won, like N. L still opens the level maker.

## Smaller points

- [x] **S8.** The target line hardcodes keys: `describeTarget` (`src/ui/hud.ts`) says
  "R to take it", "H from higher up", "H to swat" and "F to feed", whatever the player bound.
  The bottom lines and the tutorial use `K(action)`; pass `K` here too. Add a case to
  `tests/hud.test.ts` with a rebound key.
  *Done:* `describeTarget` takes `K`, from `hudLines`.
- [x] **S9.** The HUD writes the Relays line through `setHtml` every frame (and the bottom
  lines with `textContent`), even when nothing changed. Cheap so far (the CPU frame is
  ~1.5 ms), but it is DOM work and style recalculation 60–120 times a second. Measure with
  `perf` first; if it shows, write only when the text changes.
  *Measured, no change needed* (2026-12-22): it doesn't show. `perf` uses stand-in elements, so
  this ran the real `Hud` on the game's page in headless Chrome (level 46, 3,600 frames, median
  of 5 runs, style and layout forced every frame): 11 µs a frame as it is, 2 µs writing only on
  change. The 9 µs saved are 0.05% of a 60 fps frame. Painting isn't in these numbers.

# Harder levels and moths that matter

An exploration on 2026-12-20 (at `0fc6783`, v1.8.4). Two questions: how to make a tier of
much harder levels through the shape of the land, and how to make the Moths a factor. Not
started: proposals, with the measurements behind them.

## What the measurements say

**The land.** 30 random levels at Peaks settings, through each terrain dial of the level
codes (c, e, h, r, t, k), measured with `hiddenTiles`, the Keeper's sight around the Relays,
and the planning bot (`solveFrom`, `scripts/solver.ts`):

- Only about 1 in 10 passes the fairness check (hidden start, 20+ hidden tiles):
  3/30 with no dials, up to 17/30 with low shores (e4) and 25/30 with the Keeper on the
  lowest hilltop (k0).
- The planning bot wins **every** fair level, whatever the dial, in about 5 climbs (4.0 to
  6.1). The dials reshape the land; they don't make harder puzzles.
- The one shape with real bite, a rim of hills around the Keeper (e0, a bowl it sees into),
  fails fairness 30/30.
- Relays already stand on exposed ground: only 5–9% of the tiles within 3 of a Relay are
  hidden from the Keeper.

**The Moths.** The play log of 2026-12-15 has 18 Peaks attempts: no loss to Moths, about 3
energy a run taken by Moths against 10 by beams, and 38 swats. Swatting a Moth returns all it
holds (what it leeched and the moss it ate), so Moths are a net source of energy. Tuning their
numbers alone doesn't change that: Moths twice as fast cost the real-time bot 11 energy a
level instead of 9 (`playLevel` on 8 fair Peaks levels).

**The bots.** The planning bot freezes time, so it nearly always wins; the real-time bot
already loses at Peaks (7 of 8 levels lost in this run). Past Peaks, tuning rests on play.

## A harder tier through the land

- [ ] **T1. Terrain features, stamped on the land after the noise.** Each one a puzzle:
  - **Pinnacle Relays.** A Relay's tile raised above its highest neighbour, as a cliff: to
    drain it the Wisp must stand above its top, so it builds tall, in the open. Prototyped
    (raising each Relay's tile on 12 fair Peaks levels, planning bot):

    | Relay raised by | Bot wins | Climbs | Lowest energy |
    |---|---|---|---|
    | 0 levels | 12/12 | 5.0 | 7.2 |
    | 2 levels | 12/12 | 5.3 | 7.2 |
    | 4 levels | 12/12 | 5.7 | 7.2 |
    | 6 levels | 6/12 | 6.7 | 6.0 (stranded on the rest) |

    A smooth knob with a clear limit.
    *Done, as the l dial (0–6; e.g. `372120-l5s5`):* `raisePinnacles` (`src/core/level.ts`)
    raises each Relay's tile to at least that many levels above its highest neighbour, on a
    copy of the land; `createWorld` places the Keeper, the start and the Relays on the bare
    land first, so a code keeps its layout, and stamps the pinnacles before choosing the
    Relay lamps (a lamp on a pinnacle sees further). The `pinnacle` world option carries it,
    for a tier to set. In the level maker as a slider. On 15 levels fair at Peaks:

    | l | Fair | Hidden tiles | Bot wins | Climbs |
    |---|---|---|---|---|
    | 0 | 15/15 | 34 | 15/15 | 5.1 |
    | 4 | 14/15 | 44 | 15/15 | 5.8 |
    | 5 | 15/15 | 47 | 14/15 | 6.9 |
    | 6 | 15/15 | 50 | 6/15 | 6.7 |

    Pinnacles cast shadows too, so the land gains cover as they rise. Tests in
    `tests/pinnacles.test.ts`.
  - **A ravine** between the start and the Relays. From its floor the far side's surface
    can't be seen, so nothing can be built or moved into there: crossing means going high,
    into the beams.
  - **A caldera around the Keeper.** A ring ridge: the summit is seen only from above the
    ring. A gap in the ring (a horseshoe) keeps cover behind it, so it can pass fairness,
    unlike the full bowl (e0).
  - **No cover within reach of a Relay.** Required by the level: every drain happens in the
    open, timed against the beams or with a scatter.

  *How:* a feature pass in `generateTerrain` (`src/core/terrain.ts`), driven by tier options
  (e.g. `pinnacle: 4`) or new dials, so the features can be tried as level codes first.
  Relays are placed after the land, so a pinnacle stamps on the Relay's tile once it is
  picked; fairness is judged after the features.

- [ ] **T2. Tier VI.** Ten levels past Peaks, unlocked by winning it, made of T1's features
  with Peaks' beams. `TIER_COUNT` (`src/core/levelCode.ts`) and the s dial go to 6; the menu,
  level browser, flyover (`tierChanges`) and stats follow `TIERS`. Picked with
  `npm run curate` (fair after the features, won by the planning bot), then tuned on play.

## Moths that matter

Ordered by how much they change play.

- [ ] **M1. Moths give you away (the first pick).** A swarm on or next to the Wisp's tile
  glows, and it hovers above cover (`mothHoverY`): a beam that sees the swarm lights the Wisp.
  Hiding stops being safe once a swarm finds you: swat it or move. Ties the Moths into hiding
  from the beams, the heart of the game. Needs: `playerLitBy` and `lampEta`
  (`src/core/keeper.ts`) to count a glowing swarm, the HUD's beam line to say why, and the
  tutorial's Moth step to teach it.
- [ ] **M2. Swatting scatters the energy instead of returning it.** A swatted Moth's energy
  falls as moss on tiles around it (energy still conserved). Getting it back costs time and
  exposure: Moths turn from a source of energy into a drain on it.
- [ ] **M3. Moths eat what you build.** They chew empty Husks and Seeds (old bodies,
  decoys), perhaps a tower's top Shard: towers decay, time presses.
- [ ] **M4. Moths breed instead of laying moss.** A full Moth splits in two, so the swarm
  grows over a long level: a soft timer, for tier VI.

*Suggested:* M1 and M2 as the base change, M4 for tier VI. Prototype them behind level-code
dials or tier options, so they can be played before they reach the campaign.

## Suggested order

1. T1's pinnacles and M1, M2 as dials: play them.
2. The other T1 features.
3. T2 (tier VI), with M4, curated and tuned on play.
