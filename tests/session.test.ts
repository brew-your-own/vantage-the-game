import { describe, expect, it } from 'vitest';
import { CAMPAIGN, LEVELS_PER_TIER, TIERS, TUTORIAL, energyStarFor, levelCodeOf, specFor } from '../src/core/levels';
import {
  nextLevelCode,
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

const random = () => 777;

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
  it('level 1 after the tutorial, the next in the campaign, else a random one', () => {
    expect(nextLevelCode(startSession(TUTORIAL.code, true), random)).toBe(CAMPAIGN[0].code);
    expect(nextLevelCode(startSession(CAMPAIGN[4].code), random)).toBe(CAMPAIGN[5].code);
    expect(nextLevelCode(startSession(CAMPAIGN[CAMPAIGN.length - 1].code), random)).toBe(777);
    expect(nextLevelCode(startSession(999_999), random)).toBe(777);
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
