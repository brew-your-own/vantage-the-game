import { describe, expect, it } from 'vitest';
import { raisePinnacles } from '../src/core/level';
import { parseLevelCode } from '../src/core/levelCode';
import { TIERS, buildWorld, levelCodeOf, specAt, specFromCode } from '../src/core/levels';
import { DEFAULT_TERRAIN, generateTerrain } from '../src/core/terrain';
import { eyeAt } from '../src/core/visibility';
import { supportY } from '../src/core/world';

const PEAKS = TIERS.length - 1;
const code = 372120;

/** The highest of a tile's neighbours. */
const highestNeighbour = (heights: Uint8Array, neighbours: number[]) => Math.max(...neighbours.map((j) => heights[j]));
const neighboursOf = (grid: { neighbor(i: number, d: number): number }, cell: number) =>
  [0, 1, 2, 3, 4, 5].map((d) => grid.neighbor(cell, d)).filter((j) => j >= 0);

describe('Relay pinnacles', () => {
  it('raise each tile above its highest neighbour, on a copy of the land', () => {
    const land = generateTerrain({ ...DEFAULT_TERRAIN, seed: code });
    const before = land.heights.slice();
    const cells = [100, 101, 300];
    const raised = raisePinnacles(land, cells, 4);
    expect(land.heights).toEqual(before);
    for (const cell of cells) {
      // Side by side (100, 101), neither stacks on the other: both measure the land as it was.
      expect(raised.heights[cell]).toBe(Math.max(before[cell], highestNeighbour(before, neighboursOf(land.grid, cell)) + 4));
    }
    raised.heights.forEach((h, i) => {
      if (!cells.includes(i)) expect(h).toBe(before[i]);
    });
  });

  it('keep the layout: the Keeper, the start and the Relays stand where they would without them', () => {
    const plain = buildWorld(specAt(code, PEAKS));
    const spec = specFromCode({ seed: code, dials: { l: 4, s: PEAKS + 1 } });
    const w = buildWorld(spec);
    expect(w.keeper.cell).toBe(plain.keeper.cell);
    expect(w.player.cell).toBe(plain.player.cell);
    expect(w.relays.map((r) => r.cell)).toEqual(plain.relays.map((r) => r.cell));
    for (const r of w.relays) {
      const top = highestNeighbour(w.terrain.heights, neighboursOf(w.terrain.grid, r.cell));
      expect(w.terrain.heights[r.cell]).toBeGreaterThanOrEqual(top + 4);
    }
  });

  it('a Wisp on any tile next to a pinnacle is below its Relay: draining it takes a climb', () => {
    const w = buildWorld(specFromCode({ seed: code, dials: { l: 4, s: PEAKS + 1 } }));
    for (const r of w.relays) {
      for (const j of neighboursOf(w.terrain.grid, r.cell)) expect(eyeAt(w.terrain, j).y).toBeLessThan(supportY(w, r.cell));
    }
  });

  it('are the l dial, 0 to 6; l0 is the land as it was', () => {
    const parsed = parseLevelCode(`${code}-l4`);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(levelCodeOf(specFromCode(parsed.code))).toBe(`${code}-l4`);
    const none = parseLevelCode(`${code}-l0`);
    if (none.ok) expect(levelCodeOf(specFromCode(none.code))).toBe(String(code));
    expect(parseLevelCode(`${code}-l7`).ok).toBe(false);
  });
});
