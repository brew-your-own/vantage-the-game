import { CAMPAIGN_CODES } from './campaignData';
import type { World, WorldOptions } from './world';

/** What makes a level: its code (terrain seed), its world options, and the par time. */
export interface LevelSpec {
  code: number;
  relays: number;
  /** Seconds; finishing within par earns a star. */
  par: number;
  /** How the world is set up (Relays, reach, moss, beam, Moths). */
  options: WorldOptions;
}

/** Energy you need left at the summit for the energy star. */
export const ENERGY_STAR = 10;

export const parFor = (relays: number) => 120 + 60 * relays;

/** Campaign levels per tier: difficulty steps up every this many levels. */
export const LEVELS_PER_TIER = 10;

/** A band of campaign levels sharing one difficulty. */
export interface Tier {
  name: string;
  /** World options for every level of the tier (Relays, reach, moss, beam, Moths). */
  options: WorldOptions;
}

/**
 * The difficulty steps, one per ten levels: more Relays, drained from closer, less moss to
 * live on, a faster beam that drains harder, and more Moths hatching from lit moss. From
 * Crags on, some Relays carry a lamp of their own.
 * Tuned with the playtest bot (npm run playtest).
 */
export const TIERS: readonly Tier[] = [
  { name: 'Foothills', options: { relays: 3, relayReach: 10, mossDensity: 0.08, beamScale: 1, drainScale: 1, hatchScale: 1 } },
  { name: 'Uplands', options: { relays: 4, relayReach: 9, mossDensity: 0.065, beamScale: 1.15, drainScale: 1.25, hatchScale: 1.5 } },
  { name: 'Ridges', options: { relays: 5, relayReach: 8, mossDensity: 0.05, beamScale: 1.3, drainScale: 1.5, hatchScale: 2 } },
  { name: 'Crags', options: { relays: 5, relayReach: 7, mossDensity: 0.04, beamScale: 1.45, drainScale: 1.8, hatchScale: 2.75, relayLamps: 1 } },
  { name: 'Peaks', options: { relays: 6, relayReach: 6, mossDensity: 0.035, beamScale: 1.55, drainScale: 1.95, hatchScale: 3.1, relayLamps: 1 } },
];

/** Tier index of a campaign level index. */
export const tierOf = (index: number) => Math.min(TIERS.length - 1, Math.floor(index / LEVELS_PER_TIER));

/** Tier free level codes (typed, linked or random) are played at. */
export const FREE_TIER = 1;

const spec = (code: number, tier: number): LevelSpec => {
  const options = TIERS[tier].options;
  return { code, relays: options.relays, par: parFor(options.relays), options };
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

/** Stars for a won level: one for winning, one for energy left, one for time within par. */
export function starsFor(world: World, spec: LevelSpec): number {
  if (world.status !== 'won') return 0;
  return 1 + (world.player.energy >= ENERGY_STAR ? 1 : 0) + (world.time <= spec.par ? 1 : 0);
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
export const TUTORIAL: LevelSpec = { code: 493, relays: 1, par: 600, options: TUTORIAL_OPTIONS };
