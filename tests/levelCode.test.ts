import { describe, expect, it } from 'vitest';
import { hexDistance } from '../src/core/hex';
import {
  DIALS,
  type Dials,
  PALETTE_COUNT,
  TIER_COUNT,
  canonicalDials,
  formatLevelCode,
  hillDial,
  parseLevelCode,
  reliefDial,
  rolledPalette,
  terrainFor,
} from '../src/core/levelCode';
import { CAMPAIGN, FREE_TIER, TIERS, buildWorld, campaignIndexOf, levelCodeOf, specAt, specFromCode, tierOf } from '../src/core/levels';
import { PALETTES, paletteFor } from '../src/render/palettes';

const parse = (text: string) => {
  const r = parseLevelCode(text);
  if (!r.ok) throw new Error(r.error);
  return r.code;
};
const canonical = (text: string) => levelCodeOf(specFromCode(parse(text)));

describe('parseLevelCode', () => {
  it('reads a bare code and a code with dials, in any case and order', () => {
    expect(parse('372120')).toEqual({ seed: 372120, dials: {} });
    expect(parse(' 372120-K1h2 ')).toEqual({ seed: 372120, dials: { k: 1, h: 2 } });
    expect(parse('5-')).toEqual({ seed: 5, dials: {} });
  });

  it('refuses what is not a code', () => {
    for (const bad of ['', 'abc', '0', '-3', '12-h', '12-x1', '12-h1h2', '12-c9', '12-k5', '12-p0', '12-s6', '1.5']) {
      expect(parseLevelCode(bad).ok, bad).toBe(false);
    }
  });
});

describe('canonical codes', () => {
  it('write the dials alphabetically', () => {
    expect(canonical('372120-t0k1h2')).toBe('372120-h2k1t0');
  });

  it('drop dials that change nothing', () => {
    expect(canonical('372120-c2e2k4t2')).toBe('372120');
    const p = rolledPalette(372120) + 1;
    expect(canonical(`372120-p${p}`)).toBe('372120');
    expect(canonical(`372120-s${FREE_TIER + 1}`)).toBe('372120');
  });

  it('keep a campaign code bare at its own tier, and make it a free level at another', () => {
    const first = CAMPAIGN[0];
    expect(canonical(`${first.code}-s1`)).toBe(String(first.code));
    expect(specFromCode(parse(String(first.code)))).toBe(first);
    expect(campaignIndexOf(specFromCode(parse(String(first.code))))).toBe(0);
    const other = specFromCode(parse(`${first.code}-s3`));
    expect(other.options).toBe(TIERS[2].options);
    expect(campaignIndexOf(other)).toBe(-1);
    expect(campaignIndexOf(specFromCode(parse(`${first.code}-h2`)))).toBe(-1);
  });

  it('round-trip: the canonical code of a level reads back as the same level', () => {
    for (const text of ['372120', '372120-h2k1t0', '42-c4e0p3r9s5', `${CAMPAIGN[12].code}-s1`]) {
      const spec = specFromCode(parse(text));
      const again = specFromCode(parse(levelCodeOf(spec)));
      expect(again.options).toBe(spec.options);
      expect(again.dials ?? {}).toEqual(spec.dials ?? {});
      expect(levelCodeOf(again)).toBe(levelCodeOf(spec));
    }
  });

  it('a spec at a tier keeps that tier in its code', () => {
    expect(levelCodeOf(specAt(372120, 4))).toBe('372120-s5');
    expect(levelCodeOf(CAMPAIGN[25])).toBe(String(CAMPAIGN[25].code));
    expect(tierOf(25) + 1).toBeGreaterThan(1);
  });

  it('formatLevelCode writes exactly what it is given', () => {
    expect(formatLevelCode({ seed: 7, dials: {} })).toBe('7');
    expect(formatLevelCode({ seed: 7, dials: canonicalDials(7, { t: 0, c: 2 }, FREE_TIER) })).toBe('7-t0');
  });
});

describe('dials', () => {
  const heights = (dials: Dials) => Array.from(terrainFor(372120, dials).heights);
  const maxNeighbourStep = (dials: Dials) => {
    const t = terrainFor(372120, dials);
    let most = 0;
    for (let i = 0; i < t.grid.count; i++) {
      for (let d = 0; d < 6; d++) {
        const j = t.grid.neighbor(i, d);
        if (j >= 0) most = Math.max(most, Math.abs(t.heights[i] - t.heights[j]));
      }
    }
    return most;
  };

  it('match the counts they choose from', () => {
    expect(PALETTES.length).toBe(PALETTE_COUNT);
    expect(TIERS.length).toBe(TIER_COUNT);
    expect(DIALS.map((d) => d.key).join('')).toBe('cehklprst');
  });

  it('every land-shaping dial changes the land', () => {
    for (const dials of [{ h: 0 }, { h: 9 }, { r: 0 }, { r: 9 }, { t: 0 }, { t: 4 }, { c: 1 }, { c: 4 }, { e: 0 }, { e: 4 }]) {
      expect(heights(dials), JSON.stringify(dials)).not.toEqual(heights({}));
    }
  });

  it('cliffs cap the step between neighbours', () => {
    expect(maxNeighbourStep({ c: 1 })).toBeLessThanOrEqual(1);
    expect(maxNeighbourStep({ c: 4 })).toBeGreaterThan(2);
  });

  it('the island edge raises a rim or lowers the shores', () => {
    const rimHeight = (dials: Dials) => {
      const t = terrainFor(372120, dials);
      const rim = t.grid.cells.flatMap((c, i) => (hexDistance(c, { q: 0, r: 0 }) === t.grid.radius ? [t.heights[i]] : []));
      return rim.reduce((a, b) => a + b, 0) / rim.length;
    };
    expect(rimHeight({ e: 0 })).toBeGreaterThan(rimHeight({}));
    expect(rimHeight({ e: 4 })).toBeLessThan(rimHeight({}));
  });

  it('a lower Keeper height never puts the Keeper higher', () => {
    for (const seed of [11, 42, 372120]) {
      let last = Infinity;
      for (let k = 4; k >= 0; k--) {
        const w = buildWorld({ code: seed, options: TIERS[1].options, dials: { k } });
        const h = w.terrain.heights[w.keeper.cell];
        expect(h).toBeLessThanOrEqual(last);
        last = h;
      }
      const top = buildWorld({ code: seed, options: TIERS[1].options, dials: { k: 4 } });
      const low = buildWorld({ code: seed, options: TIERS[1].options, dials: { k: 0 } });
      expect(low.terrain.heights[low.keeper.cell]).toBeLessThan(top.terrain.heights[top.keeper.cell]);
    }
  });

  it('the palette dial names the palette', () => {
    for (let p = 1; p <= PALETTE_COUNT; p++) expect(paletteFor(372120, p)).toBe(PALETTES[p - 1]);
  });

  it('show the rolled hill size and relief within their ranges', () => {
    const shape = terrainFor(372120).shape!;
    expect(hillDial(shape.hillFreq)).toBeGreaterThanOrEqual(1);
    expect(hillDial(shape.hillFreq)).toBeLessThanOrEqual(7);
    expect(reliefDial(shape.relief)).toBeGreaterThanOrEqual(1);
    expect(reliefDial(shape.relief)).toBeLessThanOrEqual(6);
  });
});
