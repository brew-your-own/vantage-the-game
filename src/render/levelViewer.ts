import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { keeperSightTiles } from '../core/keeper';
import { type LevelSpec, buildWorld } from '../core/levels';
import { type World, lampParams, playerEye } from '../core/world';
import { EntityView, applyMossTint } from './entityMeshes';
import { KeeperView } from './keeperView';
import { RelayLampView } from './lampView';
import { VisibilityOverlay, createWispMarker } from './overlays';
import { paletteFor } from './palettes';
import { RelayArcs } from './relayArcs';
import { RelayView } from './relayView';
import { sphereOf } from './bounds';
import { GameScene } from './scene';
import { buildTerrainGeometry } from './terrainMesh';
import { createTerrainMaterial } from './terrainShading';
import { WorldViews } from './view';

/**
 * A level in 3D inside the level maker, to look at without playing it: orbit freely (drag to
 * turn, right-drag to pan, wheel to zoom), with the beams turning and, on request, the
 * Keeper's sight overlaid. The game behind is left untouched: the viewer has its own scene
 * and renderer.
 */
/** The viewer's own scene, and the controls that turn its camera (made when first shown). */
interface Stage {
  view: GameScene;
  orbit: OrbitControls;
}

export class LevelViewer {
  private scene: Stage | null = null;
  private terrain: THREE.Mesh | null = null;
  private readonly material = createTerrainMaterial();
  /** The level's objects, without the Moths and effects (nothing moves but the beams). */
  private readonly views = new WorldViews([new KeeperView(), new EntityView(), new RelayView(), new RelayLampView(), new RelayArcs()]);
  private readonly marker = createWispMarker();
  private readonly sight = new VisibilityOverlay(0xff3020, 0.45);
  private frame = 0;
  private last = 0;

  constructor(private readonly stage: HTMLElement) {}

  show(spec: LevelSpec): void {
    this.scene ??= this.createScene();
    const stage = this.scene;
    const { view } = stage;
    view.resize();
    const world = buildWorld(spec);
    const palette = paletteFor(spec.code, spec.dials?.p);
    view.applyPalette(palette);
    applyMossTint(palette.moss);
    if (this.terrain) {
      view.scene.remove(this.terrain);
      this.terrain.geometry.dispose();
    }
    this.terrain = new THREE.Mesh(buildTerrainGeometry(world.terrain, palette), this.material);
    view.scene.add(this.terrain);
    const bounds = sphereOf(this.terrain.geometry);
    view.setIsland(bounds.center, bounds.radius);
    this.views.build(world);
    view.dressing.setTerrain(world.terrain);
    const eye = playerEye(world);
    this.marker.position.set(eye.x, eye.y, eye.z);
    this.sight.update(world.terrain, keeperSightTiles(world));
    this.overview(world, stage);
    this.last = performance.now();
    cancelAnimationFrame(this.frame);
    this.loop(world, stage);
  }

  hide(): void {
    cancelAnimationFrame(this.frame);
  }

  /** Shows or hides the Keeper's sight overlay. */
  setSight(on: boolean): void {
    this.sight.mesh.visible = on;
  }

  private createScene(): Stage {
    const view = new GameScene(this.stage);
    view.scene.add(...this.views.groups, this.marker, this.sight.mesh);
    this.sight.mesh.visible = false;
    const orbit = new OrbitControls(view.camera, view.renderer.domElement);
    orbit.enableDamping = true;
    // The stage follows the page's layout, not only the window.
    new ResizeObserver(() => view.resize()).observe(this.stage);
    return { view, orbit };
  }

  /** The whole island from above and to one side. */
  private overview(world: World, { view, orbit }: Stage): void {
    const radius = world.terrain.params.radius * 1.6;
    orbit.target.set(0, 2, 0);
    view.camera.position.set(radius * 0.9, radius * 1.1, radius * 1.3);
    orbit.update();
  }

  /** One frame of `world`, the beams turning, then the next one. */
  private loop(world: World, stage: Stage): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    for (const lamp of world.lamps) lamp.yaw += lampParams(world, lamp).speed * dt;
    this.views.update(world, now / 1000, dt);
    stage.orbit.update();
    stage.view.render();
    this.frame = requestAnimationFrame(() => this.loop(world, stage));
  }
}
