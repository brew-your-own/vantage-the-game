import { describe, expect, it } from 'vitest';
import { applyIntent } from '../src/core/actions';
import { seededRandom } from '../src/core/fair';
import { buildWorld, energyStarFor, specFromText } from '../src/core/levels';
import { SIM_DT, step } from '../src/core/sim';
import type { World } from '../src/core/world';
import { Playback, bestPlayback, canPlayBack } from '../src/game/playback';
import { RunRecorder } from '../src/game/runRecorder';
import type { Run } from '../src/storage/playLog';

/** An attempt that harvests, builds and moves at random for `seconds`, and the world it ended in. */
function attempt(code: string, seconds: number): { run: Run; world: World } {
  const spec = specFromText(code);
  if (!spec) throw new Error(code);
  const world = buildWorld(spec);
  const random = seededRandom(7);
  let run: Run | null = null;
  const recorder = new RunRecorder((r) => {
    run = r;
  }, 'test');
  recorder.start(world, spec, energyStarFor(world, spec), -1);
  for (let s = 0; s < seconds / SIM_DT && world.status === 'playing'; s++) {
    for (let tries = 0; random() < 0.7 && tries < 20; tries++) {
      const cell = Math.floor(random() * world.terrain.grid.count);
      const intent = [
        { type: 'harvest', cell } as const,
        { type: 'harvest', cell } as const,
        { type: 'place', cell, kind: 'husk' } as const,
        { type: 'transfer', cell } as const,
      ][Math.floor(random() * 4)];
      recorder.action(intent, applyIntent(world, intent));
    }
    step(world, SIM_DT);
    recorder.step(SIM_DT);
  }
  recorder.end('quit');
  if (!run) throw new Error('nothing logged');
  return { run, world };
}

/** Everything about a world but its land. */
const state = ({ terrain: _, ...rest }: World) => structuredClone(rest);

describe('playing an attempt back', () => {
  const { run, world: ended } = attempt('123-h2t4', 45);

  it('ends where the attempt did', () => {
    const p = Playback.of(run);
    if (!p) throw new Error('no playback');
    while (!p.over) p.advance();
    expect(p.refused).toBeNull();
    expect(p.steps).toBe(run.route?.steps);
    expect(run.route?.moves.split(' ').length).toBeGreaterThan(5);
    expect(state(p.world)).toEqual(state(ended));
  });

  it('jumps to any moment, back or forward: the same world as playing up to it', () => {
    const straight = Playback.of(run);
    const jumping = Playback.of(run);
    if (!straight || !jumping) throw new Error('no playback');
    const { total } = straight;
    const at = new Map<number, unknown>();
    for (const to of [0, 1, 199, 200, 201, 455, total - 1]) {
      while (straight.steps < to) straight.advance();
      at.set(to, state(straight.world));
    }
    for (const to of [455, 200, total - 1, 1, 201, 199, 0, total - 1]) {
      jumping.seek(to);
      expect(jumping.steps).toBe(to);
      expect(state(jumping.world), `step ${to}`).toEqual(at.get(to));
    }
    jumping.seek(total + 1000);
    expect(jumping.over).toBe(true);
    expect(state(jumping.world)).toEqual(state(ended));
    // Past the end, it can still go back.
    jumping.seek(200);
    expect(jumping.over).toBe(false);
    expect(state(jumping.world)).toEqual(at.get(200));
  });

  it('stops at a move the rules refuse, and says so', () => {
    const p = Playback.of({ ...run, route: { moves: '10f0', steps: 600 } });
    p?.seek(600);
    expect(p?.over).toBe(true);
    expect(p?.steps).toBe(10);
    expect(p?.refused).toMatch(/^at 0\.5 s, feed was refused: /);
  });

  it('needs a route and a readable code', () => {
    expect(canPlayBack(run)).toBe(true);
    expect(canPlayBack({ ...run, route: undefined })).toBe(false);
    expect(canPlayBack({ ...run, code: '777-z9' })).toBe(false);
  });

  it('a level’s best win: most stars, then the fastest, of those with a route', () => {
    const win = (stars: number, time: number, over: Partial<Run> = {}): Run => ({ ...run, outcome: 'won', stars, time, ...over });
    const best = win(3, 80);
    const runs = [win(2, 50), win(3, 90), best, win(3, 60, { route: undefined }), win(3, 10, { code: '777' }), { ...run, stars: 3 }];
    expect(bestPlayback(runs, run.code)).toBe(best);
    expect(bestPlayback([run], run.code)).toBeNull();
  });
});
