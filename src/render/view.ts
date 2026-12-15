import type * as THREE from 'three';
import type { World } from '../core/world';

/**
 * What draws one part of the world: the Keeper, the entities, the Moths, the Relays, their
 * lamps and arcs, the effects. main.ts keeps a list of them and goes through it at each
 * moment of their life, so each one is set up, kept current and freed the same way.
 */
export interface WorldView {
  /** For timings (`perf`). */
  readonly name: string;
  /** Everything it draws, added to the scene once. */
  readonly group: THREE.Object3D;
  /** A new world is on screen (a level, the title, the flyover): drop the old one's objects. */
  build(world: World): void;
  /**
   * The world changed (an action, or a step that changed something). `sight` is true when
   * what can be seen changed too (a Spire grew, a Husk drained away, the Wisp moved).
   */
  refresh?(world: World, sight: boolean): void;
  /** Every frame: `time` is the clock (seconds), `dt` the seconds since the last frame. */
  update(world: World, time: number, dt: number): void;
  /** Frees what it holds on the GPU. */
  dispose(): void;
}

/** Runs `fn`, timed or otherwise watched under `label` (perf.time fits). */
type Around = <T>(label: string, fn: () => T) => T;
const plain: Around = (_label, fn) => fn();

/** The views of one scene, in order: what main.ts and the level maker's preview go through. */
export class WorldViews {
  constructor(
    readonly list: readonly WorldView[],
    private readonly around: Around = plain,
  ) {}

  /** Every view's group, to add to the scene once. */
  get groups(): THREE.Object3D[] {
    return this.list.map((v) => v.group);
  }

  build(world: World): void {
    for (const v of this.list) v.build(world);
  }

  refresh(world: World, sight: boolean): void {
    for (const v of this.list) v.refresh?.(world, sight);
  }

  update(world: World, time: number, dt: number): void {
    for (const v of this.list) this.around(`views: ${v.name}`, () => v.update(world, time, dt));
  }

  dispose(): void {
    for (const v of this.list) v.dispose();
  }
}
