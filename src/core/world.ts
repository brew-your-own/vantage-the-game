import {
  BEAM,
  EYE_HEIGHT,
  HEX_SIZE,
  HUSK_HEIGHT,
  KEEPER_HEIGHT,
  PLINTH_HEIGHT,
  RELAY_ENERGY,
  RELAY_HEIGHT,
  RELAY_LAMP,
  SHARD_HEIGHT,
  SPIRE_STEP,
} from './constants';
import { hiddenFromLamp, pickKeeperCell, pickLampRelays, pickRelayCells, pickStartCell, raisePinnacles } from './level';
import { Rng } from './rng';
import { cellTop } from './surface';
import type { Terrain } from './terrain';

/** Energy stored in each kind of object. Creating one costs exactly this; harvesting returns it. */
export const ENERGY: Readonly<Record<EntityKind, number>> = {
  moss: 1,
  shard: 2,
  husk: 3,
  seed: 2,
};

/** Kinds the player can create. */
export const PLACEABLE: readonly EntityKind[] = ['shard', 'husk', 'seed'];

interface EntityBase {
  readonly id: number;
}

/** Lumen moss: lit long enough, it may hatch into a Moth. */
export interface MossEntity extends EntityBase {
  readonly kind: 'moss';
  /** Seconds spent in the beam (for display; hatching is a per-second chance). */
  lit: number;
}

/** A Shard: a block to stack. */
export interface ShardEntity extends EntityBase {
  readonly kind: 'shard';
}

/** A Husk: a body the Wisp can move into, or left behind as a decoy. */
export interface HuskEntity extends EntityBase {
  readonly kind: 'husk';
  /** Energy the Keeper's beam has drained out of it so far. */
  drained: number;
}

/** A Seed, and the Spire it grows into once fed. */
export interface SeedEntity extends EntityBase {
  readonly kind: 'seed';
  /** Completed growth levels (0: still a Seed). */
  level: number;
  /** Energy fed into it so far (each feed buys one level). */
  fed: number;
  /** Seconds left until the level it is growing completes (0: not growing). */
  grow: number;
}

/** An object on a tile. */
export type Entity = MossEntity | ShardEntity | HuskEntity | SeedEntity;
export type EntityKind = Entity['kind'];
export type EntityOf<K extends EntityKind> = Extract<Entity, { kind: K }>;

/** A Moth: drifts from tile to tile toward energy, eats moss, and drains the Wisp. */
export interface Moth {
  readonly id: number;
  cell: number;
  /** Tile it came from, for smooth rendering of the current move. */
  prevCell: number;
  energy: number;
  /** Seconds since its last move. */
  clock: number;
  /** Seconds spent on the Wisp's tile since it last drained a unit. */
  leechClock: number;
}

/** Energy stored in an entity (a Spire holds everything fed into it). */
export function entityEnergy(e: Entity): number {
  if (e.kind === 'seed') return ENERGY.seed + e.fed;
  if (e.kind === 'husk') return ENERGY.husk - e.drained;
  return ENERGY[e.kind];
}

/** Solid height an entity adds to its tile's column. */
export function entityHeight(e: Entity): number {
  switch (e.kind) {
    case 'shard':
      return SHARD_HEIGHT;
    case 'seed':
      return e.level * SPIRE_STEP;
    case 'husk':
      return HUSK_HEIGHT;
    case 'moss':
      return 0;
  }
}

/**
 * Does this entity hold things up? Shards, and Spires with at least one grown level
 * (a growing Spire still holds up its completed levels; nothing new can be put on it).
 */
export function isSupport(e: Entity): boolean {
  return e.kind === 'shard' || (e.kind === 'seed' && e.level > 0);
}

/** Can the Wisp inhabit this entity? Husks, and grown Spires (it stands on top). */
export function isBody(e: Entity | undefined): boolean {
  return e?.kind === 'husk' || (e?.kind === 'seed' && e.level > 0);
}

export interface Player {
  /** Cell of the Wisp's current body: a Husk, or a grown Spire, on top of that cell's stack. */
  cell: number;
  energy: number;
}

export interface Keeper {
  /** The tile the tower stands on. Nothing else can be placed there. */
  readonly cell: number;
}

/**
 * A lamp: a source of a sweeping beam. The Keeper's lamp is always `world.lamps[0]`; other
 * lamps (on Relays, in later tiers) follow the same rules with their own settings.
 */
export interface Lamp {
  /** What powers it: the Keeper (dark once every Relay is drained), or one Relay (by index). */
  readonly source: { kind: 'keeper' } | { kind: 'relay'; relay: number };
  /** The tile it stands on; its own column never shadows its light. */
  readonly cell: number;
  /** Height of the lamp above its tile's top. */
  readonly height: number;
  /** How far its light reaches, horizontally in world units. Absent: no limit. */
  readonly range?: number;
  /** Multipliers on BEAM's width, turning speed and drain rate. */
  readonly widthScale: number;
  readonly speedScale: number;
  readonly drainScale: number;
  /** Stops and holds the Wisp (and empty Husks) it finds, instead of sweeping past. */
  readonly holds: boolean;
  /** Moss in its light can hatch into Moths. */
  readonly hatches: boolean;
  /** Horizontal direction of the beam's centre, radians (bearing = atan2(dz, dx)). */
  yaw: number;
  /**
   * The beam has found the Wisp and holds it: it stops sweeping and follows the Wisp until
   * the Wisp is out of the beam (or scatters).
   */
  locked?: boolean;
  /**
   * The tile of an empty Husk the beam has found and holds while it drains it into moss.
   * The Wisp comes first: the beam leaves a Husk to hold a Wisp it finds.
   */
  husk?: number;
  /** Bearing the Wisp was last seen at while held. */
  seen?: number;
  /** Searching where it lost the Wisp (SEARCH): seconds left, and which way it swings now. */
  search?: { left: number; dir: 1 | -1 };
  /** Seconds spent draining since this lamp last took a unit of energy. */
  drainClock: number;
  /** The beam lit the Wisp at the end of the last step (sim.ts keeps it; a dark lamp lights nothing). */
  lit?: boolean;
}

/**
 * A Relay's lamp (RELAY_LAMP), pointing `yaw`. `relay` is the Relay's index in world.relays.
 */
export function relayLampAt(relay: number, cell: number, yaw: number, holds = false): Lamp {
  return {
    source: { kind: 'relay', relay },
    cell,
    height: RELAY_LAMP.height,
    range: RELAY_LAMP.rangeTiles * HEX_SIZE * Math.sqrt(3),
    widthScale: RELAY_LAMP.widthScale,
    speedScale: RELAY_LAMP.speedScale,
    drainScale: RELAY_LAMP.drainScale,
    holds,
    hatches: false,
    yaw,
    drainClock: 0,
  };
}

/** The Keeper's own lamp, on top of its tower, at full strength. */
export function keeperLampAt(cell: number, yaw: number): Lamp {
  return {
    source: { kind: 'keeper' },
    cell,
    height: KEEPER_HEIGHT,
    widthScale: 1,
    speedScale: 1,
    drainScale: 1,
    holds: true,
    hatches: true,
    yaw,
    drainClock: 0,
  };
}

export type GameStatus = 'playing' | 'lost' | 'won';

/** A pylon feeding the Keeper's lamp. Drained from above, it gives up its energy. */
export interface Relay {
  readonly cell: number;
  drained: boolean;
}

/** Per-level settings beyond the terrain (see core/levels.ts). */
export interface WorldOptions {
  /** Number of Relays to place. */
  relays: number;
  /** Beam turning speed multiplier (the tutorial uses a slower beam). Default 1. */
  beamScale?: number;
  /** Relays can only be drained from within this many tiles. Default: any distance. */
  relayReach?: number;
  /** Fraction of tiles that start with moss. Default MOSS_DENSITY. */
  mossDensity?: number;
  /** Moth hatching rate multiplier. Default 1. */
  hatchScale?: number;
  /** Beam drain rate multiplier (energy per second in the beam). Default 1. */
  drainScale?: number;
  /** Energy the Wisp starts with. Default START_ENERGY. */
  startEnergy?: number;
  /** Where the Keeper stands (the title screen places it). Default: picked from the terrain. */
  keeperCell?: number;
  /** Which hilltop the Keeper takes, 0 (lowest) to KEEPER_SUMMIT (highest, the default). */
  keeperHeight?: number;
  /** How many Relays carry a lamp of their own (RELAY_LAMP). Default 0. */
  relayLamps?: number;
  /** Relay lamps hold the Wisp they find, like the Keeper's, instead of sweeping past. Default false. */
  relayLampsHold?: boolean;
  /**
   * Relays stand on pinnacles: each Relay's tile rises at least this many levels above its
   * highest neighbour, with cliff sides (the l dial). Default 0: Relays stand on the land.
   */
  pinnacle?: number;
  /** Seconds the Keeper's beam searches where it lost the Wisp (SEARCH). Default 0: it sweeps on. */
  searchTime?: number;
  /**
   * How much the Keeper's beam narrows and slows as Relays are drained: 1 (the default) fully,
   * down to 40% of its width and half its speed with every Relay drained; 0 not at all.
   */
  keeperFade?: number;
}

const DEFAULT_OPTIONS: WorldOptions = { relays: 4 };

/** What a level's options set for play, with every default filled in (see WorldOptions). */
export interface Rules {
  /** Beam turning speed multiplier. */
  beamScale: number;
  /** Relays can only be drained from within this many tiles (Infinity: any distance). */
  relayReach: number;
  /** Moth hatching rate multiplier (the tutorial changes it as it goes). */
  hatchScale: number;
  /** Beam drain rate multiplier. */
  drainScale: number;
  /** Seconds the Keeper searches where it lost the Wisp (0: it sweeps on). */
  searchTime: number;
  /** How much the Keeper's beam fades as Relays are drained (1: fully, 0: not at all). */
  keeperFade: number;
}

/** A level's rules from its options. */
export function rulesFor(options: Partial<WorldOptions>): Rules {
  return {
    beamScale: options.beamScale ?? 1,
    relayReach: options.relayReach ?? Infinity,
    hatchScale: options.hatchScale ?? 1,
    drainScale: options.drainScale ?? 1,
    searchTime: options.searchTime ?? 0,
    keeperFade: options.keeperFade ?? 1,
  };
}

/**
 * Everything that changes during play. Each cell holds a stack of objects, bottom first:
 * zero or more Shards, optionally topped by one Husk, Seed or Moss.
 */
export interface World {
  readonly terrain: Terrain;
  readonly stacks: Entity[][];
  readonly player: Player;
  readonly keeper: Keeper;
  /** Every beam on the land; the Keeper's lamp first (see keeperLamp). */
  readonly lamps: Lamp[];
  readonly moths: Moth[];
  readonly relays: Relay[];
  status: GameStatus;
  /** Simulated seconds since the level started. */
  time: number;
  /** RNG state for gameplay randomness (Scatter, drain moss, later moths). */
  rngState: number;
  nextId: number;
  /** The level's rules, resolved from its WorldOptions. */
  readonly rules: Rules;
}

const START_ENERGY = 10;
/** Fraction of tiles that start with moss on them, by default. */
export const MOSS_DENSITY = 0.1;

/**
 * A level's world on `land`. The Keeper, the start and the Relays are placed on the land as
 * generated; Relay pinnacles (WorldOptions.pinnacle) then rise under the Relays, on a copy, so
 * a code keeps its layout whatever its pinnacles.
 */
export function createWorld(land: Terrain, seed: number, options: WorldOptions = DEFAULT_OPTIONS): World {
  const stacks: Entity[][] = land.grid.cells.map(() => []);
  const keeperCell = options.keeperCell ?? pickKeeperCell(land, seed, options.keeperHeight);
  const startCell = pickStartCell(land, seed, keeperCell);
  const relayCells = pickRelayCells(land, seed, keeperCell, startCell, options.relays);
  const terrain = options.pinnacle ? raisePinnacles(land, relayCells, options.pinnacle) : land;
  const rng = new Rng((seed ^ 0x3c6ef372) >>> 0);
  let yaw = rng.range(0, Math.PI * 2);
  if (!hiddenFromLamp(terrain, keeperCell, startCell)) {
    // No hiding place to start in: the beam has just swept past, giving a full turn to act.
    const k = cellTop(terrain, keeperCell);
    const p = cellTop(terrain, startCell);
    yaw = Math.atan2(p.z - k.z, p.x - k.x) + BEAM.halfAngle + 0.05;
  }
  const world: World = {
    terrain,
    stacks,
    player: { cell: startCell, energy: options.startEnergy ?? START_ENERGY },
    keeper: { cell: keeperCell },
    lamps: [keeperLampAt(keeperCell, yaw)],
    moths: [],
    relays: relayCells.map((cell) => ({ cell, drained: false })),
    status: 'playing',
    time: 0,
    rngState: (seed ^ 0x9e3779b9) >>> 0,
    nextId: 1,
    rules: rulesFor(options),
  };
  // Relay lamps start facing away from the Wisp, so the first moments are its own.
  const start = cellTop(terrain, startCell);
  const cells = world.relays.map((r) => r.cell);
  for (const i of pickLampRelays(terrain, keeperCell, cells, startCell, options.relayLamps ?? 0, RELAY_LAMP)) {
    const c = cellTop(terrain, cells[i]);
    world.lamps.push(relayLampAt(i, cells[i], Math.atan2(start.z - c.z, start.x - c.x) + Math.PI, options.relayLampsHold));
  }
  spawn(world, world.player.cell, 'husk');

  for (let i = 0; i < terrain.grid.count; i++) {
    if (i !== world.player.cell && !isStructure(world, i) && rng.next() < (options.mossDensity ?? MOSS_DENSITY)) spawn(world, i, 'moss');
  }
  return world;
}

/** The Relay standing on `cell`, if any. */
export function relayAt(world: World, cell: number): Relay | undefined {
  return world.relays.find((r) => r.cell === cell);
}

/** Tiles occupied by the Keeper or a Relay: nothing can be placed or laid there. */
export function isStructure(world: World, cell: number): boolean {
  return cell === world.keeper.cell || relayAt(world, cell) !== undefined;
}

/** Once every Relay is drained the lamp goes out: no beam, and the summit can be taken. */
export function keeperDark(world: World): boolean {
  return world.relays.length > 0 && world.relays.every((r) => r.drained);
}

/** The Keeper's lamp. */
export function keeperLamp(world: World): Lamp {
  return world.lamps[0];
}

/** Is a lamp burning? The Keeper's goes dark with the last Relay; a Relay's with its Relay. */
export function lampOn(world: World, lamp: Lamp): boolean {
  return lamp.source.kind === 'keeper' ? !keeperDark(world) : !world.relays[lamp.source.relay].drained;
}

/**
 * A lamp's beam right now: half-width (radians), turning speed (radians per second) and
 * drain rate multiplier. The Keeper's weakens as Relays are drained: narrower and slower.
 */
export function lampParams(world: World, lamp: Lamp): { halfAngle: number; speed: number; drainScale: number } {
  let width = 1;
  let speed = 1;
  if (lamp.source.kind === 'keeper') {
    const total = world.relays.length;
    const left = world.relays.filter((r) => !r.drained).length;
    const f = total === 0 ? 1 : left / total;
    const fade = world.rules.keeperFade;
    width = 1 - fade * 0.6 * (1 - f);
    speed = 1 - fade * 0.5 * (1 - f);
  }
  return {
    halfAngle: BEAM.halfAngle * width * lamp.widthScale,
    speed: BEAM.speed * speed * lamp.speedScale * world.rules.beamScale,
    drainScale: lamp.drainScale * world.rules.drainScale,
  };
}

/** The Keeper's beam right now (see lampParams). */
export function beamParams(world: World): { halfAngle: number; speed: number } {
  const { halfAngle, speed } = lampParams(world, keeperLamp(world));
  return { halfAngle, speed };
}

/** A new entity of `kind`, as created (nothing grown, fed, lit or drained yet). */
function newEntity<K extends EntityKind>(id: number, kind: K): EntityOf<K> {
  const fresh: { [T in EntityKind]: () => EntityOf<T> } = {
    moss: () => ({ id, kind: 'moss', lit: 0 }),
    shard: () => ({ id, kind: 'shard' }),
    husk: () => ({ id, kind: 'husk', drained: 0 }),
    seed: () => ({ id, kind: 'seed', level: 0, fed: 0, grow: 0 }),
  };
  return fresh[kind]() as EntityOf<K>;
}

/** Puts a new entity of `kind` on top of `cell`'s stack. */
export function spawn<K extends EntityKind>(world: World, cell: number, kind: K): EntityOf<K> {
  const e = newEntity(world.nextId++, kind);
  world.stacks[cell].push(e);
  return e;
}

export function topOf(world: World, cell: number): Entity | undefined {
  const s = world.stacks[cell];
  return s[s.length - 1];
}

/**
 * World Y of the surface on which the next object would rest: the top of the supporting
 * objects (Shards, grown Spires) at the bottom of the stack.
 */
export function supportY(world: World, cell: number): number {
  let y = cellTop(world.terrain, cell).y;
  if (cell === world.keeper.cell) return y + (keeperDark(world) ? PLINTH_HEIGHT : KEEPER_HEIGHT);
  if (relayAt(world, cell)) return y + RELAY_HEIGHT;
  for (const e of world.stacks[cell]) {
    if (!isSupport(e)) break;
    y += entityHeight(e);
  }
  return y;
}

/** World Y of the top of the solid column on a cell (blocks sight), or -Infinity if none. */
export function columnTop(world: World, cell: number): number {
  const base = cellTop(world.terrain, cell).y;
  if (cell === world.keeper.cell) return base + (keeperDark(world) ? PLINTH_HEIGHT : KEEPER_HEIGHT);
  if (relayAt(world, cell)) return base + RELAY_HEIGHT;
  let y = base;
  let top = -Infinity;
  for (const e of world.stacks[cell]) {
    const h = entityHeight(e);
    if (h > 0) {
      y += h;
      top = y;
    }
  }
  return top;
}

export function mothsOn(world: World, cell: number): Moth[] {
  return world.moths.filter((m) => m.cell === cell);
}

export function spawnMoth(world: World, cell: number, energy: number): Moth {
  const m: Moth = { id: world.nextId++, cell, prevCell: cell, energy, clock: 0, leechClock: 0 };
  world.moths.push(m);
  return m;
}

/** Eye position of a Wisp in a body on `cell` (on top of that cell's Shards). */
export function eyeOn(world: World, cell: number): { x: number; y: number; z: number } {
  const top = cellTop(world.terrain, cell);
  return { x: top.x, y: supportY(world, cell) + EYE_HEIGHT, z: top.z };
}

/** Eye position of the Wisp in its current body. */
export function playerEye(world: World): { x: number; y: number; z: number } {
  return eyeOn(world, world.player.cell);
}

/** Total energy in the world: the player's reserve plus everything in objects and Moths. */
export function totalEnergy(world: World): number {
  let sum = world.player.energy;
  for (const stack of world.stacks) for (const e of stack) sum += entityEnergy(e);
  for (const m of world.moths) sum += m.energy;
  for (const r of world.relays) if (!r.drained) sum += RELAY_ENERGY;
  return sum;
}
