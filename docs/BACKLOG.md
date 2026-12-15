# Improvements backlog

From a review of the code, design and architecture on 2026-12-15 (at `c2a275a`; 197 tests
passing, `tsc` clean). Performance items come from reading the code, not from profiling.
Rough priority: bugs first, then architecture, data model, performance and smaller points.

Status: `[ ]` open · `[x]` done.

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
  screen state, level loading, actions, input routing and the frame loop. Next candidates:
  input routing, and a level "session" object for `world`/`spec`/`tutorial`.

## Data model

- [ ] **D1. A type per entity kind.**
  `Entity` has optional `level?`, `fed?`, `grow?`, `lit?` and `drained?`, which only make
  sense for some kinds. A union per kind (`{kind:'seed', level, fed, grow}`, `{kind:'husk',
  drained}` …) would remove most of the `?? 0` and let the compiler check the code.

- [ ] **D2. Store resolved options on `World` once.**
  `World` copies `WorldOptions` as optional fields (`beamScale?`, `relayReach?`,
  `hatchScale?`, `drainScale?`, `searchTime?`, `keeperFade?`), with a `?? 1` default at
  every use. Store one resolved `Required<…>` options object instead.

- [ ] **D3. Store the tier on `LevelSpec`.**
  `tierOfSpec` (`src/core/levels.ts:104`) finds the tier by comparing
  `t.options === s.options`. A spread, a clone or a deserialised spec gives -1 without any
  error, which falls back to `ENERGY_SHARE` and logs tier 1. `relays` is also stored twice:
  in `LevelSpec.relays` and in `options.relays`.

- [ ] **D4. Rename `seed` in `main.ts`.**
  The variable `seed` (the level code) still sits next to `kind: 'seed'` (the Seed object).
  Rename it to `levelSeed` or `code`, as the docs already do in what players see.

## Performance (likely, not measured)

- [ ] **P1. Stop rebuilding every entity mesh on each change.**
  `refresh()` → `entities.rebuild(world)` (`main.ts:653`) throws away and recreates every
  mesh. It runs for every moss spawned by a drain tick, every time a Moth eats moss, and
  every action, which means steady garbage-collection churn with many Moths.
  *Proposal:* match meshes by entity `id` and add, remove or move only what changed.
  Profile before and after.

- [ ] **P2. Cache the per-frame sight tests.**
  `updateBeamUi` and `beamLevel` call `playerLit`, `lampEta` for each lamp and `playerLitBy`
  several times per frame. Each call is a line-of-sight test sampling the ground every 0.08
  units. Work these out once per simulation step and cache them. That matters most on Peaks
  levels, which have up to five lamps.

## Smaller points

- [x] **S1.** Remove the stale `// M8: adaptive music on top of M7…` header in `main.ts`.
- [x] **S2.** `faceNearestMoss` writes out hex distance by hand; use `hexDistance`.
- [ ] **S3.** Add tests for the input routing and the menu and screen flow. They have none
  today, and A1 makes them testable.
- [ ] **S4.** `gamelogs/` is untracked: add it to `.gitignore` if the logs aren't meant to
  be committed.

## Suggested order

1. B1–B4: small, separate fixes, each with a regression test.
2. A2 + A3 + A4: events, subscribers and the `RunRecorder`.
3. A1, then A6: the explicit screen state, then splitting `main.ts`.
4. D1–D4 and P1–P2 as they come up. Profile before working on P1.
