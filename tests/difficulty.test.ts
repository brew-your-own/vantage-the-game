import { describe, expect, it } from 'vitest';
import { solveLevel } from '../scripts/solver';
import { rateDifficulty } from '../src/core/difficulty';
import { CAMPAIGN, tierOf } from '../src/core/levels';

describe('rateDifficulty', () => {
  it('adds the tier to the climbs and bands the score', () => {
    expect(rateDifficulty(0, { won: true, climbs: 2 })).toEqual({ score: 2, label: 'gentle' });
    expect(rateDifficulty(1, { won: true, climbs: 4 })).toEqual({ score: 5, label: 'steady' });
    expect(rateDifficulty(2, { won: true, climbs: 5 })).toEqual({ score: 7, label: 'demanding' });
    expect(rateDifficulty(4, { won: true, climbs: 5 })).toEqual({ score: 9, label: 'hard' });
    expect(rateDifficulty(4, { won: true, climbs: 7 })).toEqual({ score: 11, label: 'brutal' });
  });

  it('has no score when the bot found no route', () => {
    expect(rateDifficulty(3, { won: false, climbs: 16 })).toEqual({ score: null, label: 'no route found' });
  });

  it('rates the first campaign level easier than the last', () => {
    const rate = (i: number) => {
      const spec = CAMPAIGN[i];
      const plan = solveLevel(spec.code, spec.options);
      return rateDifficulty(tierOf(i), { won: plan.won, climbs: plan.climbs.length });
    };
    const first = rate(0);
    const last = rate(CAMPAIGN.length - 1);
    expect(['gentle', 'steady']).toContain(first.label);
    expect(['hard', 'brutal']).toContain(last.label);
    // Two bot plans: about a second here, several on a slower CI runner.
  }, 60_000);
});
