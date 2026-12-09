import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPIRE_MAX_LEVEL, SPIRE_STEP } from '../core/constants';

/**
 * A Spire as a twisted crystal column: thin hexagonal slabs of amber, each turned a little
 * further than the one below, so the column spirals as it grows, with a bright spine inside.
 *
 * Each slab is SLAB tall, eight to a level, so a grown Spire ends exactly on a slab and a
 * growing one adds a slab at a time. The turn depends only on height, so every Spire with
 * the same number of slabs has the same shape: each one is built once and shared.
 */
export const SLAB = SPIRE_STEP / 8;
/** Most slabs a Spire can have (fully grown). */
export const MAX_SLABS = Math.round((SPIRE_MAX_LEVEL * SPIRE_STEP) / SLAB);
/** Turn per unit of height, in radians. */
const TWIST = 0.55;
/** Gap left between slabs, which shows as fine dark lines up the column. */
const GAP = 0.012;
/** Radius at the foot, narrowing by this much per level. */
const RADIUS = 0.33;
const NARROW = 0.035;

export interface SpireShape {
  shell: THREE.BufferGeometry;
  core: THREE.BufferGeometry;
  /** Height of the top of the column. */
  height: number;
}

const cache = new Map<number, SpireShape>();

/** Hexagonal prism, base at the origin. */
function prism(bottom: number, top: number, len: number): THREE.BufferGeometry {
  const P = (x: number, y: number) => new THREE.Vector2(x, y);
  const g = new THREE.LatheGeometry([P(0, 0), P(bottom, 0), P(top, len), P(0, len)], 6);
  g.deleteAttribute('uv');
  return g;
}

/** The column with `slabs` slabs (at least 1, at most MAX_SLABS). */
export function spireShape(slabs: number): SpireShape {
  const n = Math.max(1, Math.min(MAX_SLABS, Math.round(slabs)));
  const cached = cache.get(n);
  if (cached) return cached;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < n; i++) {
    const y = i * SLAB;
    const r = RADIUS - NARROW * (y / SPIRE_STEP);
    const slab = prism(r, r * 0.97, SLAB - GAP);
    slab.rotateY(y * TWIST);
    slab.translate(0, y, 0);
    parts.push(slab);
  }
  const height = n * SLAB;
  const shell = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const core = prism(0.07, 0.05, height * 0.97);
  shell.computeBoundingBox();
  core.computeBoundingBox();
  const shape = { shell, core, height };
  cache.set(n, shape);
  return shape;
}

/** Slabs showing for a Spire `height` tall (a growing one rounds up to the next slab). */
export function slabsFor(height: number): number {
  return Math.max(1, Math.min(MAX_SLABS, Math.ceil(height / SLAB - 1e-6)));
}

/** Shared Spire geometry is never disposed with the scene. */
export function isSpireGeometry(g: THREE.BufferGeometry): boolean {
  for (const s of cache.values()) if (s.shell === g || s.core === g) return true;
  return false;
}
