/**
 * An estimate of how hard a level is, from its tier and the planning bot's route
 * (scripts/solver.ts: solveLevel). The planner freezes time, so it nearly always wins and its
 * energy left says little; how many climbs it needs is what tells levels apart. A tier's beam,
 * drain and Moths make each climb costlier, so the tier counts as much as a climb.
 *
 * Calibrated on the campaign: tier I levels score 2–3, tier V levels 9–11.
 */

/** What the difficulty needs from a plan. */
export interface RouteSummary {
  won: boolean;
  climbs: number;
}

export interface Difficulty {
  /** Tier index plus climbs; null when the bot found no route. */
  score: number | null;
  label: string;
}

/** Highest score for each label, easiest first. */
const BANDS: readonly [number, string][] = [
  [3, 'gentle'],
  [5, 'steady'],
  [7, 'demanding'],
  [9, 'hard'],
];

export function rateDifficulty(tier: number, route: RouteSummary): Difficulty {
  if (!route.won) return { score: null, label: 'no route found' };
  const score = tier + route.climbs;
  const band = BANDS.find(([max]) => score <= max);
  return { score, label: band ? band[1] : 'brutal' };
}
