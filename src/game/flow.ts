/** What is on screen: the title, the flyover between tiers, or a level. */
export type Screen = 'title' | 'flyover' | 'level';

/**
 * The screen and what is open over it. main.ts keeps one Flow, changes it only through
 * `nextFlow`, and puts the difference on the page. The panels (level maker, browser,
 * stats, Keeper's lines) open and close themselves; a change of screen closes them all.
 */
export interface Flow {
  readonly screen: Screen;
  readonly menu: boolean;
  readonly paused: boolean;
  /** How the level on screen ended: 'none' while it is played (and off a level). */
  readonly outcome: 'none' | 'won' | 'lost';
  readonly mode: 'first-person' | 'orbit';
}

export type FlowEvent =
  /** The title screen, its menu open. */
  | { type: 'title' }
  /** A level starts (or starts again): nothing open, in the Wisp's eyes. */
  | { type: 'level' }
  /** The flyover into a tier: nothing open over it. */
  | { type: 'flyover' }
  | { type: 'won' }
  | { type: 'lost' }
  | { type: 'menu'; open: boolean }
  /** Pausing, by key or by leaving the tab. */
  | { type: 'pause'; on: boolean }
  | { type: 'mode'; mode: Flow['mode'] };

/** Before anything is shown. */
export const START: Flow = { screen: 'title', menu: false, paused: false, outcome: 'none', mode: 'first-person' };

/** The flow after `e`. An event that doesn't apply where the game is leaves it as it was. */
export function nextFlow(f: Flow, e: FlowEvent): Flow {
  switch (e.type) {
    case 'title':
      return { screen: 'title', menu: true, paused: false, outcome: 'none', mode: 'first-person' };
    case 'level':
      return { screen: 'level', menu: false, paused: false, outcome: 'none', mode: 'first-person' };
    case 'flyover':
      // The flyover moves the camera itself; the view mode waits for the level after it.
      return { ...f, screen: 'flyover', menu: false, paused: false, outcome: 'none' };
    case 'won':
    case 'lost':
      if (f.screen !== 'level' || f.outcome !== 'none') return f;
      return { ...f, outcome: e.type, paused: false };
    case 'menu':
      // The title keeps its menu (no game behind it); the flyover has none.
      if (f.screen === 'title' || f.screen === 'flyover') return f;
      // A paused level stays paused under the menu, and is again when it closes.
      return { ...f, menu: e.open };
    case 'pause':
      if (!e.on) return { ...f, paused: false };
      return canPause(f) ? { ...f, paused: true } : f;
    case 'mode':
      if (e.mode === 'orbit' && f.screen !== 'level') return f;
      return { ...f, mode: e.mode };
  }
}

/** Only a level being played pauses, and not under the menu. */
export const canPause = (f: Flow) => f.screen === 'level' && f.outcome === 'none' && !f.menu;

/** The simulation runs: a level being played, nothing over it. */
export const simulating = (f: Flow) => f.screen === 'level' && !f.menu && !f.paused;

/** The game is quiet behind something: the menu or pause (music and speech dip, the beam hum stops). */
export const quiet = (f: Flow) => f.menu || f.paused;
