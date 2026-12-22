/**
 * Plays logged attempts again from their routes, to see how a level was played: where the
 * energy came from, how each Relay was reached, what led to a loss.
 *
 *   npm run replay                              every attempt with a route, and whether it replays exactly
 *   npm run replay -- run=3                     attempt 3 of that list, move by move (run=last, run=best)
 *   npm run replay -- code=372120-l5s5          only a level's attempts (with run= too)
 *   npm run replay -- file=path/to/log.json     another play log (by default the newest in gamelogs/)
 *
 * The log is the high scores' "download data (JSON)". A replay that differs from its log was
 * played with other rules: check out the build it names to see it as it was.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { EYE_HEIGHT, LEVEL_HEIGHT } from '../src/core/constants';
import { hexDistance } from '../src/core/hex';
import { SIM_DT } from '../src/core/sim';
import { type World, playerEye } from '../src/core/world';
import type { GameEvent } from '../src/game/events';
import { replayRun } from '../src/game/replay';
import { type Run, isRun } from '../src/storage/playLog';
import { clockText } from '../src/ui/hud';

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** The newest log in gamelogs/ (their names end with the date). */
function newestLog(): string {
  let names: string[] = [];
  try {
    names = readdirSync('gamelogs').filter((n) => n.endsWith('.json'));
  } catch {
    // No folder: said below.
  }
  const last = names.sort().pop();
  return last ? join('gamelogs', last) : fail('no play log in gamelogs/: download one from the high scores, or give file=');
}

const file: string = args.file ?? newestLog();
const data = JSON.parse(readFileSync(file, 'utf8')) as { runs?: unknown };
const all = (Array.isArray(data.runs) ? data.runs : []).filter(isRun).filter((r) => !args.code || r.code === args.code);
const runs = all.filter((r) => r.route);
console.log(`${file}: ${all.length} attempts${args.code ? ` at ${args.code}` : ''}, ${runs.length} with a route`);

const pad = (v: unknown, n: number) => String(v).padStart(n);
const ending = (r: Run) => (r.outcome === 'lost' ? `lost (${r.cause})` : r.outcome === 'won' ? `won ${'★'.repeat(r.stars)}` : 'left');

function list(): void {
  if (!runs.length) return;
  console.log('  run  started           code              ended          time  Relays  moves  replay');
  runs.forEach((r, i) => {
    const replay = replayRun(r);
    const exact = !replay ? 'can’t be read' : replay.differences.length ? `DIFFERS (${r.build}): ${replay.differences[0]}` : 'exact';
    const moves = r.route?.moves ? r.route.moves.split(' ').length : 0;
    console.log(
      `${pad(i + 1, 5)}  ${r.started.slice(0, 16).replace('T', ' ')}  ${r.code.padEnd(16)}  ${ending(r).padEnd(12)}  ${pad(clockText(r.time), 5)}  ` +
        `${pad(`${r.relaysDrained}/${r.relays}`, 6)}  ${pad(moves, 5)}  ${exact}`,
    );
  });
}

function pick(which: string): Run {
  const wins = runs.filter((r) => r.outcome === 'won').sort((a, b) => b.stars - a.stars || a.time - b.time);
  const run = which === 'last' ? runs[runs.length - 1] : which === 'best' ? wins[0] : runs[Number(which) - 1];
  return run ?? fail(`no attempt "${which}" (1 to ${runs.length}, last or best)`);
}

/** The height the Wisp stands at, in land levels (its Shards and Spire count). */
const standing = (w: World) => (playerEye(w).y - EYE_HEIGHT) / LEVEL_HEIGHT;

/** What the Wisp stands on: "spire L3", "2 shards", "the ground". */
function perch(w: World): string {
  const stack = w.stacks[w.player.cell];
  const shards = stack.filter((e) => e.kind === 'shard').length;
  const spire = stack.find((e) => e.kind === 'seed');
  const parts = [shards && `${shards} shard${shards > 1 ? 's' : ''}`, spire?.kind === 'seed' && `spire L${spire.level}`].filter(Boolean);
  return parts.join(' + ') || 'the ground';
}

const tile = (w: World, cell: number) => {
  const { q, r } = w.terrain.grid.cells[cell];
  return `(${q},${r})`;
};
const distance = (w: World, cell: number) => hexDistance(w.terrain.grid.cells[cell], w.terrain.grid.cells[w.player.cell]);

/** A line of the timeline for what happened, or null for what isn't worth one. */
function describe(w: World, e: GameEvent): string | null {
  switch (e.type) {
    case 'harvested':
      return `${e.kind === 'moth' ? 'swat a moth' : `harvest ${e.kind}`} ${tile(w, e.cell)} +${e.energy}`;
    case 'placed':
      return e.scatter ? null : `place ${e.kind} ${tile(w, e.cell)} −${e.energy}`;
    case 'fed':
      return `feed the spire ${tile(w, e.cell)}`;
    case 'spireGrew':
      return `  a spire grew to L${e.level} ${tile(w, e.cell)}`;
    case 'transferred':
      return `transfer to ${tile(w, e.to)}, on ${perch(w)}`;
    case 'scattered':
      return `SCATTER to ${tile(w, e.to)}`;
    case 'relayDrained':
      return `RELAY DRAINED ${tile(w, e.cell)} +${e.energy}, from ${distance(w, e.cell)} tiles away on ${perch(w)}; ${e.remaining} left`;
    case 'spotted':
      return `! a ${e.by === 'keeper' ? 'Keeper' : 'Relay'} beam finds the Wisp`;
    case 'searchStarted':
      return '  the Keeper loses the Wisp and searches';
    case 'refound':
      return '! the Keeper finds the Wisp again';
    case 'won':
      return 'THE SUMMIT';
    case 'lost':
      return `LOST to a ${e.cause}`;
    default:
      return null;
  }
}

function timeline(run: Run): void {
  console.log(`\n${run.code}, ${run.started}, ${run.build}: ${ending(run)}`);
  console.log('  time  energy  height');
  const relays: string[] = [];
  // Energy taken since the last line, by beams and by Moths.
  let burned = 0;
  let leeched = 0;
  let since = { time: 0, moves: 0, burned: 0 };
  const line = (w: World, text: string) =>
    console.log(`${pad(clockText(w.time), 6)}  ${pad(w.player.energy, 6)}  ${pad(standing(w).toFixed(1), 6)}  ${text}`);
  const losses = (w: World) => {
    if (burned) line(w, `  burned −${burned}`);
    if (leeched) line(w, `  moths −${leeched}`);
    burned = leeched = 0;
  };
  const replay = replayRun(run, {
    start: (w) => line(w, `start at ${tile(w, w.player.cell)}; the Keeper at ${tile(w, w.keeper.cell)}`),
    move: (w) => {
      // What was lost up to here, before the action changes the energy and the place.
      losses(w);
      since.moves++;
    },
    event: (w, e) => {
      if (e.type === 'drained') {
        burned += e.energy;
        since.burned += e.energy;
      } else if (e.type === 'leeched') leeched++;
      const text = describe(w, e);
      if (!text) return;
      losses(w);
      line(w, text);
      if (e.type === 'relayDrained') {
        relays.push(
          `${pad(relays.length + 1, 5)}  ${pad(clockText(w.time), 5)}  ${pad(`+${Math.round(w.time - since.time)} s`, 6)}  ${pad(since.moves, 5)}  ` +
            `${pad(since.burned, 6)}  ${pad(standing(w).toFixed(1), 6)}  ${pad(distance(w, e.cell), 5)}  ${perch(w)}`,
        );
        since = { time: w.time, moves: 0, burned: 0 };
      }
    },
  });
  if (!replay) return fail('its code can’t be read as a level');
  if (relays.length) {
    console.log('\nRelay   time   after  moves  burned  height  tiles  from');
    for (const r of relays) console.log(r);
  }
  const ended = (replay.run.route?.steps ?? 0) * SIM_DT;
  console.log(
    `\n${ending(replay.run)} after ${ended.toFixed(1)} s, with ${replay.run.energyEnd} energy; ${replay.run.burned} burned, ${replay.run.leeched} taken by moths`,
  );
  if (replay.differences.length) {
    console.log(`This replay DIFFERS from the log: the rules have changed since ${run.build}.`);
    for (const d of replay.differences) console.log(`  ${d}`);
  } else console.log('An exact replay of the log.');
}

if (args.run) timeline(pick(args.run));
else list();
