import { describe, expect, it } from 'vitest';
import { SHARD_HEIGHT } from '../src/core/constants';
import { MOSS_VARIANTS, SHAPES_PER_VARIANT, mossLookFor, mossShape } from '../src/render/crystalMoss';

describe('crystal moss', () => {
  it('stays under a Shard, so moss never looks like it blocks sight', () => {
    for (const v of MOSS_VARIANTS)
      for (let s = 0; s < SHAPES_PER_VARIANT; s++) {
        const shape = mossShape(v, s);
        expect(shape.height, `${v}:${s}`).toBeLessThan(SHARD_HEIGHT);
        expect(shape.shell.attributes.position.count).toBeGreaterThan(0);
        expect(shape.core.attributes.position.count).toBeGreaterThan(0);
      }
  });

  it('builds each shape once and shares it', () => {
    expect(mossShape('fir', 2)).toBe(mossShape('fir', 2));
  });

  it('gives each moss a stable look, and uses every variant across a map', () => {
    expect(mossLookFor(42)).toEqual(mossLookFor(42));
    const seen = new Set<string>();
    for (let id = 0; id < 200; id++) {
      const look = mossLookFor(id);
      expect(look.shape).toBeGreaterThanOrEqual(0);
      expect(look.shape).toBeLessThan(SHAPES_PER_VARIANT);
      seen.add(look.variant);
    }
    expect([...seen].sort()).toEqual([...MOSS_VARIANTS].sort());
  });
});
