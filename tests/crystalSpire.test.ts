import { describe, expect, it } from 'vitest';
import { SPIRE_MAX_LEVEL, SPIRE_STEP } from '../src/core/constants';
import { MAX_SLABS, SLAB, slabsFor, spireShape } from '../src/render/crystalSpire';

describe('crystal Spires', () => {
  it('end exactly on a slab at every grown level', () => {
    for (let level = 1; level <= SPIRE_MAX_LEVEL; level++) {
      const shape = spireShape(slabsFor(level * SPIRE_STEP));
      expect(shape.height).toBeCloseTo(level * SPIRE_STEP, 6);
      expect(shape.shell.boundingBox!.max.y).toBeLessThanOrEqual(level * SPIRE_STEP + 1e-6);
      expect(shape.shell.boundingBox!.max.y).toBeGreaterThan(level * SPIRE_STEP - SLAB);
    }
  });

  it('stay within the width of the old column', () => {
    const shape = spireShape(MAX_SLABS);
    const { min, max } = shape.shell.boundingBox!;
    expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThanOrEqual(0.36);
  });

  it('grow a slab at a time, and share one shape per slab count', () => {
    expect(slabsFor(0)).toBe(1);
    expect(slabsFor(SLAB * 2.5)).toBe(3);
    expect(slabsFor(99)).toBe(MAX_SLABS);
    expect(spireShape(5)).toBe(spireShape(5));
    expect(spireShape(5)).not.toBe(spireShape(6));
  });
});
