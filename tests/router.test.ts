import { describe, expect, it } from 'vitest';
import { DEFAULT_KEYS, actionFor } from '../src/input/keymap';
import { type KeyState, routeKey } from '../src/input/router';

/** A key pressed while playing campaign level 5, in first person, aiming at tile 42. */
function press(key: string, over: Partial<KeyState> = {}) {
  const state: KeyState = {
    key,
    action: actionFor(DEFAULT_KEYS, key),
    repeat: false,
    inInput: false,
    screen: 'level',
    rebinding: false,
    makerOpen: false,
    musicPanel: false,
    panelOpen: false,
    menuOpen: false,
    status: 'playing',
    endShown: true,
    paused: false,
    mode: 'first-person',
    target: 42,
    tutorial: false,
    campaignIndex: 4,
    campaignLength: 50,
    levelsPerTier: 10,
    ...over,
  };
  return routeKey(state);
}

const type = (key: string, over: Partial<KeyState> = {}) => press(key, over).type;

describe('keys while playing', () => {
  it('act on the tile aimed at', () => {
    expect(press('h')).toEqual({ type: 'act', intent: { type: 'harvest', cell: 42 } });
    expect(press('1')).toEqual({ type: 'act', intent: { type: 'place', cell: 42, kind: 'shard' } });
    expect(press('2')).toEqual({ type: 'act', intent: { type: 'place', cell: 42, kind: 'husk' } });
    expect(press('3')).toEqual({ type: 'act', intent: { type: 'place', cell: 42, kind: 'seed' } });
    expect(press('f')).toEqual({ type: 'act', intent: { type: 'feed', cell: 42 } });
    expect(press('r')).toEqual({ type: 'act', intent: { type: 'transfer', cell: 42 } });
  });

  it('scatter needs no target; the others do', () => {
    expect(press('t', { target: null })).toEqual({ type: 'act', intent: { type: 'scatter' } });
    expect(type('h', { target: null })).toBe('none');
    expect(type('r', { target: null })).toBe('none');
  });

  it('in orbit view, actions wait but the views and toggles work', () => {
    expect(type('h', { mode: 'orbit' })).toBe('none');
    expect(type('t', { mode: 'orbit' })).toBe('none');
    expect(type('o', { mode: 'orbit' })).toBe('toggleOrbit');
    expect(type('k', { mode: 'orbit' })).toBe('toggleKeeperSight');
  });

  it('views, pause, a new level, sound and the menu', () => {
    expect(type('v')).toBe('toggleYourView');
    expect(type('k')).toBe('toggleKeeperSight');
    expect(type('o')).toBe('toggleOrbit');
    expect(press('p')).toEqual({ type: 'pause', on: true });
    expect(type('n')).toBe('newLevel');
    expect(type('u')).toBe('toggleMute');
    expect(type('j')).toBe('toggleMusic');
    expect(type('m')).toBe('openMenu');
    expect(type('M')).toBe('openMenu');
  });

  it('remapped keys follow the bindings', () => {
    const keys = { ...DEFAULT_KEYS, harvest: 'e' };
    expect(press('e', { action: actionFor(keys, 'e') })).toEqual({ type: 'act', intent: { type: 'harvest', cell: 42 } });
  });

  it('a held key or typing in a text field does nothing', () => {
    expect(type('h', { repeat: true })).toBe('none');
    expect(type('h', { inInput: true })).toBe('none');
  });
});

describe('paused', () => {
  it('only the pause key resumes; sound and M still work', () => {
    expect(press('p', { paused: true })).toEqual({ type: 'pause', on: false });
    expect(type('h', { paused: true })).toBe('none');
    expect(type('t', { paused: true })).toBe('none');
    expect(type('u', { paused: true })).toBe('toggleMute');
    expect(type('m', { paused: true })).toBe('openMenu');
  });
});

describe('a finished level', () => {
  it('takes no keys until its end screen is up, but sound and music', () => {
    for (const status of ['won', 'lost'] as const) {
      for (const key of ['r', 'Enter', 'm', 'l', 'Escape']) expect(type(key, { status, endShown: false })).toBe('none');
      expect(type('u', { status, endShown: false })).toBe('toggleMute');
      expect(type('j', { status, endShown: false })).toBe('toggleMusic');
    }
  });

  it('lost: Enter retries, M goes to the title, nothing else plays', () => {
    expect(type('Enter', { status: 'lost' })).toBe('replay');
    expect(type('m', { status: 'lost' })).toBe('toTitle');
    expect(type('h', { status: 'lost' })).toBe('none');
    expect(type('p', { status: 'lost' })).toBe('watchAttempt');
    expect(type('u', { status: 'lost' })).toBe('toggleMute');
  });

  it('won a campaign level: Enter plays the next, R replays, M goes to the title', () => {
    expect(type('Enter', { status: 'won' })).toBe('nextLevel');
    expect(type('r', { status: 'won' })).toBe('replay');
    expect(type('m', { status: 'won' })).toBe('toTitle');
    expect(type('l', { status: 'won' })).toBe('none');
    expect(type('h', { status: 'won' })).toBe('none');
  });

  it("won a tier's last level: Enter flies over the next tier first; not after the last level", () => {
    expect(press('Enter', { status: 'won', campaignIndex: 9 })).toEqual({ type: 'tierFlyover', index: 10 });
    expect(press('Enter', { status: 'won', campaignIndex: 39 })).toEqual({ type: 'tierFlyover', index: 40 });
    expect(type('Enter', { status: 'won', campaignIndex: 10 })).toBe('nextLevel');
    expect(type('Enter', { status: 'won', campaignIndex: 49 })).toBe('nextLevel');
  });

  it('won a free level: Enter goes on (to a random one), L opens the level maker', () => {
    expect(type('Enter', { status: 'won', campaignIndex: -1 })).toBe('nextLevel');
    expect(type('l', { status: 'won', campaignIndex: -1 })).toBe('levelMaker');
    expect(type('r', { status: 'won', campaignIndex: -1 })).toBe('replay');
  });

  it('won the tutorial: Enter goes on (to level 1), L does nothing', () => {
    expect(type('Enter', { status: 'won', campaignIndex: -1, tutorial: true })).toBe('nextLevel');
    expect(type('l', { status: 'won', campaignIndex: -1, tutorial: true })).toBe('none');
  });
});

describe('what takes a key first', () => {
  it('a key being rebound takes any key, even Escape', () => {
    expect(type('h', { rebinding: true, menuOpen: true })).toBe('rebind');
    expect(type('Escape', { rebinding: true, menuOpen: true })).toBe('rebind');
  });

  it('the level maker takes every key, and Escape closes it', () => {
    expect(type('Escape', { makerOpen: true })).toBe('closeMaker');
    expect(type('h', { makerOpen: true })).toBe('none');
    expect(type('m', { makerOpen: true, menuOpen: true })).toBe('none');
  });

  it('the flyover ends on Enter, Escape or Space, even held; other keys wait', () => {
    expect(type('Enter', { screen: 'flyover' })).toBe('endFlyover');
    expect(type('Escape', { screen: 'flyover' })).toBe('endFlyover');
    expect(type(' ', { screen: 'flyover', repeat: true })).toBe('endFlyover');
    expect(type('h', { screen: 'flyover' })).toBe('none');
    expect(type('m', { screen: 'flyover' })).toBe('none');
  });

  it('an open panel takes keys over the menu; Escape closes it', () => {
    expect(type('Escape', { panelOpen: true, menuOpen: true })).toBe('closePanel');
    expect(type('m', { panelOpen: true, menuOpen: true })).toBe('none');
  });

  it('the menu over a level closes on M or Escape; game keys wait', () => {
    expect(type('m', { menuOpen: true })).toBe('closeMenu');
    expect(type('Escape', { menuOpen: true })).toBe('closeMenu');
    expect(type('h', { menuOpen: true })).toBe('none');
    expect(type('p', { menuOpen: true })).toBe('none');
  });

  it("the title's menu doesn't close (no game behind it): keys skip the opening", () => {
    expect(type('m', { screen: 'title', menuOpen: true })).toBe('skipIntro');
    expect(type('Escape', { screen: 'title', menuOpen: true })).toBe('skipIntro');
    expect(type('h', { screen: 'title', menuOpen: true })).toBe('skipIntro');
  });

  it('the dev music panel toggles over everything but the level maker and the flyover', () => {
    expect(type('b', { musicPanel: true, menuOpen: true })).toBe('toggleMusicPanel');
    expect(type('b', { musicPanel: true, panelOpen: true })).toBe('toggleMusicPanel');
    expect(type('b', { musicPanel: false })).toBe('none');
    expect(type('b', { musicPanel: true, makerOpen: true })).toBe('none');
  });
});

describe('keys while an attempt plays back', () => {
  const at = (key: string) => press(key, { screen: 'playback', mode: 'orbit', target: null });

  it('play, jump, speed, follow and close', () => {
    expect(at(' ')).toEqual({ type: 'playbackToggle' });
    expect(at('p')).toEqual({ type: 'playbackToggle' });
    expect(at(',')).toEqual({ type: 'playbackJump', seconds: -5 });
    expect(at('.')).toEqual({ type: 'playbackJump', seconds: 5 });
    expect(at('+')).toEqual({ type: 'playbackSpeed', by: 1 });
    expect(at('-')).toEqual({ type: 'playbackSpeed', by: -1 });
    expect(at('c')).toEqual({ type: 'playbackFollow' });
    expect(at('Escape')).toEqual({ type: 'closePlayback' });
  });

  it('the views and sound as in play; no action reaches the level', () => {
    expect(at('o')).toEqual({ type: 'toggleOrbit' });
    expect(at('k')).toEqual({ type: 'toggleKeeperSight' });
    expect(at('u')).toEqual({ type: 'toggleMute' });
    for (const key of ['h', '1', '2', '3', 'f', 'r', 't', 'n', 'Enter']) {
      expect(press(key, { screen: 'playback', mode: 'first-person' }), key).toEqual({ type: 'none' });
    }
  });
});

describe('P on an end screen', () => {
  it('watches the attempt back, won or lost, once the screen is up', () => {
    for (const status of ['won', 'lost'] as const) {
      expect(type('p', { status })).toBe('watchAttempt');
      expect(type('p', { status, campaignIndex: -1 })).toBe('watchAttempt');
      expect(type('p', { status, endShown: false })).toBe('none');
      // The tutorial isn't recorded.
      expect(type('p', { status, tutorial: true })).toBe('none');
    }
    expect(press('p')).toEqual({ type: 'pause', on: true });
  });
});
