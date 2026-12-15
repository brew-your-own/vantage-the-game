import { occludersOf } from '../core/actions';
import { hexDistance } from '../core/hex';
import { cellTop } from '../core/surface';
import { castRay } from '../core/visibility';
import { type Moth, type World, playerEye } from '../core/world';
import type { Target } from '../ui/hud';

type V3 = { x: number; y: number; z: number };
/** Where a Moth is drawn right now (it glides between tiles and bobs). */
export type MothAt = (moth: Moth) => V3;

/** How close to the view ray a Moth must fly to be the target. */
const MOTH_PICK_RADIUS = 0.45;

/**
 * What the Wisp is looking at, along `dir` from `eye`: the nearest Moth near the ray if it is
 * in front of whatever the ray hits (its tile is the target, even our own), else the tile the
 * ray hits. Null for nothing, a slope or our own tile. `canAct` says if the tile is in sight.
 */
export function aimAt(world: World, visible: Uint8Array, eye: V3, dir: V3, mothAt: MothAt): Target | null {
  const hit = castRay(world.terrain, eye, dir, occludersOf(world), world.player.cell);
  const moth = pickMoth(world, eye, dir, hit?.distance ?? Infinity, mothAt);
  if (moth !== null) return { cell: moth, canAct: moth === world.player.cell || visible[moth] === 1 };
  if (!hit || hit.kind === 'slope' || hit.cell === world.player.cell) return null;
  return { cell: hit.cell, canAct: visible[hit.cell] === 1 };
}

/** Cell of the nearest Moth near the view ray and closer than `maxDistance`, or null. */
export function pickMoth(world: World, eye: V3, dir: V3, maxDistance: number, mothAt: MothAt): number | null {
  let best: number | null = null;
  let bestT = maxDistance;
  for (const m of world.moths) {
    const p = mothAt(m);
    const vx = p.x - eye.x,
      vy = p.y - eye.y,
      vz = p.z - eye.z;
    const t = vx * dir.x + vy * dir.y + vz * dir.z;
    if (t <= 0 || t >= bestT) continue;
    const d2 = vx * vx + vy * vy + vz * vz - t * t;
    if (d2 < MOTH_PICK_RADIUS * MOTH_PICK_RADIUS) {
      best = m.cell;
      bestT = t;
    }
  }
  return best;
}

/**
 * The nearest tile in sight holding only moss, at least 2 tiles away (up close a tile shows
 * mostly its side); -1 if there is none. Where the Wisp turns to when a level starts.
 */
export function nearestMoss(world: World, visible: Uint8Array): number {
  const { grid } = world.terrain;
  const here = grid.cells[world.player.cell];
  let best = -1;
  let bestD = Infinity;
  world.stacks.forEach((stack, i) => {
    if (visible[i] !== 1 || stack.length !== 1 || stack[0].kind !== 'moss') return;
    const d = hexDistance(grid.cells[i], here);
    if (d >= 2 && d < bestD) {
      bestD = d;
      best = i;
    }
  });
  return best;
}

/** The view yaw (LookControls' convention) that faces a tile from the Wisp's eye. */
export function yawToward(world: World, cell: number): number {
  const eye = playerEye(world);
  const c = cellTop(world.terrain, cell);
  return Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
}

/** The view pitch that looks at a tile's top from the Wisp's eye. */
export function pitchToward(world: World, cell: number): number {
  const eye = playerEye(world);
  const t = cellTop(world.terrain, cell);
  return Math.atan2(t.y - eye.y, Math.hypot(t.x - eye.x, t.z - eye.z));
}
