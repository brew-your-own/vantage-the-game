import { describe, expect, it } from 'vitest';
import {
  CAMPAIGN,
  FREE_TIER,
  LEVELS_PER_TIER,
  TIERS,
  TUTORIAL,
  campaignIndex,
  energyStarFor,
  levelCodeOf,
  specAt,
  specFor,
  specFromCode,
  starsFor,
  tierOf,
} from '../src/core/levels';
import { MAX_RANDOM_CODE, isFairCode, randomLevelAt, seededRandom } from '../src/core/fair';
import { parseLevelCode } from '../src/core/levelCode';
import {
  nextLevel,
  randomTier,
  recordWin,
  sessionLabel,
  sessionUrl,
  startNotices,
  startSession,
  stepTutorial,
  titleUrl,
  trackLook,
  tutorialPanelStep,
  wantsTutorialMoth,
} from '../src/game/session';
import { MOTH_STEP } from '../src/game/tutorial';
import { spawnMoth } from '../src/core/world';

describe('a session', () => {
  it('a campaign level: its spec, world, energy goal and index', () => {
    const s = startSession(CAMPAIGN[4].code);
    expect(s.spec).toBe(CAMPAIGN[4]);
    expect(s.tutorial).toBe(false);
    expect(s.campaignIndex).toBe(4);
    expect(s.energyGoal).toBe(energyStarFor(s.world, s.spec));
    expect(s.world.status).toBe('playing');
    expect({ step: s.tutorialStep, travel: s.lookTravel }).toEqual({ step: 0, travel: 0 });
  });

  it('the tutorial: its own spec, no energy star, not in the campaign', () => {
    const s = startSession(TUTORIAL.code, true);
    expect(s.spec).toBe(TUTORIAL);
    expect(s.energyGoal).toBeNull();
    expect(s.campaignIndex).toBe(-1);
  });

  it('a spec played in place of the code’s own (the level explorer)', () => {
    const played = { ...specFor(CAMPAIGN[0].code), tier: 3, options: TIERS[3].options };
    const s = startSession(CAMPAIGN[0].code, false, played);
    expect(s.spec).toBe(played);
    expect(s.world.relays).toHaveLength(TIERS[3].options.relays);
  });

  it('each start is a new session: nothing carries over from the last', () => {
    const a = startSession(CAMPAIGN[0].code, true);
    a.tutorialStep = 5;
    a.world.player.energy = 999;
    const b = startSession(CAMPAIGN[0].code, true);
    expect(b.tutorialStep).toBe(0);
    expect(b.world).not.toBe(a.world);
    expect(b.world.player.energy).not.toBe(999);
  });
});

describe('the HUD’s name for it', () => {
  it('campaign, tutorial and free levels', () => {
    expect(sessionLabel(startSession(CAMPAIGN[4].code))).toBe(`level 5/${CAMPAIGN.length} · code ${CAMPAIGN[4].code}`);
    expect(sessionLabel(startSession(TUTORIAL.code, true))).toBe('tutorial');
    const free = startSession(999_999);
    expect(sessionLabel(free)).toBe(`level code ${levelCodeOf(free.spec)}`);
  });
});

describe('the next level', () => {
  const randomAt = (tier: number) => specAt(777, tier);

  it('level 1 after the tutorial, the next in the campaign', () => {
    expect(nextLevel(startSession(TUTORIAL.code, true), randomAt)).toBe(CAMPAIGN[0]);
    expect(nextLevel(startSession(CAMPAIGN[4].code), randomAt)).toBe(CAMPAIGN[5]);
  });

  it('after the last campaign level, a random one at its tier (Peaks), with the tier in its code', () => {
    const last = CAMPAIGN.length - 1;
    const next = nextLevel(startSession(CAMPAIGN[last].code), randomAt);
    expect(next.tier).toBe(tierOf(last));
    expect(TIERS[tierOf(last)].name).toBe('Peaks');
    expect(levelCodeOf(next)).toBe(`777-s${tierOf(last) + 1}`);
    // Played from that code, it is the same level: stars, links and logs agree.
    const parsed = parseLevelCode(levelCodeOf(next));
    if (!parsed.ok) throw new Error(parsed.error);
    expect(specFromCode(parsed.code)).toMatchObject({ code: 777, tier: next.tier, options: next.options });
  });

  it('after a free level, a random one at its tier', () => {
    expect(nextLevel(startSession(999_999), randomAt).tier).toBe(FREE_TIER);
    const peaks = specAt(999_999, 4);
    expect(nextLevel(startSession(peaks.code, false, peaks), randomAt).tier).toBe(4);
  });
});

describe('the tier of a random level (N)', () => {
  it('a campaign level’s tier', () => {
    expect(randomTier(startSession(CAMPAIGN[0].code))).toBe(0);
    expect(randomTier(startSession(CAMPAIGN[LEVELS_PER_TIER * 2 + 3].code))).toBe(2);
    expect(randomTier(startSession(CAMPAIGN[CAMPAIGN.length - 1].code))).toBe(TIERS.length - 1);
  });

  it('a free level’s own tier dial, or FREE_TIER without one', () => {
    const typed = (code: string) => {
      const parsed = parseLevelCode(code);
      if (!parsed.ok) throw new Error(parsed.error);
      const spec = specFromCode(parsed.code);
      return startSession(spec.code, false, spec);
    };
    expect(randomTier(typed('999999-s5'))).toBe(4);
    expect(randomTier(typed('999999-s1'))).toBe(0);
    expect(randomTier(typed('999999'))).toBe(FREE_TIER);
  });

  it('FREE_TIER in the tutorial and on the title screen (no level)', () => {
    expect(randomTier(startSession(TUTORIAL.code, true))).toBe(FREE_TIER);
    expect(randomTier(null)).toBe(FREE_TIER);
  });
});

describe('a random level at a tier', () => {
  it('is fair at that tier, carries it, and is never a campaign code', () => {
    for (const tier of [FREE_TIER, TIERS.length - 1]) {
      const s = randomLevelAt(tier, seededRandom(tier + 1));
      expect(s.tier).toBe(tier);
      expect(s.options).toBe(TIERS[tier].options);
      expect(campaignIndex(s.code)).toBe(-1);
      expect(isFairCode(s.code, s.options)).toBe(true);
    }
  });

  it('skips a campaign code', () => {
    const rolls = [(CAMPAIGN[0].code - 1 + 0.5) / MAX_RANDOM_CODE, (777 - 1 + 0.5) / MAX_RANDOM_CODE];
    let n = 0;
    const s = randomLevelAt(0, () => rolls[Math.min(n++, 1)], 1);
    expect(s.code).toBe(777);
  });
});

describe('notices as a level starts', () => {
  it('the first level of each tier but the first announces it', () => {
    expect(startNotices(startSession(CAMPAIGN[0].code))).toEqual([]);
    expect(startNotices(startSession(CAMPAIGN[1].code))).toEqual([]);
    const notes = startNotices(startSession(CAMPAIGN[LEVELS_PER_TIER].code));
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toMatch(/^tier II · /);
  });

  it('campaign levels and the tutorial are never called harsh', () => {
    for (const s of [startSession(TUTORIAL.code, true), ...CAMPAIGN.slice(0, 5).map((c) => startSession(c.code))]) {
      expect(startNotices(s).some((n) => n.error)).toBe(false);
    }
  });
});

describe('the page address', () => {
  const href = 'https://example.test/vantage/?seed=4&tier=2&level=old&debug=1';

  it('a level: the full level code, old parameters dropped, others kept', () => {
    const s = startSession(CAMPAIGN[12].code);
    const url = new URL(sessionUrl(s, href));
    expect(url.searchParams.get('level')).toBe(levelCodeOf(s.spec));
    expect(url.searchParams.has('seed')).toBe(false);
    expect(url.searchParams.has('tier')).toBe(false);
    expect(url.searchParams.has('tutorial')).toBe(false);
    expect(url.searchParams.get('debug')).toBe('1');
  });

  it('the tutorial: ?tutorial and no level', () => {
    const url = new URL(sessionUrl(startSession(TUTORIAL.code, true), href));
    expect(url.searchParams.has('tutorial')).toBe(true);
    expect(url.searchParams.has('level')).toBe(false);
  });

  it('the title: no level at all', () => {
    const url = new URL(titleUrl('https://example.test/vantage/?tutorial&level=12&debug=1'));
    expect([...url.searchParams.keys()]).toEqual(['debug']);
  });
});

describe('the tutorial in its session', () => {
  it('moves on only in the tutorial, and sets the world up for the step', () => {
    const level = startSession(CAMPAIGN[0].code);
    expect(stepTutorial(level, { type: 'looked' })).toBe(false);
    const t = startSession(TUTORIAL.code, true);
    expect(t.tutorialStep).toBe(0);
    expect(stepTutorial(t, { type: 'looked' })).toBe(true);
    expect(t.tutorialStep).toBeGreaterThan(0);
    // A signal the step isn't waiting for changes nothing.
    const before = t.tutorialStep;
    expect(stepTutorial(t, { type: 'looked' })).toBe(false);
    expect(t.tutorialStep).toBe(before);
  });

  it('counts the first step done once the view has turned far enough', () => {
    const t = startSession(TUTORIAL.code, true);
    expect(trackLook(t, 0.5)).toBe(false);
    expect(trackLook(t, 1.0)).toBe(false);
    expect(trackLook(t, 1.6)).toBe(true);
    expect(trackLook(startSession(CAMPAIGN[0].code), 3)).toBe(false);
  });

  it('wants a Moth only on the Moth step: on entering it, or when none is left', () => {
    const t = startSession(TUTORIAL.code, true);
    expect(wantsTutorialMoth(t, true)).toBe(false);
    t.tutorialStep = MOTH_STEP;
    expect(wantsTutorialMoth(t, true)).toBe(true);
    t.world.moths.length = 0;
    expect(wantsTutorialMoth(t, false)).toBe(true);
    spawnMoth(t.world, t.world.player.cell, 1);
    expect(wantsTutorialMoth(t, false)).toBe(false);
  });

  it('shows a step only while the tutorial is being played', () => {
    expect(tutorialPanelStep(null)).toBeNull();
    expect(tutorialPanelStep(startSession(CAMPAIGN[0].code))).toBeNull();
    const t = startSession(TUTORIAL.code, true);
    expect(tutorialPanelStep(t)).toBe(0);
    t.world.status = 'won';
    expect(tutorialPanelStep(t)).toBeNull();
  });
});

describe('saving a win', () => {
  /** A store that remembers what it was given; its stars beat the best when `better`. */
  const store = (better = true) => {
    const saved: { stars: [string, number][]; tutorial: number } = { stars: [], tutorial: 0 };
    return {
      saved,
      stars: (code: string, stars: number) => {
        saved.stars.push([code, stars]);
        return better;
      },
      tutorialDone: () => {
        saved.tutorial++;
      },
    };
  };

  it('a won level saves its stars under its level code, at once', () => {
    const s = startSession(CAMPAIGN[4].code);
    s.world.status = 'won';
    s.world.time = 10;
    const st = store();
    expect(recordWin(s, st)).toBe(true);
    expect(st.saved.stars).toEqual([[String(CAMPAIGN[4].code), starsFor(s.world, s.spec)]]);
    expect(st.saved.tutorial).toBe(0);
    expect(recordWin(s, store(false))).toBe(false);
  });

  it('a free level saves under its full code, tier dial included', () => {
    const s = startSession(254882, false, specAt(254882, 4));
    s.world.status = 'won';
    const st = store();
    recordWin(s, st);
    expect(st.saved.stars[0][0]).toBe('254882-s5');
  });

  it('the tutorial is marked done, with no stars', () => {
    const s = startSession(TUTORIAL.code, true);
    s.world.status = 'won';
    const st = store();
    expect(recordWin(s, st)).toBe(false);
    expect(st.saved).toEqual({ stars: [], tutorial: 1 });
  });

  it('a level not won saves nothing', () => {
    const s = startSession(CAMPAIGN[0].code);
    const st = store();
    expect(recordWin(s, st)).toBe(false);
    s.world.status = 'lost';
    expect(recordWin(s, st)).toBe(false);
    expect(st.saved).toEqual({ stars: [], tutorial: 0 });
  });
});
