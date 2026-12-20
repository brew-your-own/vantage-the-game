import * as THREE from 'three';
import { access, wobble } from './access';
import { RELAY_HEIGHT } from '../core/constants';
import { cellTop } from '../core/surface';
import type { World } from '../core/world';
import type { WorldView } from './view';
import { MOSAIC_GOLD, mosaicPrism, trim } from './mosaic';

const CAP = trim(MOSAIC_GOLD);
const LIVE = new THREE.MeshBasicMaterial({ color: 0xffd36a });
const DEAD = new THREE.MeshLambertMaterial({ color: 0x3a3a44, flatShading: true });

/** Relays: stained-glass obelisks with a glowing core that dies when drained. */
export class RelayView implements WorldView {
  readonly name = 'relays';
  readonly group = new THREE.Group();
  /** Each Relay's core, by the cell it stands on. */
  private cores: { cell: number; core: THREE.Mesh; drained: boolean }[] = [];
  /** The world the Relays were built for. */
  private world: World | null = null;

  /** Builds every Relay of a new world. */
  build(world: World): void {
    this.dispose();
    this.world = world;
    for (const relay of world.relays) {
      const top = cellTop(world.terrain, relay.cell);
      const g = new THREE.Group();
      g.position.set(top.x, top.y, top.z);
      // Stained glass like the Keeper's, each Relay with its own pattern, under a gold cap.
      const shaft = mosaicPrism(0.16, 0.34, RELAY_HEIGHT * 0.8, 4, 4, 100 + relay.cell);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.16, RELAY_HEIGHT * 0.2, 4), CAP);
      cap.geometry.rotateY(Math.PI / 4);
      cap.position.y = RELAY_HEIGHT * 0.9;
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.2), relay.drained ? DEAD : LIVE);
      core.position.y = RELAY_HEIGHT + 0.25;
      g.add(shaft, cap, core);
      this.group.add(g);
      this.cores.push({ cell: relay.cell, core, drained: relay.drained });
    }
  }

  /**
   * After a change: Relays don't move or appear during a level, so only a drained one's core
   * changes, to the dead material. (Another world, or Relays that moved: built again.)
   */
  refresh(world: World): void {
    const same =
      world === this.world && world.relays.length === this.cores.length && world.relays.every((r, i) => r.cell === this.cores[i].cell);
    if (!same) return this.build(world);
    world.relays.forEach((relay, i) => {
      const c = this.cores[i];
      if (c.drained === relay.drained) return;
      c.drained = relay.drained;
      c.core.material = relay.drained ? DEAD : LIVE;
    });
  }

  update(_world: World, time: number): void {
    for (const { core, drained } of this.cores) {
      core.rotation.y = drained || access.reducedMotion ? 0 : time * 1.5;
      const s = drained ? 0.8 : 1 + wobble(0.15 * Math.sin(time * 4));
      core.scale.setScalar(s);
    }
  }

  /** The shared materials stay; each Relay's geometry goes. */
  dispose(): void {
    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh) o.geometry.dispose();
    });
    this.group.clear();
    this.cores = [];
    this.world = null;
  }
}
