import { BEAM, ECOLOGY, SEARCH } from './constants';
import { hexDistance } from './hex';
import { bearingFrom, findLitHusk, huskInBeam, inLampBeam, lampCanSee, playerLitBy } from './keeper';
import { Rng } from './rng';
import { cellTop } from './surface';
import {
  type Lamp,
  type Moth,
  type World,
  columnTop,
  entityEnergy,
  isStructure,
  lampOn,
  lampParams,
  playerEye,
  spawn,
  spawnMoth,
  supportY,
} from './world';

export type LossCause = 'beam' | 'moth';

export type SimEvent =
  /** A beam drained the Wisp: the Keeper's, or a Relay's (`by`). */
  | { type: 'drained'; energy: number; mossCell: number; by: Lamp['source']['kind'] }
  /** The beam drained a unit out of an empty Husk; `left` is what it still holds (0: gone). */
  | { type: 'huskDrained'; cell: number; left: number; mossCell: number }
  | { type: 'leeched'; cell: number }
  | { type: 'hatched'; cell: number }
  | { type: 'mothAte'; cell: number }
  | { type: 'mothLaid'; cell: number; moss: number }
  | { type: 'spireGrew'; cell: number; level: number }
  /** A beam found the Wisp while no beam lit it (`by`: the first beam that did). */
  | { type: 'spotted'; by: Lamp['source']['kind'] }
  /** A hunting Keeper lost the Wisp and starts searching where it last saw it. */
  | { type: 'searchStarted' }
  /** A searching Keeper found the Wisp again. */
  | { type: 'refound' }
  | { type: 'lost'; cause: LossCause };

/** The length of a simulation step in play, in seconds (20 a second). */
export const SIM_DT = 1 / 20;

/**
 * One fixed simulation step: the beam turns and drains, Spires grow, lit moss hatches,
 * Moths move, eat, drain and lay. Energy is conserved by every rule.
 */
export function step(world: World, dt: number): SimEvent[] {
  if (world.status !== 'playing') return [];
  const events: SimEvent[] = [];
  const rng = new Rng(world.rngState);
  world.time += dt;
  // A dark lamp (the Keeper's once every Relay is drained) doesn't turn, drain, hatch or light.
  const wasLit = world.lamps.some((l) => l.lit);
  const burning = world.lamps.filter((l) => lampOn(world, l));
  for (const lamp of world.lamps) if (!burning.includes(lamp)) lamp.lit = false;
  for (const lamp of burning) turnBeam(world, lamp, dt, events);
  for (const lamp of burning) lamp.lit = beamDrain(world, lamp, dt, rng, events);
  const spotter = burning.find((l) => l.lit);
  if (!wasLit && spotter && world.status === 'playing') events.push({ type: 'spotted', by: spotter.source.kind });
  growSpires(world, dt, events);
  hatchMoss(world, burning, dt, rng, events);
  moveMoths(world, dt, rng, events);

  world.rngState = rng.state;
  return events;
}

const TAU = Math.PI * 2;

/** Turns a lamp's beam on at `speed` radians per second (its own sweeping speed by default). */
export function sweepLamp(world: World, lamp: Lamp, dt: number, speed = lampParams(world, lamp).speed): void {
  lamp.yaw = (lamp.yaw + speed * dt) % TAU;
}

/**
 * A holding beam sweeps until it finds the Wisp, then holds it, centring on it (at
 * BEAM.trackSpeed) for as long as the Wisp stays inside the beam. Once the Wisp is out of the
 * beam (it transferred beyond the beam's edge, or into cover), the beam lets go and sweeps
 * on. It holds an empty Husk it finds the same way, while it drains it. A beam that doesn't
 * hold just sweeps.
 */
function turnBeam(world: World, lamp: Lamp, dt: number, events: SimEvent[]): void {
  const sweep = () => sweepLamp(world, lamp, dt);
  if (!lamp.holds) return void sweep();
  const held = lamp.locked;
  lamp.locked = playerLitBy(world, lamp);
  if (lamp.locked) {
    if (!held && lamp.search) events.push({ type: 'refound' });
    lamp.husk = undefined;
    lamp.search = undefined;
    lamp.seen = bearingFrom(world, lamp, playerEye(world));
    return centreOn(lamp, lamp.seen, dt);
  }
  // A hunting Keeper that just lost the Wisp searches where it last saw it.
  if (held && lamp.source.kind === 'keeper' && world.rules.searchTime > 0) {
    lamp.search = { left: world.rules.searchTime, dir: 1 };
    events.push({ type: 'searchStarted' });
  }
  if (lamp.search && lamp.seen !== undefined) return search(lamp, lamp.search, lamp.seen, dt);
  if (lamp.husk !== undefined && !huskInBeam(world, lamp, lamp.husk)) lamp.husk = undefined;
  lamp.husk ??= findLitHusk(world, lamp);
  if (lamp.husk !== undefined) return centreOn(lamp, bearingFrom(world, lamp, cellTop(world.terrain, lamp.husk)), dt);
  sweep();
}

/** Swings the beam to one end of the arc around `seen`, then back to the other, until time is up. */
function search(lamp: Lamp, s: NonNullable<Lamp['search']>, seen: number, dt: number): void {
  s.left -= dt;
  if (s.left <= 0) {
    lamp.search = undefined;
    return;
  }
  const end = seen + s.dir * SEARCH.arc;
  const d = ((((end - lamp.yaw + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  if (Math.abs(d) <= BEAM.trackSpeed * dt) s.dir = s.dir === 1 ? -1 : 1;
  centreOn(lamp, end, dt);
}

/** Turns a beam toward a bearing, at most BEAM.trackSpeed. */
function centreOn(lamp: Lamp, target: number, dt: number): void {
  const d = ((((target - lamp.yaw + Math.PI) % TAU) + TAU) % TAU) - Math.PI;
  const max = BEAM.trackSpeed * dt;
  lamp.yaw = (((lamp.yaw + Math.max(-max, Math.min(max, d))) % TAU) + TAU) % TAU;
}

/** Spends one unit of the Wisp's energy, or ends the game if there is none left. */
function drainWisp(world: World, cause: LossCause, events: SimEvent[]): boolean {
  if (world.status !== 'playing') return false;
  if (world.player.energy <= 0) {
    world.status = 'lost';
    events.push({ type: 'lost', cause });
    return false;
  }
  world.player.energy -= 1;
  return true;
}

/** A beam drains the Wisp while it lights it, or else the Husk it holds. Returns whether it lights the Wisp. */
function beamDrain(world: World, lamp: Lamp, dt: number, rng: Rng, events: SimEvent[]): boolean {
  if (!playerLitBy(world, lamp)) {
    if (lamp.husk !== undefined) drainHusk(world, lamp, lamp.husk, dt, rng, events);
    else lamp.drainClock = 0;
    return false;
  }
  lamp.drainClock += dt * lampParams(world, lamp).drainScale;
  while (lamp.drainClock >= BEAM.drainInterval && world.status === 'playing') {
    lamp.drainClock -= BEAM.drainInterval;
    // The drained unit falls back to the land as moss. With no empty tile left for it, the
    // Wisp keeps it (energy is never lost).
    const mossCell = randomEmptyCell(world, rng);
    if (mossCell < 0 && world.player.energy > 0) continue;
    if (!drainWisp(world, 'beam', events)) break;
    spawn(world, mossCell, 'moss');
    events.push({ type: 'drained', energy: 1, mossCell, by: lamp.source.kind });
  }
  return true;
}

/** The beam drains a held Husk one unit at a time into moss; an empty Husk is gone. */
function drainHusk(world: World, lamp: Lamp, cell: number, dt: number, rng: Rng, events: SimEvent[]): void {
  lamp.drainClock += dt * lampParams(world, lamp).drainScale;
  while (lamp.drainClock >= BEAM.drainInterval) {
    lamp.drainClock -= BEAM.drainInterval;
    // With no empty tile for the drained unit to fall on as moss, the Husk keeps it.
    const mossCell = randomEmptyCell(world, rng);
    if (mossCell < 0) continue;
    const stack = world.stacks[cell];
    const husk = stack[stack.length - 1];
    if (husk?.kind !== 'husk') return; // turnBeam only holds a lamp on a Husk that is there
    husk.drained += 1;
    const left = entityEnergy(husk);
    if (left <= 0) stack.pop();
    spawn(world, mossCell, 'moss');
    events.push({ type: 'huskDrained', cell, left, mossCell });
    if (left <= 0) {
      lamp.husk = undefined;
      lamp.drainClock = 0;
      return;
    }
  }
}

function growSpires(world: World, dt: number, events: SimEvent[]): void {
  world.stacks.forEach((stack, cell) => {
    const top = stack[stack.length - 1];
    if (top?.kind !== 'seed' || !top.grow) return;
    top.grow -= dt;
    if (top.grow <= 0) {
      top.grow = 0;
      top.level += 1;
      events.push({ type: 'spireGrew', cell, level: top.level });
    }
  });
}

/** Moss in a hatching beam has a small chance per second of hatching into a Moth. */
function hatchMoss(world: World, burning: Lamp[], dt: number, rng: Rng, events: SimEvent[]): void {
  const lamps = burning.filter((l) => l.hatches);
  if (lamps.length === 0) return;
  world.stacks.forEach((stack, cell) => {
    const top = stack[stack.length - 1];
    if (top?.kind !== 'moss' || stack.length !== 1) return;
    const t = cellTop(world.terrain, cell);
    const p = { x: t.x, y: t.y + 0.05, z: t.z };
    if (!lamps.some((l) => inLampBeam(world, l, t) && lampCanSee(world, l, p, cell))) return;
    top.lit += dt;
    if (rng.next() < ECOLOGY.hatchRate * world.rules.hatchScale * dt) {
      stack.pop();
      spawnMoth(world, cell, 1);
      events.push({ type: 'hatched', cell });
    }
  });
}

function moveMoths(world: World, dt: number, rng: Rng, events: SimEvent[]): void {
  const mossCells: number[] = [];
  world.stacks.forEach((s, i) => {
    if (s.length === 1 && s[0].kind === 'moss') mossCells.push(i);
  });

  for (const moth of [...world.moths]) {
    // Draining the Wisp when sharing its tile.
    if (moth.cell === world.player.cell) {
      moth.leechClock += dt;
      while (moth.leechClock >= ECOLOGY.leechInterval && world.status === 'playing') {
        moth.leechClock -= ECOLOGY.leechInterval;
        if (!drainWisp(world, 'moth', events)) break;
        moth.energy += 1;
        events.push({ type: 'leeched', cell: moth.cell });
      }
    } else {
      moth.leechClock = 0;
    }

    moth.clock += dt;
    if (moth.clock < ECOLOGY.mothStep) continue;
    moth.clock = 0;
    moth.prevCell = moth.cell;
    moth.cell = chooseStep(world, moth, mossCells, rng);

    // Eat moss on arrival.
    const stack = world.stacks[moth.cell];
    if (stack.length === 1 && stack[0].kind === 'moss') {
      stack.pop();
      moth.energy += 1;
      mossCells.splice(mossCells.indexOf(moth.cell), 1);
      events.push({ type: 'mothAte', cell: moth.cell });
    }
    if (moth.energy >= ECOLOGY.layAt) layMoss(world, moth, rng, mossCells, events);
  }
}

/** Greedy step toward the strongest pull of nearby moss and the Wisp, with a little jitter. */
function chooseStep(world: World, moth: Moth, mossCells: number[], rng: Rng): number {
  const { grid } = world.terrain;
  const options = [moth.cell];
  for (let d = 0; d < 6; d++) {
    const n = grid.neighbor(moth.cell, d);
    if (n >= 0 && n !== world.keeper.cell) options.push(n);
  }
  const wisp = grid.cells[world.player.cell];
  let best = moth.cell;
  let bestScore = -Infinity;
  for (const c of options) {
    const here = grid.cells[c];
    let score = rng.next() * 0.05;
    for (const m of mossCells) {
      const d = hexDistance(here, grid.cells[m]);
      if (d <= ECOLOGY.mossSense) score += 1 / (1 + d);
    }
    const dw = hexDistance(here, wisp);
    if (dw <= ECOLOGY.wispSense) score += (0.3 * world.player.energy) / (1 + dw);
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  // With nothing to sense, wander.
  if (bestScore < 0.05 + 1e-9) best = options[rng.int(0, options.length - 1)];
  return best;
}

/**
 * A full Moth settles: its energy becomes moss on empty tiles around it, preferring tiles
 * within ECOLOGY.layRadius (in random order), then the nearest empty tiles beyond.
 */
function layMoss(world: World, moth: Moth, rng: Rng, mossCells: number[], events: SimEvent[]): void {
  const { grid } = world.terrain;
  const here = grid.cells[moth.cell];
  const spots: { cell: number; d: number; tie: number }[] = [];
  grid.cells.forEach((c, i) => {
    if (world.stacks[i].length === 0 && !isStructure(world, i) && i !== world.player.cell) {
      spots.push({ cell: i, d: Math.max(hexDistance(c, here), ECOLOGY.layRadius), tie: rng.next() });
    }
  });
  spots.sort((a, b) => a.d - b.d || a.tie - b.tie);
  let laid = 0;
  while (moth.energy > 0 && laid < spots.length) {
    const cell = spots[laid].cell;
    spawn(world, cell, 'moss');
    mossCells.push(cell);
    moth.energy -= 1;
    laid++;
  }
  if (moth.energy === 0) world.moths.splice(world.moths.indexOf(moth), 1);
  events.push({ type: 'mothLaid', cell: moth.cell, moss: laid });
}

/**
 * A random empty tile (no objects, no structure), or -1 when there is none. Random draws
 * first (the usual case, and the draw order levels were tuned with), then a full scan, so a
 * crowded island never makes a drained unit vanish.
 */
function randomEmptyCell(world: World, rng: Rng): number {
  const n = world.terrain.grid.count;
  const empty = (c: number) => world.stacks[c].length === 0 && !isStructure(world, c);
  for (let attempt = 0; attempt < 64; attempt++) {
    const c = rng.int(0, n - 1);
    if (empty(c)) return c;
  }
  const left: number[] = [];
  for (let c = 0; c < n; c++) if (empty(c)) left.push(c);
  return left.length ? rng.pick(left) : -1;
}

/** World Y at which a Moth on `cell` hovers: a little above whatever stands there. */
export function mothHoverY(world: World, cell: number): number {
  const column = columnTop(world, cell);
  return Math.max(supportY(world, cell) + 0.9, column + 0.5);
}
