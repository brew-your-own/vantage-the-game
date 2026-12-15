import * as THREE from 'three';
import { lampPoint, lampVisibleTiles, tileLit } from '../core/keeper';
import { type Lamp, type World, lampOn, lampParams } from '../core/world';
import { access, wobble } from './access';
import { BEAM_HALF_ANGLE, BeamVolume } from './beamVolume';
import { DARK, disposeInstanced, litTileMesh } from './litTiles';
import type { WorldView } from './view';
import { perf } from '../dev/perf';

/** Relay beams are teal, so they never read as the Keeper's gold. Additive, linear light. */
const BEAM_NEAR = new THREE.Color(0.045, 0.22, 0.25);
const LIT_COLOR = new THREE.Color(0.08, 0.38, 0.42);

/** The Relays' own lamps (later tiers): their beams and the tiles they light. */
export class RelayLampView implements WorldView {
  readonly name = 'relay lamps';
  readonly group = new THREE.Group();
  private beams: { lamp: Lamp; beam: BeamVolume }[] = [];
  private tiles: THREE.InstancedMesh | null = null;
  /** Each lamp's visibility of every tile top (recomputed when objects change). */
  private sight: Uint8Array[] = [];
  private readonly lit = new THREE.Color();

  build(world: World): void {
    this.dispose();
    const lamps = world.lamps.filter((l) => l.source.kind === 'relay');
    if (lamps.length === 0) return;

    for (const lamp of lamps) {
      const beam = new BeamVolume(lamp.range ?? 10, BEAM_NEAR);
      const p = lampPoint(world, lamp);
      beam.mesh.position.set(p.x, p.y, p.z);
      this.group.add(beam.mesh);
      this.beams.push({ lamp, beam });
    }

    // A touch above the Keeper's lit discs, so where both beams fall both show.
    this.tiles = litTileMesh(world.terrain, 0.02);
    this.group.add(this.tiles);
    this.refresh(world, true);
  }

  /** Shadows move when what can be seen changes. */
  refresh(world: World, sight: boolean): void {
    if (sight) this.sight = this.beams.map(({ lamp }) => lampVisibleTiles(world, lamp));
  }

  dispose(): void {
    for (const { beam } of this.beams) beam.dispose();
    if (this.tiles) disposeInstanced(this.tiles);
    this.group.clear();
    this.beams = [];
    this.tiles = null;
    this.sight = [];
  }

  /** Call every frame. */
  update(world: World, time: number): void {
    if (!this.tiles) return;
    for (const { lamp, beam } of this.beams) {
      const mesh = beam.mesh;
      mesh.visible = lampOn(world, lamp);
      // Three.js rotation.y turns +X toward −Z, while our yaw turns +X toward +Z.
      mesh.rotation.y = -lamp.yaw;
      mesh.scale.z = Math.tan(lampParams(world, lamp).halfAngle) / Math.tan(BEAM_HALF_ANGLE);
      beam.opacity = 0.85 + wobble(0.15 * Math.sin(time * 2.3 + lamp.cell));
      perf.time('relay lamps: beam volumes', () => beam.update(world.terrain, access.reducedMotion ? 0 : time + lamp.cell));
    }
    perf.time('relay lamps: lit tiles', () => this.updateTiles(world));
  }

  private updateTiles(world: World): void {
    if (!this.tiles) return;
    this.lit.copy(LIT_COLOR);
    const count = world.terrain.grid.count;
    for (let i = 0; i < count; i++) {
      const on = this.beams.some(({ lamp }, k) => tileLit(world, lamp, i, this.sight[k]?.[i] === 1));
      this.tiles.setColorAt(i, on ? this.lit : DARK);
    }
    this.tiles.instanceColor!.needsUpdate = true;
  }
}
