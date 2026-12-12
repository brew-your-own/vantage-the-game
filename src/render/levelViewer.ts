import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { keeperSightTiles, lampVisibleTiles } from '../core/keeper';
import { type LevelSpec, buildWorld } from '../core/levels';
import { type World, lampParams, playerEye } from '../core/world';
import { EntityView, applyMossTint } from './entityMeshes';
import { KeeperView } from './keeperView';
import { RelayLampView } from './lampView';
import { VisibilityOverlay, createWispMarker } from './overlays';
import { paletteFor } from './palettes';
import { RelayArcs } from './relayArcs';
import { RelayView } from './relayView';
import { GameScene } from './scene';
import { buildTerrainGeometry } from './terrainMesh';
import { createTerrainMaterial } from './terrainShading';

/**
 * A level in 3D inside the level maker, to look at without playing it: orbit freely (drag to
 * turn, right-drag to pan, wheel to zoom), with the beams turning and, on request, the
 * Keeper's sight overlaid. The game behind is left untouched: the viewer has its own scene
 * and renderer.
 */
export class LevelViewer {
  private view: GameScene | null = null;
  private orbit: OrbitControls | null = null;
  private world: World | null = null;
  private terrain: THREE.Mesh | null = null;
  private readonly material = createTerrainMaterial();
  private readonly arcs = new RelayArcs();
  private readonly keeper = new KeeperView();
  private readonly relayLamps = new RelayLampView();
  private readonly relays = new RelayView();
  private readonly entities = new EntityView();
  private readonly marker = createWispMarker();
  private readonly sight = new VisibilityOverlay(0xff3020, 0.45);
  private frame = 0;
  private last = 0;

  constructor(private readonly stage: HTMLElement) {}

  show(spec: LevelSpec): void {
    if (!this.view) this.createScene();
    const view = this.view!;
    view.resize();
    const world = buildWorld(spec);
    this.world = world;
    const palette = paletteFor(spec.code, spec.dials?.p);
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
    this.sight.update(world.terrain, keeperSightTiles(world));
    this.overview();
    this.last = performance.now();
    cancelAnimationFrame(this.frame);
    this.loop();
  }

  hide(): void {
    cancelAnimationFrame(this.frame);
  }

  /** Shows or hides the Keeper's sight overlay. */
  setSight(on: boolean): void {
    this.sight.mesh.visible = on;
  }

  private createScene(): void {
    const view = new GameScene(this.stage);
    view.scene.add(this.relays.group, this.entities.group, this.keeper.group, this.relayLamps.group, this.arcs.group, this.marker, this.sight.mesh);
    this.sight.mesh.visible = false;
    this.orbit = new OrbitControls(view.camera, view.renderer.domElement);
    this.orbit.enableDamping = true;
    this.view = view;
    // The stage follows the page's layout, not only the window.
    new ResizeObserver(() => view.resize()).observe(this.stage);
  }

  /** The whole island from above and to one side. */
  private overview(): void {
    const radius = this.world!.terrain.params.radius * 1.6;
    this.orbit!.target.set(0, 2, 0);
    this.view!.camera.position.set(radius * 0.9, radius * 1.1, radius * 1.3);
    this.orbit!.update();
  }

  private loop = (): void => {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const w = this.world!;
    for (const lamp of w.lamps) lamp.yaw += lampParams(w, lamp).speed * dt;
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
