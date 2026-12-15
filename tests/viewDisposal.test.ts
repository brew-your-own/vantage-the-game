import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CAMPAIGN, buildWorld } from '../src/core/levels';
import { KeeperView } from '../src/render/keeperView';
import { RelayLampView } from '../src/render/lampView';
import { disposeInstanced, litTileMesh } from '../src/render/litTiles';

/** Records whether each GPU resource of `mesh` gets freed. */
function watch(mesh: THREE.InstancedMesh) {
  const freed = { buffers: false, geometry: false, material: false };
  mesh.addEventListener('dispose', () => (freed.buffers = true));
  mesh.geometry.addEventListener('dispose', () => (freed.geometry = true));
  (mesh.material as THREE.Material).addEventListener('dispose', () => (freed.material = true));
  return freed;
}

const instanced = (root: THREE.Object3D) => {
  const out: THREE.InstancedMesh[] = [];
  root.traverse((o) => o instanceof THREE.InstancedMesh && out.push(o));
  return out;
};

describe('lit tiles free everything they hold', () => {
  it('disposeInstanced frees the buffers, the geometry and the material', () => {
    const tiles = litTileMesh(buildWorld(CAMPAIGN[0]).terrain, 0);
    const freed = watch(tiles);
    disposeInstanced(tiles);
    expect(freed).toEqual({ buffers: true, geometry: true, material: true });
  });

  it("the Keeper's view frees its old tiles when a level loads", () => {
    const view = new KeeperView();
    const scene = new THREE.Scene();
    view.build(buildWorld(CAMPAIGN[0]), scene);
    const [old] = instanced(scene);
    const freed = watch(old);
    view.build(buildWorld(CAMPAIGN[1]), scene);
    expect(freed).toEqual({ buffers: true, geometry: true, material: true });
    expect(instanced(scene)).toHaveLength(1);
  });

  it("the Relay lamps' view frees its old tiles when a level loads", () => {
    const view = new RelayLampView();
    view.build(buildWorld(CAMPAIGN[45]));
    const [old] = instanced(view.group);
    expect(old).toBeDefined();
    const freed = watch(old);
    view.build(buildWorld(CAMPAIGN[46]));
    expect(freed).toEqual({ buffers: true, geometry: true, material: true });
    expect(instanced(view.group)).toHaveLength(1);
  });
});
