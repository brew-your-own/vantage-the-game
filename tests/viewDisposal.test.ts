import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';

// Some views draw a glow texture on a canvas when their module loads; outside a browser
// they get a canvas that draws nothing (these tests count objects, not pixels).
vi.hoisted(() => {
  const g = { createRadialGradient: () => ({ addColorStop() {} }), fillRect() {}, fillStyle: '' };
  const canvas = () => ({ width: 0, height: 0, getContext: () => g });
  (globalThis as { document?: unknown }).document ??= { createElement: canvas };
});
import { CAMPAIGN, buildWorld } from '../src/core/levels';
import { KeeperView } from '../src/render/keeperView';
import { RelayLampView } from '../src/render/lampView';
import { disposeInstanced, litTileMesh } from '../src/render/litTiles';
import { ActionFx } from '../src/render/actionFx';
import { EntityView } from '../src/render/entityMeshes';
import { MothView } from '../src/render/mothView';
import { RelayArcs } from '../src/render/relayArcs';
import { RelayView } from '../src/render/relayView';
import { WorldViews } from '../src/render/view';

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
    scene.add(view.group);
    view.build(buildWorld(CAMPAIGN[0]));
    const [old] = instanced(scene);
    const freed = watch(old);
    view.build(buildWorld(CAMPAIGN[1]));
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

describe('every world view keeps to the lifecycle', () => {
  /** GPU resources reachable from `root`, so a view's leftovers can be counted. */
  const resources = (root: THREE.Object3D) => {
    const geometries = new Set<THREE.BufferGeometry>();
    root.traverse((o) => {
      if ((o as THREE.Mesh).geometry) geometries.add((o as THREE.Mesh).geometry);
    });
    return geometries;
  };
  const make = () => [
    new KeeperView(),
    new EntityView(),
    new MothView(),
    new RelayView(),
    new RelayLampView(),
    new RelayArcs(),
    new ActionFx(),
  ];

  it('builds, refreshes, updates and frees each view on a later-tier level', () => {
    const world = buildWorld(CAMPAIGN[45]);
    const views = new WorldViews(make());
    views.build(world);
    views.refresh(world, true);
    views.update(world, 1, 1 / 60);
    for (const v of views.list) expect(v.name).toBeTruthy();
    expect(views.groups.every((g) => g instanceof THREE.Object3D)).toBe(true);
    // Something to draw on a level with Relays, entities and Moths.
    expect(views.groups.reduce((n, g) => n + resources(g).size, 0)).toBeGreaterThan(10);
  });

  it('a new level leaves only its own objects', () => {
    const views = new WorldViews(make());
    const level46 = buildWorld(CAMPAIGN[45]);
    views.build(level46);
    views.update(level46, 1, 1 / 60);
    // An effect still in flight when the level changes (only build() clears those).
    (views.list.find((v) => v instanceof ActionFx) as ActionFx).summit({ x: 0, y: 0, z: 0 });
    const once = new WorldViews(make());
    const level1 = buildWorld(CAMPAIGN[0]);
    once.build(level1);
    once.update(level1, 1, 1 / 60);
    views.build(level1);
    views.update(level1, 1, 1 / 60);
    // After level 46, level 1 holds what a fresh set of views holds on level 1, no more.
    const count = (vs: WorldViews) => vs.groups.map((g) => g.children.length);
    expect(count(views)).toEqual(count(once));
  });

  it('a refresh keeps the Relays, and darkens only a drained one’s core', () => {
    const world = buildWorld(CAMPAIGN[45]);
    const view = new RelayView();
    view.build(world);
    const meshes = () => {
      const out: THREE.Mesh[] = [];
      view.group.traverse((o) => o instanceof THREE.Mesh && out.push(o));
      return out;
    };
    const before = meshes();
    const materials = before.map((m) => m.material);
    let freed = 0;
    for (const m of before) m.geometry.addEventListener('dispose', () => freed++);
    world.relays[0].drained = true;
    view.refresh(world);
    view.refresh(world);
    const after = meshes();
    // The same objects, nothing freed or built.
    expect(after).toEqual(before);
    expect(freed).toBe(0);
    // One material changed: the drained Relay's core.
    const changed = after.filter((m, i) => m.material !== materials[i]);
    expect(changed).toHaveLength(1);
    expect(view.group.children[0].children).toContain(changed[0]);
    // Another world: built again, for its own land.
    view.refresh(buildWorld(CAMPAIGN[45]));
    expect(meshes().some((m) => before.includes(m))).toBe(false);
    expect(freed).toBe(before.length);
  });

  it('dispose empties every view', () => {
    const views = new WorldViews(make());
    const world = buildWorld(CAMPAIGN[45]);
    views.build(world);
    views.update(world, 1, 1 / 60);
    views.dispose();
    for (const v of views.list) {
      const left: THREE.Object3D[] = [];
      v.group.traverse((o) => (o instanceof THREE.Mesh || o instanceof THREE.InstancedMesh ? left.push(o) : undefined));
      // The Keeper keeps its tower (built once, for every level); the others empty out.
      if (v.name !== 'keeper') expect(left, v.name).toEqual([]);
    }
  });
});
