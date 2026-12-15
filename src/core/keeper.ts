import { BEAM, EYE_HEIGHT } from './constants';

export { BEAM };
import { cellTop } from './surface';
import { type Vec3, segmentClear } from './visibility';
import {
  type Lamp,
  type World,
  columnTop,
  entityEnergy,
  keeperLamp,
  lampOn,
  lampParams,
  playerEye,
  supportY,
} from './world';

/*
 * Lamps and their beams. Each lamp (world.lamps; the Keeper's first) sweeps a wedge of light
 * that terrain and objects shadow. The per-lamp functions take a Lamp; the world-level ones
 * (playerLit, beamEta, keeperSeesBodyAt…) combine every lamp.
 */

const TAU = Math.PI * 2;
const wrap = (a: number) => ((a % TAU) + TAU) % TAU;

/** World position of a lamp's light. */
export function lampPoint(world: World, lamp: Lamp): Vec3 {
  const top = cellTop(world.terrain, lamp.cell);
  return { x: top.x, y: top.y + lamp.height, z: top.z };
}

/** Horizontal bearing from a lamp's tile to a point (radians, atan2(dz, dx)). */
export function bearingFrom(world: World, lamp: Lamp, p: { x: number; z: number }): number {
  const k = cellTop(world.terrain, lamp.cell);
  return Math.atan2(p.z - k.z, p.x - k.x);
}

/** Is a point within a lamp's range (horizontally)? Lamps without a range reach everywhere. */
function inRange(world: World, lamp: Lamp, p: { x: number; z: number }): boolean {
  if (lamp.range === undefined) return true;
  const k = cellTop(world.terrain, lamp.cell);
  return Math.hypot(p.x - k.x, p.z - k.z) <= lamp.range;
}

/** Is a point inside a burning lamp's wedge (and range) right now? Shadows aside. */
export function inLampBeam(world: World, lamp: Lamp, p: { x: number; z: number }): boolean {
  if (!lampOn(world, lamp) || !inRange(world, lamp, p)) return false;
  const d = wrap(bearingFrom(world, lamp, p) - lamp.yaw + Math.PI) - Math.PI;
  return Math.abs(d) <= lampParams(world, lamp).halfAngle;
}

/** Occluders for light: object columns (the lamp's own column is skipped by segmentClear). */
function lightOccluders(world: World) {
  return { columnTop: (cell: number) => columnTop(world, cell) };
}

/**
 * Is there a clear line from a lamp to `p`, within its range? Objects on `ownCell` don't
 * cast shadow on it.
 */
export function lampCanSee(world: World, lamp: Lamp, p: Vec3, ownCell: number): boolean {
  if (!inRange(world, lamp, p)) return false;
  return segmentClear(world.terrain, lampPoint(world, lamp), p, lightOccluders(world), lamp.cell, -1, ownCell);
}

/** Would a lamp see a Wisp standing on `cell` (on top of its Shards)? Head or feet. */
export function lampSeesBodyAt(world: World, lamp: Lamp, cell: number): boolean {
  if (cell === lamp.cell) return true;
  const top = cellTop(world.terrain, cell);
  const base = supportY(world, cell);
  const head = { x: top.x, y: base + EYE_HEIGHT, z: top.z };
  const feet = { x: top.x, y: base + 0.3, z: top.z };
  return lampCanSee(world, lamp, head, cell) || lampCanSee(world, lamp, feet, cell);
}

/** Does a lamp's beam light a body (the Wisp's or a Husk) on `cell` right now? */
function lampLightsBody(world: World, lamp: Lamp, cell: number): boolean {
  return inLampBeam(world, lamp, cellTop(world.terrain, cell)) && lampSeesBodyAt(world, lamp, cell);
}

/**
 * Lamps that count when planning where to hide: the Keeper's (even once dark, so the
 * Keeper's sight stays a fixed map of the land), and those of Relays not yet drained.
 */
function planningLamps(world: World): Lamp[] {
  return world.lamps.filter((l) => l.source.kind === 'keeper' || lampOn(world, l));
}

/**
 * Would a lamp see a Wisp standing on `cell` (on top of its Shards)? Checks the head and
 * the feet, like playerInLampSight, so it can be used to plan where to hide.
 */
export function keeperSeesBodyAt(world: World, cell: number): boolean {
  return planningLamps(world).some((l) => lampSeesBodyAt(world, l, cell));
}

/**
 * Can a lamp see the Wisp at all (ignoring where the beams currently point)?
 * Checks the head and the feet of the current body.
 */
export function playerInLampSight(world: World): boolean {
  return keeperSeesBodyAt(world, world.player.cell);
}

/** keeperSeesBodyAt for every tile (the Keeper's own tile excluded). */
export function keeperSightTiles(world: World): Uint8Array {
  const out = new Uint8Array(world.terrain.grid.count);
  for (let i = 0; i < out.length; i++) {
    if (i !== world.keeper.cell) out[i] = keeperSeesBodyAt(world, i) ? 1 : 0;
  }
  return out;
}

/** Is there an empty Husk (not the Wisp's body) on `cell` that a lamp's beam lights now? */
export function huskInBeam(world: World, lamp: Lamp, cell: number): boolean {
  const stack = world.stacks[cell];
  if (cell === world.player.cell || stack[stack.length - 1]?.kind !== 'husk') return false;
  return lampLightsBody(world, lamp, cell);
}

/** The first empty Husk a lamp's beam lights, if any. */
export function findLitHusk(world: World, lamp: Lamp): number | undefined {
  for (let i = 0; i < world.stacks.length; i++) if (huskInBeam(world, lamp, i)) return i;
  return undefined;
}

/** Is the player lit by this lamp's beam right now? */
export function playerLitBy(world: World, lamp: Lamp): boolean {
  return lampLightsBody(world, lamp, world.player.cell);
}

/** Is the player lit by any beam right now? */
export function playerLit(world: World): boolean {
  return world.lamps.some((l) => playerLitBy(world, l));
}

/**
 * Seconds until a lamp's beam reaches the player: 0 when lit, null if it can't (dark, out
 * of range or shadowed), otherwise the time until the beam's leading edge arrives.
 */
export function lampEta(world: World, lamp: Lamp): number | null {
  if (!lampOn(world, lamp) || !lampSeesBodyAt(world, lamp, world.player.cell)) return null;
  const eye = playerEye(world);
  if (inLampBeam(world, lamp, eye)) return 0;
  const beam = lampParams(world, lamp);
  // Busy draining a Husk, the beam waits until the Husk is empty, then sweeps on from there.
  // lamp.husk is only cleared on the next step, so the Husk may already be gone (harvested
  // between steps): then the beam isn't held.
  const stack = lamp.husk === undefined ? [] : world.stacks[lamp.husk];
  const top = stack[stack.length - 1];
  const hold = top?.kind === 'husk' ? (entityEnergy(top) * BEAM.drainInterval - lamp.drainClock) / beam.drainScale : 0;
  return hold + wrap(bearingFrom(world, lamp, eye) - beam.halfAngle - lamp.yaw) / beam.speed;
}

/** Seconds until the first beam reaches the player (see lampEta); null if none can. */
export function beamEta(world: World): number | null {
  let best: number | null = null;
  for (const l of world.lamps) {
    const eta = lampEta(world, l);
    if (eta !== null && (best === null || eta < best)) best = eta;
  }
  return best;
}

/** Is a tile's top lit by a lamp right now? `inSight`: the tile's precomputed lampVisibleTiles. */
export function tileLit(world: World, lamp: Lamp, cell: number, inSight: boolean): boolean {
  return inSight && inLampBeam(world, lamp, cellTop(world.terrain, cell));
}

/** A lamp's visibility of every tile's top (changes only when objects change). */
export function lampVisibleTiles(world: World, lamp: Lamp = keeperLamp(world)): Uint8Array {
  const out = new Uint8Array(world.terrain.grid.count);
  for (let i = 0; i < out.length; i++) {
    if (i === lamp.cell) continue;
    const t = cellTop(world.terrain, i);
    out[i] = lampCanSee(world, lamp, { x: t.x, y: t.y + 0.02, z: t.z }, i) ? 1 : 0;
  }
  return out;
}

/**
 * What the beams mean for the Wisp right now. It changes only when the beams turn (a
 * simulation step) or the world changes (an action), so the game works it out then, and
 * the HUD and the beam's hum read it every frame.
 */
export interface BeamReport {
  /** Lit by any beam; by the Keeper's; held by a Relay's beam that holds. */
  lit: boolean;
  keeperLit: boolean;
  relayHolds: boolean;
  /** The lamp whose beam reaches the Wisp first (index in world.lamps), and seconds until it does (0: lit; null: none can). */
  next: number;
  eta: number | null;
  /** A searching Keeper can see the Wisp where it is. */
  searchSees: boolean;
}

export function beamReport(world: World): BeamReport {
  const keeper = keeperLamp(world);
  let lit = false;
  let relayHolds = false;
  let keeperLit = false;
  let next = 0;
  let eta: number | null = null;
  world.lamps.forEach((lamp, i) => {
    const on = playerLitBy(world, lamp);
    lit ||= on;
    if (lamp === keeper) keeperLit = on;
    else if (on && lamp.holds) relayHolds = true;
    const e = lampEta(world, lamp);
    if (e !== null && (eta === null || e < eta)) [next, eta] = [i, e];
  });
  const searchSees = !!keeper.search && lampSeesBodyAt(world, keeper, world.player.cell);
  return { lit, keeperLit, relayHolds, next, eta, searchSees };
}
