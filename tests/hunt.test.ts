import { describe, expect, it } from 'vitest';
import { BEAM, SEARCH } from '../src/core/constants';
import { bearingFrom, playerLitBy } from '../src/core/keeper';
import { CAMPAIGN, LEVELS_PER_TIER, TIERS, buildWorld } from '../src/core/levels';
import { step } from '../src/core/sim';
import { cellTop } from '../src/core/surface';
import { type World, keeperLamp, lampParams } from '../src/core/world';
import { arena, at } from './helpers/worlds';

const run = (w: World, seconds: number, dt = 0.05) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) step(w, dt);
};

const wrap = (a: number) => ((((a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;

/**
 * A tile as far from the Keeper as the Wisp's start, out of the beam on the side it has
 * already swept: a sweeping beam takes most of a turn to come back to it.
 */
function behindTheBeam(w: World): number {
  const lamp = keeperLamp(w);
  const start = bearingFrom(w, lamp, cellTop(w.terrain, w.player.cell));
  const deg = Math.PI / 180;
  const cell = w.terrain.grid.cells
    .map((_, c) => c)
    .find((c) => {
      if (c === w.keeper.cell || c === w.player.cell) return false;
      const d = wrap(bearingFrom(w, lamp, cellTop(w.terrain, c)) - start);
      return d < -BEAM.halfAngle - 10 * deg && d > -SEARCH.arc;
    });
  if (cell === undefined) throw new Error('no tile behind the beam');
  return cell;
}

/** The arena with the Keeper's beam holding the Wisp, then the Wisp slipping out of it. */
function slipAway(searchTime?: number): World {
  const w = arena(100);
  w.rules.searchTime = searchTime ?? 0;
  run(w, 1);
  expect(playerLitBy(w, keeperLamp(w))).toBe(true);
  w.player.cell = behindTheBeam(w);
  return w;
}

describe('the hunting Keeper', () => {
  it('without a search, sweeps on and leaves a Wisp that slipped out behind it', () => {
    const w = slipAway();
    run(w, 3);
    expect(playerLitBy(w, keeperLamp(w))).toBe(false);
    expect(keeperLamp(w).search).toBeUndefined();
  });

  it('searches where it lost the Wisp, and finds it again there', () => {
    const w = slipAway(5);
    step(w, 0.05);
    expect(keeperLamp(w).search).toBeDefined();
    let found = false;
    for (let t = 0; t < 3 && !found; t += 0.05) {
      step(w, 0.05);
      found = playerLitBy(w, keeperLamp(w));
    }
    expect(found).toBe(true);
  });

  it('gives up after its search time, and sweeps on', () => {
    const w = slipAway(2);
    // Far beyond the arc it searches: across the island, behind the Keeper.
    w.player.cell = at(w, -3, 0);
    step(w, 0.05);
    expect(keeperLamp(w).search).toBeDefined();
    run(w, 2.1);
    expect(keeperLamp(w).search).toBeUndefined();
  });

  it('fades less as Relays are drained when the tier says so', () => {
    const w = arena(10);
    w.relays.push({ cell: at(w, -3, 0), drained: true }, { cell: at(w, 0, -3), drained: false });
    const lamp = keeperLamp(w);
    const faded = lampParams(w, lamp);
    expect(faded.halfAngle).toBeCloseTo(BEAM.halfAngle * 0.7);
    w.rules.keeperFade = 0;
    expect(lampParams(w, lamp).halfAngle).toBeCloseTo(BEAM.halfAngle);
    expect(lampParams(w, lamp).speed).toBeCloseTo(BEAM.speed);
  });
});

describe('the hunting tiers', () => {
  it('start at Crags: the Keeper searches, fades less, and Relay beams hold', () => {
    TIERS.forEach((tier, t) => {
      const w = buildWorld(CAMPAIGN[t * LEVELS_PER_TIER]);
      const relayLamps = w.lamps.filter((l) => l.source.kind === 'relay');
      const hunts = t >= 3;
      expect(w.rules.searchTime > 0, tier.name).toBe(hunts);
      expect(w.rules.keeperFade < 1, tier.name).toBe(hunts);
      expect(
        relayLamps.every((l) => l.holds === hunts),
        tier.name,
      ).toBe(true);
    });
  });
});

describe('beam drain events', () => {
  it('say whose beam took the energy', () => {
    const w = arena(10);
    const events = [];
    for (let t = 0; t < 2; t += 0.05) events.push(...step(w, 0.05));
    const drained = events.filter((e) => e.type === 'drained');
    expect(drained.length).toBeGreaterThan(0);
    expect(drained.every((e) => e.type === 'drained' && e.by === 'keeper')).toBe(true);
  });
});

describe('the simulation reports the hunt', () => {
  const events = (w: World, seconds: number) => {
    const out: string[] = [];
    for (let t = 0; t < seconds - 1e-9; t += 0.05) out.push(...step(w, 0.05).map((e) => e.type));
    return out;
  };

  it('a beam spotting the Wisp, a search starting, and a search finding it again', () => {
    const w = arena(100);
    w.rules.searchTime = 5;
    expect(events(w, 1).filter((t) => t === 'spotted')).toHaveLength(1);
    w.player.cell = behindTheBeam(w);
    const hunt = events(w, 3);
    expect(hunt.filter((t) => t === 'searchStarted')).toHaveLength(1);
    expect(hunt).toContain('refound');
    // Found again by the same beam: spotted again, once.
    expect(hunt.filter((t) => t === 'spotted')).toHaveLength(1);
    expect(keeperLamp(w).lit).toBe(true);
  });

  it('no search without searchTime, and a dark lamp lights nothing', () => {
    const w = arena(100);
    expect(events(w, 1)).toContain('spotted');
    w.player.cell = behindTheBeam(w);
    expect(events(w, 1)).not.toContain('searchStarted');
    expect(keeperLamp(w).lit).toBe(false);
    w.player.cell = at(w, 3, 0);
    w.relays.push({ cell: at(w, -4, 0), drained: true });
    expect(events(w, 40)).not.toContain('spotted');
    expect(keeperLamp(w).lit).toBe(false);
  });
});
