import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { ActionResult, Intent } from '../core/actions';
import { CAMPAIGN, LEVELS_PER_TIER, type LevelSpec } from '../core/levels';
import { type SimEvent, step } from '../core/sim';
import { WAVE } from '../core/titleIntro';
import type { World } from '../core/world';
import type { GameAudio } from '../audio/gameAudio';
import type { KeeperSpeech } from '../audio/keeperSpeech';
import type { Mood } from '../audio/music/mood';
import type { Flow } from '../game/flow';
import type { RunRecorder } from '../game/runRecorder';
import type { Session } from '../game/session';
import type { TitleScreen } from '../game/titleScreen';
import type { LookControls } from '../input/controls';
import type { ActionFx } from '../render/actionFx';
import { BeamVolume, type HorizonMode } from '../render/beamVolume';
import type { KeeperView } from '../render/keeperView';
import type { GameScene } from '../render/scene';
import type { Settings } from '../storage/settings';
import type { Target } from '../ui/hud';
import { gpuTime } from './gpuTime';
import { perf } from './perf';

/** What main.ts lends the dev handle: its parts, and getters for what changes. */
export interface DevGame {
  look: LookControls;
  view: GameScene;
  orbit: OrbitControls;
  audio: GameAudio;
  settings: Settings;
  title: TitleScreen;
  fx: ActionFx;
  keeperView: KeeperView;
  recorder: RunRecorder;
  world(): World;
  target(): Target | null;
  flow(): Flow;
  session(): Session | null;
  visible(): Uint8Array;
  mood(): Mood;
  entityCount(): number;
  act(intent: Intent): ActionResult;
  loadLevel(code: number, asTutorial?: boolean, played?: LevelSpec): void;
  showTitle(): void;
  showWin(): void;
  startTierFlyover(tier: number, code: number): void;
  refresh(sight?: boolean): void;
  energyIn(from: { x: number; y: number; z: number }, energy: number, color: number): void;
  flashScreen(): void;
  say: KeeperSpeech['say'];
  /** One frame, `dt` seconds on; and the live loop that calls it. */
  frame(dt: number): void;
  loop(): void;
  /** The simulation's step length (seconds). */
  simDt: number;
}

/**
 * The live loop paused, a campaign level loaded with the bench's fixed view and energy to
 * spare, and `seconds` of it played idle at 60 fps: the same scene every time.
 */
function benchScene(g: DevGame, level: number, seconds: number, energy = 400): World {
  g.view.renderer.setAnimationLoop(null);
  g.loadLevel(CAMPAIGN[level - 1].code);
  const world = g.world();
  world.player.energy = energy;
  g.look.yaw = 0;
  g.look.pitch = -0.3;
  for (let f = 0; f < seconds * 60; f++) g.frame(1 / 60);
  return world;
}

/**
 * Dev: plays `seconds` of a campaign level idle, frame by frame at a fixed 60 fps (the live
 * loop paused), with energy to spare, and reports where the time went. Deterministic apart
 * from the timings, so runs can be compared before and after a change.
 */
function bench(g: DevGame, { level = 46, seconds = 30, energy = 400 } = {}) {
  const world = benchScene(g, level, 0, energy);
  perf.reset();
  perf.enabled = true;
  for (let f = 0; f < seconds * 60; f++) g.frame(1 / 60);
  perf.count('entity objects at end', g.entityCount());
  perf.enabled = false;
  const report = perf.report();
  g.view.renderer.setAnimationLoop(g.loop);
  return { level, seconds, status: world.status, moths: world.moths.length, ...report };
}

/** `window.__vantage`: a handle for automated checks in the browser console (dev builds only). */
export function installDevHandle(g: DevGame): void {
  (window as unknown as Record<string, unknown>).__vantage = {
    look: g.look,
    view: g.view,
    orbit: g.orbit,
    world: g.world,
    target: g.target,
    screen: () => g.flow().screen,
    flow: g.flow,
    session: g.session,
    act: g.act,
    loadLevel: g.loadLevel,
    spec: () => g.session()?.spec,
    run: () => g.recorder.current,
    sfx: g.audio.sfx,
    music: g.audio.music,
    voice: g.audio.voice,
    taunt: (trigger: Parameters<KeeperSpeech['say']>[0]) => g.say(trigger, g.world().time),
    tutorial: () => ({ active: !!g.session()?.tutorial, step: g.session()?.tutorialStep ?? 0 }),
    titleCam: g.title.cam,
    titleWave: WAVE,
    titleIntro: (t?: number, freeze = false) => g.title.devIntro(t, freeze),
    showTitle: g.showTitle,
    showWin: g.showWin,
    flyover: (t: number) => g.startTierFlyover(t, CAMPAIGN[t * LEVELS_PER_TIER].code),
    mood: g.mood,
    settings: g.settings,
    refresh: g.refresh,
    /** Runs the simulation `seconds` on (no events reach the game: use the live loop for that). */
    step: (seconds: number) => {
      const events: SimEvent[] = [];
      for (let t = 0; t < seconds; t += g.simDt) events.push(...step(g.world(), g.simDt));
      g.refresh(false);
      return events;
    },
    visibleCount: () => g.visible().reduce((a, v) => a + v, 0),
    visible: g.visible,
    fx: g.fx,
    energyIn: g.energyIn,
    flashScreen: g.flashScreen,
    keeperView: g.keeperView,
    perf,
    bench: (options?: { level?: number; seconds?: number; energy?: number }) => bench(g, options),
    /** Shadows in the beams: 'cached' (the game) or 'exact' (sampled every frame, as before). */
    beamShadows: (mode?: HorizonMode) => {
      if (mode) BeamVolume.mode = mode;
      return BeamVolume.mode;
    },
    /** Stops (or restarts) the live loop, to draw chosen frames with `drawFrame`. */
    liveLoop: (on: boolean) => g.view.renderer.setAnimationLoop(on ? g.loop : null),
    /** Draws one frame, `dt` seconds on (0: the scene as it stands, time stopped). */
    drawFrame: (dt = 0) => g.frame(dt),
    /**
     * GPU time of a still frame of the bench's scene (a campaign level, 2 s in, the same view
     * each time), drawn `frames` times at the screen's rate, from WebGL timer queries.
     */
    gpuTime: async ({ level = 46, frames = 120 } = {}) => {
      benchScene(g, level, 2);
      const timing = await gpuTime(g.view.renderer, () => g.frame(0), frames);
      g.view.renderer.setAnimationLoop(g.loop);
      return timing;
    },
    /** The bench's scene (a campaign level, `seconds` in, a fixed view), drawn and held still. */
    benchScene: (level = 46, seconds = 2) => benchScene(g, level, seconds),
  };
}
