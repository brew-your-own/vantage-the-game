import { HEX_SIZE } from './constants';
import { HexGrid, hexDistance, hexToWorld } from './hex';
import { fbm } from './noise';
import { Rng } from './rng';

export interface TerrainParams {
  seed: number;
  /** Map radius in hexes. */
  radius: number;
  /** Highest terrain level. */
  maxHeight: number;
  /** Largest height difference allowed between neighbouring tiles. */
  maxStep: number;
  /*
   * Optional shaping, set by a level code's dials (levelCode.ts). Absent, the level is built
   * exactly as before the dials existed: the random draws happen in the same order either way,
   * so changing one dial reshapes the same island instead of rolling a new one.
   */
  /** Noise frequency: small for broad massifs, large for many small hills. Default: rolled. */
  hillFreq?: number;
  /** Exponent shaping heights: below 1 gentle land, above 1 deep valleys and sharp peaks. Default: rolled. */
  relief?: number;
  /** Plateau passes that widen flat ledges. Default 2. */
  terraces?: number;
  /** −1 to 1: negative raises a rim of hills at the edge, positive lowers the land to low shores. Default 0. */
  edge?: number;
}

/** Ranges the generator rolls hill frequency and relief from (the dials span wider). */
const ROLLED_HILL_FREQ = [0.05, 0.09] as const;
const ROLLED_RELIEF = [1.0, 1.6] as const;
/** Height added at the island's edge (as a share of the land's height range) at edge = ±1. */
const EDGE_LIFT = 0.6;

export const DEFAULT_TERRAIN: Omit<TerrainParams, 'seed'> = {
  radius: 14,
  maxHeight: 12,
  maxStep: 2,
};

export interface Terrain {
  readonly params: TerrainParams;
  readonly grid: HexGrid;
  /** Integer level per cell, indexed like grid.cells. */
  readonly heights: Uint8Array;
  /** Hill frequency and relief this land was built with, and those its seed rolled; absent on hand-made land. */
  readonly shape?: TerrainShape;
}

/** Hill frequency and relief a generated land was built with, and those its seed rolled. */
export interface TerrainShape {
  hillFreq: number;
  relief: number;
  rolledHillFreq: number;
  rolledRelief: number;
}

/** Land made by generateTerrain: it always knows its shape. */
export type GeneratedTerrain = Terrain & { readonly shape: TerrainShape };

export function generateTerrain(params: TerrainParams): GeneratedTerrain {
  const { radius, maxHeight, maxStep } = params;
  const rng = new Rng(params.seed);
  const grid = new HexGrid(radius);
  const n = grid.count;

  // 1. Fractal noise sampled at hex centres.
  const noiseSeed = Math.floor(rng.next() * 4294967296);
  const rolledFreq = rng.range(ROLLED_HILL_FREQ[0], ROLLED_HILL_FREQ[1]);
  const freq = params.hillFreq ?? rolledFreq;
  const ox = rng.range(-1000, 1000);
  const oz = rng.range(-1000, 1000);
  const raw = new Float64Array(n);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < n; i++) {
    const { q, r } = grid.cells[i];
    const w = hexToWorld(q, r, HEX_SIZE);
    const v = fbm(ox + w.x * freq, oz + w.z * freq, noiseSeed);
    raw[i] = v;
    if (v < min) min = v;
    if (v > max) max = v;
  }

  // 1b. The island's edge: a rim of hills, or land falling away to low shores.
  const edge = params.edge ?? 0;
  if (edge !== 0) {
    const lift = -edge * EDGE_LIFT * (max - min || 1);
    min = Infinity;
    max = -Infinity;
    for (let i = 0; i < n; i++) {
      const d = hexDistance(grid.cells[i], { q: 0, r: 0 }) / radius;
      raw[i] += lift * d * d;
      if (raw[i] < min) min = raw[i];
      if (raw[i] > max) max = raw[i];
    }
  }

  // 2. Normalise, shape (deeper valleys), quantise into terraces.
  const rolledRelief = rng.range(ROLLED_RELIEF[0], ROLLED_RELIEF[1]);
  const exponent = params.relief ?? rolledRelief;
  let heights: Uint8Array = new Uint8Array(n);
  const span = max - min || 1;
  for (let i = 0; i < n; i++) {
    const t = (raw[i] - min) / span;
    heights[i] = Math.round(t ** exponent * maxHeight);
  }

  // 3. Plateau passes: a cell joins a height shared by most of its neighbours,
  //    which grows wider flat terraces.
  for (let pass = 0; pass < (params.terraces ?? 2); pass++) heights = plateauPass(grid, heights);

  // 4. Limit the step between neighbours by lowering the higher side (always terminates).
  clampSteps(grid, heights, maxStep);

  return { params, grid, heights, shape: { hillFreq: freq, relief: exponent, rolledHillFreq: rolledFreq, rolledRelief } };
}

function plateauPass(grid: HexGrid, heights: Uint8Array): Uint8Array {
  const out = heights.slice();
  const counts = new Map<number, number>();
  for (let i = 0; i < grid.count; i++) {
    counts.clear();
    for (let d = 0; d < 6; d++) {
      const j = grid.neighbor(i, d);
      if (j < 0) continue;
      counts.set(heights[j], (counts.get(heights[j]) ?? 0) + 1);
    }
    for (const [h, c] of counts) {
      if (c >= 4 && h !== heights[i]) {
        out[i] = h;
        break;
      }
    }
  }
  return out;
}

function clampSteps(grid: HexGrid, heights: Uint8Array, maxStep: number): void {
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < grid.count; i++) {
      for (let d = 0; d < 6; d++) {
        const j = grid.neighbor(i, d);
        if (j >= 0 && heights[i] > heights[j] + maxStep) {
          heights[i] = heights[j] + maxStep;
          changed = true;
        }
      }
    }
  }
}
