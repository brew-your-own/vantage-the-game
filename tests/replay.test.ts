import { describe, expect, it } from 'vitest';
import { type Intent, applyIntent } from '../src/core/actions';
import { seededRandom } from '../src/core/fair';
import { buildWorld, energyStarFor, specFromText } from '../src/core/levels';
import { type Move, formatMove, isRoute, parseMoves } from '../src/core/route';
import { SIM_DT, step } from '../src/core/sim';
import { EventBus } from '../src/game/events';
import { replayRun } from '../src/game/replay';
import { RunRecorder } from '../src/game/runRecorder';
import type { Run } from '../src/storage/playLog';

/** Plays a level at random for up to `seconds`, as the game's loop does, and gives its logged attempt. */
function playAtRandom(code: string, seed: number, seconds: number): Run {
  const spec = specFromText(code);
  if (!spec) throw new Error(code);
  const world = buildWorld(spec);
  const random = seededRandom(seed);
  const cellAt = () => Math.floor(random() * world.terrain.grid.count);
  let logged: Run | null = null;
  const recorder = new RunRecorder((r) => {
    logged = r;
  }, 'test');
  const bus = new EventBus();
  bus.on(recorder.handlers);
  bus.on({ won: () => recorder.end('won'), lost: (e) => recorder.end('lost', e.cause) });
  recorder.start(world, spec, energyStarFor(world, spec), -1);
  const kinds: ((cell: number) => Intent)[] = [
    (cell) => ({ type: 'harvest', cell }),
    (cell) => ({ type: 'harvest', cell }),
    (cell) => ({ type: 'place', cell, kind: 'shard' }),
    (cell) => ({ type: 'place', cell, kind: 'husk' }),
    (cell) => ({ type: 'place', cell, kind: 'seed' }),
    (cell) => ({ type: 'feed', cell }),
    (cell) => ({ type: 'transfer', cell }),
  ];
  for (let s = 0; s < seconds / SIM_DT && world.status === 'playing'; s++) {
    if (random() < 0.15) {
      for (let tries = 0; tries < 30; tries++) {
        const intent: Intent = random() < 0.005 ? { type: 'scatter' } : kinds[Math.floor(random() * kinds.length)](cellAt());
        const result = applyIntent(world, intent);
        recorder.action(intent, result);
        if (!result.ok) continue;
        for (const e of result.events) bus.emit(e);
        break;
      }
    }
    for (const e of step(world, SIM_DT)) bus.emit(e);
    recorder.step(SIM_DT);
  }
  recorder.end('quit');
  if (!logged) throw new Error('nothing logged');
  return logged;
}

describe('a route', () => {
  it('reads back as the moves it was written from', () => {
    const moves: Move[] = [
      { step: 0, intent: { type: 'harvest', cell: 212 } },
      { step: 12, intent: { type: 'place', cell: 7, kind: 'shard' } },
      { step: 12, intent: { type: 'place', cell: 7, kind: 'husk' } },
      { step: 30, intent: { type: 'place', cell: 8, kind: 'seed' } },
      { step: 31, intent: { type: 'feed', cell: 8 } },
      { step: 90, intent: { type: 'transfer', cell: 7 } },
      { step: 95, intent: { type: 'scatter' } },
    ];
    const text = moves.map(formatMove).join(' ');
    expect(text).toBe('0h212 12s7 12k7 30e8 31f8 90t7 95c');
    expect(parseMoves(text)).toEqual(moves);
    expect(parseMoves('')).toEqual([]);
  });

  it('refuses anything else', () => {
    for (const bad of ['x', '12h', '12c3', '12h3 ', '-1h3', '20h3 10h4', '<b>1h2</b>']) expect(parseMoves(bad), bad).toBeNull();
    expect(isRoute({ moves: '1h2', steps: 5 })).toBe(true);
    for (const bad of [null, {}, { moves: '1h2' }, { moves: 3, steps: 5 }, { moves: '1h2', steps: -1 }, { moves: 'x', steps: 1 }]) {
      expect(isRoute(bad), JSON.stringify(bad)).toBe(false);
    }
  });
});

describe('a replay', () => {
  it('plays an attempt again exactly: the same run, to the last number', () => {
    const played = ['11', '369', '372120-l5s5', '777-s4', '123-h2t4'].flatMap((code) => [1, 2].map((seed) => playAtRandom(code, seed, 60)));
    // The attempts between them did everything there is to do, and some were lost.
    const done = (k: keyof Run['actions']) => played.reduce((n, r) => n + r.actions[k], 0);
    for (const k of ['harvest', 'shard', 'husk', 'seed', 'feed', 'transfer', 'scatter'] as const) expect(done(k), k).toBeGreaterThan(0);
    expect(played.some((r) => r.outcome === 'lost')).toBe(true);
    for (const run of played) {
      // As it comes back from the stored log.
      const replay = replayRun(JSON.parse(JSON.stringify(run)));
      expect(replay?.differences, run.code).toEqual([]);
      // Refused actions aren't in the route.
      const { refusals: _a, actions: did, ...rest } = run;
      expect(replay?.run).toMatchObject({ ...rest, actions: { ...did, failed: 0 } });
    }
  }, 30_000);

  it('says what differs when the attempt can’t have gone that way', () => {
    const run = playAtRandom('11', 1, 30);
    expect(replayRun({ ...run, energyEnd: run.energyEnd + 1 })?.differences).toEqual([
      `energyEnd: ${run.energyEnd + 1} in the log, ${run.energyEnd} in the replay`,
    ]);
    const refused = replayRun({ ...run, route: { moves: '10f0', steps: 600 } });
    expect(refused?.differences[0]).toMatch(/^at 0\.5 s, feed was refused: /);
  });

  it('none without a route', () => {
    expect(replayRun({ ...playAtRandom('11', 1, 1), route: undefined })).toBeNull();
  });
});
