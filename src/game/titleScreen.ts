import type * as THREE from 'three';
import { type TitleLand, titleLand } from '../core/title';
import { beamSpin, rumble } from '../core/titleIntro';
import { sweepLamp } from '../core/sim';
import { type World, createWorld, keeperLamp } from '../core/world';
import { access, wobble } from '../render/access';
import type { KeeperView } from '../render/keeperView';
import { PALETTES } from '../render/palettes';
import type { GameScene } from '../render/scene';
import { buildTerrainGeometry } from '../render/terrainMesh';
import { TitleIntroView } from '../render/titleIntro';

/** Level code the title screen's music is composed from. */
export const TITLE_MUSIC = 1;
export const TITLE_PALETTE = PALETTES.find((p) => p.name === 'violet') ?? PALETTES[0];
/** Letter tops: the gold of the menu's title. */
export const TITLE_LETTER = 0xffd36a;
/** The title's beam turns faster than in play, so it crosses the word often. */
const TITLE_BEAM_SPEED = (2 * Math.PI) / 12;
/** The title's Keeper is drawn larger, so it holds its own against the word. */
const TITLE_KEEPER_SCALE = 2.2;

/** The title's land, and its world: the word VANTAGE, bare (no moss, no body for the Wisp). */
export function titleWorld(): { land: TitleLand; world: World; letters: Set<number> } {
  const land = titleLand();
  const world = createWorld(land.terrain, 1, { relays: 0, keeperCell: land.keeperCell });
  world.stacks.forEach((s) => (s.length = 0));
  // The lamp first faces away from us, so its light doesn't flood the view as the word rises.
  keeperLamp(world).yaw = -Math.PI / 2;
  return { land, world, letters: new Set(land.letters) };
}

/**
 * The title screen: the word in the land, rising in its opening, the Keeper's beam sweeping
 * it, the camera drifting in front, and the menu over it.
 */
export class TitleScreen {
  /** The opening (the land rising, the Keeper forming), and seconds into it. */
  private intro: TitleIntroView | null = null;
  private t = 0;
  /** Dev: holds the opening still, for checking frames. */
  private frozen = false;
  /** Camera framing (tunable from the dev console: __vantage.titleCam). */
  readonly cam = { dist: 86, height: 68, lookY: 0, lookZ: 20, sway: 0.12 };

  constructor(
    private readonly view: GameScene,
    private readonly keeperView: KeeperView,
  ) {}

  /** Puts the scene in title mode, or back to play (dropping any opening). */
  set(on: boolean): void {
    this.view.haze = !on;
    this.view.heat = 0;
    document.body.classList.toggle('title', on);
    this.keeperView.group.scale.setScalar(on ? TITLE_KEEPER_SCALE : 1);
    this.intro?.dispose();
    this.intro = null;
    this.keeperView.group.visible = true;
    this.keeperView.beamFade = 1;
    document.body.classList.remove('intro');
  }

  /** Sets up the opening over the title's land, on screen as `terrain` (with reduced motion the word is simply there). Then draw(). */
  open(land: TitleLand, terrain: THREE.BufferGeometry): void {
    const bare = buildTerrainGeometry({ ...land.terrain, heights: land.ground }, TITLE_PALETTE);
    this.intro = new TitleIntroView(land, terrain, bare, this.keeperView, TITLE_KEEPER_SCALE, this.view.scene);
    bare.dispose();
    this.t = access.reducedMotion ? this.intro.plan.lettersEnd : 0;
    document.body.classList.toggle('intro', this.t < this.menuAt());
  }

  /** Draws the opening as it stands (its first frame, once the scene is ready). */
  draw(): void {
    this.intro?.update(this.t);
  }

  /** The menu fades in as the last letters settle. */
  private menuAt(): number {
    return this.intro ? this.intro.plan.lettersEnd - 0.8 : 0;
  }

  /** A key or click during the opening jumps to the word standing; true if there was one to skip. */
  skip(): boolean {
    if (!this.intro || this.t >= this.intro.plan.lettersEnd) return false;
    this.t = this.intro.plan.lettersEnd;
    document.body.classList.remove('intro');
    return true;
  }

  /** One frame: the opening, the camera, the beam. `time`: seconds since the page loaded. */
  update(dt: number, time: number, world: World): void {
    const intro = this.intro;
    if (intro) {
      if (!this.frozen) this.t += dt;
      intro.update(this.t);
      if (this.t >= this.menuAt()) document.body.classList.remove('intro');
    }
    this.updateCamera(time);
    const spin = intro ? beamSpin(intro.plan, this.t) : 1;
    sweepLamp(world, keeperLamp(world), dt, TITLE_BEAM_SPEED * spin);
  }

  /**
   * In front of the word, drifting slowly from side to side. During the opening it starts a
   * little closer and lower, eases back as the word rises, and shakes with the ground.
   */
  private updateCamera(time: number): void {
    const { dist, height, lookY, lookZ, sway } = this.cam;
    const settle = this.intro ? 1 - (1 - Math.min(1, this.t / this.intro.plan.lettersEnd)) ** 3 : 1;
    const d = dist * (0.84 + 0.16 * settle);
    const a = wobble(sway * Math.sin(time * 0.07));
    const shake = wobble(0.35 * rumble(this.t));
    this.view.camera.position.set(
      d * Math.sin(a) + shake * Math.sin(time * 37),
      height * (0.82 + 0.18 * settle) + wobble(1.5 * Math.sin(time * 0.05)) + shake * Math.sin(time * 29 + 1),
      d * Math.cos(a),
    );
    this.view.camera.lookAt(0, lookY, lookZ);
  }

  /** Dev: sets or reads the opening's time, optionally holding it still. */
  devIntro(t?: number, freeze = false): { t: number; end: number | undefined } {
    if (t !== undefined) this.t = t;
    this.frozen = freeze;
    return { t: this.t, end: this.intro?.plan.lettersEnd };
  }
}
