import * as THREE from 'three';
import { HEX_SIZE, TOP_INSET } from '../core/constants';
import { cellTop } from '../core/surface';
import type { Terrain } from '../core/terrain';

/** A tile's disc when no beam lights it (drawn additively, so black shows nothing). */
export const DARK = new THREE.Color(0, 0, 0);

/**
 * A glowing disc on every tile top, `lift` above it, each lit by its own colour (all dark
 * to start): how a beam shows the tiles it lights. One draw for the whole island.
 */
export function litTileMesh(terrain: Terrain, lift: number): THREE.InstancedMesh {
  const disc = new THREE.CircleGeometry(HEX_SIZE * TOP_INSET * 0.98, 6);
  disc.rotateZ(Math.PI / 6);
  disc.rotateX(-Math.PI / 2);
  const count = terrain.grid.count;
  const tiles = new THREE.InstancedMesh(
    disc,
    new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    count,
  );
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const p = cellTop(terrain, i);
    tiles.setMatrixAt(i, m.makeTranslation(p.x, p.y + lift, p.z));
    tiles.setColorAt(i, DARK);
  }
  tiles.frustumCulled = false;
  return tiles;
}

/** After setColorAt: sends the new colours to the GPU. */
export function colorsChanged(tiles: THREE.InstancedMesh): void {
  if (tiles.instanceColor) tiles.instanceColor.needsUpdate = true;
}

/**
 * Frees everything an instanced mesh holds on the GPU. Its own dispose() frees only the
 * per-instance buffers, not its geometry or material (three.js), so a mesh rebuilt each
 * level and disposed that way leaks both.
 */
export function disposeInstanced(mesh: THREE.InstancedMesh): void {
  mesh.dispose();
  mesh.geometry.dispose();
  for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose();
}
