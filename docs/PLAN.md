# Vantage: Implementation Plan

An **original** first-person strategy game in the "energy and line-of-sight" genre that
*The Sentinel* (1986) started. It keeps the genre's core ideas (height is power, you can
only act on what you can see, and energy is conserved) and builds its own world, rules
and win condition on top of them. It is not a recreation of the original game.

Runs fully in the browser with no server and no network calls, and deploys as static
files to GitHub Pages.

---

## 1. Game design

### Premise
You are a **Wisp**, a bodiless consciousness on a terraced hexagonal plateau. On the
highest ground stands **the Keeper**, a lighthouse whose lamp sweeps the land. Whatever
its light touches loses energy. The Keeper draws its power from **Relays**, pylons
spread across the map. Drain every Relay, the lamp goes dark, and the summit is yours.

### The world
- **Hex grid** terrain with terraced heights (0–12 levels). Every tile has a flat top that
  can hold objects. Tiles are joined by bevel strips, which become **slopes** where
  neighbouring heights differ (at most 2 levels apart). Slopes can't hold objects, but they
  do block line of sight.
- Every level is generated from a **level code**, via `?level=…` in the URL: a number such
  as `42`, which seeds the random generator, maybe followed by a dash and **dials** that
  shape what it grows, one letter and one digit each (`372120-h2k1s4`, `src/core/levelCode.ts`):
  **c** cliffs (biggest step between neighbours, 1–4, usually 2), **e** island edge (0 a rim
  of hills … 4 low shores, usually 2), **h** hill size (0–9, rolled from the seed unless set),
  **k** Keeper height (0 the lowest hilltop in the upper half of the inner land … 4 the highest
  summit, the usual), **p** palette (1–8, rolled unless set), **r** relief (0–9, rolled unless
  set), **s** tier (1–5, usually the code's own: its campaign tier, else II), **t** terraces
  (plateau passes, 0–4, usually 2). The generator always makes its random draws in the same
  order and a dial only overrides one, so moving a dial reshapes the same island; a code
  without dials builds exactly the level it always did (tests/levelFingerprints.test.ts).
  Each level has one spelling: dials alphabetical, none at the value it would have anyway.
  Stars are kept by that code; a campaign level is its bare number, and the same number with
  dials is a level of its own. Player-facing text says "level code", and "seed" only for its
  number part in the level maker's explanation, never near the Seed object. A level is
  identified by its code, so levels are reproducible and shareable.

### Energy (always conserved, no free energy)
| Object        | Energy | Notes                                                    |
|---------------|-------:|----------------------------------------------------------|
| Lumen moss    | 1      | Spreads through Moths, and returns from beam drain (see below). |
| Shard         | 2      | A crystal block. Shards stack to gain height.            |
| Husk          | 3      | An empty body you can move your Wisp into.               |
| Seed → Spire  | 2 + n  | Plant a Seed (2), feed it 1 per level, up to 3 levels of 1.2 units each. |
| Relay         | 6      | Drained from above. Dims the Keeper as each one falls.   |

### Player actions (point at a target, press a key)
- **Harvest** the top object on a tile whose ground you can see. The tile's own objects
  never hide it, so a tower you can't see the top of can still be taken apart. You gain
  the object's energy.
- **Place** a Shard, Husk or Seed on an empty tile, or on top of a Shard stack. You must see
  the surface it will rest on, which means you can't build on a stack taller than your eye.
- **Feed** (`F`) a Seed or Spire 1 energy to grow it one level (1.2 units) over 2 s, up to
  level 3. You can feed the Spire you're standing on, and it lifts you as it grows. That's
  a cheap but slow, exposed climb: 3.6 units for 5 energy, against 12 energy in Shards.
- **Transfer** into a Husk whose resting surface you can see, or onto a grown Spire whose
  tile you can see (Spires rise above your eye line, so you couldn't see their tops). The
  old body stays behind as an object you can harvest later, and you turn to face it.
- **Scatter** (emergency jump): costs 3 energy, which becomes a new Husk on a random empty
  tile *lower* than where you are, and you move into it. Energy stays conserved.
- Shard stacks and Husks block line of sight. Moss and Seeds don't.
- Turn and look freely (mouse look or keys). You stay rooted to one spot until you transfer.

### Threats
- **The Beam**: a 30°-wide wedge of light from the Keeper's lamp, making one full turn
  every 36 s. The Keeper stands on the highest tile in the inner 60% of the map, so the
  beam sweeps land in every direction. Terrain and objects **cast real shadows**, so you
  can hide behind a ridge or a Shard stack. You're lit when you're inside the wedge and
  the lamp has a clear line to your head or your feet.
- **Lamps** (as built): every beam is a lamp in `world.lamps`, the Keeper's first. A lamp
  has its own tile and height, an optional range, width/speed/drain multipliers, whether it
  holds what it finds, whether its light hatches Moths, and what powers it (the Keeper, or
  one Relay, which puts it out when drained). Each lamp turns, holds and drains on its own
  clock; the world-level checks (lit, beam ETA, the Keeper's sight) combine all of them.
- **Relay lamps** (tiers II–V, `relayLamps` in the tier options: 1 in Uplands, one more each
  tier, 4 in Peaks; none in Foothills): a
  teal beam on some Relays (RELAY_LAMP in constants.ts): reach 6 tiles, 60% of the
  Keeper's width and speed, half its drain, never holds, never hatches Moths, and goes out
  with its Relay. Which Relays carry one (level.ts, pickLampRelays): never one that would
  see the Wisp's start, then those that take the least cover from the Keeper, so every
  campaign level stays fair. They start facing away from the Wisp. The HUD names which
  beam is on you or coming; the K overlay and the hiding map count a Relay's lamp only
  while its Relay stands. The playtest bot dodges and avoids only the Keeper's beam (it
  takes a Relay's passes, as a player would). Bot real-time wins with 2 lamps in Crags /
  3 in Peaks were 9/10 and 2/10; 1 / 2 gave 10/10 and 5/10; 1 / 1 gives 10/10 and 9/10.
- Standing in the light drains energy **gradually** (1 per second, about 3 per pass), which
  gives you time to react. Each drained unit falls back onto a random empty tile as
  **moss**, so energy is still conserved. If you're lit with no energy left, you lose.
- The HUD says **"hidden from the Keeper"** when the lamp can't see you. Otherwise it shows
  **"in the Keeper's sight · beam in Ns"**, then an amber countdown in the last 8 s, then
  **IN THE BEAM**. Lit tiles glow on the ground, and `K` tints every tile where a standing
  Wisp would be in the Keeper's sight, to help plan cover.
- You start on a low tile hidden from the Keeper when one exists. Otherwise the beam has
  just swept past you, giving you a full turn to act.
- **Moths**: moss in the beam has a 10%-per-second chance to hatch into a Moth worth 1.
  Every 1.2 s a Moth moves one tile toward the strongest pull of nearby moss (within 5 tiles)
  and your Wisp (within 6, stronger the more energy you hold). It eats moss it lands on, and
  drains you 1 per second while it shares your tile. At 5 energy it settles, laying its
  energy as moss on the nearest empty tiles. **This is how moss spreads**, in clusters, while
  energy stays conserved. Harvesting a tile takes its Moth first, for all its energy, and
  you can swat a Moth on your own tile. If a Moth drains you at 0 energy, you lose.
- **Relays** (1.6 tall) stand on high ground, at least 4 tiles from the Keeper and the start.
  Drain one with H: your eye must be above its top and see its top. Each drained Relay
  narrows the beam (down to 40% of its width) and slows it (down to 50% of its speed), so
  the level gets easier as you win ground. When the last one falls the lamp goes dark: no
  beam, no Moths hatch, and the tower shatters, leaving a low plinth.

### Winning, losing, scoring
- **Lose** when your energy hits 0.
- **Win** after all Relays are drained: transfer onto the Keeper's plinth (you must see its top).
- **Score**: 1 star for winning, +1 for 10+ energy left, +1 for finishing within par
  (120 s + 60 s per Relay). Winning a campaign level unlocks the next. Best stars are saved
  in localStorage (the game still works when storage is blocked).
- **Campaign**: 50 levels in five tiers of ten (`TIERS` in src/core/levels.ts), one
  difficulty per tier, stepping up every ten levels: Relays 3, 4, 5, 5, 6; reach 10 down to
  6; less moss, a faster and harsher beam and more Moths each tier. `npm run curate`
  (scripts/curate.ts) keeps the published levels in place (stars follow the codes) and
  fills the rest with codes that are fair at their tier and that the playtest bot wins
  there, ordered within a tier by the bot's time. Any other level code is a free level, at
  tier II unless its s dial says otherwise (links from v1.5.1 with `&tier=` still open at that
  tier). The menu (M) shows the levels by tier with their codes, stars, the level maker and
  the level browser. The level maker works both ways: type a code to see its level, or turn
  the dials and tier tabs (any tier up to the furthest unlocked, all of them in dev builds)
  to get the code. Random rolls a fair seed and keeps the dials. It shows the level from
  above and in 3D, its fairness numbers and a difficulty estimate (tier + the planning bot's
  climbs, run in a Web Worker) before you play it. Winning a free level offers [R] replay and [L] back
  to the level maker (no next level), where campaign levels and the tutorial offer [Enter] next. The level browser shows every level as a map from above with its code and a button that opens it in the level maker,
  plus a dev-only explorer that flips through any codes, twenty at a time, marked fair or
  unfair with their fairness numbers. The playtest bot runs only from the command line
  (`npm run playtest`, `npm run curate`), and as the level maker's difficulty estimate.
- **Balance**: `npm run balance` runs an idle Wisp on every campaign level for two minutes.
  With hatchRate 0.05 it loses about 3 energy to Moths, and no idle Wisp dies in that time.

### Presentation
- Low-poly, flat-shaded geometry at native resolution. A retro post-process (low resolution,
  ordered dither, palette snapping, scanlines) was tried in M7 and dropped: it hurt more
  than it added.
- Night atmosphere (src/render/atmosphere.ts, scene.ts): a bloom pass makes the brightest
  things glow (the lamp, lit tiles, moss cores and motes, Relay cores and arcs, the swarms'
  glow and eyes, the moon, effects); a haze thickens
  toward the island's far edge and mist pools in the valleys, both patched into three.js's
  fog chunks (additive glows opt out with `fog: false`); a sky dome glows at the horizon in
  the haze's colour. Blending happens in linear light before one final sRGB encode, so
  additive colours are tuned for that. The title screen has no haze. "Glow & mist" in the
  settings turns it all off.
- Moths are drawn as swarms: a churning cloud of dark motes glowing red, blue or green (one
  tint per swarm, from its id), with eyes in the same tint and a pulsing aura, denser and wider
  the more energy the Moth holds.
- Shards are blocks of clear blue crystal with a faint core inside; same footprint and height
  as before, since they stack and block sight.
- Spires are twisted amber crystal columns (src/render/crystalSpire.ts): thin hexagonal slabs,
  eight to a level, each turned a little further, round a bright spine, with a soft light on
  top. A growing Spire adds a slab at a time; each slab count is built once and shared.
- Feedback for actions (src/render/actionFx.ts): harvested energy flies into the Wisp as motes
  in the colour of what it came from, and the HUD counts it in as each unit lands; a transfer
  or scatter sends a streak of light from the old body to the new one, with a brief flash;
  draining a Relay implodes its core, its energy runs along its arc to the Keeper, whose lamp
  flares, then settles dimmer (it dims with every Relay drained), and the arc snaps; the last
  one makes the lamp gutter and the tower shatter into falling glass; winning pours light from
  the summit before the scores. While the beam burns the Wisp, the warm vignette and a heat
  shimmer at the screen's edges grow as its energy falls (no shimmer with reduced motion).
- Moss is a small crystal tree (src/render/crystalMoss.ts), one of five designs picked from
  the entity id, lit from inside over a pool of glow, always shorter than a Shard. On pale
  land (tundra) the lime glow would vanish, so the palette tints it (`moss` in palettes.ts):
  a deeper, denser green crystal over a soft shadow instead of a glowing pool.
- Weather (src/render/weather.ts), one kind per palette (`weather` in palettes.ts): snow on
  tundra, embers on ember, spores on lichen, fireflies on meadow, blowing sand on dune,
  rising plankton on reef, falling glimmer on violet, rain on slate. It stays round the
  camera (snow and rain fall in a box that follows it; the rest rise from nearby tiles), goes
  with glow & mist, and is hidden with reduced motion. A picture only.
- Beams are lit air (src/render/beamVolume.ts): soft-sided, fading with distance, with dust
  drifting through. The land shadows them, from a map of the highest slope along each slice
  of the beam, rebuilt every frame. It is a picture only: the lit tiles, which objects also
  shadow, remain the rule.
- The land's surface detail is drawn by shader (src/render/terrainShading.ts): grass speckle
  on tile tops, rock in one band per terrace level on slopes and the island's sides.
- The sky has a moon where the light comes from, and an aurora on the tundra, violet and reef
  palettes. Banks of cloud drift under the island and grit falls off its edges
  (src/render/islandDressing.ts); both go with the haze (none on the title screen, none with
  glow & mist off), and the grit stops with reduced motion.
- Faint gold arcs run from each Relay to the Keeper's lamp, with pulses flowing toward the
  Keeper (src/render/relayArcs.ts). Draining a Relay snaps its arc: it flares, breaks and
  pulls back to both ends.
- Each level code picks one of 8 palettes (meadow, dune, tundra, ember, lichen, violet,
  reef, slate) for land, sky, stars and light.
- Sound effects are synthesized at runtime with WebAudio: a beam hum that swells as the beam
  approaches, a low swoosh for harvesting that rises with the motes over a quick run of
  chimes at the click, a crackle from each Relay's arc heard from its nearest point (placed
  in space), a snap when one breaks, thuds for placing, a whoosh for transfer, chimes for
  Relays, a cadence for the win, a falling tone for the loss. There are no audio asset
  files. U mutes.
- Pause with P (also automatic when the tab is hidden). The menu (M) has a controls &
  settings panel: every action key can be remapped (keys swap on conflict; M, Esc and
  Enter are fixed). Settings are kept in localStorage.
- Music is also generated from code and adapts to what is happening in the game. See below.
- Controls: mouse look with pointer lock, keyboard actions, and a crosshair. Keys can be
  remapped.

### Adaptive music
All music is composed and synthesized at runtime: no samples, no audio files, no MIDI
files. Each level's seed sets its own **musical identity**: key, mode, tempo (around
60–90 BPM), a 4–8 bar chord progression and a short motif. Each level sounds different
but stays the same every time you play it.

The music is built from **layers** (stems) that fade in and out and change character as
the game state changes:

| Layer       | Role                                                   |
|-------------|--------------------------------------------------------|
| Drone / pad | Always on. Slow-moving chords and the level's base mood. |
| Bass pulse  | A heartbeat-like pulse that follows the chord roots.   |
| Arpeggio    | Movement and momentum. Gets busier as you make progress. |
| Motif       | The level's melody. Played sparsely, varied each time. |
| Percussion  | Soft noise ticks and thumps. Mostly appears under pressure. |
| Tension     | Dissonant clusters, risers, and filtered noise.        |

**Mood signals.** Each tick, the game state is turned into a small set of numbers between
0 and 1. These are smoothed over time so the music never jumps abruptly.

| Signal       | Comes from                                            | What the music does                              |
|--------------|-------------------------------------------------------|--------------------------------------------------|
| `exposure`   | Being in the beam (1), or how soon the beam will reach you | A riser and opening filter as the beam approaches. In the beam: dissonant cluster, louder percussion, faster pulse. |
| `lowEnergy`  | Your energy below a threshold                         | Shifts to a darker mode (e.g. Phrygian). Layers thin out, pitch wavers slightly, a heartbeat comes in, and the tempo drifts slower. |
| `threat`     | Moths near you, and how close they are                | Staccato figures in a high register, a stuttering arpeggio. |
| `progress`   | Fraction of Relays drained                            | Moves further through the chord progression, adds more layers, brighter harmonies. |
| `altitude`   | Your height relative to the Keeper                    | Higher register, more open voicings, more reverb. |
| `calm`       | Out of the beam, safe energy, no Moths nearby         | Sparse ambient mode: just the pad and an occasional motif. |

**Event stingers**: short one-off phrases for a Relay drained, a transfer, a Scatter
jump, a Moth harvested, a win (the progression resolves to a final cadence) and a loss
(the music winds down in pitch and fades out).

**As built (M8).** `src/audio/music/`: `theory.ts` (modes, degrees, level identity from
the code: root C2–B2, a home mode among Dorian/Aeolian/Mixolydian/Lydian, 60–90 BPM, a 4–8
chord progression, a 4–6 note motif), `mood.ts` (signals and asymmetric smoothing),
`composer.ts` (pure bar and stinger composition), `instruments.ts` (saw pad, triangle bass,
square pluck, FM bell, noise drums and riser, generated reverb), `music.ts` (look-ahead
scheduler, layer buses, continuous filter/reverb/level changes). J toggles the music, U all
sound. In dev builds the music panel key (B by default, remappable) opens a panel with a slider per signal and a button
per stinger, to audition the music.

**Musical rules.** Changes to harmony and layers only happen on beat or bar boundaries,
so the music stays in time. Volume, filter and reverb changes are smoothed continuously.
Stingers are timed to the next beat.

---

## 2. Tech stack

| Concern       | Choice                         | Why                                          |
|---------------|--------------------------------|----------------------------------------------|
| Language      | TypeScript (strict)            | Type safety for game rules.                  |
| Build / dev   | Vite                           | Fast dev server; static build for Pages.     |
| 3D            | Three.js (bundled from npm)    | Mature WebGL renderer; no CDN, fully local.  |
| Tests         | Vitest                         | Shares Vite config; fast unit tests.         |
| Persistence   | `localStorage`                 | Progress, settings and key bindings.         |
| Hosting       | GitHub Pages via GitHub Actions| `vite build` → `dist/` → `actions/deploy-pages`.|

`vite.config.ts` uses `base: './'`, so the build works from any sub-path
(`https://<user>.github.io/<repo>/`) and from a local `vite preview`.

---

## 3. Architecture

The game simulation is kept separate from rendering. All game rules live in `src/core` as
pure, deterministic TypeScript with no Three.js or DOM, so they can be unit tested and
replayed.

```
src/
  core/                 # pure, deterministic, unit-tested: no Three.js, no DOM
    rng.ts              # seeded PRNG (mulberry32), string and lattice hashes
    noise.ts            # seeded value noise and fBm
    hex.ts              # pointy-top axial coordinates, neighbours, hex ↔ world
    terrain.ts          # height field: noise → terraces → smoothing, on a hex grid
    surface.ts          # exact height of the drawn land at any point (tops, bevels, slopes)
    constants.ts        # world sizes, beam, Spire, ecology and Relay-lamp tuning
    world.ts            # the World: entities and stacks, player, Keeper, lamps, Relays, Moths
    level.ts            # placement: Keeper, start tile, Relays, which Relays carry lamps
    levelCode.ts        # level codes: seed + dials, parsing, canonical spelling, land from a code
    levels.ts           # the campaign: tiers, level specs, par, stars, the tutorial's spec
    campaignData.ts     # the curated level codes (generated by npm run curate)
    fair.ts             # fairness checks for random codes (hidden start, hiding tiles)
    difficulty.ts       # difficulty estimate: tier + the planning bot's climbs
    visibility.ts       # line of sight: ray-march eye → target over the land and objects
    keeper.ts           # lamps: beam wedge, range, shadow test, lit tiles, ETA, sight maps
    actions.ts          # harvest / place / feed / transfer / scatter / drain, with validation
    sim.ts              # fixed-step tick (20 Hz): beams, hold and drain, Spires, hatching, Moths
    title.ts            # the title screen's land: the word VANTAGE in tiles, the Keeper's hill
    titleIntro.ts       # timing of the title's opening (land rising, Keeper forming, wave)
  render/               # Three.js: reads the world, never changes it
    scene.ts            # renderer, camera, lights, starfield, palette; bloom, heat shimmer
    atmosphere.ts       # haze and valley mist (fog chunks), sky dome with moon and aurora
    islandDressing.ts   # clouds under the island, grit falling off its edges, the weather
    weather.ts          # weather per palette: snow, rain, embers, spores, fireflies...
    palettes.ts         # the 8 level palettes
    terrainMesh.ts      # one merged BufferGeometry for the terrain, per-level palette
    terrainShading.ts   # land material: grass speckle on tops, rock bands on slopes
    entityMeshes.ts     # moss, crystal Shards, Husks, Seeds and Spires
    crystalMoss.ts      # moss as crystal trees: five designs, shapes built once and shared
    crystalSpire.ts     # Spires as twisted crystal columns, one shared shape per slab count
    keeperView.ts       # the Keeper's tower and lamp, its lit tiles; dimming, guttering, shatter
    lampView.ts         # Relay lamps' beams and lit tiles
    beamVolume.ts       # a beam drawn as lit air, shadowed by the land
    relayView.ts        # Relays: stained-glass obelisks with a live core
    relayArcs.ts        # arcs from each Relay to the Keeper; pulses, drain and snap
    mothView.ts         # Moths drawn as tinted swarms
    actionFx.ts         # feedback for actions: motes, streaks, implosion, summit burst
    overlays.ts         # sight overlays (V, K), target highlight, Wisp marker
    mosaic.ts           # stained-glass prisms and trim
    titleIntro.ts       # the title screen's opening
    levelViewer.ts      # the level maker's 3D view of a level
    levelMap.ts         # top-down 2D map of a level (level browser and level maker)
    access.ts           # reduced motion and colour-blind switches the renderers read
  input/
    controls.ts         # first-person look: pointer lock, mouse and arrow keys
    keymap.ts           # remappable actions and their keys (dead keys refused)
  audio/
    sfx.ts              # synthesized sounds and the shared audio context and master bus;
                        #   the beam hum, harvest swoosh, arc crackle placed in space
    taunts.ts           # the Keeper's lines per game moment (pure)
    voice.ts            # the Keeper's voice: a recording if there is one, else speech synthesis
    voiceDoc.ts         # voice/README.md: every line and its recording's file name
    music/
      mood.ts           # pure: World → Mood (signals in 0..1)
      theory.ts         # pure: modes, degrees, chords
      composer.ts       # pure: (level identity, bar, mood) → note events for the next bar
      instruments.ts    # WebAudio voices (pad, bell, pluck, drums) and the generated reverb
      music.ts          # schedules bars ahead on the audio clock, layer levels, stingers
  ui/
    linesPanel.ts       # settings panel listing every line, with a play button
  dev/
    moodPanel.ts        # dev-only panel: sliders to fake each mood signal
  tutorial.ts           # the tutorial's steps, each completed by a game event
  levelBrowser.ts       # level browser (from the menu): levels by tier with their maps and
                        #   codes, each with a button to open it in the level maker
  levelMaker.ts         # level maker (from the menu): a code and a tier, looked over in
                        #   2D and 3D with its numbers, then played
  difficultyWorker.ts   # Web Worker: runs the planning bot for the level maker
  progress.ts           # best stars and unlocks, in localStorage
  settings.ts           # player settings, in localStorage
  version.ts            # build version and repository link
  main.ts               # bootstrap and game loop: wires core ↔ render ↔ input ↔ audio;
                        #   the HUD, menus and end screens (plain DOM in index.html)
scripts/                # Node tools (npm run …), using src/core directly
  curate.ts             # picks the campaign levels per tier → campaignData.ts
  levelFingerprints.ts  # fingerprints of levels as built today (tests/fixtures), for the
                        #   test that codes without dials never change
  solver.ts             # a greedy bot that plays a level by the real rules
  playtest.ts           # the bot on every campaign level: a balance table
  balance.ts            # an idle Wisp on every level: energy lost to Moths
  tutorialRoute.ts      # the route the tutorial teaches, checked against the rules
  pickTutorial.ts       # lists level codes the tutorial route works on
  makeIcon.ts           # draws the browser-tab icon
  voiceLines.ts         # writes voice/README.md
```

Each frame: **input** turns key and mouse events into intents, **core** applies them and
advances the simulation by fixed ticks, and **render** draws the current state (Moths glide
between tiles, Spires grow smoothly, effects play out on their own clock). The renderer reads
state and never changes it; the title screen's turning beam is the one exception, set by
main.ts.

### Key algorithms
- **Terrain**: value or simplex noise over hex centres, quantised to terraces. Slopes are
  marked so no flat tile sits next to a jump of more than 1 level. Seeds are re-rolled if
  connectivity or flat-tile count checks fail.
- **Line of sight**: step from the eye to the target tile's base (or the top of its stack)
  in fixed increments, sampling terrain height (bilinear in hex space) plus object heights.
  Results are cached per eye position, because the eye only moves when you transfer.
- **Shadows**: the same ray-march, run from the lamp position to each lit candidate tile
  inside the cone. It is only recomputed for tiles the cone sweeps across each tick.
- **Moth steering**: greedy hex-neighbour steps toward the highest-energy cluster within
  radius R, with a little seeded randomness.
- **Music scheduling**: a `setTimeout` loop wakes about every 25 ms and schedules notes
  ~100 ms ahead on `AudioContext.currentTime`. This keeps timing tight even when frames
  drop. The composer works one bar at a time using the latest mood. It is pure code that
  returns plain note events, so it can be tested without any audio. Voices are capped at
  32 (pads and tension always play) and short-lived nodes are cleaned up automatically. Reverb comes from a
  generated noise impulse response, not a file.

---

## 4. Milestones

Each milestone ends in something playable or testable, and gets its own commit or PR.

| #  | Milestone                    | Deliverable / done when                                                     |
|----|------------------------------|------------------------------------------------------------------------------|
| M0 | Scaffold *(done)*            | Vite + TS + Three.js, git, placeholder scene renders.                        |
| M1 | Terrain *(done)*             | Seeded hex terrain generated and rendered; debug orbit camera; tests for rng/hex/terrain determinism. |
| M2 | First-person + picking *(done)* | Wisp eye at a start tile, mouse look, crosshair picks tile/entity, LOS highlighting (green = can act, red = can't). |
| M3 | Objects & actions *(done)*   | Moss / Shard / Husk / Seed placement, harvest, stacking, transfer, scatter; energy HUD; conservation tests. |
| M4 | The Keeper & beam *(done)*   | Rotating cone, real shadows, continuous drain, lose condition, beam audio/visual warning. |
| M5 | Living world *(done)*        | Moss growth/spread, Spire growth by feeding, lit moss → Moths, Moth AI.      |
| M6 | Relays & win loop *(done)*   | Relays dim the beam, summit win, star scoring, level codes, level select, localStorage progress. |
| M7 | Look & SFX *(done)*          | Per-level palettes (retro post-process tried and dropped), procedural sound effects, title/pause menus, key remapping. |
| M8 | Adaptive music *(done)*      | Look-ahead scheduler and instruments; seeded level identity (key/mode/tempo/progression/motif); the six layers; mood signals wired from the sim; stingers; win/lose endings; music & SFX volume controls; a dev-only mood debug panel (sliders to fake each signal). Done when every row of the mood table can be clearly heard. |
| M9 | Ship *(done)*                | GitHub Actions workflow → GitHub Pages; README with play link and controls.  |
| M10| Polish (stretch)             | Tutorial level *(done)*, fair random codes *(done)*, title screen *(done)*, balance pass (game and music mix) *(done)*, accessibility (colour-blind mode, reduced motion, text size) *(done)*, gentler tutorial *(done)*; gamepad dropped (touchpad play to be checked instead). |
| M11| Night look & feedback *(done)* | Glow, haze and valley mist; swarms; crystal moss, Shards and Spires; beams as lit air shadowed by the land; grass and rock shading; moon, aurora, clouds and falling grit; Relay arcs that snap when drained; feedback for every action (energy motes, transfer streak, Relay implosion, lamp dimming and shatter, summit burst, heat shimmer); harvest swoosh, arc crackle and snap. Described under Presentation. |

Music comes after M6 because it needs the full set of game signals (beam, Moths, Relays,
win/lose) to react to. `music/theory.ts` and `music/composer.ts` are pure code with no
game dependencies, so they can be started earlier, alongside M4–M6, if useful.

**Backlog (not started).** Wind near the island's edges; a performance check on a modest
laptop (the beam's shadow map is rebuilt every frame; the main chunk is over 500 kB) and a
quality setting if needed; touchpad play.

---

**As built (M10, part 1).** *Tutorial*: `src/tutorial.ts` holds fourteen steps (look, harvest,
Shard, stack, Husk, transfer, take back the old body, Keeper's sight, swat a Moth, plant a Seed,
grow a Spire, climb it, drain the Relay, take the summit), each completed by a game event, and skipped when the world already shows it done. It
plays level code 493 with one Relay, a half-speed beam and 15 energy (`TUTORIAL_OPTIONS`). The
code was picked by `npm run pick-tutorial`: `scripts/tutorialRoute.ts` plans the route the
tutorial teaches against the real rules (a near, clearly aimable two-Shard tower first, a
Moth the tutorial hatches from moss in view, a fully fed Spire, then climbing again as needed), and a test replays that route through the steps to the win. The
Wisp starts facing a moss two or more tiles away; the menu offers the tutorial until it is
finished. *Fair codes*: `src/core/fair.ts` (shared with `npm run curate`) requires a hidden
start, all Relays placed and at least 20 hiding tiles; random levels (N, menu) re-roll until
fair (about 1 in 5 codes is, ~45 ms per check); typed or linked harsh codes still load, with a
warning.

**As built (M10, part 2).** *Title screen*: `src/core/title.ts` raises the word VANTAGE out of
low ground (a 5×7 font, two tiles per pixel so strokes stay upright on offset hex rows), with a
hill behind it for the Keeper. The title shows that land with gold letter tops, a larger Keeper
whose beam sweeps the word (letters light up and cast shadows), a slowly drifting camera, and
the menu low and see-through in front, with a GitHub link and the build version. The version
comes from `git describe --tags` at build time (`vite.config.ts`); CI checks out full history
so tags are found, and pushing a `v*` tag redeploys.

**As built (M10, part 3).** *Balance*: `scripts/solver.ts` is a greedy bot that plays by the
real rules: with time frozen it harvests everything in reach, drains any Relay it can, else
climbs (a 1–3 Shard tower or a 2–3 level Spire) to the spot scoring best (Relays drainable,
then nearness to the next Relay, then height), and takes the summit; in real time it replays
that plan at a set pace, swats Moths after a 2.5 s reaction, never hides, and re-plans when
the world has moved on. `npm run playtest` prints a table per campaign level. It showed every
level won in one or two climbs with 55–95 energy to spare, level 20 no harder than level 1:
from one high spot every Relay could be drained. Changes: Relays must now be drained from
within a reach (a new rule, shown in the target hint), and a per-level ramp in
`difficulty()` (`src/core/levels.ts`) takes reach from 10 to 7 tiles, moss from 8% to 4% of
tiles, the beam to 1.4× speed and 1.6× drain, and Moth hatching to 2.5×. The bot now needs
2–6 climbs, and a careless player (bot at 5 s per action) loses about 15 energy on early levels
and 25–30 late, and still wins every level. `npm run curate` now orders the campaign by the
bot's time at mid difficulty, quickest first, and skips codes it cannot win; a test checks
every campaign level can be won. A level already beaten stays open if the order changes.
*Mix*: measured on the audio bus, the frequent cues (harvest, swat, drained, grew) sat no
louder than the music's loud moments, while rarer sounds were 6 dB louder. Each effect now
has a trim (`TRIM` in `src/audio/sfx.ts`) so cues land within 1 dB of each other, about 8 dB
over the music, big events 2 dB above that; a limiter guards the bus. *Accessibility*: a
colour-blind mode (blue / orange target, magenta striped Keeper's sight), a "can't act"
target that differs in shape too (dashed, unfilled) for everyone, reduced motion (defaults
to the system setting: no pulsing, bobbing or title sway) and a text size setting (100,
125, 150%). *Tutorial*: no Moths hatch until the Moth lesson is done, and the beam drains at
half rate. *Beam hold* (after playtesting): the beam stops on the Wisp when it finds it and
centres on it while the Wisp stays inside the beam; it lets go once the Wisp is out of the
beam (past its edge or in cover) or scatters, and sweeps on. It also stops on an empty Husk
it lights and drains it, one unit per drain interval, into moss on random tiles; the Husk
thins as it empties and is gone at 0, then the sweep resumes. The Wisp has priority over a
Husk, so a Husk left behind when you transfer away is a decoy that buys a few seconds.

## 5. Testing strategy
- **Unit tests (Vitest)** for everything in `src/core`: PRNG determinism, hex math, terrain
  invariants (connectivity, minimum flat tiles), LOS edge cases, rules for every action,
  and energy conservation (total energy in the world plus the player stays the same,
  except for beam drain, which is tracked).
- **Music unit tests**: the same seed always gives the same musical identity. Generated
  notes stay in the scale, except deliberate tension notes. Harmony changes land only on
  bar boundaries. The mood mapping is monotonic (e.g. more exposure never lowers tension).
  Smoothing never jumps.
- **Music smoke test**: render a few bars with `OfflineAudioContext` and check the output
  is not silent and never clips.
- **Simulation replay tests**: a seed plus a scripted list of intents must always produce
  the same final state.
- **Manual playtest** each milestone with `npm run dev`.

---

## 6. Deployment (M9)
1. In the repo settings, set Pages → Source to **GitHub Actions**.
2. Add `.github/workflows/deploy.yml`: on push to `main`, run `npm ci && npm test && npm run build`,
   then `actions/upload-pages-artifact` (from `dist/`) → `actions/deploy-pages`.
3. The relative `base` means no repo-name hard-coding is needed.

**As built (M9).** `.github/workflows/deploy.yml` (Node 24, `npm ci`, tests, build, then
`configure-pages` → `upload-pages-artifact` → `deploy-pages`; also runnable by hand via
`workflow_dispatch`). Only version tag pushes (`v*`) deploy, not pushes to `main`;
`.github/workflows/test.yml` runs the tests and build on every branch push. Live at https://brew-your-own.github.io/vantage-the-game/. The README
has the play link, a short how-to-play and the default controls.

---

## 7. Open questions
- Should levels be fully procedural (endless level codes), or a curated list of ~20 level codes
  with a difficulty curve, with free level-code entry as a bonus? *(Proposed: curated list plus
  free entry.)*
- Keyboard and mouse only, or touch controls too?
- How strict should the retro look be? *(Decided in M7: no retro post-process; clean low-poly.)*
- Musical direction: dark ambient and minimalist (drones, sparse motifs), or a more
  melodic 80s synth sound (arpeggios up front)? *(Proposed: dark ambient by default,
  with arpeggios coming in as you make progress.)*
