import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { occludersOf } from '../core/actions';
import { hiddenTiles, isFairWorld } from '../core/fair';
import { hexDistance } from '../core/hex';
import { keeperSightTiles, lampVisibleTiles, playerInLampSight } from '../core/keeper';
import type { LevelSpec } from '../core/levels';
import { cellTop } from '../core/surface';
import { DEFAULT_TERRAIN, generateTerrain } from '../core/terrain';
import { visibleCells } from '../core/visibility';
import { type World, createWorld, lampParams, playerEye } from '../core/world';
import { EntityView, applyMossTint } from './entityMeshes';
import { KeeperView } from './keeperView';
import { RelayLampView } from './lampView';
import { VisibilityOverlay, createWispMarker } from './overlays';
import { paletteFor } from './palettes';
import { RelayView } from './relayView';
import { GameScene } from './scene';
import { buildTerrainGeometry } from './terrainMesh';
import { createTerrainMaterial } from './terrainShading';
import { RelayArcs } from './relayArcs';

export type Layer = 'sight' | 'view' | 'reach';

/**
 * A level in 3D, to look at in detail without playing it. Orbit freely (drag to turn,
 * right-drag to pan, wheel to zoom) and overlay the Keeper's sight, the view from the Wisp's
 * start or where each Relay can be drained from.
 * Full screen (the dev tool), it has a bar of layers, camera shots and the beam turning.
 * Embedded (the level maker), it is only the stage, inside its element, with the beam turning;
 * its owner sets the layers.
 * The game behind is left untouched: the viewer has its own scene and renderer.
 */
export class LevelViewer {
  private view: GameScene | null = null;
  private orbit: OrbitControls | null = null;
  private world: World | null = null;
  private spec: LevelSpec | null = null;
  private terrain: THREE.Mesh | null = null;
  private readonly material = createTerrainMaterial();
  private readonly arcs = new RelayArcs();
  private readonly keeper = new KeeperView();
  private readonly relayLamps = new RelayLampView();
  private readonly relays = new RelayView();
  private readonly entities = new EntityView();
  private readonly marker = createWispMarker();
  private readonly overlays: Record<Layer, VisibilityOverlay> = {
    sight: new VisibilityOverlay(0xff3020, 0.45),
    view: new VisibilityOverlay(0x8cf0ff, 0.3),
    reach: new VisibilityOverlay(0xffd36a, 0.3),
  };
  private spin = false;
  private frame = 0;
  private last = 0;
  private readonly stage: HTMLElement;
  private readonly bar: HTMLElement;

  private readonly embedded: boolean;

  constructor(
    private readonly el: HTMLElement,
    private readonly play: (spec: LevelSpec) => void,
    opts: { embedded?: boolean } = {},
  ) {
    this.embedded = opts.embedded ?? false;
    this.spin = this.embedded;
    el.innerHTML = '<div class="bar"></div><div class="stage"></div>';
    this.bar = el.querySelector('.bar')!;
    this.stage = el.querySelector('.stage')!;
  }

  get open(): boolean {
    return this.el.style.display === 'flex';
  }

  show(spec: LevelSpec, label: string): void {
    if (!this.embedded) this.el.style.display = 'flex';
    this.spec = spec;
    if (!this.view) this.createScene();
    const view = this.view!;
    view.resize();
    const world = createWorld(generateTerrain({ ...DEFAULT_TERRAIN, seed: spec.code }), spec.code, spec.options);
    this.world = world;
    const palette = paletteFor(spec.code);
    view.applyPalette(palette);
    applyMossTint(palette.moss);
    if (this.terrain) {
      view.scene.remove(this.terrain);
      this.terrain.geometry.dispose();
    }
    this.terrain = new THREE.Mesh(buildTerrainGeometry(world.terrain, palette), this.material);
    view.scene.add(this.terrain);
    const bounds = this.terrain.geometry.boundingSphere!;
    view.setIsland(bounds.center, bounds.radius);
    this.keeper.build(world, view.scene);
    this.keeper.setLampVisibility(lampVisibleTiles(world));
    this.relayLamps.build(world);
    this.relays.rebuild(world);
    this.arcs.build(world);
    view.dressing.setTerrain(world.terrain);
    this.entities.rebuild(world);
    const eye = playerEye(world);
    this.marker.position.set(eye.x, eye.y, eye.z);
    this.marker.visible = true;
    this.overlays.sight.update(world.terrain, keeperSightTiles(world));
    this.overlays.view.update(world.terrain, visibleCells(world.terrain, eye, occludersOf(world), world.player.cell));
    this.overlays.reach.update(world.terrain, this.reachTiles(world));
    if (this.embedded) for (const o of Object.values(this.overlays)) o.mesh.visible = false;
    else this.renderBar(label);
    this.camera('overview');
    this.last = performance.now();
    cancelAnimationFrame(this.frame);
    this.loop();
  }

  hide(): void {
    cancelAnimationFrame(this.frame);
    if (!this.embedded) this.el.style.display = 'none';
  }

  /** Shows or hides an overlay (embedded use; the full-screen bar has its own checkboxes). */
  setLayer(layer: Layer, on: boolean): void {
    this.overlays[layer].mesh.visible = on;
  }

  private createScene(): void {
    const view = new GameScene(this.stage);
    view.scene.add(this.relays.group, this.entities.group, this.keeper.group, this.relayLamps.group, this.arcs.group, this.marker);
    for (const o of Object.values(this.overlays)) view.scene.add(o.mesh);
    this.orbit = new OrbitControls(view.camera, view.renderer.domElement);
    this.orbit.enableDamping = true;
    this.view = view;
    // Embedded, the stage follows its page's layout, not only the window.
    if (this.embedded) new ResizeObserver(() => view.resize()).observe(this.stage);
  }

  /** Tiles from where at least one Relay is within draining reach (height aside). */
  private reachTiles(world: World): Uint8Array {
    const out = new Uint8Array(world.terrain.grid.count);
    const reach = world.relayReach ?? Infinity;
    const cells = world.terrain.grid.cells;
    for (let i = 0; i < out.length; i++) {
      out[i] = world.relays.some((r) => hexDistance(cells[i], cells[r.cell]) <= reach) ? 1 : 0;
    }
    return out;
  }

  private renderBar(label: string): void {
    const w = this.world!;
    const check = (layer: Layer, text: string, on = false) =>
      `<label><input type="checkbox" data-layer="${layer}" ${on ? 'checked' : ''}> ${text}</label>`;
    this.bar.innerHTML =
      `<b>${label}</b><span class="stats">${isFairWorld(w, this.spec!.relays) ? 'fair' : 'unfair'} · hidden ${hiddenTiles(w)} · ` +
      `start ${playerInLampSight(w) ? 'seen' : 'hidden'} · Relays ${w.relays.length}/${this.spec!.relays} · reach ${w.relayReach ?? '∞'}</span>` +
      check('sight', 'Keeper’s sight') +
      check('view', 'view from start') +
      check('reach', 'Relay reach') +
      `<label><input type="checkbox" id="viewer-spin" ${this.spin ? 'checked' : ''}> beam turning</label>` +
      '<span class="cams"><button data-cam="overview">overview</button><button data-cam="top">top</button>' +
      '<button data-cam="start">from start</button><button data-cam="keeper">Keeper</button></span>' +
      '<button id="viewer-play">play</button><button id="viewer-close">close [Esc]</button>';
    for (const o of Object.values(this.overlays)) o.mesh.visible = false;
    this.bar.querySelectorAll<HTMLInputElement>('input[data-layer]').forEach((i) =>
      i.addEventListener('change', () => (this.overlays[i.dataset.layer as Layer].mesh.visible = i.checked)),
    );
    this.bar.querySelector<HTMLInputElement>('#viewer-spin')!.addEventListener('change', (e) => {
      this.spin = (e.target as HTMLInputElement).checked;
    });
    this.bar.querySelectorAll<HTMLButtonElement>('button[data-cam]').forEach((b) =>
      b.addEventListener('click', () => this.camera(b.dataset.cam as CameraShot)),
    );
    this.bar.querySelector('#viewer-play')!.addEventListener('click', () => {
      this.hide();
      this.play(this.spec!);
    });
    this.bar.querySelector('#viewer-close')!.addEventListener('click', () => this.hide());
  }

  private camera(shot: CameraShot): void {
    const w = this.world!;
    const cam = this.view!.camera;
    const orbit = this.orbit!;
    const keeper = cellTop(w.terrain, w.keeper.cell);
    const eye = playerEye(w);
    const radius = w.terrain.params.radius * 1.6;
    // The Wisp's marker would fill the view from its own eye.
    this.marker.visible = shot !== 'start';
    if (shot === 'overview') {
      orbit.target.set(0, 2, 0);
      cam.position.set(radius * 0.9, radius * 1.1, radius * 1.3);
    } else if (shot === 'top') {
      orbit.target.set(0, 0, 0);
      cam.position.set(0, radius * 2.3, 0.01);
    } else if (shot === 'start') {
      // From just behind the Wisp's eye, looking at the Keeper.
      const dx = keeper.x - eye.x;
      const dz = keeper.z - eye.z;
      const d = Math.hypot(dx, dz) || 1;
      orbit.target.set(keeper.x, keeper.y + 2, keeper.z);
      cam.position.set(eye.x - (dx / d) * 0.6, eye.y + 0.4, eye.z - (dz / d) * 0.6);
    } else {
      // From above the Keeper's lamp, looking out over the land.
      orbit.target.set(0, 0, 0);
      cam.position.set(keeper.x, keeper.y + 6, keeper.z);
      orbit.target.set(keeper.x * -0.2, 0, keeper.z * -0.2);
    }
    orbit.update();
  }

  private loop = (): void => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const w = this.world!;
    if (this.spin) for (const lamp of w.lamps) lamp.yaw += lampParams(w, lamp).speed * dt;
    const t = now / 1000;
    this.keeper.update(w, t);
    this.relayLamps.update(w, t);
    this.arcs.update(w, t);
    this.relays.animate(t);
    this.entities.animate(t);
    this.orbit!.update();
    this.view!.render();
    this.frame = requestAnimationFrame(this.loop);
  };
}

type CameraShot = 'overview' | 'top' | 'start' | 'keeper';
