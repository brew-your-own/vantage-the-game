import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { type ActionResult, type Intent, SCATTER_COST, applyIntent, occludersOf } from './core/actions';
import { cellTop } from './core/surface';
import { type BeamReport, beamReport, keeperSightTiles, lampVisibleTiles } from './core/keeper';
import {
  CAMPAIGN,
  LEVELS_PER_TIER,
  type LevelSpec,
  TIERS,
  TUTORIAL,
  buildWorld,
  campaignIndexOf,
  energyShareOf,
  energyStarFor,
  levelCodeOf,
  specFor,
  specFromCode,
  starsFor,
  tierOf,
} from './core/levels';
import { LevelBrowser, tierLabel, tierSummary } from './levelBrowser';
import { LevelMaker } from './levelMaker';
import { StatsScreen } from './statsScreen';
import { isFairWorld, randomFairCode } from './core/fair';
import { parseLevelCode } from './core/levelCode';
import { STEPS, type TutorialSignal, advance, enterStep, hatchTutorialMoth } from './tutorial';
import { type LossCause, type SimEvent, step } from './core/sim';
import { castRay, visibleCells } from './core/visibility';
import { RELAY_HEIGHT } from './core/constants';
import { hexDistance } from './core/hex';
import { tierChanges } from './core/tierChanges';
import { type World, columnTop, eyeOn, keeperLamp, playerEye } from './core/world';
import { markTutorialDone, recordStars } from './progress';
import { LookControls } from './input/controls';
import { EntityView, applyMossTint } from './render/entityMeshes';
import { MothView, mothTint } from './render/mothView';
import { ActionFx, MOTE_FLIGHT, MOTE_STAGGER } from './render/actionFx';
import { KeeperView } from './render/keeperView';
import { RelayLampView } from './render/lampView';
import { RelayView } from './render/relayView';
import { type LevelPalette, paletteFor } from './render/palettes';
import { WAVE } from './core/titleIntro';
import { VERSION } from './version';
import { Sfx } from './audio/sfx';
import { Music } from './audio/music/music';
import { type Mood, NEUTRAL_MOOD, moodOf, smoothMood } from './audio/music/mood';
import { MoodPanel } from './audio/music/moodPanel';
import { perf } from './perf';
import { KeeperVoice } from './audio/voice';
import { KeeperSpeech } from './audio/keeperSpeech';
import { LinesPanel } from './audio/linesPanel';
import { type GameAction, actionFor, keyLabel } from './input/keymap';
import { loadSettings, saveSettings } from './settings';
import { TargetHighlight, VisibilityOverlay, createWispMarker } from './render/overlays';
import { access } from './render/access';
import { GameScene } from './render/scene';
import { buildTerrainGeometry } from './render/terrainMesh';
import { createTerrainMaterial } from './render/terrainShading';
import { RelayArcs } from './render/relayArcs';
import { EventBus, type GameEventType, type Handlers } from './game/events';
import { RunRecorder } from './game/runRecorder';
import { messageReactions, musicReactions, soundReactions, speechReactions } from './game/reactions';
import { FlyoverPlayer } from './game/flyover';
import { TITLE_LETTER, TITLE_MUSIC, TITLE_PALETTE, TitleScreen, titleWorld } from './game/titleScreen';
import { Hud, type Target, beamHum } from './ui/hud';
import { Messages } from './ui/messages';
import { Menu } from './ui/menu';
import { lostHtml, tutorialDoneHtml, wonHtml } from './ui/endScreens';

// URL: ?level=<level code> (the old ?seed= is still accepted), or ?tutorial.
// Internally a level code is the generator seed; players only ever see "level code",
// so it is never confused with the Seed object they can plant.

const el = (id: string) => document.getElementById(id)!;
const container = el('app');
const crosshair = el('crosshair');
const endEl = el('end');
const pauseEl = el('pause');
const tutorialEl = el('tutorial');
const flashEl = el('flashfx');
const view = new GameScene(container);
const canvas = view.renderer.domElement;
const settings = loadSettings();
const sfx = new Sfx();
sfx.muted = settings.muted;
const music = new Music();
music.enabled = settings.music;
const voice = new KeeperVoice();
voice.enabled = settings.voice;
voice.muted = settings.muted;
/** Settings panel to browse and play the Keeper's lines. */
const linesPanel = new LinesPanel(el('lines'), voice);
/** Speech needs a user gesture first; until then the Keeper keeps quiet. */
let audioUnlocked = false;
const speech = new KeeperSpeech(voice, el('taunt'), () => settings.voice && audioUnlocked && !menu.open && !paused);
const messages = new Messages(el('message'));
const hud = new Hud({ hud: el('hud'), energy: el('energy'), relays: el('relays'), beam: el('beam'), lit: el('lit') });
/** Smoothed mood the music follows. */
let mood: Mood = NEUTRAL_MOOD;
/** Dev-only sliders for the music mood (the musicPanel key, B by default). */
const moodPanel = import.meta.env.DEV ? new MoodPanel((s) => music.stinger(s)) : null;

/** Starts audio on a user gesture; the music joins once the context exists. */
function unlockAudio(): void {
  audioUnlocked = true;
  sfx.unlock();
  const out = sfx.output;
  if (out && !music.attached) {
    music.attach(out.ctx, out.out);
    music.start(levelSeed);
  }
}
let paused = false;
const K = (a: GameAction) => keyLabel(settings.keys[a]);

const look = new LookControls(canvas);
const orbit = new OrbitControls(view.camera, canvas);
orbit.enabled = false;

const terrainMaterial = createTerrainMaterial();
const highlight = new TargetHighlight();
const overlay = new VisibilityOverlay();
const marker = createWispMarker();
const entities = new EntityView();
const keeperView = new KeeperView();
/** Tiles where a Wisp would be in the Keeper's sight (K). Computed only while shown. */
const keeperOverlay = new VisibilityOverlay(0xff3020, 0.4);
/** Tiles lit up during a flyover shot (a Relay's reach). */
const flyoverTiles = new VisibilityOverlay(0xffd36a, 0.55);

/** Applies the accessibility settings to the renderers and the page. */
function applyAccess(): void {
  access.colorBlind = settings.colorBlind;
  access.reducedMotion = settings.reducedMotion;
  view.effects = settings.effects;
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
// A drained Relay's energy reaching the Keeper: the lamp flares and the arc snaps.
relayArcs.onSnap = () => {
  keeperView.flare();
  sfx.play('snap');
};
view.scene.add(
  flyoverTiles.mesh,
  highlight.group,
  overlay.mesh,
  keeperOverlay.mesh,
  marker,
  entities.group,
  keeperView.group,
  mothView.group,
  relayView.group,
  relayLamps.group,
  relayArcs.group,
  fx.group,
);

const title = new TitleScreen(view, keeperView);
const flyover = new FlyoverPlayer(el('flyover'), flyoverTiles);
const recorder = new RunRecorder(undefined, VERSION);

/** Simulation rate (Hz); rendering interpolates nothing yet, the beam is smooth enough. */
const SIM_DT = 1 / 20;
/** Simulation events that change nothing on screen (no refresh needed). */
const QUIET_EVENTS: ReadonlySet<GameEventType> = new Set(['leeched', 'spotted', 'searchStarted', 'refound']);
let simClock = 0;

/**
 * What is on screen: the title (with the menu over it), the flyover between tiers, or a
 * level (playing, won or lost: world.status). The menu, pause and the panels (level maker,
 * browser, stats, Keeper's lines) open over a screen.
 */
type Screen = 'title' | 'flyover' | 'level';
let screen: Screen = 'title';

/** The number part of the level being played's code: its generator seed (never the Seed object). */
let levelSeed = 0;
let spec: LevelSpec;
/** Playing the tutorial: a guided level with its own options and step panel. */
let tutorial = false;
let tutorialStep = 0;
/** Radians turned so far (the tutorial's first step is looking around). */
let lookTravel = 0;
let lastYaw = 0;
let world: World;
let terrainMesh: THREE.Mesh | null = null;
/** Tiles whose ground is in view from the current body (cached until the world changes). */
let visible: Uint8Array = new Uint8Array(0);
let target: Target | null = null;
/** The beams as the Wisp stands, as of the last step or change (the HUD reads it every frame). */
let beams: BeamReport;
let mode: 'first-person' | 'orbit' = 'first-person';

/** A random level code that passes the fairness checks (the Keeper can't see everything). */
const randomCode = () => randomFairCode(specFor(0).options, Math.random);

/** Energy to hold at the summit for the energy star (none in the tutorial). */
let energyGoal: number | null = null;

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
    recorder.end('won');
    // Let the light pour from the summit a moment before the scores.
    const won = world;
    setTimeout(() => world === won && showWin(), 1600);
  },
  lost: (e) => {
    recorder.end('lost', e.cause);
    showEnd(e.cause);
  },
});

/** Colour of the energy that flies out of each kind of thing harvested. */
const HARVEST_COLOR = { moss: 0xd0ff70, shard: 0x8fe4f4, husk: 0xc8b0ff, seed: 0xffa040 } as const;

/** What the player sees happen: energy flying in, Relays imploding, the flash of a new body. */
function effectReactions(): Handlers {
  const arrive = (from: number) => {
    fx.transfer(eyeOn(world, from), motesTarget);
    flashScreen();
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
}

/** `played` overrides the code's own spec (the dev level explorer plays any code at any tier). */
function loadLevel(code: number, asTutorial = false, played?: LevelSpec): void {
  recorder.end('quit');
  messages.clearHint();
  levelSeed = code;
  tutorial = asTutorial;
  spec = asTutorial ? TUTORIAL : (played ?? specFor(code));
  hidePanels();
  menu.resetTier();
  screen = 'level';
  title.set(false);
  showWorld(buildWorld(spec), paletteFor(code, spec.dials?.p));
  energyGoal = asTutorial ? null : energyStarFor(world, spec);
  if (!asTutorial) recorder.start(world, spec, energyGoal ?? 0, currentCampaignIndex());
  // Every level starts in the Wisp's eyes, even if the last one ended in orbit view.
  if (mode !== 'first-person') setMode('first-person');
  endEl.style.display = 'none';
  closeMenu();
  mood = NEUTRAL_MOOD;
  music.start(code);
  speech.reset(code);
  refresh();
  speech.say('start', world.time);
  // The tutorial starts facing the nearest moss in reach, so the first steps are in view.
  if (asTutorial) faceNearestMoss();
  tutorialStep = 0;
  lookTravel = 0;
  lastYaw = look.yaw;
  renderTutorial();
  // Typed or linked codes may be harsh; random ones never are.
  if (!asTutorial && campaignIndexOf(spec) < 0 && !isFairWorld(world, spec.options.relays)) {
    messages.show('a harsh level: the Keeper sees most of this land', { error: true, seconds: 4 });
  }
  // The first level of each tier announces the step up.
  const ci = currentCampaignIndex();
  if (ci > 0 && ci % LEVELS_PER_TIER === 0) {
    messages.show(`tier ${tierLabel(tierOf(ci))}: ${tierSummary(tierOf(ci))}`, { seconds: 5 });
  }

  const url = new URL(window.location.href);
  url.searchParams.delete('seed');
  if (asTutorial) {
    url.searchParams.delete('level');
    url.searchParams.set('tutorial', '');
  } else {
    url.searchParams.delete('tutorial');
    // The full level code: its dials (tier included) travel with it.
    url.searchParams.set('level', levelCodeOf(spec));
  }
  url.searchParams.delete('tier');
  window.history.replaceState(null, '', url);
}

/** The island on screen: its centre and radius (world units). */
let island = { center: new THREE.Vector3(), radius: 25 };

/** Plays the flyover into tier `t`, on level `code` (its first level); the level starts after. */
function startTierFlyover(t: number, code: number): void {
  if (!tierChanges(t).length) return loadLevel(code);
  document.exitPointerLock();
  recorder.end('quit');
  hidePanels();
  closeMenu();
  title.set(false);
  setPaused(false);
  endEl.style.display = 'none';
  speech.silence();
  const next = specFor(code);
  showWorld(buildWorld(next), paletteFor(code, next.dials?.p));
  refresh();
  screen = 'flyover';
  flyover.start(world, t, code, island, view.camera, settings.reducedMotion);
  updateBodyVisibility();
  music.start(code);
}

/** Ends the flyover, if one is playing, and starts its level. */
function endTierFlyover(): void {
  const code = flyover.code;
  if (screen !== 'flyover' || code === null) return;
  flyover.stop();
  loadLevel(code);
}

/** Puts a world on screen: its land, palette and Keeper. */
function showWorld(next: World, palette: LevelPalette, topColor?: (cell: number) => number | null): void {
  world = next;
  view.applyPalette(palette);
  applyMossTint(palette.moss);
  setPaused(false);
  if (terrainMesh) {
    view.scene.remove(terrainMesh);
    terrainMesh.geometry.dispose();
  }
  terrainMesh = new THREE.Mesh(buildTerrainGeometry(world.terrain, palette, topColor), terrainMaterial);
  view.scene.add(terrainMesh);
  const bounds = terrainMesh.geometry.boundingSphere!;
  island = { center: bounds.center.clone(), radius: bounds.radius };
  view.setIsland(bounds.center, bounds.radius);
  keeperView.build(world, view.scene);
  relayLamps.build(world);
  relayArcs.build(world);
  fx.clear();
  hud.pendingEnergy = 0;
  view.dressing.setTerrain(world.terrain);
  simClock = 0;
}

/** The title screen: the word in the land, the Keeper's beam sweeping it, the menu in front. */
function showTitle(): void {
  recorder.end('quit');
  const { land, world: w, letters } = titleWorld();
  tutorial = false;
  screen = 'title';
  title.set(true);
  highlight.hide();
  overlay.mesh.visible = false;
  keeperOverlay.mesh.visible = false;
  if (mode !== 'first-person') setMode('first-person');
  showWorld(w, TITLE_PALETTE, (cell) => (letters.has(cell) ? TITLE_LETTER : null));
  title.open(land, terrainMesh!.geometry);
  endEl.style.display = 'none';
  mood = NEUTRAL_MOOD;
  music.start(TITLE_MUSIC);
  speech.silence();
  refresh();
  title.draw();
  const url = new URL(window.location.href);
  for (const k of ['level', 'seed', 'tutorial']) url.searchParams.delete(k);
  window.history.replaceState(null, '', url);
  openMenu();
}

function faceNearestMoss(): void {
  const { grid } = world.terrain;
  const here = grid.cells[world.player.cell];
  let best = -1;
  let bestD = Infinity;
  world.stacks.forEach((stack, i) => {
    if (visible[i] !== 1 || stack.length !== 1 || stack[0].kind !== 'moss') return;
    const d = hexDistance(grid.cells[i], here);
    // Not right next to us: up close a tile shows mostly its side.
    if (d >= 2 && d < bestD) {
      bestD = d;
      best = i;
    }
  });
  if (best < 0) return;
  faceToward(best);
  const eye = playerEye(world);
  const t = cellTop(world.terrain, best);
  look.pitch = Math.atan2(t.y - eye.y, Math.hypot(t.x - eye.x, t.z - eye.z));
}

/** Moves the tutorial on after a signal (or a world change), and redraws its panel. */
function tutorialSignal(signal?: TutorialSignal): void {
  if (!tutorial) return;
  const next = advance(tutorialStep, world, signal);
  if (next === tutorialStep) return;
  tutorialStep = next;
  enterStep(world, next);
  if (next < STEPS.length) sfx.play('click');
  ensureTutorialMoth(true);
  renderTutorial();
}

/**
 * On the Moth step, a Moth hatches in view as the step starts (others may be out of
 * sight), and again whenever none is left to swat.
 */
function ensureTutorialMoth(entering = false): void {
  if (!tutorial || !STEPS[tutorialStep]?.needsMoth) return;
  if (!entering && world.moths.length > 0) return;
  if (hatchTutorialMoth(world) >= 0) refresh(false);
}

function renderTutorial(): void {
  const show = tutorial && !menu.open && world.status === 'playing' && tutorialStep < STEPS.length;
  tutorialEl.style.display = show ? 'block' : 'none';
  if (!show) return;
  const step = STEPS[tutorialStep];
  tutorialEl.innerHTML =
    `<span class="step">tutorial ${tutorialStep + 1}/${STEPS.length}</span><b>${step.title}</b><br>` + step.text(K);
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
      keeperView.setLampVisibility(lampVisibleTiles(world));
      relayLamps.setVisibility(world);
      updateKeeperOverlay();
    });
  }
  perf.time('refresh: meshes', () => {
    entities.rebuild(world);
    relayView.rebuild(world);
  });
  marker.position.set(eye.x, eye.y, eye.z);
  updateBodyVisibility();
  hud.energy(world, energyGoal);
  updateBeams();
}

function updateBeams(): void {
  beams = perf.time('beam report', () => beamReport(world));
}

function updateKeeperOverlay(): void {
  if (keeperOverlay.mesh.visible) keeperOverlay.update(world.terrain, keeperSightTiles(world));
}

function updateBodyVisibility(): void {
  if (entities.playerBody) entities.playerBody.visible = mode === 'orbit' || screen === 'flyover';
}

function setMode(next: typeof mode): void {
  mode = next;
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
  if (mode === 'first-person' && screen !== 'title') {
    const cam = view.camera;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    return cam.position.clone().addScaledVector(fwd, 0.6).add(new THREE.Vector3(0, -0.22, 0));
  }
  const eye = playerEye(world);
  return new THREE.Vector3(eye.x, eye.y, eye.z);
}

/** Energy flying into the Wisp as motes, with its sound; the HUD counts it in as it lands. */
function energyIn(from: { x: number; y: number; z: number }, energy: number, color: number): void {
  const units = Math.max(1, Math.min(energy, 8));
  let left = energy;
  hud.pendingEnergy += energy;
  hud.energy(world, energyGoal);
  let landed = 0;
  fx.harvest(from, units, color, motesTarget, () => {
    landed++;
    const part = landed === units ? left : Math.floor(energy / units);
    left -= part;
    hud.pendingEnergy = Math.max(0, hud.pendingEnergy - part);
    hud.energy(world, energyGoal);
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
  if (intent.type === 'transfer') faceToward(from);
  // Moving to another body snaps the camera; only lifts in place are eased.
  if (world.player.cell !== from) camY = playerEye(world).y;
  refresh();
  return result;
}

/** After a transfer, turn to look back at the body we came from. */
function faceToward(cell: number): void {
  const eye = playerEye(world);
  const c = cellTop(world.terrain, cell);
  look.yaw = Math.atan2(-(c.x - eye.x), -(c.z - eye.z));
}

function updateTarget(): void {
  if (mode !== 'first-person') {
    target = null;
    highlight.hide();
    return;
  }
  const eye = playerEye(world);
  const dir = look.direction();
  const hit = castRay(world.terrain, eye, dir, occludersOf(world), world.player.cell);
  // Moths in the air are targets too: the nearest one along the view ray wins if it is
  // in front of whatever the ray hits. Its tile is the target (even our own tile).
  const moth = pickMoth(eye, dir, hit?.distance ?? Infinity);
  if (moth !== null) {
    target = { cell: moth, canAct: moth === world.player.cell || visible[moth] === 1 };
    highlight.show(world.terrain, moth, target.canAct);
    return;
  }
  if (!hit || hit.kind === 'slope' || hit.cell === world.player.cell) {
    target = null;
    highlight.hide();
    return;
  }
  target = { cell: hit.cell, canAct: visible[hit.cell] === 1 };
  highlight.show(world.terrain, hit.cell, target.canAct);
}

type V3 = { x: number; y: number; z: number };

/** Cell of the nearest Moth within 0.45 of the view ray and closer than `maxDistance`, or null. */
function pickMoth(eye: V3, dir: V3, maxDistance: number): number | null {
  let best: number | null = null;
  let bestT = maxDistance;
  for (const m of world.moths) {
    const p = MothView.position(world, m, clock.elapsedTime);
    const vx = p.x - eye.x, vy = p.y - eye.y, vz = p.z - eye.z;
    const t = vx * dir.x + vy * dir.y + vz * dir.z;
    if (t <= 0 || t >= bestT) continue;
    const d2 = vx * vx + vy * vy + vz * vz - t * t;
    if (d2 < 0.45 * 0.45) {
      best = m.cell;
      bestT = t;
    }
  }
  return best;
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

function levelLabel(): string {
  if (tutorial) return 'tutorial';
  const i = currentCampaignIndex();
  return i >= 0 ? `level ${i + 1}/${CAMPAIGN.length} · code ${levelSeed}` : `level code ${levelCodeOf(spec)}`;
}

/** The campaign index of the level being played: -1 for the tutorial, a free level, or none yet. */
function currentCampaignIndex(): number {
  return tutorial || !spec ? -1 : campaignIndexOf(spec);
}

/** Feeds the music the smoothed mood; menus and pause keep only the calm and progress. */
function updateMusic(dt: number): void {
  const quiet = menu.open || paused;
  if (world.status === 'playing') {
    const raw = moodOf(world);
    const goal = moodPanel?.override ?? (quiet ? { ...NEUTRAL_MOOD, progress: raw.progress, altitude: raw.altitude } : raw);
    mood = smoothMood(mood, goal, dt);
  }
  moodPanel?.show(mood);
  // The music dips while the Keeper speaks.
  music.update(mood, (quiet && !moodPanel?.override) || voice.speaking);
}

function showEnd(cause: LossCause): void {
  document.exitPointerLock();
  renderTutorial();
  endEl.innerHTML = lostHtml(cause);
  endEl.style.display = 'flex';
}

function nextCode(): number {
  const i = currentCampaignIndex();
  return i >= 0 && i + 1 < CAMPAIGN.length ? CAMPAIGN[i + 1].code : randomCode();
}

function showWin(): void {
  document.exitPointerLock();
  if (tutorial) {
    markTutorialDone();
    renderTutorial();
    endEl.innerHTML = tutorialDoneHtml();
  } else {
    endEl.innerHTML = wonHtml({
      energy: world.player.energy,
      goal: energyStarFor(world, spec),
      share: energyShareOf(spec),
      time: world.time,
      par: spec.par,
      newBest: recordStars(levelCodeOf(spec), starsFor(world, spec)),
      campaign: currentCampaignIndex(),
      campaignLength: CAMPAIGN.length,
    });
  }
  endEl.style.display = 'flex';
}

const menu = new Menu(el('menu'), {
  settings,
  onTitle: () => screen === 'title',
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
  toggleMute,
  toggleMusic,
  toggleVoice,
  toggleFullscreen,
  applySettings: applyAccess,
  rebound: () => sfx.play('click'),
});

function openMenu(): void {
  document.exitPointerLock();
  speech.silence();
  menu.show();
  renderTutorial();
}

function closeMenu(): void {
  menu.hide();
  if (world) renderTutorial();
}

const levelBrowser = new LevelBrowser(
  el('browser'),
  (s) => loadLevel(s.code, false, s),
  () => levelSeed,
  (s) => levelMaker.show(s),
  (t) => startTierFlyover(t, CAMPAIGN[t * LEVELS_PER_TIER].code),
);
const statsScreen = new StatsScreen(
  el('stats'),
  (code) => loadLevel(code),
  () => menu.refresh(),
);
const levelMaker = new LevelMaker(el('maker'), (s) => loadLevel(s.code, false, s));

/** Fullscreen for the whole page. Browsers allow it only from a click, so it isn't kept between visits. */
function toggleFullscreen(): void {
  const done = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  done.catch(() => messages.show('fullscreen unavailable'));
}

/** Corner arrows pointing out (enter fullscreen) or in (leave it). */
const FULLSCREEN_ICON = {
  enter: '<path d="M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4"/>',
  exit: '<path d="M6 2v4H2M14 6h-4V2M10 14v-4h4M2 10h4v4"/>',
};

const fullscreenEl = el('fullscreen') as HTMLButtonElement;
document.body.classList.toggle('no-fullscreen', !document.fullscreenEnabled);
fullscreenEl.addEventListener('click', () => {
  toggleFullscreen();
  fullscreenEl.blur(); // keeps Space and Enter for the game
});

/** The in-game button's icon and label follow the page's state. */
function renderFullscreenButton(): void {
  const on = !!document.fullscreenElement;
  const label = on ? 'leave fullscreen' : 'fullscreen';
  fullscreenEl.title = label;
  fullscreenEl.setAttribute('aria-label', label);
  fullscreenEl.innerHTML =
    '<svg viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" ' +
    `stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${on ? FULLSCREEN_ICON.exit : FULLSCREEN_ICON.enter}</svg>`;
}
renderFullscreenButton();

// Esc or the browser can leave fullscreen too: keep both buttons in step.
document.addEventListener('fullscreenchange', () => {
  renderFullscreenButton();
  menu.refresh();
});

function toggleMusic(): void {
  music.enabled = !music.enabled;
  settings.music = music.enabled;
  saveSettings(settings);
  if (menu.open) menu.refresh();
  else messages.show(`music ${music.enabled ? 'on' : 'off'}`);
}

function toggleVoice(): void {
  settings.voice = !settings.voice;
  voice.enabled = settings.voice;
  if (!settings.voice) speech.silence();
  saveSettings(settings);
  menu.refresh();
}

function toggleMute(): void {
  sfx.muted = !sfx.muted;
  voice.muted = sfx.muted;
  if (sfx.muted) voice.stop();
  settings.muted = sfx.muted;
  saveSettings(settings);
  if (menu.open) menu.refresh();
  else messages.show(`sound ${sfx.muted ? 'off' : 'on'}`);
}

function setPaused(next: boolean): void {
  paused = next;
  pauseEl.style.display = paused ? 'flex' : 'none';
  if (paused) {
    speech.silence();
    document.exitPointerLock();
    pauseEl.innerHTML = `<h1>PAUSED</h1><p>[${K('pause')}] resume · [M] menu</p>`;
  }
}

// Keys go to the first thing that takes them: a key being rebound, the level maker, the
// flyover, the dev music panel, an open panel, the menu, then the screen.
window.addEventListener('keydown', (e) => {
  unlockAudio();
  if (menu.captureKey(e)) return;
  if (levelMaker.open) {
    if (e.key === 'Escape') levelMaker.hide();
    return;
  }
  if (screen === 'flyover') {
    if (['Enter', 'Escape', ' '].includes(e.key)) {
      e.preventDefault();
      endTierFlyover();
    }
    return;
  }
  if (e.repeat || e.target instanceof HTMLInputElement) return;
  const key = e.key.toLowerCase();
  const action = actionFor(settings.keys, e.key);
  if (moodPanel && action === 'musicPanel') {
    document.exitPointerLock();
    return moodPanel.toggle();
  }
  const panel = [linesPanel, levelBrowser, statsScreen].find((p) => p.open);
  if (panel) {
    if (key === 'escape') panel.hide();
    return;
  }
  if (menu.open) {
    if (screen === 'title') return void title.skip();
    // The title screen has no game behind its menu to go back to.
    if (key === 'm' || key === 'escape') closeMenu();
    return;
  }
  if (screen === 'level') levelKey(key, action);
});

/** A key in a level, with no menu or panel open: by whether it is playing, won or lost, or paused. */
function levelKey(key: string, action: GameAction | null): void {
  // A finished level has no game to go back to: M leads to the title screen instead of the pause menu.
  if (key === 'm') return world.status === 'playing' ? openMenu() : showTitle();
  if (action === 'mute') return toggleMute();
  if (action === 'music') return toggleMusic();
  if (world.status === 'won') return wonKey(key);
  if (world.status === 'lost') {
    if (key === 'enter') loadLevel(levelSeed, tutorial, spec);
    return;
  }
  if (paused) {
    if (action === 'pause') setPaused(false);
    return;
  }
  if (action === 'pause') return setPaused(true);
  if (action === 'newLevel') return loadLevel(randomCode());
  if (action === 'yourView') return void (overlay.mesh.visible = !overlay.mesh.visible);
  if (action === 'keeperSight') {
    keeperOverlay.mesh.visible = !keeperOverlay.mesh.visible;
    tutorialSignal({ type: 'keeperSight' });
    return updateKeeperOverlay();
  }
  if (action === 'orbit') return setMode(mode === 'orbit' ? 'first-person' : 'orbit');
  if (mode !== 'first-person') return;
  if (action === 'scatter') return void act({ type: 'scatter' });
  if (!target) return;
  const cell = target.cell;
  if (action === 'harvest') act({ type: 'harvest', cell });
  else if (action === 'shard') act({ type: 'place', cell, kind: 'shard' });
  else if (action === 'husk') act({ type: 'place', cell, kind: 'husk' });
  else if (action === 'seed') act({ type: 'place', cell, kind: 'seed' });
  else if (action === 'feed') act({ type: 'feed', cell });
  else if (action === 'transfer') act({ type: 'transfer', cell });
}

/** A key on the win screen: the next level (or the next tier's flyover), replay, or the level maker. */
function wonKey(key: string): void {
  const i = currentCampaignIndex();
  const free = !tutorial && i < 0;
  // The last level of a tier: fly over the next tier's first level first.
  const stepUp = i >= 0 && (i + 1) % LEVELS_PER_TIER === 0 && i + 1 < CAMPAIGN.length;
  if (key === 'enter' && stepUp) startTierFlyover(tierOf(i + 1), CAMPAIGN[i + 1].code);
  else if (key === 'enter' && !free) loadLevel(tutorial ? CAMPAIGN[0].code : nextCode());
  else if (key === 'r') loadLevel(levelSeed, tutorial, spec);
  else if (key === 'l' && free) levelMaker.show(spec);
}

// Closing or leaving the page ends the attempt being played (a later visit starts a new one).
window.addEventListener('pagehide', () => recorder.end('quit'));

// Leaving the tab pauses a running level.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'level' && world.status === 'playing' && !menu.open) setPaused(true);
});

window.addEventListener('pointerdown', () => {
  unlockAudio();
  if (screen === 'flyover') return endTierFlyover();
  title.skip();
});

canvas.addEventListener('mousedown', (e) => {
  if (screen === 'level' && mode === 'first-person' && look.locked && e.button === 0 && target) {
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
setMode('first-person');

const clock = new THREE.Clock();
const listenDir = new THREE.Vector3();
let camY = 0;
const loop = () => frame(Math.min(clock.getDelta(), 0.1));
view.renderer.setAnimationLoop(loop);

/** One frame: camera, simulation, scene, sound, HUD, render. */
function frame(dt: number): void {
  perf.frame();
  perf.time('frame', () => frameParts(dt));
}

function frameParts(dt: number): void {
  if (screen === 'flyover') {
    if (flyover.update(dt, world, view.camera)) endTierFlyover();
  } else if (screen === 'title') {
    title.update(dt, clock.elapsedTime, world);
  } else if (mode === 'first-person') {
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
  if (screen === 'level' && !menu.open && !paused) perf.time('simulate (with refreshes)', () => simulate(dt));
  if (tutorial) ensureTutorialMoth();
  if (tutorial && tutorialStep === 0) {
    lookTravel += Math.abs(look.yaw - lastYaw);
    lastYaw = look.yaw;
    if (lookTravel > 1.5) tutorialSignal({ type: 'looked' });
  }
  perf.time('views: keeper', () => keeperView.update(world, clock.elapsedTime));
  perf.time('views: entities', () => entities.animate(clock.elapsedTime));
  perf.time('views: moths', () => mothView.update(world, clock.elapsedTime));
  perf.time('views: relays', () => relayView.animate(clock.elapsedTime));
  perf.time('views: relay lamps', () => relayLamps.update(world, clock.elapsedTime));
  perf.time('views: relay arcs', () => relayArcs.update(world, clock.elapsedTime));
  perf.time('views: fx', () => fx.update(dt));
  const cam = view.camera;
  sfx.setListener(cam.position, cam.getWorldDirection(listenDir));
  sfx.setArcs(screen === 'title' || paused || menu.open ? [] : relayArcs.sounds(cam.position));
  if (screen === 'level') {
    perf.time('target', updateTarget);
    view.heat = perf.time('hud', () => {
      sfx.setBeam(beamHum(world, beams, paused || menu.open));
      return hud.frame({
        world,
        beams,
        spec,
        target,
        mode,
        lookLocked: look.locked,
        key: K,
        levelLabel: levelLabel(),
        muted: sfx.muted,
      });
    });
  }
  updateMusic(dt);
  speech.update(dt);
  messages.update(dt);
  perf.time('render', () => view.render());
}

/**
 * Dev: plays `seconds` of a campaign level idle, frame by frame at a fixed 60 fps (the live
 * loop paused), with energy to spare, and reports where the time went. Deterministic apart
 * from the timings, so runs can be compared before and after a change.
 */
function bench({ level = 46, seconds = 30, energy = 400 } = {}) {
  view.renderer.setAnimationLoop(null);
  loadLevel(CAMPAIGN[level - 1].code);
  world.player.energy = energy;
  look.yaw = 0;
  look.pitch = -0.3;
  perf.reset();
  perf.enabled = true;
  for (let f = 0; f < seconds * 60; f++) frame(1 / 60);
  perf.count('entity objects at end', entities.group.children.length);
  perf.enabled = false;
  const report = perf.report();
  view.renderer.setAnimationLoop(loop);
  return { level, seconds, status: world.status, moths: world.moths.length, ...report };
}

// Dev-only handle for automated checks in the browser console.
if (import.meta.env.DEV) {
  (window as unknown as Record<string, unknown>).__vantage = {
    look,
    view,
    orbit,
    world: () => world,
    target: () => target,
    screen: () => screen,
    act,
    loadLevel,
    spec: () => spec,
    run: () => recorder.current,
    sfx,
    music,
    voice,
    taunt: (trigger: Parameters<KeeperSpeech['say']>[0]) => speech.say(trigger, world.time),
    tutorial: () => ({ active: tutorial, step: tutorialStep }),
    titleCam: title.cam,
    titleWave: WAVE,
    titleIntro: (t?: number, freeze = false) => title.devIntro(t, freeze),
    showTitle,
    showWin,
    flyover: (t: number) => startTierFlyover(t, CAMPAIGN[t * LEVELS_PER_TIER].code),
    mood: () => mood,
    settings,
    refresh,
    step: (seconds: number) => {
      const events: SimEvent[] = [];
      for (let t = 0; t < seconds; t += SIM_DT) events.push(...step(world, SIM_DT));
      refresh(false);
      return events;
    },
    visibleCount: () => visible.reduce((a, v) => a + v, 0),
    visible: () => visible,
    fx,
    energyIn,
    flashScreen,
    keeperView,
    perf,
    bench,
  };
}
