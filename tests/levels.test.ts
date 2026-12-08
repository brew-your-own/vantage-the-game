import { describe, expect, it } from 'vitest';
import { playerInLampSight } from '../src/core/keeper';
import {
  CAMPAIGN,
  ENERGY_STAR,
  FREE_TIER,
  LEVELS_PER_TIER,
  TIERS,
  campaignIndex,
  specFor,
  starsFor,
  tierOf,
} from '../src/core/levels';
import { solveLevel } from '../scripts/solver';
import { DEFAULT_TERRAIN, generateTerrain } from '../src/core/terrain';
import { createWorld } from '../src/core/world';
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
      expect(w.relays).toHaveLength(spec.relays);
      expect(playerInLampSight(w)).toBe(false);
    }
  });

  it('free codes get a default spec', () => {
    expect(campaignIndex(999_999)).toBe(-1);
    expect(specFor(999_999)).toMatchObject({ code: 999_999, options: TIERS[FREE_TIER].options });
    expect(specFor(CAMPAIGN[3].code)).toBe(CAMPAIGN[3]);
  });
});

describe('stars', () => {
  const spec = { code: 1, relays: 3, par: 300, options: { relays: 3 } };
  it('none until won, then one per goal', () => {
    const w = arena(ENERGY_STAR);
    expect(starsFor(w, spec)).toBe(0);
    w.status = 'won';
    w.time = 100;
    expect(starsFor(w, spec)).toBe(3);
    w.time = 301;
    expect(starsFor(w, spec)).toBe(2);
    w.player.energy = ENERGY_STAR - 1;
    expect(starsFor(w, spec)).toBe(1);
  });
});
