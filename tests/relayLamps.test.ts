import { describe, expect, it } from 'vitest';
import { BEAM, RELAY_LAMP } from '../src/core/constants';
import { beamEta, keeperSeesBodyAt, lampEta, lampSeesBodyAt, playerLit, playerLitBy } from '../src/core/keeper';
import { step } from '../src/core/sim';
import { cellTop } from '../src/core/surface';
import { DEFAULT_TERRAIN, generateTerrain } from '../src/core/terrain';
import {
  type Lamp,
  type World,
  createWorld,
  keeperLamp,
  lampOn,
  lampParams,
  relayLampAt,
  spawn,
  totalEnergy,
} from '../src/core/world';
import { arena, at } from './helpers/worlds';

const run = (w: World, seconds: number, dt = 0.05) => {
  const events = [];
  for (let t = 0; t < seconds - 1e-9; t += dt) events.push(...step(w, dt));
  return events;
};

/**
 * The arena (Keeper at the centre, the Wisp due east of it) with the Keeper's beam pointing
 * away, and a Relay at (q, r) whose lamp points straight at the Wisp.
 */
function relayArena(q = 3, r = -3, tweak: Partial<Lamp> = {}): { w: World; lamp: Lamp } {
  const w = arena(10, Math.PI);
  const cell = at(w, q, r);
  w.relays.push({ cell, drained: false });
  const c = cellTop(w.terrain, cell);
  const p = cellTop(w.terrain, w.player.cell);
  const lamp = { ...relayLampAt(0, cell, Math.atan2(p.z - c.z, p.x - c.x)), ...tweak };
  w.lamps.push(lamp);
  return { w, lamp };
}

describe('Relay lamps', () => {
  it('are added to Relays only when the level asks for them, never seeing the start', () => {
    for (const seed of [11, 42, 223, 377]) {
      const terrain = generateTerrain({ ...DEFAULT_TERRAIN, seed });
      expect(createWorld(terrain, seed, { relays: 5 }).lamps).toHaveLength(1);
      const w = createWorld(terrain, seed, { relays: 5, relayLamps: 2 });
      expect(w.lamps.length).toBeGreaterThan(1);
      expect(w.lamps.length).toBeLessThanOrEqual(3);
      for (const lamp of w.lamps.slice(1)) {
        expect(lamp.source.kind === 'relay' && w.relays[lamp.source.relay].cell).toBe(lamp.cell);
        expect(lamp.holds || lamp.hatches || lamp.range === undefined).toBe(false);
        expect(lampSeesBodyAt(w, lamp, w.player.cell)).toBe(false);
      }
    }
  });

  it('start facing away from the Wisp', () => {
    const terrain = generateTerrain({ ...DEFAULT_TERRAIN, seed: 11 });
    const w = createWorld(terrain, 11, { relays: 3, relayLamps: 3 });
    for (const lamp of w.lamps.slice(1)) expect(playerLitBy(w, lamp)).toBe(false);
  });

  it('light the Wisp in their beam, and the Keeper planning map counts them', () => {
    const { w, lamp } = relayArena();
    expect(playerLitBy(w, keeperLamp(w))).toBe(false);
    expect(playerLitBy(w, lamp)).toBe(true);
    expect(playerLit(w)).toBe(true);
    expect(beamEta(w)).toBe(0);
    expect(keeperSeesBodyAt(w, w.player.cell)).toBe(true);
  });

  it('sweep past instead of holding the Wisp', () => {
    const { w, lamp } = relayArena();
    const yaw = lamp.yaw;
    run(w, 1);
    expect(lamp.locked).toBeFalsy();
    expect(lamp.yaw).toBeCloseTo(yaw + lampParams(w, lamp).speed, 3);
    // Slower than the Keeper's own beam.
    expect(lampParams(w, lamp).speed).toBeCloseTo(BEAM.speed * RELAY_LAMP.speedScale);
    run(w, 4);
    expect(playerLitBy(w, lamp)).toBe(false);
  });

  it('drain at a fraction of the Keeper beam rate, energy conserved', () => {
    const { w } = relayArena(3, -3, { speedScale: 0 });
    const before = totalEnergy(w);
    run(w, 4.1);
    expect(w.player.energy).toBe(10 - Math.floor(4.1 * RELAY_LAMP.drainScale));
    expect(totalEnergy(w)).toBe(before);
  });

  it('reach only so far', () => {
    // Eight tiles from the Wisp: beyond a Relay lamp's six, even pointing straight at it.
    const { w, lamp } = relayArena(-2, -3);
    expect(playerLitBy(w, lamp)).toBe(false);
    expect(lampEta(w, lamp)).toBeNull();
  });

  it('go out with their Relay', () => {
    const { w, lamp } = relayArena();
    w.relays[0].drained = true;
    expect(lampOn(w, lamp)).toBe(false);
    expect(playerLit(w)).toBe(false);
    const yaw = lamp.yaw;
    run(w, 2);
    expect(lamp.yaw).toBe(yaw);
    expect(w.player.energy).toBe(10);
  });

  it('do not hatch Moths', () => {
    const { w } = relayArena(3, -3, { speedScale: 0 });
    // Moss in the Relay's beam, between it and the Wisp.
    const moss = at(w, 3, -1);
    spawn(w, moss, 'moss');
    w.rules.beamScale = 0; // the Keeper's beam stays pointing away
    w.rules.hatchScale = 50;
    w.player.energy = 1000;
    // (Moss drained out of the Wisp lands at random, some in the Keeper's beam: only this
    // tile, lit by the Relay alone, matters.)
    const events = run(w, 20);
    expect(events.filter((e) => e.type === 'hatched' && e.cell === moss)).toHaveLength(0);
  });
});
