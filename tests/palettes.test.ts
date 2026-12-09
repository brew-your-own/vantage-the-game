import { describe, expect, it } from 'vitest';
import { CAMPAIGN } from '../src/core/levels';
import { PALETTES, paletteFor } from '../src/render/palettes';

describe('level palettes', () => {
  it('are stable per level code and varied across the campaign', () => {
    expect(paletteFor(42)).toBe(paletteFor(42));
    const used = new Set(CAMPAIGN.map((s) => paletteFor(s.code).name));
    expect(used.size).toBeGreaterThanOrEqual(5);
  });

  it('have distinct names and valid colours', () => {
    expect(new Set(PALETTES.map((p) => p.name)).size).toBe(PALETTES.length);
    for (const p of PALETTES) {
      for (const c of [...p.tops, p.flat, p.slope, p.skirt, p.sky, p.stars, p.hemiSky, p.hemiGround, p.sun]) {
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(0xffffff);
      }
    }
  });

  it('each have their own weather', () => {
    const kinds = PALETTES.map((p) => p.weather);
    expect(new Set(kinds).size).toBe(PALETTES.length);
  });

  it('tint the moss on pale land, where its glow would vanish', () => {
    const luma = (c: number) => 0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255);
    for (const p of PALETTES) {
      // Near-white land (tundra, brightest top about 225); tan dune (about 180) keeps the lime glow.
      const pale = p.tops.some((c) => luma(c) > 200);
      expect(p.moss !== undefined).toBe(pale);
    }
  });
});
