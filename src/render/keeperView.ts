import * as THREE from 'three';
import { HEX_SIZE, KEEPER_HEIGHT, PLINTH_HEIGHT, TOP_INSET } from '../core/constants';
import { tileLit } from '../core/keeper';
import { cellTop } from '../core/surface';
import { type World, beamParams, keeperDark, keeperLamp } from '../core/world';
import { access, wobble } from './access';
import { BEAM_HALF_ANGLE, BeamVolume } from './beamVolume';
import { MOSAIC_GOLD, MOSAIC_HOOD, MOSAIC_TONES, mosaicPrism, trim } from './mosaic';

const BEAM_LENGTH = 34;
// Additive, in linear light (the scene is blended before its final sRGB encode).
const LIT_COLOR = new THREE.Color(0.62, 0.47, 0.12);
const DARK = new THREE.Color(0, 0, 0);
/** The lamp's own glow at full strength. */
const LAMP_COLOR = new THREE.Color(0xfff1b0);
/** Seconds the lamp gutters before the tower shatters, when the last Relay is drained. */
const GUTTER_TIME = 1.3;
/** Seconds the tower's pieces take to fall away. */
const DEBRIS_TIME = 2.6;
/** The beam's additive colour at the lamp, in linear light. */
const BEAM_NEAR = new THREE.Color(0.3, 0.24, 0.1);

/** The Keeper's tower, its rotating lamp, the visible beam and the lit-tile overlay. */
export class KeeperView {
  readonly group = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly beam: BeamVolume;
  /** Everything of the burning Keeper; hidden once it goes dark, leaving the plinth. */
  private readonly tower = new THREE.Group();
  private readonly plinth: THREE.Mesh;
  private tiles: THREE.InstancedMesh | null = null;
  private lampVisible: Uint8Array = new Uint8Array(0);
  /** Scales the beam and its lit tiles (the title fades them in); 1 in play. */
  beamFade = 1;
  private readonly tileMatrix = new THREE.Matrix4();
  private readonly glow = new THREE.MeshBasicMaterial({ color: LAMP_COLOR });
  /** Extra brightness from a Relay's energy arriving; decays. */
  private flareLevel = 0;
  /** Seconds since the Keeper went dark in front of us; null while it burns or was dark at load. */
  private dying: number | null = null;
  private wasDark = false;
  private shattered = false;
  private lastTime = 0;
  private debris: { mesh: THREE.Mesh; v: THREE.Vector3; spin: THREE.Vector3 }[] = [];
  private readonly debrisGroup = new THREE.Group();
  private readonly litColor = new THREE.Color();

  constructor() {
    // Stained glass: every facet of the tower an indigo, violet or teal pane, with gold trim.
    const towerHeight = KEEPER_HEIGHT - 0.45;
    const tower = mosaicPrism(0.32, 0.6, towerHeight, 6, 7, 1);
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.42, 0.12, 6), trim(MOSAIC_GOLD));
    gallery.position.y = towerHeight;

    const glow = this.glow;
    const lamp = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), glow);
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.3, 6), trim(MOSAIC_HOOD));
    hood.position.y = 0.3;
    // A lens pointing along the beam (+X before rotation).
    const lens = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.26), glow);
    lens.position.x = 0.22;
    this.head.add(lamp, hood, lens);
    this.head.position.y = KEEPER_HEIGHT;

    this.beam = new BeamVolume(BEAM_LENGTH, BEAM_NEAR);
    this.beam.mesh.position.y = KEEPER_HEIGHT;
    this.tower.add(tower, gallery, this.head, this.beam.mesh);
    this.plinth = mosaicPrism(0.62, 0.7, PLINTH_HEIGHT, 6, 1, 1);
    this.plinth.visible = false;
    this.group.add(this.tower, this.plinth, this.debrisGroup);
  }

  /** A Relay's energy reaching the lamp: it flares, then settles a little dimmer. */
  flare(): void {
    this.flareLevel = 1;
  }

  /** Call when the level loads. */
  build(world: World, scene: THREE.Scene): void {
    const top = cellTop(world.terrain, world.keeper.cell);
    this.group.position.set(top.x, top.y, top.z);
    this.clearDebris();
    this.dying = null;
    this.shattered = false;
    this.flareLevel = 0;
    this.wasDark = keeperDark(world);

    if (this.tiles) {
      scene.remove(this.tiles);
      this.tiles.dispose();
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
      this.tiles.setMatrixAt(i, m.makeTranslation(p.x, p.y + 0.015, p.z));
      this.tiles.setColorAt(i, DARK);
    }
    this.tiles.frustumCulled = false;
    scene.add(this.tiles);
  }

  /** Moves a tile's lit disc to height y (the title's tiles rise and fall). */
  setTileHeight(cell: number, y: number): void {
    if (!this.tiles) return;
    this.tiles.getMatrixAt(cell, this.tileMatrix);
    this.tileMatrix.elements[13] = y + 0.015;
    this.tiles.setMatrixAt(cell, this.tileMatrix);
    this.tiles.instanceMatrix.needsUpdate = true;
  }

  /** Call when objects change (shadows move). */
  setLampVisibility(visible: Uint8Array): void {
    this.lampVisible = visible;
  }

  /** Call every frame. */
  update(world: World, time: number): void {
    // Three.js rotation.y turns +X toward −Z, while our yaw turns +X toward +Z.
    const dt = Math.min(0.1, Math.max(0, time - this.lastTime));
    this.lastTime = time;
    const isDark = keeperDark(world);
    if (isDark && !this.wasDark) this.dying = 0;
    this.wasDark = isDark;
    if (this.dying !== null) this.dying += dt;
    // Going dark: the lamp gutters for a moment, then the tower shatters.
    const guttering = this.dying !== null && this.dying < GUTTER_TIME;
    if (this.dying !== null && this.dying >= GUTTER_TIME && !this.shattered) {
      this.shattered = true;
      this.shatter();
    }
    this.updateDebris(dt);
    const dark = isDark && !guttering;
    this.tower.visible = !dark;
    this.plinth.visible = dark;
    // The lamp dims with every Relay drained, flares as each one's energy arrives.
    const total = world.relays.length;
    const left = total ? world.relays.filter((r) => !r.drained).length / total : 1;
    this.flareLevel = Math.max(0, this.flareLevel - dt * 1.6);
    let lampLevel = 0.55 + 0.45 * left + 1.5 * this.flareLevel;
    if (guttering) lampLevel = Math.random() < 0.35 + 0.5 * (1 - this.dying! / GUTTER_TIME) ? 0.05 : 0.9 * (1 - this.dying! / GUTTER_TIME);
    this.glow.color.copy(LAMP_COLOR).multiplyScalar(lampLevel);
    this.head.rotation.y = -keeperLamp(world).yaw;
    const beam = this.beam.mesh;
    beam.rotation.y = -keeperLamp(world).yaw;
    beam.scale.set(1, 1, Math.tan(beamParams(world).halfAngle) / Math.tan(BEAM_HALF_ANGLE));
    this.beam.opacity = (0.85 + wobble(0.15 * Math.sin(time * 3))) * this.beamFade * Math.min(1.4, lampLevel);
    beam.visible = this.beamFade > 0 && !dark;
    this.beam.update(world.terrain, access.reducedMotion ? 0 : time);

    if (!this.tiles) return;
    const lit = this.litColor.copy(LIT_COLOR).multiplyScalar(this.beamFade);
    for (let i = 0; i < this.lampVisible.length; i++) {
      this.tiles.setColorAt(i, tileLit(world, keeperLamp(world), i, this.lampVisible[i] === 1) ? lit : DARK);
    }
    this.tiles.instanceColor!.needsUpdate = true;
  }

  /** Breaks the tower into falling pieces of stained glass and gold. */
  private shatter(): void {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    for (let i = 0; i < 46; i++) {
      const y = Math.random() * KEEPER_HEIGHT;
      const a = Math.random() * Math.PI * 2;
      const r = 0.15 + Math.random() * 0.4 * (1 - y / KEEPER_HEIGHT / 2);
      const gold = i % 6 === 0;
      const mat = gold ? trim(MOSAIC_GOLD) : trim(MOSAIC_TONES[i % MOSAIC_TONES.length]);
      const mesh = new THREE.Mesh(geo, mat);
      const size = 0.08 + Math.random() * 0.14;
      mesh.scale.set(size, size * (0.6 + Math.random()), size * 0.5);
      mesh.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
      const out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const v = out.multiplyScalar(0.6 + Math.random() * 1.6).add(new THREE.Vector3(0, 0.5 + Math.random() * 1.5, 0));
      const spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(8);
      this.debrisGroup.add(mesh);
      this.debris.push({ mesh, v, spin });
    }
  }

  private updateDebris(dt: number): void {
    if (this.debris.length === 0) return;
    const age = (this.dying ?? 0) - GUTTER_TIME;
    for (const d of this.debris) {
      d.v.y -= 6 * dt;
      d.mesh.position.addScaledVector(d.v, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      // Pieces landing on the plinth or the land stop there (roughly) and shrink away.
      if (d.mesh.position.y < 0.05) {
        d.mesh.position.y = 0.05;
        d.v.set(d.v.x * 0.3, 0, d.v.z * 0.3);
      }
      d.mesh.scale.multiplyScalar(age > DEBRIS_TIME * 0.6 ? 1 - dt * 2.5 : 1);
    }
    if (age > DEBRIS_TIME) this.clearDebris();
  }

  private clearDebris(): void {
    for (const d of this.debris) (d.mesh.material as THREE.Material).dispose();
    this.debris[0]?.mesh.geometry.dispose();
    this.debrisGroup.clear();
    this.debris = [];
  }
}
