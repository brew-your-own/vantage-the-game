import { describe, expect, it } from 'vitest';
import { playerInLampSight } from '../src/core/keeper';
import {
  CAMPAIGN,
  ENERGY_SHARE,
  energyStarFor,
  FREE_TIER,
  LEVELS_PER_TIER,
  TIERS,
  TUTORIAL,
  buildWorld,
  campaignIndex,
  energyShareOf,
  levelCodeOf,
  specFor,
  starsFor,
  tierOf,
  tierOfSpec,
} from '../src/core/levels';
import { solveLevel } from '../scripts/solver';
import { DEFAULT_TERRAIN, generateTerrain } from '../src/core/terrain';
import { createWorld, spawn, totalEnergy } from '../src/core/world';
import { arena } from './helpers/worlds';

describe('the campaign', () => {
  it('has a full tier of distinct levels per tier', () => {
    expect(CAMPAIGN).toHaveLength(TIERS.length * LEVELS_PER_TIER);
    expect(new Set(CAMPAIGN.map((s) => s.code)).size).toBe(CAMPAIGN.length);
  });

  it('keeps the published levels where they were, so stars and unlocks carry over', () => {
    // Levels 1–20 as released in v1.1.1.
    const published = [11, 223, 93, 266, 376, 183, 129, 181, 72, 349, 37, 163, 167, 209, 173, 113, 326, 344, 377, 131];
    expect(CAMPAIGN.slice(0, published.length).map((s) => s.code)).toEqual(published);
  });

  it('shares one difficulty within a tier', () => {
    CAMPAIGN.forEach((s, i) => expect(s.options).toBe(TIERS[tierOf(i)].options));
  });

  it('steps up every tier: more Relays, closer reach, less moss, a faster and harsher beam, more Moths', () => {
    for (let t = 1; t < TIERS.length; t++) {
      const a = TIERS[t - 1].options;
      const b = TIERS[t].options;
      expect(b.relays).toBeGreaterThanOrEqual(a.relays);
      expect(b.relayReach!).toBeLessThan(a.relayReach!);
      expect(b.mossDensity!).toBeLessThan(a.mossDensity!);
      expect(b.beamScale!).toBeGreaterThan(a.beamScale!);
      expect(b.drainScale!).toBeGreaterThan(a.drainScale!);
      expect(b.hatchScale!).toBeGreaterThan(a.hatchScale!);
      expect(b.relayLamps ?? 0).toBeGreaterThanOrEqual(a.relayLamps ?? 0);
    }
  });

  it('every level can be won (by the playtest bot, with time frozen)', () => {
    for (const spec of CAMPAIGN) expect(solveLevel(spec.code, spec.options).won, `code ${spec.code}`).toBe(true);
  }, 300_000);

  it('every level starts hidden from the Keeper with all its Relays placed', () => {
    for (const spec of CAMPAIGN) {
      const w = createWorld(generateTerrain({ ...DEFAULT_TERRAIN, seed: spec.code }), spec.code, spec.options);
      expect(w.relays).toHaveLength(spec.options.relays);
      expect(playerInLampSight(w)).toBe(false);
    }
  });

  it('a spec keeps its tier when copied, spread or sent through JSON', () => {
    for (const s of [CAMPAIGN[0], CAMPAIGN[25], CAMPAIGN[49], specFor(999_999)]) {
      const tier = tierOfSpec(s);
      expect(tier).toBeGreaterThanOrEqual(0);
      expect(tierOfSpec({ ...s, options: { ...s.options } })).toBe(tier);
      const copy = JSON.parse(JSON.stringify(s));
      expect(tierOfSpec(copy)).toBe(tier);
      expect(levelCodeOf(copy)).toBe(levelCodeOf(s));
      expect(energyShareOf(copy)).toBe(TIERS[tier].energyShare);
    }
    expect(tierOfSpec(TUTORIAL)).toBe(-1);
  });

  it('free codes get a default spec', () => {
    expect(campaignIndex(999_999)).toBe(-1);
    expect(specFor(999_999)).toMatchObject({ code: 999_999, options: TIERS[FREE_TIER].options });
    expect(specFor(CAMPAIGN[3].code)).toBe(CAMPAIGN[3]);
  });
});

describe('stars', () => {
  const spec = { code: 1, tier: null, par: 300, options: { relays: 3 } };
  it('none until won, then one per goal', () => {
    // No tier: the goal is ENERGY_SHARE (half) of the island's energy. Give the Wisp exactly that.
    const w = arena(0);
    for (let i = 0; i < 20; i++) spawn(w, 1 + (i % 10), 'moss');
    const goal = Math.ceil(ENERGY_SHARE * (totalEnergy(w) + 40));
    w.player.energy = 40;
    expect(energyStarFor(w, spec)).toBe(goal);
    w.player.energy = goal;
    for (let i = 0; i < 40 - goal; i++) spawn(w, 11, 'moss');
    expect(energyStarFor(w, spec)).toBe(goal);
    expect(starsFor(w, spec)).toBe(0);
    w.status = 'won';
    w.time = 100;
    expect(starsFor(w, spec)).toBe(3);
    w.time = 301;
    expect(starsFor(w, spec)).toBe(2);
    // One energy from the Wisp to the moss: the total, and so the goal, stays put.
    w.player.energy--;
    spawn(w, 1, 'moss');
    expect(energyStarFor(w, spec)).toBe(goal);
    expect(starsFor(w, spec)).toBe(1);
  });

  it('the energy star asks a share of the island’s energy, more each tier', () => {
    const shares = TIERS.map((t) => t.energyShare);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    const s = CAMPAIGN[20];
    const w = buildWorld(s);
    expect(energyStarFor(w, s)).toBe(Math.ceil(TIERS[2].energyShare * totalEnergy(w)));
    // Within reach: the Wisp could in principle hold all of it.
    expect(energyStarFor(w, s)).toBeLessThan(totalEnergy(w));
  });

  it('par: 30 s plus 25 s per Relay', () => {
    expect(CAMPAIGN[20].par).toBe(30 + 25 * CAMPAIGN[20].options.relays);
  });
});
