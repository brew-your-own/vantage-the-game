import { describe, expect, it } from 'vitest';
import { type Intent, applyIntent } from '../src/core/actions';
import { CAMPAIGN } from '../src/core/levels';
import { step } from '../src/core/sim';
import type { World } from '../src/core/world';
import { EventBus } from '../src/game/events';
import { RunRecorder } from '../src/game/runRecorder';
import type { Run } from '../src/storage/playLog';
import { arena, at } from './helpers/worlds';

function recorded(world: World) {
  const logged: Run[] = [];
  const recorder = new RunRecorder((r) => logged.push(r), 'test-build');
  const bus = new EventBus();
  bus.on(recorder.handlers);
  recorder.start(world, CAMPAIGN[0], 12, 0, new Date('2026-12-15T10:00:00Z'));
  const act = (intent: Intent) => {
    const result = applyIntent(world, intent);
    recorder.action(intent, result);
    if (result.ok) result.events.forEach((e) => bus.emit(e));
  };
  const run = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += 0.05) {
      step(world, 0.05).forEach((e) => bus.emit(e));
      recorder.step(0.05);
    }
  };
  return { logged, recorder, act, run };
}

describe('the run recorder', () => {
  it('records an attempt from start to end', () => {
    const w = arena(20, Math.PI); // the beam starts facing away
    const { logged, recorder, act, run } = recorded(w);
    expect(recorder.current).toMatchObject({ code: String(CAMPAIGN[0].code), campaign: 1, tier: 1, build: 'test-build' });
    act({ type: 'place', cell: at(w, 3, 1), kind: 'shard' });
    act({ type: 'place', cell: at(w, 3, 1), kind: 'husk' });
    act({ type: 'transfer', cell: w.keeper.cell });
    run(20); // the beam comes round and holds the Wisp
    recorder.end('lost', 'beam');
    expect(recorder.current).toBeNull();
    expect(logged).toHaveLength(1);
    const r = logged[0];
    expect(r).toMatchObject({ outcome: 'lost', cause: 'beam', started: '2026-12-15T10:00:00.000Z', energyStart: 20, energyGoal: 12 });
    expect(r.actions).toMatchObject({ shard: 1, husk: 1, failed: 1 });
    expect(Object.keys(r.refusals ?? {})).toEqual(['transfer: the Keeper still burns: drain every Relay first']);
    expect(r.spotted).toBe(1);
    expect(r.burned).toBeGreaterThan(0);
    expect(r.burnedBy).toEqual({ keeper: r.burned, relay: 0 });
    expect(r.litTime).toBeGreaterThan(0);
    expect(r.litBy?.keeper).toBeCloseTo(r.litTime);
    expect(r.energyEnd).toBe(w.player.energy);
    expect(r.time).toBeCloseTo(w.time);
  });

  it('counts a swat apart from a harvest', () => {
    const w = arena(5, Math.PI);
    const { logged, recorder, act } = recorded(w);
    w.moths.push({ id: 999, cell: at(w, 3, 1), prevCell: at(w, 3, 1), energy: 2, clock: 0, leechClock: 0 });
    act({ type: 'harvest', cell: at(w, 3, 1) });
    recorder.end('quit');
    expect(logged[0].actions).toMatchObject({ swat: 1, harvest: 0 });
  });

  it('records nothing before start or after end', () => {
    const w = arena(5);
    const logged: Run[] = [];
    const recorder = new RunRecorder((r) => logged.push(r));
    recorder.action({ type: 'scatter' }, { ok: false, reason: 'x' });
    recorder.step(1);
    recorder.end('quit');
    expect(logged).toHaveLength(0);
    recorder.start(w, CAMPAIGN[0], 1, -1);
    recorder.end('quit');
    recorder.end('quit');
    expect(logged).toHaveLength(1);
    expect(logged[0].campaign).toBeNull();
  });
});
