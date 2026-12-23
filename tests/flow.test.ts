import { describe, expect, it } from 'vitest';
import { type Flow, type FlowEvent, START, canPause, nextFlow, quiet, simulating } from '../src/game/flow';
import { type Command, type KeyState, routeKey } from '../src/input/router';
import { DEFAULT_KEYS, actionFor } from '../src/input/keymap';

const run = (events: FlowEvent[], from: Flow = START) => events.reduce(nextFlow, from);
const level = run([{ type: 'level' }]);

describe('changing screen', () => {
  it('the title opens its menu, with nothing else open', () => {
    const f = run([{ type: 'level' }, { type: 'pause', on: true }, { type: 'mode', mode: 'orbit' }, { type: 'title' }]);
    expect(f).toEqual({ screen: 'title', menu: true, paused: false, outcome: 'none', endShown: false, mode: 'first-person' });
  });

  it('a level starts with nothing open, in the Wisp’s eyes, whatever came before', () => {
    const fresh = { screen: 'level', menu: false, paused: false, outcome: 'none', endShown: false, mode: 'first-person' };
    expect(run([{ type: 'title' }, { type: 'level' }])).toEqual(fresh);
    // A retry after losing in orbit view, paused before the loss.
    expect(run([{ type: 'mode', mode: 'orbit' }, { type: 'pause', on: true }, { type: 'lost' }, { type: 'level' }], level)).toEqual(fresh);
    // Played from the menu over a level.
    expect(run([{ type: 'menu', open: true }, { type: 'level' }], level)).toEqual(fresh);
  });

  it('the flyover closes the menu, pause and end screen, and keeps the view mode for after', () => {
    const won = run([{ type: 'mode', mode: 'orbit' }, { type: 'won' }, { type: 'endShown' }], level);
    const f = nextFlow(won, { type: 'flyover' });
    expect(f).toEqual({ screen: 'flyover', menu: false, paused: false, outcome: 'none', endShown: false, mode: 'orbit' });
    expect(nextFlow(f, { type: 'level' }).mode).toBe('first-person');
  });
});

describe('a playback', () => {
  const playback = run([{ type: 'title' }, { type: 'playback' }]);

  it('starts seen from above with nothing over it, and can go to the Wisp’s eyes and back', () => {
    expect(playback).toEqual({ screen: 'playback', menu: false, paused: false, outcome: 'none', endShown: false, mode: 'orbit' });
    const eyes = nextFlow(playback, { type: 'mode', mode: 'first-person' });
    expect(eyes.mode).toBe('first-person');
    expect(nextFlow(eyes, { type: 'mode', mode: 'orbit' })).toEqual(playback);
  });

  it('isn’t a level: no simulation, menu, pause or ending of its own', () => {
    expect(simulating(playback)).toBe(false);
    const others: FlowEvent[] = [{ type: 'menu', open: true }, { type: 'pause', on: true }, { type: 'won' }, { type: 'lost' }];
    for (const e of others) expect(nextFlow(playback, e), e.type).toBe(playback);
    expect(nextFlow(playback, { type: 'title' }).mode).toBe('first-person');
  });
});

describe('the menu', () => {
  it('opens and closes over a level', () => {
    const open = nextFlow(level, { type: 'menu', open: true });
    expect(open.menu).toBe(true);
    expect(nextFlow(open, { type: 'menu', open: false })).toEqual(level);
  });

  it('stays open on the title (no game behind it), and never opens over the flyover', () => {
    const title = run([{ type: 'title' }]);
    expect(nextFlow(title, { type: 'menu', open: false })).toBe(title);
    const flyover = run([{ type: 'flyover' }], level);
    expect(nextFlow(flyover, { type: 'menu', open: true })).toBe(flyover);
  });

  it('a paused level is still paused under the menu and after it', () => {
    const f = run(
      [
        { type: 'pause', on: true },
        { type: 'menu', open: true },
      ],
      level,
    );
    expect(f.paused).toBe(true);
    expect(nextFlow(f, { type: 'menu', open: false }).paused).toBe(true);
  });
});

describe('pause', () => {
  it('only a level being played pauses, and not under the menu', () => {
    expect(nextFlow(level, { type: 'pause', on: true }).paused).toBe(true);
    for (const f of [
      run([{ type: 'title' }]),
      run([{ type: 'flyover' }], level),
      run([{ type: 'won' }], level),
      run([{ type: 'lost' }], level),
      run([{ type: 'menu', open: true }], level),
    ]) {
      expect(canPause(f)).toBe(false);
      expect(nextFlow(f, { type: 'pause', on: true })).toBe(f);
    }
  });

  it('a win or loss ends a pause', () => {
    const paused = nextFlow(level, { type: 'pause', on: true });
    expect(nextFlow(paused, { type: 'won' })).toMatchObject({ outcome: 'won', paused: false });
    expect(nextFlow(paused, { type: 'lost' })).toMatchObject({ outcome: 'lost', paused: false });
  });
});

describe('the end of a level', () => {
  it('is set once: a later win or loss changes nothing', () => {
    const won = nextFlow(level, { type: 'won' });
    expect(nextFlow(won, { type: 'lost' })).toBe(won);
  });

  it('only a level ends', () => {
    const title = run([{ type: 'title' }]);
    expect(nextFlow(title, { type: 'won' })).toBe(title);
  });

  it('its end screen shows after it ends, and goes with the next screen', () => {
    const won = nextFlow(level, { type: 'won' });
    expect(won.endShown).toBe(false);
    const shown = nextFlow(won, { type: 'endShown' });
    expect(shown).toMatchObject({ outcome: 'won', endShown: true });
    expect(nextFlow(shown, { type: 'level' }).endShown).toBe(false);
    expect(nextFlow(shown, { type: 'title' }).endShown).toBe(false);
    expect(nextFlow(shown, { type: 'flyover' }).endShown).toBe(false);
    // Nothing to show while the level is played, or off a level.
    expect(nextFlow(level, { type: 'endShown' })).toBe(level);
    const title = run([{ type: 'title' }]);
    expect(nextFlow(title, { type: 'endShown' })).toBe(title);
  });
});

describe('view mode', () => {
  it('orbit only on a level; first person anywhere', () => {
    expect(nextFlow(level, { type: 'mode', mode: 'orbit' }).mode).toBe('orbit');
    const title = run([{ type: 'title' }]);
    expect(nextFlow(title, { type: 'mode', mode: 'orbit' })).toBe(title);
  });
});

describe('what runs', () => {
  it('the simulation runs on a level with nothing over it, won or lost included', () => {
    expect(simulating(level)).toBe(true);
    expect(simulating(nextFlow(level, { type: 'won' }))).toBe(true);
    expect(simulating(nextFlow(level, { type: 'pause', on: true }))).toBe(false);
    expect(simulating(nextFlow(level, { type: 'menu', open: true }))).toBe(false);
    expect(simulating(run([{ type: 'title' }]))).toBe(false);
    expect(simulating(run([{ type: 'flyover' }]))).toBe(false);
  });

  it('the game hushes behind the menu or pause', () => {
    expect(quiet(level)).toBe(false);
    expect(quiet(nextFlow(level, { type: 'pause', on: true }))).toBe(true);
    expect(quiet(run([{ type: 'title' }]))).toBe(true);
  });
});

/**
 * Keys and screens together: each key goes through routeKey with the state the flow gives,
 * and the commands that change the flow are applied as main.ts does.
 */
describe('a run through the screens by keyboard', () => {
  interface Game {
    flow: Flow;
    campaignIndex: number;
    log: string[];
  }

  const flowOf: Partial<Record<Command['type'], FlowEvent | ((g: Game) => FlowEvent)>> = {
    openMenu: { type: 'menu', open: true },
    closeMenu: { type: 'menu', open: false },
    toTitle: { type: 'title' },
    replay: { type: 'level' },
    nextLevel: { type: 'level' },
    tierFlyover: { type: 'flyover' },
    endFlyover: { type: 'level' },
    toggleOrbit: (g) => ({ type: 'mode', mode: g.flow.mode === 'orbit' ? 'first-person' : 'orbit' }),
  };

  function press(g: Game, key: string): Command {
    const state: KeyState = {
      key,
      action: actionFor(DEFAULT_KEYS, key),
      repeat: false,
      inInput: false,
      screen: g.flow.screen,
      rebinding: false,
      makerOpen: false,
      musicPanel: false,
      panelOpen: false,
      menuOpen: g.flow.menu,
      status: g.flow.outcome === 'none' ? 'playing' : g.flow.outcome,
      endShown: g.flow.endShown,
      paused: g.flow.paused,
      mode: g.flow.mode,
      target: 7,
      tutorial: false,
      campaignIndex: g.campaignIndex,
      campaignLength: 50,
      levelsPerTier: 10,
    };
    const c = routeKey(state);
    g.log.push(c.type);
    if (c.type === 'pause') g.flow = nextFlow(g.flow, { type: 'pause', on: c.on });
    if (c.type === 'nextLevel') g.campaignIndex++;
    if (c.type === 'tierFlyover') g.campaignIndex = c.index;
    const e = flowOf[c.type];
    if (e) g.flow = nextFlow(g.flow, typeof e === 'function' ? e(g) : e);
    return c;
  }

  it('plays, pauses, orbits, wins, flies over the next tier, and goes back to the title', () => {
    // Level 9 of the campaign, picked from the title's menu.
    const g: Game = { flow: run([{ type: 'title' }, { type: 'level' }]), campaignIndex: 8, log: [] };
    press(g, 'p');
    expect(g.flow.paused).toBe(true);
    expect(press(g, 'h').type).toBe('none');
    press(g, 'p');
    expect(press(g, 'h')).toEqual({ type: 'act', intent: { type: 'harvest', cell: 7 } });
    press(g, 'o');
    expect(g.flow.mode).toBe('orbit');
    expect(press(g, 'h').type).toBe('none');
    // The summit is taken with R; R again before the win shows does nothing, then Enter goes on.
    g.flow = nextFlow(g.flow, { type: 'won' });
    press(g, 'r');
    press(g, 'Enter');
    expect(g.campaignIndex).toBe(8);
    g.flow = nextFlow(g.flow, { type: 'endShown' });
    press(g, 'Enter');
    expect(g.campaignIndex).toBe(9);
    expect(g.flow).toMatchObject({ screen: 'level', outcome: 'none', mode: 'first-person' });
    // Level 10 is the tier's last: Enter flies over tier II, and Space ends the flyover.
    g.flow = run([{ type: 'won' }, { type: 'endShown' }], g.flow);
    press(g, 'Enter');
    expect(g.flow.screen).toBe('flyover');
    expect(g.campaignIndex).toBe(10);
    expect(press(g, 'h').type).toBe('none');
    press(g, ' ');
    expect(g.flow).toMatchObject({ screen: 'level', menu: false });
    press(g, 'm');
    expect(g.flow.menu).toBe(true);
    press(g, 'Escape');
    expect(g.flow.menu).toBe(false);
    g.flow = run([{ type: 'lost' }, { type: 'endShown' }], g.flow);
    press(g, 'Enter');
    expect(g.flow.outcome).toBe('none');
    g.flow = run([{ type: 'lost' }, { type: 'endShown' }], g.flow);
    press(g, 'm');
    expect(g.flow).toMatchObject({ screen: 'title', menu: true });
    expect(g.log).toEqual([
      'pause',
      'none',
      'pause',
      'act',
      'toggleOrbit',
      'none',
      'none',
      'none',
      'nextLevel',
      'tierFlyover',
      'none',
      'endFlyover',
      'openMenu',
      'closeMenu',
      'replay',
      'toTitle',
    ]);
  });
});
