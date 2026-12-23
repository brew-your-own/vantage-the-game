# Vantage

A first-person strategy game about energy, height and line of sight, built for the
browser. It runs fully locally, with no server.

Inspired by Geoff Crammond's [*The Sentinel*](https://en.wikipedia.org/wiki/The_Sentinel_(video_game)) (1986).

**Play it: https://brew-your-own.github.io/vantage-the-game/**

![Orbit view of a level at night: a floating hex island over the clouds, the Keeper's beam sweeping from its tower through dusty air, gold arcs joining it to the Relays, glowing crystal moss, and swarms of red, green and blue Moths](docs/screenshot.jpg)

## How to play

New? Open the menu (M) and play the **tutorial**: fourteen short steps, on a gentler level.

You are a Wisp on a hex landscape watched by the Keeper, whose lamp sweeps a beam across
the land. When the beam finds you it stops and holds you, draining your energy, until you
get out of it: transfer past its edge or into cover, or scatter. It also stops on any empty
Husk you left in its path and drains it into moss, so an old Husk makes a decoy. Harvest energy from the land, build
Shards to gain height, and transfer into Husks to move. Drain every Relay (from higher than
its top, and close enough: 10 tiles on the first levels, 7 on the last) to put the Keeper's
lamp out, then transfer onto the Keeper's plinth to win.

The campaign has 50 levels in five tiers of ten (Foothills, Uplands, Ridges, Crags, Peaks).
Each tier is a step harder than the last: more Relays to drain from closer, less moss, a
faster, harsher beam and more Moths. Past Foothills, Relays carry teal beams of their
own: one in Uplands, one more each tier, four in Peaks. Short, slow and weak, a Relay's beam
sweeps past instead of holding you (until Crags, where it holds you too), and it goes out when
you drain its Relay. From Crags the Keeper hunts: slip out of its beam and it searches where it
saw you last, so you need real cover, or a scatter. Finishing a tier plays a flyover of the
next one, showing what changes. **Browse levels**, in the menu, shows every level as a
map from above (the Keeper, its Relays, your start, moss, and optionally the Keeper's
sight), with your stars; click one you've unlocked to play it. Below the tiers, the levels
you've played outside the campaign (typed, linked, random or made) are listed with their
code, tier, stars, wins and best time.

| Key | Action |
| --- | --- |
| Mouse / arrows | look around (click locks the mouse, Esc releases it) |
| Click or H | harvest the targeted tile, or drain a Relay |
| 1 / 2 / 3 | place a Shard / Husk / Seed |
| F | feed a Spire |
| R | transfer into the targeted Husk |
| T | scatter (escape to a random lower tile, out of the beams' sight when there is one) |
| V / K | your view / the Keeper's sight overlay |
| O | orbit view |
| P | pause |
| U / J | all sound / music on or off |
| N | random level at this tier (always a fair one) |
| M | menu: levels by tier, level maker (any level code, or dials to shape one), level browser, settings, key remapping |

All game keys can be remapped in the menu. Progress and settings are saved in the browser.
Under controls & settings there are also a colour-blind mode, reduced motion (on by default
when your system asks for it), a text size, glow & mist (turn it off on a slow machine), and
the resolution: auto (it draws fewer pixels while frames run slow), 100%, 75% or 50%.

The Keeper taunts you aloud, with subtitles. It speaks only with voices installed on your
computer (never the browser's online voices), so nothing leaves your machine; with no local
English voice you get subtitles only. Turn it off in the menu under controls & settings.
Lines can also be recorded: an mp3 in [`voice/`](voice/README.md), named after the line,
plays instead of the synthetic voice. **Keeper's lines**, under controls & settings, lists
every line, shows which ones are recorded and plays them.

## Credits

The Keeper's recorded lines were generated with [ElevenLabs](https://elevenlabs.io)
(elevenlabs.io) on its free plan, voice "Victor". Lines without a recording use your
browser's local speech synthesis. See [voice/README.md](voice/README.md) for the terms.

## Development

```sh
npm install
npm run dev      # dev server
npm test         # unit tests
npm run build    # static build in dist/ (GitHub Pages-ready)
npm run curate   # re-pick and order the campaign levels (writes src/core/campaignData.ts)
npm run playtest # a bot plays every campaign level: climbs, energy, beam and Moth losses
npm run balance  # Moth pressure on an idle Wisp, per campaign level
npm run pick-tutorial  # list level codes whose tutorial route works
npm run voice-lines    # rewrite voice/README.md after changing the Keeper's lines
npm run perf           # time the simulation and the HUD's beam work on the Peaks levels
npm run replay         # play the attempts of a downloaded play log again, move by move (scripts/replay.ts)
```

In dev builds, B opens a panel for auditioning the adaptive music (remappable in the menu,
where it is listed only in dev builds). `__vantage.bench({ level: 46, seconds: 20 })` in the browser console
replays a fixed scene frame by frame and reports where each frame's time goes.

## Deployment

Pushing a version tag runs `.github/workflows/deploy.yml`: tests, build, then publish `dist/`
to GitHub Pages (repo Settings → Pages → Source: GitHub Actions). Pushes to `main` don't
deploy; the workflow can also be run by hand from the Actions tab. Every push to any branch
runs `.github/workflows/test.yml` (tests and build, no deploy).

The title screen shows which build is live, from `git describe --tags`: a tag such as
`v1.0.0` when the deployed commit is tagged, `v1.0.0-3-gabc1234` for commits after a tag,
or just the short commit hash before the first tag. It opens the release notes page: in a deploy, the notes of every GitHub
release, fetched when it is built; in dev and local builds, the git log by tag, with the
commits not released yet on top.

To release, tag and push the tag (`git tag -a v1.0.0 && git push origin v1.0.0`): that
deploys it. Publish the GitHub release right after: the deploy waits for it, up to 3 minutes,
then goes on without it. Notes edited later show after a re-run of the deploy.

See [docs/PLAN.md](docs/PLAN.md) for the design and implementation plan.
