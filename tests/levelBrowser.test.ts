import { describe, expect, it } from 'vitest';
import { CAMPAIGN, FREE_TIER, levelCodeOf } from '../src/core/levels';
import { type Run, noActions, summarize } from '../src/storage/playLog';
import { playedFreeLevels } from '../src/ui/levelBrowser';

function run(over: Partial<Run>): Run {
  return {
    code: String(CAMPAIGN[0].code),
    campaign: 1,
    tier: 1,
    build: 'test',
    started: '2026-12-20T00:00:00.000Z',
    outcome: 'won',
    time: 80,
    par: 120,
    stars: 2,
    energyStart: 12,
    energyEnd: 20,
    energyPeak: 25,
    burned: 3,
    leeched: 1,
    relays: 6,
    relaysDrained: 6,
    relayTimes: [],
    litTime: 4,
    spotted: 1,
    actions: noActions(),
    ...over,
  };
}

const free = (code: string, tier: number, over: Partial<Run> = {}) => run({ code, campaign: null, tier, ...over });

describe('the level browser’s other levels', () => {
  it('only levels outside the campaign, in the order first played, with their numbers', () => {
    const log = [
      free('254882-s5', 5, { outcome: 'lost', cause: 'beam', stars: 0 }),
      run({}),
      free('777', 2),
      free('254882-s5', 5, { stars: 3, time: 60 }),
    ];
    const played = playedFreeLevels(summarize(log, {}));
    expect(played.map((p) => p.stats.code)).toEqual(['254882-s5', '777']);
    expect(played[0].stats).toMatchObject({ tries: 2, won: 1, bestStars: 3, bestTime: 60 });
  });

  it('each code reads back as its level: the same code, at its tier', () => {
    const played = playedFreeLevels(summarize([free('254882-s5', 5), free('777', 2), free('123-h2t4', 2)], {}));
    expect(played.map((p) => p.spec && levelCodeOf(p.spec))).toEqual(['254882-s5', '777', '123-h2t4']);
    expect(played.map((p) => p.spec?.tier)).toEqual([4, FREE_TIER, FREE_TIER]);
  });

  it('a code from a loaded log that is not a level code keeps its numbers, with no level', () => {
    const played = playedFreeLevels(summarize([free('<b>not a code</b>', 2)], {}));
    expect(played).toHaveLength(1);
    expect(played[0].spec).toBeNull();
    expect(played[0].stats.tries).toBe(1);
  });

  it('none when only campaign levels were played', () => {
    expect(playedFreeLevels(summarize([run({})], { [String(CAMPAIGN[1].code)]: 3 }))).toEqual([]);
  });
});
