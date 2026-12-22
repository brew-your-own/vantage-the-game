import { describe, expect, it } from 'vitest';
import { CAMPAIGN } from '../src/core/levels';
import { type Run, isRun, mergeLog, noActions, starsInFile, summarize, trimRoutes, worthLogging } from '../src/storage/playLog';

const first = String(CAMPAIGN[0].code);
const second = String(CAMPAIGN[1].code);

function run(over: Partial<Run>): Run {
  return {
    code: first,
    campaign: 1,
    tier: 1,
    build: 'test',
    started: '2026-12-13T00:00:00.000Z',
    outcome: 'lost',
    cause: 'beam',
    time: 100,
    par: 300,
    stars: 0,
    energyStart: 12,
    energyEnd: 0,
    energyPeak: 20,
    burned: 10,
    leeched: 2,
    relays: 3,
    relaysDrained: 1,
    relayTimes: [50],
    litTime: 20,
    spotted: 3,
    actions: noActions(),
    ...over,
  };
}

describe('play log', () => {
  it('summarizes attempts per level, campaign levels first', () => {
    const log = [
      run({ code: '123-h2', campaign: null, tier: 3, outcome: 'quit', cause: undefined }),
      run({}),
      run({ cause: 'moth' }),
      run({ outcome: 'won', cause: undefined, time: 250, stars: 3, energyEnd: 14 }),
      run({ outcome: 'won', cause: undefined, time: 350, stars: 1, energyEnd: 4 }),
    ];
    const [a, b] = summarize(log, {});
    expect(a).toMatchObject({
      code: first,
      campaign: 1,
      tries: 4,
      won: 2,
      lost: 2,
      quit: 0,
      lostToBeam: 1,
      lostToMoth: 1,
      winRate: 0.5,
      bestStars: 3,
      bestTime: 250,
      bestEnergy: 14,
      meanWinTime: 300,
      triesToFirstWin: 3,
      totalTime: 800,
    });
    expect(b).toMatchObject({ code: '123-h2', campaign: null, tier: 3, tries: 1, quit: 1, winRate: null, bestTime: null });
  });

  it('lists campaign levels won before the log, with no attempts', () => {
    const [l] = summarize([], { [second]: 2 });
    expect(l).toMatchObject({ code: second, campaign: 2, tries: 0, bestStars: 2, winRate: null });
  });

  it('skips a level left at once with nothing done', () => {
    expect(worthLogging(run({ outcome: 'quit', time: 2 }))).toBe(false);
    expect(worthLogging(run({ outcome: 'quit', time: 2, actions: { ...noActions(), harvest: 1 } }))).toBe(true);
    expect(worthLogging(run({ outcome: 'lost', time: 2 }))).toBe(true);
  });

  it('merges a downloaded log: new attempts in time order, the ones already here skipped', () => {
    const a = run({ started: '2026-12-13T10:00:00.000Z' });
    const b = run({ started: '2026-12-13T12:00:00.000Z', outcome: 'won', stars: 2 });
    const c = run({ started: '2026-12-13T11:00:00.000Z' });
    const file = { format: 'vantage-play-log', runs: [b, c, { junk: true }] };
    const { result, runs } = mergeLog([a, b], file);
    expect(result).toEqual({ ok: true, added: 1, skipped: 2, total: 3 });
    expect(runs.map((r) => r.started)).toEqual([a.started, c.started, b.started]);
  });

  it('refuses attempts the stats screen could not show safely', () => {
    const bad: Partial<Run>[] = [
      { code: '<img src=x onerror=alert(1)>' },
      { code: '12 ' },
      { campaign: '<b>1</b>' as unknown as number },
      { cause: '<i>' as unknown as 'beam' },
      { stars: 4 },
      { stars: -1 },
      { stars: 1.5 },
      { energyEnd: '<b>' as unknown as number },
      { relaysDrained: NaN },
      { tier: 0 },
    ];
    for (const over of bad) expect(isRun(run(over)), JSON.stringify(over)).toBe(false);
    expect(isRun(run({}))).toBe(true);
    expect(isRun(run({ code: '123-h2k1', campaign: null, outcome: 'quit', cause: undefined }))).toBe(true);
    const file = { format: 'vantage-play-log', runs: bad.map(run) };
    expect(mergeLog([], file).result).toEqual({ ok: true, added: 0, skipped: bad.length, total: 0 });
  });

  it('refuses an attempt whose route isn’t one', () => {
    expect(isRun(run({ route: { moves: '10h3 12c', steps: 40 } }))).toBe(true);
    expect(isRun(run({ route: { moves: '<b>', steps: 40 } }))).toBe(false);
  });

  it('keeps the routes of the latest attempts and of each level’s best win', () => {
    const route = { moves: '1h2', steps: 5 };
    const won = (code: string, stars: number, time: number) => run({ code, outcome: 'won', cause: undefined, stars, time, route });
    const log = [won('7', 2, 90), won('7', 2, 80), won('7', 1, 50), run({ route }), won('8', 1, 70), run({ route }), run({ route })];
    const trimmed = trimRoutes(log, 2);
    expect(trimmed.map((r) => !!r.route)).toEqual([false, true, false, false, true, true, true]);
    // Only the route goes.
    expect({ ...trimmed[0], route }).toEqual(log[0]);
    expect(trimRoutes(log)).toEqual(log);
  });

  it('ignores stars for codes that are not level codes', () => {
    const file = { format: 'vantage-play-log', bestStars: { '<b>9</b>': 3, '12': 2 } };
    expect(starsInFile(file)).toEqual({ '12': 2 });
  });

  it('refuses a file that is not a play log', () => {
    expect(mergeLog([], { hello: 1 }).result.ok).toBe(false);
    expect(mergeLog([], null).result.ok).toBe(false);
  });

  it('reads the stars of a downloaded log: its bestStars, its campaign list, and its attempts', () => {
    const file = {
      format: 'vantage-play-log',
      bestStars: { '123-h2': 2, junk: 'x' },
      campaign: [
        { code: 11, bestStars: 3 },
        { code: 223, bestStars: 0 },
      ],
      runs: [run({ code: '93', outcome: 'won', stars: 2 }), run({ code: '11', outcome: 'won', stars: 1 })],
    };
    expect(starsInFile(file)).toEqual({ '123-h2': 2, '11': 3, '93': 2 });
    expect(starsInFile({ campaign: [{ code: 11, bestStars: 3 }] })).toEqual({});
  });
});
