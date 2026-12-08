import * as THREE from 'three';
import { HEX_SIZE, TOP_INSET } from '../core/constants';
import { lampPoint, lampVisibleTiles, tileLit } from '../core/keeper';
import { cellTop } from '../core/surface';
import { type Lamp, type World, lampOn, lampParams } from '../core/world';
import { wobble } from './access';
import { beamGeometry } from './keeperView';

/** Relay beams are teal, so they never read as the Keeper's gold. Additive, linear light. */
const BEAM_NEAR = new THREE.Color(0.03, 0.15, 0.17);
const LIT_COLOR = new THREE.Color(0.08, 0.38, 0.42);
const DARK = new THREE.Color(0, 0, 0);
const FULL_HALF_ANGLE = (15 * Math.PI) / 180;

const additive = () =>
  new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });

/** The Relays' own lamps (later tiers): their beams and the tiles they light. */
export class RelayLampView {
  readonly group = new THREE.Group();
  private beams: { lamp: Lamp; mesh: THREE.Mesh }[] = [];
  private tiles: THREE.InstancedMesh | null = null;
  /** Each lamp's visibility of every tile top (recomputed when objects change). */
  private sight: Uint8Array[] = [];
  private readonly lit = new THREE.Color();

  /** Call when the level loads. */
  build(world: World): void {
    for (const { mesh } of this.beams) mesh.geometry.dispose();
    this.tiles?.dispose();
    this.group.clear();
    this.beams = [];
    this.tiles = null;
    this.sight = [];
    const lamps = world.lamps.filter((l) => l.source.kind === 'relay');
    if (lamps.length === 0) return;

    for (const lamp of lamps) {
      const mesh = new THREE.Mesh(beamGeometry(lamp.range ?? 10, BEAM_NEAR), additive());
      const p = lampPoint(world, lamp);
      mesh.position.set(p.x, p.y, p.z);
      this.group.add(mesh);
      this.beams.push({ lamp, mesh });
    }

    const disc = new THREE.CircleGeometry(HEX_SIZE * TOP_INSET * 0.98, 6);
    disc.rotateZ(Math.PI / 6);
    disc.rotateX(-Math.PI / 2);
    const count = world.terrain.grid.count;
    this.tiles = new THREE.InstancedMesh(
      disc,
      new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      count,
    );
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const p = cellTop(world.terrain, i);
      // A touch above the Keeper's lit discs, so where both beams fall both show.
      this.tiles.setMatrixAt(i, m.makeTranslation(p.x, p.y + 0.02, p.z));
      this.tiles.setColorAt(i, DARK);
    }
    this.tiles.frustumCulled = false;
    this.group.add(this.tiles);
    this.setVisibility(world);
  }

  /** Call when objects change (shadows move). */
  setVisibility(world: World): void {
    this.sight = this.beams.map(({ lamp }) => lampVisibleTiles(world, lamp));
  }

  /** Call every frame. */
  update(world: World, time: number): void {
    if (!this.tiles) return;
    for (const { lamp, mesh } of this.beams) {
      mesh.visible = lampOn(world, lamp);
      // Three.js rotation.y turns +X toward −Z, while our yaw turns +X toward +Z.
      mesh.rotation.y = -lamp.yaw;
      mesh.scale.z = Math.tan(lampParams(world, lamp).halfAngle) / Math.tan(FULL_HALF_ANGLE);
      (mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 + wobble(0.15 * Math.sin(time * 2.3 + lamp.cell));
    }
    this.lit.copy(LIT_COLOR);
    const count = world.terrain.grid.count;
    for (let i = 0; i < count; i++) {
      const on = this.beams.some(({ lamp }, k) => tileLit(world, lamp, i, this.sight[k]?.[i] === 1));
      this.tiles.setColorAt(i, on ? this.lit : DARK);
    }
    this.tiles.instanceColor!.needsUpdate = true;
  }
}
