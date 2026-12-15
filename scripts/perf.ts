/**
 * Headless performance check of the per-frame game work that doesn't need a GPU: the
 * simulation steps, the HUD's beam and sight queries (src/ui/hud.ts), and how often the
 * world changes enough to need a refresh (a full one recomputes every tile's visibility).
 *
 *   npm run perf [-- seconds=60 runs=3 levels=41-50]  (or levels=46 for one)
 *
 * Each campaign level is played idle for `seconds` of game time, at 60 frames and 20
 * simulation steps a second (as in the browser), with energy to spare so the Wisp lasts.
 * Everything is deterministic: only the timings vary between runs, and the median is shown.
 * For mesh rebuilds and rendering, use __vantage.bench() in a dev build (src/perf.ts).
 */
import { beamReport, lampVisibleTiles } from '../src/core/keeper';
import { CAMPAIGN, buildWorld } from '../src/core/levels';
import { occludersOf } from '../src/core/actions';
import { step } from '../src/core/sim';
import { visibleCells } from '../src/core/visibility';
import { playerEye } from '../src/core/world';
import { Hud, type HudElements, beamHum } from '../src/ui/hud';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const seconds = Number(args.seconds ?? 60);
const runs = Number(args.runs ?? 3);
const [from, to = from] = String(args.levels ?? '41-50')
  .split('-')
  .map(Number);

const FRAME = 1 / 60;
const SIM_DT = 1 / 20;
/** Events that change nothing on screen (main.ts: QUIET_EVENTS). */
const QUIET = new Set(['leeched', 'spotted', 'searchStarted', 'refound']);

/** Stand-ins for the HUD's DOM elements: they take what is written and ignore it. */
function fakeElement(): HTMLElement {
  return { style: {}, classList: { add() {}, remove() {} }, offsetWidth: 0 } as unknown as HTMLElement;
}
const elements: HudElements = { hud: fakeElement(), energy: fakeElement(), relays: fakeElement(), beam: fakeElement(), lit: fakeElement() };

interface Result {
  /** Milliseconds per frame: the HUD's beam work, and the simulation (its steps, amortised). */
  hud: number;
  sim: number;
  /** Milliseconds per full refresh's sight work (every tile's visibility). */
  sight: number;
  /** Refreshes per minute of play: full (sight) and light (meshes only). */
  full: number;
  light: number;
}

function playLevel(index: number): Result {
  const spec = CAMPAIGN[index];
  const world = buildWorld(spec);
  world.player.energy = 400;
  const hud = new Hud(elements);
  const frames = Math.round(seconds / FRAME);
  let hudMs = 0;
  let simMs = 0;
  let sightMs = 0;
  let full = 0;
  let light = 0;
  let clock = 0;
  let beams = beamReport(world);
  for (let f = 0; f < frames && world.status === 'playing'; f++) {
    clock += FRAME;
    let changed = false;
    let sight = false;
    let stepped = false;
    const t0 = performance.now();
    while (clock >= SIM_DT) {
      stepped = true;
      clock -= SIM_DT;
      for (const e of step(world, SIM_DT)) {
        if (e.type === 'spireGrew' || (e.type === 'huskDrained' && e.left <= 0)) sight = true;
        if (!QUIET.has(e.type)) changed = true;
      }
    }
    const t1 = performance.now();
    if (sight) {
      full++;
      visibleCells(world.terrain, playerEye(world), occludersOf(world), world.player.cell);
      lampVisibleTiles(world);
      sightMs += performance.now() - t1;
    } else if (changed) light++;
    // The HUD's beam work: the report when the beams moved (main.ts: updateBeams), then the frame.
    const t2 = performance.now();
    if (stepped) beams = beamReport(world);
    beamHum(world, beams, false);
    hud.frame({ world, beams, spec, target: null, mode: 'first-person', lookLocked: true, key: () => 'X', levelLabel: '', muted: false });
    hudMs += performance.now() - t2;
    simMs += t1 - t0;
  }
  const minutes = seconds / 60;
  return { hud: hudMs / frames, sim: simMs / frames, sight: full ? sightMs / full : 0, full: full / minutes, light: light / minutes };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

// Warm up the JIT on the first level, then measure.
playLevel(from - 1);
const table: Result[][] = [];
for (let r = 0; r < runs; r++) {
  const row: Result[] = [];
  for (let i = from - 1; i < to; i++) row.push(playLevel(i));
  table.push(row);
}

const fmt = (n: number, d = 3) => n.toFixed(d).padStart(7);
console.log(`${seconds} s of idle play per level, median of ${runs} runs (ms per frame at 60 fps)`);
console.log('level  lamps    hud/frame  sim/frame  refresh/min full light  ms/full');
const totals = { hud: [] as number[], sim: [] as number[] };
for (let j = 0; j <= to - from; j++) {
  const i = from - 1 + j;
  const col = table.map((row) => row[j]);
  const m = (k: keyof Result) => median(col.map((c) => c[k]));
  const lamps = 1 + (CAMPAIGN[i].options.relayLamps ?? 0);
  totals.hud.push(m('hud'));
  totals.sim.push(m('sim'));
  console.log(
    `${String(i + 1).padStart(5)}  ${String(lamps).padStart(5)}   ${fmt(m('hud'))}    ${fmt(m('sim'))}       ${fmt(m('full'), 1)} ${fmt(m('light'), 1)}  ${fmt(m('sight'), 2)}`,
  );
}
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
console.log(`mean               ${fmt(mean(totals.hud))}    ${fmt(mean(totals.sim))}`);
