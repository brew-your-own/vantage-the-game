import { describe, expect, it } from 'vitest';
import type { BeamReport } from '../src/core/keeper';
import { CAMPAIGN, buildWorld } from '../src/core/levels';
import { type World, keeperLamp, rulesFor, spawn, spawnMoth } from '../src/core/world';
import type { GameAction } from '../src/input/keymap';
import { type HudState, beamHum, beamLine, clockText, describeTarget, hudLines } from '../src/ui/hud';
import { at, flatWorld } from './helpers/worlds';

/** Keys as the HUD shows them: the action's name in capitals, so a test can tell them apart. */
const K = (a: GameAction) => a.toUpperCase();

/** A beam report: out of every beam's sight unless told otherwise. */
const report = (r: Partial<BeamReport> = {}): BeamReport => ({
  lit: false,
  keeperLit: false,
  relayHolds: false,
  next: 0,
  eta: null,
  searchSees: false,
  ...r,
});

/** Peaks (level 46): the Keeper hunts, and Relays carry beams that hold. */
const peaks = () => buildWorld(CAMPAIGN[45]);
const relayLamp = (w: World) => w.lamps.findIndex((l) => l.source.kind === 'relay');

describe('the clock', () => {
  it('minutes and seconds', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(59.9)).toBe('0:59');
    expect(clockText(75)).toBe('1:15');
  });
});

describe('the beam line', () => {
  it('nothing once the level is over', () => {
    const w = flatWorld();
    w.status = 'won';
    expect(beamLine(w, report({ lit: true, keeperLit: true }), K)).toEqual({ text: '', tone: '', glow: 0, heat: 0 });
  });

  it('the Keeper dark: take the summit', () => {
    const w = flatWorld();
    w.relays.push({ cell: at(w, 1, 0), drained: true });
    expect(beamLine(w, report({ lit: true }), K)).toMatchObject({ text: 'the Keeper is dark · take the summit', tone: 'safe', glow: 0 });
  });

  it("held by the Keeper's beam: get out, or scatter (with the player's key)", () => {
    const line = beamLine(flatWorld(), report({ lit: true, keeperLit: true, eta: 0 }), K);
    expect(line.tone).toBe('lit');
    expect(line.text).toMatch(/^THE BEAM HOLDS YOU · get out of it/);
    expect(line.text).toContain('SCATTER to scatter');
  });

  it('a hunting Keeper: it will search where it lost you', () => {
    const line = beamLine(peaks(), report({ lit: true, keeperLit: true, eta: 0 }), K);
    expect(line.text).toMatch(/^THE BEAM HOLDS YOU · it will search where it lost you/);
  });

  it("a Relay's beam: one that holds, and one that sweeps past", () => {
    const w = peaks();
    const next = relayLamp(w);
    expect(beamLine(w, report({ lit: true, relayHolds: true, next, eta: 0 }), K).text).toMatch(/^A RELAY’S BEAM HOLDS YOU/);
    expect(beamLine(w, report({ lit: true, next, eta: 0 }), K).text).toMatch(/^A RELAY’S BEAM IS ON YOU/);
  });

  it('the glow and heat grow as energy runs low', () => {
    const lit = report({ lit: true, keeperLit: true, eta: 0 });
    const full = beamLine(flatWorld(20), lit, K);
    const low = beamLine(flatWorld(1), lit, K);
    expect(full).toMatchObject({ glow: 0.5, heat: 0.45 });
    expect(low.glow).toBeGreaterThan(full.glow);
    expect(low.heat).toBeGreaterThan(full.heat);
    expect(low.heat).toBeLessThanOrEqual(1);
  });

  it('a searching Keeper: a warning where it can see you, else stay in cover', () => {
    const w = peaks();
    keeperLamp(w).search = { left: 3, dir: 1 };
    expect(beamLine(w, report({ searchSees: true, eta: 2 }), K)).toMatchObject({
      text: 'THE KEEPER IS SEARCHING FOR YOU · it can see you here: get into cover',
      tone: 'warn',
    });
    expect(beamLine(w, report({ eta: 2 }), K)).toMatchObject({
      text: 'the Keeper searches where it lost you · stay in cover',
      tone: 'safe',
    });
  });

  it('a beam coming within 8 s: whose, and when', () => {
    const w = peaks();
    expect(beamLine(w, report({ eta: 3.25 }), K)).toMatchObject({ text: 'beam in 3.3s', tone: 'warn', glow: 0, heat: 0 });
    expect(beamLine(w, report({ next: relayLamp(w), eta: 5 }), K).text).toBe('Relay beam in 5.0s');
  });

  it('hidden: from the Keeper alone, or from every beam', () => {
    expect(beamLine(flatWorld(), report(), K)).toMatchObject({ text: 'hidden from the Keeper', tone: 'safe' });
    expect(beamLine(peaks(), report(), K).text).toBe('hidden from every beam');
  });

  it('in sight, the beam far off: when it comes, out of a full sweep', () => {
    const w = flatWorld();
    const line = beamLine(w, report({ eta: 12.4 }), K);
    expect(line.tone).toBe('');
    expect(line.text).toMatch(/^in the Keeper’s sight · beam in 12s \/ \d+s$/);
    const p = peaks();
    expect(beamLine(p, report({ next: relayLamp(p), eta: 20 }), K).text).toMatch(/^in a Relay’s sight · its beam in 20s/);
  });
});

describe('the beam hum', () => {
  it('silent when quiet, over, or the Keeper is dark', () => {
    const lit = report({ lit: true });
    expect(beamHum(flatWorld(), lit, true)).toBe(0);
    const over = flatWorld();
    over.status = 'lost';
    expect(beamHum(over, lit, false)).toBe(0);
    const dark = flatWorld();
    dark.relays.push({ cell: at(dark, 1, 0), drained: true });
    expect(beamHum(dark, lit, false)).toBe(0);
  });

  it('full when lit, rising as a beam comes within 8 s, silent further off', () => {
    const w = flatWorld();
    expect(beamHum(w, report({ lit: true }), false)).toBe(1);
    expect(beamHum(w, report({ eta: 8 }), false)).toBe(0);
    expect(beamHum(w, report({ eta: 20 }), false)).toBe(0);
    expect(beamHum(w, report({ eta: null }), false)).toBe(0);
    const near = beamHum(w, report({ eta: 1 }), false);
    const far = beamHum(w, report({ eta: 6 }), false);
    expect(near).toBeGreaterThan(far);
    expect(near).toBeLessThan(0.35);
  });
});

describe('the target line', () => {
  it('the Keeper, then the summit once it is dark', () => {
    const w = flatWorld();
    const relay = { cell: at(w, 1, 0), drained: false };
    w.relays.push(relay);
    expect(describeTarget(w, w.keeper.cell, K)).toBe('the Keeper · drain its Relays first');
    relay.drained = true;
    expect(describeTarget(w, w.keeper.cell, K)).toBe('the summit · TRANSFER to take it');
  });

  it('a Relay: in reach, out of reach, drained', () => {
    // Relays drained from within 2 tiles.
    const w: World = { ...flatWorld(), rules: rulesFor({ relayReach: 2 }) };
    const near = { cell: at(w, 1, 0), drained: false };
    const far = { cell: at(w, 4, 0), drained: false };
    w.relays.push(near, far);
    expect(describeTarget(w, near.cell, K)).toMatch(/^a Relay \(worth \d+\) · HARVEST from higher up$/);
    expect(describeTarget(w, far.cell, K)).toMatch(/^a Relay \(worth \d+\) · get within 2 tiles to drain it$/);
    near.drained = true;
    expect(describeTarget(w, near.cell, K)).toBe('a drained Relay');
  });

  it('Moths: the most a swat is worth, and how many', () => {
    const w = flatWorld();
    const cell = at(w, 2, 0);
    spawnMoth(w, cell, 3);
    expect(describeTarget(w, cell, K)).toBe('moth (worth 3) · HARVEST to swat');
    spawnMoth(w, cell, 5);
    expect(describeTarget(w, cell, K)).toBe('moth ×2 (worth 5) · HARVEST to swat');
    // A Moth on a Relay is what the line names.
    w.relays.push({ cell, drained: false });
    expect(describeTarget(w, cell, K)).toMatch(/^moth ×2/);
  });

  it('a tile: empty, its top, shards under it, a seed and a spire', () => {
    const w = flatWorld();
    const cell = at(w, 2, 0);
    expect(describeTarget(w, cell, K)).toBe('empty tile');
    spawn(w, cell, 'shard');
    spawn(w, cell, 'shard');
    expect(describeTarget(w, cell, K)).toMatch(/^2 shards \(top worth \d+\)$/);
    spawn(w, cell, 'moss');
    expect(describeTarget(w, cell, K)).toMatch(/^2 shards \+ moss \(top worth \d+\)$/);
    const other = at(w, -2, 0);
    const seed = spawn(w, other, 'seed');
    expect(describeTarget(w, other, K)).toMatch(/^seed · FEED to feed/);
    seed.grow = 1;
    expect(describeTarget(w, other, K)).toMatch(/^spire L0 \(growing\)/);
    seed.grow = 0;
    seed.level = 2;
    expect(describeTarget(w, other, K)).toMatch(/^spire L2 \(top worth/);
  });
});

describe('the bottom lines', () => {
  const state = (s: Partial<HudState> = {}): HudState => {
    const world = s.world ?? flatWorld();
    return {
      world,
      beams: report(),
      spec: CAMPAIGN[0],
      target: null,
      mode: 'first-person',
      lookLocked: true,
      key: K,
      levelLabel: 'level 1/50 · code 1',
      muted: false,
      ...s,
    };
  };

  it('no target, or the orbit view', () => {
    expect(hudLines(state())[0]).toBe('no target');
    expect(hudLines(state({ mode: 'orbit' }))[0]).toBe('orbit view');
  });

  it('the target: where, how high, what, and whether it is in sight', () => {
    const w = flatWorld();
    const cell = at(w, 2, -1);
    expect(hudLines(state({ world: w, target: { cell, canAct: true } }))[0]).toBe('(2,-1) level 1 · empty tile');
    expect(hudLines(state({ world: w, target: { cell, canAct: false } }))[0]).toBe('(2,-1) level 1 · empty tile · out of sight');
  });

  it("the target's key is the player's own", () => {
    const w = flatWorld();
    const cell = at(w, 2, 0);
    spawnMoth(w, cell, 3);
    const key = (action: GameAction) => (action === 'harvest' ? 'X' : K(action));
    expect(hudLines(state({ world: w, target: { cell, canAct: true }, key }))[0]).toContain('X to swat');
  });

  it("the action keys, with the player's own; or how to start looking around", () => {
    const keys = hudLines(state())[1];
    expect(keys).toMatch(/^click\/HARVEST harvest · SHARD shard\(\d+\)/);
    expect(keys).toContain('TRANSFER transfer');
    expect(hudLines(state({ lookLocked: false }))[1]).toBe('click to look around (Esc releases) · arrows also turn');
    // In orbit view the mouse isn't captured, but the keys still show.
    expect(hudLines(state({ mode: 'orbit', lookLocked: false }))[1]).toMatch(/^click\/HARVEST/);
  });

  it('the level, the view keys, and the sound', () => {
    const line = hudLines(state())[2];
    expect(line).toMatch(/^level 1\/50 · code 1 · YOURVIEW your view/);
    expect(line).toContain('MUTE sound on');
    expect(hudLines(state({ muted: true }))[2]).toContain('MUTE sound off');
  });
});
