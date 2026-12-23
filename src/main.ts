import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type ActionResult, type Intent, SCATTER_COST, applyIntent, occludersOf } from './core/actions';
import { cellTop } from './core/surface';
import { type BeamReport, beamReport, keeperSightTiles } from './core/keeper';
import {
  CAMPAIGN,
  FREE_TIER,
  LEVELS_PER_TIER,
  type LevelSpec,
  TIERS,
  TUTORIAL,
  buildWorld,
  energyShareOf,
  energyStarFor,
  levelCodeOf,
  specFor,
  specFromCode,
  tierOf,
} from './core/levels';
import { LevelBrowser } from './ui/levelBrowser';
import { LevelMaker } from './ui/levelMaker';
import { StatsScreen } from './ui/statsScreen';
import { ReleaseNotesScreen } from './ui/releaseNotes';
import { randomLevelAt } from './core/fair';
import { parseLevelCode } from './core/levelCode';
import { STEPS, type TutorialSignal, hatchTutorialMoth } from './game/tutorial';
import { aimAt, nearestMoss, pitchToward, yawToward } from './game/aim';
import { SIM_DT, type LossCause, step } from './core/sim';
import { visibleCells } from './core/visibility';
import { RELAY_HEIGHT } from './core/constants';
import { tierChanges } from './core/tierChanges';
import { type World, columnTop, eyeOn, keeperLamp, playerEye } from './core/world';
import { type Run, logRun } from './storage/playLog';
import { markTutorialDone, recordStars } from './storage/progress';
import { LookControls } from './input/controls';
import { EntityView, applyMossTint } from './render/entityMeshes';
import { WorldViews } from './render/view';
import { AutoResolution, resolutionScale } from './render/resolution';
import { MothView, mothTint } from './render/mothView';
import { ActionFx, MOTE_FLIGHT, MOTE_STAGGER } from './render/actionFx';
import { KeeperView } from './render/keeperView';
import { RelayLampView } from './render/lampView';
import { RelayView } from './render/relayView';
import { type LevelPalette, paletteFor } from './render/palettes';
import { VERSION } from './version';
import { GameAudio } from './audio/gameAudio';
import { type Mood, NEUTRAL_MOOD, moodOf, smoothMood } from './audio/music/mood';
import { MoodPanel } from './audio/music/moodPanel';
import { perf } from './dev/perf';
import { KeeperSpeech } from './audio/keeperSpeech';
import { LinesPanel } from './audio/linesPanel';
import { type GameAction, actionFor, keyLabel } from './input/keymap';
import { type Command, routeKey } from './input/router';
import { type Flow, type FlowEvent, START, nextFlow, quiet, simulating } from './game/flow';
import {
  type Session,
  nextLevel,
  randomTier,
  recordWin,
  sessionLabel,
  sessionUrl,
  startNotices,
  startSession,
  stepTutorial,
  titleUrl,
  trackLook,
  tutorialPanelStep,
  wantsTutorialMoth,
} from './game/session';
import { loadSettings } from './storage/settings';
import { TargetHighlight, VisibilityOverlay, createWispBeacon, createWispMarker } from './render/overlays';
import { setAccess } from './render/access';
import { GameScene } from './render/scene';
import { buildTerrainGeometry } from './render/terrainMesh';
import { createTerrainMaterial } from './render/terrainShading';
import { RelayArcs } from './render/relayArcs';
import { EventBus, type GameEventType, type Handlers } from './game/events';
import { RunRecorder } from './game/runRecorder';
import { messageReactions, musicReactions, soundReactions, speechReactions } from './game/reactions';
import { FlyoverPlayer } from './game/flyover';
import { Playback } from './game/playback';
import { TITLE_LETTER, TITLE_MUSIC, TITLE_PALETTE, TitleScreen, titleWorld } from './game/titleScreen';
import { Hud, type Target, beamHum } from './ui/hud';
import { Messages } from './ui/messages';
import { Menu } from './ui/menu';
import { PlaybackBar, SPEEDS } from './ui/playbackBar';
import { lostHtml, tutorialDoneHtml, wonHtml } from './ui/endScreens';
import { Fullscreen } from './ui/fullscreen';
import { html, setHtml } from './ui/html';
import { renderTutorialPanel } from './ui/tutorialPanel';
import { installDevHandle } from './dev/devHandle';
import { sphereOf } from './render/bounds';
import { byId } from './ui/dom';

// URL: ?level=<level code> (the old ?seed= is still accepted), or ?tutorial.
// Internally a level code is the generator seed; players only ever see "level code",
// so it is never confused with the Seed object they can plant.

const el = (id: string) => byId(id);
const container = el('app');
const crosshair = el('crosshair');
const endEl = el('end');
const pauseEl = el('pause');
const tutorialEl = el('tutorial');
const flashEl = el('flashfx');
const view = new GameScene(container);
const canvas = view.renderer.domElement;
const settings = loadSettings();
const audio = new GameAudio(settings, TITLE_MUSIC);
const { sfx, music, voice } = audio;
/** Settings panel to browse and play the Keeper's lines. */
const linesPanel = new LinesPanel(el('lines'), voice);
/** Speech needs a user gesture first; until then the Keeper keeps quiet. */
const speech = new KeeperSpeech(voice, el('taunt'), () => settings.voice && audio.unlocked && !quiet(flow));
const messages = new Messages(el('message'));
const hud = new Hud({ hud: el('hud'), energy: el('energy'), relays: el('relays'), beam: el('beam'), lit: el('lit') });
/** Smoothed mood the music follows. */
let mood: Mood = NEUTRAL_MOOD;
/** Dev-only sliders for the music mood (the musicPanel key, B by default). */
const moodPanel = import.meta.env.DEV ? new MoodPanel((s) => music.stinger(s)) : null;

const K = (a: GameAction) => keyLabel(settings.keys[a]);

const look = new LookControls(canvas);
const orbit = new OrbitControls(view.camera, canvas);
orbit.enabled = false;

const terrainMaterial = createTerrainMaterial();
const highlight = new TargetHighlight();
const overlay = new VisibilityOverlay();
const marker = createWispMarker();
const beacon = createWispBeacon();
const entities = new EntityView();
const keeperView = new KeeperView();
/** Tiles where a Wisp would be in the Keeper's sight (K). Computed only while shown. */
const keeperOverlay = new VisibilityOverlay(0xff3020, 0.4);
/** Tiles lit up during a flyover shot (a Relay's reach). */
const flyoverTiles = new VisibilityOverlay(0xffd36a, 0.55);

/** Picks the resolution from how long frames take, when the setting is auto. */
const autoResolution = new AutoResolution();

/** Applies the accessibility and display settings to the renderers and the page. */
function applyAccess(): void {
  setAccess({ colorBlind: settings.colorBlind, reducedMotion: settings.reducedMotion });
  view.effects = settings.effects;
  // Choosing auto again starts it over from full resolution.
  if (settings.resolution === 'auto') autoResolution.reset();
  view.setResolution(resolutionScale(settings.resolution, autoResolution.scale));
  // Colour-blind: magenta stripes, which read on every palette and without colour at all.
  if (settings.colorBlind) keeperOverlay.setStyle(0xff3ce0, 0.6, true);
  else keeperOverlay.setStyle(0xff3020, 0.4, false);
  document.documentElement.style.setProperty('--text', String(settings.textSize));
  document.body.classList.toggle('reduced-motion', settings.reducedMotion);
}
applyAccess();
const mothView = new MothView();
const relayView = new RelayView();
const relayLamps = new RelayLampView();
const relayArcs = new RelayArcs();
const fx = new ActionFx();
// Everything that draws the world, in the order it is drawn and updated.
const views = new WorldViews([keeperView, entities, mothView, relayView, relayLamps, relayArcs, fx], (label, fn) => perf.time(label, fn));
// A drained Relay's energy reaching the Keeper: the lamp flares and the arc snaps.
relayArcs.onSnap = () => {
  keeperView.flare();
  sfx.play('snap');
};
view.scene.add(flyoverTiles.mesh, highlight.group, overlay.mesh, keeperOverlay.mesh, marker, beacon, ...views.groups);

const title = new TitleScreen(view, keeperView);
const flyover = new FlyoverPlayer(el('flyover'), flyoverTiles);
/** The last attempt logged, to watch from its end screen. */
let lastRun: Run | null = null;
const recorder = new RunRecorder((run) => {
  lastRun = run;
  logRun(run);
}, VERSION);

/** Simulation events that change nothing on screen (no refresh needed). */
const QUIET_EVENTS: ReadonlySet<GameEventType> = new Set(['leeched', 'spotted', 'searchStarted', 'refound']);
let simClock = 0;

/**
 * The screen (title, flyover or level) and what is open over it: the menu, pause, the end
 * of the level, the view mode. It changes only through `go` (src/game/flow.ts).
 */
let flow: Flow = START;
/** The level being played (src/game/session.ts); null on the title screen and in the flyover. */
let session: Session | null = null;
/** A finished level left to watch its playback, as it stood: closing the playback goes back to its end screen. */
interface EndedLevel {
  session: Session;
  yaw: number;
  pitch: number;
}
/** The logged attempt playing back, and how it is watched; null on every other screen. */
let playing: {
  playback: Playback;
  on: boolean;
  speed: number;
  follow: boolean;
  clock: number;
  shown: number;
  from: EndedLevel | null;
} | null = null;
/** Seconds a playback outlines the tile of an action. */
const ACTION_SHOWN = 0.9;
/** The world on screen: the level's, the title's or the flyover's. */
let world: World;
let terrainMesh: THREE.Mesh | null = null;
/** Tiles whose ground is in view from the current body (cached until the world changes). */
let visible: Uint8Array = new Uint8Array(0);
let target: Target | null = null;
/** The beams as the Wisp stands, as of the last step or change (the HUD reads it every frame). */
let beams: BeamReport;

/** A random level, fair at `tier` (the Keeper can't see everything) and played at it. */
const randomLevel = (tier: number) => randomLevelAt(tier, Math.random);

/** Plays a spec: its code, at its tier and dials. */
const playSpec = (s: LevelSpec) => loadLevel(s.code, false, s);

// Game events: each part of the game reacts to what happened, in this order.
const bus = new EventBus();
bus.on(soundReactions(sfx));
bus.on(musicReactions(music));
bus.on(speechReactions(speech, () => world));
bus.on(messageReactions(messages));
bus.on(recorder.handlers);
bus.on(effectReactions());
bus.on({
  won: () => {
    go({ type: 'won' });
    recorder.end('won');
    // Saved now: the player may be gone before the scores show.
    const newBest = session ? recordWin(session, { stars: recordStars, tutorialDone: markTutorialDone }) : false;
    // Let the light pour from the summit a moment before the scores.
    const won = world;
    setTimeout(() => world === won && showWin(newBest), 1600);
  },
  lost: (e) => {
    go({ type: 'lost' });
    recorder.end('lost', e.cause);
    showEnd(e.cause);
  },
});

/** Colour of the energy that flies out of each kind of thing harvested. */
const HARVEST_COLOR = { moss: 0xd0ff70, shard: 0x8fe4f4, husk: 0xc8b0ff, seed: 0xffa040 } as const;

// A playback has its own bus: nothing it shows is recorded, saved or remarked on by the Keeper.
const playbackEffects = new EventBus();
playbackEffects.on(effectReactions());
const playbackSounds = new EventBus();
playbackSounds.on(soundReactions(sfx));
playbackSounds.on(musicReactions(music));
playbackSounds.on(messageReactions(messages));

/** The energy star's goal on screen: the level's, or the attempt's playing back. */
const energyGoal = () => session?.energyGoal ?? playing?.playback.energyGoal ?? null;

/** What the player sees happen: energy flying in, Relays imploding, the flash of a new body. */
function effectReactions(): Handlers {
  const arrive = (from: number) => {
    fx.transfer(eyeOn(world, from), motesTarget);
    // The flash is what the Wisp sees; a playback from above goes without.
    if (!playing || flow.mode === 'first-person') flashScreen();
  };
  return {
    harvested: (ev) => {
      const top = cellTop(world.terrain, ev.cell);
      const y = ev.kind === 'moth' ? top.y + 0.8 : columnTop(world, ev.cell) + 0.3;
      const color = ev.kind === 'moth' ? (ev.moth !== undefined ? mothTint(ev.moth) : 0xff4050) : HARVEST_COLOR[ev.kind];
      energyIn({ x: top.x, y, z: top.z }, ev.energy, color);
    },
    relayDrained: (ev) => {
      const top = cellTop(world.terrain, ev.cell);
      const core = { x: top.x, y: top.y + RELAY_HEIGHT + 0.25, z: top.z };
      fx.implode(core, 0xffd36a);
      energyIn(core, ev.energy, 0xffe27a);
    },
    transferred: (ev) => arrive(ev.from),
    scattered: (ev) => arrive(ev.from),
    won: () => {
      const top = cellTop(world.terrain, world.player.cell);
      fx.summit({ x: top.x, y: columnTop(world, world.player.cell), z: top.z });
    },
  };
}

/** Closes the panels that open over a screen (the menu has its own). */
function hidePanels(): void {
  levelBrowser.hide();
  levelMaker.hide();
  statsScreen.hide();
  notesScreen.hide();
}

/** `played` overrides the code's own spec (the dev level explorer plays any code at any tier). */
function loadLevel(code: number, asTutorial = false, played?: LevelSpec): void {
  recorder.end('quit');
  messages.clearHint();
  menu.resetTier();
  title.set(false);
  const s = startSession(code, asTutorial, played);
  session = s;
  showWorld(s.world, paletteFor(code, s.spec.dials?.p));
  go({ type: 'level' });
  if (!s.tutorial) recorder.start(s.world, s.spec, s.energyGoal ?? 0, s.campaignIndex);
  mood = NEUTRAL_MOOD;
  audio.startMusic(code);
  speech.reset(code);
  refresh();
  speech.say('start', world.time);
  // The tutorial starts facing the nearest moss in reach, so the first steps are in view.
  if (s.tutorial) faceNearestMoss();
  s.lastYaw = look.yaw;
  renderTutorial();
  for (const n of startNotices(s)) messages.show(n.text, { error: n.error, seconds: n.seconds });
  window.history.replaceState(null, '', sessionUrl(s, window.location.href));
}

/** The island on screen: its centre and radius (world units). */
let island = { center: new THREE.Vector3(), radius: 25 };

/** Plays the flyover into tier `t`, on level `code` (its first level); the level starts after. */
function startTierFlyover(t: number, code: number): void {
  if (!tierChanges(t).length) return loadLevel(code);
  document.exitPointerLock();
  recorder.end('quit');
  title.set(false);
  speech.silence();
  session = null;
  const next = specFor(code);
  showWorld(buildWorld(next), paletteFor(code, next.dials?.p));
  go({ type: 'flyover' });
  refresh();
  flyover.start(world, t, code, island, view.camera, settings.reducedMotion);
  updateBodyVisibility();
  audio.startMusic(code);
}

/** Ends the flyover, if one is playing, and starts its level. */
function endTierFlyover(): void {
  const code = flyover.code;
  if (flow.screen !== 'flyover' || code === null) return;
  flyover.stop();
  loadLevel(code);
}

/** Plays a logged attempt back, seen from above. `from`: the finished level to go back to, else the high scores. */
function startPlayback(run: Run, from: EndedLevel | null = null): void {
  const playback = Playback.of(run);
  if (!playback) return;
  document.exitPointerLock();
  recorder.end('quit');
  messages.clearHint();
  title.set(false);
  speech.silence();
  highlight.hide();
  target = null;
  overlay.mesh.visible = false;
  keeperOverlay.mesh.visible = false;
  session = null;
  playing = { playback, on: true, speed: 1, follow: false, clock: 0, shown: 0, from };
  const code = playback.spec.code;
  showWorld(playback.world, paletteFor(code, playback.spec.dials?.p));
  go({ type: 'playback' });
  mood = NEUTRAL_MOOD;
  audio.startMusic(code);
  refresh();
  playbackBar.show(run, playback.total, K('orbit'));
  viewFromAbove();
  window.history.replaceState(null, '', titleUrl(window.location.href));
}

/** On an end screen: plays the attempt that just ended back. */
function watchAttempt(): void {
  if (session && lastRun) startPlayback(lastRun, { session, yaw: look.yaw, pitch: look.pitch });
}

/** Back to the end screen it was opened from, else to the high scores, over the title. */
function closePlayback(): void {
  if (!playing) return;
  const { from } = playing;
  if (from) return backToEndScreen(from);
  showTitle();
  title.skip();
  statsScreen.show();
}

/** Puts a finished level back on screen, with its end screen (still on the page, hidden). */
function backToEndScreen({ session: s, yaw, pitch }: EndedLevel): void {
  messages.clearHint();
  session = s;
  overlay.mesh.visible = false;
  keeperOverlay.mesh.visible = false;
  showWorld(s.world, paletteFor(s.code, s.spec.dials?.p));
  go({ type: 'level' });
  look.yaw = yaw;
  look.pitch = pitch;
  camY = playerEye(world).y;
  refresh();
  window.history.replaceState(null, '', sessionUrl(s, window.location.href));
  go({ type: s.world.status === 'won' ? 'won' : 'lost' });
  endEl.style.display = 'flex';
  go({ type: 'endShown' });
}

/** Puts the orbit camera over the whole island, on the Wisp's side of the Keeper. */
function viewFromAbove(): void {
  const { center, radius } = island;
  const eye = playerEye(world);
  const side = new THREE.Vector3(eye.x - center.x, 0, eye.z - center.z);
  if (side.lengthSq() < 1) side.set(0, 0, 1);
  side.normalize();
  orbit.target.copy(center);
  view.camera.position
    .copy(center)
    .addScaledVector(side, radius * 1.1)
    .add(new THREE.Vector3(0, radius * 1.35, 0));
}

/** Plays the attempt on by `dt` seconds of real time. */
function playBackFrame(dt: number): void {
  if (!playing) return;
  const p = playing;
  const { playback } = p;
  if (p.on && !playback.over) {
    const from = world.player.cell;
    let changed = false;
    let sight = false;
    let stepped = false;
    p.clock += dt * p.speed;
    while (p.clock >= SIM_DT && !playback.over) {
      p.clock -= SIM_DT;
      stepped = true;
      playback.advance({
        event: (_, ev) => {
          playbackEffects.emit(ev);
          // Faster than ×2, the sounds and messages would run over each other.
          if (p.speed <= 2) playbackSounds.emit(ev);
          if (ev.type === 'spireGrew' || (ev.type === 'huskDrained' && ev.left <= 0)) sight = true;
          if (!QUIET_EVENTS.has(ev.type)) changed = true;
        },
        moved: (intent) => {
          sight = true;
          if (intent.type === 'scatter') return;
          highlight.show(world.terrain, intent.cell, true);
          p.shown = ACTION_SHOWN;
        },
      });
    }
    if (world.player.cell !== from) {
      camY = playerEye(world).y;
      // As in play: the Wisp arrives looking back at the body it left.
      look.yaw = yawToward(world, from);
    }
    if (sight || changed) refresh(sight);
    else if (stepped) updateBeams();
    if (playback.over) p.on = false;
  }
  if ((p.on || playback.over) && p.shown > 0) p.shown -= dt;
  if (p.shown <= 0) highlight.hide();
  if (p.follow && flow.mode === 'orbit') followWisp(dt);
  playbackBar.update(playback, { playing: p.on, speed: p.speed, mode: flow.mode, follow: p.follow });
}

/** Eases the orbit view after the Wisp, keeping its angle and distance. */
function followWisp(dt: number): void {
  const eye = playerEye(world);
  const move = new THREE.Vector3(eye.x, eye.y, eye.z).sub(orbit.target).multiplyScalar(1 - Math.exp(-3 * dt));
  orbit.target.add(move);
  view.camera.position.add(move);
}

/** Jumps the playback to a moment, in simulation steps. */
function seekPlayback(steps: number): void {
  if (!playing) return;
  const { playback } = playing;
  playback.seek(steps);
  playing.clock = 0;
  playing.shown = 0;
  if (playback.over) playing.on = false;
  // Built again as it stands, so nothing is acted out for what was jumped over.
  world = playback.world;
  views.build(world);
  hud.pendingEnergy = 0;
  camY = playerEye(world).y;
  refresh();
}

/** Plays or pauses; at the end, plays again from the start. */
function togglePlayback(): void {
  if (!playing) return;
  if (playing.playback.over) seekPlayback(0);
  playing.on = !playing.on;
}

/** Changes speed by a step; `round` starts over after the fastest. */
function changeSpeed(by: number, round = false): void {
  if (!playing) return;
  const i = SPEEDS.indexOf(playing.speed as (typeof SPEEDS)[number]) + by;
  playing.speed = SPEEDS[round ? i % SPEEDS.length : Math.max(0, Math.min(SPEEDS.length - 1, i))];
}

function toggleFollow(): void {
  if (!playing || flow.mode !== 'orbit') return;
  playing.follow = !playing.follow;
  // Off: back to the whole island.
  if (!playing.follow) viewFromAbove();
}

/** Puts a world on screen: its land, palette and Keeper. Returns the land's mesh. */
function showWorld(next: World, palette: LevelPalette, topColor?: (cell: number) => number | null): THREE.Mesh {
  world = next;
  view.applyPalette(palette);
  applyMossTint(palette.moss);
  if (terrainMesh) {
    view.scene.remove(terrainMesh);
    terrainMesh.geometry.dispose();
  }
  const land = new THREE.Mesh(buildTerrainGeometry(world.terrain, palette, topColor), terrainMaterial);
  terrainMesh = land;
  view.scene.add(land);
  const bounds = sphereOf(land.geometry);
  island = { center: bounds.center.clone(), radius: bounds.radius };
  view.setIsland(bounds.center, bounds.radius);
  views.build(world);
  hud.pendingEnergy = 0;
  view.dressing.setTerrain(world.terrain);
  simClock = 0;
  return land;
}

/** The title screen: the word in the land, the Keeper's beam sweeping it, the menu in front. */
function showTitle(): void {
  recorder.end('quit');
  const { land, world: w, letters } = titleWorld();
  session = null;
  title.set(true);
  highlight.hide();
  overlay.mesh.visible = false;
  keeperOverlay.mesh.visible = false;
  const mesh = showWorld(w, TITLE_PALETTE, (cell) => (letters.has(cell) ? TITLE_LETTER : null));
  title.open(land, mesh.geometry);
  mood = NEUTRAL_MOOD;
  audio.startMusic(TITLE_MUSIC);
  speech.silence();
  refresh();
  title.draw();
  window.history.replaceState(null, '', titleUrl(window.location.href));
  go({ type: 'title' });
}

/** The tutorial starts the Wisp looking at moss it can harvest. */
function faceNearestMoss(): void {
  const best = nearestMoss(world, visible);
  if (best < 0) return;
  look.yaw = yawToward(world, best);
  look.pitch = pitchToward(world, best);
}

/** Moves the tutorial on after a signal (or a world change), and redraws its panel. */
function tutorialSignal(signal?: TutorialSignal): void {
  const s = session;
  if (!s || !stepTutorial(s, signal)) return;
  if (s.tutorialStep < STEPS.length) sfx.play('click');
  ensureTutorialMoth(true);
  renderTutorial();
}

/** Hatches the tutorial's Moth when its step wants one. */
function ensureTutorialMoth(entering = false): void {
  if (session && wantsTutorialMoth(session, entering) && hatchTutorialMoth(world) >= 0) refresh(false);
}

function renderTutorial(): void {
  renderTutorialPanel(tutorialEl, flow.menu ? null : tutorialPanelStep(session), K);
}

/**
 * Recomputes everything derived from the world after it changes.
 * `sight` is false when only non-blocking objects changed (e.g. moss appeared).
 */
function refresh(sight = true): void {
  const eye = playerEye(world);
  perf.count(sight ? 'refresh (full)' : 'refresh (light)');
  if (sight) {
    perf.time('refresh: sight', () => {
      visible = visibleCells(world.terrain, eye, occludersOf(world), world.player.cell);
      overlay.update(world.terrain, visible);
      updateKeeperOverlay();
    });
  }
  perf.time('refresh: views', () => views.refresh(world, sight));
  marker.position.set(eye.x, eye.y, eye.z);
  beacon.position.copy(marker.position);
  updateBodyVisibility();
  hud.energy(world, energyGoal());
  updateBeams();
}

function updateBeams(): void {
  beams = perf.time('beam report', () => beamReport(world));
}

function updateKeeperOverlay(): void {
  if (keeperOverlay.mesh.visible) keeperOverlay.update(world.terrain, keeperSightTiles(world));
}

function updateBodyVisibility(): void {
  beacon.visible = flow.mode === 'orbit' && flow.screen === 'playback';
  if (entities.playerBody) entities.playerBody.visible = flow.mode === 'orbit' || flow.screen === 'flyover';
}

/** Puts the view mode (first person or orbit) on the page. */
function applyMode(): void {
  const { mode } = flow;
  orbit.enabled = mode === 'orbit';
  look.enabled = mode === 'first-person';
  marker.visible = mode === 'orbit';
  crosshair.style.display = mode === 'first-person' ? 'block' : 'none';
  updateBodyVisibility();
  if (mode === 'orbit') {
    document.exitPointerLock();
    const eye = playerEye(world);
    orbit.target.set(eye.x, eye.y, eye.z);
    view.camera.position.set(eye.x + 12, eye.y + 14, eye.z + 12);
  }
}

/** Where harvested energy flies to: just below the view in first person, else the Wisp's eye. */
function motesTarget(): THREE.Vector3 {
  if (flow.mode === 'first-person' && flow.screen !== 'title') {
    const cam = view.camera;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    return cam.position
      .clone()
      .addScaledVector(fwd, 0.6)
      .add(new THREE.Vector3(0, -0.22, 0));
  }
  const eye = playerEye(world);
  return new THREE.Vector3(eye.x, eye.y, eye.z);
}

/** Energy flying into the Wisp as motes, with its sound; the HUD counts it in as it lands. */
function energyIn(from: { x: number; y: number; z: number }, energy: number, color: number): void {
  const units = Math.max(1, Math.min(energy, 8));
  let left = energy;
  hud.pendingEnergy += energy;
  hud.energy(world, energyGoal());
  let landed = 0;
  fx.harvest(from, units, color, motesTarget, () => {
    landed++;
    const part = landed === units ? left : Math.floor(energy / units);
    left -= part;
    hud.pendingEnergy = Math.max(0, hud.pendingEnergy - part);
    hud.energy(world, energyGoal());
    hud.pulse();
  });
  sfx.harvest(units, MOTE_FLIGHT, MOTE_STAGGER);
}

/** A brief flash of light over the view (arriving in a new body). */
function flashScreen(): void {
  flashEl.style.transition = 'none';
  flashEl.style.opacity = '0.45';
  void flashEl.offsetWidth;
  flashEl.style.transition = 'opacity 0.5s ease-out';
  flashEl.style.opacity = '0';
}

/** The player tries something: the rules apply it, and every part of the game reacts. */
function act(intent: Intent): ActionResult {
  const from = world.player.cell;
  const result = applyIntent(world, intent);
  recorder.action(intent, result);
  if (!result.ok) {
    messages.show(result.reason, { error: true });
    sfx.play('fail');
    return result;
  }
  for (const ev of result.events) {
    bus.emit(ev);
    tutorialSignal(ev);
  }
  // After a transfer, turn to look back at the body we came from.
  if (intent.type === 'transfer') look.yaw = yawToward(world, from);
  // Moving to another body snaps the camera; only lifts in place are eased.
  if (world.player.cell !== from) camY = playerEye(world).y;
  refresh();
  return result;
}

/** What the view points at (first person only), highlighted. */
function updateTarget(): void {
  target =
    flow.mode === 'first-person'
      ? aimAt(world, visible, playerEye(world), look.direction(), (m) => MothView.position(world, m, timer.getElapsed()))
      : null;
  if (target) highlight.show(world.terrain, target.cell, target.canAct);
  else highlight.hide();
}

/** The scatter hint shows once a visit, the first time a hunting Keeper holds a Wisp that can afford it. */
let scatterHinted = false;
/** Energy from which the hint shows: enough to scatter and still build. */
const SCATTER_HINT_ENERGY = 10;

/** Advances the simulation in fixed steps, handing what happens to the event bus. */
function simulate(dt: number): void {
  simClock += dt;
  let changed = false;
  let sightChanged = false;
  let stepped = false;
  while (simClock >= SIM_DT) {
    stepped = true;
    simClock -= SIM_DT;
    for (const ev of perf.time('sim: step', () => step(world, SIM_DT))) {
      bus.emit(ev);
      // A grown Spire, or a Husk drained away, changes what can be seen.
      if (ev.type === 'spireGrew' || (ev.type === 'huskDrained' && ev.left <= 0)) sightChanged = true;
      if (!QUIET_EVENTS.has(ev.type)) changed = true;
    }
    recorder.step(SIM_DT);
  }
  // A hunting Keeper holds you and you can afford to scatter: say so, once a visit.
  const held = world.status === 'playing' && keeperLamp(world).lit;
  if (held && !scatterHinted && world.rules.searchTime && world.player.energy >= SCATTER_HINT_ENERGY) {
    scatterHinted = true;
    messages.show(`the Keeper hunts: ${K('scatter')} scatters you into cover and it loses you (−${SCATTER_COST})`, {
      hint: true,
      seconds: 4,
    });
  }
  // Moss and Moths don't block sight; only a growing Spire or a Husk drained away changes what can be seen.
  if (sightChanged) refresh(true);
  else if (changed) refresh(false);
  // The beams turned: what they mean for the Wisp changed (refresh did it already if it ran).
  else if (stepped) updateBeams();
}

/** The campaign index of the level being played: -1 for the tutorial, a free level, or none. */
function currentCampaignIndex(): number {
  return session?.campaignIndex ?? -1;
}

/** Feeds the music the smoothed mood; menus and pause keep only the calm and progress. */
function updateMusic(dt: number): void {
  const hushed = quiet(flow);
  if (world.status === 'playing') {
    const raw = moodOf(world);
    const goal = moodPanel?.override ?? (hushed ? { ...NEUTRAL_MOOD, progress: raw.progress, altitude: raw.altitude } : raw);
    mood = smoothMood(mood, goal, dt);
  }
  moodPanel?.show(mood);
  // The music dips while the Keeper speaks.
  music.update(mood, (hushed && !moodPanel?.override) || voice.speaking);
}

function showEnd(cause: LossCause): void {
  document.exitPointerLock();
  renderTutorial();
  setHtml(endEl, lostHtml(cause, session?.tutorial));
  endEl.style.display = 'flex';
  go({ type: 'endShown' });
}

/** The win screen, once the level is won and saved (recordWin); `newBest`: its stars beat the best. */
function showWin(newBest = false): void {
  const s = session;
  if (!s) return;
  document.exitPointerLock();
  if (s.tutorial) {
    renderTutorial();
    setHtml(endEl, tutorialDoneHtml());
  } else {
    setHtml(
      endEl,
      wonHtml({
        energy: world.player.energy,
        goal: energyStarFor(world, s.spec),
        share: energyShareOf(s.spec),
        time: world.time,
        par: s.spec.par,
        newBest,
        campaign: s.campaignIndex,
        campaignLength: CAMPAIGN.length,
        tier: s.spec.tier ?? FREE_TIER,
      }),
    );
  }
  endEl.style.display = 'flex';
  go({ type: 'endShown' });
}

const menu = new Menu(el('menu'), {
  settings,
  onTitle: () => flow.screen === 'title',
  campaignIndex: currentCampaignIndex,
  muted: () => sfx.muted,
  musicOn: () => music.enabled,
  voiceName: () => voice.voiceName,
  playLevel: (code) => loadLevel(code),
  playTutorial: () => loadLevel(TUTORIAL.code, true),
  toTitle: showTitle,
  makeLevel: () => levelMaker.show(),
  browseLevels: () => levelBrowser.show(),
  showStats: () => statsScreen.show(),
  showLines: () => linesPanel.show(),
  showNotes: () => notesScreen.show(),
  toggleMute,
  toggleMusic,
  toggleVoice,
  toggleFullscreen: () => fullscreen.toggle(),
  applySettings: applyAccess,
  resolution: () => view.resolution,
  rebound: () => sfx.play('click'),
});

/**
 * Moves the game's flow on (src/game/flow.ts) and puts the change on the page: the panels
 * close with a change of screen, then the menu, pause, end screen and view mode follow.
 */
function go(e: FlowEvent): void {
  const was = flow;
  flow = nextFlow(was, e);
  if (e.type === 'title' || e.type === 'level' || e.type === 'flyover' || e.type === 'playback') hidePanels();
  if (playing && flow.screen !== 'playback') {
    playing = null;
    highlight.hide();
    playbackBar.hide();
  }
  // The title's menu is drawn again: it differs from the one over a level.
  if (flow.menu && (!was.menu || e.type === 'title')) {
    document.exitPointerLock();
    speech.silence();
    menu.show();
  } else if (!flow.menu && was.menu) menu.hide();
  if (flow.paused !== was.paused) showPause();
  if (flow.mode !== was.mode) applyMode();
  if (flow.outcome === 'none') endEl.style.display = 'none';
  if (world) renderTutorial();
}

const levelBrowser = new LevelBrowser(
  el('browser'),
  (s) => loadLevel(s.code, false, s),
  () => (session && !session.tutorial ? levelCodeOf(session.spec) : null),
  (s) => levelMaker.show(s),
  (t) => startTierFlyover(t, CAMPAIGN[t * LEVELS_PER_TIER].code),
);
const statsScreen = new StatsScreen(
  el('stats'),
  playSpec,
  () => menu.refresh(),
  (s) => levelMaker.show(s),
  (run) => startPlayback(run),
);
const playbackBar = new PlaybackBar(el('playback'), {
  toggle: togglePlayback,
  seek: seekPlayback,
  speed: () => changeSpeed(1, true),
  view: toggleOrbit,
  follow: toggleFollow,
  close: closePlayback,
});
const notesScreen = new ReleaseNotesScreen(el('notes'));
const levelMaker = new LevelMaker(el('maker'), (s) => loadLevel(s.code, false, s));

// Esc or the browser can leave fullscreen too: the menu's button follows.
const fullscreen = new Fullscreen(
  el('fullscreen') as HTMLButtonElement,
  () => menu.refresh(),
  () => messages.show('fullscreen unavailable'),
);

/** Between the view from above and the Wisp's eyes. */
function toggleOrbit(): void {
  go({ type: 'mode', mode: flow.mode === 'orbit' ? 'first-person' : 'orbit' });
  if (playing && !playing.follow && flow.mode === 'orbit') viewFromAbove();
}

/** A switch flipped: the menu shows it if open, else a message says it. */
function switched(message: string): void {
  if (menu.open) menu.refresh();
  else messages.show(message);
}

function toggleMusic(): void {
  switched(`music ${audio.toggleMusic() ? 'on' : 'off'}`);
}

function toggleVoice(): void {
  if (!audio.toggleVoice()) speech.silence();
  menu.refresh();
}

function toggleMute(): void {
  switched(`sound ${audio.toggleMute() ? 'off' : 'on'}`);
}

/** Puts pause on the page (or takes it off). */
function showPause(): void {
  pauseEl.style.display = flow.paused ? 'flex' : 'none';
  if (flow.paused) {
    speech.silence();
    document.exitPointerLock();
    setHtml(pauseEl, html`<h1>PAUSED</h1><p>[${K('pause')}] resume · [M] menu</p>`);
  }
}

// Keys: routeKey (src/input/router.ts) decides what a key does from the game's state; this
// carries it out.
window.addEventListener('keydown', (e) => {
  audio.unlock();
  const command = routeKey({
    key: e.key,
    action: actionFor(settings.keys, e.key),
    repeat: e.repeat,
    inInput: e.target instanceof HTMLInputElement,
    screen: flow.screen,
    rebinding: menu.rebinding,
    makerOpen: levelMaker.open,
    musicPanel: !!moodPanel,
    panelOpen: [linesPanel, levelBrowser, statsScreen, notesScreen].some((p) => p.open),
    menuOpen: flow.menu,
    status: world.status,
    endShown: flow.endShown,
    paused: flow.paused,
    mode: flow.mode,
    target: target?.cell ?? null,
    tutorial: !!session?.tutorial,
    campaignIndex: currentCampaignIndex(),
    campaignLength: CAMPAIGN.length,
    levelsPerTier: LEVELS_PER_TIER,
  });
  if (command.type === 'rebind' || command.type === 'endFlyover') e.preventDefault();
  run(command, e);
});

/** Carries out what a key press does. */
function run(command: Command, e: KeyboardEvent): void {
  switch (command.type) {
    case 'none':
      return;
    case 'rebind':
      return void menu.captureKey(e);
    case 'closeMaker':
      return levelMaker.hide();
    case 'endFlyover':
      return endTierFlyover();
    case 'toggleMusicPanel':
      document.exitPointerLock();
      return moodPanel?.toggle();
    case 'closePanel':
      return [linesPanel, levelBrowser, statsScreen, notesScreen].find((p) => p.open)?.hide();
    case 'skipIntro':
      return void title.skip();
    case 'openMenu':
      return go({ type: 'menu', open: true });
    case 'closeMenu':
      return go({ type: 'menu', open: false });
    case 'toTitle':
      return showTitle();
    case 'toggleMute':
      return toggleMute();
    case 'toggleMusic':
      return toggleMusic();
    case 'tierFlyover':
      return startTierFlyover(tierOf(command.index), CAMPAIGN[command.index].code);
    case 'nextLevel':
      if (session) playSpec(nextLevel(session, randomLevel));
      return;
    case 'replay':
      if (session) loadLevel(session.code, session.tutorial, session.spec);
      return;
    case 'levelMaker':
      return levelMaker.show(session?.spec);
    case 'pause':
      return go({ type: 'pause', on: command.on });
    case 'newLevel':
      return playSpec(randomLevel(randomTier(session)));
    case 'toggleYourView':
      overlay.mesh.visible = !overlay.mesh.visible;
      return;
    case 'toggleKeeperSight':
      keeperOverlay.mesh.visible = !keeperOverlay.mesh.visible;
      tutorialSignal({ type: 'keeperSight' });
      return updateKeeperOverlay();
    case 'toggleOrbit':
      return toggleOrbit();
    case 'playbackToggle':
      return togglePlayback();
    case 'playbackJump':
      return seekPlayback((playing?.playback.steps ?? 0) + command.seconds / SIM_DT);
    case 'playbackSpeed':
      return changeSpeed(command.by);
    case 'playbackFollow':
      return toggleFollow();
    case 'watchAttempt':
      return watchAttempt();
    case 'closePlayback':
      return closePlayback();
    case 'act':
      return void act(command.intent);
  }
}

// Closing or leaving the page ends the attempt being played (a later visit starts a new one).
window.addEventListener('pagehide', () => recorder.end('quit'));

// Leaving the tab pauses a running level.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) go({ type: 'pause', on: true });
});

window.addEventListener('pointerdown', () => {
  audio.unlock();
  if (flow.screen === 'flyover') return endTierFlyover();
  title.skip();
});

canvas.addEventListener('mousedown', (e) => {
  if (flow.screen === 'level' && flow.mode === 'first-person' && look.locked && e.button === 0 && target) {
    act({ type: 'harvest', cell: target.cell });
  }
});

const query = new URLSearchParams(window.location.search);
const linked = parseLevelCode(query.get('level') ?? query.get('seed') ?? '');
if (query.has('tutorial')) {
  loadLevel(TUTORIAL.code, true);
} else if (linked.ok) {
  // Links from v1.5.1 carry the tier apart (&tier=, 0-based); codes now carry it as the s dial.
  const { seed: code, dials } = linked.code;
  const tier = Number(query.get('tier') ?? NaN);
  const campaignCode = CAMPAIGN.some((c) => c.code === code);
  if (dials.s === undefined && Number.isInteger(tier) && TIERS[tier] && !campaignCode) dials.s = tier + 1;
  loadLevel(code, false, specFromCode({ seed: code, dials }));
} else {
  showTitle();
}
applyMode();

/** Frame time; it stops while the tab is hidden, so animations don't jump on return. */
const timer = new THREE.Timer();
timer.connect(document);
const listenDir = new THREE.Vector3();
let camY = 0;
const loop = (timestamp?: number) => {
  timer.update(timestamp);
  const dt = timer.getDelta();
  if (settings.resolution === 'auto') view.setResolution(autoResolution.frame(dt));
  frame(Math.min(dt, 0.1));
};
view.renderer.setAnimationLoop(loop);

/** One frame: camera, simulation, scene, sound, HUD, render. */
function frame(dt: number): void {
  perf.frame();
  perf.time('frame', () => frameParts(dt));
}

function frameParts(dt: number): void {
  if (flow.screen === 'flyover') {
    if (flyover.update(dt, world, view.camera)) endTierFlyover();
  } else if (flow.screen === 'title') {
    title.update(dt, timer.getElapsed(), world);
  } else if (flow.mode === 'first-person') {
    look.update(dt);
    const eye = playerEye(world);
    // Ease vertical changes (e.g. a Spire lifting us) instead of snapping.
    camY = Math.abs(camY - eye.y) > 6 ? eye.y : camY + (eye.y - camY) * Math.min(1, dt * 4);
    const d = look.direction();
    view.camera.position.set(eye.x, camY, eye.z);
    view.camera.lookAt(eye.x + d.x, camY + d.y, eye.z + d.z);
  } else {
    orbit.update();
  }
  if (flow.screen === 'playback') perf.time('playback (with refreshes)', () => playBackFrame(dt));
  if (simulating(flow)) perf.time('simulate (with refreshes)', () => simulate(dt));
  const s = session;
  if (s?.tutorial) {
    ensureTutorialMoth();
    if (trackLook(s, look.yaw)) tutorialSignal({ type: 'looked' });
  }
  views.update(world, timer.getElapsed(), dt);
  const cam = view.camera;
  sfx.setListener(cam.position, cam.getWorldDirection(listenDir));
  // A playback stopped is as quiet as a pause.
  const hushed = quiet(flow) || (playing !== null && !playing.on);
  sfx.setArcs(flow.screen === 'title' || hushed ? [] : relayArcs.sounds(cam.position));
  const spec = s?.spec ?? playing?.playback.spec;
  if ((flow.screen === 'level' || playing) && spec) {
    if (s) perf.time('target', updateTarget);
    view.heat = perf.time('hud', () => {
      sfx.setBeam(beamHum(world, beams, hushed));
      return hud.frame({
        world,
        beams,
        spec,
        target,
        mode: flow.mode,
        lookLocked: look.locked,
        key: K,
        levelLabel: s ? sessionLabel(s) : '',
        muted: sfx.muted,
      });
    });
  }
  updateMusic(dt);
  speech.update(dt);
  messages.update(dt);
  perf.time('render', () => view.render());
}

// Dev-only handle for automated checks in the browser console (src/dev/devHandle.ts).
if (import.meta.env.DEV) {
  installDevHandle({
    look,
    view,
    orbit,
    audio,
    settings,
    title,
    fx,
    keeperView,
    recorder,
    world: () => world,
    target: () => target,
    flow: () => flow,
    session: () => session,
    visible: () => visible,
    mood: () => mood,
    entityCount: () => entities.group.children.length,
    act,
    loadLevel,
    showTitle,
    showWin,
    startTierFlyover,
    refresh,
    energyIn,
    flashScreen,
    say: (...args) => speech.say(...args),
    frame,
    loop,
    simDt: SIM_DT,
  });
}
