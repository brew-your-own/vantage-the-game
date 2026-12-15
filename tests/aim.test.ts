import { describe, expect, it } from 'vitest';
import { aimAt, nearestMoss, pickMoth, pitchToward, yawToward } from '../src/game/aim';
import { cellTop } from '../src/core/surface';
import { type Moth, playerEye, spawn, spawnMoth } from '../src/core/world';
import { at, flatWorld } from './helpers/worlds';

/** The view direction for a yaw and pitch, as LookControls computes it. */
const direction = (yaw: number, pitch: number) => {
  const cp = Math.cos(pitch);
  return { x: -Math.sin(yaw) * cp, y: Math.sin(pitch), z: -Math.cos(yaw) * cp };
};
const allVisible = (n: number) => new Uint8Array(n).fill(1);
/** Moths drawn right on their tile's top, for picking. */
const onTile = (world: ReturnType<typeof flatWorld>) => (m: Moth) => cellTop(world.terrain, m.cell);

describe('looking toward a tile', () => {
  it('yaw and pitch point the view at the tile top', () => {
    const w = flatWorld();
    const cell = at(w, 3, -1);
    const eye = playerEye(w);
    const t = cellTop(w.terrain, cell);
    const len = Math.hypot(t.x - eye.x, t.y - eye.y, t.z - eye.z);
    const d = direction(yawToward(w, cell), pitchToward(w, cell));
    expect(d.x).toBeCloseTo((t.x - eye.x) / len, 6);
    expect(d.y).toBeCloseTo((t.y - eye.y) / len, 6);
    expect(d.z).toBeCloseTo((t.z - eye.z) / len, 6);
  });

  it('aiming that way targets the tile', () => {
    const w = flatWorld();
    const cell = at(w, 2, 0);
    const vis = allVisible(w.terrain.grid.count);
    const target = aimAt(w, vis, playerEye(w), direction(yawToward(w, cell), pitchToward(w, cell)), onTile(w));
    expect(target).toEqual({ cell, canAct: true });
    vis[cell] = 0;
    expect(aimAt(w, vis, playerEye(w), direction(yawToward(w, cell), pitchToward(w, cell)), onTile(w))?.canAct).toBe(false);
  });

  it('looking at the sky targets nothing', () => {
    const w = flatWorld();
    expect(aimAt(w, allVisible(w.terrain.grid.count), playerEye(w), direction(0, 1.2), onTile(w))).toBeNull();
  });
});

describe('Moths as targets', () => {
  it('a Moth on the view ray is the target, before the ground behind it', () => {
    const w = flatWorld();
    const mothCell = at(w, 2, 0);
    const behind = at(w, 4, 0);
    const m = spawnMoth(w, mothCell, 1);
    // Drawn floating above its tile, right on the line to the tile behind it.
    const eye = playerEye(w);
    const b = cellTop(w.terrain, behind);
    const mothAt = () => ({ x: eye.x + (b.x - eye.x) / 2, y: eye.y + (b.y - eye.y) / 2, z: eye.z + (b.z - eye.z) / 2 });
    const dir = direction(yawToward(w, behind), pitchToward(w, behind));
    expect(pickMoth(w, eye, dir, Infinity, mothAt)).toBe(m.cell);
    expect(aimAt(w, allVisible(w.terrain.grid.count), eye, dir, mothAt)).toEqual({ cell: mothCell, canAct: true });
    // Farther than what the ray hits first: not picked.
    expect(pickMoth(w, eye, dir, 0.5, mothAt)).toBeNull();
  });

  it('a Moth behind the view or off to the side is not', () => {
    const w = flatWorld();
    const cell = at(w, 2, 0);
    spawnMoth(w, cell, 1);
    const eye = playerEye(w);
    const away = direction(yawToward(w, cell) + Math.PI, 0);
    expect(pickMoth(w, eye, away, Infinity, onTile(w))).toBeNull();
    const aside = direction(yawToward(w, cell) + 0.6, pitchToward(w, cell));
    expect(pickMoth(w, eye, aside, Infinity, onTile(w))).toBeNull();
  });
});

describe('nearestMoss', () => {
  it('picks the nearest visible moss at least 2 tiles away', () => {
    const w = flatWorld();
    const vis = allVisible(w.terrain.grid.count);
    spawn(w, at(w, 1, 0), 'moss'); // too close
    spawn(w, at(w, 3, 0), 'moss');
    spawn(w, at(w, 0, 2), 'moss'); // nearest
    expect(nearestMoss(w, vis)).toBe(at(w, 0, 2));
    vis[at(w, 0, 2)] = 0;
    expect(nearestMoss(w, vis)).toBe(at(w, 3, 0));
  });

  it('skips moss under something, and gives -1 when there is none', () => {
    const w = flatWorld();
    const vis = allVisible(w.terrain.grid.count);
    expect(nearestMoss(w, vis)).toBe(-1);
    spawn(w, at(w, 2, 0), 'moss');
    spawn(w, at(w, 2, 0), 'shard');
    expect(nearestMoss(w, vis)).toBe(-1);
  });
});
