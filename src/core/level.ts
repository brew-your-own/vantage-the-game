import { EYE_HEIGHT, KEEPER_HEIGHT } from './constants';
import { hexDistance } from './hex';
import { Rng } from './rng';
import { cellTop } from './surface';
import type { Terrain } from './terrain';
import { segmentClear } from './visibility';

/** Fraction of the map radius within which the Keeper is placed, so its beam sweeps the land. */
const KEEPER_ZONE = 0.6;

/** Highest Keeper height (the level code's k dial): the highest summit, as without the dial. */
export const KEEPER_SUMMIT = 4;

/**
 * The Keeper stands on a hilltop within the inner part of the map (ties broken by seed), so
 * its beam covers land in every direction. `height` (0 to KEEPER_SUMMIT) picks which: the
 * highest summit at KEEPER_SUMMIT, the lowest hilltop at 0, the ones between spread evenly
 * over the hilltops' heights. A hilltop is a tile no neighbour rises above, in the upper half
 * of the inner land (so never a bump in a valley).
 */
export function pickKeeperCell(terrain: Terrain, seed: number, height = KEEPER_SUMMIT): number {
  const { grid, heights } = terrain;
  const zone: number[] = [];
  grid.cells.forEach((c, i) => {
    if (hexDistance(c, { q: 0, r: 0 }) <= grid.radius * KEEPER_ZONE) zone.push(i);
  });
  const rng = new Rng(seed ^ 0x7ee9e7);
  const max = Math.max(...zone.map((i) => heights[i]));
  if (height >= KEEPER_SUMMIT) return rng.pick(zone.filter((i) => heights[i] === max));
  const hilltop = (i: number) => {
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbor(i, d);
      if (j >= 0 && heights[j] > heights[i]) return false;
    }
    return true;
  };
  const sorted = zone.map((i) => heights[i]).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const tops = zone.filter((i) => heights[i] >= median && hilltop(i));
  const levels = [...new Set(tops.map((i) => heights[i]))].sort((a, b) => b - a);
  const level = levels[Math.round(((KEEPER_SUMMIT - height) / KEEPER_SUMMIT) * (levels.length - 1))];
  return rng.pick(tops.filter((i) => heights[i] === level));
}

/** World position of the Keeper's lamp. */
export function lampPosition(terrain: Terrain, keeperCell: number): { x: number; y: number; z: number } {
  const top = cellTop(terrain, keeperCell);
  return { x: top.x, y: top.y + KEEPER_HEIGHT, z: top.z };
}

/** Would the lamp see neither the head nor the feet of a Wisp standing on bare `cell`? */
export function hiddenFromLamp(terrain: Terrain, keeperCell: number, cell: number): boolean {
  return hiddenFrom(terrain, lampPosition(terrain, keeperCell), cell);
}

/** Would a light at `from` see neither the head nor the feet of a Wisp on bare `cell`? */
function hiddenFrom(terrain: Terrain, from: { x: number; y: number; z: number }, cell: number): boolean {
  const t = cellTop(terrain, cell);
  return (
    !segmentClear(terrain, from, { x: t.x, y: t.y + EYE_HEIGHT, z: t.z }) && !segmentClear(terrain, from, { x: t.x, y: t.y + 0.3, z: t.z })
  );
}

/**
 * Which Relays carry a lamp of their own (indices into `relayCells`, at most `count`): never
 * one whose lamp would see the Wisp at its start, and of the rest those whose lamps take the
 * least cover from the Keeper (fewest tiles hidden from the Keeper they see), so the land
 * keeps places to hide. Judged on the bare terrain (objects only ever add shadow).
 */
export function pickLampRelays(
  terrain: Terrain,
  keeperCell: number,
  relayCells: readonly number[],
  startCell: number,
  count: number,
  lamp: { height: number; rangeTiles: number },
): number[] {
  const { grid } = terrain;
  if (count <= 0) return [];
  const keeper = lampPosition(terrain, keeperCell);
  const cover: number[] = [];
  for (let i = 0; i < grid.count; i++) if (i !== keeperCell && hiddenFrom(terrain, keeper, i)) cover.push(i);
  const options: { index: number; taken: number }[] = [];
  relayCells.forEach((cell, index) => {
    const top = cellTop(terrain, cell);
    const from = { x: top.x, y: top.y + lamp.height, z: top.z };
    const inReach = (i: number) => i !== cell && hexDistance(grid.cells[i], grid.cells[cell]) <= lamp.rangeTiles;
    if (inReach(startCell) && !hiddenFrom(terrain, from, startCell)) return;
    const taken = cover.filter((i) => inReach(i) && !hiddenFrom(terrain, from, i)).length;
    options.push({ index, taken });
  });
  options.sort((a, b) => a.taken - b.taken || a.index - b.index);
  return options
    .slice(0, count)
    .map((o) => o.index)
    .sort((a, b) => a - b);
}

/**
 * Picks the player's starting cell, low on the map so the climb is part of the challenge,
 * and hidden from the Keeper when possible: a hidden tile in the lowest quarter, else a
 * hidden tile in the lower half, else any tile in the lowest quarter (createWorld then
 * starts the beam just past the player). Deterministic per seed.
 */
export function pickStartCell(terrain: Terrain, seed: number, keeperCell = -1): number {
  const rng = new Rng(seed ^ 0x51a27);
  const sorted = [...terrain.heights].sort((a, b) => a - b);
  const threshold = sorted[Math.floor(sorted.length / 4)];
  const low: number[] = [];
  terrain.heights.forEach((h, i) => {
    if (h <= threshold && i !== keeperCell) low.push(i);
  });
  if (keeperCell < 0) return rng.pick(low);
  const hiddenLow = low.filter((i) => hiddenFromLamp(terrain, keeperCell, i));
  if (hiddenLow.length > 0) return rng.pick(hiddenLow);
  const median = sorted[Math.floor(sorted.length / 2)];
  const hiddenHalf: number[] = [];
  terrain.heights.forEach((h, i) => {
    if (h <= median && i !== keeperCell && hiddenFromLamp(terrain, keeperCell, i)) hiddenHalf.push(i);
  });
  return rng.pick(hiddenHalf.length > 0 ? hiddenHalf : low);
}

/**
 * The land with each of `cells` raised to stand at least `lift` levels above its highest
 * neighbour: a pinnacle with cliff sides. Neighbours are measured on the land as given, so
 * two pinnacles side by side don't stack. The land passed in is unchanged.
 */
export function raisePinnacles(terrain: Terrain, cells: readonly number[], lift: number): Terrain {
  const { grid } = terrain;
  const heights = terrain.heights.slice();
  for (const cell of cells) {
    let top = terrain.heights[cell] - lift;
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbor(cell, d);
      if (j >= 0) top = Math.max(top, terrain.heights[j]);
    }
    heights[cell] = Math.min(255, top + lift);
  }
  return { ...terrain, heights };
}

/**
 * Places Relays on the upper half of the map, away from the Keeper and the start, spread
 * out by farthest-point selection (so they pull the player across the land).
 */
export function pickRelayCells(terrain: Terrain, seed: number, keeperCell: number, startCell: number, count: number): number[] {
  const { grid, heights } = terrain;
  const rng = new Rng(seed ^ 0x2e1a75);
  const sorted = [...heights].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const k = grid.cells[keeperCell];
  const s = grid.cells[startCell];
  const candidates: number[] = [];
  grid.cells.forEach((c, i) => {
    if (heights[i] >= median && hexDistance(c, k) >= 4 && hexDistance(c, s) >= 4) candidates.push(i);
  });
  const chosen: number[] = [];
  while (chosen.length < count && candidates.length > 0) {
    let pick: number;
    if (chosen.length === 0) {
      pick = rng.pick(candidates);
    } else {
      let best = -1;
      let bestScore = -Infinity;
      for (const c of candidates) {
        const d = Math.min(...chosen.map((x) => hexDistance(grid.cells[x], grid.cells[c])));
        const score = d + rng.next() * 0.5;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      pick = best;
    }
    chosen.push(pick);
    candidates.splice(candidates.indexOf(pick), 1);
  }
  return chosen;
}
