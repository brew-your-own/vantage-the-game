import { CAMPAIGN_CODES } from './campaignData';
import { type Dials, type LevelCode, canonicalDials, formatLevelCode, terrainFor, worldOptionsFor, parseLevelCode } from './levelCode';
import { type World, type WorldOptions, createWorld, totalEnergy } from './world';

/** What makes a level: its code (terrain seed), its world options, and the par time. */
export interface LevelSpec {
  code: number;
  /** The tier it is played at (index), or null outside the tiers (the tutorial). */
  tier: number | null;
  /** Seconds; finishing within par earns a star. */
  par: number;
  /** How the world is set up (Relays, reach, moss, beam, Moths). */
  options: WorldOptions;
  /** The level code's shaping dials (levelCode.ts); the tier dial is not here, it is `options`. */
  dials?: Dials;
}

/** Share of the island's energy to hold at the summit for the energy star, when a level has no tier (tests). */
export const ENERGY_SHARE = 0.5;

/**
 * Par: seconds, plus seconds per Relay; finishing within it earns a star. Tuned on a strong
 * player's tier III runs (v1.6.2 play log: about 18 s per Relay, all included). The first
 * two tiers allow newcomers a little more, the hunting tiers less.
 */
export const PAR: readonly [number, number] = [30, 25];

export const parFor = (relays: number, [base, perRelay]: readonly [number, number] = PAR) => base + perRelay * relays;

/** Campaign levels per tier: difficulty steps up every this many levels. */
export const LEVELS_PER_TIER = 10;

/** A band of campaign levels sharing one difficulty. */
export interface Tier {
  name: string;
  /** World options for every level of the tier (Relays, reach, moss, beam, Moths). */
  options: WorldOptions;
  /**
   * Share of the island's energy (the Wisp's, the moss's, the Relays', the Moths'; it only moves
   * around, never leaves) to hold at the summit for the energy star.
   */
  energyShare: number;
  /** Par: seconds, plus seconds per Relay (absent: PAR). */
  par?: readonly [number, number];
}

/**
 * The difficulty steps, one per ten levels: more Relays, drained from closer, less moss to
 * live on, a faster beam that drains harder, and more Moths hatching from lit moss. Past
 * Foothills, Relays carry lamps of their own: one in Uplands, one more each tier. From Crags
 * on the Keeper hunts: it searches where it lost the Wisp, its beam fades less as Relays fall,
 * and Relay beams hold the Wisp too. Tuned with the playtest bot (npm run playtest) and a
 * strong player's play logs.
 */
// biome-ignore format: a table, one tier to a line, to compare the tiers' numbers
export const TIERS: readonly Tier[] = [
  { name: 'Foothills', options: { relays: 3, relayReach: 10, mossDensity: 0.08, beamScale: 1, drainScale: 1, hatchScale: 1 }, energyShare: 0.4, par: [45, 25] },
  { name: 'Uplands', options: { relays: 4, relayReach: 9, mossDensity: 0.065, beamScale: 1.15, drainScale: 1.25, hatchScale: 1.5, relayLamps: 1 }, energyShare: 0.5, par: [45, 25] },
  { name: 'Ridges', options: { relays: 5, relayReach: 8, mossDensity: 0.05, beamScale: 1.3, drainScale: 1.5, hatchScale: 2, relayLamps: 2 }, energyShare: 0.6 },
  {
    name: 'Crags',
    options: { relays: 5, relayReach: 7, mossDensity: 0.04, beamScale: 1.45, drainScale: 1.8, hatchScale: 2.75, relayLamps: 3, relayLampsHold: true, searchTime: 5, keeperFade: 0.5 },
    energyShare: 0.75,
    par: [20, 20],
  },
  {
    name: 'Peaks',
    options: { relays: 6, relayReach: 6, mossDensity: 0.035, beamScale: 1.55, drainScale: 1.95, hatchScale: 3.1, relayLamps: 4, relayLampsHold: true, searchTime: 7, keeperFade: 0 },
    energyShare: 0.8,
    par: [20, 20],
  },
];

/** Tier index of a campaign level index. */
export const tierOf = (index: number) => Math.min(TIERS.length - 1, Math.floor(index / LEVELS_PER_TIER));

/** Tier free level codes (typed, linked or random) are played at. */
export const FREE_TIER = 1;

const spec = (code: number, tier: number): LevelSpec => {
  const options = TIERS[tier].options;
  return { code, tier, par: parFor(options.relays, TIERS[tier].par), options };
};

/** The hand-picked campaign, easiest first, in tiers of LEVELS_PER_TIER. */
export const CAMPAIGN: readonly LevelSpec[] = CAMPAIGN_CODES.map((code, i) => spec(code, tierOf(i)));

/** The spec for any level code: the campaign's when it is part of it, else FREE_TIER's. */
export function specFor(code: number): LevelSpec {
  return CAMPAIGN.find((s) => s.code === code) ?? spec(code, FREE_TIER);
}

/** The spec for a code played at a given tier (the dev level explorer). */
export const specAt = (code: number, tier: number): LevelSpec => spec(code, tier);

/** Index of a code in the campaign, or -1 for a free code. */
export const campaignIndex = (code: number) => CAMPAIGN.findIndex((s) => s.code === code);

/** The tier (index) a code is played at without a tier dial: its campaign tier, else FREE_TIER. */
export function ownTier(seed: number): number {
  const i = campaignIndex(seed);
  return i >= 0 ? tierOf(i) : FREE_TIER;
}

/** The tier (index) of a spec, or -1 when its options are not a tier's (the tutorial). */
export const tierOfSpec = (s: LevelSpec) => s.tier ?? -1;

/** The level a code stands for. A bare campaign code is that campaign level. */
export function specFromCode(code: LevelCode): LevelSpec {
  const { s: tierDial, ...dials } = canonicalDials(code.seed, code.dials, ownTier(code.seed));
  const shaped = Object.keys(dials).length > 0;
  const i = campaignIndex(code.seed);
  if (i >= 0 && tierDial === undefined && !shaped) return CAMPAIGN[i];
  const base = spec(code.seed, tierDial === undefined ? ownTier(code.seed) : tierDial - 1);
  return shaped ? { ...base, dials } : base;
}

/** The level a code's text stands for, or null if it can't be read (a code from a loaded log can be anything). */
export function specFromText(text: string): LevelSpec | null {
  const parsed = parseLevelCode(text);
  return parsed.ok ? specFromCode(parsed.code) : null;
}

/** A spec's canonical level code: its seed, then any dials that change something. */
export function levelCodeOf(s: LevelSpec): string {
  const tier = tierOfSpec(s);
  const dials: Dials = { ...s.dials, ...(tier >= 0 ? { s: tier + 1 } : {}) };
  return formatLevelCode({ seed: s.code, dials: canonicalDials(s.code, dials, ownTier(s.code)) });
}

/** Index of a spec in the campaign: only a campaign level's own bare code counts. Else -1. */
export function campaignIndexOf(s: LevelSpec): number {
  const i = campaignIndex(s.code);
  return i >= 0 && levelCodeOf(s) === String(s.code) ? i : -1;
}

/** The world a spec starts as: its seed's land, shaped by its dials, set up by its tier. */
export function buildWorld(s: Pick<LevelSpec, 'code' | 'options' | 'dials'>): World {
  return createWorld(terrainFor(s.code, s.dials), s.code, worldOptionsFor(s.options, s.dials));
}

/** The tier's share of the island's energy to keep for the energy star (ENERGY_SHARE without a tier). */
export const energyShareOf = (spec: LevelSpec) => TIERS[tierOfSpec(spec)]?.energyShare ?? ENERGY_SHARE;

/**
 * Energy to hold at the summit for the energy star: the tier's share of all the island's
 * energy. That total never changes in play (every rule conserves it), so the goal is the same
 * from the first moment to the last.
 */
export function energyStarFor(world: World, spec: LevelSpec): number {
  return Math.ceil(energyShareOf(spec) * totalEnergy(world));
}

/** Stars for a won level: one for winning, one for energy left, one for time within par. */
export function starsFor(world: World, spec: LevelSpec): number {
  if (world.status !== 'won') return 0;
  return 1 + (world.player.energy >= energyStarFor(world, spec) ? 1 : 0) + (world.time <= spec.par ? 1 : 0);
}

/**
 * The tutorial: one Relay (drained from within 10 tiles, like the first campaign level), a
 * half-speed beam that drains at half rate, no Moths until they are taught, and extra energy, on a level whose route is checked by tests
 * (scripts/tutorialRoute.ts). Picked with scripts/pickTutorial.ts.
 */
export const TUTORIAL_OPTIONS: WorldOptions = {
  relays: 1,
  beamScale: 0.5,
  drainScale: 0.5,
  // No Moths hatch until the Moth step is done (see tutorialHatchScale in src/tutorial.ts).
  hatchScale: 0,
  startEnergy: 15,
  relayReach: 10,
};
export const TUTORIAL: LevelSpec = { code: 493, tier: null, par: 600, options: TUTORIAL_OPTIONS };
